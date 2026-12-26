// Page layout helpers (pure functions, used in the browser and in tests).

// gray: Uint8Array of w*h luminance values (0 = black).
// Returns the x where a two-column page splits, or null for one column.
export function findColumnSplit(gray, w, h) {
  const y0 = Math.floor(h * 0.08), y1 = Math.floor(h * 0.95);
  const rows = y1 - y0;
  const dark = new Float32Array(w);
  for (let y = y0; y < y1; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) if (gray[row + x] < 140) dark[x]++;
  }
  const xa = Math.floor(w * 0.3), xb = Math.floor(w * 0.7);
  // 1) a printed vertical rule: a thin band dark in most rows
  let best = -1, bestVal = 0;
  for (let x = xa; x < xb; x++) if (dark[x] > bestVal) { bestVal = dark[x]; best = x; }
  if (bestVal > rows * 0.5) {
    // make sure both halves have text
    const left = dark.slice(0, best - 5).reduce((a, b) => a + b, 0);
    const right = dark.slice(best + 5).reduce((a, b) => a + b, 0);
    if (left > rows * 2 && right > rows * 2) return best;
  }
  // 2) a white gutter: widest run of nearly empty columns in the middle band
  const thr = rows * 0.004;
  let runStart = -1, bestRun = 0, bestMid = null;
  for (let x = xa; x <= xb; x++) {
    if (x < xb && dark[x] <= thr) { if (runStart < 0) runStart = x; }
    else if (runStart >= 0) {
      const len = x - runStart;
      if (len > bestRun) { bestRun = len; bestMid = Math.floor((runStart + x) / 2); }
      runStart = -1;
    }
  }
  if (bestRun >= w * 0.015) {
    const left = dark.slice(0, bestMid).reduce((a, b) => a + b, 0);
    const right = dark.slice(bestMid).reduce((a, b) => a + b, 0);
    if (left > rows * 2 && right > rows * 2) return bestMid;
  }
  return null;
}

// RGBA (canvas ImageData.data) to luminance
export function toGray(rgba, w, h) {
  const g = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000;
  return g;
}
