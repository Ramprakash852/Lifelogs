// =============================================================================
// Lifelogs — activity sync (Supabase Edge Function, Deno)
//
// Fills in trackers linked to a coding profile (LeetCode or Codeforces):
// a day counts when the profile has at least one accepted solve that day.
//
// Callers
// - pg_cron every 15 minutes (see supabase/activity.sql) with the x-cron-secret
//   header: checks every linked tracker that wasn't checked in the last hour and
//   writes the new days straight into the owner's synced data.
// - The app, signed in ({ action: 'sync' } + the user's token): check this
//   user's linked trackers now (when the app opens, or right after linking).
// - The app, signed out ({ action: 'lookup', src, user, tz }): return the active
//   days so the app can fill them in on the device. Only public profile data.
//
// Rules
// - Only adds: a day is written only for solves newer than the last check, so a
//   day you un-tick stays un-ticked unless you solve something new that day.
// - Habit trackers get ticked; counter trackers get the number of problems
//   solved that day (never lowered).
// - Days: LeetCode days follow LeetCode's own calendar (UTC, so in India a day
//   runs until 5:30 AM) — the same days its heatmap and streak show. Codeforces
//   days use the tracker owner's time zone.
// - History: up to a year back. LeetCode only shows exact times for the last 20
//   accepted solves; older days come from its activity calendar (any submission).
//
// No secrets of its own: reuses REMINDER_CRON_SECRET (already set for reminders).
// Deploy with JWT verification OFF (the function checks its own callers).
// =============================================================================

type DenoLike = { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): unknown };
const DENO = (globalThis as unknown as { Deno?: DenoLike }).Deno;
const env = (k: string) => DENO?.env.get(k) ?? '';
const secret = (k: string) => env(k).trim().replace(/^[A-Z_]+\s*[=:]\s*/, '').replace(/^["']+|["']+$/g, '').trim();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const SOURCES = ['leetcode', 'codeforces'];
export const LINKABLE_TYPES = ['check', 'count'];
export const WINDOW_DAYS = 365;
const RECHECK_MS = 55 * 60000;          // cron: each tracker about once an hour
const APP_RECHECK_MS = 2 * 60000;       // app-triggered: at most every 2 minutes
const CRON_BUDGET_MS = 45000;           // stop starting new checks after this
const LC_RECENT = 20;                   // LeetCode returns at most 20 recent accepted solves
const CF_PAGE = 500, CF_MAX_PAGES = 20, CF_GAP_MS = 2100;   // Codeforces: ~1 request / 2 s

export const validHandle = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(s);
export function validTz(tz: unknown): string {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return 'UTC';
  try { new Intl.DateTimeFormat('en-CA', { timeZone: tz }); return tz; } catch { return 'UTC'; }
}

/* ---------------- days ---------------- */
const dayFmt = new Map<string, Intl.DateTimeFormat>();
/** Local calendar day (YYYY-MM-DD) of a unix time in a time zone. */
export function dayIn(sec: number, tz: string): string {
  let f = dayFmt.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }); dayFmt.set(tz, f); }
  const p = f.formatToParts(new Date(sec * 1000));
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '00';
  return `${g('year')}-${g('month')}-${g('day')}`;
}
export function addDays(day: string, n: number): string {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/* ---------------- fetching public activity ---------------- */
export class SourceError extends Error {
  code: string;
  constructor(code: string, detail = '') { super(detail || code); this.code = code; }
}
export type DayMap = Record<string, { n: number; last: number }>;   // problems solved, latest solve (unix s)
export type Activity = { days: DayMap; latest: number };

async function getJson(url: string, init: RequestInit = {}): Promise<{ status: number; body: any }> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Lifelogs activity sync', Accept: 'application/json', ...(init.headers as Record<string, string> || {}) } });
  } catch (err) { throw new SourceError('unreachable', String(err)); }
  const text = await res.text();
  try { return { status: res.status, body: JSON.parse(text) }; }
  catch { throw new SourceError('unreachable', `HTTP ${res.status}`); }
}

/** Accumulates solves into days, counting distinct problems per day. */
function collector() {
  const m = new Map<string, { probs: Set<string>; last: number }>();
  let latest = 0;
  return {
    add(day: string, prob: string, sec: number) {
      let e = m.get(day);
      if (!e) m.set(day, (e = { probs: new Set(), last: 0 }));
      e.probs.add(prob);
      if (sec > e.last) e.last = sec;
      if (sec > latest) latest = sec;
    },
    has: (day: string) => m.has(day),
    done(): Activity {
      const days: DayMap = {};
      for (const [k, e] of m) days[k] = { n: e.probs.size, last: e.last };
      return { days, latest };
    },
  };
}

const LC_QUERY = `query lifelogs($u: String!, $n: Int!) {
  matchedUser(username: $u) { username submissionCalendar }
  recentAcSubmissionList(username: $u, limit: $n) { titleSlug timestamp }
}`;
/** LeetCode's day boundary is midnight UTC (its heatmap, streak and daily problem all use it). */
export const sourceTz = (src: string, tz: string) => (src === 'leetcode' ? 'UTC' : tz);
export async function leetcode(user: string): Promise<Activity> {
  const tz = 'UTC';
  const { status, body } = await getJson('https://leetcode.com/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: 'https://leetcode.com/' },
    body: JSON.stringify({ query: LC_QUERY, variables: { u: user, n: LC_RECENT } }),
  });
  if (status === 429 || status >= 500) throw new SourceError('unreachable', `HTTP ${status}`);
  const data = body && body.data;
  if (!data || !data.matchedUser) {
    const msg = JSON.stringify(body && body.errors || '');
    throw new SourceError(/not exist|not found/i.test(msg) || (data && data.matchedUser === null) ? 'not_found' : 'unreachable', msg.slice(0, 200));
  }
  const c = collector();
  const recent: { titleSlug?: string; timestamp?: string }[] = Array.isArray(data.recentAcSubmissionList) ? data.recentAcSubmissionList : [];
  let oldest = Infinity;
  for (const r of recent) {
    const sec = Number(r.timestamp);
    if (!Number.isFinite(sec) || sec <= 0) continue;
    c.add(dayIn(sec, tz), String(r.titleSlug || sec), sec);
    if (sec < oldest) oldest = sec;
  }
  // A full list may hide older solves: fall back to the activity calendar for whole UTC days before it.
  if (recent.length >= LC_RECENT) {
    let cal: Record<string, number> = {};
    try { cal = JSON.parse(data.matchedUser.submissionCalendar || '{}'); } catch { /* no calendar */ }
    for (const [k, n] of Object.entries(cal)) {
      const start = Number(k);
      if (!Number.isFinite(start) || !(Number(n) > 0) || start + 86400 > oldest) continue;
      const day = dayIn(start, 'UTC');
      if (!c.has(day)) c.add(day, 'calendar', start);
    }
  }
  return c.done();
}

let cfNext = 0;   // shared pacing for Codeforces requests within one run
async function cfGate() {
  const wait = cfNext - Date.now();
  cfNext = Math.max(Date.now(), cfNext) + CF_GAP_MS;
  if (wait > 0) await sleep(wait);
}
export async function codeforces(user: string, tz: string, sinceSec: number): Promise<Activity> {
  const c = collector();
  for (let page = 0, from = 1; page < CF_MAX_PAGES; page++, from += CF_PAGE) {
    await cfGate();
    const { status, body } = await getJson(`https://codeforces.com/api/user.status?handle=${encodeURIComponent(user)}&from=${from}&count=${CF_PAGE}`);
    if (!body || body.status !== 'OK') {
      const comment = String(body && body.comment || `HTTP ${status}`);
      throw new SourceError(/not found/i.test(comment) ? 'not_found' : 'unreachable', comment.slice(0, 200));
    }
    const subs: any[] = Array.isArray(body.result) ? body.result : [];
    let oldest = Infinity;
    for (const s of subs) {
      const sec = Number(s && s.creationTimeSeconds);
      if (!Number.isFinite(sec)) continue;
      if (sec < oldest) oldest = sec;
      if (s.verdict !== 'OK') continue;
      const p = s.problem || {};
      c.add(dayIn(sec, tz), `${p.contestId ?? p.problemsetName ?? ''}/${p.index ?? p.name ?? sec}`, sec);
    }
    if (subs.length < CF_PAGE || oldest <= sinceSec) break;   // newest first: stop once we reach what we already know
  }
  return c.done();
}

/** Public activity for a profile, limited to the last year (in the given time zone). */
export async function collect(src: string, user: string, tz: string, sinceSec = 0, now = Date.now()): Promise<Activity> {
  tz = sourceTz(src, tz);
  const today = dayIn(now / 1000, tz), first = addDays(today, -WINDOW_DAYS);
  const floorSec = Math.floor(now / 1000) - (WINDOW_DAYS + 2) * 86400;
  const act = src === 'leetcode' ? await leetcode(user)
    : src === 'codeforces' ? await codeforces(user, tz, Math.max(sinceSec, floorSec))
    : (() => { throw new SourceError('bad_request', 'unknown source'); })();
  const days: DayMap = {};
  for (const k of Object.keys(act.days).sort()) if (k >= first && k <= today) days[k] = act.days[k];
  return { days, latest: act.latest };
}

/* ---------------- what to write ---------------- */
/** Days with solves newer than `mark` that would raise the tracker's value. */
export function plan(type: string, act: Activity, mark: number | null, existing: Record<string, unknown>) {
  const writes: { day: string; v: true | number }[] = [];
  for (const day of Object.keys(act.days)) {
    const { n, last } = act.days[day];
    if (mark != null && last <= mark) continue;
    const cur = existing[day];
    if (type === 'check') { if (!cur) writes.push({ day, v: true }); }
    else if (!(Number(cur) >= n)) writes.push({ day, v: n });
  }
  return { writes, mark: Math.max(mark ?? 0, act.latest) || null };
}

/* ---------------- Supabase REST (service access, bypasses RLS) ---------------- */
function secretKey(): string {
  try { const k = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default; if (k) return k; } catch { /* fall through */ }
  return env('SUPABASE_SERVICE_ROLE_KEY');
}
async function rest(path: string, init: RequestInit = {}) {
  const key = secretKey();
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json', ...(init.headers as Record<string, string> || {}) };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(`${env('SUPABASE_URL')}/rest/v1/${path}`, { ...init, headers });
  if (!res.ok) throw new Error(`REST ${res.status}: ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
const q = encodeURIComponent;

type Link = { src: string; user: string; tz: string };
type TrackerRow = { user_id: string; key: string; data: { type?: string; archived?: boolean; link?: Partial<Link> } | null };
type State = { user_id: string; tracker_id: string; link_key: string; mark: number | null; checked_at: string | null; ok: boolean; error: string | null; active_days: number };

export function linkOf(row: TrackerRow): Link | null {
  const d = row.data || {}, l = d.link;
  if (!l || d.archived === true || !LINKABLE_TYPES.includes(String(d.type || 'check'))) return null;
  if (!SOURCES.includes(String(l.src)) || !validHandle(l.user)) return null;
  return { src: String(l.src), user: l.user, tz: validTz(l.tz) };
}
// The ":2" marks the day rule (LeetCode on UTC days); changing it re-fills linked trackers once.
export const linkKey = (l: Link) => `${l.src}:${l.user.toLowerCase()}:2`;

const linkedTrackers = (userId?: string) => rest(
  `pulse_items?select=user_id,key,data&kind=eq.tracker&deleted=is.false&data->link=not.is.null` +
  (userId ? `&user_id=eq.${q(userId)}` : '') + '&limit=5000',
) as Promise<TrackerRow[]>;
const loadStates = (userId?: string) => rest(`lifelogs_links?select=*${userId ? `&user_id=eq.${q(userId)}` : ''}&limit=10000`) as Promise<State[]>;
const saveState = (s: State) => rest('lifelogs_links?on_conflict=user_id,tracker_id', {
  method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(s),
});

/** Check one linked tracker and write any new days into the owner's data. */
async function syncTracker(row: TrackerRow, link: Link, prev: State | undefined, memo: Map<string, Promise<Activity>>) {
  const key = linkKey(link);
  const mark = prev && prev.link_key === key ? prev.mark : null;
  const base: State = { user_id: row.user_id, tracker_id: row.key, link_key: key, mark, checked_at: new Date().toISOString(), ok: true, error: null, active_days: prev && prev.link_key === key ? prev.active_days : 0 };
  try {
    const mk = `${key}|${link.tz}|${mark ?? 0}`;
    if (!memo.has(mk)) memo.set(mk, collect(link.src, link.user, link.tz, mark ?? 0));
    const act = await memo.get(mk)!;
    const tid = row.key;
    const rows = await rest(`pulse_items?select=key,data,deleted&user_id=eq.${q(row.user_id)}&kind=eq.entry&key=like.${q('*|' + tid)}`) as { key: string; data: { v?: unknown } | null; deleted: boolean }[];
    const existing: Record<string, unknown> = {};
    for (const r of rows) {
      if (!r.key.endsWith('|' + tid) || r.deleted) continue;
      existing[r.key.slice(0, r.key.indexOf('|'))] = r.data && r.data.v;
    }
    const type = String(row.data?.type || 'check');
    const p = plan(type, act, mark, existing);
    if (p.writes.length) {
      await rest('pulse_items?on_conflict=user_id,kind,key', {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(p.writes.map((w) => ({ user_id: row.user_id, kind: 'entry', key: `${w.day}|${tid}`, data: { v: w.v }, deleted: false }))),
      });
    }
    const st = { ...base, mark: p.mark, active_days: Object.keys(act.days).length };
    await saveState(st);
    return { state: st, added: p.writes.length };
  } catch (err) {
    const code = err instanceof SourceError ? err.code : 'failed';
    if (!(err instanceof SourceError)) console.error('activity sync error', err);
    else console.warn('activity source', link.src, code, err.message);
    const st = { ...base, ok: false, error: code };
    await saveState(st).catch((e) => console.error('state save failed', e));
    return { state: st, added: 0 };
  }
}

/** Cron: every linked tracker due for its hourly check, oldest first, within the time budget. */
async function runAll() {
  const started = Date.now();
  const [rows, states] = await Promise.all([linkedTrackers(), loadStates()]);
  const stateOf = new Map(states.map((s) => [`${s.user_id}|${s.tracker_id}`, s]));
  const live = new Set<string>();
  const due: { row: TrackerRow; link: Link; prev?: State; at: number }[] = [];
  for (const row of rows) {
    const link = linkOf(row);
    if (!link) continue;
    const id = `${row.user_id}|${row.key}`;
    live.add(id);
    const prev = stateOf.get(id);
    const at = prev && prev.link_key === linkKey(link) && prev.checked_at ? Date.parse(prev.checked_at) : 0;
    if (Date.now() - at >= RECHECK_MS) due.push({ row, link, prev, at });
  }
  due.sort((a, b) => a.at - b.at);
  // Forget trackers that were deleted, archived or unlinked.
  const stale = states.filter((s) => !live.has(`${s.user_id}|${s.tracker_id}`));
  for (const s of stale) await rest(`lifelogs_links?user_id=eq.${q(s.user_id)}&tracker_id=eq.${q(s.tracker_id)}`, { method: 'DELETE' }).catch(() => {});

  const memo = new Map<string, Promise<Activity>>();
  let checked = 0, added = 0, failed = 0, i = 0;
  const worker = async () => {
    while (i < due.length && Date.now() - started < CRON_BUDGET_MS) {
      const job = due[i++];
      const r = await syncTracker(job.row, job.link, job.prev, memo);
      checked++; added += r.added; if (!r.state.ok) failed++;
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return { linked: live.size, due: due.length, checked, added, failed, removed: stale.length };
}

/** App, signed in: check this user's linked trackers now (each at most every 2 minutes). */
async function runUser(userId: string) {
  const [rows, states] = await Promise.all([linkedTrackers(userId), loadStates(userId)]);
  const stateOf = new Map(states.map((s) => [s.tracker_id, s]));
  const memo = new Map<string, Promise<Activity>>();
  const results: Record<string, { ok: boolean; error: string | null; checkedAt: string | null; activeDays: number; added: number }> = {};
  for (const row of rows) {
    const link = linkOf(row);
    if (!link) continue;
    let st = stateOf.get(row.key), added = 0;
    const fresh = st && st.link_key === linkKey(link) && st.checked_at && Date.now() - Date.parse(st.checked_at) < APP_RECHECK_MS;
    if (!fresh) ({ state: st, added } = await syncTracker(row, link, st, memo));
    results[row.key] = { ok: st!.ok, error: st!.error, checkedAt: st!.checked_at, activeDays: st!.active_days, added };
  }
  return { results };
}

/* ---------------- HTTP entry ---------------- */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
function sameSecret(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function userFrom(req: Request): Promise<string | null> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || token.split('.').length !== 3) return null;
  const res = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { apikey: secretKey(), Authorization: `Bearer ${token}` } });
  if (!res.ok) { await res.body?.cancel(); return null; }
  const user = await res.json();
  return user && user.id ? String(user.id) : null;
}

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  try {
    if (sameSecret(req.headers.get('x-cron-secret') || '', secret('REMINDER_CRON_SECRET'))) return json(200, await runAll());
    let body: { action?: unknown; src?: unknown; user?: unknown; tz?: unknown } = {};
    try { body = await req.json(); } catch { /* empty body */ }
    if (body.action === 'lookup') {
      const src = String(body.src || ''), user = body.user;
      if (!SOURCES.includes(src) || !validHandle(user)) return json(400, { error: 'bad_request' });
      try {
        const act = await collect(src, user, validTz(body.tz));
        return json(200, { ok: true, days: act.days, latest: act.latest, activeDays: Object.keys(act.days).length });
      } catch (err) {
        if (err instanceof SourceError) return json(err.code === 'not_found' ? 404 : 502, { error: err.code });
        throw err;
      }
    }
    if (body.action === 'sync') {
      const userId = await userFrom(req);
      if (!userId) return json(401, { error: 'unauthorized' });
      return json(200, await runUser(userId));
    }
    return json(400, { error: 'bad_request' });
  } catch (err) {
    console.error(err);
    return json(500, { error: 'failed' });
  }
}

if (DENO) DENO.serve(handle);
