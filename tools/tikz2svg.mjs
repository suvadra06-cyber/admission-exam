// Draws every figure_tikz in bank/import with real TikZ (XeLaTeX + dvisvgm) and stores the SVG in figure_svg.
// Also writes supabase/update-15.sql, which puts the same SVGs on the live questions (matched by their TikZ source).
// Needs: xelatex, dvisvgm, the Kalpurush font installed. Run from the repo root: node tools/tikz2svg.mjs
import fs from 'fs'; import { execFileSync } from 'child_process'; import crypto from 'crypto'; import os from 'os'; import path from 'path';
const DIR = 'bank/import'; const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-'));
const head = String.raw`\documentclass{article}\pagestyle{empty}
\usepackage{amsmath,amssymb}\usepackage{fontspec}
\setmainfont{Kalpurush}[Script=Bengali]
\def\pgfsysdriver{pgfsys-dvisvgm.def}
\usepackage{tikz}\usetikzlibrary{arrows.meta,calc,patterns,decorations.pathmorphing,decorations.markings,angles,quotes,shapes}
\begin{document}
`;
const cache = new Map(); const bad = [];
function draw(tikz) {
  if (cache.has(tikz)) return cache.get(tikz);
  const id = crypto.createHash('md5').update(tikz).digest('hex').slice(0, 10);
  fs.writeFileSync(`${work}/${id}.tex`, `${head}${tikz}\n\\end{document}\n`);
  let svg = null;
  try {
    execFileSync('xelatex', ['-no-pdf', '-interaction=nonstopmode', '-halt-on-error', `${id}.tex`], { cwd: work, stdio: 'pipe', timeout: 60000 });
    execFileSync('dvisvgm', ['--no-fonts', '--exact-bbox', '--bbox=5pt', '--optimize', '--precision=3', '-o', `${id}.svg`, `${id}.xdv`], { cwd: work, stdio: 'pipe', timeout: 60000 });
    svg = tidy(fs.readFileSync(`${work}/${id}.svg`, 'utf8'));
  } catch (e) { bad.push(id); fs.copyFileSync(`${work}/${id}.tex`, `/tmp/tikz-bad-${id}.tex`); }
  cache.set(tikz, svg); return svg;
}
// Pixel size, a white card behind it, and no XML header, so it shows the same in light and dark mode.
function tidy(s) {
  s = s.replace(/<\?xml[^>]*>\s*/, '').replace(/<!--[^]*?-->\s*/g, '');
  const m = s.match(/viewBox='([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)'/);
  const [x, y, w, h] = m.slice(1).map(Number); const k = 1.6; // pt to on-screen px, a little larger than print
  s = s.replace(/width='[^']*' height='[^']*'/, `width='${Math.round(w * k)}' height='${Math.round(h * k)}'`);
  return s.replace(/(<svg[^>]*>)/, `$1<rect x='${x}' y='${y}' width='${w}' height='${h}' fill='#fff'/>`).replace(/\n/g, '');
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
