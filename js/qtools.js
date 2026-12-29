// Small tools shared by the exam, practice, result and admin pages:
// the question palette (jump to a question, flag it for later), "report this question", and the chapter heatmap.
// Flags live in this tab only (sessionStorage) and never touch an answer: an answer, once given, stays as it is.
import { sb, h, $$, icon, sheet, toast, errText, bnNum, lang } from './common.js';
import { CHAPTERS, CHAPTER_NAME } from './syllabus.js';

const siteEn = () => lang() === 'en';
export const T = (bn, en, isEn = siteEn()) => (isEn ? en : bn);

const loadSet = k => { try { return new Set(JSON.parse(sessionStorage.getItem(k) || '[]')); } catch { return new Set(); } };
const keepSet = (k, s) => { try { sessionStorage.setItem(k, JSON.stringify([...s])); } catch { /* private mode */ } };

// ---------------------------------------------------------------- question palette
// key: where the flags of this paper are kept. list(): [{ id, n, sec, secName, done }] in paper order.
// jump(id): bring that question into view. Returns the head button, the wide-screen side panel, a flag button per question, refresh().
export function makePalette({ key, list, jump, en = siteEn(), num = bnNum }) {
  const flags = loadSet(key), flagBtns = new Map();
  const t = (bn, e) => T(bn, e, en);
  let filter = 'all', sheetGrid = null, sheetSeg = null;

  const count = h('span', { class: 'pal-n', hidden: true });
  const button = h('button', { class: 'btn ghost pal-btn', type: 'button', 'aria-label': t('প্রশ্ন তালিকা', 'Question list'), title: t('প্রশ্ন তালিকা', 'Question list'), onclick: () => open() }, icon('nums'), count);
  const sideGrid = h('div', { class: 'pal-grid' });
  const side = h('aside', { class: 'pal-side', 'aria-label': t('প্রশ্ন তালিকা', 'Question list') }, sideGrid);

  const kind = q => (flags.has(String(q.id)) ? 'flag' : q.done ? 'done' : 'left');
  function cells(box, onPick) {
    const items = list(), shown = items.filter(q => filter === 'all' || (filter === 'flag' ? flags.has(String(q.id)) : !q.done));
    const secs = [...new Set(items.map(q => q.sec))];
    const out = [];
    for (const s of secs) {
      const mine = shown.filter(q => q.sec === s);
      if (!mine.length) continue;
      if (secs.length > 1) out.push(h('div', { class: 'pal-sec' }, items.find(q => q.sec === s).secName || ''));
      out.push(h('div', { class: 'pal-cells' }, ...mine.map(q => h('button', { type: 'button', class: `pal-cell ${kind(q)}${q.done && flags.has(String(q.id)) ? ' done' : ''}`,
        'aria-label': `${num(q.n)}`, onclick: () => onPick(q.id) }, num(q.n)))));
    }
    if (!out.length) out.push(h('div', { class: 'small muted pal-none' }, '—'));
    box.replaceChildren(...out);
  }
  const segButtons = () => {
    const items = list(), nf = items.filter(q => flags.has(String(q.id))).length, nl = items.filter(q => !q.done).length;
    return [['all', t('সব', 'All'), items.length, ''], ['flag', t('চিহ্নিত', 'Flagged'), nf, 'flag'], ['left', t('বাকি', 'Left'), nl, 'left']].map(([k, label, n, dot]) =>
      h('button', { type: 'button', class: filter === k ? 'on' : '', onclick: () => { filter = k; paintSheet(); } }, dot ? h('i', { class: `pal-dot ${dot}` }) : null, `${label} ${num(n)}`));
  };
  function paintSheet() {
    if (!sheetGrid) return;
    sheetSeg.replaceChildren(...segButtons());
    cells(sheetGrid, id => { close?.(); jump(id); });
  }
  let close = null;
  function open() {
    sheetSeg = h('div', { class: 'seg pal-seg' }); sheetGrid = h('div', { class: 'pal-grid' });
    close = sheet(h('div', { class: 'pal-sheet' }, h('h3', {}, t('প্রশ্ন তালিকা', 'Questions')), sheetSeg, sheetGrid),
      { onClose: () => { sheetGrid = null; sheetSeg = null; close = null; } });
    paintSheet();
  }

  function flagBtn(id) {
    id = String(id);
    const b = h('button', { type: 'button', class: 'qflag', 'aria-label': t('পরে দেখব', 'Flag for review'), title: t('পরে দেখব', 'Flag for review'),
      onclick: ev => { ev.stopPropagation(); flags.has(id) ? flags.delete(id) : flags.add(id); keepSet(key, flags); refresh(); } }, icon('flag'));
    flagBtns.set(id, b);
    return b;
  }
  function refresh() {
    for (const [id, b] of flagBtns) { const on = flags.has(id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    count.textContent = num(flags.size); count.hidden = !flags.size;
    const saved = filter; filter = 'all'; cells(sideGrid, jump); filter = saved;
    paintSheet();
  }
  return { button, side, flagBtn, refresh };
}

// Scroll to a question card; if a subject tab hides it, show all first.
export function showCard(el) {
  if (!el) return;
  if (el.classList.contains('hidden')) $$('.tabs .tab')[0]?.click();
  el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  el.classList.remove('pal-hit'); void el.offsetWidth; el.classList.add('pal-hit');
  setTimeout(() => el.classList.remove('pal-hit'), 1400);
}

// ---------------------------------------------------------------- report this question
const SENT = 'qrep_sent';
const REASONS = [['key', 'উত্তর ভুল', 'Wrong answer'], ['typo', 'প্রশ্নে ভুল', 'Wrong question / typo'], ['figure', 'চিত্র নেই', 'Figure missing'], ['other', 'অন্য', 'Other']];

// source: 'bank' (a question bank question) or 'exam' (an exam's own question).
export function reportButton(source, id, { en = siteEn() } = {}) {
  const t = (bn, e) => T(bn, e, en), tag = `${source}:${id}`;
  const b = h('button', { type: 'button', class: 'qrep-btn', onclick: () => reportSheet(source, id, en, () => mark()) }, icon('alert'), h('span', {}, t('ভুল জানান', 'Report')));
  const mark = () => { b.classList.add('sent'); b.lastChild.textContent = t('জানানো হয়েছে', 'Reported'); };
  if (loadSet(SENT).has(tag)) mark();
  return b;
}

function reportSheet(source, id, en, done) {
  const t = (bn, e) => T(bn, e, en);
  let reason = null;
  const note = h('input', { type: 'text', maxlength: 200, placeholder: t('সংক্ষেপে লিখুন (ঐচ্ছিক)', 'Short note (optional)'), autocomplete: 'off' });
  const send = h('button', { class: 'btn', disabled: true, onclick: async () => {
    send.disabled = true;
    const { error } = await sb.rpc('ex_qreport_send', { p_source: source, p_question: id, p_reason: reason, p_note: note.value.trim() || null });
    if (error) { send.disabled = false; toast(errText(error), 'bad'); return; }
    const s = loadSet(SENT); s.add(`${source}:${id}`); keepSet(SENT, s);
    close(); done(); toast(t('ধন্যবাদ, জানানো হয়েছে', 'Thanks, reported'), 'good');
  } }, t('পাঠান', 'Send'));
  const chips = h('div', { class: 'chips' }, ...REASONS.map(([k, bn, e]) => h('button', { type: 'button', class: 'chip', onclick: ev => {
    reason = k; chips.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === ev.currentTarget)); send.disabled = false;
  } }, t(bn, e))));
  const close = sheet(h('div', { class: 'stack' }, h('h3', {}, t('প্রশ্নে ভুল জানান', 'Report this question')), chips, note,
    h('div', { class: 'actions' }, h('button', { class: 'btn ghost', onclick: () => close() }, t('ফিরে যান', 'Back')), send)));
}
export const reasonName = (k, en = siteEn()) => { const r = REASONS.find(x => x[0] === k); return r ? T(r[1], r[2], en) : k; };

// ---------------------------------------------------------------- chapter heatmap
// counts: { chapter code: number of questions }. A darker cell: the chapter comes up more often.
const PAPER = { 1: ['১ম পত্র', '1st paper'], 2: ['২য় পত্র', '2nd paper'] };
export function chapterHeat(subject, counts, { en = siteEn(), num = bnNum, onPick } = {}) {
  const t = (bn, e) => T(bn, e, en);
  const list = CHAPTERS[subject] || [], max = Math.max(1, ...list.map(([c]) => counts[c] || 0));
  const papers = [...new Set(list.map(([c]) => c.split('-')[0]))];
  const rows = papers.map(p => {
    const mine = list.filter(([c]) => c.split('-')[0] === p), label = PAPER[p.slice(1)];
    return h('div', { class: 'heat-row' }, papers.length > 1 && label ? h('span', { class: 'heat-lab small muted' }, t(...label)) : null,
      h('div', { class: 'heat-cells' }, ...mine.map(([c, name]) => {
        const n = counts[c] || 0, lv = n ? Math.max(1, Math.ceil(n / max * 4)) : 0;
        return h('button', { type: 'button', class: `heat-cell h${lv}`, title: `${name}: ${num(n)}`, 'aria-label': `${name}: ${num(n)}`, disabled: !n || !onPick,
          onclick: () => onPick?.(c) }, h('b', {}, num(c.split('-')[1])), h('span', {}, num(n)));
      })));
  });
  return h('div', { class: 'card heat' }, h('div', { class: 'heat-h' }, h('b', {}, t('অধ্যায় হিটম্যাপ', 'Chapter heatmap')),
    h('span', { class: 'heat-key' }, ...[1, 2, 3, 4].map(l => h('i', { class: `h${l}` })))), ...rows);
}
export const chapterName = c => CHAPTER_NAME[c] || c || '';

// Chapter counts of the whole bank from the database (past papers only). Null if the function isn't there yet.
let heatP = null;
export function bankChapterCounts() {
  return (heatP ||= sb.rpc('ex_bank_chapter_counts', { p_past_only: true }).then(({ data, error }) => {
    if (error || !Array.isArray(data)) { heatP = null; return null; }
    const out = {};
    for (const r of data) (out[r.subject] ||= {})[r.chapter] = r.n;
    return out;
  }, () => { heatP = null; return null; }));
}
