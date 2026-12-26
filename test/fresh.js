// Test pages only: load every app script fresh (?v= from the page address), so a test never runs yesterday's copy.
(() => {
  const v = new URLSearchParams(location.search).get('v') || String(Date.now());
  const files = ['admin', 'aihelper', 'autoread', 'common', 'config', 'exam', 'home', 'layout', 'math', 'panel', 'parser', 'practice', 'print', 'reader', 'result', 'syllabus'];
  const imports = {};
  for (const f of files) imports[new URL(`../js/${f}.js`, location.href).href] = new URL(`../js/${f}.js?v=${v}`, location.href).href;
  imports[new URL('./mock-sb.js', location.href).href] = new URL(`./mock-sb.js?v=${v}`, location.href).href;
  const s = document.createElement('script');
  s.type = 'importmap';
  s.textContent = JSON.stringify({ imports });
  document.currentScript.after(s);
})();
