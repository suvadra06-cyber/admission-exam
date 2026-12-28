// Draws every figure_tikz in bank/import with real TikZ (XeLaTeX + dvisvgm) and stores the SVG in figure_svg.
// Also writes supabase/update-15.sql, which puts the same SVGs on the live questions (matched by their TikZ source).
// Needs: xelatex, dvisvgm, the Kalpurush font installed. Run from the repo root: node tools/tikz2svg.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { draw as drawTikz } from './tikz-lib.mjs';
const DIR = 'bank/import'; const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-'));
const cache = new Map(); const bad = [];
function draw(tikz) {
  if (!cache.has(tikz)) { const svg = drawTikz(tikz, work); if (!svg) bad.push(tikz.slice(0, 60)); cache.set(tikz, svg); }
  return cache.get(tikz);
}
const sql = new Map();
for (const f of fs.readdirSync(DIR).filter(f => f.endsWith('.json') && f !== 'index.json')) {
  const j = JSON.parse(fs.readFileSync(`${DIR}/${f}`, 'utf8')); let n = 0;
  for (const q of j.questions || []) {
    if (!q.figure_tikz) continue;
    const svg = draw(q.figure_tikz); if (!svg) continue;
    q.figure_svg = svg; n++; sql.set(q.figure_tikz, svg);
  }
  if (n) { fs.writeFileSync(`${DIR}/${f}`, JSON.stringify(j)); console.log(f, n); }
}
const lit = s => `$q$${s}$q$`;
let out = `-- update-15: figures drawn with real TikZ (XeLaTeX + dvisvgm), matched by their TikZ source.\n`;
for (const [t, s] of sql) out += `update public.ex_bank_questions set figure_svg = ${lit(s)} where figure_tikz = ${lit(t)};\n`;
fs.writeFileSync('supabase/update-15.sql', out);
console.log('figures', sql.size, 'failed', bad.length, bad.join(' '));
