// Counts how often a student leaves the exam for another tab or app, so the examiner can see it.
// Nothing is blocked: it only counts.
//
// On a phone, switching tab or app hides the page. On a computer the page can stay visible beside another
// window, so there losing the window's focus counts as well. One trip away is one count, however it is noticed.
export function trackSwitches({ start = 0, send = null, onCount = null } = {}) {
  let count = start, saved = start, away = false, sending = false;
  const desktop = matchMedia('(hover: hover) and (pointer: fine)').matches;

  // The running total is sent, not "one more", so sending it again after a dropped connection is safe.
  const flush = async () => {
    if (sending || !send || saved >= count) return;
    sending = true;
    const n = count;
    try { if (await send(n)) saved = Math.max(saved, n); } catch { /* sent again on the next try */ }
    sending = false;
    if (saved < count && !away && n < count) flush();
  };
  const leave = () => { if (away) return; away = true; count++; onCount?.(count); flush(); };
  const back = () => { if (document.visibilityState !== 'visible') return; away = false; flush(); };
  const onVis = () => (document.visibilityState === 'hidden' ? leave() : back());
  const onBlur = () => { if (desktop) setTimeout(() => { if (!document.hasFocus()) leave(); }, 300); };

  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', back);
  window.addEventListener('online', flush);
  const retry = setInterval(flush, 15_000);
  return {
    get count() { return count; },
    async stop() {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', back);
      window.removeEventListener('online', flush);
      clearInterval(retry);
    },
  };
}
