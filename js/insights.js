/* =========================================================================
   Lifelogs — smart insights
   Writes short, personal sentences from the user's own data. Runs entirely
   on-device: nothing is sent anywhere. Wording varies by day but stays stable
   within a day, so messages don't flicker on every re-render.
   ========================================================================= */
(function () {
  'use strict';

  const S = window.PulseStore;
  const d = S.dates;
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  /* ---------------- wording helpers ---------------- */
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  const pctOf = (x) => `${Math.round(x * 100)}%`;
  const num = (v) => (Math.round(v * 10) / 10).toLocaleString(undefined, { maximumFractionDigits: 1 });
  function ordinal(n) {
    const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }
  function dur(min) {
    const m = Math.round(min);
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60), r = m % 60;
    return r ? `${h}h ${r}m` : `${h}h`;
  }
  /** A tracker value in words, e.g. "3 glasses", "1h 20m", "72.4 kg". */
  function amount(t, v) {
    if (t.type === 'duration') return dur(v);
    if (t.type === 'count') return t.unit ? `${num(v)} ${t.unit}` : plural(num(v), 'time');
    return t.unit ? `${num(v)} ${t.unit}` : num(v);
  }
  function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  /** Pick a phrasing that stays the same all day for the same topic. */
  const pick = (seed, options) => options[hash(seed) % options.length];
  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const period = (n) => (n >= 365 ? 'the past year' : `the last ${n} days`);

  const measurable = () => S.trackers().filter((t) => t.type !== 'note');
  const startOf = (t, k) => !t.createdAt || t.createdAt <= k;

  function* days(from, to) { for (let k = from; k <= to; k = d.addDays(k, 1)) yield k; }

  /** Completion across trackers between two days (inclusive). */
  function overall(from, to, trackers = measurable()) {
    let done = 0, total = 0;
    for (const t of trackers) { const r = S.rate(t, from, to); done += r.done; total += r.total; }
    return { done, total, pct: total ? done / total : 0 };
  }

  /** Per-weekday stats for one tracker or all; returns [{day, value, n}] with enough data. */
  function byWeekday(from, to, valueOf, minN = 2) {
    const acc = DAYS.map(() => []);
    for (const k of days(from, to)) { const v = valueOf(k); if (v != null) acc[d.weekday(k)].push(v); }
    return acc.map((xs, day) => ({ day, value: avg(xs), n: xs.length })).filter((x) => x.n >= minN);
  }
  function bestWorst(rows) {
    if (rows.length < 3) return null;
    const sorted = [...rows].sort((a, b) => b.value - a.value);
    return { best: sorted[0], worst: sorted[sorted.length - 1] };
  }

  /* ======================================================================
     TODAY — one or two sentences for the hero
     ====================================================================== */
  function today(k) {
    const all = S.trackers();
    if (!all.length) return 'Welcome to Lifelogs. Add your first tracker below; once you’ve logged a few days, personal insights will appear right here.';

    const due = all.filter((t) => t.type !== 'note' && S.isScheduled(t, k) && startOf(t, k));
    const journals = all.filter((t) => t.type === 'note');
    const hasHistory = Object.keys(S.state.entries).some((x) => x < k);
    const hour = new Date().getHours();

    if (!due.length) {
      return journals.length
        ? pick(k + 'rest', ['Nothing is scheduled today, so it’s a rest day. A quick journal entry still keeps the story going.', 'Rest day: no trackers are due. If something stood out today, jot it in your journal.'])
        : 'Nothing is scheduled today. Enjoy the rest day.';
    }

    const done = due.filter((t) => S.isDone(t, S.get(k, t.id)));
    const left = due.filter((t) => !done.includes(t));
    const parts = [];

    if (!done.length) {
      parts.push(pick(k + 'start', [
        `${plural(due.length, 'tracker')} on today’s list.`,
        `Today’s plan: ${plural(due.length, 'tracker')}.`,
        `You have ${plural(due.length, 'tracker')} lined up for today.`,
      ]));
    } else if (left.length) {
      parts.push(`${done.length} of ${due.length} done, ${left.length} to go.`);
    } else {
      // Count perfect days so far this week (including today).
      const ws = S.settings.weekStart;
      const weekStart = d.addDays(k, -((d.weekday(k) - ws + 7) % 7));
      let perfect = 0;
      for (const x of days(weekStart, k)) { const p = S.dayProgress(x); if (p.total && p.pct === 1) perfect++; }
      let run = 0;
      for (let x = k; run < 366; x = d.addDays(x, -1)) { const p = S.dayProgress(x); if (p.total && p.pct === 1) run++; else break; }
      parts.push(due.length === 1 ? 'All done for today.' : `All ${due.length} done for today.`);
      if (run >= 3) parts.push(`That’s ${run} perfect days in a row.`);
      else if (perfect >= 2) parts.push(`That’s your ${ordinal(perfect)} perfect day this week.`);
    }

    if (left.length) {
      const near = left
        .filter((t) => (t.type === 'count' || t.type === 'duration') && Number(S.get(k, t.id)) > 0)
        .map((t) => ({ t, rem: (Number(t.target) || 1) - Number(S.get(k, t.id)) }))
        .filter((x) => x.rem > 0)
        .sort((a, b) => a.rem / (Number(a.t.target) || 1) - b.rem / (Number(b.t.target) || 1))[0];
      const risky = left.map((t) => ({ t, s: S.streak(t, k).current })).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s)[0];

      if (near) {
        parts.push(`${near.t.name} is just ${amount(near.t, near.rem)} from today’s goal.`);
      } else if (risky) {
        parts.push(hour >= 19
          ? `There’s still time tonight to keep your ${risky.s}-day ${risky.t.name} streak alive.`
          : `${risky.t.name} is on a ${risky.s}-day streak, so log it today to keep it going.`);
      } else if (!hasHistory) {
        parts.push('Log a few days and Lifelogs will start spotting patterns for you.');
      } else {
        const trend = weekTrend(k);
        if (trend) parts.push(trend);
        else {
          const from = d.addDays(k, -30), to = d.addDays(k, -1);
          const easy = left.map((t) => ({ t, r: S.rate(t, from, to) })).filter((x) => x.r.total >= 5).sort((a, b) => b.r.pct - a.r.pct)[0];
          if (easy && easy.r.pct >= 0.5) parts.push(`${easy.t.name} is usually your easiest win: you’ve done it on ${pctOf(easy.r.pct)} of recent days.`);
        }
      }
    } else {
      const best = done.map((t) => ({ t, s: S.streak(t, k) })).filter((x) => x.s.current >= 3).sort((a, b) => b.s.current - a.s.current)[0];
      if (best && parts.length < 2) {
        parts.push(best.s.current >= best.s.best && best.s.current > 3
          ? `${best.t.name} just reached ${best.s.current} days in a row, a new personal best.`
          : `${best.t.name} is now at ${best.s.current} days in a row.`);
      }
    }
    return parts.join(' ');
  }

  /** This week vs last week, if the difference is worth mentioning. */
  function weekTrend(k) {
    const a = overall(d.addDays(k, -7), d.addDays(k, -1));
    const b = overall(d.addDays(k, -14), d.addDays(k, -8));
    if (a.total < 5 || b.total < 5) return null;
    const diff = Math.round((a.pct - b.pct) * 100);
    if (diff >= 10 && a.pct >= 0.4) return `You’ve been more consistent over the past week than the one before (${pctOf(a.pct)} vs ${pctOf(b.pct)}).`;
    if (diff <= -10 && b.pct >= 0.4) return `The past week ran a little behind the one before (${pctOf(a.pct)} vs ${pctOf(b.pct)}), so today is a good day to catch up.`;
    return null;
  }

  /* ======================================================================
     INSIGHTS — a few bullet points for the selected range
     ====================================================================== */
  function summary(from, to, n) {
    const ms = measurable();
    const out = [];
    if (!ms.length) return ['Only journals so far. Add a habit, counter or rating to see patterns here.'];

    // 1. Overall, compared with the previous period
    const cur = overall(from, to, ms);
    const pTo = d.addDays(from, -1), pFrom = d.addDays(pTo, -(n - 1));
    const prev = overall(pFrom, pTo, ms);
    if (!cur.total) return ['Nothing was scheduled in this period yet. Log a few days to unlock your summary.'];
    let line = `You completed ${pctOf(cur.pct)} of your scheduled check-ins over ${period(n)}`;
    if (prev.total >= 5) {
      const dp = Math.round((cur.pct - prev.pct) * 100);
      line += dp > 2 ? `, up ${dp} points on the period before.` : dp < -2 ? `, down ${-dp} points on the period before.` : ', about the same as the period before.';
    } else line += '.';
    out.push(line);

    // 2. Relationship between a rating (mood, energy) and completing another tracker
    const rel = relationship(from, to, n);
    if (rel) out.push(rel);

    // 3. Day-of-week pattern across everything
    const wFrom = n < 28 ? d.addDays(to, -27) : from;
    const wd = bestWorst(byWeekday(wFrom, to, (k) => {
      const p = S.dayProgress(k, ms);
      return p.total ? p.pct : null;
    }, 2));
    if (wd && wd.best.value - wd.worst.value >= 0.15) {
      out.push(`You’re strongest on ${DAYS[wd.best.day]}s (${pctOf(wd.best.value)}) and slip most on ${DAYS[wd.worst.day]}s (${pctOf(wd.worst.value)}).`);
    }

    // 4. Most and least consistent
    const ranked = ms.map((t) => ({ t, r: S.rate(t, from, to) })).filter((x) => x.r.total >= 3).sort((a, b) => b.r.pct - a.r.pct);
    if (ranked.length >= 2) {
      const top = ranked[0], low = ranked[ranked.length - 1];
      out.push(top.r.pct - low.r.pct >= 0.15
        ? `${top.t.name} is your most consistent tracker (${pctOf(top.r.pct)}), while ${low.t.name} could use some attention (${pctOf(low.r.pct)}).`
        : `Your trackers are evenly balanced, all within ${Math.round((top.r.pct - low.r.pct) * 100)} points of each other.`);
    }

    // 5. A measurement that moved
    for (const t of ms.filter((x) => x.type === 'number')) {
      const m = movement(t, from, to);
      if (m) { out.push(m); break; }
    }

    // 6. Streak close to a record
    const st = ms.map((t) => ({ t, s: S.streak(t) })).filter((x) => x.s.current >= 3).sort((a, b) => b.s.current - a.s.current)[0];
    if (st) {
      const gap = st.s.best - st.s.current;
      out.push(gap <= 0
        ? `${st.t.name} is on a ${st.s.current}-day streak, your best ever.`
        : gap <= 5 ? `${st.t.name} is on a ${st.s.current}-day streak, just ${plural(gap, 'day')} short of your record.`
          : `${st.t.name} leads your active streaks at ${st.s.current} days.`);
    }
    return out.slice(0, 4);
  }

  /** "Mood averages 4.1 on days you complete Workout, vs 3.2 on days you don't." */
  function relationship(from, to, n) {
    const rFrom = n < 30 ? d.addDays(to, -29) : from;
    const ratings = S.trackers().filter((t) => t.type === 'rating');
    const others = measurable().filter((t) => t.type !== 'rating');
    let best = null;
    for (const r of ratings) {
      for (const x of others) {
        const yes = [], no = [];
        for (const k of days(rFrom, to)) {
          const rv = Number(S.get(k, r.id));
          if (!(rv >= 1 && rv <= 5) || !S.isScheduled(x, k) || !startOf(x, k)) continue;
          (S.isDone(x, S.get(k, x.id)) ? yes : no).push(rv);
        }
        if (yes.length < 4 || no.length < 4) continue;
        const diff = avg(yes) - avg(no);
        if (Math.abs(diff) >= 0.4 && (!best || Math.abs(diff) > Math.abs(best.diff))) best = { r, x, diff, a: avg(yes), b: avg(no) };
      }
    }
    if (!best) return null;
    return `${best.r.name} averages ${best.a.toFixed(1)} on days you complete ${best.x.name}, vs ${best.b.toFixed(1)} on days you don’t.`;
  }

  /** Direction of a measurement across the period, if meaningful. */
  function movement(t, from, to) {
    const vals = S.series(t, from, to).filter((p) => p.value != null && p.value !== '' && Number.isFinite(Number(p.value))).map((p) => Number(p.value));
    if (vals.length < 4) return null;
    const k = Math.max(1, Math.floor(vals.length / 3));
    const a = avg(vals.slice(0, k)), b = avg(vals.slice(-k));
    const change = b - a;
    if (Math.abs(change) < Math.max(Math.abs(a) * 0.01, 1e-9)) return `${t.name} has held steady at around ${amount(t, b)}.`;
    return `${t.name} is ${change > 0 ? 'up' : 'down'} ${amount(t, Math.abs(change))} over this period.`;
  }

  /* ======================================================================
     TRACKER — a short write-up for the deep dive
     ====================================================================== */
  function tracker(t, from, to, n) {
    if (!t) return '';
    const vals = S.series(t, from, to).filter((p) => p.value != null && p.value !== '');
    if (!vals.length) return `No ${t.name} entries in ${period(n)} yet. Log a few days to unlock a summary.`;
    const r = S.rate(t, from, to);
    const st = S.streak(t);
    const wFrom = n < 28 ? d.addDays(to, -27) : from;
    const parts = [];

    const streakLine = () => {
      if (st.current >= 3 && st.current >= st.best) return `Your current ${st.current}-day streak is your best ever.`;
      if (st.current > 0 && st.best - st.current <= 3) return `${plural(st.best - st.current, 'more day')} would match your record of ${st.best}.`;
      if (st.best >= 3) return `Your record is ${st.best} days in a row.`;
      return '';
    };
    const completionDay = () => bestWorst(byWeekday(wFrom, to, (k) => (S.isScheduled(t, k) && startOf(t, k) ? (S.isDone(t, S.get(k, t.id)) ? 1 : 0) : null), 2));

    switch (t.type) {
      case 'check': {
        parts.push(`You completed ${t.name} on ${r.done} of ${plural(r.total, 'scheduled day')} (${pctOf(r.pct)}).`);
        const w = completionDay();
        if (w && w.best.value - w.worst.value >= 0.2) parts.push(`You’re most reliable on ${DAYS[w.best.day]}s and most likely to skip on ${DAYS[w.worst.day]}s.`);
        parts.push(streakLine());
        break;
      }
      case 'count':
      case 'duration': {
        const a = avg(vals.map((p) => Number(p.value)).filter(Number.isFinite));
        parts.push(`On days you log it, you average ${amount(t, a)}, and you hit the ${amount(t, Number(t.target) || 1)} goal on ${pctOf(r.pct)} of scheduled days.`);
        const w = completionDay();
        if (w && w.best.value - w.worst.value >= 0.2) parts.push(`${DAYS[w.best.day]}s are your best day for it.`);
        parts.push(streakLine());
        break;
      }
      case 'number': {
        const xs = vals.map((p) => Number(p.value)).filter(Number.isFinite);
        parts.push(`${t.name} averaged ${amount(t, avg(xs))}, ranging from ${amount(t, Math.min(...xs))} to ${amount(t, Math.max(...xs))}.`);
        const m = movement(t, from, to);
        if (m) parts.push(m.replace(`${t.name} is`, 'It’s').replace(`${t.name} has`, 'It has'));
        break;
      }
      case 'rating': {
        const xs = vals.map((p) => Number(p.value)).filter(Number.isFinite);
        parts.push(`${t.name} averaged ${avg(xs).toFixed(1)} out of 5 over ${period(n)}.`);
        const w = bestWorst(byWeekday(wFrom, to, (k) => { const v = Number(S.get(k, t.id)); return v >= 1 && v <= 5 ? v : null; }, 2));
        if (w && w.best.value - w.worst.value >= 0.3) parts.push(`It tends to be highest on ${DAYS[w.best.day]}s (${w.best.value.toFixed(1)}) and lowest on ${DAYS[w.worst.day]}s (${w.worst.value.toFixed(1)}).`);
        break;
      }
      case 'note': {
        const words = vals.map((p) => String(p.value).trim().split(/\s+/).filter(Boolean).length);
        parts.push(`You wrote ${plural(vals.length, 'entry', 'entries')} over ${period(n)}, about ${plural(Math.max(1, Math.round(avg(words))), 'word')} each.`);
        parts.push(streakLine());
        break;
      }
    }
    return parts.filter(Boolean).join(' ');
  }

  window.PulseInsights = { today, summary, tracker };
})();
