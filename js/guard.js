// Exam integrity: makes copying and screenshots harder and logs leaving the exam screen.
// A web page can not fully stop a phone's screenshot button or a second camera; it can blur the paper
// when the page loses focus, block copy, printing and right-click, and tell the examiner how often
// the student left the exam.
import { h } from './common.js';

export function startGuard({ name = '', log = null, onCount = null } = {}) {
  const body = document.body;
  body.classList.add('no-copy');
  let count = 0, last = 0;

  const veil = h('div', { class: 'guard-veil' }, h('div', { class: 'box' },
    h('b', {}, 'পরীক্ষার পাতায় ফিরে এসো'),
    h('div', {}, 'অন্য ট্যাব বা অ্যাপে গেলে তা পরীক্ষককে জানানো হয়।'),
    h('div', { class: 'small', style: 'margin-top:10px;opacity:.8', id: 'guard-count' })));
  veil.addEventListener('click', () => { if (document.visibilityState === 'visible') show(false); });
  body.append(veil);

  if (name) {
    const mark = h('div', { class: 'guard-mark', 'aria-hidden': 'true' });
    for (let r = 0; r < 9; r++) for (let c = 0; c < 3; c++) {
      mark.append(h('span', { style: `top:${r * 12 + 2}%;left:${c * 36 - 6 + (r % 2) * 12}%` }, name));
    }
    body.append(mark);
  }

  const send = kind => { try { log && log(kind); } catch { /* best effort */ } };
  const show = on => veil.classList.toggle('on', on);
  const stop = ev => { ev.preventDefault(); ev.stopPropagation(); return false; };

  const onVis = () => {
    if (document.visibilityState === 'hidden') {
      show(true);
      const now = Date.now();
      if (now - last > 1500) { count++; last = now; send('hidden'); if (onCount) onCount(count); }
      const gc = document.getElementById('guard-count'); if (gc) gc.textContent = `পাতা ছাড়া হয়েছে ${count} বার`;
    }
  };
  const onBlur = () => show(true);
  const onFocus = () => { if (document.visibilityState === 'visible') setTimeout(() => show(false), 150); };
  const onKey = ev => {
    const k = (ev.key || '').toLowerCase();
    if (k === 'printscreen') { try { navigator.clipboard?.writeText(''); } catch { /* */ } show(true); setTimeout(() => show(false), 1200); send('shot'); return stop(ev); }
    if ((ev.ctrlKey || ev.metaKey) && ['c', 'x', 'p', 's', 'u', 'a'].includes(k)) { if (k === 'p') send('print'); return stop(ev); }
    if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && ['i', 'j', 'c', 's', '3', '4', '5'].includes(k)) return stop(ev);
    if (k === 'f12') return stop(ev);
  };
  const onCopy = ev => { send('copy'); return stop(ev); };
  const onPrint = () => send('print');

  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('keyup', ev => { if ((ev.key || '').toLowerCase() === 'printscreen') onKey(ev); }, true);
  for (const t of ['copy', 'cut']) document.addEventListener(t, onCopy, true);
  for (const t of ['contextmenu', 'selectstart', 'dragstart']) document.addEventListener(t, stop, true);
  window.addEventListener('beforeprint', onPrint);

  return {
    stop() {
      body.classList.remove('no-copy');
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('keydown', onKey, true);
      for (const t of ['copy', 'cut']) document.removeEventListener(t, onCopy, true);
      for (const t of ['contextmenu', 'selectstart', 'dragstart']) document.removeEventListener(t, stop, true);
      window.removeEventListener('beforeprint', onPrint);
      veil.remove();
      document.querySelector('.guard-mark')?.remove();
    },
    get count() { return count; },
  };
}
