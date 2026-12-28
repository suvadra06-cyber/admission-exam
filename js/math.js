// Shows question text with its LaTeX formulas typeset.
// The AI writes math as $...$ (inline) or $$...$$ (on its own line), and chemistry as \ce{...}.
// Text without a $ is shown as plain text and KaTeX is never loaded for it.
import { h } from './common.js';

const KATEX = 'https://cdn.jsdelivr.net/npm/katex@0.16.22/dist';
let katexP = null;

function loadKatex() {
  if (!katexP) {
    if (!document.querySelector('link[data-katex]')) {
      document.head.append(h('link', { rel: 'stylesheet', href: `${KATEX}/katex.min.css`, 'data-katex': '1' }));
    }
    katexP = import(`${KATEX}/katex.mjs`)
      .then(async m => { await import(`${KATEX}/contrib/mhchem.mjs`).catch(() => null); return m.default; })
      .catch(err => { katexP = null; throw err; });
  }
  return katexP;
}

// Split text into plain parts and math parts. A $ needs a closing $ on the same question,
// and "$5" style money (a $ followed by a space or nothing to close it) stays plain.
export function splitMath(text) {
  // an older AI answer may hold a lost backslash: TAB+"ext" was \text, form feed+"rac" was \frac, and so on
  const s = String(text ?? '').replace(/[\t\f\b\r](?=[a-zA-Z])/g, c => '\\' + ({ '\t': 't', '\f': 'f', '\b': 'b', '\r': 'r' })[c]);
  const out = [];
  let i = 0, plain = '';
  while (i < s.length) {
    if (s[i] === '\\' && s[i + 1] === '$') { plain += '$'; i += 2; continue; }
    if (s[i] === '$') {
      const display = s[i + 1] === '$';
      const open = display ? 2 : 1;
      const close = display ? s.indexOf('$$', i + 2) : s.indexOf('$', i + 1);
      const inner = close > 0 ? s.slice(i + open, close) : '';
      const ok = close > 0 && inner.trim() && (display || ((!/^\s|\s$/.test(inner) || /\\[a-zA-Z]/.test(inner)) && !/\n/.test(inner) && (!/[\u0980-\u09FF]/.test(inner) || /[\\^_{}=]/.test(inner))));
      if (ok) {
        if (plain) { out.push({ t: plain }); plain = ''; }
        out.push({ m: inner, display });
        i = close + open;
        continue;
      }
    }
    plain += s[i++];
  }
  if (plain) out.push({ t: plain });
  return out.flatMap(p => p.t != null ? bare(p.t) : [p]);
}

// Formulas the AI (or a person) forgot to put between $ signs, like L^2 or T_1 or \frac{1}{2}, and
// figures in an option written as [fig:https://...]: both are found in the plain text.
const BARE = /\[fig:(https:\/\/[^\]\s]+)\]|(?<![A-Za-z0-9\\])((?:[A-Za-z][A-Za-z0-9]*|\d+(?:\.\d+)?)(?:[\^_](?:\{[^{}\n]{1,30}\}|-?[A-Za-z0-9.]{1,6}))+|\\(?:frac|dfrac|sqrt|pi|theta|alpha|beta|gamma|omega|Omega|mu|lambda|Delta|times|cdot|propto|circ|infty|rho|sigma|phi)(?![A-Za-z])(?:\{[^{}\n]{0,30}\})*)/g;
// In Bangla text a lone Latin letter is a quantity (g, m, T), so it is set in italic like the rest.
const LONE = /(^|[\s(,।])([A-Za-z])(?=$|[\s),।?])/g;
function bare(t) {
  if (/[\u0980-\u09FF]/.test(t)) t = t.replace(LONE, (_, pre, x) => `${pre}\u0001${x}\u0002`);
  const out = [];
  let last = 0;
  const push = x => { for (const [k, piece] of x.split(/\u0001(.)\u0002/).entries()) if (piece) out.push(k % 2 ? { m: piece, display: false } : { t: piece }); };
  for (const m of t.matchAll(BARE)) {
    if (m.index > last) push(t.slice(last, m.index));
    out.push(m[1] ? { img: m[1] } : { m: m[2], display: false });
    last = m.index + m[0].length;
  }
  if (last < t.length) push(t.slice(last));
  return out.length ? out : [{ t }];
}

// Small repairs before typesetting: Bangla digits become 0-9, Bangla words outside \text{} are wrapped in \text{},
// a doubled superscript like 1^{^\circ} loses the extra ^, and bmatrix rows written with \\\ keep one row break.
const BN_DIG = '০১২৩৪৫৬৭৮৯';
export function fixTex(m) {
  let s = String(m).replace(/[০-৯]/g, d => String(BN_DIG.indexOf(d))).replace(/\^\{\^/g, '^{');
  // wrap Bangla runs that are not already inside a \text{...}
  let out = '', i = 0;
  while (i < s.length) {
    const t = s.slice(i).match(/^\\(?:text|mathrm|textrm|mbox)\{/);
    if (t) { let d = 1, j = i + t[0].length; while (j < s.length && d) { if (s[j] === '{') d++; else if (s[j] === '}') d--; j++; } out += s.slice(i, j); i = j; continue; }
    const b = s.slice(i).match(/^[\u0980-\u09FF][\u0980-\u09FF\s]*/);
    if (b) { const w = b[0].replace(/\s+$/, ''); out += `\\text{${w}}`; i += w.length; continue; }
    out += s[i++];
  }
  return out;
}

export const hasMath = text => splitMath(text).some(p => p.m != null || p.img);

// Fill an element with the text; formulas are typeset as soon as KaTeX has loaded.
export function setMath(el, text) {
  const parts = splitMath(text);
  el.textContent = '';
  if (!parts.some(p => p.m != null || p.img)) { el.textContent = String(text ?? ''); return el; }
  const slots = parts.map(p => {
    if (p.img) return h('img', { class: 'optfig', src: p.img, alt: '', loading: 'lazy' });
    if (p.m == null) return document.createTextNode(p.t);
    const span = h('span', { class: p.display ? 'math math-block' : 'math' }, p.m);
    return span;
  });
  el.append(...slots);
  loadKatex().then(katex => {
    parts.forEach((p, k) => {
      if (p.m == null) return;
      try {
        // (images and plain text are already in place)
        // trust:false and no \href etc: KaTeX output is plain markup, safe to insert
        slots[k].innerHTML = katex.renderToString(fixTex(p.m), { displayMode: p.display, throwOnError: false, strict: 'ignore', trust: false, output: 'html' });
      } catch { /* keep the raw formula */ }
    });
  }).catch(() => { /* offline: the raw formulas stay readable */ });
  return el;
}

// h() with typeset text as its only child.
export function mathEl(tag, attrs, text) {
  return setMath(h(tag, attrs || {}), text);
}

// Resolves once any formulas on the page have been typeset (or KaTeX could not load).
export function mathReady() {
  return (katexP || Promise.resolve()).then(() => new Promise(ok => requestAnimationFrame(() => ok())), () => {});
}
