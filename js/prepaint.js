// Apply saved theme before first paint to avoid a flash (loaded synchronously in <head>).
try {
  var s = JSON.parse(localStorage.getItem('pulse.v1') || '{}').settings || {};
  if (s.theme === 'light' || s.theme === 'dark') document.documentElement.dataset.theme = s.theme;
  if (Number.isInteger(s.accent) && s.accent >= 0 && s.accent <= 7) document.documentElement.dataset.accent = s.accent;
  if (s.density === 'compact' || s.density === 'comfortable') document.documentElement.dataset.density = s.density;
} catch (e) {}
