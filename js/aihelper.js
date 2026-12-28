// AI helper card for the examiner's exam editor.
// Sends page pictures or a written request to the ai-helper Edge Function (Gemini),
// shows what comes back, and adds the chosen questions to the exam.
import { sb, h, toast, errText, labelsFor, bnNum, fit } from './common.js';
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
      if (status === 546) msg = 'Othoi AI বেশি সময় নিয়েছে।';
    } else if (/Failed to send a request|Failed to fetch|NetworkError|Load failed/i.test(msg)) {
      code = 'network'; msg = 'AI সার্ভারে পৌঁছানো যায়নি। ইন্টারনেট দেখুন।';
    } else if (/not found/i.test(msg) && status === 404) msg = 'সার্ভারে AI এখনো চালু হয়নি।';
    const err = new Error(msg);
    err.status = status; err.code = code;
    // worth trying again in smaller pieces: too slow, cut off, busy, or a dropped connection
    err.busy = code === 'busy';
    err.retry = code === 'too_slow' || code === 'network' || code === 'busy' || /cut off|empty answer|overloaded|busy|unavailable|took too long/i.test(msg) ||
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

// Redraw a figure cut from the paper in TikZ style and check it against the original.
// Gemini draws it, is shown its own drawing next to the original and scores how well they match. Below ACCEPT
// it draws again from the differences it found, up to three rounds. A drawing that never reaches ACCEPT is not
// used at all: the function returns null and the question is marked "figure not redrawn".
// Only a full Gemini model draws and checks. When it is busy, we wait and ask again.
const ACCEPT = 90, ROUNDS = 3;
const BUSY_WAITS = [12_000, 25_000, 45_000];

async function patiently(body) {
  for (let t = 0; ; t++) {
    try { return await callHelper(body); }
    catch (e) {
      if (!e.retry || t >= BUSY_WAITS.length) throw e;
      await new Promise(ok => setTimeout(ok, e.busy ? BUSY_WAITS[t] : 3000));
    }
  }
}

// Returns a PNG blob that also carries .svg (and .tikz when asked for), or null.
export async function drawFigure(blob, body, examId, k = 0, { tikz = false } = {}) {
  const data = await blobJpeg(blob);
  if (!data) return null;
  const sz = await blobSize(blob);
  const scale = sz ? Math.min(1, 900 / sz.w) : 1;
  const size = sz ? { w: Math.round(sz.w * scale), h: Math.round(sz.h * scale) } : {};
  const q = { i: k, body, figure: data, ...size };
  const first = await patiently({ mode: 'draw', exam_id: examId, questions: [q] });
  let svg = first.items?.[0]?.diagram_svg;
  for (let round = 0; svg && round < ROUNDS; round++) {
    svg = sizedSvg(svg);
    const png = await svgToPng(svg);
    if (!png) return null;
    const out = await patiently({ mode: 'draw', exam_id: examId, tikz, questions: [{ ...q, svg, drawn: await blobBase64(png) }] });
    const it = out.items?.[0];
    if (it?.match != null && it.match >= ACCEPT) { png.svg = svg; png.tikz = it.tikz || null; return png; }
    svg = it?.diagram_svg;   // corrected from the differences found; checked again in the next round
  }
  return null;
}

async function blobBase64(blob) {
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
  await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('ছবিটি খোলা যায়নি')); img.src = src; });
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

  const ask = h('textarea', { rows: 3, placeholder: 'যেমন: এই উদ্দীপক থেকে ৫টি MCQ লিখুন…' });
  const count = h('input', { type: 'number', min: 1, max: 30, placeholder: '৫', style: 'width:90px' });
  const logEl = h('div', { class: 'small muted' });
  const msgEl = h('div', { class: 'small' });
  const list = h('div', {});
  const addBtn = h('button', { class: 'btn hidden', onclick: addChosen }, 'বাছাই করাগুলো যোগ করুন');
  const goBtn = h('button', { class: 'btn', onclick: run }, 'লিখুন');
  const explainBtn = h('button', { class: 'btn ghost', onclick: explainAll }, 'সব প্রশ্নের সমাধান লিখুন');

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
        r.pngUrl ? h('img', { class: 'qimg', src: r.pngUrl, alt: '' }) : null,
        h('ol', { class: 'ai-opts' }, ...q.options.map((o, k) =>
          h('li', { class: k === q.answer ? 'right' : '' }, h('b', {}, L()[k] + ' '), mathEl('span', {}, o || '—')))),
        q.answer == null ? h('div', { class: 'small', style: 'color:var(--bad)' }, 'উত্তর নেই, যোগ করার পর বসান।') : null,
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
    if (!text) return toast('কী চান লিখুন।', 'bad');
    goBtn.disabled = true; msgEl.textContent = '';
    results.length = 0; renderResults();
    const base = { mode: 'make', exam_id: ed.exam.id, sections: sections(), text, count: Number(count.value) || undefined };
    const notes = [];
    try {
      logEl.textContent = 'লেখা হচ্ছে…';
      const out = await callHelper(base);
      for (const q of out.questions || []) await addResult(q);
      if (out.message) notes.push(out.message);
      logEl.textContent = `আজ ব্যবহার: ${bnNum(out.used_today)}/${bnNum(out.limit)}`;
      msgEl.textContent = notes.join(' ');
      if (!results.length && !notes.length) msgEl.textContent = 'কোনো প্রশ্ন পাওয়া যায়নি।';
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
    if (!chosen.length) return toast('প্রশ্নে টিক দিন।', 'bad');
    let n = Math.max(0, ...ed.qs.map(q => q.number));
    for (const r of chosen) {
      const q = r.q;
      const body = q.uddipok ? `উদ্দীপক: ${q.uddipok}\n\n${q.stem}` : q.stem;
      ed.qs.push({ id: crypto.randomUUID(), number: ++n, section_key: r.section, body,
        options: fit(q.options), correct: q.answer, explanation: q.explanation || '',
        image_url: null, body_as_image: false, saved: false, isNew: true,
        warnings: q.answer == null ? ['no answer'] : [], origin: 'ai',
        _blob: r.pngBlob || null, _preview: r.pngUrl || null, _figs: r.pngBlob ? { drawn: r.pngBlob } : undefined });
    }
    results.splice(0, results.length, ...results.filter(r => !r.keep));
    renderResults();
    ctx.refresh();
    toast(`${bnNum(chosen.length)}টি প্রশ্ন যোগ হয়েছে। দেখে সেভ করুন।`, 'good');
  }

  async function explainAll() {
    const todo = ed.qs.map((q, i) => ({ q, i })).filter(x => (x.q.body || '').trim() && !(x.q.explanation || '').trim());
    if (!todo.length) return toast('সব প্রশ্নের সমাধান আছে।', '');
    explainBtn.disabled = true;
    let done = 0, changed = 0;
    try {
      for (let s = 0; s < todo.length; s += 5) {
        const part = todo.slice(s, s + 5);
        logEl.textContent = `সমাধান লেখা হচ্ছে ${bnNum(s + 1)}–${bnNum(s + part.length)} / ${bnNum(todo.length)}`;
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
        logEl.textContent = `আজ ব্যবহার: ${bnNum(out.used_today)}/${bnNum(out.limit)}`;
      }
      ctx.refresh();
      toast(`${bnNum(done)}টি সমাধান লেখা হয়েছে।` + (changed ? ` ${bnNum(changed)}টি উত্তর ঠিক করা হয়েছে।` : '') + ' সেভ করুন।', 'good');
    } catch (err) {
      msgEl.textContent = errText(err); toast(errText(err), 'bad');
    } finally { explainBtn.disabled = false; }
  }

  return h('details', { class: 'card' },
    h('summary', {}, h('b', {}, 'Othoi AI'), null),
    h('div', { style: 'margin-top:12px' },
      h('label', { class: 'field' }, h('span', {}, 'কী লিখবে'), ask),
      h('div', { class: 'row', style: 'align-items:center' },
        h('label', { class: 'small', style: 'display:flex;gap:8px;align-items:center;flex:0 0 auto' }, 'কয়টি', count),
        goBtn),
      logEl, msgEl, list, addBtn,
      h('hr', {}),
      explainBtn,
      h('p', { class: 'small muted' }, 'লেখা ও ছবি Othoi AI-এর সার্ভারে পাঠানো হয়। বিস্তারিত গোপনীয়তা পাতায়।')));
}
