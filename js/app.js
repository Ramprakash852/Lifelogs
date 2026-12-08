/* =========================================================================
   Lifelogs — app shell, views & interactions
   ========================================================================= */
(function () {
  'use strict';

  const S = window.PulseStore;
  const C = window.PulseCharts;
  const I = window.PulseInsights;
  const { esc } = C;
  const d = S.dates;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const view = $('#view');
  const modal = $('#modal');

  const FACES = ['😞', '😕', '😐', '🙂', '😄'];
  const FACE_LABELS = ['Awful', 'Meh', 'Okay', 'Good', 'Great'];
  const COLOR_NAMES = ['Blue', 'Orange', 'Aqua', 'Yellow', 'Pink', 'Green', 'Violet', 'Red'];
  const EMOJIS = ('✨ 💧 🏋️ 🏃 🚶 🚴 🧘 🤸 🏊 ⚽ 🎾 🧗 📚 📖 📝 ✍️ 🎓 💻 🧠 🎯 🎨 🎸 🎹 🎧 📷 🌱 🌳 🌤️ 🌙 😴 ☀️ ⚡ ❤️ 😊 🙏 💊 🍎 🥗 🥦 🍬 ☕ 🍷 🚭 📵 💰 💸 🧹 🧺 🐶 🐱 👪 💬 📞 🧴 🦷 ⚖️ 👟 🔥 ⭐ 🏆 ⏰ 📅 ✅')
    .split(' ');

  let route = 'today';
  let selected = d.todayKey();
  let lastToday = d.todayKey();
  const ui = { range: 30, detailId: null, showTable: false, showArchived: false };

  /* ======================================================================
     Formatting
     ====================================================================== */
  const fmtDuration = (m) => {
    m = Math.round(Number(m) || 0);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60), r = m % 60;
    return r ? `${h}h ${r}m` : `${h}h`;
  };
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  function fmtValue(t, v) {
    if (v == null || v === '') return '—';
    switch (t.type) {
      case 'check': return v ? 'Done' : 'Not done';
      case 'count': return `${C.compact(Number(v))}${t.unit ? ' ' + t.unit : ''}`;
      case 'duration': return fmtDuration(v);
      case 'number': return `${C.compact(Number(v))}${t.unit ? ' ' + t.unit : ''}`;
      case 'rating': return `${FACES[v - 1] || ''} ${FACE_LABELS[v - 1] || v} (${v}/5)`;
      case 'note': { const s = String(v); return s.length > 80 ? s.slice(0, 80) + '…' : s; }
      default: return String(v);
    }
  }
  function scheduleText(t) {
    const days = t.days || [];
    if (!days.length || days.length === 7) return 'Every day';
    const set = [...days].sort().join(',');
    if (set === '1,2,3,4,5') return 'Weekdays';
    if (set === '0,6') return 'Weekends';
    const order = [1, 2, 3, 4, 5, 6, 0];
    return order.filter((x) => days.includes(x)).map((x) => C.DOW[x]).join(', ');
  }
  function goalText(t) {
    switch (t.type) {
      case 'count': return `Goal ${t.target} ${t.unit || ''}`.trim();
      case 'duration': return `Goal ${fmtDuration(t.target)}`;
      case 'number': return t.unit ? `Measured in ${t.unit}` : 'Measurement';
      case 'rating': return 'Rate 1–5';
      case 'note': return 'Daily journal';
      default: return 'Daily habit';
    }
  }
  const colorStyle = (t) => `--tc:var(--c${t.color});--on-tc:var(--on-c${t.color})`;
  function greeting() {
    const h = new Date().getHours();
    const part = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
    const name = S.settings.name.trim();
    return name ? `${part}, ${esc(name)}` : part;
  }
  const icon = (name) => ({
    check: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    left: '<svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg>',
    right: '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg>',
    archive: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/></svg>',
    unarchive: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M12 17v-5m-2.5 2.5L12 12l2.5 2.5"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    grip: '<svg viewBox="0 0 24 24"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
    download: '<svg viewBox="0 0 24 24"><path d="M12 3v12m0 0-4-4m4 4 4-4M5 21h14"/></svg>',
    upload: '<svg viewBox="0 0 24 24"><path d="M12 15V3m0 0L8 7m4-4 4 4M5 21h14"/></svg>',
    calendar: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4m8-4v4"/></svg>',
    sparkle: '<svg viewBox="0 0 24 24"><path d="M12 3v4m0 10v4M3 12h4m10 0h4M6 6l2.5 2.5m7 7L18 18M6 18l2.5-2.5m7-7L18 6"/></svg>',
    bell: '<svg viewBox="0 0 24 24"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>',
  }[name] || '');

  /* ======================================================================
     Theme & settings application
     ====================================================================== */
  function applySettings() {
    const s = S.settings, root = document.documentElement;
    if (s.theme === 'auto') delete root.dataset.theme; else root.dataset.theme = s.theme;
    root.dataset.accent = s.accent;
    root.dataset.density = s.density;
    requestAnimationFrame(() => {
      const accent = getComputedStyle(root).getPropertyValue('--accent').trim();
      const meta = $('meta[name="theme-color"]');
      if (meta && accent) meta.setAttribute('content', getComputedStyle(root).getPropertyValue('--surface').trim() || accent);
    });
  }

  /* ======================================================================
     Router
     ====================================================================== */
  const ROUTES = { today: renderToday, insights: renderInsights, trackers: renderTrackers, settings: renderSettings };
  function navigate() {
    const r = (location.hash || '#today').slice(1);
    route = Object.prototype.hasOwnProperty.call(ROUTES, r) ? r : 'today';
    $$('.nav__link').forEach((a) => { if (a.dataset.route === route) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    render();
  }
  function render({ quiet = false } = {}) {
    C.unmountAll();
    $('#tooltip').hidden = true;
    if (quiet) view.style.animation = 'none';
    else { view.style.animation = 'none'; void view.offsetWidth; view.style.animation = ''; }
    ROUTES[route]();
    document.title = `${route[0].toUpperCase() + route.slice(1)} · Lifelogs`;
    typeAll(view);
  }

  /* ======================================================================
     Smart text — written from the user's data, revealed with a typing effect.
     Text is only re-typed when it changes; reduced-motion users see it instantly.
     ====================================================================== */
  const typed = new Map();          // key → last text fully shown
  let typeRun = 0;
  const reduceMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  /** Markup for one smart sentence. The screen-reader copy is static; the visible copy is typed. */
  function aiText(key, text) {
    return `<span class="sr-only">${esc(text)}</span><span class="ai-typed" aria-hidden="true" data-key="${esc(key)}" data-text="${esc(text)}"></span>`;
  }
  function aiBadge(label) {
    return `<span class="ai-badge"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9z"/><path d="M19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8z"/></svg>${esc(label)}</span>`;
  }

  function typeAll(root) {
    const els = [...root.querySelectorAll('.ai-typed')];
    if (!els.length) return;
    const run = ++typeRun;
    const queue = [];
    for (const el of els) {
      const text = el.dataset.text || '';
      if (reduceMotion.matches || typed.get(el.dataset.key) === text) el.textContent = text;
      else queue.push(el);
    }
    (async () => {
      for (const el of queue) {
        const text = el.dataset.text || '';
        const card = el.closest('.ai-note, .ai-card');
        card && card.classList.add('is-thinking');
        el.classList.add('is-typing');
        // ~1.1s per sentence whatever its length, at least 2 characters per frame for long text
        const step = Math.max(1, Math.ceil(text.length / 70));
        for (let i = 0; i <= text.length; i += step) {
          if (run !== typeRun || !el.isConnected) return;
          el.textContent = text.slice(0, i);
          await new Promise((r) => setTimeout(r, 16));
        }
        el.textContent = text;
        el.classList.remove('is-typing');
        card && card.classList.remove('is-thinking');
        typed.set(el.dataset.key, text);
      }
    })();
  }

  /* ======================================================================
     TODAY
     ====================================================================== */
  function renderToday() {
    const trackers = S.trackers();
    const isToday = selected === d.todayKey();
    const dateObj = d.fromKey(selected);
    const dateLabel = dateObj.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

    if (!trackers.length) {
      view.innerHTML = `
        ${heroHTML(isToday, dateLabel)}
        ${isToday ? todoHTML() : ''}
        <div class="empty">
          <div class="emoji">🌱</div>
          <h2>Start tracking what matters</h2>
          <p>Create a tracker for anything: habits, counters, time spent, moods, measurements or a daily journal. Or start from a ready-made template.</p>
          <div class="row">
            <button class="btn" data-action="new-tracker">${icon('plus')} Create a tracker</button>
            <a class="btn btn--ghost" href="#trackers">${icon('sparkle')} Browse templates</a>
          </div>
        </div>`;
      return;
    }

    const sorted = [...trackers].sort((a, b) => Number(S.isScheduled(b, selected)) - Number(S.isScheduled(a, selected)));
    const rest = sorted.filter((t) => !S.isScheduled(t, selected));
    const due = sorted.filter((t) => S.isScheduled(t, selected));

    view.innerHTML = `
      ${heroHTML(isToday, dateLabel)}
      <div class="week" id="week">${weekHTML()}</div>
      ${isToday ? todoHTML() : ''}
      <div class="section-title">
        <h2>${isToday ? 'Today’s trackers' : 'Trackers'}</h2>
        <span><button class="btn btn--ghost btn--sm" data-action="new-tracker">${icon('plus')} New</button></span>
      </div>
      <div class="trackers-grid" id="cards">${due.map((t) => cardHTML(t, selected)).join('')}</div>
      ${rest.length ? `<div class="section-title"><h2>Rest day</h2><span>Not scheduled ${isToday ? 'today' : 'this day'}</span></div>
      <div class="trackers-grid">${rest.map((t) => cardHTML(t, selected)).join('')}</div>` : ''}
    `;
  }

  function heroHTML(isToday, dateLabel) {
    const p = S.dayProgress(selected);
    const pct = Math.round(p.pct * 100);
    return `
      <section class="hero" id="hero">
        <div>
          <div class="hero__date">${esc(dateLabel)}</div>
          <h1>${isToday ? greeting() : 'Looking back'}</h1>
          ${isToday
            ? (S.settings.quotes ? `<div class="ai-note">${aiBadge('Daily insight')}<p class="ai-note__text">${aiText('hero', I.today(selected))}</p></div>` : '')
            : `<p class="hero__quote" style="font-style:normal">You’re editing a past day. <button class="btn btn--ghost btn--sm" data-action="go-today">Back to today</button></p>`}
        </div>
        <div class="hero__ring" role="img" aria-label="${p.done} of ${p.total} trackers complete">
          ${C.ring(p.pct)}
          <div class="hero__ring-label"><strong>${p.total ? pct + '%' : '—'}</strong><span>${p.done}/${p.total} done</span></div>
        </div>
      </section>`;
  }

  function weekHTML() {
    const ws = S.settings.weekStart;
    const today = d.todayKey();
    let start = d.addDays(selected, -((d.weekday(selected) - ws + 7) % 7));
    const days = [];
    for (let i = 0; i < 7; i++) {
      const k = d.addDays(start, i);
      const p = S.dayProgress(k);
      const future = k > today;
      const dateObj = d.fromKey(k);
      days.push(`
        <button class="day-pill${k === today ? ' is-today' : ''}${future ? ' is-future' : ''}" data-action="pick-day" data-key="${k}"
          ${k === selected ? 'aria-current="date"' : ''} ${future ? 'disabled' : ''}
          aria-label="${esc(C.longDate(k))}${future ? '' : `, ${Math.round(p.pct * 100)}% complete`}">
          <span class="dow">${C.DOW[dateObj.getDay()]}</span>
          <span class="num">${dateObj.getDate()}</span>
          <svg class="mini-ring" viewBox="0 0 26 26" aria-hidden="true">
            <circle class="track" cx="13" cy="13" r="10" fill="none" stroke-width="3.5"/>
            ${p.pct > 0 && !future ? `<circle class="bar" cx="13" cy="13" r="10" fill="none" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${2 * Math.PI * 10}" stroke-dashoffset="${2 * Math.PI * 10 * (1 - p.pct)}"/>` : ''}
          </svg>
        </button>`);
    }
    const canNext = d.addDays(start, 7) <= today;
    return `
      <button class="btn btn--ghost btn--icon btn--sm" data-action="week-prev" aria-label="Previous week">${icon('left')}</button>
      <div class="week__days">${days.join('')}</div>
      <button class="btn btn--ghost btn--icon btn--sm" data-action="week-next" aria-label="Next week" ${canNext ? '' : 'disabled'}>${icon('right')}</button>
      <label class="btn btn--ghost btn--icon btn--sm" style="position:relative" aria-label="Jump to date">${icon('calendar')}
        <input type="date" data-action="jump-date" max="${today}" value="${selected}" style="position:absolute;inset:0;opacity:0;cursor:pointer;width:100%">
      </label>`;
  }

  function cardHTML(t, k) {
    const v = S.get(k, t.id);
    const done = S.isDone(t, v);
    const sched = S.isScheduled(t, k);
    const st = S.streak(t, k);
    const name = esc(t.name);
    let body = '', headExtra = '';

    switch (t.type) {
      case 'check':
        headExtra = `<button class="tcard__check" data-action="toggle" aria-pressed="${done}" aria-label="Mark ${name} as ${done ? 'not done' : 'done'}">${icon('check')}</button>`;
        break;
      case 'count': {
        const n = Number(v) || 0, tgt = Number(t.target) || 1;
        body = `
          <div class="counter">
            <button class="round-btn" data-action="dec" aria-label="Decrease ${name}" ${n <= 0 ? 'disabled' : ''}>−</button>
            <div class="counter__value" aria-live="polite"><strong>${C.compact(n)}</strong> <span>/ ${C.compact(tgt)} ${esc(t.unit || '')}</span></div>
            <button class="round-btn round-btn--primary" data-action="inc" aria-label="Increase ${name}">+</button>
          </div>
          <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${tgt}" aria-valuenow="${n}"><span style="width:${Math.min(100, (n / tgt) * 100)}%"></span></div>`;
        break;
      }
      case 'duration': {
        const n = Number(v) || 0, tgt = Number(t.target) || 1, step = Number(t.step) || 5;
        const quick = step < 5 ? [5, 15, 30] : [...new Set([step, step * 3, step * 6].map((x) => Math.round(x)))];
        body = `
          <div class="counter">
            <button class="round-btn" data-action="dec" aria-label="Remove ${step} minutes" ${n <= 0 ? 'disabled' : ''}>−</button>
            <div class="counter__value" aria-live="polite"><strong>${fmtDuration(n)}</strong> <span>/ ${fmtDuration(tgt)}</span></div>
            <button class="round-btn round-btn--primary" data-action="inc" aria-label="Add ${step} minutes">+</button>
          </div>
          <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${tgt}" aria-valuenow="${n}"><span style="width:${Math.min(100, (n / tgt) * 100)}%"></span></div>
          ${timerHTML(t, k, quick)}`;
        break;
      }
      case 'number': {
        const prev = previousValue(t, k);
        const step = Number(t.step) || 1;
        body = `
          <div class="counter">
            <button class="round-btn" data-action="num-step" data-dir="-1" aria-label="Decrease by ${step}">−</button>
            <input class="input" type="number" inputmode="decimal" step="any" data-action="number" value="${esc(v ?? '')}"
              placeholder="${prev ? esc(String(prev.value)) : 'Enter value'}" aria-label="${name} value" style="text-align:center;font-size:20px;font-weight:650">
            <button class="round-btn round-btn--primary" data-action="num-step" data-dir="1" aria-label="Increase by ${step}">+</button>
          </div>
          <div class="tcard__meta">${prev ? `Previous: ${esc(fmtValue(t, prev.value))} · ${esc(C.shortDate(prev.key))}${v != null ? deltaText(t, Number(v) - Number(prev.value)) : ''}` : esc(t.unit ? `Unit: ${t.unit}` : 'No previous entries')}</div>`;
        break;
      }
      case 'rating':
        body = `<div class="rating" role="group" aria-label="${name} rating">${FACES.map((f, i) => `
          <button data-action="rate" data-value="${i + 1}" aria-pressed="${Number(v) === i + 1}" aria-label="${FACE_LABELS[i]}" title="${FACE_LABELS[i]}">${f}</button>`).join('')}</div>`;
        break;
      case 'note':
        body = `<textarea class="note-input" data-action="note" placeholder="How was your day? What did you learn?" aria-label="${name} entry">${esc(v || '')}</textarea>
          <div class="note-status" data-status></div>`;
        break;
    }

    const dots = [];
    for (let i = 6; i >= 0; i--) {
      const kk = d.addDays(k, -i);
      const dn = S.isDone(t, S.get(kk, t.id));
      dots.push(`<i title="${esc(C.shortDate(kk))}: ${dn ? 'done' : 'not done'}" style="width:8px;height:8px;border-radius:50%;display:inline-block;background:${dn ? 'var(--tc)' : 'var(--surface-3)'}"></i>`);
    }

    return `
      <article class="tcard${done ? ' is-done' : ''}${sched ? '' : ' tcard--off'}" data-id="${t.id}" style="${colorStyle(t)}">
        <div class="tcard__head">
          <div class="tcard__icon" aria-hidden="true">${esc(t.icon || '✨')}</div>
          <div class="tcard__title">
            <h3>${name}</h3>
            <div class="tcard__meta"><span>${esc(goalText(t))}</span>${linkTagHTML(t)}${sched ? '' : '<span class="off-day-tag">Rest day</span>'}</div>
          </div>
          ${headExtra}
        </div>
        ${body}
        <div class="tcard__foot">
          <span class="streak${st.current >= 3 ? ' is-hot' : ''}" title="Best streak: ${st.best}">${st.current >= 3 ? '🔥' : '⚡'} ${st.current ? plural(st.current, 'day') + ' streak' : 'Start a streak'}</span>
          <span style="display:inline-flex;gap:4px" aria-label="Last 7 days">${dots.join('')}</span>
        </div>
      </article>`;
  }

  function deltaText(t, delta) {
    if (!delta) return ' · no change';
    const s = (delta > 0 ? '+' : '−') + C.compact(Math.abs(Math.round(delta * 100) / 100));
    return ` · ${s}${t.unit ? ' ' + esc(t.unit) : ''}`;
  }
  function previousValue(t, k) {
    const keys = Object.keys(S.state.entries).filter((x) => x < k).sort().reverse();
    for (const kk of keys) { const v = S.get(kk, t.id); if (v != null && v !== '') return { key: kk, value: v }; }
    return null;
  }

  function refreshCard(id) {
    const el = $(`.tcard[data-id="${id}"]`, view);
    const t = S.tracker(id);
    if (!el || !t) return;
    const tpl = document.createElement('template');
    tpl.innerHTML = cardHTML(t, selected).trim();
    el.replaceWith(tpl.content.firstElementChild);
  }
  function refreshSummary() {
    const hero = $('#hero', view);
    if (hero) {
      const p = S.dayProgress(selected);
      $('.hero__ring-label', hero).innerHTML = `<strong>${p.total ? Math.round(p.pct * 100) + '%' : '—'}</strong><span>${p.done}/${p.total} done</span>`;
      $('.hero__ring', hero).setAttribute('aria-label', `${p.done} of ${p.total} trackers complete`);
      const bar = $('.hero__ring .bar', hero);
      const c = Number(bar.getAttribute('stroke-dasharray'));
      bar.setAttribute('stroke-dashoffset', c * (1 - p.pct));
    }
    const week = $('#week', view);
    if (week) week.innerHTML = weekHTML();
    // Re-write the daily insight once the user pauses (so rapid taps don't restart the typing).
    clearTimeout(heroTimer);
    heroTimer = setTimeout(() => {
      const span = $('#hero .ai-typed[data-key="hero"]', view);
      if (!span || !span.isConnected) return;
      const text = I.today(selected);
      if (span.dataset.text === text) return;
      span.dataset.text = text;
      if (span.previousElementSibling) span.previousElementSibling.textContent = text;
      typeAll($('#hero', view));
    }, 450);
  }
  let heroTimer = null;

  /** Central logging function used by every control on the Today view. */
  function log(id, value, { refresh = true } = {}) {
    const before = S.dayProgress(selected);
    const t = S.tracker(id);
    const wasDone = t ? S.isDone(t, S.get(selected, id)) : false;
    if (t && t.createdAt && selected < t.createdAt) S.updateTracker(id, { createdAt: selected });
    S.set(selected, id, value);
    if (refresh) refreshCard(id);
    refreshSummary();
    const after = S.dayProgress(selected);
    if (S.settings.haptics && navigator.vibrate) navigator.vibrate(8);
    if (after.total && after.pct === 1 && before.pct < 1) celebrate();
    else if (t && !wasDone && S.isDone(t, value)) {
      const st = S.streak(t, selected).current;
      if ([7, 30, 50, 100, 365].includes(st) && selected === d.todayKey()) toast(`🔥 ${st}-day streak on ${t.name}!`);
    }
  }

  function celebrate() {
    if (!S.settings.celebrate) return;
    toast(selected === d.todayKey() ? '🎉 Everything done for today — amazing!' : '🎉 That day is complete!');
    confetti();
  }

  /* ======================================================================
     INSIGHTS
     ====================================================================== */
  function renderInsights() {
    const trackers = S.trackers();
    if (!trackers.length) {
      view.innerHTML = `${pageHead('Insights', 'Patterns, streaks and trends across everything you track.')}
        <div class="empty"><div class="emoji">📈</div><h2>No data yet</h2>
        <p>Create a tracker and log a few days. Your patterns, streaks and a written summary will appear here.</p>
        <div class="row"><button class="btn" data-action="new-tracker">${icon('plus')} Create a tracker</button></div></div>`;
      return;
    }
    if (!ui.detailId || !trackers.some((t) => t.id === ui.detailId)) ui.detailId = trackers[0].id;

    const n = ui.range;
    const to = d.todayKey(), from = d.addDays(to, -(n - 1));
    const pTo = d.addDays(from, -1), pFrom = d.addDays(pTo, -(n - 1));
    const measurable = trackers.filter((t) => t.type !== 'note');

    const agg = (a, b) => measurable.reduce((acc, t) => { const r = S.rate(t, a, b); acc.done += r.done; acc.total += r.total; return acc; }, { done: 0, total: 0 });
    const cur = agg(from, to), prev = agg(pFrom, pTo);
    const curPct = cur.total ? cur.done / cur.total : 0;
    const prevPct = prev.total ? prev.done / prev.total : null;

    // daily completion series for the sparkline
    const daily = [];
    for (let k = from; k <= to; k = d.addDays(k, 1)) daily.push(S.dayProgress(k).pct * 100);
    const sparkData = n > 90 ? chunk(daily, 7).map(avg) : daily;
    let perfect = 0;
    for (let k = from; k <= to; k = d.addDays(k, 1)) { const p = S.dayProgress(k); if (p.total && p.pct === 1) perfect++; }
    let checkins = 0;
    for (let k = from; k <= to; k = d.addDays(k, 1)) if (S.state.entries[k]) checkins += Object.keys(S.state.entries[k]).filter((id) => S.tracker(id) && !S.tracker(id).archived).length;
    const streaks = trackers.map((t) => ({ t, s: S.streak(t) })).sort((a, b) => b.s.current - a.s.current);
    const top = streaks[0];

    const delta = prevPct == null || !prev.total ? '' :
      (() => { const dp = Math.round((curPct - prevPct) * 100); return `<div class="stat__delta ${dp > 0 ? 'up' : dp < 0 ? 'down' : ''}">${dp > 0 ? '▲' : dp < 0 ? '▼' : '■'} ${Math.abs(dp)} pts vs previous ${n} days</div>`; })();

    const rangeBtns = [[7, '7D'], [30, '30D'], [90, '90D'], [365, '1Y']]
      .map(([v, l]) => `<button data-action="range" data-value="${v}" aria-pressed="${ui.range === v}">${l}</button>`).join('');

    const breakdown = measurable.map((t) => ({ t, r: S.rate(t, from, to) })).sort((a, b) => b.r.pct - a.r.pct);

    view.innerHTML = `
      ${pageHead('Insights', 'Patterns, streaks and trends across everything you track.')}
      <div class="filters">
        <div class="seg" role="group" aria-label="Time range">${rangeBtns}</div>
        <span class="muted" style="font-size:13.5px">${esc(C.shortDate(from))} – ${esc(C.shortDate(to))}</span>
      </div>

      <section class="card ai-card" aria-label="Smart summary">
        <div class="ai-card__head">${aiBadge('Smart summary')}<span class="muted">Written from your data · ${n >= 365 ? 'past year' : `last ${n} days`}</span></div>
        <ul class="ai-list">${I.summary(from, to, n).map((line, i) => `<li>${aiText(`sum-${i}`, line)}</li>`).join('')}</ul>
      </section>

      <div class="grid grid--4 mt">
        <div class="card stat">
          <span class="stat__label">Completion rate</span>
          <span class="stat__value">${Math.round(curPct * 100)}%</span>
          ${delta || `<div class="stat__delta">${cur.done} of ${cur.total} check-ins</div>`}
          <div class="stat__spark chart" id="spark"></div>
        </div>
        <div class="card stat">
          <span class="stat__label">Perfect days</span>
          <span class="stat__value">${perfect}</span>
          <div class="stat__delta">Every scheduled tracker done</div>
        </div>
        <div class="card stat">
          <span class="stat__label">Top active streak</span>
          <span class="stat__value">${top ? top.s.current : 0} <span style="font-size:16px;font-weight:550" class="muted">${top && top.s.current === 1 ? 'day' : 'days'}</span></span>
          <div class="stat__delta">${top ? esc(top.t.icon) + ' ' + esc(top.t.name) : '—'}</div>
        </div>
        <div class="card stat">
          <span class="stat__label">Entries logged</span>
          <span class="stat__value">${C.compact(checkins)}</span>
          <div class="stat__delta">In the last ${n} days</div>
        </div>
      </div>

      <div class="grid grid--2 mt">
        <div class="card">
          <div class="card__head"><div><h2>Completion by tracker</h2><p class="card__sub">Share of scheduled days completed</p></div></div>
          <div class="hbars">${breakdown.length ? breakdown.map(({ t, r }) => `
            <div class="hbar" data-tip="${esc(`<strong>${esc(t.icon)} ${esc(t.name)}</strong>${r.done} of ${r.total} scheduled days`)}">
              <div class="hbar__label"><span aria-hidden="true">${esc(t.icon)}</span><span>${esc(t.name)}</span></div>
              <div class="hbar__track"><div class="hbar__fill" style="width:${r.pct * 100}%;background:var(--c${t.color})"></div></div>
              <div class="hbar__value">${Math.round(r.pct * 100)}%</div>
            </div>`).join('') : '<p class="muted">Only journals so far.</p>'}
          </div>
        </div>
        <div class="card">
          <div class="card__head"><div><h2>Daily completion</h2><p class="card__sub">All trackers, ${n > 90 ? 'weekly average' : 'per day'}</p></div></div>
          <div class="chart" id="overallChart"></div>
        </div>
      </div>

      <div class="section-title"><h2>Tracker deep dive</h2></div>
      <div class="filters">
        <select class="select" data-action="detail" aria-label="Choose tracker">
          ${trackers.map((t) => `<option value="${t.id}" ${t.id === ui.detailId ? 'selected' : ''}>${esc(t.icon)} ${esc(t.name)}</option>`).join('')}
        </select>
      </div>
      <div id="detail">${detailHTML(S.tracker(ui.detailId), from, to, n)}</div>
    `;

    C.mount($('#spark'), (w) => C.spark(w, { data: sparkData }));
    const overall = n > 90
      ? chunk(range(from, to), 7).map((ks) => ({ label: C.shortDate(ks[0]), tipTitle: `Week of ${C.shortDate(ks[0])}`, value: avg(ks.map((k) => S.dayProgress(k).pct * 100)) }))
      : range(from, to).map((k) => ({ label: C.shortDate(k), tipTitle: C.longDate(k), value: S.dayProgress(k).pct * 100 }));
    C.mount($('#overallChart'), (w) => C.columns(w, { data: overall, fmt: (v) => `${Math.round(v)}% complete`, yFmt: (v) => `${v}%`, maxHint: 100, label: 'Daily completion rate' }));
    mountDetail(S.tracker(ui.detailId), from, to, n);
  }

  function detailHTML(t, from, to, n) {
    const st = S.streak(t);
    const r = S.rate(t, from, to);
    const ser = S.series(t, from, to).filter((p) => p.value != null && p.value !== '');
    const numeric = ['count', 'duration', 'number', 'rating'].includes(t.type);
    const average = numeric && ser.length ? avg(ser.map((p) => Number(p.value))) : null;
    const avgText = average == null ? '—' : t.type === 'duration' ? fmtDuration(average) : t.type === 'rating' ? `${FACES[Math.round(average) - 1]} ${average.toFixed(1)}` : C.compact(Math.round(average * 10) / 10);

    const tiles = `
      <div class="ai-note ai-note--card card">${aiBadge(`About ${t.name}`)}<p class="ai-note__text">${aiText('detail', I.tracker(t, from, to, n))}</p></div>
      <div class="grid grid--4 mt">
        <div class="card stat"><span class="stat__label">Current streak</span><span class="stat__value">${st.current}</span><div class="stat__delta">${st.current >= 3 ? '🔥 Keep it going' : 'days in a row'}</div></div>
        <div class="card stat"><span class="stat__label">Best streak</span><span class="stat__value">${st.best}</span><div class="stat__delta">days, all time</div></div>
        <div class="card stat"><span class="stat__label">Completion</span><span class="stat__value">${Math.round(r.pct * 100)}%</span><div class="stat__delta">${r.done} of ${r.total} scheduled days</div></div>
        <div class="card stat"><span class="stat__label">${numeric ? 'Average' : 'Entries'}</span><span class="stat__value">${numeric ? avgText : ser.length}</span><div class="stat__delta">${numeric ? (t.unit && t.type !== 'duration' ? esc(t.unit) + ' per logged day' : 'per logged day') : `in the last ${n} days`}</div></div>
      </div>`;

    const heat = `
      <div class="card mt" style="${colorStyle(t)}">
        <div class="card__head"><div><h2>${esc(t.icon)} ${esc(t.name)} · activity</h2><p class="card__sub">Past year — darker means more</p></div></div>
        <div class="heatmap-wrap chart" id="heat"></div>
      </div>`;

    if (t.type === 'note') {
      const notes = S.series(t, d.addDays(to, -364), to).filter((p) => p.value).reverse().slice(0, 30);
      return `${tiles}${heat}
        <div class="card mt"><div class="card__head"><div><h2>Recent entries</h2><p class="card__sub">Your latest ${notes.length} notes</p></div></div>
        ${notes.length ? `<div class="tlist">${notes.map((p) => `<div style="padding:10px 0;border-bottom:1px solid var(--grid)"><div class="muted" style="font-size:12.5px;font-weight:600">${esc(C.longDate(p.key))}</div><div style="white-space:pre-wrap;margin-top:4px">${esc(p.value)}</div></div>`).join('')}</div>` : '<p class="muted">No entries yet.</p>'}</div>`;
    }

    return `${tiles}${heat}
      <div class="grid grid--2 mt">
        <div class="card">
          <div class="card__head">
            <div><h2>Trend</h2><p class="card__sub">${esc(trendSubtitle(t, n))}</p></div>
            <button class="btn btn--outline btn--sm" data-action="toggle-table" aria-pressed="${ui.showTable}">${ui.showTable ? 'Show chart' : 'Show table'}</button>
          </div>
          <div class="chart" id="trend"></div>
        </div>
        <div class="card">
          <div class="card__head"><div><h2>By day of week</h2><p class="card__sub">${['rating', 'number'].includes(t.type) ? 'Average value' : 'How often you complete it'} · last ${Math.max(n, 28)} days</p></div></div>
          <div class="chart" id="weekday"></div>
        </div>
      </div>`;
  }

  function trendSubtitle(t, n) {
    if (t.type === 'check') return 'Days completed per week';
    if (n > 90) return 'Weekly average';
    return t.type === 'rating' ? 'Daily rating' : t.type === 'number' ? 'Daily value' : 'Daily total';
  }

  function trendData(t, from, to, n) {
    let keys = range(from, to);
    const fmt = (v) => fmtValue(t, t.type === 'rating' ? Math.round(v) : v);
    if (t.type === 'check') {
      const nWeeks = Math.max(4, Math.ceil(n / 7));
      keys = range(d.addDays(to, -(nWeeks * 7 - 1)), to);
      const weeks = chunk(keys, 7);
      const days = (t.days && t.days.length) || 7;
      return {
        kind: 'columns', goal: days, goalLabel: `Goal ${days}/week`, fmt: (v) => `${v} of ${days} days`, yFmt: (v) => String(v), maxHint: days,
        data: weeks.map((ks) => ({ label: C.shortDate(ks[0]), tipTitle: `Week of ${C.shortDate(ks[0])}`, value: ks.filter((k) => S.isDone(t, S.get(k, t.id))).length })),
      };
    }
    const daily = keys.map((k) => ({ key: k, label: C.shortDate(k), tipTitle: C.longDate(k), value: S.get(k, t.id) == null ? null : Number(S.get(k, t.id)) }));
    const data = n > 90
      ? chunk(daily, 7).map((ps) => { const vs = ps.map((p) => p.value).filter((v) => v != null); return { label: ps[0].label, tipTitle: `Week of ${ps[0].label}`, value: vs.length ? avg(vs) : null }; })
      : daily;
    const valFmt = n > 90 ? (v) => (t.type === 'duration' ? fmtDuration(v) : t.type === 'rating' ? `${v.toFixed(1)} / 5 avg` : `${C.compact(Math.round(v * 10) / 10)}${t.unit ? ' ' + t.unit : ''} avg`) : fmt;
    if (t.type === 'rating') return { kind: 'line', data, fmt: valFmt, yFmt: (v) => String(v), yMin: 1, yMax: 5 };
    if (t.type === 'number') return { kind: 'line', data, fmt: valFmt, yFmt: C.compact };
    return { kind: 'columns', data, goal: Number(t.target) || null, fmt: valFmt, yFmt: t.type === 'duration' ? (v) => fmtDuration(v) : C.compact };
  }

  function mountDetail(t, from, to, n) {
    const style = `var(--c${t.color})`;
    C.mount($('#heat'), (w) => C.heatmap(w, { tracker: t, weekStart: S.settings.weekStart, fmt: (v) => fmtValue(t, v) }));
    if (t.type === 'note') return;

    const td = trendData(t, from, to, n);
    const trendEl = $('#trend');
    if (ui.showTable) {
      const rows = [...td.data].reverse();
      trendEl.innerHTML = `<div class="table-scroll"><table class="data-table"><thead><tr><th>${td.data[0] && td.data[0].tipTitle && td.data[0].tipTitle.startsWith('Week') ? 'Week of' : 'Date'}</th><th class="num">Value</th></tr></thead>
        <tbody>${rows.map((p) => `<tr><td>${esc(p.tipTitle || p.label)}</td><td class="num">${p.value == null ? '—' : esc(td.fmt(p.value))}</td></tr>`).join('')}</tbody></table></div>`;
    } else if (td.kind === 'line') {
      C.mount(trendEl, (w) => C.line(w, Object.assign({ color: style, label: `${t.name} trend` }, td)));
    } else {
      C.mount(trendEl, (w) => C.columns(w, Object.assign({ color: style, label: `${t.name} trend` }, td)));
    }

    // weekday pattern
    const wFrom = d.addDays(to, -(Math.max(n, 28) - 1));
    const ws = S.settings.weekStart;
    const order = [0, 1, 2, 3, 4, 5, 6].map((i) => (ws + i) % 7);
    const byDow = order.map((dow) => {
      const ks = range(wFrom, to).filter((k) => d.weekday(k) === dow && S.isScheduled(t, k) && (!t.createdAt || k >= t.createdAt));
      if (['rating', 'number'].includes(t.type)) {
        const vs = ks.map((k) => S.get(k, t.id)).filter((v) => v != null).map(Number);
        return { label: C.DOW[dow], tipTitle: `${C.DOW[dow]} · ${vs.length} ${vs.length === 1 ? 'entry' : 'entries'}`, value: vs.length ? avg(vs) : null };
      }
      const done = ks.filter((k) => S.isDone(t, S.get(k, t.id))).length;
      return { label: C.DOW[dow], tipTitle: `${C.DOW[dow]} · ${done} of ${ks.length} days`, value: ks.length ? (done / ks.length) * 100 : null };
    });
    const isAvg = ['rating', 'number'].includes(t.type);
    C.mount($('#weekday'), (w) => C.columns(w, {
      data: byDow, color: style, height: 220, label: `${t.name} by day of week`,
      fmt: isAvg ? (v) => (t.type === 'rating' ? `${v.toFixed(1)} / 5 average` : `${C.compact(Math.round(v * 10) / 10)}${t.unit ? ' ' + t.unit : ''} average`) : (v) => `${Math.round(v)}% of days`,
      yFmt: isAvg ? C.compact : (v) => `${v}%`, maxHint: isAvg ? 0 : 100,
      ...(t.type === 'rating' ? { fixedMax: 5, fixedStep: 1 } : {}),
    }));
  }

  /* ======================================================================
     TRACKERS (manage)
     ====================================================================== */
  function renderTrackers() {
    const active = S.trackers();
    const archived = S.state.trackers.filter((t) => t.archived);
    view.innerHTML = `
      ${pageHead('Trackers', 'Build your own system. Drag to reorder.', `<button class="btn" data-action="new-tracker">${icon('plus')} New tracker</button>`)}
      ${active.length ? `<div class="tlist" id="tlist">${active.map(rowHTML).join('')}</div>` : `
        <div class="empty"><div class="emoji">🧩</div><h2>No trackers yet</h2>
        <p>Pick a template below or design your own from scratch.</p>
        <div class="row"><button class="btn" data-action="new-tracker">${icon('plus')} New tracker</button></div></div>`}
      ${archived.length ? `
        <div class="section-title"><h2>Archived</h2>
          <span><button class="btn btn--ghost btn--sm" data-action="toggle-archived">${ui.showArchived ? 'Hide' : `Show ${archived.length}`}</button></span></div>
        ${ui.showArchived ? `<div class="tlist">${archived.map(rowHTML).join('')}</div>` : ''}` : ''}
      <div class="section-title"><h2>Quick add</h2><span>One tap to add a template</span></div>
      <div class="templates">${S.TEMPLATES.map((tp, i) => `
        <button class="template" data-action="quick-add" data-index="${i}" style="--tc:var(--c${tp.color})">
          <span class="ti" aria-hidden="true">${tp.icon}</span>
          <span><strong>${esc(tp.name)}</strong><small>${esc(S.TYPES[tp.type].label)}${tp.target && S.TYPES[tp.type].hasTarget ? ' · ' + (tp.type === 'duration' ? fmtDuration(tp.target) : tp.target + ' ' + (tp.unit || '')) : ''}</small></span>
        </button>`).join('')}</div>`;
  }

  function rowHTML(t) {
    return `
      <div class="trow" data-id="${t.id}" style="${colorStyle(t)}">
        ${t.archived ? '' : `<button class="trow__handle btn--ghost" style="border:0;background:none" data-drag aria-label="Reorder ${esc(t.name)}. Use arrow keys to move." title="Drag to reorder">${icon('grip')}</button>`}
        <div class="trow__icon" aria-hidden="true">${esc(t.icon)}</div>
        <div class="trow__main">
          <h3>${esc(t.name)} <span class="badge">${esc(S.TYPES[t.type].label)}</span></h3>
          <p>${esc(goalText(t))} · ${esc(scheduleText(t))}${t.link && LINKS[t.link.src] ? ` · ${linkTagHTML(t)}` : ''}</p>
        </div>
        <div class="trow__actions">
          <button class="btn btn--ghost btn--icon btn--sm" data-action="edit" aria-label="Edit ${esc(t.name)}" title="Edit">${icon('edit')}</button>
          <button class="btn btn--ghost btn--icon btn--sm" data-action="${t.archived ? 'unarchive' : 'archive'}" aria-label="${t.archived ? 'Restore' : 'Archive'} ${esc(t.name)}" title="${t.archived ? 'Restore' : 'Archive'}">${icon(t.archived ? 'unarchive' : 'archive')}</button>
          <button class="btn btn--ghost btn--icon btn--sm" data-action="delete" aria-label="Delete ${esc(t.name)}" title="Delete">${icon('trash')}</button>
        </div>
      </div>`;
  }

  /* Drag-to-reorder with pointer events (mouse + touch + pen) */
  function initDrag() {
    let drag = null;
    view.addEventListener('pointerdown', (e) => {
      const handle = e.target.closest('[data-drag]');
      if (!handle) return;
      const row = handle.closest('.trow');
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      drag = { row, id: row.dataset.id, target: null, after: false, handle };
      row.classList.add('is-dragging');
    });
    view.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const over = el && el.closest('#tlist .trow');
      $$('#tlist .trow').forEach((r) => r.classList.remove('drop-before', 'drop-after'));
      if (over && over !== drag.row) {
        const r = over.getBoundingClientRect();
        drag.after = e.clientY > r.top + r.height / 2;
        drag.target = over;
        over.classList.add(drag.after ? 'drop-after' : 'drop-before');
      } else drag.target = null;
    });
    const end = () => {
      if (!drag) return;
      const { row, id, target, after } = drag;
      row.classList.remove('is-dragging');
      $$('#tlist .trow').forEach((r) => r.classList.remove('drop-before', 'drop-after'));
      if (target) {
        const all = S.state.trackers;
        const from = all.findIndex((t) => t.id === id);
        let to = all.findIndex((t) => t.id === target.dataset.id) + (after ? 1 : 0);
        if (from < to) to--;
        S.moveTracker(id, to);
      }
      drag = null;
    };
    view.addEventListener('pointerup', end);
    view.addEventListener('pointercancel', end);
    view.addEventListener('keydown', (e) => {
      const handle = e.target.closest('[data-drag]');
      if (!handle || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      const id = handle.closest('.trow').dataset.id;
      const all = S.state.trackers;
      const idx = all.findIndex((t) => t.id === id);
      // find next non-archived neighbour
      let j = idx;
      do { j += e.key === 'ArrowUp' ? -1 : 1; } while (all[j] && all[j].archived);
      if (!all[j]) return;
      S.moveTracker(id, j);
      requestAnimationFrame(() => { const h = $(`.trow[data-id="${id}"] [data-drag]`, view); if (h) h.focus(); });
    });
  }

  /* ======================================================================
     Tracker editor (modal)
     ====================================================================== */
  function openEditor(existing, preset) {
    const isNew = !existing;
    const draft = Object.assign(
      { name: '', icon: '✨', color: S.state.trackers.length % 8, type: 'check', target: 1, unit: '', step: 1, days: [] },
      preset || {}, existing ? JSON.parse(JSON.stringify(existing)) : {});

    const typeOpts = Object.entries(S.TYPES).map(([k, v]) => `
      <button type="button" class="type-opt" data-type="${k}" aria-pressed="${draft.type === k}"><strong>${v.label}</strong><small>${v.desc}</small></button>`).join('');
    const order = [1, 2, 3, 4, 5, 6, 0];
    const emojiList = EMOJIS.includes(draft.icon) ? EMOJIS : [draft.icon, ...EMOJIS];

    modal.innerHTML = `
      <form method="dialog" class="form" id="editor" style="display:contents">
        <div class="modal__head"><h2 id="modalTitle">${isNew ? 'New tracker' : 'Edit tracker'}</h2>
          <button type="button" class="btn btn--ghost btn--icon btn--sm" data-close aria-label="Close">${icon('close')}</button></div>
        <div class="modal__body">
          ${isNew && !preset ? `
            <div class="field" style="margin-bottom:18px"><span class="label">Start from a template</span>
              <div class="templates">${S.TEMPLATES.slice(0, 8).map((tp, i) => `
                <button type="button" class="template" data-template="${i}" style="--tc:var(--c${tp.color})"><span class="ti" aria-hidden="true">${tp.icon}</span><span><strong>${esc(tp.name)}</strong><small>${esc(S.TYPES[tp.type].label)}</small></span></button>`).join('')}</div>
            </div>` : ''}
          <div class="form">
            <div class="field">
              <label for="fName">Name</label>
              <input class="input" id="fName" name="name" required maxlength="40" placeholder="e.g. Drink water, Practice guitar" value="${esc(draft.name)}" autocomplete="off">
            </div>
            <div class="field"><span class="label">Type</span><div class="type-grid">${typeOpts}</div></div>
            <div class="row row--wrap" id="fTargetRow">
              <div class="field" data-show="count duration">
                <label for="fTarget" id="fTargetLabel">Daily goal</label>
                <input class="input" id="fTarget" type="number" min="1" step="any" inputmode="decimal" value="${draft.target || 1}">
              </div>
              <div class="field" data-show="count number">
                <label for="fUnit">Unit</label>
                <input class="input" id="fUnit" maxlength="16" placeholder="glasses, km, pages…" value="${esc(draft.unit || '')}">
              </div>
              <div class="field" data-show="count duration number">
                <label for="fStep">Step size</label>
                <input class="input" id="fStep" type="number" min="0.01" step="any" inputmode="decimal" value="${draft.step || 1}">
              </div>
            </div>
            ${linksAvailable() ? `
            <div class="field" data-show="check count">
              <label for="fLinkSrc">Update automatically</label>
              <div class="row row--wrap">
                <select class="input" id="fLinkSrc">
                  <option value="">Off — I’ll log it myself</option>
                  ${Object.entries(LINKS).map(([k, v]) => `<option value="${k}"${draft.link && draft.link.src === k ? ' selected' : ''}>From ${v.label}</option>`).join('')}
                </select>
                <input class="input" id="fLinkUser" maxlength="120" placeholder="Your username" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(draft.link ? draft.link.user : '')}">
              </div>
              <span class="hint" id="fLinkHint" aria-live="polite"></span>
            </div>` : ''}
            <div class="field"><span class="label">Color</span>
              <div class="swatches" role="group" aria-label="Color">${COLOR_NAMES.map((n, i) => `<button type="button" class="swatch" data-color="${i}" aria-pressed="${draft.color === i}" aria-label="${n}" title="${n}" style="background:var(--c${i})"></button>`).join('')}</div>
            </div>
            <div class="field"><span class="label">Icon</span>
              <div class="emoji-grid" role="group" aria-label="Icon">${emojiList.map((e) => `<button type="button" data-emoji="${esc(e)}" aria-pressed="${draft.icon === e}" aria-label="${esc(e)}">${esc(e)}</button>`).join('')}</div>
              <span class="hint">Or type any emoji: <input class="input" id="fIcon" maxlength="4" value="${esc(draft.icon)}" style="width:72px;min-height:34px;display:inline-block;text-align:center;font-size:18px;padding:2px"></span>
            </div>
            <div class="field"><span class="label">Schedule</span>
              <div class="weekday-picker" role="group" aria-label="Scheduled days">
                ${order.map((x) => `<button type="button" data-day="${x}" aria-pressed="${!draft.days.length || draft.days.includes(x)}">${C.DOW[x].slice(0, 2)}</button>`).join('')}
              </div>
              <span class="hint" id="fSchedHint"></span>
            </div>
          </div>
        </div>
        <div class="modal__foot">
          ${isNew ? '' : `<button type="button" class="btn btn--outline" data-del style="color:var(--critical)">${icon('trash')} Delete</button>`}
          <span class="spacer"></span>
          <button type="button" class="btn btn--ghost" data-close>Cancel</button>
          <button type="submit" class="btn" value="save">${isNew ? 'Create tracker' : 'Save changes'}</button>
        </div>
      </form>`;

    const form = $('#editor', modal);
    const linkUI = () => {
      const src = $('#fLinkSrc', modal);
      if (!src) return;
      const user = $('#fLinkUser', modal), hint = $('#fLinkHint', modal);
      user.hidden = !src.value;
      hint.classList.remove('is-error');
      if (!src.value) { hint.textContent = 'Or let a coding profile fill in your days.'; return; }
      const L = LINKS[src.value];
      user.placeholder = `${L.label} username or profile link`;
      const prev = existing && existing.link;
      const same = prev && prev.src === src.value && prev.user.toLowerCase() === parseHandle(src.value, user.value).toLowerCase();
      const dayRule = DAY_RULE[src.value] || '';
      hint.textContent = `${draft.type === 'count' ? `Counts the problems you solve each day on ${L.label}` : `Ticks each day you solve a problem on ${L.label}`} (accepted only). Your profile must be public.${dayRule}${same ? ' ' + linkStatusText(existing) : ''}`;
    };
    const sync = () => {
      $$('[data-show]', modal).forEach((f) => (f.hidden = !f.dataset.show.split(' ').includes(draft.type)));
      $('#fTargetLabel', modal).textContent = draft.type === 'duration' ? 'Daily goal (minutes)' : 'Daily goal';
      $('#fTargetRow', modal).hidden = !['count', 'duration', 'number'].includes(draft.type);
      const days = draft.days.length ? draft.days : [0, 1, 2, 3, 4, 5, 6];
      $('#fSchedHint', modal).textContent = `${scheduleText({ days: draft.days })} — unscheduled days won’t break your streak.`;
      $$('[data-day]', modal).forEach((b) => b.setAttribute('aria-pressed', days.includes(Number(b.dataset.day))));
      linkUI();
    };
    const fillFrom = (tp) => {
      Object.assign(draft, { target: 1, unit: '', step: 1 }, tp);
      $('#fName', modal).value = draft.name;
      $('#fTarget', modal).value = draft.target || 1;
      $('#fUnit', modal).value = draft.unit || '';
      $('#fStep', modal).value = draft.step || 1;
      $('#fIcon', modal).value = draft.icon;
      $$('[data-type]', modal).forEach((b) => b.setAttribute('aria-pressed', b.dataset.type === draft.type));
      $$('[data-color]', modal).forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.color) === draft.color));
      $$('[data-emoji]', modal).forEach((b) => b.setAttribute('aria-pressed', b.dataset.emoji === draft.icon));
      sync();
    };
    sync();

    modal.onclick = async (e) => {
      if (e.target === modal) return closeModal();
      const b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-close')) return closeModal();
      if (b.dataset.template != null) return fillFrom(S.TEMPLATES[Number(b.dataset.template)]);
      if (b.dataset.type) {
        draft.type = b.dataset.type;
        if (draft.type === 'duration' && (!draft.target || draft.target < 5)) { draft.target = 30; draft.step = 5; $('#fTarget', modal).value = 30; $('#fStep', modal).value = 5; }
        if (!$('#fUnit', modal).value && S.TYPES[draft.type].unit && draft.type !== 'duration') $('#fUnit', modal).value = S.TYPES[draft.type].unit;
        $$('[data-type]', modal).forEach((x) => x.setAttribute('aria-pressed', x === b));
        sync();
      }
      if (b.dataset.color != null) { draft.color = Number(b.dataset.color); $$('[data-color]', modal).forEach((x) => x.setAttribute('aria-pressed', x === b)); }
      if (b.dataset.emoji) { draft.icon = b.dataset.emoji; $('#fIcon', modal).value = draft.icon; $$('[data-emoji]', modal).forEach((x) => x.setAttribute('aria-pressed', x === b)); }
      if (b.dataset.day != null) {
        const x = Number(b.dataset.day);
        let days = draft.days.length ? [...draft.days] : [0, 1, 2, 3, 4, 5, 6];
        days = days.includes(x) ? days.filter((y) => y !== x) : [...days, x];
        if (!days.length) { toast('Pick at least one day'); return; }
        draft.days = days.length === 7 ? [] : days.sort();
        sync();
      }
      if (b.hasAttribute('data-del')) { closeModal(); deleteTracker(existing.id); }
    };
    $('#fIcon', modal).addEventListener('input', (e) => {
      const v = e.target.value.trim();
      if (v) { draft.icon = v; $$('[data-emoji]', modal).forEach((x) => x.setAttribute('aria-pressed', x.dataset.emoji === v)); }
    });
    if ($('#fLinkSrc', modal)) {
      $('#fLinkSrc', modal).addEventListener('change', () => { linkUI(); if ($('#fLinkSrc', modal).value) $('#fLinkUser', modal).focus(); });
      $('#fLinkUser', modal).addEventListener('input', linkUI);
    }
    let saving = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (saving) return;
      const name = $('#fName', modal).value.trim();
      if (!name) { $('#fName', modal).focus(); toast('Give your tracker a name'); return; }
      const target = Math.max(0.01, Number($('#fTarget', modal).value) || 1);
      const step = Math.max(0.01, Number($('#fStep', modal).value) || 1);
      const data = { name, icon: draft.icon || '✨', color: draft.color, type: draft.type, target, step, unit: $('#fUnit', modal).value.trim(), days: draft.days };
      if (draft.type === 'duration') data.unit = 'min';

      // Auto-update link: a new or changed profile is checked before saving.
      const srcEl = $('#fLinkSrc', modal);
      let link = null, found = null;
      if (srcEl && srcEl.value && ['check', 'count'].includes(draft.type)) {
        const src = srcEl.value, user = parseHandle(src, $('#fLinkUser', modal).value);
        const hint = $('#fLinkHint', modal);
        const fail = (msg) => { hint.textContent = msg; hint.classList.add('is-error'); $('#fLinkUser', modal).focus(); };
        if (!user) return fail(`Enter your ${LINKS[src].label} username.`);
        const prev = existing && existing.link;
        if (prev && prev.src === src && prev.user.toLowerCase() === user.toLowerCase()) link = prev;
        else {
          const btn = form.querySelector('[type="submit"]'), label = btn.textContent;
          saving = true; btn.disabled = true; btn.textContent = 'Checking profile…';
          try { found = await lookupProfile(src, user); }
          catch (err) { return fail(linkErrorText(src, user, err.code)); }
          finally { saving = false; btn.disabled = false; btn.textContent = label; }
          if (!modal.open) return;
          link = { src, user, tz: localTz() };
        }
      }
      data.link = link;

      let id;
      if (isNew) { const t = S.addTracker(data); id = t.id; if (!found) toast(`${t.icon} ${t.name} created`); }
      else { id = existing.id; S.updateTracker(id, data); if (!found) toast('Saved'); }
      closeModal();
      if (found) afterLinked(id, link, found);
    });

    openModal();
    if (preset || !isNew) setTimeout(() => $('#fName', modal).focus(), 50);
  }

  function openModal() { if (!modal.open) modal.showModal(); }
  function closeModal() { if (modal.open) modal.close(); modal.onclick = null; }

  function confirmDialog({ title, message, ok = 'Confirm', danger = false }) {
    return new Promise((resolve) => {
      modal.innerHTML = `
        <div class="modal__head"><h2 id="modalTitle">${esc(title)}</h2></div>
        <div class="modal__body"><p class="muted">${message}</p></div>
        <div class="modal__foot"><button class="btn btn--ghost" data-no>Cancel</button><button class="btn ${danger ? 'btn--danger' : ''}" data-yes>${esc(ok)}</button></div>`;
      const onCancel = () => done(false);
      const done = (v) => { modal.removeEventListener('cancel', onCancel); closeModal(); resolve(v); };
      modal.onclick = (e) => {
        if (e.target === modal || e.target.closest('[data-no]')) done(false);
        else if (e.target.closest('[data-yes]')) done(true);
      };
      modal.addEventListener('cancel', onCancel);
      openModal();
      $('[data-no]', modal).focus();
    });
  }

  function deleteTracker(id) {
    const t = S.tracker(id);
    if (!t) return;
    const snapshot = S.removeTracker(id);
    toast(`Deleted ${t.name}`, { action: 'Undo', onAction: () => S.restoreTracker(snapshot), duration: 6000 });
  }

  function showShortcuts() {
    modal.innerHTML = `
      <div class="modal__head"><h2 id="modalTitle">Keyboard shortcuts</h2><button class="btn btn--ghost btn--icon btn--sm" data-close aria-label="Close">${icon('close')}</button></div>
      <div class="modal__body"><div class="shortcut-list">
        <span><span class="kbd">1</span> – <span class="kbd">4</span></span><span>Switch between Today, Insights, Trackers, Settings</span>
        <span><span class="kbd">←</span> <span class="kbd">→</span></span><span>Previous / next day (Today view)</span>
        <span class="kbd">T</span><span>Jump to today</span>
        <span class="kbd">N</span><span>New tracker</span>
        <span class="kbd">D</span><span>Toggle dark mode</span>
        <span class="kbd">?</span><span>Show this help</span>
      </div></div>`;
    modal.onclick = (e) => { if (e.target === modal || e.target.closest('[data-close]')) closeModal(); };
    openModal();
  }

  /* ======================================================================
     SETTINGS
     ====================================================================== */
  function renderSettings() {
    const s = S.settings;
    const seg = (key, opts) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button data-action="set" data-key="${key}" data-value="${v}" aria-pressed="${String(s[key]) === String(v)}">${l}</button>`).join('')}</div>`;
    const sw = (key, label, desc) => `
      <div class="setting"><div class="setting__text"><strong>${label}</strong><span>${desc}</span></div>
        <label class="switch"><input type="checkbox" data-action="switch" data-key="${key}" ${s[key] ? 'checked' : ''}><span class="track"></span><span class="sr-only">${label}</span></label></div>`;
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const entries = Object.keys(S.state.entries).length;

    view.innerHTML = `
      ${pageHead('Settings', 'Make Lifelogs feel like yours.')}
      <div class="settings">
        <section class="card" id="account">${accountHTML()}</section>
        ${remindersHTML()}

        <section class="card">
          <h2>Profile</h2>
          <div class="setting"><div class="setting__text"><strong>Your name</strong><span>Used for your daily greeting</span></div>
            <input class="input" style="max-width:240px" data-action="name" maxlength="30" placeholder="Your name" value="${esc(s.name)}"></div>
        </section>

        <section class="card">
          <h2>Appearance</h2>
          <div class="setting"><div class="setting__text"><strong>Theme</strong><span>Auto follows your device</span></div>${seg('theme', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']])}</div>
          <div class="setting"><div class="setting__text"><strong>Accent color</strong><span>Buttons, rings and highlights</span></div>
            <div class="swatches" role="group" aria-label="Accent color">${COLOR_NAMES.map((n, i) => `<button class="swatch" data-action="set" data-key="accent" data-value="${i}" aria-pressed="${s.accent === i}" aria-label="${n}" title="${n}" style="background:var(--c${i})"></button>`).join('')}</div></div>
          <div class="setting"><div class="setting__text"><strong>Density</strong><span>Compact fits more on small screens</span></div>${seg('density', [['comfortable', 'Comfortable'], ['compact', 'Compact']])}</div>
        </section>

        <section class="card">
          <h2>Behavior</h2>
          <div class="setting"><div class="setting__text"><strong>Week starts on</strong><span>Week strip, heatmap and charts</span></div>${seg('weekStart', [[1, 'Monday'], [0, 'Sunday']])}</div>
          ${sw('quotes', 'Daily insight', 'Show a personal message written from your data on the Today screen')}
          ${sw('celebrate', 'Celebrations', 'Confetti when you finish everything for the day')}
          ${sw('haptics', 'Haptic feedback', 'Gentle vibration on supported phones')}
        </section>

        <section class="card">
          <h2>Install on any device</h2>
          <div class="setting"><div class="setting__text"><strong>${standalone ? 'Installed ✓' : 'Add Lifelogs to your home screen'}</strong>
            <span>${standalone ? 'You’re running Lifelogs as an app.' : isIOS ? 'In Safari tap Share → “Add to Home Screen”.' : 'Works offline, launches like a native app on phone, tablet or desktop.'}</span></div>
            ${deferredInstall && !standalone ? `<button class="btn" data-action="install">${icon('download')} Install</button>` : ''}</div>
        </section>

        <section class="card">
          <h2>Your data</h2>
          <p class="card__sub" style="margin-top:4px">Everything is stored privately on this device — ${S.state.trackers.length} trackers, ${entries} days of entries. Export a backup to move between devices.</p>
          <div class="setting"><div class="setting__text"><strong>Backup</strong><span>Full backup you can import on any device</span></div>
            <div class="page-head__actions"><button class="btn btn--ghost btn--sm" data-action="export-json">${icon('download')} Export JSON</button>
            <button class="btn btn--ghost btn--sm" data-action="import">${icon('upload')} Import</button></div></div>
          <div class="setting"><div class="setting__text"><strong>Spreadsheet</strong><span>Open in Excel, Numbers or Google Sheets</span></div>
            <button class="btn btn--ghost btn--sm" data-action="export-csv">${icon('download')} Export CSV</button></div>
          <div class="setting"><div class="setting__text"><strong>Erase all data</strong><span>Deletes all trackers, entries and tasks. Settings are kept.</span></div>
            <button class="btn btn--danger btn--sm" data-action="erase">${icon('trash')} Erase</button></div>
        </section>

        <section class="card">
          <h2>About</h2>
          <div class="setting"><div class="setting__text"><strong>Lifelogs 1.1</strong><span>Private, offline-first personal tracker with optional sync across your devices. No ads, no tracking.</span></div>
            <button class="btn btn--ghost btn--sm" data-action="shortcuts">Keyboard shortcuts</button></div>
          <div class="setting"><div class="setting__text"><strong>Privacy policy</strong><span>What’s stored, where, and how to delete it</span></div>
            <a class="btn btn--ghost btn--sm" href="privacy.html" target="_blank" rel="noopener">Read policy</a></div>
        </section>
      </div>
      <input type="file" id="importFile" accept="application/json,.json" hidden>`;
  }

  /* ======================================================================
     Shared helpers
     ====================================================================== */
  function pageHead(title, sub, actions = '') {
    return `<header class="page-head"><div><h1>${title}</h1><p class="sub">${sub}</p></div>${actions ? `<div class="page-head__actions">${actions}</div>` : ''}</header>`;
  }
  function range(from, to) { const out = []; for (let k = from; k <= to; k = d.addDays(k, 1)) out.push(k); return out; }
  function chunk(arr, n) {
    // chunks aligned so the last chunk ends at the last element
    const out = [], rem = arr.length % n;
    if (rem) out.push(arr.slice(0, rem));
    for (let i = rem; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out.filter((c) => c.length === n || out.length === 1);
  }
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function toast(msg, { action, onAction, duration = 2800 } = {}) {
    const host = $('#toasts');
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action)}</button>` : ''}`;
    host.appendChild(el);
    const kill = () => { el.style.transition = 'opacity .2s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 200); };
    if (action) el.querySelector('button').onclick = () => { onAction(); kill(); };
    setTimeout(kill, duration);
    while (host.children.length > 3) host.firstChild.remove();
  }

  function confetti() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cv = $('#confetti'), ctx = cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; ctx.scale(dpr, dpr);
    const cs = getComputedStyle(document.documentElement);
    const colors = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => cs.getPropertyValue(`--c${i}`).trim());
    const parts = Array.from({ length: 160 }, () => ({
      x: innerWidth / 2 + (Math.random() - 0.5) * 160, y: innerHeight * 0.35,
      vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 14 - 4,
      r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3,
      w: 6 + Math.random() * 6, h: 4 + Math.random() * 6, c: colors[Math.floor(Math.random() * colors.length)],
    }));
    const t0 = performance.now();
    (function frame(t) {
      const el = t - t0;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      for (const p of parts) {
        p.vy += 0.38; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
        ctx.globalAlpha = Math.max(0, 1 - el / 2200);
        ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      }
      if (el < 2200) requestAnimationFrame(frame); else ctx.clearRect(0, 0, innerWidth, innerHeight);
    })(t0);
  }

  async function quickAdd(i) {
    const tp = S.TEMPLATES[i];
    const t = S.addTracker(Object.assign({ target: 1, unit: '', step: 1 }, tp));
    toast(`${t.icon} ${t.name} added`, { action: 'Edit', onAction: () => openEditor(S.tracker(t.id)) });
  }

  /* ======================================================================
     ACCOUNT & SYNC
     ====================================================================== */
  const Y = window.PulseSync;
  const STATUS = {
    synced:      { dot: 'var(--good)',     short: 'Synced' },
    syncing:     { dot: 'var(--accent)',   short: 'Syncing…', pulse: true },
    offline:     { dot: 'var(--warning)',  short: 'Offline' },
    error:       { dot: 'var(--critical)', short: 'Sync issue' },
    'signed-out':{ dot: 'var(--axis)',     short: 'Sign in to sync' },
    unavailable: { dot: 'var(--critical)', short: 'Sync unavailable' },
  };
  function ago(iso) {
    if (!iso) return 'never';
    const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
    if (s < 45) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return new Date(iso).toLocaleDateString();
  }
  function statusLine(info) {
    switch (info.status) {
      case 'synced': return `Synced ${ago(info.lastSyncedAt)} · all your devices are up to date`;
      case 'syncing': return 'Syncing…';
      case 'offline': return 'Offline — changes are saved on this device and will sync when you’re back online';
      case 'error': return `Couldn’t sync: ${info.error || 'unknown error'}. We’ll retry automatically.`;
      default: return '';
    }
  }
  function accountHTML() {
    const head = `<h2>Account &amp; sync</h2>`;
    if (!Y || !Y.configured) {
      return `${head}<div class="setting"><div class="setting__text"><strong>Cloud sync isn’t set up yet</strong>
        <span>Add your Supabase project URL and key to <code>js/config.js</code> to create accounts and sync across devices. See <em>README → Set up accounts &amp; sync</em>.</span></div></div>`;
    }
    if (!Y.available) {
      return `${head}<div class="setting"><div class="setting__text"><strong>Sync couldn’t start</strong><span>The sync library didn’t load. Check your connection and reload the page.</span></div></div>`;
    }
    const info = Y.info();
    if (!info.user) {
      return `${head}<div class="setting"><div class="setting__text"><strong>Sign in to sync across devices</strong>
          <span>Log a habit on your phone and see it on your laptop instantly. Your data is private to your account and still works offline.</span></div>
        <div class="page-head__actions"><button class="btn" data-action="auth" data-mode="signin">Sign in</button>
          <button class="btn btn--ghost" data-action="auth" data-mode="signup">Create account</button></div></div>`;
    }
    const st = STATUS[info.status] || STATUS.synced;
    const email = info.email || 'Signed in';
    return `${head}
      <div class="account">
        <div class="avatar" aria-hidden="true">${esc(email[0].toUpperCase())}</div>
        <div class="account__main">
          <strong>${esc(email)}</strong>
          <span class="sync-line"><i class="status-dot${st.pulse ? ' is-pulsing' : ''}" style="background:${st.dot}"></i>${esc(statusLine(info))}</span>
        </div>
      </div>
      <div class="setting"><div class="setting__text"><strong>Sync</strong><span>Happens automatically in the background and live across devices.</span></div>
        <div class="page-head__actions">
          <button class="btn btn--ghost btn--sm" data-action="sync-now" ${info.status === 'syncing' ? 'disabled' : ''}>Sync now</button>
          <button class="btn btn--ghost btn--sm" data-action="change-password">Change password</button>
          <button class="btn btn--outline btn--sm" data-action="sign-out">Sign out</button>
        </div></div>`;
  }
  function updateSyncUI() {
    if (!Y || !Y.configured) return;
    const info = Y.info();
    const st = STATUS[info.status] || STATUS['signed-out'];
    const chip = $('#syncChip');
    chip.hidden = false;
    chip.innerHTML = `<i class="status-dot${st.pulse ? ' is-pulsing' : ''}" style="background:${st.dot}"></i><span>${esc(info.user ? st.short : 'Sign in to sync')}</span>`;
    chip.title = info.user ? `${info.email} — ${statusLine(info)}` : 'Sign in to sync across devices';
    const dot = $('#syncDot');
    const alert = info.user && (info.status === 'offline' || info.status === 'error');
    dot.hidden = !alert;
    if (alert) { dot.style.background = st.dot; dot.title = st.short; }
    const section = $('#account', view);
    if (section && !section.contains(document.activeElement)) section.innerHTML = accountHTML();
  }

  function openAuth(mode = 'signin', email = '') {
    const titles = { signin: 'Welcome back', signup: 'Create your account', reset: 'Reset your password' };
    const submitLabel = { signin: 'Sign in', signup: 'Create account', reset: 'Send reset link' };
    const g = '<svg viewBox="0 0 24 24" aria-hidden="true" style="width:18px;height:18px"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.8 3.6-4.9 6.7-4.9Z"/></svg>';
    modal.innerHTML = `
      <form id="authForm" style="display:contents" novalidate>
        <div class="modal__head"><h2 id="modalTitle">${titles[mode]}</h2>
          <button type="button" class="btn btn--ghost btn--icon btn--sm" data-close aria-label="Close">${icon('close')}</button></div>
        <div class="modal__body"><div class="form">
          ${mode === 'reset'
            ? '<p class="muted">Enter your account email and we’ll send you a link to choose a new password.</p>'
            : `<p class="muted">${mode === 'signup' ? 'One account keeps your trackers in sync on every device.' : 'Sign in to sync your trackers across devices.'}</p>
               <div class="seg auth-tabs" role="group" aria-label="Account mode">
                 <button type="button" data-mode="signin" aria-pressed="${mode === 'signin'}">Sign in</button>
                 <button type="button" data-mode="signup" aria-pressed="${mode === 'signup'}">Create account</button>
               </div>`}
          ${Y.googleEnabled && mode !== 'reset' ? `<button type="button" class="btn btn--outline" data-google>${g} Continue with Google</button><div class="divider"><span>or with email</span></div>` : ''}
          <div class="field"><label for="aEmail">Email</label>
            <input class="input" id="aEmail" type="email" inputmode="email" autocomplete="email" required value="${esc(email)}" placeholder="you@example.com"></div>
          ${mode !== 'reset' ? `<div class="field"><label for="aPass">Password</label>
            <div class="pass-wrap"><input class="input" id="aPass" type="password" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" required minlength="6">
            <button type="button" class="link-btn pass-toggle" data-toggle-pass aria-label="Show password">Show</button></div>
            ${mode === 'signup' ? '<span class="hint">At least 6 characters.</span>' : ''}</div>` : ''}
          <p class="form-msg form-msg--error" id="aErr" role="alert" hidden></p>
          <p class="form-msg form-msg--ok" id="aOk" role="status" hidden></p>
          ${mode === 'signin' ? '<button type="button" class="link-btn" data-mode="reset">Forgot password?</button>' : ''}
          ${mode === 'reset' ? '<button type="button" class="link-btn" data-mode="signin">← Back to sign in</button>' : ''}
          ${mode !== 'reset' ? '<p class="hint">By continuing you agree to our <a href="privacy.html" target="_blank" rel="noopener">Privacy policy</a>.</p>' : ''}
        </div></div>
        <div class="modal__foot"><span class="spacer"></span>
          <button type="button" class="btn btn--ghost" data-close>Cancel</button>
          <button type="submit" class="btn" id="aSubmit">${submitLabel[mode]}</button></div>
      </form>`;
    const form = $('#authForm', modal);
    const err = $('#aErr', modal), ok = $('#aOk', modal), btn = $('#aSubmit', modal);
    const show = (el, msg) => { err.hidden = ok.hidden = true; if (msg) { el.textContent = msg; el.hidden = false; } };
    modal.onclick = async (e) => {
      if (e.target === modal || e.target.closest('[data-close]')) return closeModal();
      const m = e.target.closest('[data-mode]');
      if (m) return openAuth(m.dataset.mode, $('#aEmail', modal).value.trim());
      if (e.target.closest('[data-toggle-pass]')) {
        const p = $('#aPass', modal), b = e.target.closest('[data-toggle-pass]');
        const showing = p.type === 'text';
        p.type = showing ? 'password' : 'text';
        b.textContent = showing ? 'Show' : 'Hide';
        b.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
      }
      if (e.target.closest('[data-google]')) {
        const r = await Y.signInWithGoogle();
        if (r.error) show(err, r.error);
      }
    };
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const emailVal = $('#aEmail', modal).value.trim();
      const pass = mode !== 'reset' ? $('#aPass', modal).value : '';
      if (!/^\S+@\S+\.\S+$/.test(emailVal)) { show(err, 'Enter a valid email address.'); $('#aEmail', modal).focus(); return; }
      if (mode !== 'reset' && pass.length < 6) { show(err, 'Password must be at least 6 characters.'); $('#aPass', modal).focus(); return; }
      btn.disabled = true; const label = btn.textContent; btn.textContent = 'Please wait…';
      try {
        if (mode === 'signin') {
          const r = await Y.signIn(emailVal, pass);
          if (r.error) return show(err, r.error);
          closeModal(); toast('Signed in — syncing your data');
        } else if (mode === 'signup') {
          const r = await Y.signUp(emailVal, pass);
          if (r.error) return show(err, r.error);
          if (r.needsConfirmation) {
            show(ok, `Almost done! We sent a confirmation link to ${emailVal}. Open it, then come back and sign in.`);
            btn.hidden = true;
          } else { closeModal(); toast('Account created — your data is now syncing'); }
        } else {
          const r = await Y.resetPassword(emailVal);
          if (r.error) return show(err, r.error);
          show(ok, `If an account exists for ${emailVal}, a reset link is on its way.`);
          btn.hidden = true;
        }
      } finally { btn.disabled = false; btn.textContent = label; }
    });
    openModal();
    setTimeout(() => $(email ? (mode === 'reset' ? '#aEmail' : '#aPass') : '#aEmail', modal).focus(), 60);
  }

  function openNewPassword(recovery = false) {
    modal.innerHTML = `
      <form id="pwForm" style="display:contents" novalidate>
        <div class="modal__head"><h2 id="modalTitle">${recovery ? 'Choose a new password' : 'Change password'}</h2>
          <button type="button" class="btn btn--ghost btn--icon btn--sm" data-close aria-label="Close">${icon('close')}</button></div>
        <div class="modal__body"><div class="form">
          <div class="field"><label for="pw1">New password</label><input class="input" id="pw1" type="password" autocomplete="new-password" minlength="6" required></div>
          <div class="field"><label for="pw2">Confirm new password</label><input class="input" id="pw2" type="password" autocomplete="new-password" minlength="6" required></div>
          <p class="form-msg form-msg--error" id="pwErr" role="alert" hidden></p>
        </div></div>
        <div class="modal__foot"><span class="spacer"></span><button type="button" class="btn btn--ghost" data-close>Cancel</button><button type="submit" class="btn">Save password</button></div>
      </form>`;
    const fail = (m) => { const e = $('#pwErr', modal); e.textContent = m; e.hidden = false; };
    modal.onclick = (e) => { if (e.target === modal || e.target.closest('[data-close]')) closeModal(); };
    $('#pwForm', modal).addEventListener('submit', async (e) => {
      e.preventDefault();
      const a = $('#pw1', modal).value, b = $('#pw2', modal).value;
      if (a.length < 6) return fail('Password must be at least 6 characters.');
      if (a !== b) return fail('The passwords don’t match.');
      const r = await Y.updatePassword(a);
      if (r.error) return fail(r.error);
      closeModal(); toast('Password updated');
    });
    openModal();
    setTimeout(() => $('#pw1', modal).focus(), 60);
  }

  /** Asked once when signing in on a device that already has its own data. */
  function chooseFirstSync({ localTrackers, remoteTrackers, foreign }) {
    return new Promise((resolve) => {
      const intro = foreign
        ? `This device has <strong>${localTrackers} tracker${localTrackers === 1 ? '' : 's'}</strong> left by <strong>a different account</strong> that signed out. Only merge if that data is yours.`
        : `Your account has <strong>${remoteTrackers} tracker${remoteTrackers === 1 ? '' : 's'}</strong> in the cloud, and this device already has <strong>${localTrackers}</strong> of its own.`;
      modal.innerHTML = `
        <div class="modal__head"><h2 id="modalTitle">Combine your data?</h2></div>
        <div class="modal__body"><div class="form">
          <p class="muted">${intro}</p>
          <div class="choice-list">
            <button class="choice" data-choice="replace"><strong>Use my account’s data</strong><span>Replace what’s on this device with your account. This device’s current data will be removed.</span></button>
            <button class="choice" data-choice="merge"><strong>Merge both</strong><span>Keep everything from this device and add it to your account. Trackers created separately on each may appear twice.</span></button>
          </div>
        </div></div>`;
      let settled = false;
      const done = (v) => { settled = true; modal.removeEventListener('cancel', onCancel); modal.removeEventListener('close', onClose); closeModal(); resolve(v); };
      const onCancel = (e) => { e.preventDefault(); };   // a choice is required
      const onClick = (e) => { const c = e.target.closest('[data-choice]'); if (c) done(c.dataset.choice); };
      // If the browser force-closes the dialog without a choice, bring it back so sign-in never stalls.
      const onClose = () => { if (!settled) setTimeout(() => { if (!settled && !modal.open && $('[data-choice]', modal)) { modal.onclick = onClick; openModal(); } }, 0); };
      modal.addEventListener('cancel', onCancel);
      modal.addEventListener('close', onClose);
      modal.onclick = onClick;
      openModal();
      $(`[data-choice="${foreign ? 'replace' : 'merge'}"]`, modal).focus();
    });
  }

  async function signOutFlow() {
    if (Y.pendingCount() && navigator.onLine) await Y.syncNow();
    const pending = Y.pendingCount();
    modal.innerHTML = `
      <div class="modal__head"><h2 id="modalTitle">Sign out?</h2></div>
      <div class="modal__body"><div class="form">
        ${pending ? `<p class="form-msg form-msg--error" style="display:block"><strong>${pending} change${pending === 1 ? '' : 's'} haven’t synced yet</strong> because you’re offline. Keep the data on this device so you don’t lose them.</p>` : '<p class="muted">Everything is synced and safe in your account.</p>'}
        <label class="switch"><input type="checkbox" id="soWipe" ${pending ? '' : 'checked'}><span class="track"></span>Remove my data from this device</label>
        <span class="hint muted" style="font-size:12.5px">Recommended on shared or public devices. You can sign in again anytime to get it back.</span>
      </div></div>
      <div class="modal__foot"><span class="spacer"></span><button class="btn btn--ghost" data-no>Cancel</button><button class="btn" data-yes>Sign out</button></div>`;
    modal.onclick = async (e) => {
      if (e.target === modal || e.target.closest('[data-no]')) return closeModal();
      if (e.target.closest('[data-yes]')) {
        const wipe = $('#soWipe', modal).checked;
        closeModal();
        await removeDevicePush().catch(() => {});
        await Y.signOut({ wipe });
        selected = d.todayKey();
        render();
        toast(wipe ? 'Signed out — data removed from this device' : 'Signed out');
      }
    };
    openModal();
  }

  const signedIn = () => !!(Y && Y.user);

  /* ======================================================================
     Event wiring
     ====================================================================== */
  view.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-action]');
    if (el && el.dataset.action === 'jump-date' && el.showPicker) { try { el.showPicker(); } catch (_) {} }
    if (!el || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return;
    const card = el.closest('.tcard');
    const row = el.closest('.trow');
    const id = card ? card.dataset.id : row ? row.dataset.id : null;
    const t = id ? S.tracker(id) : null;
    const a = el.dataset.action;

    switch (a) {
      /* Today */
      case 'toggle': log(id, !S.get(selected, id)); break;
      case 'task-add': addTaskFromInput(); break;
      case 'task-toggle': toggleTask(el.closest('[data-task]').dataset.task); break;
      case 'task-edit': { const tk = S.task(el.closest('[data-task]').dataset.task); if (tk) openTaskEditor(tk); break; }
      case 'inc': log(id, round2((Number(S.get(selected, id)) || 0) + (t.type === 'duration' ? Number(t.step) || 5 : Number(t.step) || 1))); break;
      case 'dec': log(id, Math.max(0, round2((Number(S.get(selected, id)) || 0) - (t.type === 'duration' ? Number(t.step) || 5 : Number(t.step) || 1)))); break;
      case 'add': log(id, (Number(S.get(selected, id)) || 0) + Number(el.dataset.amount)); break;
      case 'rate': { const v = Number(el.dataset.value); log(id, Number(S.get(selected, id)) === v ? null : v); break; }
      case 'num-step': {
        const cur = S.get(selected, id);
        const base = cur != null ? Number(cur) : (previousValue(t, selected) || { value: 0 }).value;
        log(id, round2(Number(base) + Number(el.dataset.dir) * (Number(t.step) || 1)));
        break;
      }
      case 'pick-day': selected = el.dataset.key; render(); break;
      case 'week-prev': selected = d.addDays(selected, -7); render(); break;
      case 'week-next': selected = minKey(d.addDays(selected, 7), d.todayKey()); render(); break;
      case 'go-today': selected = d.todayKey(); render(); break;
      case 'new-tracker': openEditor(); break;
      case 'timer-start': startTimer(t); break;
      case 'timer-stop': stopTimer(t); break;
      case 'timer-cancel': cancelTimer(t); break;

      /* Insights */
      case 'range': ui.range = Number(el.dataset.value); render(); break;
      case 'toggle-table': ui.showTable = !ui.showTable; render(); break;

      /* Trackers */
      case 'edit': openEditor(t); break;
      case 'archive': S.updateTracker(id, { archived: true }); toast(`Archived ${t.name}`, { action: 'Undo', onAction: () => S.updateTracker(id, { archived: false }) }); break;
      case 'unarchive': S.updateTracker(id, { archived: false }); toast(`Restored ${t.name}`); break;
      case 'delete': {
        const ok = await confirmDialog({ title: `Delete “${t.name}”?`, message: 'This removes the tracker and all of its history. You can undo for a few seconds afterwards. Tip: archive it instead to keep the data.', ok: 'Delete', danger: true });
        if (ok) deleteTracker(id);
        break;
      }
      case 'toggle-archived': ui.showArchived = !ui.showArchived; render(); break;
      case 'quick-add': quickAdd(Number(el.dataset.index)); break;

      /* Settings */
      case 'set': {
        const key = el.dataset.key;
        let v = el.dataset.value;
        if (key === 'accent' || key === 'weekStart') v = Number(v);
        S.setSetting(key, v);
        break;
      }
      case 'export-json': download(`lifelogs-backup-${d.todayKey()}.json`, S.exportJSON(), 'application/json'); toast('Backup downloaded'); break;
      case 'export-csv': download(`lifelogs-${d.todayKey()}.csv`, S.exportCSV(), 'text/csv'); toast('CSV downloaded'); break;
      case 'import': $('#importFile').click(); break;
      case 'erase': {
        const ok = await confirmDialog({ title: 'Erase all data?', message: signedIn()
          ? 'All trackers, entries and tasks will be permanently deleted <strong>from your account and every device signed in to it</strong>. This cannot be undone.'
          : 'All trackers, entries and tasks on this device will be permanently deleted. This cannot be undone.', ok: 'Erase everything', danger: true });
        if (ok) { S.clearAll(); toast('All data erased'); }
        break;
      }
      case 'install': promptInstall(); break;
      case 'auth': openAuth(el.dataset.mode); break;
      case 'sync-now': Y.syncNow(); break;
      case 'change-password': openNewPassword(false); break;
      case 'sign-out': signOutFlow(); break;
      case 'shortcuts': showShortcuts(); break;
    }
  });

  // Inputs (notes, numbers, name, switches, selects, date)
  const noteTimers = new Map();
  view.addEventListener('input', (e) => {
    const el = e.target;
    const a = el.dataset.action;
    if (a === 'note') {
      const id = el.closest('.tcard').dataset.id;
      const status = $('[data-status]', el.closest('.tcard'));
      status.textContent = 'Saving…';
      const day = selected;   // save to the day being edited, even if the user switches days within the debounce
      clearTimeout(noteTimers.get(id));
      noteTimers.set(id, setTimeout(() => {
        const t = S.tracker(id);
        if (t && t.createdAt && day < t.createdAt) S.updateTracker(id, { createdAt: day });
        S.set(day, id, el.value.trim() ? el.value : null);
        status.textContent = 'Saved ✓';
        el.closest('.tcard').classList.toggle('is-done', !!el.value.trim());
      }, 400));
    } else if (a === 'name') {
      S.setSetting('name', el.value);
    }
  });
  view.addEventListener('change', (e) => {
    const el = e.target;
    const a = el.dataset.action;
    if (a === 'reminder-toggle') return toggleReminder(el);
    if (a === 'reminder-time') return changeReminderTime(el);
    if (a === 'number') {
      const id = el.closest('.tcard').dataset.id;
      const v = el.value === '' ? null : Number(el.value);
      if (v != null && !Number.isFinite(v)) return;
      log(id, v);
    } else if (a === 'switch') {
      S.setSetting(el.dataset.key, el.checked);
    } else if (a === 'detail') {
      ui.detailId = el.value; render();
    } else if (a === 'jump-date') {
      if (el.value && el.value <= d.todayKey()) { selected = el.value; render(); }
    } else if (el.id === 'importFile') {
      importFile(el.files[0]);
      el.value = '';
    }
  });
  view.addEventListener('keydown', (e) => {
    if (e.target.dataset.action === 'number' && e.key === 'Enter') e.target.blur();
    if (e.target.id === 'taskInput' && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addTaskFromInput(); }
  });

  async function importFile(file) {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || !Array.isArray(data.trackers) || typeof data.entries !== 'object') throw new Error('Not a Lifelogs backup');
      const ok = await confirmDialog({ title: 'Import backup?', message: `This replaces your current data with <strong>${data.trackers.length} trackers</strong> and <strong>${Object.keys(data.entries).length} days</strong> of entries from the file.`, ok: 'Import' });
      if (!ok) return;
      S.replaceAll(data);
      applySettings();
      toast('Backup imported');
    } catch (err) {
      toast('That file isn’t a valid Lifelogs backup');
    }
  }

  const round2 = (n) => Math.round(n * 100) / 100;
  const minKey = (a, b) => (a < b ? a : b);

  // Global keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (['input', 'textarea', 'select'].includes(tag) || e.target.isContentEditable || modal.open) return;
    const k = e.key;
    if (k >= '1' && k <= '4') { location.hash = ['today', 'insights', 'trackers', 'settings'][Number(k) - 1]; }
    else if (k === 'n' || k === 'N') { e.preventDefault(); openEditor(); }
    else if (k === 't' || k === 'T') { selected = d.todayKey(); if (route !== 'today') location.hash = 'today'; else render(); }
    else if (k === 'd' || k === 'D') {
      const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
      S.setSetting('theme', dark ? 'light' : 'dark');
    }
    else if (k === '?') showShortcuts();
    else if (route === 'today' && (k === 'ArrowLeft' || k === 'ArrowRight')) {
      if (e.target.closest && e.target.closest('[data-drag]')) return;
      const next = d.addDays(selected, k === 'ArrowLeft' ? -1 : 1);
      if (next <= d.todayKey()) { selected = next; render(); }
    }
  });

  modal.addEventListener('close', () => { modal.onclick = null; });

  // Store → UI
  S.subscribe((type, detail) => {
    if (type === 'error') return toast(detail);
    if (type === 'settings') {
      applySettings();
      if (detail === 'name') { if (route === 'today') render(); return; }
      if (route === 'settings' && ['theme', 'accent', 'density'].includes(detail)) {
        $$('[data-action="set"]', view).forEach((b) => b.setAttribute('aria-pressed', String(S.settings[b.dataset.key]) === b.dataset.value));
        return;
      }
      render();
      return;
    }
    if (type === 'tasks') { if (route === 'today') refreshTodo(); return; }
    if (type === 'auto') { renderRemote(); return; }
    if (type === 'trackers' || type === 'reset') render();
    if (type === 'remote') { applySettings(); renderRemote(); }
  });

  // Changes from another device/tab: re-render in place, but never while you're typing.
  let remotePending = false;
  const isTyping = () => { const a = document.activeElement; return !!(a && view.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)); };
  function renderRemote() {
    if (isTyping() || modal.open) { remotePending = true; return; }
    remotePending = false;
    const y = window.scrollY;
    render({ quiet: true });
    window.scrollTo(0, y);
  }
  view.addEventListener('focusout', () => setTimeout(() => { if (remotePending) renderRemote(); }, 0));
  modal.addEventListener('close', () => setTimeout(() => { if (remotePending) renderRemote(); }, 0));

  // Day rollover (app left open overnight / resumed from background)
  const checkRollover = () => {
    const now = d.todayKey();
    if (now !== lastToday) {
      if (selected === lastToday) selected = now;
      lastToday = now;
      S.pruneTasks(now);
      render();
    }
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkRollover(); });
  setInterval(checkRollover, 60000);
  window.addEventListener('pagehide', () => S.flush());

  /* ======================================================================
     Built-in timer (duration trackers)
     Timers are stored as start timestamps on this device, so they keep counting
     while the app is closed and survive reloads. The screen stays awake while a
     timer runs and Lifelogs is open.
     ====================================================================== */
  const TIMERS_KEY = 'lifelogs.timers';
  const timers = {
    all() {
      try {
        const o = JSON.parse(localStorage.getItem(TIMERS_KEY) || '{}');
        const out = {};
        for (const id of Object.keys(o || {})) {
          const x = o[id];
          if (S.tracker(id) && x && Number.isFinite(x.start) && x.start <= Date.now() && S.clean.isDayKey(x.day)) out[id] = { start: x.start, day: x.day };
        }
        return out;
      } catch (_) { return {}; }
    },
    save(o) { try { localStorage.setItem(TIMERS_KEY, JSON.stringify(o)); } catch (_) {} },
  };
  function fmtClock(ms) {
    const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  }
  function timerHTML(t, k, quick) {
    const tm = timers.all()[t.id];
    if (tm) {
      return `<div class="timer" role="group" aria-label="${esc(t.name)} timer">
          <span class="timer__dot" aria-hidden="true"></span>
          <strong class="timer__clock" data-timer-for="${t.id}">${fmtClock(Date.now() - tm.start)}</strong>
          ${tm.day !== k ? `<span class="timer__note">for ${esc(C.shortDate(tm.day))}</span>` : ''}
          <span class="spacer"></span>
          <button class="btn btn--ghost btn--icon btn--sm" data-action="timer-cancel" aria-label="Discard timer" title="Discard">${icon('close')}</button>
          <button class="btn btn--sm" data-action="timer-stop">Stop &amp; log</button>
        </div>`;
    }
    const chips = quick.map((q) => `<button class="chip" data-action="add" data-amount="${q}">+${fmtDuration(q)}</button>`).join('');
    const start = k === d.todayKey() ? `<button class="chip chip--timer" data-action="timer-start" aria-label="Start a timer for ${esc(t.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>Timer</button>` : '';
    return `<div class="chips">${chips}${start}</div>`;
  }
  function startTimer(t) {
    if (!t) return;
    const all = timers.all();
    all[t.id] = { start: Date.now(), day: d.todayKey() };
    timers.save(all);
    refreshCard(t.id);
    syncWakeLock(); tickTimers();
    if (S.settings.haptics && navigator.vibrate) navigator.vibrate(8);
  }
  async function stopTimer(t) {
    const all = timers.all(), tm = t && all[t.id];
    if (!tm) return;
    const ms = Date.now() - tm.start;
    if (ms < 30000) {
      delete all[t.id]; timers.save(all); refreshCard(t.id); syncWakeLock(); tickTimers();
      return toast('Timer was under 30 seconds, so nothing was logged');
    }
    const min = Math.max(1, Math.round(ms / 60000));
    if (min > 6 * 60 && !(await confirmDialog({ title: 'Log the whole timer?', message: `This timer has been running for <strong>${esc(fmtDuration(min))}</strong>. Log all of it to ${esc(t.name)}?`, ok: 'Log it' }))) return;
    const fresh = timers.all();
    delete fresh[t.id]; timers.save(fresh);
    const total = round2((Number(S.get(tm.day, t.id)) || 0) + min);
    if (tm.day === selected) log(t.id, total);
    else { S.set(tm.day, t.id, total); render({ quiet: true }); }
    syncWakeLock(); tickTimers();
    toast(`Logged ${fmtDuration(min)} of ${t.name}`);
  }
  async function cancelTimer(t) {
    const tm = t && timers.all()[t.id];
    if (!tm) return;
    if (!(await confirmDialog({ title: 'Discard timer?', message: `<strong>${esc(fmtClock(Date.now() - tm.start))}</strong> of ${esc(t.name)} won’t be logged.`, ok: 'Discard', danger: true }))) return;
    const all = timers.all(); delete all[t.id]; timers.save(all);
    refreshCard(t.id); syncWakeLock(); tickTimers();
  }
  function tickTimers() {
    const all = timers.all(), ids = Object.keys(all);
    for (const el of $$('[data-timer-for]', view)) {
      const tm = all[el.dataset.timerFor];
      if (tm) el.textContent = fmtClock(Date.now() - tm.start);
    }
    const pill = $('#timerPill');
    if (pill) {
      if (ids.length) {
        const first = all[ids[0]], tr = S.tracker(ids[0]);
        pill.textContent = `⏱ ${fmtClock(Date.now() - first.start)} · ${tr ? tr.name : ''}${ids.length > 1 ? ` +${ids.length - 1}` : ''}`;
        pill.hidden = false;
      } else pill.hidden = true;
    }
  }
  setInterval(tickTimers, 1000);
  // Keep the screen awake while a timer runs (re-acquired when the app comes back to the front).
  let wakeLock = null;
  async function syncWakeLock() {
    const want = Object.keys(timers.all()).length > 0 && document.visibilityState === 'visible';
    try {
      if (want && !wakeLock && 'wakeLock' in navigator) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      } else if (!want && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch (_) { wakeLock = null; }
  }
  document.addEventListener('visibilitychange', () => { syncWakeLock(); tickTimers(); });
  window.addEventListener('storage', (e) => { if (e.key === TIMERS_KEY) { if (route === 'today') render({ quiet: true }); tickTimers(); syncWakeLock(); } });

  /* ======================================================================
     Daily reminders (Web Push)
     This device subscribes with the browser's push service and stores the
     subscription in Supabase (table lifelogs_push). A scheduled Edge Function
     checks the account's synced data at the chosen time and only notifies
     when something is still left to log.
     ====================================================================== */
  const VAPID_KEY = (window.PULSE_CONFIG || {}).vapidPublicKey || '';
  const REMINDERS_KEY = 'lifelogs.reminders';
  const reminders = {
    get() {
      try {
        const o = JSON.parse(localStorage.getItem(REMINDERS_KEY) || '{}');
        // on = daily check-in reminder; device = this device is registered for pushes (daily and/or task reminders)
        return { on: o.on === true, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(o.time) ? o.time : '20:00', device: o.device === true };
      } catch (_) { return { on: false, time: '20:00', device: false }; }
    },
    save(v) { try { localStorage.setItem(REMINDERS_KEY, JSON.stringify(v)); } catch (_) {} },
  };
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const pushAvailable = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const localTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (_) { return 'UTC'; } };
  function keyBytes(b64) {
    const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  }
  async function currentSubscription({ create = false } = {}) {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    // A subscription made with a different key can't receive our pushes → replace it.
    if (sub && sub.options && sub.options.applicationServerKey) {
      const have = new Uint8Array(sub.options.applicationServerKey), want = keyBytes(VAPID_KEY);
      if (have.length !== want.length || have.some((b, i) => b !== want[i])) { await sub.unsubscribe().catch(() => {}); sub = null; }
    }
    if (!sub && create) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_KEY) });
    return sub;
  }
  async function saveSubscription(sub, { time, daily, resetToday = false }) {
    const j = sub.toJSON();
    const row = { user_id: Y.user.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, remind_at: time, tz: localTz(), daily };
    if (resetToday) row.last_sent_on = null;
    let { error } = await Y.client.from('lifelogs_push').upsert(row, { onConflict: 'endpoint' });
    if (error && /daily/.test(error.message || '')) {
      // Database not updated for task reminders yet (supabase/reminders.sql not re-run): keep the daily reminder working.
      delete row.daily;
      ({ error } = await Y.client.from('lifelogs_push').upsert(row, { onConflict: 'endpoint' }));
    }
    if (error) throw error;
  }
  /** Register this device for pushes. Call from a tap: it may ask for notification permission. */
  async function registerDevice({ daily = reminders.get().on, resetToday = false } = {}) {
    const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    if (perm !== 'granted') throw new Error(perm === 'denied' ? 'blocked' : 'dismissed');
    const time = reminders.get().time;
    let sub = await currentSubscription({ create: true });
    try { await saveSubscription(sub, { time, daily, resetToday }); }
    catch (err) {
      // This browser's subscription may still be registered to another account → start fresh.
      await sub.unsubscribe().catch(() => {});
      sub = await currentSubscription({ create: true });
      await saveSubscription(sub, { time, daily, resetToday });
    }
    reminders.save({ ...reminders.get(), device: true });
  }
  /** Remove this device's registration (sign-out, or nothing left to remind about). */
  async function removeDevicePush() {
    const r = reminders.get();
    reminders.save({ ...r, on: false, device: false });
    if (!pushAvailable()) return;
    const sub = await currentSubscription().catch(() => null);
    if (sub) {
      if (signedIn()) await Y.client.from('lifelogs_push').delete().eq('endpoint', sub.endpoint);
      await sub.unsubscribe().catch(() => {});
    }
  }
  /** Open tasks whose reminder hasn't fired yet (or only just did). */
  const pendingTaskReminders = () => S.tasks().some((t) => !t.done && t.remindAt && Date.parse(t.remindAt) > Date.now() - 3600e3);
  async function enableReminders(time) {
    reminders.save({ ...reminders.get(), time });
    await registerDevice({ daily: true, resetToday: true });
    reminders.save({ ...reminders.get(), on: true, time });
  }
  async function disableReminders() {
    if (pendingTaskReminders() && signedIn()) {
      // Task reminders still need this device: keep it registered, just stop the daily nudge.
      const sub = await currentSubscription({ create: true });
      await saveSubscription(sub, { time: reminders.get().time, daily: false });
      reminders.save({ ...reminders.get(), on: false });
    } else {
      await removeDevicePush();
    }
  }
  /** On start-up and sign-in: keep the server copy current (time zone changes, renewed subscriptions). */
  async function refreshReminders() {
    const r = reminders.get();
    if (!VAPID_KEY || !pushAvailable() || !signedIn()) return;
    if (!r.on && !pendingTaskReminders()) return;
    if (Notification.permission !== 'granted') { reminders.save({ ...r, on: false, device: false }); return; }
    try {
      await saveSubscription(await currentSubscription({ create: true }), { time: r.time, daily: r.on });
      reminders.save({ ...reminders.get(), device: true });
    } catch (err) { console.warn('Lifelogs reminders:', err); }
  }

  function remindersHTML() {
    if (!VAPID_KEY || !Y || !Y.available) return '';
    const r = reminders.get();
    const head = '<h2>Reminders</h2>';
    const note = (html) => `<section class="card" id="reminders">${head}<p class="muted">${html}</p></section>`;
    if (isIOS() && !isStandalone()) {
      return note('On iPhone and iPad, reminders work once Lifelogs is on your Home Screen. Tap <strong>Share</strong> → <strong>Add to Home Screen</strong>, then open Lifelogs from there and come back to this page.');
    }
    if (!pushAvailable()) return note('This browser can’t show notifications. Try Chrome, Edge, Firefox or Safari.');
    if (!signedIn()) {
      return `<section class="card" id="reminders">${head}
        <div class="setting"><div class="setting__text"><strong>Daily reminder</strong><span>Sign in to get a nudge when something is still left to log. Reminders come from your account, so they work even when Lifelogs is closed.</span></div>
        <button class="btn btn--sm" data-action="auth">Sign in</button></div></section>`;
    }
    if (Notification.permission === 'denied') {
      return note('Notifications are blocked for Lifelogs. Allow them in your browser’s site settings (or your phone’s notification settings), then reload this page.');
    }
    return `<section class="card" id="reminders">${head}
      <div class="setting"><div class="setting__text"><strong>Daily reminder</strong><span>One nudge a day at your chosen time, only if something is still left to log. Works even when Lifelogs is closed.</span></div>
        <label class="switch"><input type="checkbox" data-action="reminder-toggle" ${r.on ? 'checked' : ''}><span class="track"></span><span class="sr-only">Daily reminder</span></label></div>
      <div class="setting"><div class="setting__text"><strong>Time</strong><span>Your local time · ${esc(localTz())}</span></div>
        <input class="input input--time" type="time" data-action="reminder-time" value="${r.time}" aria-label="Reminder time" ${r.on ? '' : 'disabled'}></div>
    </section>`;
  }
  async function toggleReminder(el) {
    el.disabled = true;
    const time = reminders.get().time;
    try {
      if (el.checked) {
        await enableReminders(time);
        toast(`Reminders on. You’ll get a nudge at ${time} when something’s left to log.`);
      } else {
        await disableReminders();
        toast('Reminders off');
      }
    } catch (err) {
      const m = err && err.message;
      toast(m === 'blocked' ? 'Notifications are blocked for Lifelogs. Allow them in your browser or phone settings.'
        : m === 'dismissed' ? 'Reminders need permission to show notifications.'
          : 'Couldn’t update reminders. Check your connection and try again.');
      if (m !== 'blocked' && m !== 'dismissed') console.warn('Lifelogs reminders:', err);
    }
    if (route === 'settings') render({ quiet: true });
  }
  async function changeReminderTime(el) {
    const time = el.value;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return;
    reminders.save({ ...reminders.get(), time });
    try {
      const sub = await currentSubscription({ create: true });
      await saveSubscription(sub, { time, daily: true, resetToday: true });
      toast(`Reminder moved to ${time}`);
    } catch (err) { console.warn('Lifelogs reminders:', err); toast('Couldn’t save the new time. Check your connection and try again.'); }
  }
  /* ======================================================================
     To-do list — one-off tasks, each with an optional reminder.
     Signed in: the reminder is pushed by the server (works with Lifelogs closed).
     Otherwise: Lifelogs notifies while it's open.
     ====================================================================== */
  const NOTIFIED_KEY = 'lifelogs.taskNotified';
  const pad2 = (n) => String(n).padStart(2, '0');
  const localDateVal = (x) => `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`;
  const localTimeVal = (x) => `${pad2(x.getHours())}:${pad2(x.getMinutes())}`;

  function fmtWhen(iso) {
    const at = new Date(iso);
    const time = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    const k = d.toKey(at), today = d.todayKey();
    if (k === today) return time;
    if (k === d.addDays(today, 1)) return `Tomorrow ${time}`;
    if (k === d.addDays(today, -1)) return `Yesterday ${time}`;
    const days = d.diffDays(today, k);
    if (days > 1 && days < 7) return `${at.toLocaleDateString(undefined, { weekday: 'short' })} ${time}`;
    return `${at.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${time}`;
  }
  function sortedTasks() {
    const all = S.tasks();
    // Tasks with a reminder first (soonest first), then the rest in the order they were added.
    const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
    const open = all.filter((t) => !t.done).sort((a, b) =>
      (a.remindAt && b.remindAt ? cmp(a.remindAt, b.remindAt) : a.remindAt ? -1 : b.remindAt ? 1 : 0) || cmp(a.createdAt, b.createdAt));
    return open.concat(all.filter((t) => t.done));
  }
  function todoHTML() {
    const list = sortedTasks();
    const open = list.filter((t) => !t.done).length;
    const now = Date.now();
    const rows = list.map((t) => {
      const late = !t.done && t.remindAt && Date.parse(t.remindAt) <= now;
      const when = t.remindAt ? fmtWhen(t.remindAt) : '';
      const bell = t.done ? '' : `<button class="todo__bell${t.remindAt ? ' is-set' : ''}${late ? ' is-late' : ''}" data-action="task-edit" aria-label="${t.remindAt ? `Reminder ${esc(when)}, change it` : 'Set a reminder'}">${icon('bell')}${t.remindAt ? `<span>${esc(when)}</span>` : ''}</button>`;
      return `<li class="todo__item${t.done ? ' is-done' : ''}" data-task="${t.id}">
          <button class="todo__check" data-action="task-toggle" aria-pressed="${t.done}" aria-label="${t.done ? 'Mark as not done' : 'Mark as done'}: ${esc(t.title)}">${icon('check')}</button>
          <button class="todo__title" data-action="task-edit">${esc(t.title)}</button>
          ${bell}
        </li>`;
    }).join('');
    return `<section class="card todo" id="todo" aria-labelledby="todoTitle">
        <div class="todo__head"><h2 id="todoTitle">To-do</h2><span>${list.length ? (open ? `${open} left` : 'All done ✓') : ''}</span></div>
        ${rows ? `<ul class="todo__list">${rows}</ul>` : ''}
        <div class="todo__add">
          <input class="input" id="taskInput" maxlength="200" placeholder="Add a task…" aria-label="New task" autocomplete="off" enterkeyhint="done">
          <button class="btn btn--sm" data-action="task-add">${icon('plus')} Add</button>
        </div>
        ${list.length && !list.some((t) => t.remindAt) ? '<p class="hint todo__tip">Tap 🔔 on a task to get a reminder for it.</p>' : ''}
      </section>`;
  }
  function refreshTodo() {
    const el = $('#todo', view);
    if (!el) return;
    const input = $('#taskInput', view);
    const focused = document.activeElement === input, value = input ? input.value : '';
    el.outerHTML = todoHTML();
    const next = $('#taskInput', view);
    if (next) { next.value = value; if (focused) next.focus(); }
  }
  function addTaskFromInput() {
    const input = $('#taskInput', view);
    const title = input ? input.value.trim() : '';
    if (!title) { if (input) input.focus(); return; }
    input.value = '';
    S.addTask(title);
    if (S.settings.haptics && navigator.vibrate) navigator.vibrate(8);
  }
  function toggleTask(id) {
    const t = S.task(id);
    if (!t) return;
    const done = !t.done;
    S.updateTask(id, { done, doneOn: done ? d.todayKey() : null });
    if (done && S.settings.haptics && navigator.vibrate) navigator.vibrate(12);
    if (done && !S.tasks().some((x) => !x.done)) toast('All tasks done 🎉 Ticked tasks clear away tomorrow.');
  }
  function deleteTask(id) {
    const snap = S.removeTask(id);
    if (snap) toast(`Deleted “${snap.task.title.slice(0, 40)}”`, { action: 'Undo', onAction: () => S.restoreTask(snap), duration: 6000 });
  }

  /** What a reminder can do on this device right now. */
  function reminderMode() {
    if (!('Notification' in window)) return 'toast';
    if (Notification.permission === 'denied') return 'blocked';
    if (VAPID_KEY && Y && Y.available && signedIn() && pushAvailable() && !(isIOS() && !isStandalone())) return 'push';
    return 'local';
  }
  function reminderNote(mode) {
    if (mode === 'push') return 'You’ll get a notification on your signed-in devices, even when Lifelogs is closed.';
    if (mode === 'blocked') return 'Notifications are blocked for Lifelogs. Allow them in your browser or phone settings to get reminders.';
    if (isIOS() && !isStandalone()) return 'On iPhone, add Lifelogs to your Home Screen and sign in to get reminders when it’s closed.';
    if (Y && Y.available && VAPID_KEY) return 'Without an account you’re reminded only while Lifelogs is open. Sign in to get reminders when it’s closed.';
    return 'You’ll be reminded while Lifelogs is open.';
  }
  function quickTimes() {
    const now = new Date(), out = [];
    const inHour = new Date(now.getTime() + 60 * 60000); inHour.setSeconds(0, 0);
    inHour.setMinutes(Math.ceil(inHour.getMinutes() / 5) * 5);
    out.push(['In 1 hour', inHour]);
    if (now.getHours() < 17) { const ev = new Date(now); ev.setHours(18, 0, 0, 0); out.push(['This evening', ev]); }
    const tm = new Date(now); tm.setDate(tm.getDate() + 1); tm.setHours(9, 0, 0, 0); out.push(['Tomorrow morning', tm]);
    return out;
  }

  function openTaskEditor(task) {
    const at = task.remindAt ? new Date(task.remindAt) : null;
    const quick = quickTimes();
    const mode = reminderMode();
    modal.innerHTML = `
      <form class="form" id="taskForm" style="display:contents" novalidate>
        <div class="modal__head"><h2 id="modalTitle">Task</h2>
          <button type="button" class="btn btn--ghost btn--icon btn--sm" data-close aria-label="Close">${icon('close')}</button></div>
        <div class="modal__body"><div class="form">
          <div class="field"><label for="tTitle">What needs doing?</label>
            <input class="input" id="tTitle" maxlength="200" value="${esc(task.title)}" autocomplete="off"></div>
          <div class="field"><span class="label">Remind me</span>
            <div class="chips" role="group" aria-label="Quick reminder times">
              ${quick.map(([label, x], i) => `<button type="button" class="chip" data-quick="${i}">${esc(label)}</button>`).join('')}
            </div>
            <div class="todo__when">
              <input class="input" type="date" id="tDate" aria-label="Reminder date" min="${d.todayKey()}" value="${at ? localDateVal(at) : ''}">
              <input class="input input--time" type="time" id="tTime" aria-label="Reminder time" value="${at ? localTimeVal(at) : ''}">
              <button type="button" class="btn btn--ghost btn--sm" data-clear ${at ? '' : 'hidden'}>No reminder</button>
            </div>
            <span class="hint" id="tHint">${esc(reminderNote(mode))}</span>
          </div>
        </div></div>
        <div class="modal__foot">
          <button type="button" class="btn btn--outline" data-del style="color:var(--critical)">${icon('trash')} Delete</button>
          <span class="spacer"></span>
          <button type="button" class="btn btn--ghost" data-close>Cancel</button>
          <button type="submit" class="btn">Save</button>
        </div>
      </form>`;
    const date = $('#tDate', modal), time = $('#tTime', modal), hint = $('#tHint', modal), clear = $('[data-clear]', modal);
    const showClear = () => { clear.hidden = !date.value && !time.value; };
    const fail = (msg) => { hint.textContent = msg; hint.classList.add('is-error'); };
    date.addEventListener('input', showClear);
    time.addEventListener('input', () => { if (time.value && !date.value) date.value = d.todayKey(); showClear(); });

    modal.onclick = (e) => {
      if (e.target === modal) return closeModal();
      const b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-close')) return closeModal();
      if (b.dataset.quick != null) {
        const x = quick[Number(b.dataset.quick)][1];
        date.value = localDateVal(x); time.value = localTimeVal(x); showClear();
      }
      if (b.hasAttribute('data-clear')) { date.value = ''; time.value = ''; showClear(); }
      if (b.hasAttribute('data-del')) { closeModal(); deleteTask(task.id); }
    };
    $('#taskForm', modal).addEventListener('submit', async (e) => {
      e.preventDefault();
      const title = $('#tTitle', modal).value.trim();
      if (!title) { $('#tTitle', modal).focus(); return fail('Give the task a name.'); }
      let remindAt = null;
      if (date.value || time.value) {
        if (!time.value) { time.focus(); return fail('Pick a time for the reminder.'); }
        const when = new Date(`${date.value || d.todayKey()}T${time.value}`);
        if (!Number.isFinite(when.getTime())) return fail('That date doesn’t look right.');
        remindAt = when.toISOString();
        if (remindAt !== task.remindAt && when.getTime() <= Date.now() + 30000) return fail('Pick a time in the future.');
      }
      const changed = remindAt && remindAt !== task.remindAt;
      // Ask for notification permission while we still have the tap (browsers require it).
      if (changed && 'Notification' in window && Notification.permission === 'default') {
        try { await Notification.requestPermission(); } catch (_) {}
      }
      closeModal();
      S.updateTask(task.id, { title, remindAt });
      if (changed) armTaskReminder(remindAt);
    });
    openModal();
  }

  async function armTaskReminder(remindAt) {
    const when = fmtWhen(remindAt), mode = reminderMode();
    if (mode === 'push') {
      try {
        if (!reminders.get().device) await registerDevice();
        return toast(`🔔 Reminder set for ${when}`);
      } catch (err) {
        console.warn('Lifelogs reminders:', err);
        if (err && err.message === 'dismissed') return toast(`Reminder saved for ${when}, but Lifelogs needs permission to show notifications.`, { duration: 6000 });
        return toast(`Reminder saved for ${when}. Lifelogs will remind you while it’s open; this device couldn’t be registered for notifications.`, { duration: 6000 });
      }
    }
    if (mode === 'blocked') return toast(`Reminder saved for ${when}, but notifications are blocked for Lifelogs. Allow them in your settings.`, { duration: 7000 });
    toast(`🔔 Reminder set for ${when}. ${reminderNote(mode)}`, { duration: 6000 });
  }

  /** While Lifelogs is open: fire reminders this device doesn't get from the server. */
  function checkTaskReminders() {
    const now = Date.now();
    const serverDelivers = reminders.get().device && signedIn() && 'Notification' in window && Notification.permission === 'granted';
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem(NOTIFIED_KEY) || '{}') || {}; } catch (_) {}
    let changed = false, crossed = false;
    for (const t of S.tasks()) {
      if (t.done || !t.remindAt || seen[t.id] === t.remindAt) continue;
      const at = Date.parse(t.remindAt);
      if (at > now) continue;
      seen[t.id] = t.remindAt; changed = true; crossed = true;
      if (!serverDelivers && now - at < 3600e3) notifyTask(t);
    }
    if (changed) {
      for (const id of Object.keys(seen)) if (!S.task(id)) delete seen[id];
      try { localStorage.setItem(NOTIFIED_KEY, JSON.stringify(seen)); } catch (_) {}
    }
    if (crossed && route === 'today') refreshTodo();   // show it as due
  }
  async function notifyTask(t) {
    if ('Notification' in window && Notification.permission === 'granted' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification(t.title.slice(0, 120), {
          body: 'Reminder from your to-do list', icon: 'icons/icon-192.png?v=2', badge: 'icons/badge-96.png',
          tag: `lifelogs-task-${t.id}`, data: { url: './index.html#today' },
        });
        return;
      } catch (_) { /* fall back to an in-app message */ }
    }
    toast(`🔔 ${t.title}`, { action: 'Done', onAction: () => S.updateTask(t.id, { done: true, doneOn: d.todayKey() }), duration: 15000 });
  }
  setInterval(checkTaskReminders, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { S.pruneTasks(); checkTaskReminders(); } });

  /* ======================================================================
     Auto-update from coding profiles (LeetCode, Codeforces).
     Signed in: the activity-sync function writes new days into your synced
     data (hourly in the background, and right away when Lifelogs opens).
     Signed out: Lifelogs asks the function for your public activity and fills
     in days on this device.
     ====================================================================== */
  const LINKS = {
    leetcode: { label: 'LeetCode', parse: /leetcode\.com\/(?:u\/)?([A-Za-z0-9_.-]+)/i },
    codeforces: { label: 'Codeforces', parse: /codeforces\.com\/profile\/([A-Za-z0-9_.-]+)/i },
    codechef: { label: 'CodeChef', parse: /codechef\.com\/users\/([A-Za-z0-9_.-]+)/i },
    gfg: { label: 'GeeksforGeeks', parse: /geeksforgeeks\.org\/(?:user|profile)\/([A-Za-z0-9_.-]+)/i },
  };
  /** How each site decides which day a solve belongs to (shown under the username). */
  const DAY_RULE = {
    leetcode: ' Days match your LeetCode calendar (a day ends at midnight UTC).',
    codechef: ' Days follow CodeChef’s calendar (India time).',
    gfg: ' Days follow India time; each problem counts once, on the day you first solved it.',
    codeforces: '',
  };
  const LINK_STATE_KEY = 'lifelogs.links';
  const linkState = {
    get() { try { const o = JSON.parse(localStorage.getItem(LINK_STATE_KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (_) { return {}; } },
    save(v) { try { localStorage.setItem(LINK_STATE_KEY, JSON.stringify(v)); } catch (_) {} },
  };
  const linksAvailable = () => !!(Y && Y.available);
  const linkKeyOf = (l) => `${l.src}:${String(l.user).toLowerCase()}:2`;   // ":2" = LeetCode uses its own (UTC) days
  /** Accept a username, "@username" or a pasted profile link. */
  function parseHandle(src, input) {
    let s = String(input || '').trim();
    const m = LINKS[src] && s.match(LINKS[src].parse);
    if (m) s = m[1];
    s = s.replace(/^@/, '').replace(/\/+$/, '');
    return /^[A-Za-z0-9_.-]{1,40}$/.test(s) ? s : '';
  }
  async function callActivity(body, auth = false) {
    const cfg = window.PULSE_CONFIG || {};
    let token = cfg.supabaseKey;
    if (auth) {
      const { data } = await Y.client.auth.getSession();
      token = data && data.session && data.session.access_token;
      if (!token) throw Object.assign(new Error('signed out'), { code: 'unauthorized' });
    }
    let res;
    try {
      res = await fetch(`${cfg.supabaseUrl}/functions/v1/activity-sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseKey, Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
    } catch (err) { throw Object.assign(new Error('offline'), { code: 'offline' }); }
    let j = null;
    try { j = await res.json(); } catch (_) {}
    if (res.ok && j) return j;
    const code = j && typeof j.error === 'string' ? j.error : res.status === 404 ? 'not_deployed' : 'unreachable';
    throw Object.assign(new Error(code), { code });
  }
  const lookupProfile = (src, user, tz = localTz()) => callActivity({ action: 'lookup', src, user, tz });
  function linkErrorText(src, user, code) {
    const label = LINKS[src] ? LINKS[src].label : 'the site';
    switch (code) {
      case 'not_found': return `Couldn’t find “${user}” on ${label}. Check the spelling, and that the profile is public.`;
      case 'not_deployed': return 'Auto-update isn’t set up on the server yet (the activity-sync function is missing).';
      case 'offline': return 'You’re offline. Connect to the internet to link a profile.';
      default: return `Couldn’t reach ${label} right now. Try again in a minute.`;
    }
  }
  function linkStatus(t) {
    const st = t && t.link && linkState.get()[t.id];
    return st && st.key === linkKeyOf(t.link) ? st : null;
  }
  function linkStatusText(t) {
    const st = linkStatus(t);
    if (!st || !st.at) return 'Not checked yet.';
    const when = ago(st.at);
    if (!st.ok) return `Last check ${when} failed: ${st.error === 'not_found' ? 'profile not found' : 'site unreachable'}.`;
    return `Checked ${when} · solves on ${plural(Number(st.days) || 0, 'day')} in the last year.`;
  }
  function linkTagHTML(t) {
    if (!t.link || !LINKS[t.link.src]) return '';
    const st = linkStatus(t), bad = st && st.ok === false;
    const title = `Updates from ${LINKS[t.link.src].label} (${t.link.user}). ${linkStatusText(t)}`;
    return `<span class="link-tag${bad ? ' is-error' : ''}" title="${esc(title)}">${bad ? '⚠' : '↻'} ${esc(LINKS[t.link.src].label)}</span>`;
  }

  let linksBusy = false, linksLast = 0;
  /** Check linked trackers now. Throttled to every 10 minutes unless forced. */
  async function runLinks({ force = false } = {}) {
    if (!linksAvailable() || linksBusy || navigator.onLine === false) return;
    const linked = S.trackers().filter((t) => t.link && LINKS[t.link.src]);
    if (!linked.length || (!force && Date.now() - linksLast < 10 * 60000)) return;
    linksBusy = true; linksLast = Date.now();
    const st = linkState.get(), now = new Date().toISOString();
    try {
      if (signedIn()) {
        await Y.syncNow();                       // make sure the server has the latest links
        let r = await callActivity({ action: 'sync' }, true);
        if (linked.some((t) => !r.results[t.id])) {
          // A link made moments ago may still be on its way up: try once more.
          await new Promise((ok) => setTimeout(ok, 3000));
          await Y.syncNow();
          r = await callActivity({ action: 'sync' }, true);
        }
        for (const t of linked) {
          const x = r.results[t.id];
          if (x) st[t.id] = { key: linkKeyOf(t.link), at: x.checkedAt || now, ok: x.ok, error: x.error, days: x.activeDays };
        }
        if (Object.values(r.results).some((x) => x.added)) Y.syncNow();
      } else {
        for (const t of linked) {
          const key = linkKeyOf(t.link), prev = st[t.id] && st[t.id].key === key ? st[t.id] : null;
          try {
            const found = await lookupProfile(t.link.src, t.link.user, t.link.tz);
            S.autoFill(t.id, found.days, prev ? prev.mark : null);
            st[t.id] = { key, at: now, ok: true, error: null, days: found.activeDays, mark: Math.max((prev && prev.mark) || 0, Number(found.latest) || 0) || null };
          } catch (err) {
            if (err.code === 'offline' || err.code === 'not_deployed') throw err;
            st[t.id] = Object.assign({}, prev, { key, at: now, ok: false, error: err.code || 'unreachable' });
          }
        }
      }
    } catch (err) {
      console.warn('Lifelogs activity sync:', err);
    } finally {
      linkState.save(st);
      linksBusy = false;
      if (route === 'today' || route === 'trackers') renderRemote();
    }
  }
  /** Right after linking: fill in what we found, remember it, and let the server take over when signed in. */
  function afterLinked(id, link, found) {
    const added = S.autoFill(id, found.days, null);
    const st = linkState.get();
    st[id] = { key: linkKeyOf(link), at: new Date().toISOString(), ok: true, error: null, days: found.activeDays, mark: Number(found.latest) || null };
    linkState.save(st);
    toast(`Linked to ${LINKS[link.src].label} · ${found.activeDays ? `solves on ${plural(found.activeDays, 'day')} in the last year${added ? ', filled in' : ''}` : 'no solves in the last year yet'}`, { duration: 4500 });
    if (signedIn()) runLinks({ force: true });
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) runLinks(); });

  /* ======================================================================
     PWA: install prompt + offline service worker
     ====================================================================== */
  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    $('#installBtn').hidden = false;
    if (route === 'settings') render();
  });
  window.addEventListener('appinstalled', () => { deferredInstall = null; $('#installBtn').hidden = true; toast('Lifelogs installed 🎉'); });
  async function promptInstall() {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice;
    deferredInstall = null;
    $('#installBtn').hidden = true;
  }
  $('#installBtn').addEventListener('click', promptInstall);

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  /* ======================================================================
     Boot
     ====================================================================== */
  applySettings();
  if (Y) {
    Y.onFirstSyncConflict = chooseFirstSync;
    Y.onRecovery = () => openNewPassword(true);
    let lastUser = null, linksSynced = false;
    Y.onChange((info) => {
      updateSyncUI(info);
      const uid = info.user ? info.user.id : null;
      if (uid !== lastUser) { lastUser = uid; linksSynced = false; if (uid) refreshReminders(); if (route === 'settings') render({ quiet: true }); }
      // Once this account's data is in, check linked coding profiles.
      if (uid && info.status === 'synced' && !linksSynced) { linksSynced = true; runLinks({ force: true }); }
    });
    $('#syncChip').addEventListener('click', () => { location.hash = 'settings'; });
    Y.init();
    updateSyncUI();
    setInterval(() => { if (Y.user) updateSyncUI(); }, 30000); // refresh "x min ago"
  }
  C.initHover($('#tooltip'));
  initDrag();
  tickTimers();
  syncWakeLock();
  S.pruneTasks();
  window.addEventListener('hashchange', navigate);
  navigate();
  setTimeout(checkTaskReminders, 1500);
  setTimeout(() => { if (!signedIn()) runLinks({ force: true }); }, 2500);

  // Optional deep links from the manifest shortcuts: ?action=new
  const params = new URLSearchParams(location.search);
  if (params.get('action') === 'new') setTimeout(() => openEditor(), 100);
})();
