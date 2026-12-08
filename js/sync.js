/* =========================================================================
   Lifelogs — account sync (Supabase)

   Design
   - Local-first: the app always reads/writes localStorage instantly and works
     offline. Sync runs in the background.
   - Data is split into small items: one per tracker, one per (day, tracker)
     entry, plus one settings item. Each is a row in `pulse_items`.
   - We keep a snapshot of what the server last confirmed for each item. Any
     local item that differs from its snapshot is a pending change → pushed.
     Items in the snapshot but gone locally → pushed as deletions (tombstones).
   - Pull = "rows changed since my cursor" (server-side timestamps). Remote rows
     are applied unless that item has a pending local change (then the local
     edit wins and is pushed next) — per-item last-writer-wins.
   - Realtime subscription applies other devices' changes within a second.
   ========================================================================= */
(function () {
  'use strict';

  const S = window.PulseStore;
  const C = S.clean;
  const cfg = window.PULSE_CONFIG || {};
  const TABLE = 'pulse_items';
  const META_KEY = 'pulse.sync.v1';
  const PAGE = 1000;
  const BATCH = 500;
  const OVERLAP_MS = 15000;            // re-read a small window to never miss late commits
  const SYNCED_SETTINGS = ['name', 'accent', 'weekStart', 'quotes', 'celebrate'];  // theme/density/haptics stay per-device

  const configured = !!(cfg.supabaseUrl && cfg.supabaseKey);
  const available = configured && !!(window.supabase && window.supabase.createClient);

  let client = null;
  let user = null;
  let channel = null;
  let meta = loadMeta();
  let status = !configured ? 'disabled' : !available ? 'unavailable' : 'signed-out';
  let lastError = null;
  let running = false, rerun = false, timer = null, pollTimer = null;
  let firstSyncing = false;             // the "combine your data?" step is in progress
  let gen = 0;                          // bumps on every sign-in/out; stale async work checks it and bails
  let handlingUser = Promise.resolve();
  let tasksBlocked = false;             // server schema predates to-do tasks (supabase/reminders.sql not re-run yet)
  const listeners = new Set();

  /* ---------------- persistence of sync metadata ---------------- */
  function loadMeta() {
    // userId = account this device is synced with. ownerId = account the local data came from
    // (kept after a "keep my data" sign-out so it's never silently merged into someone else's account).
    const base = { userId: null, ownerId: null, cursor: null, snap: {}, lastSyncedAt: null };
    try { const m = Object.assign(base, JSON.parse(localStorage.getItem(META_KEY) || '{}')); if (!m.snap || typeof m.snap !== 'object') m.snap = {}; return m; }
    catch (_) { return base; }
  }
  function saveMeta() { try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch (_) {} }
  function resetMeta(userId = null, ownerId = userId) { meta = { userId, ownerId, cursor: null, snap: {}, lastSyncedAt: null }; saveMeta(); }

  /* ---------------- helpers ---------------- */
  // Canonical JSON (sorted keys) — Postgres jsonb reorders keys, so compare canonically.
  function canon(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  }
  const idOf = (kind, key) => kind + ':' + key;
  const splitId = (id) => { const i = id.indexOf(':'); return { kind: id.slice(0, i), key: id.slice(i + 1) }; };
  const pick = (o, keys) => keys.reduce((a, k) => { if (o && o[k] !== undefined) a[k] = o[k]; return a; }, {});

  /** Snapshot the current local state as sync items. */
  function localItems() {
    const st = S.state, m = new Map();
    st.trackers.forEach((t, i) => m.set(idOf('tracker', t.id), { kind: 'tracker', key: t.id, data: Object.assign({}, t, { order: i }) }));
    for (const day in st.entries) {
      for (const tid in st.entries[day]) {
        const key = `${day}|${tid}`;
        m.set(idOf('entry', key), { kind: 'entry', key, data: { v: st.entries[day][tid] } });
      }
    }
    if (!tasksBlocked) {
      for (const t of st.tasks || []) {
        const { id, ...data } = t;
        m.set(idOf('task', id), { kind: 'task', key: id, data });
      }
    }
    m.set(idOf('settings', 'settings'), { kind: 'settings', key: 'settings', data: pick(st.settings, SYNCED_SETTINGS) });
    return m;
  }

  /** Local items that differ from what the server last confirmed. */
  function pendingChanges() {
    const items = localItems(), out = [];
    for (const [id, it] of items) {
      const c = canon(it.data);
      if (meta.snap[id] !== c) out.push({ id, kind: it.kind, key: it.key, data: it.data, deleted: false, c });
    }
    for (const id in meta.snap) {
      if (!items.has(id)) { const { kind, key } = splitId(id); out.push({ id, kind, key, data: null, deleted: true, c: null }); }
    }
    return out;
  }

  /* ---------------- status ---------------- */
  function setStatus(s, err) {
    status = s;
    lastError = err ? (err.message || String(err)) : null;
    if (err) console.warn('Lifelogs sync:', err);
    listeners.forEach((fn) => fn(api.info()));
  }

  /* ---------------- apply remote rows to local state ---------------- */
  function applyRemote(rows, { force = false } = {}) {
    if (!rows || !rows.length) return false;
    const st = S.state;
    const local = localItems();
    const orderOf = {};
    let changed = false, trackersTouched = false;

    for (const r of rows) {
      if (!r || !r.kind || r.key == null) continue;
      const id = idOf(r.kind, r.key);
      const localC = local.has(id) ? canon(local.get(id).data) : undefined;
      const remoteC = r.deleted ? undefined : canon(r.data);
      const pending = localC !== meta.snap[id];        // un-pushed local edit for this item
      if (pending && !force) continue;                  // local edit wins; it will be pushed
      if (remoteC === localC) {                         // already identical
        if (remoteC === undefined) delete meta.snap[id]; else meta.snap[id] = remoteC;
        continue;
      }

      if (r.kind === 'entry') {
        const bar = String(r.key).indexOf('|');
        const day = String(r.key).slice(0, bar), tid = String(r.key).slice(bar + 1);
        if (bar < 0 || !C.isDayKey(day) || !C.id(tid)) continue;   // malformed row: ignore
        const v = r.deleted || !r.data ? undefined : C.coerce(st.trackers.find((t) => t.id === tid), r.data.v);
        if (v === undefined) {
          if (st.entries[day]) { delete st.entries[day][tid]; if (!Object.keys(st.entries[day]).length) delete st.entries[day]; }
        } else {
          (st.entries[day] ||= {})[tid] = v;
        }
      } else if (r.kind === 'tracker') {
        if (!C.id(r.key)) continue;
        const idx = st.trackers.findIndex((t) => t.id === r.key);
        const t = r.deleted || !r.data ? null : C.tracker(Object.assign({}, r.data, { id: r.key }));
        if (!t) {
          if (idx >= 0) st.trackers.splice(idx, 1);
        } else {
          orderOf[t.id] = Number(r.data.order);
          if (idx >= 0) st.trackers[idx] = t; else st.trackers.push(t);
        }
        trackersTouched = true;
      } else if (r.kind === 'task') {
        if (!C.id(r.key)) continue;
        st.tasks ||= [];
        const idx = st.tasks.findIndex((t) => t.id === r.key);
        const t = r.deleted || !r.data ? null : C.task(Object.assign({}, r.data, { id: r.key }));
        if (!t) { if (idx >= 0) st.tasks.splice(idx, 1); }
        else if (idx >= 0) st.tasks[idx] = t; else st.tasks.push(t);
      } else if (r.kind === 'settings' && !r.deleted && r.data) {
        Object.assign(st.settings, pick(C.settings(r.data, st.settings), SYNCED_SETTINGS));
      } else {
        continue;                                          // unknown kind: ignore
      }
      if (remoteC === undefined) delete meta.snap[id]; else meta.snap[id] = remoteC;
      changed = true;
    }

    if (trackersTouched) {
      const pos = new Map(st.trackers.map((t, i) => [t.id, Number.isFinite(orderOf[t.id]) ? orderOf[t.id] : i]));
      st.trackers.sort((a, b) => pos.get(a.id) - pos.get(b.id));
    }
    saveMeta();
    if (changed) S.touch('remote');
    return changed;
  }

  /* ---------------- network ---------------- */
  class Stale extends Error {}
  const check = (g) => { if (g !== gen || !user) throw new Stale('account changed'); };

  async function fetchSince(cursor, g) {
    const rows = [];
    for (let from = 0; ; from += PAGE) {
      let q = client.from(TABLE)
        .select('kind,key,data,deleted,updated_at')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: true })
        .order('kind', { ascending: true })
        .order('key', { ascending: true })
        .range(from, from + PAGE - 1);
      if (cursor) q = q.gt('updated_at', new Date(Date.parse(cursor) - OVERLAP_MS).toISOString());
      const { data, error } = await q;
      check(g);
      if (error) throw error;
      rows.push(...data);
      if (data.length < PAGE) break;
    }
    return rows;
  }
  function advanceCursor(rows) {
    for (const r of rows) {
      const t = Date.parse(r.updated_at);
      if (Number.isFinite(t) && (!meta.cursor || t > Date.parse(meta.cursor))) meta.cursor = new Date(t).toISOString();
    }
    saveMeta();
  }

  async function push(g) {
    const changes = pendingChanges();
    // Tasks go in their own batches so an older database that doesn't know them can't block everything else.
    const batches = [];
    for (const group of [changes.filter((c) => c.kind !== 'task'), changes.filter((c) => c.kind === 'task')]) {
      for (let i = 0; i < group.length; i += BATCH) batches.push(group.slice(i, i + BATCH));
    }
    for (const batch of batches) {
      const rows = batch.map((c) => ({ user_id: user.id, kind: c.kind, key: c.key, data: c.data, deleted: c.deleted }));
      const { error } = await client.from(TABLE).upsert(rows, { onConflict: 'user_id,kind,key' });
      check(g);
      if (error && batch[0].kind === 'task' && error.code === '23514') {
        tasksBlocked = true;
        console.warn('Lifelogs sync: the database doesn’t accept to-do tasks yet. Re-run supabase/reminders.sql. Tasks stay on this device until then.');
        break;
      }
      if (error) throw error;
      for (const c of batch) { if (c.deleted) delete meta.snap[c.id]; else meta.snap[c.id] = c.c; }
      saveMeta();
    }
    return changes.length;
  }

  /** Pull then push. Safe to call any time; concurrent calls coalesce. */
  async function sync() {
    if (!client || !user) return;
    if (running || firstSyncing) { rerun = true; return; }
    if (navigator.onLine === false) { setStatus('offline'); return; }   // 'online' event resumes
    running = true;
    const g = gen;
    setStatus('syncing');
    // The client retries failed requests internally; if that drags on, tell the user we're waiting.
    const slow = setTimeout(() => { if (running) setStatus('offline'); }, 8000);
    try {
      const rows = await fetchSince(meta.cursor, g);
      applyRemote(rows);
      advanceCursor(rows);
      await push(g);
      meta.lastSyncedAt = new Date().toISOString(); saveMeta();
      setStatus('synced');
    } catch (err) {
      if (err instanceof Stale) return;              // signed out / switched account mid-sync: drop results
      setStatus(navigator.onLine === false ? 'offline' : 'error', navigator.onLine === false ? null : err);
    } finally {
      clearTimeout(slow);
      running = false;
      if (rerun && g === gen) { rerun = false; schedule(250); }
    }
  }
  function schedule(ms = 900) {
    clearTimeout(timer);
    timer = setTimeout(sync, ms);
  }

  /** First time this account is used on this device: decide how to combine data. */
  async function firstSync(g) {
    setStatus('syncing');
    // Local data that came from a different account (kept after its sign-out) is never merged silently.
    const foreign = !!(meta.ownerId && meta.ownerId !== user.id);
    // userId stays unset until this finishes, so an interrupted first sync asks again next time.
    resetMeta(null, meta.ownerId);
    const rows = await fetchSince(null, g);
    const remoteHasData = rows.some((r) => !r.deleted && r.kind !== 'settings');
    const st = S.state;
    const localHasData = st.trackers.length > 0 || Object.keys(st.entries).length > 0 || (st.tasks || []).length > 0;

    let mode = 'merge';
    if (localHasData && (remoteHasData || foreign) && api.onFirstSyncConflict) {
      mode = await api.onFirstSyncConflict({
        localTrackers: st.trackers.length,
        remoteTrackers: rows.filter((r) => r.kind === 'tracker' && !r.deleted).length,
        foreign,
      });
      check(g);
    }
    if (mode === 'replace' || !localHasData) {
      if (mode === 'replace' && foreign) st.settings.name = '';
      st.trackers.length = 0;
      for (const k of Object.keys(st.entries)) delete st.entries[k];
      st.tasks = [];
      applyRemote(rows, { force: true });
      S.touch('remote');
    } else {
      // Merge: account settings win; for trackers & entries the device's copy wins on conflicts.
      applyRemote(rows.filter((r) => r.kind === 'settings'), { force: true });
      applyRemote(rows.filter((r) => r.kind !== 'settings'));
    }
    advanceCursor(rows);
    await push(g);
    meta.userId = user.id; meta.ownerId = user.id;
    meta.lastSyncedAt = new Date().toISOString(); saveMeta();
    setStatus('synced');
  }

  function subscribe() {
    unsubscribe();
    try {
      channel = client
        .channel('pulse-' + user.id)
        .on('postgres_changes', { event: '*', schema: 'public', table: TABLE, filter: `user_id=eq.${user.id}` }, (payload) => {
          const row = payload && payload.new;
          if (row && row.kind && user && !firstSyncing) applyRemote([row]);
        })
        .subscribe((s) => { if (s === 'SUBSCRIBED') schedule(0); });
    } catch (err) { console.warn('Lifelogs realtime unavailable', err); }
    clearInterval(pollTimer);
    pollTimer = setInterval(() => { if (!document.hidden) sync(); }, 60000); // safety net if realtime drops
  }
  function unsubscribe() {
    clearInterval(pollTimer);
    if (channel && client) { try { client.removeChannel(channel); } catch (_) {} }
    channel = null;
  }

  async function handleUser(u) {
    if (u && user && u.id === user.id) return;          // same session refreshed
    gen++;
    if (!u) {
      if (user) unsubscribe();
      user = null;
      setStatus(configured && available ? 'signed-out' : status);
      return;
    }
    user = u;
    const g = gen;
    try {
      if (meta.userId && meta.userId !== u.id) {
        // A different account was last synced on this device (and never signed out) — don't mix their data.
        S.state.trackers.length = 0;
        for (const k of Object.keys(S.state.entries)) delete S.state.entries[k];
        S.state.tasks = [];
        S.state.settings.name = '';
        S.touch('remote');
        resetMeta(null, null);
      }
      if (meta.userId !== u.id) {
        firstSyncing = true;
        try { await firstSync(g); } finally { firstSyncing = false; }
      } else await sync();
    } catch (err) {
      if (err instanceof Stale) return;
      setStatus(navigator.onLine === false ? 'offline' : 'error', err);
    }
    if (g !== gen) return;
    subscribe();
    if (rerun) { rerun = false; schedule(250); }
  }

  const appUrl = () => location.origin + location.pathname;
  const friendly = (error) => {
    if (!error) return null;
    const m = error.message || String(error);
    if (/invalid login credentials/i.test(m)) return 'Wrong email or password.';
    if (/email not confirmed/i.test(m)) return 'Please confirm your email first — check your inbox.';
    if (/already registered|already exists/i.test(m)) return 'An account with this email already exists. Try signing in.';
    if (/password should be at least/i.test(m)) return m;
    if (/failed to fetch|network/i.test(m)) return 'Can’t reach the sync server. Check your connection.';
    return m;
  };

  /* ---------------- public API ---------------- */
  const api = {
    get configured() { return configured; },
    get available() { return available; },
    get user() { return user; },
    /** The Supabase client (for features like reminders); null when sync isn't available. */
    get client() { return client; },
    googleEnabled: !!cfg.googleSignIn,
    onFirstSyncConflict: null,   // async ({localTrackers, remoteTrackers}) => 'merge' | 'replace'
    onRecovery: null,            // called when a password-reset link was opened

    info() {
      return { status, user, email: user && user.email, lastSyncedAt: meta.lastSyncedAt, error: lastError, pending: user ? pendingChanges().length : 0 };
    },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    async signIn(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password });
      return { error: friendly(error) };
    },
    async signUp(email, password) {
      const { data, error } = await client.auth.signUp({ email, password, options: { emailRedirectTo: appUrl() } });
      if (error) return { error: friendly(error) };
      // Supabase hides whether an email already exists: an empty identities list means it does.
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) return { error: 'An account with this email already exists. Try signing in.' };
      return { needsConfirmation: !data.session };
    },
    async signInWithGoogle() {
      const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: appUrl() } });
      return { error: friendly(error) };
    },
    async resetPassword(email) {
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: appUrl() });
      return { error: friendly(error) };
    },
    async updatePassword(password) {
      const { error } = await client.auth.updateUser({ password });
      return { error: friendly(error) };
    },
    /** Sign out of this device. Optionally remove the local copy of the data. */
    async signOut({ wipe = true } = {}) {
      unsubscribe();
      clearTimeout(timer);
      const u = user;
      user = null; gen++;                // stop syncing (in-flight work sees the new gen and drops its results)
      try { await client.auth.signOut({ scope: 'local' }); } catch (_) {}
      if (wipe) { resetMeta(null, null); S.clearAll(); S.setSetting('name', ''); }
      else if (u) { meta.userId = null; meta.ownerId = u.id; saveMeta(); }
      setStatus('signed-out');
    },
    syncNow() { return sync(); },
    pendingCount() { return user ? pendingChanges().length : 0; },

    init() {
      if (!available) { setStatus(status); return; }
      client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
      });
      client.auth.onAuthStateChange((event, session) => {
        const recovery = event === 'PASSWORD_RECOVERY' && api.onRecovery;
        const u = session ? session.user : null;
        // Defer heavy work outside the auth callback; serialize user changes. The new-password
        // dialog opens only after sign-in handling, so the first-sync dialog can't replace it.
        setTimeout(() => {
          handlingUser = handlingUser.then(() => handleUser(u)).catch(() => {})
            .then(() => { if (recovery) api.onRecovery(); });
        }, 0);
      });
      // Local edits → push shortly after (debounced).
      S.subscribe((type) => { if (user && type !== 'remote') schedule(); });
      window.addEventListener('online', () => { if (user) schedule(0); });
      window.addEventListener('offline', () => { if (user) setStatus('offline'); });
      document.addEventListener('visibilitychange', () => { if (!document.hidden && user) schedule(0); });
      window.addEventListener('pagehide', () => { if (user && pendingChanges().length) sync(); });
      // Another tab on this device synced → adopt its bookkeeping so we don't re-push its work.
      window.addEventListener('storage', (e) => { if (e.key === META_KEY) meta = loadMeta(); });
    },
  };

  window.PulseSync = api;
})();
