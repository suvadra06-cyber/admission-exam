// AI helper card for the examiner's exam editor.
// Sends page pictures or a written request to the ai-helper Edge Function (Gemini),
// shows what comes back, and adds the chosen questions to the exam.
import { sb, h, toast, errText, labelsFor } from './common.js';
import { mathEl } from './math.js';

const PAGES_PER_CALL = 2;
const SEND_WIDTH = 1400;

export async function callHelper(body) {
  const { data, error } = await sb.functions.invoke('ai-helper', { body });
  if (error) {
    let msg = error.message, code = null;
    const status = error.context?.status ?? null;
    try { const j = await error.context?.json(); if (j?.error) msg = j.error; if (j?.code) code = j.code; } catch { /* keep message */ }
    if (status === 546 || status === 504 || code === 'too_slow') {
      code = 'too_slow';
      if (status === 546) msg = 'The server stopped because Gemini took too long.';
    } else if (/Failed to send a request|Failed to fetch|NetworkError|Load failed/i.test(msg)) {
      code = 'network'; msg = 'Could not reach the AI server (internet problem?).';
    } else if (/not found/i.test(msg) && status === 404) msg = 'The AI helper is not set up on the server yet.';
    const err = new Error(msg);
    err.status = status; err.code = code;
    // worth trying again in smaller pieces: too slow, cut off, busy, or a dropped connection
    err.retry = code === 'too_slow' || code === 'network' || /cut off|empty answer|overloaded|busy|unavailable|took too long/i.test(msg) ||
      (status === 500 && !/key|free limit|not allowed|sign in/i.test(msg));
    throw err;
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export const FIGURE_WORDS = /চিত্র|চিত্রে|চিত্রটি|লেখচিত্র|বর্তনী|বর্তনীতে|গ্রাফ|ছক|figure|fig\.|diagram|graph|circuit|shown|below/i;

// The figure cut from the paper, as a small JPEG for Gemini, so a solution reads the real circuit or graph.
export async function figureJpeg(q) {
  const blob = q._figs?.paper || q._blob || (q.image_url ? await fetch(q.image_url).then(r => r.ok ? r.blob() : null).catch(() => null) : null);
  if (!blob || !FIGURE_WORDS.test(q.body || '')) return null;
  return blobJpeg(blob);
}

// A picture as base64 JPEG on a white background, at most 900 wide.
export async function blobJpeg(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, 900 / bmp.width);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    return c.toDataURL('image/jpeg', 0.85).split(',')[1];
  } catch { return null; }
}

export function canvasToJpeg(canvas) {
  const scale = Math.min(1, SEND_WIDTH / canvas.width);
  const c = document.createElement('canvas');
  c.width = Math.round(canvas.width * scale); c.height = Math.round(canvas.height * scale);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}

// Turn the helper's SVG into a PNG, so only plain pictures are stored.
export async function svgToPng(svg) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('bad svg')); img.src = url; });
    const w0 = img.naturalWidth || 600, h0 = img.naturalHeight || 400;
    const scale = Math.max(1, Math.min(3, 1200 / w0));
    const c = document.createElement('canvas');
    c.width = Math.round(w0 * scale); c.height = Math.round(h0 * scale);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(ok => c.toBlob(ok, 'image/png'));
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

// An SVG without width and height draws at 300 wide: give it the size of its viewBox.
function sizedSvg(svg) {
  const head = svg.slice(0, svg.indexOf('>') + 1);
  if (/\swidth=/.test(head) && /\sheight=/.test(head)) return svg;
  const vb = head.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/);
  if (!vb) return svg;
  return svg.replace('<svg', `<svg${/\swidth=/.test(head) ? '' : ` width="${vb[1]}"`}${/\sheight=/.test(head) ? '' : ` height="${vb[2]}"`}`);
}

async function blobSize(blob) {
  try { const b = await createImageBitmap(blob); const s = { w: b.width, h: b.height }; b.close?.(); return s; } catch { return null; }
}

// Redraw a figure cut from the paper in TikZ style, then show the AI its own drawing next to the original
// so it can find and fix what it got wrong (a missing wire, a label in the wrong place, a wrong curve).
export async function drawFigure(blob, body, examId, k = 0) {
  const data = await blobJpeg(blob);
  if (!data) return null;
  const sz = await blobSize(blob);
  const scale = sz ? Math.min(1, 900 / sz.w) : 1;
  const w = sz ? Math.round(sz.w * scale) : undefined, hh = sz ? Math.round(sz.h * scale) : undefined;
  const first = await callHelper({ mode: 'draw', exam_id: examId, questions: [{ i: k, body, figure: data, w, h: hh }] });
  let svg = first.items?.[0]?.diagram_svg;
  if (!svg) return null;
  svg = sizedSvg(svg);
  let png = await svgToPng(svg);
  if (!png) return null;
  try {
    const drawn = (await blobJpegPng(png));
    const second = await callHelper({ mode: 'draw', exam_id: examId, questions: [{ i: k, body, figure: data, w, h: hh, svg, drawn }] });
    const svg2 = second.items?.[0]?.diagram_svg;
    const png2 = svg2 ? await svgToPng(sizedSvg(svg2)) : null;
    if (png2) png = png2;
  } catch { /* keep the first drawing */ }
  return png;
}

async function blobJpegPng(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

// Gemini boxes are [ymin, xmin, ymax, xmax] on a 0-1000 scale.
export function boxToPx(b, canvas) {
  if (!b) return null;
  return { x0: b[1] / 1000 * canvas.width, y0: b[0] / 1000 * canvas.height, x1: b[3] / 1000 * canvas.width, y1: b[2] / 1000 * canvas.height };
}

// Picture of one question: from the paper page if we still have it, else from its saved picture.
export async function questionCanvas(q, pages) {
  const page = q._page != null ? pages[q._page] : null;
  if (page && q._bbox) {
    const b = q._bbox, pad = 30;
    const x0 = Math.max(0, b.x0 - pad), y0 = Math.max(0, b.y0 - pad);
    const x1 = Math.min(page.canvas.width, b.x1 + pad), y1 = Math.min(page.canvas.height, b.y1 + pad);
    const c = document.createElement('canvas');
    c.width = Math.max(1, x1 - x0); c.height = Math.max(1, y1 - y0);
    c.getContext('2d').drawImage(page.canvas, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
    return c;
  }
  // The question as cut from the paper is kept only for reading (never shown); otherwise read its picture.
  const srcUrl = q._src ? (q._srcUrl ||= URL.createObjectURL(q._src)) : null;
  const src = srcUrl || q._preview || q.image_url;
  if (!src) return null;
  const img = new Image(); img.crossOrigin = 'anonymous';
  await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('Could not open the question picture')); img.src = src; });
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  c.getContext('2d').drawImage(img, 0, 0);
  return c;
}

// ctx: { ed, loadReader, refresh }
export function aiCard(ctx) {
  const { ed } = ctx;
  const sections = () => ed.exam.sections.map(s => ({ key: s.key, name: s.name_bn || s.name }));
  const results = [];   // { q, keep, pngBlob, pngUrl }

  const ask = h('textarea', { rows: 3, placeholder: 'For example: "Write 5 MCQs from this উদ্দীপক: …" or "10 physics questions on projectile motion, JnU style".' });
  const count = h('input', { type: 'number', min: 1, max: 30, placeholder: 'Any', style: 'width:90px' });
  const logEl = h('div', { class: 'small muted' });
  const msgEl = h('div', { class: 'small' });
  const list = h('div', {});
  const addBtn = h('button', { class: 'btn omr hidden', onclick: addChosen }, 'Add chosen to the exam');
  const goBtn = h('button', { class: 'btn', onclick: run }, 'Ask the helper');
  const explainBtn = h('button', { class: 'btn ghost', onclick: explainAll }, 'Write explanations for the questions below');

  const L = () => labelsFor(ed.exam.option_labels);
  const secName = k => sections().find(s => s.key === k)?.name || k;

  function renderResults() {
    list.innerHTML = '';
    addBtn.classList.toggle('hidden', !results.length);
    const keys = new Set(sections().map(s => s.key));
    results.forEach((r, i) => {
      const q = r.q;
      const box = h('input', { type: 'checkbox', checked: r.keep, onchange: ev => { r.keep = ev.target.checked; } });
      const sel = h('select', { style: 'width:auto', onchange: ev => { r.section = ev.target.value; } },
        ...sections().map(s => h('option', { value: s.key, selected: s.key === r.section }, s.name)));
      if (!keys.has(r.section)) r.section = sel.value;
      list.append(h('div', { class: 'ai-q' },
        h('div', { class: 'row', style: 'align-items:center;margin:0' },
          h('label', { class: 'small', style: 'display:flex;gap:8px;align-items:center;flex:0 0 auto' }, box, `#${q.number ?? i + 1}`),
          sel),
        q.uddipok ? h('div', { class: 'ai-uddipok' }, h('b', {}, 'উদ্দীপক: '), mathEl('span', {}, q.uddipok)) : null,
        mathEl('div', { class: 'qbody' }, q.stem),
        r.pngUrl ? h('img', { class: 'qimg', src: r.pngUrl, alt: 'Diagram' }) : null,
        h('ol', { class: 'ai-opts' }, ...q.options.map((o, k) =>
          h('li', { class: k === q.answer ? 'right' : '' }, h('b', {}, L()[k] + ' '), mathEl('span', {}, o || '—')))),
        q.answer == null ? h('div', { class: 'small', style: 'color:var(--bad)' }, 'No answer: set it after adding.') : null,
        q.explanation ? mathEl('div', { class: 'small muted', style: 'white-space:pre-line' }, q.explanation) : null));
    });
  }

  async function addResult(q) {
    const r = { q, keep: true, section: q.subject || q.section || ed.qs.at(-1)?.section_key || ed.exam.sections[0].key };
    if (q.diagram_svg) {
      r.pngBlob = await svgToPng(q.diagram_svg);
      if (r.pngBlob) r.pngUrl = URL.createObjectURL(r.pngBlob);
    }
    results.push(r);
  }

  async function run() {
    const text = ask.value.trim();
    if (!text) return toast('Write what you want first.', 'bad');
    goBtn.disabled = true; msgEl.textContent = '';
    results.length = 0; renderResults();
    const base = { mode: 'make', exam_id: ed.exam.id, sections: sections(), text, count: Number(count.value) || undefined };
    const notes = [];
    try {
      logEl.textContent = 'Writing… (this can take a minute)';
      const out = await callHelper(base);
      for (const q of out.questions || []) await addResult(q);
      if (out.message) notes.push(out.message);
      logEl.textContent = `Used today: ${out.used_today} of ${out.limit}.`;
      msgEl.textContent = notes.join(' ');
      if (!results.length && !notes.length) msgEl.textContent = 'The helper found no questions.';
      renderResults();
    } catch (err) {
      logEl.textContent = '';
      msgEl.textContent = errText(err);
      toast(errText(err), 'bad');
      renderResults();
    } finally { goBtn.disabled = false; }
  }

  function addChosen() {
    const chosen = results.filter(r => r.keep);
    if (!chosen.length) return toast('Tick the questions to add.', 'bad');
    let n = Math.max(0, ...ed.qs.map(q => q.number));
    for (const r of chosen) {
      const q = r.q;
      const body = q.uddipok ? `উদ্দীপক: ${q.uddipok}\n\n${q.stem}` : q.stem;
      ed.qs.push({ id: crypto.randomUUID(), number: ++n, section_key: r.section, body,
        options: [0, 1, 2, 3].map(k => q.options[k] || ''), correct: q.answer, explanation: q.explanation || '',
        image_url: null, body_as_image: false, saved: false, isNew: true,
        warnings: q.answer == null ? ['No answer set'] : [],
        _blob: r.pngBlob || null, _preview: r.pngUrl || null, _figs: r.pngBlob ? { drawn: r.pngBlob } : undefined });
    }
    results.splice(0, results.length, ...results.filter(r => !r.keep));
    renderResults();
    ctx.refresh();
    toast(`Added ${chosen.length} question(s). Check them, then press Save all.`, 'good');
  }

  async function explainAll() {
    const todo = ed.qs.map((q, i) => ({ q, i })).filter(x => (x.q.body || '').trim() && !(x.q.explanation || '').trim());
    if (!todo.length) return toast('Every question with text already has an explanation.', '');
    explainBtn.disabled = true;
    let done = 0, changed = 0;
    try {
      for (let s = 0; s < todo.length; s += 5) {
        const part = todo.slice(s, s + 5);
        logEl.textContent = `Explaining ${s + 1}–${s + part.length} of ${todo.length}…`;
        let out;
        for (let t = 0; ; t++) {
          try {
            const figures = await Promise.all(part.map(x => figureJpeg(x.q)));
            out = await callHelper({ mode: 'explain', exam_id: ed.exam.id, sections: sections(),
              questions: part.map((x, k) => ({ i: x.i, body: x.q.body, options: x.q.options, correct: x.q.correct, figure: figures[k] || undefined })) });
            break;
          } catch (e) { if (!e.retry || t >= 1) throw e; }
        }
        for (const it of out.items || []) {
          const q = ed.qs[it.i]; if (!q || !it.explanation) continue;
          q.explanation = it.explanation; q.saved = false; done++;
          if (q.correct == null && it.answer != null) {
            q.correct = it.answer;
            q.warnings = (q.warnings || []).filter(w => !/no answer/i.test(w));
            q._checkNote = `উত্তর ${L()[it.answer]} দেওয়া হলো।`;
          } else if (it.answer != null && it.answer !== q.correct) {
            q._checkNote = `উত্তর ${L()[q.correct]} থেকে ${L()[it.answer]} করা হলো।`;
            q.correct = it.answer;
            changed++;
          }
        }
        logEl.textContent = `Used today: ${out.used_today} of ${out.limit}.`;
      }
      ctx.refresh();
      toast(`Wrote ${done} explanation(s)` + (changed ? `. ${changed} answer(s) corrected.` : '.') + ' Press Save all to keep them.', 'good');
    } catch (err) {
      msgEl.textContent = errText(err); toast(errText(err), 'bad');
    } finally { explainBtn.disabled = false; }
  }

  return h('details', { class: 'card' },
    h('summary', {}, h('b', {}, 'AI helper'), null),
    h('div', { style: 'margin-top:12px' },
      h('label', { class: 'field' }, h('span', {}, 'Request'), ask),
      h('div', { class: 'row', style: 'align-items:center' },
        h('label', { class: 'small', style: 'display:flex;gap:8px;align-items:center;flex:0 0 auto' }, 'How many questions', count),
        goBtn),
      logEl, msgEl, list, addBtn,
      h('hr', {}),
      explainBtn,
      h('p', { class: 'small muted' }, 'Pages and requests go to Google Gemini to be read. Don\'t send anything private.')));
}
