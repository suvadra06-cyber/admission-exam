// Automatic reading of an uploaded question paper.
//
// 1. Each page goes to Gemini as soon as it is opened (three pages at a time), which copies every
//    question into the template (উদ্দীপক, question, four options) with formulas in LaTeX, and finds
//    each figure's box so the figure is cut from the paper, with Gemini's description of it.
// 2. The free OCR reads the same pages on this device, and every question is cross-checked
//    against it. Questions where the two disagree go back to Gemini with both readings (check mode).
// 3. Questions with no solution on the paper get one from Gemini, in the examiner's note style.
//    At the same time every figure cut from the paper is redrawn by Gemini as a clean LaTeX (TikZ) style
//    drawing, which the question then shows; the figure from the paper stays one tap away.
// A page Gemini cannot read falls back to OCR only, so the upload never comes back empty.
// 4. Every question on the paper is kept (even 100 when the format wants 32) and numbered again
//    1, 2, 3… in paper order, since guidebook numbers are often out of order; the examiner picks which to keep.
import { toAsciiDigits } from './parser.js';
import { callHelper, canvasToJpeg, boxToPx, figureJpeg, blobJpeg, svgToPng, FIGURE_WORDS } from './aihelper.js';

const PARALLEL = 3;            // pages read by Gemini at the same time
const CALLS_AT_ONCE = 2;       // second-look and solution calls sent at the same time
const RECHECK_MAX = 12;        // questions sent back for a second look per upload
const CHECK_BATCH = 3;         // question pictures per second-look call
const SOLVE_BATCH = 5;         // questions per solution call (small, so each call stays fast)
const DRAWS_AT_ONCE = 2;       // figures redrawn at the same time (one figure per call)
const HALF_TOP = 0.58, HALF_BOTTOM = 0.42;   // a page read in two parts overlaps in the middle

// Run fn on every item, at most n at a time, in order of start.
async function pool(items, n, fn) {
  let next = 0;
  const one = async () => { while (next < items.length) { const i = next++; await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, one));
}

// ---------------------------------------------------------------- text compare
const SUP = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-',
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9' };

// Plain comparable text: no LaTeX commands, no spaces or punctuation, ASCII digits.
export function plainText(s) {
  return toAsciiDigits(String(s || ''))
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻₀-₉]/g, c => SUP[c] || '')
    .replace(/\\(ce|text|mathrm|frac|sqrt|times|div|cdot|left|right|circ|therefore|Rightarrow|,|;)/g, ' ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/উদ্দীপক\s*:/g, ' ')
    .replace(/[\s$^_{}()[\]\\.,;:!?'"`~|=+\-*/<>।॥]/g, '')
    .toLowerCase();
}

function bigrams(s) {
  const m = new Map();
  for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); }
  return m;
}

// Dice similarity of character pairs, 0..1
export function similarity(a, b) {
  const A = bigrams(plainText(a)), B = bigrams(plainText(b));
  let na = 0, nb = 0, both = 0;
  for (const v of A.values()) na += v;
  for (const [g, v] of B) { nb += v; both += Math.min(v, A.get(g) || 0); }
  return na + nb ? (2 * both) / (na + nb) : 0;
}

// Numbers printed in a reading (12, 9.8, 10^-3 → 10, 3)
export function numbersIn(s) {
  return (toAsciiDigits(String(s || '')).replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹₀-₉]/g, c => SUP[c] || '').match(/\d+(\.\d+)?/g) || []);
}

// Compare one AI question with the OCR text found inside its box.
export function crossCheck(aiText, ocrText) {
  const ocrPlain = plainText(ocrText);
  if (ocrPlain.length < 12) return { state: 'no-ocr' }; // a figure, or OCR saw nothing
  const sim = similarity(aiText, ocrText);
  const ocrNums = new Set(numbersIn(ocrText));
  const missing = [...new Set(numbersIn(aiText))].filter(n => !ocrNums.has(n));
  const state = sim >= 0.45 && missing.length <= 1 ? 'agree' : 'differ';
  return { state, sim: Math.round(sim * 100), missing };
}

export const questionText = q => [q.body, ...(q.options || [])].join('\n');

// ---------------------------------------------------------------- page parts
// A strip of the page (from y0 to y1, as parts of its height) as its own canvas.
function strip(canvas, y0, y1) {
  const top = Math.round(canvas.height * y0), h = Math.round(canvas.height * (y1 - y0));
  const c = document.createElement('canvas');
  c.width = canvas.width; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(canvas, 0, top, canvas.width, h, 0, 0, canvas.width, h);
  return c;
}

// A box Gemini gave on a strip, moved onto the whole page (both on the 0-1000 scale).
function boxOnPage(b, y0, y1) {
  if (!b) return null;
  const f = y => Math.round((y0 + (y / 1000) * (y1 - y0)) * 1000);
  return [f(b[0]), b[1], f(b[2]), b[3]];
}

// The same question read twice (it sits in the overlap of the two parts)?
function sameQuestion(a, b) {
  const ta = [a.uddipok, a.stem, ...(a.options || [])].join(' ');
  const tb = [b.uddipok, b.stem, ...(b.options || [])].join(' ');
  const sim = similarity(ta, tb);
  if (Number.isInteger(a.number) && a.number === b.number && sim > 0.5) return true;
  return sim > 0.82;
}

export async function autoRead({ ed, files, replaceAll, log, steps, loadReader, refresh, labels }) {
  const r = await loadReader();
  const validKeys = new Set(ed.exam.sections.map(s => s.key));
  const sections = ed.exam.sections.map(s => ({ key: s.key, name: s.name_bn || s.name }));
  if (replaceAll) {
    ed.qs.forEach(q => { if (q.id && !q.isNew) ed.deleted.add(q.id); });
    ed.qs = [];
  }
  const usedNums = new Set(ed.qs.map(q => q.number));
  let n = Math.max(0, ...ed.qs.map(q => q.number));
  const added = [];
  const notes = [];
  const pageState = [];            // per page: 'reading' | 'done' | 'ocr' | 'failed'
  const first = ed.pages.length;
  let total = 0;

  // OCR runs on this device while Gemini reads over the network, one page after another, so the
  // cross-check in step 2 mostly finds its OCR already done instead of starting it then.
  const ocrOf = new Map();
  let ocrChain = Promise.resolve();
  const startOcr = (pageIdx, canvas) => {
    const p = ocrChain.then(() => r.ocrPage(canvas, () => {})).catch(() => []);
    ocrChain = p; ocrOf.set(pageIdx, p);
  };
  const showPages = () => steps.pages(pageState.map((s, i) => `${i + 1}: ${s}`).join(' · '));

  async function addFromAi(a, pageIdx, canvas, seq) {
    let number = Number.isInteger(a.number) && a.number > 0 && !usedNums.has(a.number) ? a.number : ++n;
    usedNums.add(number); n = Math.max(n, number);
    const qbox = a.question_box ? boxToPx(a.question_box, canvas) : null;
    const fbox = a.figure_box ? boxToPx(a.figure_box, canvas) : null;
    let paper = fbox && fbox.x1 - fbox.x0 > 8 && fbox.y1 - fbox.y0 > 8 ? await r.cropToBlob(canvas, fbox, 10) : null;
    const whole = qbox ? await r.cropToBlob(canvas, qbox, 10) : null;
    const warnings = [];
    // No picture of the page is ever shown in place of a figure: when the question speaks of a figure
    // and none was found, it is flagged, and "Cut from the paper" or "Redraw figure" fixes it.
    if (!paper && FIGURE_WORDS.test([a.uddipok, a.stem].join(' ')) && !a.option_boxes) warnings.push('mentions a figure, none found');
    // Options that are pictures (graphs, circuits): each is cut out here and redrawn in step 3.
    let optFigs = null;
    if (Array.isArray(a.option_boxes) && a.option_boxes.length === 4) {
      optFigs = [];
      for (const b of a.option_boxes) {
        const px = b ? boxToPx(b, canvas) : null;
        optFigs.push(px && px.x1 - px.x0 > 8 && px.y1 - px.y0 > 8 ? await r.cropToBlob(canvas, px, 6) : null);
      }
      if (!optFigs.some(Boolean)) optFigs = null;
    }
    if (a.answer == null) warnings.push('no answer');
    if (!a.options.every(o => String(o).trim())) warnings.push('an option is empty');
    const q = {
      id: crypto.randomUUID(), number,
      section_key: validKeys.has(a.subject) ? a.subject : (ed.qs.at(-1)?.section_key || ed.exam.sections[0].key),
      body: a.uddipok ? `উদ্দীপক: ${a.uddipok}\n\n${a.stem}` : a.stem,
      options: [0, 1, 2, 3].map(k => a.options[k] || ''), correct: a.answer, explanation: a.explanation || '',
      image_url: null, body_as_image: false, saved: false, isNew: true, warnings,
      // Nothing cut from the paper is shown: the figure appears once it is redrawn (step 3).
      _blob: null, _preview: null, _src: whole,
      _figs: { paper, drawn: null, whole }, _figText: a.figure_text || '',
      _optSrc: optFigs, _optFigs: optFigs ? optFigs.map(() => null) : null, _optPreview: optFigs ? optFigs.map(() => null) : null,
      _page: pageIdx, _bbox: qbox, _check: 'waiting', _fromPaper: !!a.explanation, _seq: seq, _orig: Number.isInteger(a.number) ? a.number : null,
    };
    ed.qs.push(q); added.push(q);
    return q;
  }

  async function ocrFallback(page, pageIdx) {
    const { parseQuestions } = await import('./parser.js');
    const lines = (await (ocrOf.get(pageIdx) || r.ocrPage(page.canvas))).map(l => ({ ...l, page: pageIdx }));
    const parsed = parseQuestions(lines);
    for (const p of parsed.questions) {
      let number = usedNums.has(p.number) ? ++n : p.number;
      usedNums.add(number); n = Math.max(n, number);
      const blob = p.bbox ? await r.cropToBlob(page.canvas, p.bbox) : null;
      const q = {
        id: crypto.randomUUID(), number, section_key: ed.qs.at(-1)?.section_key || ed.exam.sections[0].key,
        body: p.body, options: p.options, correct: p.answer, explanation: '',
        image_url: null, body_as_image: false, saved: false, isNew: true, warnings: [...p.warnings, 'read by OCR only'],
        _blob: null, _preview: null, _src: blob, _page: pageIdx, _bbox: p.bbox || null, _check: 'ocr-only',
        _seq: p.bbox ? p.bbox.y0 + (p.bbox.x0 > page.canvas.width / 2 ? 1e5 : 0) : 0, _orig: p.number,
      };
      ed.qs.push(q); added.push(q);
    }
    return parsed.questions.length;
  }

  // --- step 1: open pages, and send each to Gemini as soon as it is ready
  steps.set('read', 'working');
  log('Opening the pages…', 0.02);
  const queue = [];
  let running = 0, doneCount = 0;
  let wake = null;
  const pump = () => {
    while (running < PARALLEL && queue.length) {
      const job = queue.shift(); running++;
      job().finally(() => { running--; doneCount++; log(null, 0.05 + 0.55 * doneCount / Math.max(1, total)); pump(); wake?.(); });
    }
  };
  // One page: the whole page in one Gemini call. If that is too slow, cut off or busy, the page is
  // read again as a top part and a bottom part (smaller, faster calls), and the two are joined.
  async function aiReadPage(page) {
    const ask = (canvas, part) => callHelper({ mode: 'make', exam_id: ed.exam.id, sections, part,
      images: [{ mime: 'image/jpeg', data: canvasToJpeg(canvas) }] });
    try {
      const out = await ask(page.canvas);
      return { questions: out.questions || [], message: out.message || '', split: false };
    } catch (err) {
      if (!err.retry) throw err;
      const first = err.message;
      const parts = [['top', 0, HALF_TOP], ['bottom', HALF_BOTTOM, 1]];
      const got = await Promise.all(parts.map(async ([part, y0, y1]) => {
        let lastErr;
        for (let t = 0; t < 2; t++) {
          try { return { y0, y1, out: await ask(strip(page.canvas, y0, y1), part) }; }
          catch (e) { lastErr = e; if (!e.retry) break; }
        }
        throw lastErr;
      }).map(p => p.catch(e => ({ error: e }))));
      const ok = got.filter(g => g.out);
      if (!ok.length) throw new Error(`${first} The page in two parts failed too: ${got[0].error?.message || 'no answer'}`);
      const questions = [];
      for (const g of ok) {
        for (const a of g.out.questions || []) {
          const q = { ...a, question_box: boxOnPage(a.question_box, g.y0, g.y1), figure_box: boxOnPage(a.figure_box, g.y0, g.y1) };
          const twin = questions.find(o => sameQuestion(o, q));
          if (twin) {
            // keep the fuller reading (the one with the taller box, not cut at the edge)
            const hq = q.question_box ? q.question_box[2] - q.question_box[0] : 0;
            const ht = twin.question_box ? twin.question_box[2] - twin.question_box[0] : 0;
            if (hq > ht) Object.assign(twin, q);
            continue;
          }
          questions.push(q);
        }
      }
      // paper order: left column top to bottom, then right column
      const key = q => q.question_box ? (q.question_box[1] > 450 ? 1e5 : 0) + q.question_box[0] : 5e4;
      questions.sort((x, y) => key(x) - key(y));
      const missed = got.find(g => g.error);
      const message = `read in two parts (${first.replace(/\.$/, '')})` + (missed ? `; one part failed: ${missed.error.message}` : '');
      return { questions, message, split: true };
    }
  }

  // Gemini sometimes reads the words but gives no box for a question or its figure. Then it is asked once
  // more, only for the boxes of those questions on the whole page, so no figure is lost.
  async function findBoxes(page, qs) {
    const need = qs.map((a, i) => ({ a, i }))
      .filter(({ a }) => !a.question_box || (!a.figure_box && FIGURE_WORDS.test([a.uddipok, a.stem].join(' '))));
    if (!need.length) return 0;
    try {
      const out = await callHelper({ mode: 'boxes', exam_id: ed.exam.id,
        images: [{ mime: 'image/jpeg', data: canvasToJpeg(page.canvas) }],
        items: need.map(({ a, i }) => ({ i, text: [Number.isInteger(a.number) ? a.number + '.' : '', a.stem,
          ...(a.options || []).map((o, k) => `(${k + 1}) ${o}`)].join(' ') })) });
      let got = 0;
      for (const it of out.items || []) {
        const a = qs[it.i]; if (!a) continue;
        if (!a.question_box && it.question_box) { a.question_box = it.question_box; got++; }
        if (!a.figure_box && it.figure_box) { a.figure_box = it.figure_box; got++; }
      }
      return got;
    } catch (err) { notes.push(`Finding figures: ${err.message || err}`); return 0; }
  }

  const readPage = (page, k) => async () => {
    const idx = first + k;
    pageState[k] = 'AI reading'; showPages();
    try {
      const out = await aiReadPage(page);
      if (out.message) notes.push(`Page ${k + 1}: ${out.message}`);
      pageState[k] = 'finding figures'; showPages();
      await findBoxes(page, out.questions);
      let seq = 0;
      for (const a of out.questions) await addFromAi(a, idx, page.canvas, seq++);
      pageState[k] = `${out.questions.length} questions` + (out.split ? ' (in 2 parts)' : '');
    } catch (err) {
      pageState[k] = 'AI failed, OCR only'; showPages();
      notes.push(`Page ${k + 1}: AI could not read it (${err.message || err}). Its questions were read by OCR only, so check them.`);
      try { const c = await ocrFallback(page, idx); pageState[k] = `${c} questions (OCR only)`; }
      catch { pageState[k] = 'could not read'; }
    }
    ed.qs.sort((x, y) => x.number - y.number);
    showPages(); refresh();
  };
  const pages = await r.renderPages(files, {
    log: m => log(m),
    onPage: (page, k) => { total = k + 1; ed.pages.push({ ...page, method: 'ai' }); pageState[k] = 'waiting'; showPages(); queue.push(readPage(page, k)); pump(); startOcr(first + k, page.canvas); },
  });
  if (!pages.length) throw new Error('No pages found in the file.');
  total = pages.length;
  while (running || queue.length) await new Promise(ok => { wake = ok; });
  steps.set('read', added.length ? 'done' : 'failed', `${added.length} questions`);

  // --- step 2: cross-check every AI question with OCR, and send disagreements back to Gemini
  const aiQs = added.filter(q => q._check === 'waiting');
  if (aiQs.length) {
    steps.set('check', 'working');
    const byPage = new Map();
    for (const q of aiQs) { if (!byPage.has(q._page)) byPage.set(q._page, []); byPage.get(q._page).push(q); }
    let p = 0;
    for (const [pageIdx, qs] of byPage) {
      p++;
      log(`Cross-checking with OCR: page ${p} of ${byPage.size}…`, 0.6 + 0.2 * (p - 1) / byPage.size);
      let lines = [];
      try { lines = await (ocrOf.get(pageIdx) || r.ocrPage(ed.pages[pageIdx].canvas, () => {})); } catch { /* OCR could not load: skip */ }
      for (const q of qs) {
        if (!q._bbox || !lines.length) { q._check = 'no-ocr'; continue; }
        const b = q._bbox;
        const inside = lines.filter(l => {
          const cx = (l.bbox.x0 + l.bbox.x1) / 2, cy = (l.bbox.y0 + l.bbox.y1) / 2;
          return cx >= b.x0 - 6 && cx <= b.x1 + 6 && cy >= b.y0 - 6 && cy <= b.y1 + 6;
        });
        const ocrText = inside.map(l => l.text).join('\n');
        const res = crossCheck(questionText(q), ocrText);
        q._check = res.state; q._ocr = ocrText; q._sim = res.sim;
        if (res.state === 'differ' && res.missing?.length) q._missing = res.missing;
      }
      refresh();
    }
    const differ = aiQs.filter(q => q._check === 'differ').slice(0, RECHECK_MAX);
    const checkParts = [];
    for (let s = 0; s < differ.length; s += CHECK_BATCH) checkParts.push([s, differ.slice(s, s + CHECK_BATCH)]);
    await pool(checkParts, CALLS_AT_ONCE, async ([s, part]) => {
      log(`Gemini is re-reading ${s + 1}–${s + part.length} of ${differ.length} questions where AI and OCR disagree…`, 0.8 + 0.08 * s / differ.length);
      try {
        const { questionCanvas } = await import('./aihelper.js');
        const images = [];
        for (const q of part) images.push({ mime: 'image/jpeg', data: canvasToJpeg(await questionCanvas(q, ed.pages)) });
        const out = await callHelper({ mode: 'check', exam_id: ed.exam.id, sections, images,
          items: part.map(q => ({ ai: questionText(q), ocr: q._ocr || '' })) });
        const lines = String(out.message || '').split(/\n+/);
        (out.questions || []).forEach((a, k) => {
          const q = part[k]; if (!q) return;
          const before = questionText(q);
          q.body = a.uddipok ? `উদ্দীপক: ${a.uddipok}\n\n${a.stem}` : a.stem;
          q.options = [0, 1, 2, 3].map(j => a.options[j] || q.options[j] || '');
          if (a.answer != null && q.correct == null) q.correct = a.answer;
          q._check = 'rechecked';
          q._changed = before !== questionText(q);
          q._checkNote = (lines[k] || '').replace(/^\s*\d+[.)]\s*/, '').slice(0, 200);
        });
      } catch (err) { notes.push('Second look: ' + (err.message || err)); }
      refresh();
    });
    for (const q of aiQs) if (q._check === 'differ') q.warnings = [...q.warnings, 'AI and OCR read this differently, check it against the paper'];
    const agree = aiQs.filter(q => q._check === 'agree').length;
    const rechecked = aiQs.filter(q => q._check === 'rechecked').length;
    steps.set('check', 'done', `${agree} agree, ${rechecked} re-read by AI` +
      (aiQs.filter(q => q._check === 'differ').length ? `, ${aiQs.filter(q => q._check === 'differ').length} to check` : ''));
  } else steps.set('check', 'skipped');

  // --- redraw figures in TikZ style, while the solutions are written
  const drawing = (async () => {
    const figs = added.filter(q => q._figs?.paper && q._figs.paper !== q._figs.whole);
    const optQs = added.filter(q => q._optSrc);
    if (!figs.length && !optQs.length) { steps.set('draw', 'skipped', 'no figures'); return; }
    steps.set('draw', 'working');
    let drew = 0, lastErr = '';
    const total = figs.length + optQs.reduce((n, q) => n + q._optSrc.filter(Boolean).length, 0);
    await pool(optQs, DRAWS_AT_ONCE, async q => {
      try {
        const items = [];
        for (const [k, b] of q._optSrc.entries()) if (b) { const data = await blobJpeg(b); if (data) items.push({ i: k, body: `${q.body}\nOption ${k + 1}`, figure: data }); }
        if (!items.length) return;
        const out = await callHelper({ mode: 'draw', exam_id: ed.exam.id, questions: items });
        for (const it of out.items || []) {
          const png = it.diagram_svg ? await svgToPng(it.diagram_svg) : null;
          if (!png || !(it.i >= 0 && it.i < 4)) continue;
          q._optFigs[it.i] = png; q._optPreview[it.i] = URL.createObjectURL(png); drew++;
        }
        refresh();
      } catch (err) { lastErr = err.message; }
    });
    await pool(figs, DRAWS_AT_ONCE, async q => {
      try {
        const data = await blobJpeg(q._figs.paper);
        if (!data) return;
        const out = await callHelper({ mode: 'draw', exam_id: ed.exam.id, questions: [{ i: 0, body: q.body, figure: data }] });
        const svg = out.items?.[0]?.diagram_svg;
        const png = svg ? await svgToPng(svg) : null;
        if (!png) return;
        q._figs.drawn = png;
        if (!q._blob || q._blob === q._figs.paper) { q._blob = png; q._preview = URL.createObjectURL(png); }
        drew++; refresh();
      } catch (err) { lastErr = err.message; }
    });
    // A figure that could not be redrawn is flagged, never shown as a cut of the page.
    for (const q of figs) if (!q._figs.drawn) q.warnings.push('figure not redrawn');
    for (const q of optQs) if (q._optSrc.some((b, k) => b && !q._optFigs[k])) q.warnings.push('option picture not redrawn');
    if (drew < total) notes.push(`Figures: ${total - drew} of ${total} not redrawn, marked to check (⋯ › Redraw figure)${lastErr ? ` (${lastErr})` : ''}.`);
    steps.set('draw', drew ? 'done' : 'failed', `${drew} of ${total} drawn`);
  })();

  // --- step 3: solutions for questions that have none
  const todo = added.filter(q => !(q.explanation || '').trim() && (q.body || '').trim());
  if (todo.length) {
    steps.set('solve', 'working');
    let wrote = 0, lastErr = '';
    const failed = [];
    const solveParts = [];
    for (let s = 0; s < todo.length; s += SOLVE_BATCH) solveParts.push([s, todo.slice(s, s + SOLVE_BATCH)]);
    let stop = false;
    await pool(solveParts, CALLS_AT_ONCE, async ([s, part]) => {
      if (stop) { failed.push(...part); return; }
      log(`Gemini is writing solutions ${s + 1}–${s + part.length} of ${todo.length}…`, 0.88 + 0.12 * s / todo.length);
      const solve = async list => {
        const figures = await Promise.all(list.map(q => figureJpeg(q)));
        const out = await callHelper({ mode: 'explain', exam_id: ed.exam.id, sections,
          questions: list.map((q, i) => ({ i, body: q.body, options: q.options, correct: q.correct, figure: figures[i] || undefined })) });
        for (const it of out.items || []) {
          const q = list[it.i]; if (!q || !it.explanation) continue;
          q.explanation = it.explanation; wrote++;
          if (q.correct == null && it.answer != null) { q.correct = it.answer; q.warnings = [...q.warnings.filter(w => w !== 'no answer'), 'answer by AI, check it']; }
          else if (it.answer != null && it.answer !== q.correct) q.warnings = [...q.warnings, `AI thinks the answer is ${labels[it.answer]}, check it`];
        }
      };
      try { await solve(part); }
      catch (err) {
        if (err.retry && part.length > 1) {
          // too slow for this many: one question at a time
          for (const q of part) { try { await solve([q]); } catch (e) { failed.push(q); lastErr = e.message; } }
        } else { failed.push(...part); lastErr = err.message; if (!err.retry) stop = true; }
      }
      refresh();
    });
    const left = todo.filter(q => !(q.explanation || '').trim()).length;
    if (left) notes.push(`Solutions: ${left} could not be written${lastErr ? ` (${lastErr})` : ''}. You can write them later with "Write explanations".`);
    steps.set('solve', wrote ? 'done' : 'failed', `${wrote} written`);
  } else steps.set('solve', 'skipped', added.length ? 'the paper had them' : '');

  await drawing;

  // --- step 4: number every new question again, 1, 2, 3… in the order it is printed
  const base = Math.max(0, ...ed.qs.filter(q => !added.includes(q)).map(q => q.number));
  added.sort((x, y) => (x._page - y._page) || (x._seq - y._seq));
  let renumbered = 0;
  added.forEach((q, i) => { const num = base + i + 1; if (q._orig != null && q._orig !== num) renumbered++; q.number = num; });
  ed.qs.sort((x, y) => x.number - y.number);
  refresh();
  return { added, notes, renumbered };
}
