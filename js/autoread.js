// Automatic reading of an uploaded question paper.
//
// 1. Each page goes to Gemini as soon as it is opened (two pages at a time), which copies every
//    question into the template (উদ্দীপক, question, four options) with formulas in LaTeX, and finds
//    each figure's box so the figure is cut from the paper, with Gemini's description of it.
// 2. The free OCR reads the same pages on this device, and every question is cross-checked
//    against it. Questions where the two disagree go back to Gemini with both readings (check mode).
// 3. Questions with no solution on the paper get one from Gemini, in the examiner's note style.
// A page Gemini cannot read falls back to OCR only, so the upload never comes back empty.
// 4. Every question on the paper is kept (even 100 when the format wants 32) and numbered again
//    1, 2, 3… in paper order, since guidebook numbers are often out of order; the examiner picks which to keep.
import { toAsciiDigits } from './parser.js';
import { callHelper, canvasToJpeg, boxToPx } from './aihelper.js';

const PARALLEL = 2;            // pages read by Gemini at the same time
const RECHECK_MAX = 12;        // questions sent back for a second look per upload
const SOLVE_BATCH = 10;        // questions per solution call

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

// ---------------------------------------------------------------- pipeline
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

  const showPages = () => steps.pages(pageState.map((s, i) => `${i + 1}: ${s}`).join(' · '));

  async function addFromAi(a, pageIdx, canvas, seq) {
    let number = Number.isInteger(a.number) && a.number > 0 && !usedNums.has(a.number) ? a.number : ++n;
    usedNums.add(number); n = Math.max(n, number);
    const qbox = a.question_box ? boxToPx(a.question_box, canvas) : null;
    const fbox = a.figure_box ? boxToPx(a.figure_box, canvas) : null;
    const paper = fbox && fbox.x1 - fbox.x0 > 8 && fbox.y1 - fbox.y0 > 8 ? await r.cropToBlob(canvas, fbox, 10) : null;
    const whole = qbox ? await r.cropToBlob(canvas, qbox, 10) : null;
    const warnings = [];
    if (a.answer == null) warnings.push('no answer');
    if (!a.options.every(o => String(o).trim())) warnings.push('an option is empty');
    const q = {
      id: crypto.randomUUID(), number,
      section_key: validKeys.has(a.subject) ? a.subject : (ed.qs.at(-1)?.section_key || ed.exam.sections[0].key),
      body: a.uddipok ? `উদ্দীপক: ${a.uddipok}\n\n${a.stem}` : a.stem,
      options: [0, 1, 2, 3].map(k => a.options[k] || ''), correct: a.answer, explanation: a.explanation || '',
      image_url: null, body_as_image: false, saved: false, isNew: true, warnings,
      _blob: paper, _preview: paper ? URL.createObjectURL(paper) : null,
      _figs: { paper, drawn: null, whole }, _figText: a.figure_text || '',
      _page: pageIdx, _bbox: qbox, _check: 'waiting', _fromPaper: !!a.explanation, _seq: seq, _orig: Number.isInteger(a.number) ? a.number : null,
    };
    ed.qs.push(q); added.push(q);
    return q;
  }

  async function ocrFallback(page, pageIdx) {
    const { parseQuestions } = await import('./parser.js');
    const lines = (await r.ocrPage(page.canvas)).map(l => ({ ...l, page: pageIdx }));
    const parsed = parseQuestions(lines);
    for (const p of parsed.questions) {
      let number = usedNums.has(p.number) ? ++n : p.number;
      usedNums.add(number); n = Math.max(n, number);
      const blob = p.bbox ? await r.cropToBlob(page.canvas, p.bbox) : null;
      const q = {
        id: crypto.randomUUID(), number, section_key: ed.qs.at(-1)?.section_key || ed.exam.sections[0].key,
        body: p.body, options: p.options, correct: p.answer, explanation: '',
        image_url: null, body_as_image: !!blob, saved: false, isNew: true, warnings: [...p.warnings, 'read by OCR only'],
        _blob: blob, _preview: blob ? URL.createObjectURL(blob) : null, _page: pageIdx, _bbox: p.bbox || null, _check: 'ocr-only',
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
  const readPage = (page, k) => async () => {
    const idx = first + k;
    pageState[k] = 'AI reading'; showPages();
    try {
      const out = await callHelper({ mode: 'make', exam_id: ed.exam.id, sections, images: [{ mime: 'image/jpeg', data: canvasToJpeg(page.canvas) }] });
      if (out.message) notes.push(`Page ${k + 1}: ${out.message}`);
      let seq = 0;
      for (const a of out.questions || []) await addFromAi(a, idx, page.canvas, seq++);
      pageState[k] = `${(out.questions || []).length} questions`;
    } catch (err) {
      pageState[k] = 'AI failed, OCR only'; showPages();
      notes.push(`Page ${k + 1}: ${err.message || err}`);
      try { const c = await ocrFallback(page, idx); pageState[k] = `${c} questions (OCR only)`; }
      catch { pageState[k] = 'could not read'; }
    }
    ed.qs.sort((x, y) => x.number - y.number);
    showPages(); refresh();
  };
  const pages = await r.renderPages(files, {
    log: m => log(m),
    onPage: (page, k) => { total = k + 1; ed.pages.push({ ...page, method: 'ai' }); pageState[k] = 'waiting'; showPages(); queue.push(readPage(page, k)); pump(); },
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
      try { lines = await r.ocrPage(ed.pages[pageIdx].canvas, () => {}); } catch { /* OCR could not load: skip */ }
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
    for (let s = 0; s < differ.length; s += 4) {
      const part = differ.slice(s, s + 4);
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
    }
    for (const q of aiQs) if (q._check === 'differ') q.warnings = [...q.warnings, 'AI and OCR read this differently, check it against the paper'];
    const agree = aiQs.filter(q => q._check === 'agree').length;
    const rechecked = aiQs.filter(q => q._check === 'rechecked').length;
    steps.set('check', 'done', `${agree} agree, ${rechecked} re-read by AI` +
      (aiQs.filter(q => q._check === 'differ').length ? `, ${aiQs.filter(q => q._check === 'differ').length} to check` : ''));
  } else steps.set('check', 'skipped');

  // --- step 3: solutions for questions that have none
  const todo = added.filter(q => !(q.explanation || '').trim() && (q.body || '').trim());
  if (todo.length) {
    steps.set('solve', 'working');
    let wrote = 0;
    for (let s = 0; s < todo.length; s += SOLVE_BATCH) {
      const part = todo.slice(s, s + SOLVE_BATCH);
      log(`Gemini is writing solutions ${s + 1}–${s + part.length} of ${todo.length}…`, 0.88 + 0.12 * s / todo.length);
      try {
        const out = await callHelper({ mode: 'explain', exam_id: ed.exam.id, sections,
          questions: part.map((q, i) => ({ i, body: q.body, options: q.options, correct: q.correct })) });
        for (const it of out.items || []) {
          const q = part[it.i]; if (!q || !it.explanation) continue;
          q.explanation = it.explanation; wrote++;
          if (q.correct == null && it.answer != null) { q.correct = it.answer; q.warnings = [...q.warnings.filter(w => w !== 'no answer'), 'answer by AI, check it']; }
          else if (it.answer != null && it.answer !== q.correct) q.warnings = [...q.warnings, `AI thinks the answer is ${labels[it.answer]}, check it`];
        }
      } catch (err) { notes.push('Solutions: ' + (err.message || err)); break; }
      refresh();
    }
    steps.set('solve', wrote ? 'done' : 'failed', `${wrote} written`);
  } else steps.set('solve', 'skipped', added.length ? 'the paper had them' : '');

  // --- step 4: number every new question again, 1, 2, 3… in the order it is printed
  const base = Math.max(0, ...ed.qs.filter(q => !added.includes(q)).map(q => q.number));
  added.sort((x, y) => (x._page - y._page) || (x._seq - y._seq));
  let renumbered = 0;
  added.forEach((q, i) => { const num = base + i + 1; if (q._orig != null && q._orig !== num) renumbered++; q.number = num; });
  ed.qs.sort((x, y) => x.number - y.number);
  refresh();
  return { added, notes, renumbered };
}
