// Draws one TikZ picture with real TikZ (XeLaTeX + dvisvgm), as the bank's figures are drawn.
// Needs xelatex, dvisvgm and the Kalpurush font. The TeX run may not start programs or read files outside its folder.
import fs from 'fs'; import { execFileSync } from 'child_process'; import crypto from 'crypto';

export const head = String.raw`\documentclass{article}\pagestyle{empty}
\usepackage{amsmath,amssymb}\usepackage{fontspec}
\setmainfont{Kalpurush}[Script=Bengali]
\def\pgfsysdriver{pgfsys-dvisvgm.def}
\usepackage{tikz}\usetikzlibrary{arrows.meta,calc,patterns,decorations.pathmorphing,decorations.markings,angles,quotes,shapes}
\begin{document}
`;
const SAFE_ENV = { ...process.env, shell_escape: 'f', openin_any: 'p', openout_any: 'p' };

export function draw(tikz, work) {
  const id = crypto.createHash('md5').update(tikz).digest('hex').slice(0, 10);
  fs.writeFileSync(`${work}/${id}.tex`, `${head}${tikz}\n\\end{document}\n`);
  try {
    execFileSync('xelatex', ['-no-pdf', '-no-shell-escape', '-interaction=nonstopmode', '-halt-on-error', `${id}.tex`], { cwd: work, stdio: 'pipe', timeout: 60000, env: SAFE_ENV });
    execFileSync('dvisvgm', ['--no-fonts', '--exact-bbox', '--bbox=5pt', '--optimize', '--precision=3', '-o', `${id}.svg`, `${id}.xdv`], { cwd: work, stdio: 'pipe', timeout: 60000, env: SAFE_ENV });
    return tidy(fs.readFileSync(`${work}/${id}.svg`, 'utf8'));
  } catch { return null; }
}

// Pixel size, a white card behind it, and no XML header, so it shows the same in light and dark mode.
export function tidy(s) {
  s = s.replace(/<\?xml[^>]*>\s*/, '').replace(/<!--[^]*?-->\s*/g, '');
  const m = s.match(/viewBox=['"]([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)['"]/);
  if (!m) return s.replace(/\n/g, ''); // no size to read: keep the drawing as it is
  const [x, y, w, h] = m.slice(1).map(Number); const k = 1.6; // pt to on-screen px, a little larger than print
  s = s.replace(/width='[^']*' height='[^']*'/, `width='${Math.round(w * k)}' height='${Math.round(h * k)}'`);
  return s.replace(/(<svg[^>]*>)/, `$1<rect x='${x}' y='${y}' width='${w}' height='${h}' fill='#fff'/>`).replace(/\n/g, '');
}
