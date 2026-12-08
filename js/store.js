/* =========================================================================
   Lifelogs — data store
   All data lives on-device in localStorage. Nothing is sent anywhere.
   ========================================================================= */
(function () {
  'use strict';

  const KEY = 'pulse.v1';
  const VERSION = 1;

  /* ---------------- Date helpers (local time, YYYY-MM-DD keys) ------------- */
  const pad = (n) => String(n).padStart(2, '0');
  const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return toKey(d); };
  const todayKey = () => toKey(new Date());
  const diffDays = (a, b) => Math.round((fromKey(b) - fromKey(a)) / 86400000); // b - a
  const weekday = (k) => fromKey(k).getDay(); // 0 = Sun

  const dates = { toKey, fromKey, addDays, todayKey, diffDays, weekday };

  /* ---------------- Tracker types ---------------- */
  // Every type knows how to judge "done" and a 0..1 intensity score.
  const TYPES = {
    check:    { label: 'Habit',    desc: 'Done or not done',          hasTarget: false, unit: '' },
    count:    { label: 'Counter',  desc: 'Count up to a daily goal',   hasTarget: true,  unit: 'times' },
    duration: { label: 'Duration', desc: 'Minutes spent',              hasTarget: true,  unit: 'min' },
    number:   { label: 'Measure',  desc: 'Log a value (weight, steps)', hasTarget: false, unit: '' },
    rating:   { label: 'Rating',   desc: 'Rate 1–5 (mood, energy)',    hasTarget: false, unit: '' },
    note:     { label: 'Journal',  desc: 'Free-form daily notes',      hasTarget: false, unit: '' },
  };

  function isDone(t, v) {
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
  function score(t, v) {
    if (v == null || v === '') return 0;
    switch (t.type) {
      case 'count':
      case 'duration': return Math.max(0, Math.min(1, Number(v) / (Number(t.target) || 1)));
      case 'rating': return Number(v) / 5;
      default: return isDone(t, v) ? 1 : 0;
    }
  }
  const isScheduled = (t, k) => !t.days || t.days.length === 0 || t.days.includes(weekday(k));

  /* ---------------- State ---------------- */
  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

  function defaults() {
    return {
      version: VERSION,
      settings: {
        name: '',
        theme: 'auto',      // auto | light | dark
        accent: 6,          // categorical slot index
        density: 'comfortable',
        weekStart: 1,       // 0 = Sunday, 1 = Monday
        quotes: true,
        celebrate: true,
        haptics: true,
      },
      trackers: [],
      entries: {},          // { 'YYYY-MM-DD': { trackerId: value } }
      tasks: [],            // one-off to-dos: { id, title, done, doneOn, remindAt, createdAt }
    };
  }

  const listeners = new Set();
  let saveTimer = null;

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return defaults();
      return migrate(JSON.parse(raw));
    } catch (e) {
      // Never let the fresh state overwrite unreadable data: keep a copy to recover from.
      try { const raw = localStorage.getItem(KEY); if (raw) localStorage.setItem(KEY + '.unreadable', raw); } catch (_) {}
      console.warn('Lifelogs: could not read saved data, starting fresh (a copy was kept as pulse.v1.unreadable).', e);
      return defaults();
    }
  }
  /* ---------------- Validation ----------------
     Everything that enters state (saved data, imported files, other tabs, cloud sync)
     passes through these, so a malformed or hostile file can never brick the app. */
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isDayKey = (k) => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k) &&
    k >= '1970-01-01' && k <= '2999-12-31' && toKey(fromKey(k)) === k;
  const cleanStr = (v, max) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '').slice(0, max);
  const cleanPos = (v, dflt) => { const n = Number(v); return v !== '' && v !== null && typeof v !== 'boolean' && Number.isFinite(n) && n > 0 && n <= 1e9 ? n : dflt; };
  const cleanId = (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) && v !== '__proto__' ? v : '');
  /** Coerce a stored value to what its tracker type expects (undefined = drop it). */
  function coerceValue(t, v) {
    v = cleanValue(v);
    if (v === undefined || !t) return v;
    switch (t.type) {
      case 'check': return v ? true : undefined;
      case 'note': return typeof v === 'string' ? v : undefined;
      case 'rating': { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 5 ? n : undefined; }
      default: { const n = typeof v === 'boolean' || v === '' ? NaN : Number(v); return Number.isFinite(n) ? n : undefined; }
    }
  }

  function cleanTracker(t) {
    if (!isObj(t)) return null;
    const id = cleanId(t.id);
    if (!id) return null;
    const out = {
      id,
      name: cleanStr(t.name, 80).trim() || 'Untitled',
      icon: cleanStr(t.icon, 16) || '✨',
      color: Number.isInteger(Number(t.color)) && t.color >= 0 && t.color <= 7 ? Number(t.color) : 0,
      type: typeof t.type === 'string' && own(TYPES, t.type) ? t.type : 'check',
      target: cleanPos(t.target, 1),
      unit: cleanStr(t.unit, 24),
      step: cleanPos(t.step, 1),
      days: Array.isArray(t.days) ? [...new Set(t.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [],
      archived: t.archived === true,
    };
    if (isDayKey(t.createdAt)) out.createdAt = t.createdAt;
    const link = cleanLink(t.link, out.type);
    if (link) out.link = link;
    return out;
  }
  /** Auto-update from a public coding profile: { src, user, tz }. Habit and counter trackers only. */
  const LINK_SOURCES = ['leetcode', 'codeforces', 'codechef', 'gfg'];
  function cleanLink(l, type) {
    if (!isObj(l) || !LINK_SOURCES.includes(l.src) || !['check', 'count'].includes(type)) return null;
    if (typeof l.user !== 'string' || !/^[A-Za-z0-9_.-]{1,40}$/.test(l.user)) return null;
    return { src: l.src, user: l.user, tz: cleanStr(l.tz, 64) || 'UTC' };
  }
  /** ISO timestamp (UTC) or null. Always re-serialised so string comparison works on the server. */
  function cleanInstant(v) {
    if (typeof v !== 'string' || v.length > 40) return null;
    const t = Date.parse(v);
    return Number.isFinite(t) && t >= 0 && t < 32503680000000 ? new Date(t).toISOString() : null;
  }
  function cleanTask(t) {
    if (!isObj(t)) return null;
    const id = cleanId(t.id), title = cleanStr(t.title, 200).replace(/\s+/g, ' ').trim();
    if (!id || !title) return null;
    const done = t.done === true;
    return {
      id, title, done,
      doneOn: done && isDayKey(t.doneOn) ? t.doneOn : null,
      remindAt: cleanInstant(t.remindAt),
      createdAt: cleanInstant(t.createdAt) || new Date().toISOString(),
    };
  }
  function cleanValue(v) {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return Number.isFinite(v) && Math.abs(v) <= 1e12 ? v : undefined;
    if (typeof v === 'string') return v.slice(0, 20000);
    return undefined;
  }
  function cleanSettings(s, base) {
    const out = Object.assign({}, base);
    if (!isObj(s)) return out;
    if (own(s, 'name')) out.name = cleanStr(s.name, 60);
    if (['auto', 'light', 'dark'].includes(s.theme)) out.theme = s.theme;
    if (Number.isInteger(s.accent) && s.accent >= 0 && s.accent <= 7) out.accent = s.accent;
    if (['comfortable', 'compact'].includes(s.density)) out.density = s.density;
    if (s.weekStart === 0 || s.weekStart === 1) out.weekStart = s.weekStart;
    for (const k of ['quotes', 'celebrate', 'haptics']) if (typeof s[k] === 'boolean') out[k] = s[k];
    return out;
  }
  function cleanEntries(e) {
    const out = {};
    if (!isObj(e)) return out;
    for (const day of Object.keys(e)) {
      if (!isDayKey(day) || !isObj(e[day])) continue;
      const row = {};
      for (const id of Object.keys(e[day])) {
        const v = cleanValue(e[day][id]);
        if (cleanId(id) && v !== undefined) row[id] = v;
      }
      if (Object.keys(row).length) out[day] = row;
    }
    return out;
  }
  function migrate(s) {
    if (!isObj(s)) s = {};
    const seen = new Set();
    const trackers = (Array.isArray(s.trackers) ? s.trackers : []).map(cleanTracker)
      .filter((t) => t && !seen.has(t.id) && seen.add(t.id));
    const entries = cleanEntries(s.entries);
    const byId = new Map(trackers.map((t) => [t.id, t]));
    for (const day of Object.keys(entries)) {
      for (const id of Object.keys(entries[day])) {
        const v = coerceValue(byId.get(id), entries[day][id]);
        if (v === undefined) delete entries[day][id]; else entries[day][id] = v;
      }
      if (!Object.keys(entries[day]).length) delete entries[day];
    }
    const taskIds = new Set();
    const tasks = (Array.isArray(s.tasks) ? s.tasks : []).map(cleanTask)
      .filter((t) => t && !taskIds.has(t.id) && taskIds.add(t.id));
    return {
      version: VERSION,
      settings: cleanSettings(s.settings, defaults().settings),
      trackers,
      entries,
      tasks,
    };
  }
  // Load only after the validators above exist (they're consts, so order matters).
  let state = load();

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(KEY, JSON.stringify(state)); }
      catch (e) { emit('error', 'Storage is full or unavailable — export a backup.'); }
    }, 120);
  }
  function emit(type, detail) { listeners.forEach((fn) => fn(type, detail)); }
  function commit(type, detail) { persist(); emit(type || 'change', detail); }

  /* ---------------- Public API ---------------- */
  const Store = {
    TYPES, dates, isDone, score, isScheduled, uid,
    clean: { tracker: cleanTracker, value: cleanValue, coerce: coerceValue, settings: cleanSettings, isDayKey, id: cleanId, task: cleanTask, link: cleanLink },
    LINK_SOURCES,

    get state() { return state; },
    get settings() { return state.settings; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    flush() {
      clearTimeout(saveTimer);
      try { localStorage.setItem(KEY, JSON.stringify(state)); }
      catch (e) { emit('error', 'Storage is full or unavailable — export a backup.'); }
    },
    /** Persist + notify after direct state mutation (used by cloud sync). */
    touch(type = 'change') { commit(type); },

    /* Settings */
    setSetting(key, value) { state.settings[key] = value; commit('settings', key); },

    /* Trackers */
    trackers({ includeArchived = false } = {}) {
      return state.trackers.filter((t) => includeArchived || !t.archived);
    },
    tracker(id) { return state.trackers.find((t) => t.id === id); },
    addTracker(data) {
      const t = Object.assign({
        id: uid(), name: 'New tracker', icon: '✨', color: 0, type: 'check',
        target: 1, unit: '', step: 1, days: [], archived: false,
        createdAt: todayKey(),
      }, data);
      const link = cleanLink(t.link, t.type);
      if (link) t.link = link; else delete t.link;
      state.trackers.push(t);
      commit('trackers');
      return t;
    },
    updateTracker(id, patch) {
      const t = this.tracker(id); if (!t) return;
      Object.assign(t, patch);
      const link = cleanLink(t.link, t.type);
      if (link) t.link = link; else delete t.link;
      commit('trackers');
    },
    /** Fill in days from a linked profile ({ day: { n, last } }). Only days with solves newer than
        `mark` are touched; habits get ticked, counters raised to the number solved (never lowered).
        Returns how many days changed. */
    autoFill(id, days, mark = null) {
      const t = this.tracker(id); if (!t || !days) return 0;
      let changed = 0;
      for (const k of Object.keys(days)) {
        const e = days[k];
        if (!isDayKey(k) || !e || (mark != null && !(e.last > mark))) continue;
        const cur = this.get(k, id), n = Number(e.n) || 1;
        if (t.type === 'check' ? cur : Number(cur) >= n) continue;
        (state.entries[k] ||= {})[id] = t.type === 'check' ? true : n;
        changed++;
      }
      if (changed) commit('auto', { id });
      return changed;
    },
    removeTracker(id) {
      const idx = state.trackers.findIndex((t) => t.id === id);
      if (idx < 0) return null;
      const [removed] = state.trackers.splice(idx, 1);
      const values = {};
      for (const k in state.entries) {
        if (id in state.entries[k]) { values[k] = state.entries[k][id]; delete state.entries[k][id]; }
      }
      commit('trackers');
      return { tracker: removed, index: idx, values };
    },
    restoreTracker({ tracker, index, values }) {
      state.trackers.splice(index, 0, tracker);
      for (const k in values) (state.entries[k] ||= {})[tracker.id] = values[k];
      commit('trackers');
    },
    moveTracker(id, toIndex) {
      const from = state.trackers.findIndex((t) => t.id === id);
      if (from < 0) return;
      const [t] = state.trackers.splice(from, 1);
      state.trackers.splice(Math.max(0, Math.min(toIndex, state.trackers.length)), 0, t);
      commit('trackers');
    },

    /* Entries */
    get(k, id) { return state.entries[k] ? state.entries[k][id] : undefined; },
    set(k, id, value) {
      const empty = value == null || value === '' || value === false || (typeof value === 'number' && value === 0 && this.tracker(id)?.type !== 'number');
      if (empty) {
        if (state.entries[k]) { delete state.entries[k][id]; if (!Object.keys(state.entries[k]).length) delete state.entries[k]; }
      } else {
        (state.entries[k] ||= {})[id] = value;
      }
      commit('entry', { key: k, id });
    },

    /* To-do tasks (one-off; ticked ones are cleared the next day) */
    tasks() { return state.tasks; },
    task(id) { return state.tasks.find((t) => t.id === id); },
    addTask(title, remindAt = null) {
      const t = cleanTask({ id: uid(), title, remindAt, createdAt: new Date().toISOString() });
      if (!t) return null;
      state.tasks.push(t);
      commit('tasks');
      return t;
    },
    updateTask(id, patch) {
      const i = state.tasks.findIndex((t) => t.id === id);
      if (i < 0) return null;
      const next = cleanTask(Object.assign({}, state.tasks[i], patch, { id }));
      if (!next) return null;
      if (next.done && !next.doneOn) next.doneOn = todayKey();
      state.tasks[i] = next;
      commit('tasks');
      return next;
    },
    removeTask(id) {
      const i = state.tasks.findIndex((t) => t.id === id);
      if (i < 0) return null;
      const [task] = state.tasks.splice(i, 1);
      commit('tasks');
      return { task, index: i };
    },
    restoreTask({ task, index }) {
      if (!task || this.task(task.id)) return;
      state.tasks.splice(Math.min(index, state.tasks.length), 0, task);
      commit('tasks');
    },
    /** Drop tasks ticked before today. Returns true if anything was removed. */
    pruneTasks(today = todayKey()) {
      const keep = state.tasks.filter((t) => !(t.done && (!t.doneOn || t.doneOn < today)));
      if (keep.length === state.tasks.length) return false;
      state.tasks = keep;
      commit('tasks');
      return true;
    },

    /* Bulk */
    replaceAll(next) { state = migrate(next); this.flush(); emit('reset'); },
    clearAll() { const s = state.settings; state = defaults(); state.settings = s; this.flush(); emit('reset'); },
    exportJSON() { return JSON.stringify(Object.assign({ app: 'lifelogs', exportedAt: new Date().toISOString() }, state), null, 2); },
    exportCSV() {
      const ts = state.trackers;
      const keys = Object.keys(state.entries).sort();
      // Text starting with = + - @ (or tab/CR) would run as a formula in Excel/Sheets → prefix with '.
      const esc = (v) => {
        let s = v == null ? '' : String(v);
        if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
        return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const rows = [['date', ...ts.map((t) => t.name + (t.unit ? ` (${t.unit})` : ''))]];
      for (const k of keys) rows.push([k, ...ts.map((t) => { const v = state.entries[k][t.id]; return v === true ? 1 : v; })]);
      return rows.map((r) => r.map(esc).join(',')).join('\n');
    },

    /* ---------------- Analytics ---------------- */
    firstKey() {
      const keys = Object.keys(state.entries).sort();
      const created = state.trackers.map((t) => t.createdAt).filter(Boolean).sort();
      return [keys[0], created[0]].filter(Boolean).sort()[0] || todayKey();
    },

    /** Current & best streak of scheduled days completed. Today in progress doesn't break it. */
    streak(t, until = todayKey()) {
      const start = [t.createdAt, this.firstKey()].filter(Boolean).sort()[0];
      let current = 0, k = until, counting = true;
      if (isScheduled(t, k) && !isDone(t, this.get(k, t.id))) k = addDays(k, -1);
      for (let guard = 0; guard < 3660 && k >= start; guard++, k = addDays(k, -1)) {
        if (!isScheduled(t, k)) continue;
        if (isDone(t, this.get(k, t.id))) current++; else break;
      }
      let best = 0, run = 0;
      const floor = addDays(until, -3660);            // cap work at ~10 years however old the data claims to be
      for (let d = start > floor ? start : floor; d <= until; d = addDays(d, 1)) {
        if (!isScheduled(t, d)) continue;
        if (isDone(t, this.get(d, t.id))) { run++; if (run > best) best = run; }
        else if (d !== until) run = 0;
      }
      return { current, best: Math.max(best, current) };
    },

    /** Completion rate over [from, to] counting only scheduled days since creation. */
    rate(t, from, to) {
      let done = 0, total = 0;
      const start = t.createdAt && t.createdAt > from ? t.createdAt : from;
      for (let k = start; k <= to; k = addDays(k, 1)) {
        if (!isScheduled(t, k)) continue;
        total++; if (isDone(t, this.get(k, t.id))) done++;
      }
      return { done, total, pct: total ? done / total : 0 };
    },

    /** Fraction of today's scheduled trackers that are done. */
    dayProgress(k, trackers = this.trackers()) {
      const due = trackers.filter((t) => t.type !== 'note' && isScheduled(t, k) && (!t.createdAt || t.createdAt <= k));
      if (!due.length) return { done: 0, total: 0, pct: 0 };
      const done = due.filter((t) => isDone(t, this.get(k, t.id))).length;
      return { done, total: due.length, pct: done / due.length };
    },

    series(t, from, to) {
      const out = [];
      for (let k = from; k <= to; k = addDays(k, 1)) {
        const v = this.get(k, t.id);
        out.push({ key: k, value: v, done: isDone(t, v), score: score(t, v), scheduled: isScheduled(t, k) });
      }
      return out;
    },
  };

  /* ---------------- Templates ---------------- */
  Store.TEMPLATES = [
    { name: 'Drink water', icon: '💧', color: 0, type: 'count', target: 8, unit: 'glasses' },
    { name: 'Workout', icon: '🏋️', color: 1, type: 'duration', target: 30, unit: 'min', step: 5 },
    { name: 'Read', icon: '📚', color: 6, type: 'duration', target: 20, unit: 'min', step: 5 },
    { name: 'Meditate', icon: '🧘', color: 2, type: 'check' },
    { name: 'Mood', icon: '🌤️', color: 3, type: 'rating' },
    { name: 'Sleep', icon: '😴', color: 6, type: 'duration', target: 480, unit: 'min', step: 30 },
    { name: 'Steps', icon: '👟', color: 5, type: 'number', unit: 'steps', step: 1000 },
    { name: 'Weight', icon: '⚖️', color: 0, type: 'number', unit: 'kg', step: 0.1 },
    { name: 'Journal', icon: '📝', color: 4, type: 'note' },
    { name: 'No sugar', icon: '🍬', color: 7, type: 'check' },
    { name: 'Study', icon: '🎓', color: 0, type: 'duration', target: 60, unit: 'min', step: 15 },
    { name: 'Vitamins', icon: '💊', color: 2, type: 'check' },
    { name: 'Energy', icon: '⚡', color: 3, type: 'rating' },
    { name: 'Coffee', icon: '☕', color: 1, type: 'count', target: 2, unit: 'cups' },
    { name: 'Gratitude', icon: '🙏', color: 4, type: 'note' },
    { name: 'Walk', icon: '🚶', color: 5, type: 'duration', target: 30, unit: 'min', step: 10 },
  ];

  /* ---------------- Demo data ---------------- */
  Store.loadDemo = function () {
    const today = todayKey();
    const start = addDays(today, -200);
    const picks = ['Drink water', 'Workout', 'Read', 'Meditate', 'Mood', 'Sleep', 'Journal'];
    const ts = picks.map((n) => Object.assign({
      id: uid(), step: 1, days: [], archived: false, createdAt: start, target: 1, unit: '',
    }, Store.TEMPLATES.find((x) => x.name === n)));
    ts.find((t) => t.name === 'Workout').days = [1, 2, 3, 4, 5];
    const entries = {};
    const notes = ['Felt focused today.', 'Great run in the park 🌳', 'Tired but kept going.', 'Learned something new.', 'Cooked dinner with friends.', 'Quiet, restful day.'];
    let seed = 42;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = start, i = 0; k < today; k = addDays(k, 1), i++) {
      const momentum = 0.55 + 0.35 * (i / 200); // habits improve over time
      const e = {};
      for (const t of ts) {
        if (!isScheduled(t, k)) continue;
        const r = rnd();
        switch (t.name) {
          case 'Drink water': e[t.id] = Math.max(0, Math.round(4 + rnd() * 6 * momentum)); break;
          case 'Workout': if (r < momentum) e[t.id] = 20 + Math.round(rnd() * 40); break;
          case 'Read': if (r < momentum + .05) e[t.id] = 5 + Math.round(rnd() * 40); break;
          case 'Meditate': if (r < momentum - .05) e[t.id] = true; break;
          case 'Mood': e[t.id] = Math.max(1, Math.min(5, Math.round(2.4 + momentum * 1.6 + (rnd() - .5) * 2.2))); break;
          case 'Sleep': e[t.id] = 360 + Math.round(rnd() * 150 * momentum / 0.75 / 10) * 10; break;
          case 'Journal': if (r < .35) e[t.id] = notes[Math.floor(rnd() * notes.length)]; break;
        }
      }
      if (Object.keys(e).length) entries[k] = e;
    }
    state.trackers = ts;
    state.entries = entries;
    this.flush();
    emit('reset');
  };

  // Another tab on this device changed the data → reload so tabs never overwrite each other.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return;
    try { state = migrate(JSON.parse(e.newValue)); emit('remote', 'tab'); } catch (_) {}
  });

  window.PulseStore = Store;
})();
