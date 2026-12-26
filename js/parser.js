// Turns lines of text read from a question paper into MCQ questions.
// Works in the browser and in Node (pure functions, no DOM).
//
// Input: lines = [{ text, page, bbox: {x0, y0, x1, y1} }]  (bbox optional)
// Output: { questions: [...], keyFound: n, notes: [...] }

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
export function toAsciiDigits(s) {
  return s.replace(/[০-৯]/g, d => String(BN_DIGITS.indexOf(d)));
}

export const LABELS = {
  bn: ['ক', 'খ', 'গ', 'ঘ'],
  en: ['A', 'B', 'C', 'D'],
};
const ALL_LETTERS = { 'ক': 0, 'খ': 1, 'গ': 2, 'ঘ': 3, a: 0, b: 1, c: 2, d: 3, A: 0, B: 1, C: 2, D: 3 };

export const SUBJECT_WORDS = [
  { key: 'physics', re: /(physics|পদার্থ)/i },
  { key: 'chemistry', re: /(chemistry|রসায়ন|রসায়ন)/i },
  { key: 'math', re: /(math|গণিত)/i },
  { key: 'biology', re: /(biology|জীব\s*বিজ্ঞান|জীববিদ্যা)/i },
  { key: 'botany', re: /(botany|উদ্ভিদ)/i },
  { key: 'zoology', re: /(zoology|প্রাণি|প্রাণী)/i },
  { key: 'english', re: /(english|ইংরেজি|ইংরেজী)/i },
  { key: 'bangla', re: /(bangla|bengali|বাংলা)/i },
  { key: 'gk', re: /(general knowledge|সাধারণ জ্ঞান)/i },
];

// Question start: "12.", "১২।", "12)", "Q12.", "প্রশ্ন ১২:"
const Q_START = /^\s*(?:Q\.?\s*|প্রশ্ন\s*)?([0-9০-৯]{1,3})\s*[.)।:|]\s*(?![0-9০-৯])(.*)$/;
// OCR often reads Bangla digits as look-alike Latin letters/digits: ১→S, ৪→8, ৭→9, ০→o
const Q_START_LOOSE = /^\s*([0-9০-৯Sslo]{1,3})\s*[.)।:|Il]\s+(.*)$/;
const LOOKALIKE = { S: '1', s: '1', l: '1', o: '0', '8': '4', '9': '7' };
function repairNumber(str, expected) {
  const direct = parseInt(toAsciiDigits(str).replace(/[^0-9]/g, ''), 10);
  if (direct === expected) return direct;
  const fixed = parseInt(toAsciiDigits(str).split('').map(c => LOOKALIKE[c] ?? c).join('').replace(/[^0-9]/g, ''), 10);
  if (fixed === expected) return fixed;
  return Number.isNaN(direct) ? null : direct;
}
// A line that is mostly "number letter" pairs, e.g. "1.ক 2.খ 3.গ" or "1-a 2-c"
const KEY_PAIR = /([0-9০-৯]{1,3})\s*[.):\-–]?\s*\(?\s*([কখগঘa-dA-D])\s*\)?(?=[\s,;|]|$)/g;
const KEY_HEADING = /(উত্তরমালা|উত্তর\s*মালা|উত্তরপত্র|answer\s*key|answers?\s*:?\s*$|সঠিক উত্তর\s*:?\s*$)/i;
const INLINE_ANSWER = /(?:সঠিক\s*উত্তর|উত্তর|উঃ|Ans(?:wer)?|Correct)\s*[:：\-–.]?\s*\(?\s*([কখগঘa-dA-D])\s*\)?/;

function optionRegex(letter) {
  // "(ক)", "ক)", "ক.", "ক।", "ক:" at line start or after a space
  const l = letter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // OCR sometimes adds a stray vowel sign: "(গে)", "খে)"
  return new RegExp(`(^|[\\s\\t])(?:\\(?\\s*${l}\\u09C7?\\s*\\)|\\[\\s*${l}\\s*\\]|${l}\\s*[.।:])\\s*`, 'g');
}

function findFrom(re, text, from) {
  re.lastIndex = from;
  const m = re.exec(text);
  if (!m) return null;
  const start = m.index + m[1].length;
  return { start, end: m.index + m[0].length };
}

// Split "body (ক) x (খ) y (গ) z (ঘ) w" into body and four options.
// A missing marker (OCR misread) leaves that option empty instead of failing.
export function splitOptions(text) {
  let best = null;
  for (const set of [LABELS.bn, ['a', 'b', 'c', 'd'], LABELS.en]) {
    const marks = [];
    let pos = 0;
    set.forEach((letter, i) => {
      const f = findFrom(optionRegex(letter), text, pos);
      if (f) { marks.push({ ...f, i }); pos = f.end; }
    });
    const minNeeded = set === LABELS.bn ? 1 : 2;
    if (marks.length >= minNeeded && (!best || marks.length > best.marks.length)) best = { set, marks };
    if (marks.length === 4) break;
  }
  if (!best) return { body: text.trim(), options: ['', '', '', ''], found: 0, style: null };
  const m = best.marks;
  const options = ['', '', '', ''];
  for (let k = 0; k < m.length; k++) {
    const end = k + 1 < m.length ? m[k + 1].start : text.length;
    options[m[k].i] = text.slice(m[k].end, end).replace(/\s+/g, ' ').trim();
  }
  const style = best.set === LABELS.bn ? 'bn' : 'en';
  return { body: text.slice(0, m[0].start).replace(/[ \t]+/g, ' ').trim(), options, found: m.length, style };
}

function isHeading(text) {
  const t = text.trim();
  if (!t || t.length > 40 || /[?？]/.test(t)) return null;
  if (/\(\s*[কখগঘa-d]\s*\)/i.test(t)) return null;
  for (const s of SUBJECT_WORDS) {
    if (s.re.test(t)) {
      // a heading is the subject name plus at most a few short words / marks
      const rest = t.replace(s.re, '').replace(/[^\p{L}]/gu, '');
      if (rest.length <= 14) return s.key;
    }
  }
  return null;
}

function unionBox(a, b) {
  if (!a) return b ? { ...b } : null;
  if (!b) return a;
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

export function parseQuestions(lines) {
  const questions = [];
  const key = {};
  const notes = [];
  let cur = null;
  let section = null;
  let inKey = false;
  let lastNum = 0;

  const close = () => { if (cur) { questions.push(cur); cur = null; } };

  for (const line of lines) {
    const raw = (line.text || '').replace(/\s+$/, '');
    if (!raw.trim()) continue;
    const ascii = toAsciiDigits(raw);

    // Answer key block
    if (KEY_HEADING.test(raw.trim()) && raw.trim().length < 40) { close(); inKey = true; continue; }
    const pairs = [...ascii.matchAll(KEY_PAIR)];
    if (inKey || pairs.length >= 4) {
      if (pairs.length) {
        for (const p of pairs) key[parseInt(p[1], 10)] = ALL_LETTERS[p[2]];
        if (!inKey && pairs.length >= 4) { close(); inKey = true; }
        continue;
      }
      if (inKey) continue;
    }

    const head = isHeading(raw);
    if (head && (!cur || splitOptions(cur.text).found >= 4)) {
      close();
      section = head;
      continue;
    }

    let m = ascii.match(Q_START);
    if (!m) m = raw.match(Q_START_LOOSE);
    if (m) {
      const n = repairNumber(m[1], lastNum + 1);
      const plausible = n != null && n > 0 && (lastNum === 0 ? n <= 200 : ((n > lastNum && n <= lastNum + 5) || n === 1));
      if (plausible) {
        close();
        // keep original (Bangla) text after the number
        const idx = raw.length - m[2].length;
        cur = { number: n, text: raw.slice(idx), section, page: line.page ?? 0, bbox: line.bbox ? { ...line.bbox } : null };
        lastNum = n;
        continue;
      }
    }
    if (cur) {
      // a line printed above where this question starts (page title, header) is not part of it
      if (line.bbox && cur.bbox && (line.page ?? 0) === cur.page && line.bbox.y1 < cur.bbox.y0) { notes.push(raw); continue; }
      cur.text += '\n' + raw;
      if (line.bbox && (line.page ?? 0) === cur.page) cur.bbox = unionBox(cur.bbox, line.bbox);
    } else {
      notes.push(raw);
    }
  }
  close();

  let style = null;
  const out = questions.map(q => {
    let text = q.text;
    let answer = null;
    const am = text.match(INLINE_ANSWER);
    if (am) {
      // only trust it if it comes after the options start
      const sp0 = splitOptions(text);
      if (sp0.found >= 2 && text.indexOf(am[0]) > text.length * 0.3) {
        answer = ALL_LETTERS[am[1]];
        text = text.replace(am[0], ' ');
      }
    }
    const sp = splitOptions(text);
    if (sp.style && !style) style = sp.style;
    if (answer == null && key[q.number] != null) answer = key[q.number];
    const warnings = [];
    if (sp.found < 4) warnings.push(`only ${sp.found} options found`);
    if (!sp.body) warnings.push('question text missing');
    if (answer == null) warnings.push('no answer');
    return {
      number: q.number, section: q.section, body: sp.body, options: sp.options,
      answer, page: q.page, bbox: q.bbox, warnings,
    };
  });

  // Fill answers from a key at the end of the paper
  for (const q of out) {
    if (q.answer == null && key[q.number] != null) {
      q.answer = key[q.number];
      q.warnings = q.warnings.filter(w => w !== 'no answer');
    }
  }
  return { questions: out, keyFound: Object.keys(key).length, notes, style };
}

// Give each question a section by position when the paper has no headings.
// sections = [{key, count, group}], chosen in paper order.
export function assignByCount(questions, sections) {
  const sorted = [...questions].sort((a, b) => a.number - b.number);
  let i = 0;
  for (const s of sections) {
    for (let k = 0; k < s.count && i < sorted.length; k++, i++) sorted[i].section = s.key;
  }
  const last = sections[sections.length - 1];
  for (; i < sorted.length; i++) sorted[i].section = last ? last.key : null;
  return questions;
}

// Group raw text items (from a PDF text layer) into lines.
// items = [{str, x, y, w, h, eol}] in page order, y measured from the top.
export function itemsToLines(items, page) {
  const lines = [];
  let cur = null;
  for (const it of items) {
    if (!it.str && !it.eol) continue;
    const sameLine = cur && Math.abs(it.y - cur.y) <= Math.max(3, Math.min(it.h, cur.h) * 0.5) && it.x >= cur.bbox.x0 - 2;
    if (!cur || !sameLine) {
      if (cur) lines.push(cur);
      cur = { text: it.str, y: it.y, h: it.h || 10, page, bbox: { x0: it.x, y0: it.y - (it.h || 10), x1: it.x + it.w, y1: it.y + 2 } };
    } else {
      const gap = it.x - cur.bbox.x1;
      cur.text += (gap > (it.h || 10) * 0.25 && !/\s$/.test(cur.text) && !/^\s/.test(it.str) ? ' ' : '') + it.str;
      cur.bbox.x1 = Math.max(cur.bbox.x1, it.x + it.w);
      cur.bbox.y0 = Math.min(cur.bbox.y0, it.y - (it.h || 10));
    }
    if (it.eol) { lines.push(cur); cur = null; }
  }
  if (cur) lines.push(cur);
  return lines.filter(l => l.text.trim());
}

// True when text pulled from a PDF looks like an old Bijoy/Sutonny font
// (Bangla shown as Latin symbols), so the page should be read by OCR instead.
export function looksGarbled(text) {
  if (!text || text.replace(/\s/g, '').length < 40) return true;
  const chars = [...text.replace(/\s/g, '')];
  const odd = chars.filter(c => /[\u00A0-\u00FF\u0192\u02C6\u02DC\u2018-\u203A]/.test(c)).length;
  return odd / chars.length > 0.04;
}
