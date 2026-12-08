// =============================================================================
// Lifelogs — reminders (Supabase Edge Function, Deno)
//
// Called every minute by pg_cron (see supabase/reminders.sql). It sends:
// - the daily check-in: for each device with the daily reminder on, at its
//   chosen local time, only if something is still left to log today;
// - to-do reminders: for each open task whose reminder time has come, to every
//   registered device of that user (each task reminder is sent once).
//
// A signed-in user can also call it with their own token to get a test push.
//
// No dependencies: Web Push encryption (RFC 8291) and VAPID (RFC 8292) are
// implemented with the standard Web Crypto API.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, REMINDER_CRON_SECRET, VAPID_SUBJECT (optional)
// Deploy with JWT verification OFF (the function checks its own callers).
// =============================================================================

type DenoLike = { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): unknown };
const DENO = (globalThis as unknown as { Deno?: DenoLike }).Deno;
const env = (k: string) => DENO?.env.get(k) ?? '';
/** Secrets pasted into the dashboard often pick up spaces, quotes or a "NAME=" prefix — tolerate that. */
const secret = (k: string) => env(k).trim().replace(/^[A-Z_]+\s*[=:]\s*/, '').replace(/^["']+|["']+$/g, '').trim();
const enc = new TextEncoder();

/* ---------------- encoding helpers ---------------- */
export const b64u = {
  encode(bytes: Uint8Array): string {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  decode(str: string): Uint8Array {
    const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  },
};
function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

/* ---------------- Web Push payload encryption (RFC 8291, aes128gcm) ---------------- */
export async function encryptPayload(
  p256dh: string, authSecret: string, payload: Uint8Array,
  opts: { salt?: Uint8Array; serverKeys?: CryptoKeyPair } = {},
): Promise<Uint8Array> {
  const uaPublic = b64u.decode(p256dh);
  const auth = b64u.decode(authSecret);
  if (uaPublic.length !== 65 || auth.length < 16) throw new Error('bad subscription keys');
  const salt = opts.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const server = opts.serverKeys ?? (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', server.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, server.privateKey, 256));

  const prkKey = await hmac(auth, ecdh);
  const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);

  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(payload, new Uint8Array([2]))));

  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, sealed);
}

/* ---------------- VAPID (RFC 8292) ---------------- */
const signingKeys = new Map<string, CryptoKey>();
export async function vapidAuthorization(endpoint: string, subject: string, publicKey: string, privateKey: string): Promise<string> {
  let key = signingKeys.get(privateKey);
  if (!key) {
    const pub = b64u.decode(publicKey);
    key = await crypto.subtle.importKey(
      'jwk',
      { kty: 'EC', crv: 'P-256', d: privateKey, x: b64u.encode(pub.slice(1, 33)), y: b64u.encode(pub.slice(33, 65)), ext: true },
      { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'],
    );
    signingKeys.set(privateKey, key);
  }
  const head = b64u.encode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u.encode(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${claims}`)));
  return `vapid t=${head}.${claims}.${b64u.encode(sig)}, k=${publicKey}`;
}

/** Checks the VAPID secrets before any push: valid base64url, right sizes, and both halves of the same pair. */
class ConfigError extends Error {}
let vapidChecked = '';
export async function checkVapid(publicKey: string, privateKey: string): Promise<void> {
  if (!publicKey || !privateKey) throw new ConfigError('vapid_missing');
  if (vapidChecked === publicKey + privateKey) return;
  let pub: Uint8Array, priv: Uint8Array;
  try { pub = b64u.decode(publicKey); priv = b64u.decode(privateKey); } catch { throw new ConfigError('vapid_invalid'); }
  if (pub.length !== 65 || pub[0] !== 4 || priv.length !== 32) throw new ConfigError('vapid_invalid');
  try {
    const sk = await crypto.subtle.importKey('jwk',
      { kty: 'EC', crv: 'P-256', d: privateKey, x: b64u.encode(pub.slice(1, 33)), y: b64u.encode(pub.slice(33, 65)), ext: true },
      { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const pk = await crypto.subtle.importKey('raw', pub, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const probe = enc.encode('lifelogs');
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, sk, probe);
    if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pk, sig, probe))) throw new ConfigError('vapid_pair_mismatch');
  } catch (err) {
    throw err instanceof ConfigError ? err : new ConfigError('vapid_pair_mismatch');
  }
  vapidChecked = publicKey + privateKey;
}

/** Only real browser push services — never let a stored endpoint point anywhere else. */
export function isPushEndpoint(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    const h = u.hostname;
    return h === 'fcm.googleapis.com' || h === 'updates.push.services.mozilla.com' || h === 'push.services.mozilla.com' ||
      h === 'web.push.apple.com' || h.endsWith('.push.apple.com') || h.endsWith('.notify.windows.com');
  } catch { return false; }
}

/* ---------------- tracker logic (mirrors js/store.js) ---------------- */
type Tracker = { id: string; name?: string; icon?: string; type?: string; target?: number; days?: number[]; archived?: boolean; createdAt?: string; order?: number };

export function isDone(t: Tracker, v: unknown): boolean {
  if (v == null || v === '') return false;
  switch (t.type) {
    case 'check': return !!v;
    case 'count':
    case 'duration': return Number(v) >= (Number(t.target) || 1);
    case 'number': return Number.isFinite(Number(v));
    case 'rating': return Number(v) > 0;
    case 'note': return String(v).trim().length > 0;
    default: return !!v;
  }
}
function weekdayOf(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
/** Which of today's scheduled trackers are still open. */
export function dayStatus(trackers: Tracker[], values: Record<string, unknown>, day: string) {
  const wd = weekdayOf(day);
  const due = trackers
    .filter((t) => t && t.archived !== true && t.type !== 'note')
    .filter((t) => !Array.isArray(t.days) || t.days.length === 0 || t.days.includes(wd))
    .filter((t) => !t.createdAt || t.createdAt <= day)
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
  const left = due.filter((t) => !isDone(t, values[t.id]));
  return { total: due.length, done: due.length - left.length, left };
}
const label = (t: Tracker) => `${t.icon ? t.icon + ' ' : ''}${String(t.name || 'Tracker').slice(0, 40)}`;
export function buildMessage(status: { total: number; done: number; left: Tracker[] }): { title: string; body: string } | null {
  const { total, done, left } = status;
  if (!total || !left.length) return null;
  const names = left.map(label);
  const list = names.length === 1 ? names[0]
    : names.length <= 3 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
      : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
  const title = done ? `${done} of ${total} done, ${left.length} to go` : 'Time for your daily check-in';
  const body = `${list} ${names.length === 1 ? 'is' : 'are'} still open for today. Tap to log ${names.length === 1 ? 'it' : 'them'}.`;
  return { title, body };
}

/** Local date/time in the device's time zone. */
export function localNow(now: Date, tz: string) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  } catch {
    return localNow(now, 'UTC');
  }
  const g = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return { day: `${g('year')}-${g('month')}-${g('day')}`, minutes: Number(g('hour')) * 60 + Number(g('minute')) };
}
const minutesOf = (t: string) => { const [h, m] = String(t || '20:00').split(':').map(Number); return (h || 0) * 60 + (m || 0); };

/* ---------------- Supabase REST (service access, bypasses RLS) ---------------- */
function secretKey(): string {
  try { const k = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default; if (k) return k; } catch { /* fall through */ }
  return env('SUPABASE_SERVICE_ROLE_KEY');
}
function restHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const key = secretKey();
  const h: Record<string, string> = { apikey: key, 'Content-Type': 'application/json', ...extra };
  if (key.startsWith('eyJ')) h.Authorization = `Bearer ${key}`;   // legacy JWT-style service_role key
  return h;
}
async function rest(path: string, init: RequestInit = {}) {
  const res = await fetch(`${env('SUPABASE_URL')}/rest/v1/${path}`, { ...init, headers: restHeaders((init.headers as Record<string, string>) || {}) });
  if (!res.ok) throw new Error(`REST ${res.status}: ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string; remind_at: string; tz: string; last_sent_on: string | null; daily?: boolean };
type PushOpts = { tag?: string; topic?: string };

async function userDay(userId: string, day: string) {
  const uid = encodeURIComponent(userId);
  const trackers = await rest(`pulse_items?select=key,data&user_id=eq.${uid}&kind=eq.tracker&deleted=is.false`) as { key: string; data: Tracker }[];
  const entries = await rest(`pulse_items?select=key,data&user_id=eq.${uid}&kind=eq.entry&deleted=is.false&key=like.${encodeURIComponent(day + '|*')}`) as { key: string; data: { v: unknown } }[];
  const values: Record<string, unknown> = {};
  for (const e of entries) values[e.key.slice(e.key.indexOf('|') + 1)] = e.data && e.data.v;
  return dayStatus(trackers.map((r) => ({ ...(r.data || {}), id: r.key })), values, day);
}

/** Push services want "mailto:…" or "https://…"; accept a bare email too. */
function vapidSubject(): string {
  const s = secret('VAPID_SUBJECT');
  if (/^(mailto:\S+@\S+|https:\/\/\S+)$/i.test(s)) return s;
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)) return `mailto:${s}`;
  return 'mailto:reminders@lifelogs.app';
}

export async function send(sub: Sub, message: { title: string; body: string }, opts: PushOpts = {}): Promise<number> {
  if (!isPushEndpoint(sub.endpoint)) return 410;   // treat as gone; row gets removed
  const payload = enc.encode(JSON.stringify({ ...message, url: './#today', tag: opts.tag || 'lifelogs-daily' }));
  const body = await encryptPayload(sub.p256dh, sub.auth, payload);
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
      // Topic: a newer message with the same topic replaces an undelivered older one (so one per task).
      TTL: '14400', Urgency: opts.topic ? 'high' : 'normal', Topic: opts.topic || 'lifelogs-daily',
      Authorization: await vapidAuthorization(sub.endpoint, vapidSubject(), secret('VAPID_PUBLIC_KEY'), secret('VAPID_PRIVATE_KEY')),
    },
    body,
  });
  await res.body?.cancel();
  return res.status;
}
const gone = (status: number) => status === 404 || status === 410;
const removeSub = (id: string) => rest(`lifelogs_push?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
const markSent = (id: string, day: string) => rest(`lifelogs_push?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ last_sent_on: day }) });

/** Cron run: every device whose reminder time has arrived (within the last hour) and hasn't had today's yet. */
async function runScheduled() {
  const subs = await rest('lifelogs_push?select=*') as Sub[];
  const tasks = await runTasks(subs).catch((err) => { console.error('task reminders failed', err); return { sent: 0, failed: -1 }; });
  const now = new Date();
  const statusCache = new Map<string, Awaited<ReturnType<typeof userDay>>>();
  let sent = 0, skipped = 0, removed = 0;
  for (const sub of subs) {
    const local = localNow(now, sub.tz);
    const at = minutesOf(sub.remind_at);
    if (sub.daily === false) continue;   // device only registered for to-do reminders
    if (sub.last_sent_on === local.day || local.minutes < at || local.minutes - at >= 60) continue;
    try {
      const k = `${sub.user_id}|${local.day}`;
      if (!statusCache.has(k)) statusCache.set(k, await userDay(sub.user_id, local.day));
      const msg = buildMessage(statusCache.get(k)!);
      if (!msg) { skipped++; await markSent(sub.id, local.day); continue; }   // all done (or nothing due): stay quiet
      const status = await send(sub, msg);
      if (gone(status)) { removed++; await removeSub(sub.id); }
      else if (status >= 200 && status < 300) { sent++; await markSent(sub.id, local.day); }
      else console.warn('push failed', status);
    } catch (err) { console.error('reminder error', err); }
  }
  return { sent, skipped, removed, tasks };
}

/* ---------------- To-do reminders ---------------- */
type TaskRow = { user_id: string; key: string; data: { title?: unknown; remindAt?: unknown; done?: unknown } };
export const taskTopic = (key: string) => ('t' + key.replace(/[^A-Za-z0-9_-]/g, '')).slice(0, 32);

/** Tasks whose reminder time is in the last hour, not done, not yet sent → push to all the user's devices. */
async function runTasks(subs: Sub[]) {
  const now = Date.now();
  const from = new Date(now - 60 * 60000).toISOString(), to = new Date(now).toISOString();
  const due = await rest(
    `pulse_items?select=user_id,key,data&kind=eq.task&deleted=is.false&data->>done=eq.false` +
    `&data->>remindAt=gte.${encodeURIComponent(from)}&data->>remindAt=lte.${encodeURIComponent(to)}&limit=1000`,
  ) as TaskRow[];
  let sent = 0, failed = 0;
  for (const task of due) {
    const remindAt = String(task.data?.remindAt || '');
    const title = String(task.data?.title || '').slice(0, 120).trim();
    if (!remindAt || !title) continue;
    // Claim it first (primary key = user + task + time) so overlapping runs never send twice.
    const claimed = await rest('lifelogs_task_sent?on_conflict=user_id,task_key,remind_at', {
      method: 'POST',
      headers: { Prefer: 'return=representation,resolution=ignore-duplicates' },
      body: JSON.stringify({ user_id: task.user_id, task_key: task.key, remind_at: remindAt }),
    }) as unknown[];
    if (!claimed || !claimed.length) continue;
    const mine = subs.filter((s) => s.user_id === task.user_id);
    let ok = 0, retry = false;
    for (const sub of mine) {
      try {
        const status = await send(sub, { title: `🔔 ${title}`, body: 'Reminder from your to-do list' }, { tag: `lifelogs-task-${task.key}`.slice(0, 64), topic: taskTopic(task.key) });
        if (gone(status)) await removeSub(sub.id);
        else if (status >= 200 && status < 300) ok++;
        else { retry = true; console.warn('task push failed', status); }
      } catch (err) { retry = true; console.error('task push error', err); }
    }
    if (ok) sent++;
    else if (retry) {
      // Nothing got through: release the claim so the next run (a minute later) tries again.
      failed++;
      await rest(`lifelogs_task_sent?user_id=eq.${encodeURIComponent(task.user_id)}&task_key=eq.${encodeURIComponent(task.key)}&remind_at=eq.${encodeURIComponent(remindAt)}`, { method: 'DELETE' }).catch(() => {});
    }
  }
  // Housekeeping once an hour: forget claims older than a week.
  if (new Date(now).getUTCMinutes() === 0) {
    await rest(`lifelogs_task_sent?sent_at=lt.${encodeURIComponent(new Date(now - 7 * 864e5).toISOString())}`, { method: 'DELETE' }).catch(() => {});
  }
  return { sent, failed, due: due.length };
}

/** "Send test" from the app: every device of the signed-in user gets a notification now. */
async function runTest(userId: string) {
  const subs = await rest(`lifelogs_push?select=*&user_id=eq.${encodeURIComponent(userId)}`) as Sub[];
  let sent = 0, removed = 0;
  const rejected: number[] = [];   // push-service status codes, so the app can say why
  for (const sub of subs) {
    try {
      const local = localNow(new Date(), sub.tz);
      const msg = buildMessage(await userDay(userId, local.day));
      const at = String(sub.remind_at || '20:00').slice(0, 5);
      const status = await send(sub, {
        title: 'Reminders are on ✓',
        body: msg ? `At ${at} you’ll get a nudge like: “${msg.body}”` : `You’ll get a nudge at ${at} on days when something is still left to log.`,
      });
      if (gone(status)) { removed++; await removeSub(sub.id); }
      else if (status >= 200 && status < 300) sent++;
      else { rejected.push(status); console.warn('test push rejected', status); }
    } catch (err) {
      if (err instanceof ConfigError) throw err;
      rejected.push(0);
      console.error('test push error', err);
    }
  }
  return { sent, devices: subs.length, removed, rejected };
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

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const pub = secret('VAPID_PUBLIC_KEY'), priv = secret('VAPID_PRIVATE_KEY');
  try {
    if (sameSecret(req.headers.get('x-cron-secret') || '', secret('REMINDER_CRON_SECRET'))) {
      await checkVapid(pub, priv);
      return json(200, await runScheduled());
    }
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token || token.split('.').length !== 3) return json(401, { error: 'unauthorized' });
    const res = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { apikey: secretKey(), Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      console.warn('auth check failed', res.status, (await res.text()).slice(0, 200));
      return json(401, { error: 'unauthorized', auth: res.status });
    }
    const user = await res.json();
    if (!user || !user.id) return json(401, { error: 'unauthorized' });
    await checkVapid(pub, priv);
    // The app sends the public key it subscribed with; a different key in Supabase means every push is refused.
    let body: { vapid?: unknown } = {};
    try { body = await req.json(); } catch { /* empty body is fine */ }
    if (typeof body.vapid === 'string' && body.vapid && body.vapid !== pub) return json(500, { error: 'vapid_app_mismatch' });
    return json(200, await runTest(user.id));
  } catch (err) {
    console.error(err);
    if (err instanceof ConfigError) return json(500, { error: err.message });
    return json(500, { error: 'reminder run failed' });
  }
}

if (DENO) DENO.serve(handle);
