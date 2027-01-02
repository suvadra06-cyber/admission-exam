// Practice: past papers by university and session, quick tests, exams of the student's own mix, AI papers and retests of mistakes.
// Needs a sign-in. A finished test is saved to the account (ex_practice_save), which feeds progress, mistakes and the leaderboard.
import { mathEl } from './math.js';
import { $, $$, h, sb, configured, getUser, getProfile, renderTopbar, signIn, googleIcon, toast, errText, labelsFor, bnNum, fmtMarks, enterExam, ask, sheet, etaClock, icon, qparam, isExaminer, startChoice, kindTabs, peerSheet, avatarEl, pageFailed, PREVIEW, onSwipe, track as trackUse } from './common.js';
import { pdfButton, printSpec } from './pdf.js';
import { callHelper } from './aihelper.js';
import { bankSets, bankQuestions, setQuestions, questionsByIds, seenMap, inEnglish } from './bank.js';
import { lang as siteLang } from './lang.js';
import { SUBJECTS, SUBJECTS_EN, SUBJECT_ORDER, CHAPTERS, CHAPTER_NAME, UNIS, LEVELS, TRACKS } from './syllabus.js';
import { trackSwitches } from './guard.js';
import { makePalette, showCard, reportButton, chapterHeat, bankChapterCounts } from './qtools.js';
import { duo } from './duo.js';
// New look: the question bank has its own page and tab (papers.html); Practice keeps only the ways to practise
const BANK = PREVIEW ? 'papers.html' : 'practice.html#bank';
const onPapers = /papers(\.html)?$/.test(location.pathname);

const app = $('#app');
const CUR = 'practice_cur', CUR_A = 'practice_cur_a', UNSENT = 'practice_unsent';
let user = null, profile = null, sets = [], seen = new Map();
let test = null, timerId = null, turn = 0, pal = null;

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
// the paper language starts in English (English Version first); a switch on a paper changes it from there
const pref = { lang: siteLang(), opt: 'math', n: 25, size: 50, level: 'moderate', aiN: 15, uni: '', chS: '', chN: 20, ...load('practice_pref2', {}) };
const keep = () => save('practice_pref2', pref);
// English Version first: everyone starts on the English paper once; after that their own pick stays.
if (!load('practice_en_first', false)) { pref.lang = 'en'; save('practice_pref2', pref); save('practice_en_first', true); }
const put = (...xs) => app.append(...xs.flat().filter(Boolean));
const setOf = id => sets.find(s => s.id === id);
// A paper can have an English twin: the same set id with "-en" at the end. The two show as one card with a language switch.
const twinOf = s => sets.find(x => x.id === `${s.id}-en`);
const isTwin = s => s.id.endsWith('-en') && sets.some(x => `${x.id}-en` === s.id);
// Two start buttons where a paper has an English twin: English Version first, Bangla Version beside it (no language switch).
const bothStarts = (bn, en, go, cls = 'small') => [startChoice(en
  ? [{ label: 'ইংরেজি ভার্সন', run: () => go(en) }, { label: 'বাংলা ভার্সন', run: () => go(bn) }]
  : [{ run: () => go(bn) }], { cls, label: 'পরীক্ষা দিন' })];
const setsOf = uni => sets.filter(s => !isTwin(s) && (s.uni === uni || s.pattern?.also?.includes(uni)));
// Past papers a student sees in the list: complete ones only. An incomplete paper (pattern.hide) stays in the bank for practice and model tests.
const papersOf = uni => setsOf(uni).filter(s => !s.pattern?.hide);
// The language of the paper on screen: its questions, numbers, buttons and result.
let lang = 'bn';
// the app's own words follow the language picked in the menu, never the paper's version
const tr = (bn, en) => (siteLang() === 'en' ? en : bn);
const num = n => (siteLang() === 'en' ? String(n) : bnNum(n));
const subj = s => (siteLang() === 'en' ? SUBJECTS_EN : SUBJECTS)[s];

function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
// Random, but a question comes back only after the rest of the pool has been seen: new ones first, then the ones seen longest ago.
function draw(pool, n) {
  const fresh = shuffle(pool.filter(q => !seen.has(q.id)));
  if (fresh.length >= n) return fresh.slice(0, n);
  const old = shuffle(pool.filter(q => seen.has(q.id))).sort((a, b) => (seen.get(a.id).at < seen.get(b.id).at ? -1 : 1));
  return shuffle([...fresh, ...old.slice(0, n - fresh.length)]);
}
const subjectsOf = u => SUBJECT_ORDER.filter(s => u.subj[s] && (!u.pick || !u.pick.includes(s) || s === pref.opt));

// Share n questions among subjects by the test's weights, never more than a subject has.
function allocate(weights, avail, n) {
  const keys = Object.keys(weights).filter(k => avail[k] > 0), out = Object.fromEntries(keys.map(k => [k, 0]));
  let left = Math.min(n, keys.reduce((t, k) => t + avail[k], 0));
  while (left-- > 0) { const k = keys.filter(x => out[x] < avail[x]).sort((a, b) => out[a] / weights[a] - out[b] / weights[b])[0]; out[k]++; }
  return out;
}
const ruleOf = (u, n, own) => ({ mark: own?.mark ?? u.mark, neg: own?.neg ?? u.neg, min: Math.max(5, Math.ceil(own?.min && own?.of ? n * own.min / own.of : n * u.min / u.of)) });
const chips = (items, value, pick) => { const el = h('div', { class: 'chips' }, ...items.map(([v, t]) => h('button', { class: `chip${v === value ? ' on' : ''}`, onclick: ev => { el.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === ev.currentTarget)); pick(v); } }, t))); return el; };
const head = (title, back, to = 'অনুশীলন') => h('div', { class: 'pr-head' }, back ? h('a', { class: 'backlink', href: back }, icon('back'), h('span', {}, to)) : null, h('h1', { class: 'pr-title' }, title));

// ---------------------------------------------------------------- first screen: ways to practise, then the question bank by university
function renderHome() {
  turn++;
  app.replaceChildren();
  if (PREVIEW && onPapers) return renderPapers();
  // new look: small solid colour icons, and the question bank lives on its own page instead of under Practice
  const way = (cls, href, ic, t, c) => h('a', { class: PREVIEW ? `tile pk ${c}` : `tile ${cls}`, href }, h('span', { class: 'ti' }, icon(ic)), h('b', {}, t));
  put(head('অনুশীলন'), h('a', { class: PREVIEW ? 'card mt-hero pk c-purple' : 'card mt-hero', href: 'practice.html?mode=model' }, h('span', { class: 'ti' }, icon('spark')),
    h('span', { class: 'grow' }, h('b', {}, 'Disha AI স্পেশাল মডেল টেস্ট')), icon('play')),
  h('div', { class: 'tiles' }, way('v', 'practice.html?mode=quick', 'bolt', 'দ্রুত পরীক্ষা', 'c-purple'), way('m', 'practice.html?mode=chapter', 'list', 'অধ্যায়ভিত্তিক পরীক্ষা', 'c-teal'),
    way('s', 'practice.html?mode=custom', 'sliders', 'নিজের মতো পরীক্ষা', 'c-blue'), way('p', 'practice.html?mode=ai', 'spark', 'Disha AI প্রশ্নপত্র', 'c-pink'),
    way('m', 'practice.html?mode=mistakes', 'notebook', 'ভুলের খাতা', 'c-amber'), way('s', 'doubt.html', 'help', 'প্রশ্ন জিজ্ঞাসা', 'c-teal')),
  trackStrip(), PREVIEW ? h('a', { class: 'card bank-link pk c-amber', href: 'papers.html' }, h('span', { class: 'ti' }, icon('bank')),
    h('span', { class: 'grow' }, h('b', {}, 'প্রশ্নব্যাংক'), h('small', { class: 'muted' }, 'বিগত বছরের প্রশ্নপত্র, আলাদা পেজে')), icon('next')) : bankSection());
  if (location.hash === '#bank') requestAnimationFrame(() => $('#bank')?.scrollIntoView({ block: 'start' }));
}

// New look, Practice tab: only the ways to practise, each with its own colour and picture
function renderPractice() {
  const way = (cls, href, ic, t, d) => h('a', { class: `place ${cls}`, href }, h('span', { class: 'pi' }, duo(ic)), h('b', {}, t), h('small', {}, d));
  put(head('অনুশীলন'), h('p', { class: 'page-lead' }, 'নিজের মতো করে প্রশ্ন সমাধান। বিগত বছরের প্রশ্নপত্র আছে ', h('a', { href: 'papers.html' }, 'প্রশ্নব্যাংকে'), '।'),
    h('div', { class: 'places' },
      way('c-purple', 'practice.html?mode=quick', 'bolt', 'দ্রুত পরীক্ষা', 'কয়েকটি প্রশ্নে ঝটপট যাচাই'),
      way('c-teal', 'practice.html?mode=chapter', 'chapter', 'অধ্যায়ভিত্তিক', 'একটি অধ্যায় বেছে পরীক্ষা'),
      way('c-amber', 'practice.html?mode=custom', 'sliders', 'নিজের মতো', 'বিষয়, অধ্যায়, সংখ্যা আপনার'),
      way('c-blue', 'practice.html?mode=model', 'spark', 'স্পেশাল মডেল টেস্ট', 'Disha AI আপনার জন্য সাজায়'),
      way('c-purple', 'practice.html?mode=ai', 'paper', 'Disha AI প্রশ্নপত্র', 'নতুন প্রশ্নে পূর্ণ পেপার'),
      way('c-pink', 'practice.html?mode=mistakes', 'notebook', 'ভুলের খাতা', 'ভুল ও বাদ দেওয়া প্রশ্ন আবার')),
    trackStrip());
}
// New look, Question Bank tab: past papers by university, then session
function renderPapers() {
  put(head('প্রশ্নব্যাংক'), bankSection(true));
}

// The question bank: a tab for each university, then its papers by session. Each paper: view the questions, sit it as an exam, or the ⋮ menu (PDFs, share).
const rank = k => ({ agri: 0, jnu: 1 }[k] ?? 2);
function bankSection(bare = false) {
  const keys = Object.keys(UNIS).filter(k => papersOf(k).length).sort((a, b) => rank(a) - rank(b));   // Krishi first (its exam is next), then JnU, whose 2026-27 exam is over
  if (!keys.length) return h('div', { class: 'empty' }, h('p', {}, 'প্রশ্নব্যাংকে এখনো কোনো প্রশ্নপত্র নেই।'));
  if (!keys.includes(pref.uni)) pref.uni = ['agri', 'jnu'].find(k => keys.includes(k)) || keys[0];
  const box = h('div', { class: 'bank-list', role: 'tabpanel' });
  const tabs = h('div', { class: 'uni-tabs', role: 'tablist', 'aria-label': 'বিশ্ববিদ্যালয়' }, ...keys.map(k => h('button', { class: `uni-tab${k === pref.uni ? ' on' : ''}`, role: 'tab', 'aria-selected': String(k === pref.uni), onclick: ev => {
    tabs.querySelectorAll('.uni-tab').forEach(b => { const on = b === ev.currentTarget; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    ev.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    pref.uni = k; keep(); fillSets(k, box);
  } }, h('b', {}, UNIS[k].short), h('span', { class: 'n' }, bnNum(papersOf(k).length)))));
  fillSets(pref.uni, box);
  // swipe the papers sideways to move to the next or the previous university
  const go = d => { const i = keys.indexOf(pref.uni) + d; if (i >= 0 && i < keys.length) tabs.children[i].click(); };
  onSwipe(box, () => go(1), () => go(-1));
  return h('section', { id: 'bank', class: `bank-sec${bare ? ' bare' : ''}` }, bare ? null : h('div', { class: 'sec-h' }, h('h2', {}, 'প্রশ্নব্যাংক'), h('a', { class: 'small', href: `practice.html?uni=${pref.uni}` }, 'বিস্তারিত')), tabs, box);
}
async function fillSets(key, box) {
  const mine = ++turn, list = papersOf(key), u = UNIS[key];
  box.replaceChildren(h('div', { class: 'uni-line' }, h('b', {}, u.name), factsOf(u)), h('div', { class: 'center' }, h('span', { class: 'spin' })));
  const qs = await setQuestions(list).catch(e => { toast(errText(e), 'bad'); return []; });
  if (mine !== turn) return;
  box.lastChild.replaceWith(h('div', { class: 'list fade-in' }, ...sessions(list, qs, key)));
  const sec = box.closest('.bank-sec')?.querySelector('.sec-h a'); if (sec) sec.href = `practice.html?uni=${key}`;
}
// papers grouped by session, newest first; practice sets without a year come first
function sessions(list, qs, key) {
  // new look: real past papers first, newest session on top; model tests and practice sets after them
  const years = [...new Set(list.map(s => s.year || 0))].sort((a, b) => PREVIEW ? (b || -1) - (a || -1) : (b || 9999) - (a || 9999));
  return years.map(y => h('section', { class: 'session' }, h('h3', { class: 'session-h' }, y ? `${bnNum(y)}-${bnNum(String(y + 1).slice(2))} সেশন` : PREVIEW ? 'মডেল টেস্ট ও প্রস্তুতি সেট' : 'প্রস্তুতি সেট'),
    ...list.filter(s => (s.year || 0) === y).sort((a, b) => a.label.localeCompare(b.label)).map(s => setCard(s, qs.filter(q => q.set === s.id), key))));
}
// How many questions a student answers in this paper: with optional subjects, only the ones they pick, as in the real test.
function answerCount(s, mcq) {
  const p = s.pattern;
  if (!p?.choose) return mcq.length;
  const n = {}; mcq.forEach(q => { n[q.s] = (n[q.s] || 0) + 1; });
  const opts = p.groups ? p.groups.map(g => Math.max(...g.map(k => n[k] || 0))) : p.from.map(k => n[k] || 0);
  return (p.must || []).reduce((t, k) => t + (n[k] || 0), 0) + opts.sort((a, b) => b - a).slice(0, p.choose).reduce((t, x) => t + x, 0);
}
function setCard(s, own, key) {
  const mcq = own.filter(q => !q.w && q.a != null), wr = own.filter(q => q.w), done = mcq.filter(q => seen.has(q.id)).length;
  const en = twinOf(s), pick = () => en || s;   // view, PDFs and share open the English Version when there is one
  return h('div', { class: 'card pr-set' },
    h('div', { class: 'grow' }, h('b', {}, s.label), s.ai ? h('span', { class: 'badge ai' }, 'Disha AI') : null,
      h('div', { class: 'small muted' }, [mcq.length ? `${bnNum(answerCount(s, mcq))}টি MCQ` : '', wr.length ? `${bnNum(wr.length)}টি লিখিত` : '', done ? `দেখা হয়েছে ${bnNum(done)}টি` : ''].filter(Boolean).join(' · ')),
      en ? h('span', { class: 'badge gray' }, 'ইংরেজি + বাংলা') : null),
    h('div', { class: 'set-acts' },
      mcq.length ? h('button', { class: 'btn small ghost', onclick: () => { location.href = `practice.html?view=${encodeURIComponent(pick().id)}`; } }, icon('eye'), h('span', {}, 'প্রশ্ন দেখুন')) : null,
      ...(mcq.length ? bothStarts(s, en, t => startSet(t, key)) : []),
      !mcq.length && wr.length ? h('button', { class: 'btn small', onclick: () => openWritten(s, pick(), wr) }, icon('pen'), h('span', {}, 'লিখিত প্রশ্ন')) : null,
      h('button', { class: 'btn small ghost icon-only', 'aria-label': 'আরও বিকল্প', title: 'আরও বিকল্প', onclick: () => setMenu(pick(), key, mcq.length > 0, wr.length ? () => openWritten(s, pick(), wr) : null) }, icon('dots'))));
}
async function openWritten(s, t, wr) {
  const list = t === s ? wr : (await setQuestions([t]).catch(e => { toast(errText(e), 'bad'); return []; })).filter(q => q.w);
  renderWritten(t, list.length ? list : wr, t !== s && list.length > 0);
}
// the ⋮ menu of a paper
function setMenu(t, key, hasMcq, written) {
  const item = (ic, text, fn) => h('button', { class: 'sheet-item', 'data-close': '', onclick: fn }, icon(ic), h('span', {}, text));
  sheet(h('div', { class: 'menu-sheet' }, h('div', { class: 'sheet-title' }, h('b', {}, t.label), h('span', { class: 'small muted' }, UNIS[key]?.short || '')),
    hasMcq ? item('eye', 'প্রশ্ন দেখুন', () => { location.href = `practice.html?view=${encodeURIComponent(t.id)}`; }) : null,
    hasMcq ? item('download', 'প্রশ্নপত্র ডাউনলোড (PDF)', () => paperPdf(t, false)) : null,
    hasMcq ? item('key', 'উত্তর ও ব্যাখ্যাসহ ডাউনলোড (PDF)', () => paperPdf(t, true)) : null,
    written ? item('pen', 'লিখিত প্রশ্ন', written) : null,
    hasMcq ? item('share', 'লিংক শেয়ার করুন', () => shareSet(t)) : null));
}
// A paper as a PDF, with or without the answers. It opens the print dialog, where "Save as PDF" keeps it.
async function paperPdf(t, withKey) {
  toast('PDF তৈরি হচ্ছে…');
  try {
    const qs = (await setQuestions([t])).filter(q => !q.w && q.a != null), en = paperLang(t) === 'en';
    const subs = SUBJECT_ORDER.filter(x => qs.some(q => q.s === x)), order = subs.length ? subs.flatMap(x => qs.filter(q => q.s === x)) : qs;
    const no = new Map(order.map((q, i) => [q.id, i + 1]));
    await printSpec({ title: withKey ? `${t.label} (${en ? 'with answers' : 'উত্তরসহ'})` : t.label, lang: en ? 'en' : 'bn', keyHidden: !withKey,
      inst: withKey ? (en ? '✓ right answer · explanation under each question' : '✓ সঠিক উত্তর · প্রতিটি প্রশ্নের নিচে ব্যাখ্যা') : (en ? 'Question paper' : 'প্রশ্নপত্র'),
      groups: subs.length ? subs.map(x => ({ name: (en ? SUBJECTS_EN : SUBJECTS)[x], qs: qs.filter(q => q.s === x) })) : [{ name: '', qs }],
      item: q => ({ n: no.get(q.id), body: q.q, img: q.img, opts: q.o.slice(0, optCount(q)), correct: q.a, x: q.x }) });
  } catch (e) { toast(errText(e), 'bad'); }
}
const paperLang = t => (t.pattern?.lang === 'en' || t.id.endsWith('-en') ? 'en' : 'bn');

// One paper's questions to read: the options, and the answer with its explanation behind a tap.
async function renderView(id) {
  const t = setOf(id);
  if (!t) { put(h('div', { class: 'card warn' }, 'প্রশ্নপত্রটি পাওয়া যায়নি।'), h('a', { class: 'btn ghost', href: BANK }, 'প্রশ্নব্যাংকে ফিরুন')); return; }
  const base = isTwin(t) ? setOf(t.id.slice(0, -3)) : t;
  const key = UNIS[base.uni] ? base.uni : (base.pattern?.also || []).find(k => UNIS[k]) || 'jnu';
  lang = paperLang(t);
  const mine = ++turn;
  app.replaceChildren();
  put(head(t.label, `practice.html?uni=${key}`, UNIS[key].short));
  const wait = h('div', { class: 'center' }, h('span', { class: 'spin' })); put(wait);
  const qs = (await setQuestions([t]).catch(e => { toast(errText(e), 'bad'); return []; })).filter(q => !q.w && q.a != null);
  if (mine !== turn) return;
  wait.remove();
  const subs = SUBJECT_ORDER.filter(x => qs.some(q => q.s === x)), order = subs.length ? subs.flatMap(x => qs.filter(q => q.s === x)) : qs;
  let open = false;
  const toggle = h('button', { class: 'btn small ghost', onclick: () => { open = !open; $$('.view-q details').forEach(d => { d.open = open; }); toggle.lastChild.textContent = open ? tr('উত্তর লুকান', 'Hide answers') : tr('সব উত্তর দেখুন', 'Show all answers'); } },
    icon('key'), h('span', {}, tr('সব উত্তর দেখুন', 'Show all answers')));
  put(h('div', { class: 'view-bar' }, h('span', { class: 'small muted' }, `${num(order.length)}${tr('টি প্রশ্ন', ' questions')}`),
    h('div', { class: 'row' }, toggle, h('button', { class: 'btn small', onclick: () => startSet(t, key) }, icon('play'), h('span', {}, tr('পরীক্ষা দিন', 'Take exam'))),
      h('button', { class: 'btn small ghost icon-only', 'aria-label': 'আরও বিকল্প', onclick: () => setMenu(t, key, true, null) }, icon('dots')))));
  let last = '';
  order.forEach((q, i) => {
    if (q.s !== last) { last = q.s; put(h('h3', { class: 'sec-title' }, subj(q.s))); }
    const L = labelsFor(lang);
    put(h('div', { class: 'qcard view-q' }, h('div', { class: 'qtop' }, h('span', { class: 'qnum' }, `${num(i + 1)}.`), qText(q)),
      h('div', { class: 'opts view-opts' }, ...q.o.slice(0, optCount(q)).map((o, k) => h('div', { class: 'opt' }, h('span', { class: 'bubble' }, L[k]), mathEl('span', {}, o || '')))),
      h('details', { class: 'plain view-ans', ontoggle: ev => ev.target.closest('.qcard').classList.toggle('shown', ev.target.open) }, h('summary', {}, tr('উত্তর', 'Answer')),
        h('div', { class: 'ans-line' }, h('span', { class: 'bubble correct' }, L[q.a]), mathEl('span', {}, q.o[q.a] || '')),
        q.x ? mathEl('div', { class: 'small pr-sol' }, q.x) : null,
        reportable(q) ? h('div', { class: 'qfoot' }, h('span', {}), reportButton('bank', q.id, { en: reportEn() })) : null)));
  });
  put(h('div', { class: 'row after' }, h('button', { class: 'btn', onclick: () => startSet(t, key) }, icon('play'), h('span', {}, tr('এই প্রশ্নপত্রে পরীক্ষা দিন', 'Take this paper as an exam'))),
    h('a', { class: 'btn ghost', href: `practice.html?uni=${key}` }, icon('back'), h('span', {}, tr('প্রশ্নব্যাংকে ফিরুন', 'Back to the question bank')))));
  scrollTo(0, 0);
}

// বাংলা / English: an English test shows each question's English version (questions with no English version are left out)
// No language switch: every start offers the English Version first and the Bangla Version beside it.
const langStarts = (run, cls = '', label = 'পরীক্ষা দিন') => [startChoice([['en', 'ইংরেজি ভার্সন'], ['bn', 'বাংলা ভার্সন']]
  .map(([l, t]) => ({ label: t, run: b => { pref.lang = l; keep(); run(b); } })), { cls, label })];
// ---------------------------------------------------------------- chapter-wise exam: one chapter, its past questions, the most asked first
async function renderChapter() {
  const mine = ++turn;
  app.replaceChildren(); put(head('অধ্যায়ভিত্তিক পরীক্ষা', 'practice.html'));
  const wait = h('div', { class: 'center' }, h('span', { class: 'spin' })); put(wait);
  const [qs, past] = await Promise.all([bankQuestions('').catch(e => { toast(errText(e), 'bad'); return []; }), bankChapterCounts()]);
  if (mine !== turn) return;
  wait.remove();
  const subs = SUBJECT_ORDER.filter(x => qs.some(q => q.s === x && q.ch));
  if (!subs.length) { put(h('div', { class: 'empty' }, h('p', {}, 'এখনো অধ্যায় অনুযায়ী সাজানো প্রশ্ন নেই।'))); return; }
  if (!subs.includes(pref.chS)) pref.chS = subs[0];
  if (![10, 20, 30].includes(pref.chN)) pref.chN = 20;
  const list = h('div', { class: 'ch-list' }), heat = h('div', {});
  const fill = () => {
    const s = pref.chS, mine2 = qs.filter(q => q.s === s), counts = {};
    mine2.forEach(q => { counts[q.ch] = (counts[q.ch] || 0) + 1; });
    const rows = CHAPTERS[s].filter(([c]) => counts[c]);
    // how often each chapter comes in past papers (from the database; the questions on this phone if that isn't there)
    heat.replaceChildren(chapterHeat(s, past?.[s] || counts, { onPick: c => showCard(document.getElementById(`ch-${c}`)) }));
    list.replaceChildren(...rows.map(([c, name]) => h('div', { class: 'card ch-row', id: `ch-${c}` }, h('div', { class: 'grow' }, h('b', {}, name),
      h('div', { class: 'small muted' }, `${bnNum(counts[c])}টি প্রশ্ন`)),
      h('div', { class: 'set-acts' }, ...langStarts(() => startChapter(s, c, mine2.filter(q => q.ch === c)), 'small')))));
    if (!rows.length) list.replaceChildren(h('div', { class: 'empty' }, h('p', {}, 'এই বিষয়ে এখনো অধ্যায় অনুযায়ী প্রশ্ন নেই।')));
  };
  put(h('div', { class: 'card pr-panel' }, h('div', { class: 'small muted' }, 'বিষয়'), chips(subs.map(x => [x, SUBJECTS[x]]), pref.chS, v => { pref.chS = v; keep(); fill(); }),
    h('div', { class: 'small muted' }, 'প্রশ্নসংখ্যা'), chips([10, 20, 30].map(n => [n, `${bnNum(n)}টি`]), pref.chN, v => { pref.chN = v; keep(); })), heat, list);
  fill();
}
// the most asked questions first (one from each group of repeats), the rest at random
async function startChapter(s, c, pool) {
  const en = pref.lang === 'en';
  if (en) pool = (await inEnglish(pool).catch(e => { toast(errText(e), 'bad'); return []; })).filter(q => q.en);
  const byKey = new Map();
  shuffle([...pool]).forEach(q => { const k = q.key ?? q.id; if (!byKey.has(k) || seen.has(byKey.get(k).id)) byKey.set(k, q); });
  const uniq = [...byKey.values()], often = uniq.filter(q => q.rep > 1).sort((a, b) => b.rep - a.rep), rest = shuffle(uniq.filter(q => q.rep <= 1));
  const picked = [...often, ...rest].slice(0, pref.chN);
  if (!picked.length) { toast('এই অধ্যায়ে প্রশ্ন নেই', 'bad'); return; }
  startTest({ title: `${CHAPTER_NAME[c]}: ${en ? 'Chapter test' : 'অধ্যায়ভিত্তিক পরীক্ষা'}`, questions: shuffle(picked), kind: 'chapter', lang: en ? 'en' : 'bn', rule: { mark: 1, neg: 0.25, min: Math.max(5, Math.ceil(picked.length * 0.8)) } });
}

// ---------------------------------------------------------------- one university: its papers by session
async function renderUni(key) {
  const u = UNIS[key], list = papersOf(key), mine = ++turn;
  app.replaceChildren();
  put(head(u.name, BANK, 'প্রশ্নব্যাংক'), factsOf(u), h('div', { class: 'ways flat uni-ways' }, h('a', { class: 'way', href: `practice.html?mode=quick&uni=${key}` }, 'দ্রুত পরীক্ষা'),
    h('a', { class: 'way', href: `practice.html?mode=custom&uni=${key}` }, 'নিজের মতো পরীক্ষা'), h('a', { class: 'way', href: `practice.html?mode=ai&uni=${key}` }, 'Disha AI প্রশ্নপত্র'),
    h('a', { class: 'way', href: `practice.html?mode=model&uni=${key}` }, 'Disha AI স্পেশাল মডেল টেস্ট')));
  if (!list.length) { put(h('div', { class: 'empty' }, h('p', {}, 'শীঘ্রই আসছে'))); return; }
  const box = h('div', { class: 'list' }, h('div', { class: 'center' }, h('span', { class: 'spin' }))); put(box);
  const qs = await setQuestions(list);
  if (mine !== turn) return;
  box.replaceChildren(...sessions(list, qs, key));
}
const factsOf = u => h('div', { class: 'facts' }, u.session ? h('span', { class: 'badge' }, u.session) : null, h('span', { class: 'badge gray' }, `${bnNum(u.of)} প্রশ্ন`), h('span', { class: 'badge gray' }, `${bnNum(u.min)} মিনিট`),
  h('span', { class: 'badge gray' }, `সঠিকে +${bnNum(fmtMarks(u.mark))}`), h('span', { class: 'badge gray' }, u.neg ? `ভুলে −${bnNum(fmtMarks(u.neg))}` : 'ভুলে কাটা নেই'));
// A paper where the candidate answers only some subjects, as in the real exam: the fixed ones plus `choose` of `from` (at least one of `need`).
const names = ks => ks.map(k => SUBJECTS[k]).join(', ');
// `groups` (as in old JnU papers): one subject from each group, e.g. [['math','bio'], ['ban','eng']].
const ruleLine = p => `${names(p.must || [])} বাধ্যতামূলক; ${p.groups ? p.groups.map(g => `${g.map(k => SUBJECTS[k]).join(' বা ')} থেকে ১টি`).join(', ') : `${names(p.from)} থেকে ${bnNum(p.choose)}টি${p.need ? ` (${names(p.need)} থেকে অন্তত একটি)` : ''}`} · প্রতি প্রশ্নে ${bnNum(fmtMarks(p.mark))} · ${p.neg ? `ভুলে −${bnNum(fmtMarks(p.neg))}` : 'ভুলে কাটা নেই'} · ${bnNum(p.min)} মিনিট`;
function chooseSubjects(p) {
  return new Promise(ok => {
    const key = p.from.join(','), got = new Set((pref.pickSet?.[key] || []).filter(x => p.from.includes(x)).slice(0, p.choose));
    let answer = null;
    const groupOf = k => p.groups?.find(g => g.includes(k));
    if (p.groups) [...got].forEach(k => { if (!groupOf(k) || [...got].filter(x => groupOf(x) === groupOf(k)).length > 1) got.delete(k); });
    const valid = () => p.groups ? p.groups.every(g => g.filter(k => got.has(k)).length === 1)
      : got.size === p.choose && (!p.need || p.need.some(x => got.has(x)));
    const go = h('button', { class: 'btn', onclick: () => { answer = [...(p.must || []), ...got]; pref.pickSet = { ...(pref.pickSet || {}), [key]: [...got] }; keep(); close(); } }, 'শুরু');
    const paint = () => { go.disabled = !valid(); box.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', got.has(c.dataset.k))); };
    const box = h('div', { class: 'chips' }, ...p.from.map(k => h('button', { class: 'chip', dataset: { k }, onclick: () => {
      if (got.has(k)) got.delete(k);
      else if (p.groups) { groupOf(k)?.forEach(x => got.delete(x)); got.add(k); }
      else { if (got.size >= p.choose) got.delete([...got][0]); got.add(k); }
      paint();
    } }, SUBJECTS[k])));
    const close = sheet(h('div', {}, h('h3', {}, 'বিষয় বেছে নিন'),
      h('p', { class: 'muted' }, ruleLine(p)), box,
      h('div', { class: 'actions' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'ফিরে যান'), go)), { onClose: () => ok(answer) });
    paint();
  });
}
// Start a past paper (MCQ part). Used by the list and by a shared link.
async function startSet(t, key = t.uni) {
  let list = (await setQuestions([t]).catch(e => { toast(errText(e), 'bad'); return []; })).filter(q => !q.w && q.a != null);
  if (!list.length) return toast('এই প্রশ্নপত্রে MCQ নেই।', 'bad');
  if (t.pattern?.choose) { const chosen = await chooseSubjects(t.pattern); if (!chosen) return; list = list.filter(q => chosen.includes(q.s)); }
  startTest({ title: t.label, questions: list, uni: key, kind: 'set', set: t.id, lang: t.pattern?.lang, rule: ruleOf(UNIS[key] || UNIS[t.uni], list.length, t.pattern) });
}
// A link a student can send a friend; it opens this paper ready to start.
const setLink = s => `${location.origin}${location.pathname}?set=${encodeURIComponent(s.id)}`;
async function shareSet(s) {
  const url = setLink(s);
  try { if (navigator.share) { await navigator.share({ title: s.label, text: `${s.label}: নির্ণায়ক-এ পরীক্ষা দিন`, url }); return; } } catch (e) { if (e?.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('লিংক কপি হয়েছে', 'good'); } catch { prompt('লিংকটি কপি করুন', url); }
}
const shareBtn = s => h('button', { class: 'btn small ghost', 'aria-label': 'লিংক শেয়ার করুন', title: 'লিংক শেয়ার করুন', onclick: () => shareSet(s) }, icon('share'));

// A shared paper: what it is, and a start button.
async function renderShared(id) {
  const s0 = setOf(id), s = s0 && isTwin(s0) ? setOf(id.replace(/-en$/, '')) : s0, en = s && twinOf(s);
  if (!s) { put(h('div', { class: 'card warn' }, 'প্রশ্নপত্রটি পাওয়া যায়নি।'), h('a', { class: 'btn ghost', href: 'practice.html' }, 'অনুশীলনে যান')); return; }
  const key = UNIS[s.uni] ? s.uni : (s.pattern?.also || []).find(k => UNIS[k]) || 'jnu', u = UNIS[key];
  const box = h('div', { class: 'center' }, h('span', { class: 'spin' }));
  put(head(s.label, `practice.html?uni=${key}`), h('div', { class: 'card center join-card' }, h('span', { class: 'badge' }, u.short), h('h2', {}, s.label),
    box));
  const qs = await setQuestions([s]).catch(() => []), mcq = qs.filter(q => !q.w && q.a != null);
  // the link already names a version (…-en is English), so this page never asks for it again;
  // from a card's English Version / Bangla Version button (go=1) the test starts straight away
  const run = () => startSet(s0, key);
  box.replaceChildren(h('p', { class: 'muted' }, `${bnNum(answerCount(s, mcq))}টি MCQ · ${s0 === s ? 'বাংলা ভার্সন' : 'ইংরেজি ভার্সন'}`), mcq.length ? h('div', { class: 'row', style: 'justify-content:center;gap:8px' },
    h('button', { class: 'btn big', onclick: run }, icon('play'), h('span', {}, 'পরীক্ষা দিন')), shareBtn(s0)) : null,
    mcq.length ? h('button', { class: 'btn ghost challenge-btn', onclick: ev => challengeFriend(s0.id, s0.label, ev.currentTarget) }, icon('people'), h('span', {}, 'বন্ধুকে চ্যালেঞ্জ করুন')) : null);
  if (mcq.length && qparam('go')) run();
}

// Written past questions: read, solve on paper, then open the solution.
function renderWritten(s, qs, en = false) {
  turn++;
  app.replaceChildren();
  const n = v => (en ? String(v) : bnNum(v));
  put(head(s.label, `practice.html?uni=${s.uni}`, UNIS[s.uni]?.short || 'প্রশ্নব্যাংক'));
  let last = '';
  for (const q of qs) {
    if (q.s !== last) { last = q.s; put(h('h3', { class: 'sec-title' }, (en ? SUBJECTS_EN : SUBJECTS)[q.s])); }
    put(h('div', { class: 'qcard' }, h('div', { class: 'qtop' }, h('span', { class: 'qnum' }, `${n(q.n)}.`), qText(q), q.m ? h('span', { class: 'badge gray' }, n(fmtMarks(q.m))) : null),
      q.x ? h('details', { class: 'plain' }, h('summary', {}, en ? 'Solution' : 'সমাধান'), mathEl('div', { class: 'pr-sol small' }, q.x)) : null));
  }
  scrollTo(0, 0);
}

// ---------------------------------------------------------------- exam tracks
// One card per target exam in its 2026-27 format (TRACKS in syllabus.js). A mock draws from the whole bank, English
// first: in English, every subject but English uses only questions that have an English version.
const trackFacts = t => h('div', { class: 'facts' }, t.session ? h('span', { class: 'badge' }, t.session) : null, h('span', { class: 'badge gray' }, `${bnNum(t.of)} প্রশ্ন`),
  h('span', { class: 'badge gray' }, `${bnNum(t.min)} মিনিট`), h('span', { class: 'badge gray' }, t.wt ? `সঠিকে +${bnNum(fmtMarks(t.mark))}, ইংরেজিতে +${bnNum(fmtMarks(t.mark * (t.wt.eng ?? 1)))}` : `সঠিকে +${bnNum(fmtMarks(t.mark))}`),
  h('span', { class: 'badge gray' }, t.neg ? `ভুলে −${bnNum(fmtMarks(t.neg))}${t.wt ? ' (২৫%)' : ''}` : 'ভুলে কাটা নেই'),
  t.calc != null ? h('span', { class: `badge ${t.calc ? '' : 'warn'}` }, t.calc ? 'ক্যালকুলেটর চলবে' : 'ক্যালকুলেটর নেই') : null);
function trackStrip() {
  return h('section', { class: 'bank-sec' }, h('div', { class: 'sec-h' }, h('h2', {}, 'পরীক্ষার ট্র্যাক'), h('a', { class: 'small', href: 'practice.html?mode=track' }, 'সব')),
    h('div', { class: 'uni-tabs' }, ...TRACKS.map(t => h('a', { class: `uni-tab${t.soon ? ' muted' : ''}`, href: `practice.html?mode=track&t=${t.k}` }, h('b', {}, t.short), t.soon ? h('span', { class: 'n' }, 'শীঘ্রই') : null))));
}
function renderTracks(k) {
  turn++;
  app.replaceChildren(); put(head('পরীক্ষার ট্র্যাক', 'practice.html'));
  put(h('p', { class: 'small muted' }, 'প্রতিটি পরীক্ষার ২০২৬-২৭ সার্কুলারের প্যাটার্নে পূর্ণ মক টেস্ট। প্রশ্ন আসে পুরো প্রশ্নব্যাংক থেকে।'));
  for (const t of TRACKS) {
    const card = h('div', { class: 'card', id: `tr-${t.k}` }, h('div', { class: 'row' }, h('b', { class: 'grow' }, `${t.short} · ${t.name}`), t.soon ? h('span', { class: 'badge gray' }, 'শীঘ্রই আসছে') : null),
      t.soon ? h('p', { class: 'small muted' }, t.soon) : trackFacts(t));
    if (!t.soon) card.append(trackPanel(t));
    put(card);
  }
  if (k) requestAnimationFrame(() => document.getElementById(`tr-${k}`)?.scrollIntoView({ block: 'start' }));
}
function trackPanel(t) {
  const subs = subjectsOf(t), full = subs.reduce((n, s) => n + t.subj[s], 0), half = Math.round(full / 2);
  if (![full, half].includes(pref['tr_' + t.k])) pref['tr_' + t.k] = full;
  const info = h('p', { class: 'small muted' }), start = h('div', { class: 'actions' }, ...langStarts(b => startTrack(t, info, b), '', 'মক দিন'));
  return h('div', { class: 'pr-panel' }, optPick(t, () => renderTracks(t.k)),
    chips([[full, `পূর্ণ (${bnNum(full)})`], [half, `অর্ধেক (${bnNum(half)})`]], pref['tr_' + t.k], v => { pref['tr_' + t.k] = v; keep(); }), info, start);
}
async function startTrack(t, info, btn) {
  btn.disabled = true; info.replaceChildren(h('span', { class: 'spin' }));
  try {
    const subs = subjectsOf(t), en = pref.lang === 'en', n = pref['tr_' + t.k];
    let qs = (await bankQuestions('')).filter(q => subs.includes(q.s));
    if (en) qs = (await inEnglish(qs)).filter(q => q.en || q.s === 'eng');
    // one question from each group of repeats, so the same question can't come twice
    const byKey = new Map(); shuffle([...qs]).forEach(q => { const key = q.key ?? q.id; if (!byKey.has(key) || seen.has(byKey.get(key).id)) byKey.set(key, q); }); qs = [...byKey.values()];
    const share = allocate(Object.fromEntries(subs.map(s => [s, t.subj[s]])), Object.fromEntries(subs.map(s => [s, qs.filter(q => q.s === s).length])), n);
    const picked = subs.flatMap(s => draw(qs.filter(q => q.s === s), share[s] || 0));
    if (picked.length < n) toast(`প্রশ্নব্যাংকে এখন ${bnNum(picked.length)}টি প্রশ্ন পাওয়া গেছে`, 'bad');
    startTest({ title: `${t.short}: ${en ? 'Track mock' : 'ট্র্যাক মক'}`, questions: picked, uni: t.k, kind: 'track', lang: en ? 'en' : 'bn', rule: { ...ruleOf(t, picked.length), wt: t.wt } });
  } catch (e) { toast(errText(e), 'bad'); btn.disabled = false; info.replaceChildren(); }
}

// ---------------------------------------------------------------- quick test
const uniPick = (value, pick, any) => h('select', { 'aria-label': 'বিশ্ববিদ্যালয়', onchange: ev => pick(ev.target.value) }, any ? h('option', { value: '', selected: !value }, 'সব বিশ্ববিদ্যালয়') : null,
  ...Object.entries(UNIS).filter(([k]) => setsOf(k).length).map(([k, u]) => h('option', { value: k, selected: k === value }, u.short)));
const optPick = (u, redo) => (u.pick ? chips(u.pick.map(s => [s, SUBJECTS[s]]), pref.opt, v => { pref.opt = v; keep(); redo(); }) : null);

async function renderQuick(uni) {
  const first = Object.keys(UNIS).find(k => setsOf(k).length);
  uni = setsOf(uni).length ? uni : setsOf(pref.uni).length ? pref.uni : first;
  app.replaceChildren(); put(head('দ্রুত পরীক্ষা', 'practice.html'));
  if (!uni) { put(h('div', { class: 'empty' }, h('p', {}, 'শীঘ্রই আসছে'))); return; }
  pref.uni = uni; keep();
  const u = UNIS[uni], mine = ++turn, subs = subjectsOf(u), full = subs.reduce((t, s) => t + u.subj[s], 0), redo = () => renderQuick(uni);
  const sizes = [...new Set([10, 25, 50, full])]; if (!sizes.includes(pref.n)) pref.n = 25;
  const start = h('button', { class: 'btn big', disabled: true }, 'শুরু'), info = h('p', { class: 'small muted' }, h('span', { class: 'spin' }));
  put(h('div', { class: 'card pr-panel' }, uniPick(uni, renderQuick), factsOf(u), optPick(u, redo), chips(sizes.map(n => [n, n === full ? `পূর্ণ (${bnNum(n)})` : bnNum(n)]), pref.n, v => { pref.n = v; keep(); }), info, start));
  const qs = (await bankQuestions(uni)).filter(q => subs.includes(q.s));
  if (mine !== turn) return;
  info.textContent = `${bnNum(qs.length)}টি প্রশ্ন, নতুন ${bnNum(qs.filter(q => !seen.has(q.id)).length)}টি`;
  start.disabled = !qs.length;
  start.onclick = () => {
    const share = allocate(Object.fromEntries(subs.map(s => [s, u.subj[s]])), Object.fromEntries(subs.map(s => [s, qs.filter(q => q.s === s).length])), pref.n);
    const picked = subs.flatMap(s => draw(qs.filter(q => q.s === s), share[s] || 0));
    startTest({ title: `${u.short}: দ্রুত পরীক্ষা`, questions: picked, uni, kind: 'quick', rule: ruleOf(u, picked.length) });
  };
}

// ---------------------------------------------------------------- an exam of the student's own mix
async function renderCustom(uni, chapters = []) {
  const mine = ++turn;
  app.replaceChildren(); put(head('নিজের মতো পরীক্ষা', 'practice.html'));
  const u = UNIS[uni] || { mark: 1, neg: 0.25, min: 60, of: 100, short: '' };
  const wait = h('div', { class: 'center' }, h('span', { class: 'spin' })); put(wait);
  const qs = await bankQuestions(uni || '');
  if (mine !== turn) return;
  wait.remove();
  const chosen = new Set(chapters), counts = {}, want = {};
  qs.forEach(q => { const c = q.ch || '-'; counts[c] = (counts[c] || 0) + 1; });
  const subs = SUBJECT_ORDER.filter(s => qs.some(q => q.s === s));
  const poolOf = s => { const any = CHAPTERS[s].some(([c]) => chosen.has(c)); return qs.filter(q => q.s === s && (!any || chosen.has(q.ch))); };
  const info = h('div', { class: 'cu-sum', 'aria-live': 'polite' }), start = h('button', { class: 'btn big' }, 'শুরু');
  const inputs = {}, rooms = {};
  const spread = () => {
    const on = subs.filter(s => (chosen.size ? CHAPTERS[s].some(([c]) => chosen.has(c)) : ['phy', 'chem', 'math'].includes(s)));
    const share = allocate(Object.fromEntries((on.length ? on : subs).map(s => [s, 1])), Object.fromEntries((on.length ? on : subs).map(s => [s, poolOf(s).length])), pref.size);
    subs.forEach(s => { want[s] = share[s] || 0; if (inputs[s]) inputs[s].value = want[s]; });
  };
  const check = () => {
    const sum = subs.reduce((n, s) => n + (want[s] || 0), 0), gap = pref.size - sum;
    const short = subs.find(s => (want[s] || 0) > poolOf(s).length);
    subs.forEach(s => { rooms[s].textContent = `/ ${bnNum(poolOf(s).length)}`; });
    const bad = gap !== 0 || !!short || subs.some(s => !Number.isInteger(want[s] || 0) || want[s] < 0);
    info.className = `cu-sum${bad ? ' bad' : ''}`;
    info.replaceChildren(h('b', {}, `${bnNum(sum)}/${bnNum(pref.size)}`), h('span', {}, gap > 0 ? `আরও ${bnNum(gap)}টি প্রশ্ন লাগবে` : gap < 0 ? `${bnNum(-gap)}টি বেশি হয়েছে`
      : short ? `${SUBJECTS[short]} বিষয়ে আছে ${bnNum(poolOf(short).length)}টি` : 'ঠিক আছে'));
    return !bad;
  };
  const rows = subs.map(s => {
    inputs[s] = h('input', { type: 'number', min: 0, max: 100, inputmode: 'numeric', 'aria-label': SUBJECTS[s], oninput: ev => { want[s] = ev.target.value === '' ? 0 : Number(ev.target.value); check(); } });
    rooms[s] = h('span', { class: 'small muted' });
    const list = CHAPTERS[s].filter(([c]) => counts[c]);
    const boxes = list.map(([c, name]) => h('label', { class: 'pr-ch' }, h('input', { type: 'checkbox', value: c, checked: chosen.has(c), onchange: ev => { ev.target.checked ? chosen.add(c) : chosen.delete(c); spread(); check(); } }), h('span', {}, name), h('span', { class: 'n' }, bnNum(counts[c]))));
    return h('details', { class: 'pr-subj', open: list.some(([c]) => chosen.has(c)) }, h('summary', {}, h('span', { class: 'grow' }, SUBJECTS[s]), h('span', { class: 'cu-n', onclick: ev => ev.preventDefault() }, inputs[s], rooms[s])), ...boxes);
  });
  start.onclick = async () => {
    if (!check()) { toast(info.lastChild.textContent, 'bad'); info.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    const en = pref.lang === 'en';
    let picked;
    if (en) {
      start.disabled = true;
      const all = (await inEnglish(subs.flatMap(s => poolOf(s))).catch(e => { toast(errText(e), 'bad'); return null; })) || [];
      start.disabled = false;
      picked = subs.flatMap(s => draw(all.filter(q => q.s === s && q.en), want[s] || 0));
      if (!picked.length) return;
    } else picked = subs.flatMap(s => draw(poolOf(s), want[s] || 0));
    startTest({ title: en ? `Custom test: ${pref.size} marks${u.short ? ` (${u.short})` : ''}` : `নিজের মতো: ${bnNum(pref.size)} নম্বর${u.short ? ` (${u.short})` : ''}`, questions: picked, uni: uni || null, kind: 'custom', lang: en ? 'en' : 'bn', rule: { ...ruleOf(u, picked.length), mark: 1, neg: Math.round(u.neg / u.mark * 100) / 100 } });
  };
  if (![50, 100, 30, 70].includes(pref.size)) pref.size = 50;
  put(h('div', { class: 'card pr-panel' }, uniPick(uni || '', v => renderCustom(v, [...chosen]), true),
    chips([50, 100, 30, 70].map(n => [n, `${bnNum(n)} নম্বর`]), pref.size, v => { pref.size = v; keep(); spread(); check(); }), h('div', { class: 'pr-chapters' }, ...rows), info, h('div', { class: 'actions' }, ...langStarts(() => start.onclick(), 'big'))));
  spread(); check();
}

// ---------------------------------------------------------------- a new paper by the AI
async function renderAi(uni) {
  turn++;
  uni = UNIS[uni] ? uni : UNIS[pref.uni] ? pref.uni : 'agri'; pref.uni = uni; keep();
  const u = UNIS[uni], subs = subjectsOf(u), full = subs.reduce((t, s) => t + u.subj[s], 0), chosen = new Set();
  const sizes = [15, 30, full]; if (!sizes.includes(pref.aiN)) pref.aiN = 15;
  const info = h('p', { class: 'small muted' }), start = h('button', { class: 'btn big' }, 'প্রশ্নপত্র বানান');
  const say = () => { info.textContent = chosen.size ? `${bnNum(chosen.size)}টি অধ্যায়` : 'পুরো সিলেবাস'; };
  start.onclick = () => makeAi(uni, u, subs, chosen, start, info);
  app.replaceChildren();
  put(head('Disha AI প্রশ্নপত্র', 'practice.html'), h('div', { class: 'card pr-panel' },
    h('select', { 'aria-label': 'বিশ্ববিদ্যালয়', onchange: ev => renderAi(ev.target.value) }, ...Object.entries(UNIS).map(([k, x]) => h('option', { value: k, selected: k === uni }, x.short))),
    factsOf(u), optPick(u, () => renderAi(uni)), chips(sizes.map(n => [n, n === full ? `পূর্ণ (${bnNum(n)})` : bnNum(n)]), pref.aiN, v => { pref.aiN = v; keep(); }), chips(LEVELS, pref.level, v => { pref.level = v; keep(); }),
    h('div', { class: 'pr-chapters' }, ...subs.map(s => h('details', { class: 'pr-subj' }, h('summary', {}, SUBJECTS[s]), ...CHAPTERS[s].map(([c, n]) => h('label', { class: 'pr-ch' }, h('input', { type: 'checkbox', onchange: ev => { ev.target.checked ? chosen.add(c) : chosen.delete(c); say(); } }), h('span', {}, n)))))), info, start));
  say();
}

async function makeAi(uni, u, subs, picked, btn, info) {
  const chosen = subs.map(s => ({ s, chapters: CHAPTERS[s].filter(([c]) => !picked.size || picked.has(c)) })).filter(x => x.chapters.length);
  const share = allocate(Object.fromEntries(chosen.map(x => [x.s, u.subj[x.s]])), Object.fromEntries(chosen.map(x => [x.s, 99])), pref.aiN);
  // calls of at most 15 questions each, two at a time (the free AI allows only a few a minute)
  const calls = []; let cur = [], size = 0;
  for (const x of chosen) for (let n = share[x.s]; n > 0;) {
    const take = Math.min(n, 15 - size);
    cur.push({ s: x.s, n: take, chapters: x.chapters.slice(0, 25).map(([code, name]) => ({ code, name })) }); size += take; n -= take;
    if (size === 15) { calls.push(cur); cur = []; size = 0; }
  }
  if (cur.length) calls.push(cur);
  btn.disabled = true;
  const eta = etaClock(info), got = []; let done = 0, lastErr = null, next = 0;
  // the AI studies this university's real questions first, for their level and style
  const real = await bankQuestions(uni).catch(() => []), bare = q => q.q.replace(/\s+/g, ''), known = new Set(real.map(bare));
  const worker = async () => {
    while (next < calls.length) {
      const k = next++, examples = shuffle(real.filter(q => calls[k].some(w => w.s === q.s))).slice(0, 12).map(q => ({ q: q.q, o: q.o }));
      for (let t = 0; t < 2; t++) {
        try { got[k] = (await callHelper({ mode: 'paper', uni: u.name, level: pref.level, want: calls[k], examples })).questions || []; break; }
        catch (e) { lastErr = e; if (!e.retry) break; await new Promise(ok => setTimeout(ok, 4000)); }
      }
      eta.update(++done / calls.length);
    }
  };
  await Promise.all([worker(), worker()]);
  eta.stop(); btn.disabled = false;
  const questions = got.flat().filter(q => q && !known.has(bare(q))).map((q, i) => ({ ...q, set: null, ai: true, id: `ai${i}` }));
  if (!questions.length) { info.textContent = lastErr ? errText(lastErr) : 'AI কোনো প্রশ্ন দেয়নি। আবার চেষ্টা করুন।'; toast(info.textContent, 'bad'); return; }
  questions.sort((a, b) => SUBJECT_ORDER.indexOf(a.s) - SUBJECT_ORDER.indexOf(b.s));
  startTest({ title: `${u.short}: Disha AI প্রশ্নপত্র`, questions, uni, kind: 'ai', ai: true, rule: ruleOf(u, questions.length) });
}

// ---------------------------------------------------------------- a full model test, put together for this student from the bank
// The real paper's pattern (subjects, number of questions, marks, time). Inside each subject the chapters come in the
// same proportion as in this university's past papers, with extra weight on the student's weak chapters, and questions
// they haven't met come first. Nothing new is written: every question is a real one from the bank.
let progP = null;
const myProgress = () => (progP ||= sb.rpc('ex_my_progress').then(({ data }) => data, () => null));
function weakChapters(prog) {
  const sum = {};
  for (const p of prog?.practice || []) for (const [c, [r, w]] of Object.entries(p.by_topic || {})) if (CHAPTER_NAME[c]) { sum[c] ||= [0, 0]; sum[c][0] += r; sum[c][1] += w; }
  return new Set(Object.entries(sum).filter(([, [r, w]]) => r + w >= 4 && r / (r + w) < 0.5).map(([c]) => c));
}
function topUni(prog) {
  const w = {};
  (prog?.practice || []).slice(-40).forEach((p, i, a) => { if (UNIS[p.uni]) w[p.uni] = (w[p.uni] || 0) + 1 + i / a.length; });
  return Object.entries(w).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}
function buildModel(u, subs, own, all, weak) {
  const out = [], plan = [];
  for (const s of subs) {
    const need = u.subj[s];
    let pool = own.filter(q => q.s === s && !q.ai);
    if (pool.length < need) pool = [...pool, ...own.filter(q => q.s === s && q.ai)];
    if (pool.length < need) { const have = new Set(pool.map(q => q.q.replace(/\s+/g, ''))); pool = [...pool, ...all.filter(q => q.s === s && !have.has(q.q.replace(/\s+/g, '')))]; }
    // chapter weights from this university's own past papers, weak chapters count half as much again
    const w = {}, avail = {};
    own.filter(q => q.s === s && !q.ai).forEach(q => { const c = q.ch || '-'; w[c] = (w[c] || 0) + 1; });
    pool.forEach(q => { const c = q.ch || '-'; avail[c] = (avail[c] || 0) + 1; w[c] ||= 0.5; });
    for (const c of Object.keys(w)) if (weak.has(c)) w[c] *= 1.5;
    const share = allocate(w, avail, need);
    const picked = Object.entries(share).flatMap(([c, n]) => draw(pool.filter(q => (q.ch || '-') === c), n));
    out.push(...shuffle(picked));
    plan.push({ s, n: picked.length, need, weak: picked.filter(q => weak.has(q.ch)).length, fresh: picked.filter(q => !seen.has(q.id)).length,
      top: Object.entries(share).filter(([c, n]) => n && CHAPTER_NAME[c]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => CHAPTER_NAME[c]) });
  }
  return { questions: out, plan };
}
async function renderModel(uni) {
  const mine = ++turn;
  app.replaceChildren(); put(head('Disha AI স্পেশাল মডেল টেস্ট', 'practice.html'));
  const wait = h('div', { class: 'center' }, h('span', { class: 'spin' })); put(wait);
  const prog = await myProgress();
  if (mine !== turn) return;
  const first = Object.keys(UNIS).find(k => setsOf(k).length);
  uni = setsOf(uni).length ? uni : setsOf(topUni(prog)).length ? topUni(prog) : setsOf(pref.uni).length ? pref.uni : first;
  if (!uni) { wait.replaceWith(h('div', { class: 'empty' }, h('p', {}, 'শীঘ্রই আসছে'))); return; }
  pref.uni = uni; keep();
  const u = UNIS[uni], subs = subjectsOf(u), weak = weakChapters(prog);
  const [own, all] = await Promise.all([bankQuestions(uni), bankQuestions('')]);
  if (mine !== turn) return;
  wait.remove();
  let built = buildModel(u, subs, own, all, weak);
  const box = h('div', { class: 'mt-plan' });
  const paint = () => {
    const n = built.questions.length, fresh = built.plan.reduce((t, x) => t + x.fresh, 0), wk = built.plan.reduce((t, x) => t + x.weak, 0);
    box.replaceChildren(
      h('p', { class: 'small muted', style: 'margin:0' }, `${bnNum(n)}টি প্রশ্ন, নতুন ${bnNum(fresh)}টি${wk ? `, আপনার দুর্বল অধ্যায় থেকে ${bnNum(wk)}টি` : ''}`),
      ...built.plan.map(x => h('div', { class: 'mt-row' }, h('b', {}, `${SUBJECTS[x.s]} ${bnNum(x.n)}`), h('span', { class: 'small muted' }, x.top.join(', ') || 'সব অধ্যায়'))));
  };
  const go = async (en, start) => {
    start.disabled = true;
    const questions = en ? await inEnglish(built.questions).catch(e => { toast(errText(e), 'bad'); return null; }) : built.questions;
    start.disabled = false;
    if (questions) startTest({ title: `${u.short}: Disha AI Special Model Test`, questions, uni, kind: 'model', lang: en ? 'en' : 'bn', rule: ruleOf(u, questions.length) });
  };
  const starts = startChoice([{ label: 'ইংরেজি ভার্সন', run: b => go(true, b) }, { label: 'বাংলা ভার্সন', run: b => go(false, b) }], { cls: 'big', label: 'পরীক্ষা দিন' });
  const again = h('button', { class: 'btn ghost', onclick: () => { built = buildModel(u, subs, own, all, weak); paint(); } }, 'বদলে নতুন');
  put(h('div', { class: 'card pr-panel' },
    uniPick(uni, renderModel), factsOf(u), optPick(u, () => renderModel(uni)), box, h('div', { class: 'actions' }, again, starts)));
  paint();
}

// ---------------------------------------------------------------- the mistake notebook
async function renderMistakes() {
  const mine = ++turn; lang = 'bn';
  app.replaceChildren(); put(head('ভুলের খাতা', 'practice.html'));
  const ids = [...seen].filter(([, v]) => v.wrong || v.skip).sort((a, b) => (a[1].at < b[1].at ? 1 : -1)).map(([id]) => id);
  if (!ids.length) { put(h('div', { class: 'empty' }, h('p', {}, 'এখানে আপনার ভুল ও বাদ দেওয়া প্রশ্ন জমা হবে।'))); return; }
  const wait = h('div', { class: 'center' }, h('span', { class: 'spin' })); put(wait);
  const qs = await questionsByIds(ids);
  if (mine !== turn) return;
  wait.remove();
  const by = new Map(ids.map((id, i) => [id, i])); qs.sort((a, b) => by.get(a.id) - by.get(b.id));
  let sub = '', kindOf = '';
  const isSkip = q => !!seen.get(q.id)?.skip, nSkip = qs.filter(isSkip).length;
  const list = h('div', {}), subs = SUBJECT_ORDER.filter(s => qs.some(q => q.s === s));
  const show = () => qs.filter(q => (!sub || q.s === sub) && (!kindOf || (kindOf === 'skip') === isSkip(q)));
  const paint = () => list.replaceChildren(...show().slice(0, 60).map((q, i) => { const c = answerCard({ ...q, n: i + 1 }, null, false); c.querySelector('.qtop')?.append(h('span', { class: `badge ${isSkip(q) ? 'gray' : 'bad'}` }, isSkip(q) ? 'বাদ দেওয়া' : 'ভুল')); return c; }));
  put(h('div', { class: 'page-head' }, h('span', { class: 'grow muted' }, `ভুল ${bnNum(qs.length - nSkip)}টি, বাদ দেওয়া ${bnNum(nSkip)}টি`), h('button', { class: 'btn', onclick: () => {
    const picked = shuffle(show()).slice(0, 50).sort((a, b) => SUBJECT_ORDER.indexOf(a.s) - SUBJECT_ORDER.indexOf(b.s));
    startTest({ title: 'ভুলগুলোর পরীক্ষা', questions: picked, kind: 'mistakes', rule: { mark: 1, neg: 0.25, min: Math.max(5, Math.ceil(picked.length * 0.8)) } });
  } }, 'আবার দিন')), nSkip && nSkip < qs.length ? chips([['', 'সব'], ['wrong', 'ভুল'], ['skip', 'বাদ দেওয়া']], '', v => { kindOf = v; paint(); }) : null, chips([['', 'সব বিষয়'], ...subs.map(s => [s, SUBJECTS[s]])], '', v => { sub = v; paint(); }), list);
  paint();
}

// ---------------------------------------------------------------- the test
const qText = q => h('div', { class: 'qtext' }, mathEl('div', { class: 'qbody' }, q.q), q.img ? h('img', { class: 'qimg', src: q.img, alt: '', loading: 'lazy' }) : null);

function startTest({ title, questions, uni = null, kind, set = null, ai = false, lang: l = 'bn', rule }) {
  const wt = rule.wt || null;
  if (!questions.length) { toast('কোনো প্রশ্ন পাওয়া যায়নি।', 'bad'); return; }
  // made-up tests (not a real past paper) come subject by subject, and inside a subject chapter by chapter in syllabus order
  if (kind !== 'set') {
    const at = Object.fromEntries(Object.values(CHAPTERS).flatMap(list => list.map(([c], i) => [c, i])));
    questions = questions.map((q, i) => ({ q, i })).sort((a, b) => (SUBJECT_ORDER.indexOf(a.q.s) - SUBJECT_ORDER.indexOf(b.q.s)) || ((at[a.q.ch] ?? 99) - (at[b.q.ch] ?? 99)) || (a.i - b.i)).map(x => x.q);
  }
  test = { v: 2, user: user.id, title, uni, kind, set, ai, lang: l, qs: questions.map((q, i) => ({ ...q, svg: undefined, n: i + 1 })), answers: {}, mark: rule.mark, neg: rule.neg, wt, deadline: Date.now() + rule.min * 60_000 };
  // the paper is stored once; each tap stores only the answers (CUR_A), so tapping stays quick on slow phones
  localStorage.removeItem(CUR_A);
  liveWatch(); liveSend(true);
  if (!save(CUR, test)) toast(tr('ফোনের জায়গা কম, পরীক্ষা বন্ধ হলে আবার খোলা যাবে না।', 'Phone storage is full: this test cannot be resumed if closed.'), 'bad');
  renderTest();
}
const stopTimer = () => { clearInterval(timerId); timerId = null; };

function renderTest() {
  lang = test.lang || 'bn';
  stopTimer(); turn++; enterExam();
  const subs = SUBJECT_ORDER.filter(s => test.qs.some(q => q.s === s));
  const submit = h('button', { class: 'btn', onclick: async () => {
    const left = test.qs.length - Object.keys(test.answers).length;
    if (await ask(tr('জমা দেবেন?', 'Submit the paper?'), left ? tr(`${bnNum(left)}টি প্রশ্নের উত্তর দেওয়া হয়নি।`, `${left} question${left > 1 ? 's are' : ' is'} not answered.`) : '', tr('জমা দিন', 'Submit'), { no: tr('ফিরে যান', 'Go back') })) finishTest();
  } }, tr('জমা দিন', 'Submit'));
  const t0 = test;
  pal = makePalette({ key: `flags_pr_${test.user}_${test.deadline}`, en: reportEn(), num, jump: n => showCard(document.getElementById(`q-${n}`)),
    list: () => (test === t0 ? (subs.length ? subs.flatMap(s => test.qs.filter(q => q.s === s)) : test.qs).map(q => ({ id: q.n, n: q.n, sec: q.s, secName: subj(q.s), done: test.answers[q.n] != null })) : []) });
  const paper = h('div', { id: 'paper' });
  for (const s of subs) {
    const list = test.qs.filter(q => q.s === s);
    paper.append(h('h3', { class: 'sec-title', dataset: { sec: s } }, subj(s), h('span', { class: 'badge gray' }, tr(`${bnNum(list.length)}টি`, list.length))), ...list.map(questionCard));
  }
  app.replaceChildren(h('div', { class: 'exam-head' }, h('span', { class: 'title' }, test.title, test.ai ? h('span', { class: 'badge ai' }, 'Disha AI') : null), h('span', { class: 'timer', id: 'timer' }, '--:--'), h('span', { class: 'progress', id: 'progress' }), pal.button, submit),
    subs.length > 1 ? h('div', { class: 'tabs' }, h('button', { class: 'tab on', onclick: ev => only(null, ev.currentTarget) }, tr('সব', 'All')), ...subs.map(s => h('button', { class: 'tab', onclick: ev => only(s, ev.currentTarget) }, subj(s)))) : '',
    h('div', { class: 'exam-paper' }, paper), pal.side);
  test.qs.forEach(refreshQ); refreshCount(); tick(); timerId = setInterval(tick, 500); scrollTo(0, 0);
}
function only(s, btn) {
  $$('.tab').forEach(t => t.classList.toggle('on', t === btn));
  $$('#paper [data-sec]').forEach(el => el.classList.toggle('hidden', s != null && el.dataset.sec !== s));
}
const optCount = q => Math.max(4, q.o.length);
const questionCard = q => h('div', { class: 'qcard', id: `q-${q.n}`, dataset: { sec: q.s } }, h('div', { class: 'qtop' }, h('span', { class: 'qnum' }, `${num(q.n)}.`), qText(q), h('span', { class: 'lockmark' }), pal ? pal.flagBtn(q.n) : null),
  h('div', { class: 'opts' }, ...labelsFor(lang).slice(0, optCount(q)).map((l, i) => h('div', { class: 'opt', dataset: { i }, onclick: () => choose(q, i) }, h('span', { class: 'bubble', dataset: { i } }, l), mathEl('span', {}, q.o[i] || '')))));

function choose(q, i) {
  if (!test) return;
  if (test.answers[q.n] != null) { toast(tr('এই উত্তর লক হয়ে গেছে।', 'This answer is locked.')); return; }
  if (Date.now() >= test.deadline) { finishTest(true); return; }
  test.answers[q.n] = i; save(CUR_A, { at: test.deadline, a: test.answers }); refreshQ(q); refreshCount(); liveSoon();
}
// Owner/admin live view: the paper once at the start, then the ticks (a second after the last tap). Best effort: a failed send changes nothing for the student.
let liveTimer = null;
function liveSend(full) {
  if (!test) return;
  const sw = test.switches?.count || 0;
  const p = full ? { title: test.title, kind: test.kind, set: test.set, qids: test.qs.map(q => String(q.id)), answers: test.answers, deadline: new Date(test.deadline).toISOString(), switches: sw } : { answers: test.answers, switches: sw };
  sb.rpc('ex_live_put', { p }).then(({ data }) => { if (data?.stopped && test) stoppedBy(data.by); }, () => {});
}
// tab switches are counted and sent with the ticks; every 20 seconds the test also asks whether an invigilator stopped it
function liveWatch() {
  test.switches = trackSwitches({ start: test.switches?.count || 0, onCount: n => { toast(tr(`ট্যাব বদল গোনা হচ্ছে: ${bnNum(n)}`, `Tab switches counted: ${n}`), 'bad'); liveSoon(); } });
  const me = test, t = setInterval(() => { if (test !== me) { clearInterval(t); return; } sb.rpc('ex_live_put', { p: { switches: me.switches?.count || 0 } }).then(({ data }) => { if (data?.stopped && test === me) stoppedBy(data.by); }, () => {}); }, 20000);
}
function stoppedBy(by) {
  toast(tr(`${by || 'পরিদর্শক'} আপনার পরীক্ষা বন্ধ করেছেন। যা দিয়েছেন তা জমা হলো।`, `${by || 'The invigilator'} stopped your test. What you answered has been submitted.`), 'bad');
  finishTest(false, true);
}
const liveSoon = () => { clearTimeout(liveTimer); liveTimer = setTimeout(() => liveSend(false), 1000); };
function refreshQ(q) {
  const c = test.answers[q.n], el = document.getElementById(`q-${q.n}`), on = c != null;
  el.classList.toggle('locked', on);
  el.querySelectorAll('.bubble').forEach(b => b.classList.toggle('filled', on && Number(b.dataset.i) === c));
  el.querySelectorAll('.opt').forEach(o => o.classList.toggle('chosen', on && Number(o.dataset.i) === c));
  if (on && !el.querySelector('.lockmark svg')) el.querySelector('.lockmark').append(icon('lock'));
}
const refreshCount = () => { const p = $('#progress'); if (p) p.textContent = `${num(Object.keys(test.answers).length)}/${num(test.qs.length)}`; pal?.refresh(); };
function tick() {
  const ms = test.deadline - Date.now(), t = $('#timer'), s = Math.max(0, Math.floor(ms / 1000));
  if (t) { t.textContent = `${num(String(Math.floor(s / 60)).padStart(2, '0'))}:${num(String(s % 60).padStart(2, '0'))}`; t.classList.toggle('low', s <= 300); }
  if (ms <= 0) finishTest(true);
}

async function finishTest(auto, stopped = false) {
  if (!test) return;
  const r = test; test = null; stopTimer();
  // a test reopened from the phone's storage has only the saved count here, not the live counter, so there is nothing to stop
  try { r.switches?.stop?.(); } catch { /* nothing to stop */ }
  r.switches = { count: r.switches?.count || 0 }; r.stopped = stopped; clearTimeout(liveTimer); sb.rpc('ex_live_done').then(() => {}, () => {});
  localStorage.removeItem(CUR); localStorage.removeItem(CUR_A);
  document.body.classList.remove('in-exam'); renderTopbar(user, profile);
  if (auto) toast(tr('সময় শেষ।', 'Time is up.'));
  r.right = r.qs.filter(q => r.answers[q.n] === q.a).length; r.wrong = Object.keys(r.answers).length - r.right; r.skipped = r.qs.length - r.right - r.wrong;
  // a track can weigh subjects differently (wt: RUET and KUET English is 2 marks, the rest 6)
  const f = q => r.wt?.[q.s] ?? 1;
  r.score = Math.round(r.qs.reduce((t, q) => t + (r.answers[q.n] == null ? 0 : r.answers[q.n] === q.a ? r.mark : -r.neg) * f(q), 0) * 100) / 100;
  r.full = Math.round(r.qs.reduce((t, q) => t + r.mark * f(q), 0) * 100) / 100;
  renderResult(r);
  const payload = { title: r.title, uni: r.uni, kind: r.kind, set: r.set, mark: r.mark, neg: r.neg, ...(r.wt ? { wt: r.wt } : {}),
    answers: r.qs.filter(q => !String(q.id).startsWith('ai')).map(q => ({ id: q.id, c: r.answers[q.n] ?? null })),
    ai: r.qs.filter(q => String(q.id).startsWith('ai')).map(q => ({ s: q.s, ch: q.ch, ok: r.answers[q.n] == null ? null : r.answers[q.n] === q.a })),
    // the Disha AI questions' own text, so the owner can open this answer sheet later
    aiq: r.qs.filter(q => String(q.id).startsWith('ai')).map(q => ({ s: q.s, ch: q.ch, q: q.q, o: q.o, a: q.a, c: r.answers[q.n] ?? null, e: q.x || null })) };
  // kept on the phone until the account has it, so a failed save is not lost
  save(UNSENT, { user: user.id, p: payload });
  const saved = await sendResult(payload);
  if (saved) {
    const now = new Date().toISOString();
    r.qs.forEach(q => { const c = r.answers[q.n]; const o = seen.get(q.id); seen.set(q.id, { at: now, wrong: c == null ? !!o?.wrong : c !== q.a, skip: c == null ? (o ? !!o.skip : true) : false }); });
    // a past paper: where this score stands among everyone who sat the same paper (only this number comes back)
    if (r.kind === 'set' && saved.id && r.more) {
      const { data: pc } = await sb.rpc('ex_practice_percentile', { p_id: saved.id });
      if (pc != null && r.more.isConnected) { r.more.append(morePill(num(pc), tr('পার্সেন্টাইল', 'Percentile'))); r.more.hidden = false; }
    }
  }
}
async function sendResult(p) {
  const { data, error } = await sb.rpc('ex_practice_save', { p });
  if (!error) { localStorage.removeItem(UNSENT); document.querySelector('.save-retry')?.remove(); return data || true; }
  if (!document.querySelector('.save-retry')) {
    const bar = h('div', { class: 'card warn save-retry' }, h('p', {}, tr('ফল অ্যাকাউন্টে সেভ হয়নি। ফোনে রাখা আছে।', 'The result was not saved to your account yet. It is kept on this phone.')),
      h('button', { class: 'btn small', onclick: async () => { bar.querySelector('button').disabled = true; if (!(await sendResult(p))) bar.querySelector('button').disabled = false; } }, tr('আবার সেভ করুন', 'Save again')));
    app.prepend(bar);
  }
  toast(tr('ফল সেভ হয়নি: ', 'Result not saved: ') + errText(error), 'bad');
  return false;
}

// ---------------------------------------------------------------- result
function answerCard(q, c, judged = true) {
  const kind = !judged ? '' : c == null ? 'skip' : c === q.a ? 'right' : 'wrong', set = q.set ? setOf(q.set) : null;
  return h('div', { class: 'qcard locked pr-ans', dataset: { kind } }, h('div', { class: 'qtop' }, h('span', { class: 'qnum' }, `${num(q.n)}.`), qText(q),
    judged ? h('span', { class: `badge ${kind === 'right' ? 'good' : kind === 'wrong' ? 'bad' : 'gray'}` }, kind === 'right' ? tr('সঠিক', 'Correct') : kind === 'wrong' ? tr('ভুল', 'Wrong') : tr('বাদ', 'Skipped')) : null),
  h('div', { class: 'opts' }, ...labelsFor(lang).slice(0, optCount(q)).map((l, i) => h('div', { class: ['opt', i === q.a ? 'is-correct' : '', i === c && i !== q.a ? 'is-wrong' : ''].join(' ') },
    h('span', { class: ['bubble', i === c ? 'filled' : '', i === q.a ? 'correct' : '', i === c && i !== q.a ? 'wrong' : ''].join(' ') }, l), mathEl('span', {}, q.o[i] || '')))),
  q.x ? mathEl('div', { class: 'small pr-sol' }, q.x) : null,
  h('div', { class: 'qfoot' }, q.ch && CHAPTER_NAME[q.ch] ? h('div', { class: 'small muted pr-src' }, tr(CHAPTER_NAME[q.ch], '')) : h('span', {}), reportable(q) ? reportButton('bank', q.id, { en: reportEn() }) : null));
}
// questions from the bank can be reported (AI questions made on the spot are not stored, so they can't)
const reportable = q => q.id && !String(q.id).startsWith('ai');
const reportEn = () => lang === 'en' || siteLang() === 'en';
const morePill = (v, k) => h('div', { class: 'res-pill' }, h('b', {}, v), h('span', {}, k));

function renderResult(r) {
  lang = r.lang || 'bn';
  const subs = SUBJECT_ORDER.filter(s => r.qs.some(q => q.s === s));
  const stat = (v, k, cls = '') => h('div', { class: `stat ${cls}` }, h('div', { class: 'v' }, num(v)), h('div', { class: 'k' }, k));
  // marks cut for wrong answers (none shown when the paper has no negative marking); the percentile joins once the result is saved
  const lost = Math.round(r.qs.reduce((t, q) => t + (r.answers[q.n] != null && r.answers[q.n] !== q.a ? r.neg * (r.wt?.[q.s] ?? 1) : 0), 0) * 100) / 100;
  r.more = h('div', { class: 'res-more', hidden: !(r.neg > 0) }, r.neg > 0 ? morePill(`−${num(fmtMarks(lost))}`, tr('ভুলে কাটা', 'Lost to wrong answers')) : null);
  app.replaceChildren();
  put(h('h1', { class: 'pr-title' }, r.title, r.ai ? h('span', { class: 'badge ai' }, 'Disha AI') : null),
    h('div', { class: 'score-hero' }, stat(fmtMarks(r.score), tr(`${bnNum(fmtMarks(r.full))} এর মধ্যে`, `out of ${fmtMarks(r.full)}`), 'main'), stat(r.right, tr('সঠিক', 'Correct'), 'ok'), stat(r.wrong, tr('ভুল', 'Wrong'), 'no'), stat(r.skipped, tr('উত্তর নেই', 'Not answered'))),
    r.more,
    subs.length > 1 ? h('div', { class: 'sec-list' }, ...subs.map(s => { const l = r.qs.filter(q => q.s === s), ok = l.filter(q => r.answers[q.n] === q.a).length; return h('div', { class: 'sec-item' }, h('span', { class: 'name' }, subj(s)), h('span', { class: 'meter' }, h('i', { style: `width:${Math.round(ok / l.length * 100)}%` })), h('span', { class: 'small muted' }, `${num(ok)}/${num(l.length)}`)); })) : null,
    r.stopped ? h('div', { class: 'card warn' }, tr('পরিদর্শক এই পরীক্ষা মাঝপথে বন্ধ করেছেন। যা দিয়েছিলেন, তা দিয়েই ফল।', 'The invigilator stopped this test. The result counts what you had answered.')) : null,
    r.set ? challengeRow(r) : null,
    h('div', { class: 'row after' }, h('a', { class: 'btn', href: 'practice.html' }, tr('নতুন পরীক্ষা', 'New test')), h('a', { class: 'btn ghost', href: 'me.html' }, tr('অগ্রগতি', 'Progress')),
      pdfButton(() => ({ title: r.title, lang, score: `${fmtMarks(r.score)} / ${fmtMarks(r.full)}`, right: r.right, wrong: r.wrong, skipped: r.skipped,
        groups: subs.length ? subs.map(s => ({ name: subj(s), qs: r.qs.filter(q => q.s === s) })) : [{ name: '', qs: r.qs }],
        item: q => ({ n: q.n, body: q.q, img: q.img, opts: q.o.slice(0, optCount(q)), choice: r.answers[q.n] ?? null, correct: q.a, x: q.x, src: '' }) }), tr('PDF ডাউনলোড', 'Download PDF'))),
    kindTabs(app, [['all', tr('সব', 'All'), r.qs.length], ['right', tr('সঠিক', 'Correct'), r.right], ['wrong', tr('ভুল', 'Wrong'), r.wrong], ['skip', tr('বাদ', 'Skipped'), r.qs.length - r.right - r.wrong]]),
    r.qs.map(q => answerCard(q, r.answers[q.n] ?? null)));
  scrollTo(0, 0);
}


// ---------------------------------------------------------------- Challenge a friend
// A student sends a friend a link for one paper. On the challenge page each person shows as waiting, sitting (the
// clock and how many they have answered) or done (the score). Another person's ticks show only to someone who has
// already finished that paper and is not sitting it now, so nobody can copy from a friend sitting at the same time.
const challengeLink = id => `${location.origin}${location.pathname}?challenge=${id}`;
async function challengeFriend(set, title, btn = null) {
  if (btn) btn.disabled = true;
  const { data: id, error } = await sb.rpc('ex_challenge_make', { p_set: set, p_title: title });
  if (btn) btn.disabled = false;
  if (error) { toast(errText(error), 'bad'); return; }
  trackUse('challenge:make');
  const url = challengeLink(id);
  // new look: stay on this page after sharing (the paper is still to be taken); the button becomes a link to the challenge
  const after = () => {
    if (!PREVIEW || !btn?.isConnected) { location.href = url; return; }
    try { sessionStorage.setItem('challenge_for', JSON.stringify({ id, set })); } catch { /* private mode */ }
    btn.replaceWith(h('a', { class: 'btn ghost challenge-btn', href: url }, icon('people'), h('span', {}, tr('চ্যালেঞ্জের পাতা দেখুন', 'Open the challenge'))));
  };
  try { if (navigator.share) { await navigator.share({ title, text: tr(`${title}: আমার সাথে পাল্লা দাও, নির্ণায়ক-এ`, `${title}: take me on at Nirnayok`), url }); after(); return; } } catch (e) { if (e?.name === 'AbortError') { after(); return; } }
  try { await navigator.clipboard.writeText(url); toast(tr('চ্যালেঞ্জের লিংক কপি হয়েছে। বন্ধুকে পাঠান।', 'Challenge link copied. Send it to your friend.'), 'good'); } catch { prompt(tr('লিংকটি কপি করুন', 'Copy this link'), url); }
  after();
}
function challengeRow(r) {
  let mine = null; try { mine = JSON.parse(sessionStorage.getItem('challenge_for') || 'null'); } catch { /* none */ }
  const from = mine && mine.set && r.set && mine.set.replace(/-en$/, '') === r.set.replace(/-en$/, '') ? mine.id : null;
  return h('div', { class: 'card challenge-strip' }, icon('people'),
    h('span', { class: 'grow' }, from ? tr('আপনার চ্যালেঞ্জের ফল দেখুন', 'See how your challenge stands') : tr('একই প্রশ্নে বন্ধুর সাথে পাল্লা দিন', 'Take on a friend with the same paper')),
    from ? h('a', { class: 'btn small', href: `practice.html?challenge=${from}` }, tr('চ্যালেঞ্জ', 'Challenge'))
      : h('button', { class: 'btn small', onclick: ev => challengeFriend(r.set, r.title, ev.currentTarget) }, tr('চ্যালেঞ্জ করুন', 'Challenge')));
}
async function renderChallenge(id) {
  const box = h('div', {}, h('div', { class: 'center' }, h('span', { class: 'spin' })));
  put(head(tr('চ্যালেঞ্জ', 'Challenge'), 'index.html', tr('হোম', 'Home')), box);
  const j = await sb.rpc('ex_challenge_join', { p_id: id });
  if (j.error) { box.replaceChildren(h('div', { class: 'card warn' }, errText(j.error))); return; }
  const keys = new Map();
  const clock = d => { const s = Math.max(0, Math.floor((new Date(d) - Date.now()) / 1000)); return `${bnNum(String(Math.floor(s / 60)).padStart(2, '0'))}:${bnNum(String(s % 60).padStart(2, '0'))}`; };
  let t = null;
  const load = async () => {
    if (t && !box.isConnected) { clearTimeout(t); return; }
    const { data: c, error } = await sb.rpc('ex_challenge_view', { p_id: id });
    if (error) { box.replaceChildren(h('div', { class: 'card warn' }, errText(error))); clearTimeout(t); box.dataset.stop = '1'; return; }
    const set = setOf(c.set), base = set && isTwin(set) ? setOf(c.set.replace(/-en$/, '')) : set, en = base && twinOf(base);
    const need = [...new Set(c.people.flatMap(p => p.live?.qids || []))].filter(q => !keys.has(q) && /^[0-9a-f-]{36}$/.test(q));
    if (need.length) (await questionsByIds(need).catch(() => [])).forEach(q => keys.set(String(q.id), q.a));
    const meP = c.people.find(p => p.me), started = !!(meP?.done || meP?.live);
    const running = (() => { let c = null; try { c = JSON.parse(localStorage.getItem(CUR) || 'null'); } catch { /* none */ } return c?.v === 2 && c.user === user.id && Date.now() < c.deadline ? c : null; })();
    const go = v => {
      if (running) { toast(tr('আগে চলমান পরীক্ষাটি শেষ করুন।', 'Finish the test you have open first.'), 'bad'); return; }
      sessionStorage.setItem('challenge_for', JSON.stringify({ id, set: v.id })); trackUse('challenge:start');
      startSet(v, UNIS[v.uni] ? v.uni : (v.pattern?.also || []).find(k => UNIS[k]) || 'agri');
    };
    const sorted = [...c.people].sort((a, b) => (b.done ? b.done.score : -1e9) - (a.done ? a.done.score : -1e9));
    box.replaceChildren(
      h('div', { class: 'card chal-head' }, h('div', { class: 'small muted' }, tr(`${c.people.find(p => p.host)?.name || ''} চ্যালেঞ্জ দিয়েছে`, `Challenge from ${c.people.find(p => p.host)?.name || ''}`)),
        h('h2', {}, c.title || set?.label || ''),
        !set ? h('p', { class: 'muted' }, tr('এই প্রশ্নপত্র এখন পাওয়া যাচ্ছে না।', 'This paper is not available now.'))
          : PREVIEW && running ? h('div', { class: 'stack' }, h('p', { class: 'small muted' }, tr('আপনার একটি পরীক্ষা খোলা আছে। সেটি শেষ করে এই চ্যালেঞ্জ দিন।', 'You have a test open. Finish it, then take this challenge.')),
              h('a', { class: 'btn', href: 'practice.html' }, icon('play'), h('span', {}, tr('চলমান পরীক্ষায় ফিরুন', 'Back to the open test'))))
          : PREVIEW && meP?.live ? h('div', { class: 'stack' }, h('p', { class: 'small muted' }, tr('আপনি এখন এই পরীক্ষা দিচ্ছেন।', 'You are sitting this paper now.')), h('a', { class: 'btn', href: 'practice.html' }, tr('পরীক্ষায় ফিরুন', 'Back to the test')))
          : PREVIEW && meP?.done ? h('div', { class: 'stack' }, h('p', { class: 'small muted' }, tr('আপনি এই প্রশ্নপত্র আগে দিয়েছেন, নিচে আপনার শেষ নম্বর। চাইলে আবার দিন, নতুন নম্বরটি দেখাবে।', 'You took this paper before; your latest score is below. Take it again and the new score shows.')),
              h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, en ? h('button', { class: 'btn ghost', onclick: () => go(en) }, tr('আবার দিন (ইংরেজি)', 'Again (English)')) : null,
                h('button', { class: 'btn ghost', onclick: () => go(base || set) }, en ? tr('আবার দিন (বাংলা)', 'Again (Bangla)') : tr('আবার দিন', 'Take it again'))))
          : started ? h('p', { class: 'small muted' }, meP.live ? tr('আপনি এখন এই পরীক্ষা দিচ্ছেন।', 'You are sitting this paper now.') : tr('আপনি দিয়েছেন। বন্ধুরা দিলে এখানে ফল আসবে।', 'You have taken it. Friends\' scores appear here.'))
          : h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, en ? h('button', { class: 'btn', onclick: () => go(en) }, tr('ইংরেজি ভার্সন', 'English Version')) : null,
              h('button', { class: en ? 'btn ghost' : 'btn', onclick: () => go(base || set) }, en ? tr('বাংলা ভার্সন', 'Bangla Version') : tr('পরীক্ষা দিন', 'Start'))),
        h('div', { class: 'row', style: 'gap:8px;margin-top:10px' }, h('button', { class: 'btn ghost small', onclick: async () => {
          const url = challengeLink(id);
          try { if (navigator.share) { await navigator.share({ title: c.title, url }); return; } } catch (e) { if (e?.name === 'AbortError') return; }
          try { await navigator.clipboard.writeText(url); toast(tr('লিংক কপি হয়েছে', 'Link copied'), 'good'); } catch { prompt('', url); }
        } }, icon('share'), h('span', {}, tr('আরও বন্ধুকে পাঠান', 'Invite more friends'))))),
      h('p', { class: 'small muted' }, c.sitting ? tr('আপনি এখন এই পরীক্ষা দিচ্ছেন, তাই অন্যদের উত্তর দেখা যাবে না।', 'You are sitting this paper, so others\' answers are hidden.')
        : c.finished ? tr('আপনি দিয়েছেন, তাই কেউ এখন দিলে তার প্রতিটি টিক লাইভ দেখা যাবে।', 'You have taken it, so you can watch each tick of anyone sitting it now.')
        : tr('নিজে দেওয়ার পর বন্ধুদের লাইভ টিক দেখা যাবে। একই সময়ে দিলে কেউ কারও উত্তর দেখে না।', 'After you take it you can watch friends\' ticks live. Nobody sees answers while sitting at the same time.')),
      h('div', { class: 'card chal-list' }, ...sorted.map((p, i) => {
        const L = p.live, cells = L?.qids ? L.qids.map((q, k) => { const a = L.answers?.[k + 1], key = keys.get(q); return { n: k + 1, c: a, ok: a == null || key == null ? null : a === key }; }) : null;
        return h('div', { class: `chal-p${p.me ? ' me' : ''}` },
          h('div', { class: 'chal-r' }, h('b', { class: 'lb-r' }, p.done ? bnNum(i + 1) : '–'), h('button', { class: 'chal-name', type: 'button', onclick: () => peerSheet(p.uid) }, avatarEl(p.avatar, p.name), h('span', {}, p.name, p.me ? h('span', { class: 'small muted' }, tr(' (আপনি)', ' (you)')) : null)),
            h('span', { class: 'grow' }),
            p.done ? h('b', { class: 'chal-score' }, `${bnNum(fmtMarks(p.done.score))}/${bnNum(fmtMarks(p.done.full))}`)
              : L ? h('span', { class: 'badge live' }, h('span', { class: 'live-dot on' }), h('span', {}, tr(`দিচ্ছে · ${bnNum(L.answered)}/${bnNum(L.total)} · ${clock(L.deadline)}`, `Sitting · ${L.answered}/${L.total} · ${clock(L.deadline)}`)))
              : h('span', { class: 'small muted' }, tr('এখনো দেয়নি', 'Not yet'))),
          p.done ? h('div', { class: 'small muted' }, tr(`সঠিক ${bnNum(p.done.right)} · ভুল ${bnNum(p.done.wrong)} · বাদ ${bnNum(p.done.skip)}`, `Correct ${p.done.right} · Wrong ${p.done.wrong} · Skipped ${p.done.skip}`)) : null,
          cells ? h('div', { class: 'live-grid' }, ...cells.map(x => h('span', { class: `lv${x.c == null ? '' : x.ok === true ? ' ok' : x.ok === false ? ' no' : ' on'}` }, h('i', {}, bnNum(x.n)), x.c != null ? h('b', {}, labelsFor(lang)[x.c] || '?') : null))) : null);
      })));
  };
  await load();
  const next = () => {
    if (!box.isConnected || box.dataset.stop) return;
    const busy = box.querySelector('.badge.live');   // someone is sitting it now
    t = setTimeout(async () => { if (document.visibilityState === 'visible') await load().catch(() => {}); next(); }, busy ? 5000 : 30000);
  };
  next();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && box.isConnected) load().catch(() => {}); });
}

// ---------------------------------------------------------------- start
async function main() {
  if (onPapers && !PREVIEW) { location.replace('practice.html#bank'); return; }
  user = configured ? await getUser() : null;   // a dropped connection shows Try again, not the sign-in screen
  profile = user ? await getProfile(user).catch(() => null) : null;
  renderTopbar(user, profile);
  app.replaceChildren();
  if (!user && PREVIEW && qparam('challenge')) { put(h('div', { class: 'card center join-card gate' }, icon('people'), h('h1', {}, 'বন্ধু আপনাকে চ্যালেঞ্জ দিয়েছে'), h('p', { class: 'muted' }, 'একই প্রশ্নপত্রে পরীক্ষা দিয়ে নম্বর মিলিয়ে দেখুন। শুরু করতে সাইন ইন করুন।'), h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যান'))); return; }
  if (!user) { put(h('div', { class: 'card center join-card gate' }, icon('lock'), h('h1', {}, onPapers ? 'প্রশ্নব্যাংক' : 'অনুশীলন'), h('p', { class: 'muted' }, 'বিগত বছরের প্রশ্ন আর অনুশীলনের জন্য সাইন ইন করুন।'), h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যান'))); return; }
  // an examiner can open the student view for this tab (to check what students see); their tests save to their own account
  if (qparam('as') === 'student') sessionStorage.setItem('as_student', '1');
  if (isExaminer(profile) && sessionStorage.getItem('as_student') !== '1' && !(PREVIEW && qparam('challenge'))) { put(h('div', { class: 'card center join-card gate' }, icon('lock'), h('h1', {}, 'অনুশীলন শিক্ষার্থীদের জন্য'), h('p', { class: 'muted' }, 'পরীক্ষক হিসেবে আপনি পরীক্ষা নিন, দিন না। প্রশ্নপত্র বানাতে বা দেখতে পরীক্ষা পাতায় যান।'), h('a', { class: 'btn', href: 'admin.html' }, 'পরীক্ষা পাতা'), h('a', { class: 'small', href: `${location.pathname}${location.search ? `${location.search}&` : '?'}as=student` }, 'শিক্ষার্থীর চোখে দেখুন'))); return; }
  const cur = load(CUR, null), curA = load(CUR_A, null), unsent = load(UNSENT, null);
  if (cur && curA?.at === cur.deadline) cur.answers = curA.a || cur.answers;
  if (unsent?.user === user.id) sendResult(unsent.p).catch(() => {});
  [sets, seen] = await Promise.all([bankSets().catch(e => { toast(errText(e), 'bad'); return []; }), seenMap().catch(() => new Map())]);
  const chalFirst = PREVIEW && qparam('challenge') && cur && Date.now() < cur.deadline;   // the challenge page shows a way back to the open test
  if (cur?.v === 2 && cur.user === user.id && !chalFirst) {
    // a test left open on this phone: finish it if its time ran out, else carry on. If the saved copy is broken, drop it so the page still opens.
    try { test = cur; if (Date.now() >= cur.deadline) return await finishTest(true); liveWatch(); liveSend(true); return renderTest(); }
    catch (e) { console.warn('saved test dropped', e); test = null; localStorage.removeItem(CUR); localStorage.removeItem(CUR_A); document.body.classList.remove('in-exam'); }
  }
  const mode = qparam('mode'), uni = qparam('uni');
  trackUse(onPapers && !mode ? 'papers' : `practice:${mode || (qparam('challenge') ? 'challenge' : qparam('set') ? 'set' : qparam('view') ? 'view' : UNIS[uni] ? 'uni' : 'home')}`);
  if (mode === 'quick') return renderQuick(uni);
  if (mode === 'chapter') return renderChapter();
  if (mode === 'custom') return renderCustom(UNIS[uni] ? uni : '', (qparam('ch') || '').split(',').filter(c => CHAPTER_NAME[c]));
  if (mode === 'ai') return renderAi(uni);
  if (mode === 'model') return renderModel(uni);
  if (mode === 'mistakes') return renderMistakes();
  if (mode === 'track') return renderTracks(qparam('t'));
  if (qparam('challenge')) return renderChallenge(qparam('challenge'));
  if (qparam('set')) return renderShared(qparam('set'));
  if (qparam('view')) return renderView(qparam('view'));
  if (UNIS[uni]) return renderUni(uni);
  renderHome();
}

main().catch(pageFailed);
