/* =========================================================================
   Lifelogs — tiny dependency-free SVG chart kit
   Charts render at the container's real pixel width (labels stay legible on
   phones) and re-render on resize. Hover is handled by one delegated layer.
   Mark specs: bars ≤24px, 4px rounded data-end, square at baseline,
   2px lines, ≥8px markers with a 2px surface ring, hairline grid.
   ========================================================================= */
(function () {
  'use strict';

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const D = () => window.PulseStore.dates;

  const shortDate = (k) => { const d = D().fromKey(k); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
  const longDate = (k) => { const d = D().fromKey(k); return `${DOW[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; };

  function niceScale(max, ticks = 4) {
    if (!(max > 0)) return { max: 4, step: 1 };
    const raw = max / ticks;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 && mag >= 10 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
    return { max: Math.ceil(max / step) * step, step };
  }
  const compact = (n) => {
    const a = Math.abs(n);
    if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
    if (a >= 1e4) return (n / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, '') + 'K';
    return Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 1 });
  };

  const emptyNote = (x, y) => `<text x="${x}" y="${y}" text-anchor="middle" style="font-size:13px">No entries in this period</text>`;

  /** Show every Nth x label so labels never collide (based on the longest label). */
  function labelEvery(data, n, iw) {
    const longest = Math.max(1, ...data.map((p) => String(p.label || '').length));
    const fit = Math.max(2, Math.floor(iw / (longest * 6.6 + 14)));
    return Math.max(1, Math.ceil(n / fit));
  }

  /** Column with 4px rounded data-end, square at the baseline. */
  function colPath(x, y, w, h) {
    if (h <= 0) return '';
    const r = Math.min(4, w / 2, h);
    const b = y + h;
    return `M${x},${b}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${b}Z`;
  }

  /* ---------------- Progress ring ---------------- */
  function ring(pct, size = 132, stroke = 12) {
    const r = (size - stroke) / 2, c = 2 * Math.PI * r;
    const off = c * (1 - Math.max(0, Math.min(1, pct)));
    return `<svg viewBox="0 0 ${size} ${size}" aria-hidden="true">
      <circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>
      <circle class="bar" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"
        stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${off}"/>
    </svg>`;
  }

  /* ---------------- Heatmap (calendar) ---------------- */
  // Sequential: one hue, from the empty-cell tone to the full tracker colour.
  const LEVELS = [0, 35, 58, 80, 100];
  const level = (s) => (s <= 0 ? 0 : s < 0.34 ? 1 : s < 0.67 ? 2 : s < 1 ? 3 : 4);
  const levelFill = (color, l) => l === 0 ? 'var(--empty-cell)' : `color-mix(in oklab, var(--c${color}) ${LEVELS[l]}%, var(--empty-cell))`;

  function heatmap(width, { tracker, weekStart = 1, fmt }) {
    const S = window.PulseStore, d = D();
    const cell = 13, gap = 3, step = cell + gap, left = 30, top = 18;
    const weeks = Math.max(8, Math.min(53, Math.floor((width - left) / step)));
    const today = d.todayKey();
    // align start to weekStart
    let start = d.addDays(today, -(weeks - 1) * 7);
    const off = (d.weekday(start) - weekStart + 7) % 7;
    start = d.addDays(start, -off);

    let cells = '', months = '', lastMonth = -1;
    for (let w = 0; w < weeks; w++) {
      for (let i = 0; i < 7; i++) {
        const k = d.addDays(start, w * 7 + i);
        if (k > today) continue;
        const x = left + w * step, y = top + i * step;
        if (i === 0) {
          const m = d.fromKey(k).getMonth();
          if (m !== lastMonth && w < weeks - 1) { months += `<text x="${x}" y="11">${MONTHS[m]}</text>`; lastMonth = m; }
        }
        const v = S.get(k, tracker.id);
        const sched = S.isScheduled(tracker, k);
        const l = level(S.score(tracker, v));
        const tip = `<strong>${esc(longDate(k))}</strong>${v == null ? '<span class="muted">' + (sched ? 'Nothing logged' : 'Rest day') + '</span>' : esc(fmt(v))}`;
        cells += `<rect class="mark heat-cell${k === today ? ' is-today' : ''}" data-tip="${esc(tip)}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3"
          style="fill:${levelFill(tracker.color, l)};stroke:${k === today ? 'var(--text)' : 'none'};stroke-width:${k === today ? 1.5 : 0}"/>`;
      }
    }
    let labels = '';
    for (let i = 0; i < 7; i += 2) {
      const dow = (weekStart + i) % 7;
      labels += `<text x="0" y="${top + i * step + cell - 2}">${DOW[dow]}</text>`;
    }
    const w = left + weeks * step, h = top + 7 * step;
    const legend = `<div class="heat-legend"><span>Less</span>${[0, 1, 2, 3, 4].map((l) => `<i style="background:${levelFill(tracker.color, l)}"></i>`).join('')}<span>More</span></div>`;
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(tracker.name)} activity over the last ${weeks} weeks">${months}${labels}${cells}</svg>${legend}`;
  }

  /* ---------------- Column chart ---------------- */
  function columns(width, { data, color = 'var(--accent)', goal, goalLabel, fmt = compact, yFmt = compact, height = 220, label, maxHint, fixedMax, fixedStep }) {
    const padL = 40, padR = 8, padT = 22, padB = 26;
    const iw = Math.max(40, width - padL - padR), ih = height - padT - padB;
    const n = data.length || 1;
    const slot = iw / n;
    const bw = Math.max(2, Math.min(24, slot - 2));
    const vmax = Math.max(goal || 0, maxHint || 0, ...data.map((p) => p.value || 0));
    const { max, step } = fixedMax ? { max: fixedMax, step: fixedStep || fixedMax / 4 } : niceScale(vmax);
    const y = (v) => padT + ih - (v / max) * ih;

    let grid = '';
    for (let v = 0; v <= max + 1e-9; v += step) {
      const yy = Math.round(y(v)) + 0.5;
      grid += `<line class="${v === 0 ? 'base-line' : 'grid-line'}" x1="${padL}" x2="${width - padR}" y1="${yy}" y2="${yy}"/>`;
      grid += `<text class="axis-text" x="${padL - 8}" y="${yy + 4}" text-anchor="end">${esc(yFmt(v))}</text>`;
    }

    let bars = '', hits = '', xlabels = '';
    const every = labelEvery(data, n, iw);
    data.forEach((p, i) => {
      const cx = padL + slot * i + slot / 2;
      const v = p.value || 0;
      const top = y(v);
      if (v > 0) bars += `<path class="mark" data-idx="${i}" d="${colPath(cx - bw / 2, top, bw, padT + ih - top)}" style="fill:${p.color || color}"/>`;
      const tip = `<strong>${esc(p.tipTitle || p.label)}</strong>${p.value == null ? '<span class="muted">Nothing logged</span>' : esc(fmt(p.value))}`;
      hits += `<rect class="hit" data-idx="${i}" data-tip="${esc(tip)}" x="${padL + slot * i}" y="${padT}" width="${slot}" height="${ih}"/>`;
      if ((n - 1 - i) % every === 0) xlabels += `<text x="${cx}" y="${height - 6}" text-anchor="middle">${esc(p.label)}</text>`;
    });

    let goalLine = '';
    if (goal) {
      const gy = Math.round(y(goal)) + 0.5;
      goalLine = `<line class="goal-line" x1="${padL}" x2="${width - padR}" y1="${gy}" y2="${gy}"/>
        <text class="goal-text" x="${width - padR}" y="${gy - 6}" text-anchor="end">${esc(goalLabel || 'Goal ' + fmt(goal))}</text>`;
    }
    const empty = data.every((p) => p.value == null) ? emptyNote(padL + iw / 2, padT + ih / 2) : '';
    return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label || 'Column chart')}">${grid}${bars}${goalLine}${xlabels}${empty}${hits}</svg>`;
  }

  /* ---------------- Line chart (ratings / measurements) ---------------- */
  function line(width, { data, color = 'var(--accent)', fmt = compact, yFmt = compact, height = 220, label, yMin, yMax }) {
    const padL = 40, padR = 14, padT = 22, padB = 26;
    const iw = Math.max(40, width - padL - padR), ih = height - padT - padB;
    const vals = data.map((p) => p.value).filter((v) => v != null && Number.isFinite(+v)).map(Number);
    let lo = yMin != null ? yMin : Math.min(...vals), hi = yMax != null ? yMax : Math.max(...vals);
    if (!vals.length) { lo = 0; hi = 1; }
    if (yMin == null) { const span = (hi - lo) || Math.abs(hi) || 1; lo = Math.max(0, lo - span * 0.15); }
    const { step } = niceScale((hi - lo) || 1);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step; if (hi === lo) hi = lo + step;
    const n = data.length;
    const x = (i) => padL + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
    const y = (v) => padT + ih - ((v - lo) / (hi - lo)) * ih;

    let grid = '';
    for (let v = lo; v <= hi + 1e-9; v += step) {
      const yy = Math.round(y(v)) + 0.5;
      grid += `<line class="${v === lo ? 'base-line' : 'grid-line'}" x1="${padL}" x2="${width - padR}" y1="${yy}" y2="${yy}"/>`;
      grid += `<text class="axis-text" x="${padL - 8}" y="${yy + 4}" text-anchor="end">${esc(yFmt(v))}</text>`;
    }
    // segments break on gaps
    let path = '', area = '', seg = [];
    const flush = () => {
      if (!seg.length) return;
      path += 'M' + seg.map(([a, b]) => `${a},${b}`).join('L');
      if (seg.length > 1) area += `M${seg[0][0]},${padT + ih}L` + seg.map(([a, b]) => `${a},${b}`).join('L') + `L${seg[seg.length - 1][0]},${padT + ih}Z`;
      seg = [];
    };
    data.forEach((p, i) => { if (p.value == null || !Number.isFinite(+p.value)) flush(); else seg.push([x(i), y(+p.value)]); });
    flush();

    let lastI = -1; data.forEach((p, i) => { if (p.value != null && Number.isFinite(+p.value)) lastI = i; });
    let end = '';
    if (lastI >= 0) {
      const ex = x(lastI), ey = y(+data[lastI].value);
      end = `<circle cx="${ex}" cy="${ey}" r="4" style="fill:${color};stroke:var(--surface);stroke-width:2"/>`;
      const anchor = ex > width - 60 ? 'end' : 'start';
      end += `<text class="value-label" x="${anchor === 'end' ? ex - 8 : ex + 8}" y="${ey - 8}" text-anchor="${anchor}">${esc(fmt(+data[lastI].value))}</text>`;
    }

    let hits = '', xlabels = '';
    const every = labelEvery(data, n, iw);
    const slot = n > 1 ? iw / (n - 1) : iw;
    data.forEach((p, i) => {
      const has = p.value != null && Number.isFinite(+p.value);
      const tip = `<strong>${esc(p.tipTitle || p.label)}</strong>${has ? esc(fmt(+p.value)) : '<span class="muted">Nothing logged</span>'}`;
      hits += `<rect class="hit" data-idx="${i}" data-cx="${x(i)}" ${has ? `data-cy="${y(+p.value)}"` : ''} data-tip="${esc(tip)}" x="${x(i) - slot / 2}" y="${padT}" width="${slot}" height="${ih}"/>`;
      if ((n - 1 - i) % every === 0) xlabels += `<text x="${x(i)}" y="${height - 6}" text-anchor="middle">${esc(p.label)}</text>`;
    });
    const cross = `<line class="crosshair" x1="0" x2="0" y1="${padT}" y2="${padT + ih}" style="stroke:var(--axis);stroke-width:1;display:none"/>
      <circle class="crossdot" r="5" style="fill:${color};stroke:var(--surface);stroke-width:2;display:none"/>`;
    return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label || 'Line chart')}">
      ${grid}<path d="${area}" style="fill:${color};opacity:.1"/>
      <path d="${path}" fill="none" style="stroke:${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${cross}${end}${xlabels}${vals.length ? '' : emptyNote(padL + iw / 2, padT + ih / 2)}${hits}</svg>`;
  }

  /* ---------------- Sparkline ---------------- */
  function spark(width, { data, height = 28 }) {
    const n = data.length; if (n < 2) return '';
    const max = Math.max(1e-9, ...data), min = Math.min(0, ...data);
    const x = (i) => 2 + (i / (n - 1)) * (width - 6);
    const y = (v) => 2 + (height - 4) * (1 - (v - min) / (max - min || 1));
    const pts = data.map((v, i) => `${x(i)},${y(v)}`).join('L');
    return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true">
      <path d="M${pts}" fill="none" stroke="var(--axis)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${x(n - 1)}" cy="${y(data[n - 1])}" r="3.5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/></svg>`;
  }

  /* ---------------- Mounting + hover layer ---------------- */
  const mounted = new Map();
  const ro = 'ResizeObserver' in window ? new ResizeObserver((entries) => {
    for (const e of entries) {
      const m = mounted.get(e.target);
      if (!m) continue;
      const w = Math.floor(e.contentRect.width);
      if (w && Math.abs(w - m.w) > 2) { m.w = w; e.target.innerHTML = m.render(w); }
    }
  }) : null;

  function mount(el, render) {
    if (!el) return;
    const w = Math.floor(el.clientWidth) || 600;
    el.innerHTML = render(w);
    mounted.set(el, { render, w });
    if (ro) ro.observe(el);
  }
  function unmountAll() { if (ro) mounted.forEach((_, el) => ro.unobserve(el)); mounted.clear(); }

  function initHover(tooltip) {
    let activeChart = null;
    const clear = () => {
      tooltip.hidden = true;
      if (activeChart) {
        activeChart.classList.remove('is-hovering');
        activeChart.querySelectorAll('.is-active').forEach((n) => n.classList.remove('is-active'));
        activeChart.querySelectorAll('.crosshair,.crossdot').forEach((n) => (n.style.display = 'none'));
        activeChart = null;
      }
    };
    const show = (target, cx, cy) => {
      const chart = target.closest('.chart');
      if (activeChart && activeChart !== chart) clear();
      activeChart = chart;
      tooltip.innerHTML = target.dataset.tip;
      tooltip.hidden = false;
      const r = tooltip.getBoundingClientRect();
      const half = r.width / 2;
      const left = Math.max(half + 8, Math.min(window.innerWidth - half - 8, cx));
      tooltip.style.left = left + 'px';
      tooltip.style.top = Math.max(r.height + 20, cy) + 'px';
      const idx = target.dataset.idx;
      if (chart && idx != null) {
        chart.querySelectorAll('.is-active').forEach((n) => n.classList.remove('is-active'));
        const marks = chart.querySelectorAll(`.mark[data-idx="${idx}"]`);
        chart.classList.toggle('is-hovering', marks.length > 0);
        marks.forEach((n) => n.classList.add('is-active'));
        const ch = chart.querySelector('.crosshair'), dot = chart.querySelector('.crossdot');
        if (ch && target.dataset.cx) {
          ch.setAttribute('x1', target.dataset.cx); ch.setAttribute('x2', target.dataset.cx); ch.style.display = '';
          if (target.dataset.cy) { dot.setAttribute('cx', target.dataset.cx); dot.setAttribute('cy', target.dataset.cy); dot.style.display = ''; }
          else dot.style.display = 'none';
        }
      } else if (chart) {
        chart.classList.add('is-hovering');
        chart.querySelectorAll('.is-active').forEach((n) => n.classList.remove('is-active'));
        target.classList.add('is-active');
      }
    };
    document.addEventListener('pointermove', (e) => {
      const t = e.target.closest && e.target.closest('[data-tip]');
      if (t) show(t, e.clientX, e.clientY); else if (!tooltip.hidden) clear();
    });
    document.addEventListener('pointerdown', (e) => {
      const t = e.target.closest && e.target.closest('[data-tip]');
      if (t && e.pointerType !== 'mouse') show(t, e.clientX, e.clientY);
    });
    document.addEventListener('scroll', clear, true);
    window.addEventListener('blur', clear);
  }

  window.PulseCharts = { ring, heatmap, columns, line, spark, mount, unmountAll, initHover, esc, compact, shortDate, longDate, MONTHS, DOW };
})();
