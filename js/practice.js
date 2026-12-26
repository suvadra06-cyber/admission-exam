// Practice: tests from real past questions (question bank) and new AI papers, in each university's pattern.
// Runs in the browser; the test in progress and the history are kept on this device.
import { mathEl } from './math.js';
import { $, $$, h, configured, getUser, getProfile, renderTopbar, signIn, googleIcon, toast, errText, labelsFor, bnNum, fmtMarks, APP_VERSION } from './common.js';
import { callHelper } from './aihelper.js';
import { startGuard } from './guard.js';
import { SUBJECTS, SUBJECT_ORDER, CHAPTERS, CHAPTER_NAME, UNIS } from './syllabus.js';

const app = $('#app');
const add = (el, ...xs) => el.append(...xs.flat().filter(x => x != null && x !== false));
const put = (...xs) => add(app, ...xs);
const L = labelsFor('bn');
const CUR = 'practice_cur', LAST = 'practice_last', HIST = 'practice_hist', PREF = 'practice_pref';
const MODES = [['quick', 'দ্রুত পরীক্ষা'], ['set', 'পূর্ণ সেট'], ['chapter', 'অধ্যায়'], ['ai', 'AI নতুন প্রশ্ন']];

let bank = null, user = null;
let pref = { uni: 'jnu', mode: 'quick', n: 25, from: 'uni', opt: 'math', chapters: [], aiN: 15 };
let test = null, timerId = null, guard = null;

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full */ } };

function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Subjects of this test, with the one chosen from math/bio when the test lets you pick.
function subjectsOf(u, opt) {
  return SUBJECT_ORDER.filter(s => u.subj[s] && (!u.pick || !u.pick.includes(s) || s === opt));
}

function pool(uniKey, from) {
  const sets = new Set(bank.sets.filter(s => from === 'all' || s.uni === uniKey).map(s => s.id));
  return bank.questions.filter(q => sets.has(q.set));
}

// Share n questions among subjects by the test's weights, never more than a subject has.
function allocate(weights, avail, n) {
  const keys = Object.keys(weights).filter(k => avail[k] > 0);
  const out = Object.fromEntries(keys.map(k => [k, 0]));
  let left = Math.min(n, keys.reduce((t, k) => t + avail[k], 0));
  while (left > 0) {
    const open = keys.filter(k => out[k] < avail[k]);
    const k = open.sort((a, b) => out[a] / weights[a] - out[b] / weights[b])[0];
    out[k]++; left--;
  }
  return out;
}

function minutesFor(u, n) { return Math.max(5, Math.ceil(n * u.min / u.of)); }
const setOf = id => bank.sets.find(s => s.id === id);

// ---------- setup ----------
function renderSetup() {
  stopTimer();
  const u = UNIS[pref.uni];
  app.innerHTML = '';
  const uniTabs = h('div', { class: 'tabs' }, ...Object.entries(UNIS).map(([k, x]) =>
    h('button', { class: `tab${k === pref.uni ? ' on' : ''}`, onclick: () => { pref.uni = k; pref.chapters = []; savePref(); renderSetup(); } }, x.short)));
  const facts = h('div', { class: 'facts' },
    h('span', { class: 'badge gray' }, `প্রতি প্রশ্নে ${bnNum(fmtMarks(u.mark))}`),
    h('span', { class: 'badge gray' }, u.neg ? `ভুলে −${bnNum(fmtMarks(u.neg))}` : 'ভুলে কাটা নেই'),
    h('span', { class: 'badge gray' }, `${bnNum(u.of)} প্রশ্ন ${bnNum(u.min)} মিনিট`));
  const modeTabs = h('div', { class: 'tabs' }, ...MODES.map(([k, name]) =>
    h('button', { class: `tab${k === pref.mode ? ' on' : ''}`, onclick: () => { pref.mode = k; savePref(); renderSetup(); } }, name)));
  const panel = h('div', { class: 'card pr-panel' });
  ({ quick: quickPanel, set: setPanel, chapter: chapterPanel, ai: aiPanel })[pref.mode](panel, u);
  put(h('h2', { class: 'pr-title' }, u.name), uniTabs, facts, modeTabs, panel, historyBox());
}

function savePref() { save(PREF, pref); }

function optChooser(u, onchange) {
  if (!u.pick) return null;
  return h('div', { class: 'chips' }, ...u.pick.map(s => h('button', {
    class: `chip${pref.opt === s ? ' on' : ''}`,
    onclick: () => { pref.opt = s; savePref(); onchange(); },
  }, SUBJECTS[s])));
}

function fromChooser(onchange) {
  return h('div', { class: 'chips' }, ...[['uni', 'এই পরীক্ষার প্রশ্ন'], ['all', 'সব প্রশ্ন ব্যাংক']].map(([k, t]) =>
    h('button', { class: `chip${pref.from === k ? ' on' : ''}`, onclick: () => { pref.from = k; savePref(); onchange(); } }, t)));
}

function quickPanel(panel, u) {
  const redo = () => renderSetup();
  const subs = subjectsOf(u, pref.opt);
  const qs = pool(pref.uni, pref.from).filter(q => subs.includes(q.s));
  const full = subs.reduce((t, s) => t + u.subj[s], 0);
  const sizes = [10, 25, 50, full].filter((v, i, a) => a.indexOf(v) === i);
  if (!sizes.includes(pref.n)) pref.n = 25;
  add(panel, 
    optChooser(u, redo),
    fromChooser(redo),
    h('div', { class: 'chips' }, ...sizes.map(n => h('button', {
      class: `chip${pref.n === n ? ' on' : ''}`, onclick: () => { pref.n = n; savePref(); redo(); },
    }, n === full ? `পূর্ণ (${bnNum(n)})` : bnNum(n)))),
    h('p', { class: 'muted small' }, `ব্যাংকে ${bnNum(qs.length)}টি প্রশ্ন`),
    h('button', { class: 'btn omr big', disabled: !qs.length, onclick: () => {
      const avail = Object.fromEntries(subs.map(s => [s, qs.filter(q => q.s === s).length]));
      const share = allocate(Object.fromEntries(subs.map(s => [s, u.subj[s]])), avail, pref.n);
      const picked = subs.flatMap(s => shuffle(qs.filter(q => q.s === s)).slice(0, share[s] || 0));
      startTest({ title: `${u.short}: দ্রুত পরীক্ষা`, questions: picked });
    } }, 'শুরু'));
}

function setPanel(panel, u) {
  const sets = bank.sets.filter(s => s.uni === pref.uni).sort((a, b) => b.year - a.year || a.label.localeCompare(b.label));
  if (!sets.length) { add(panel, h('p', { class: 'muted' }, 'এই পরীক্ষার কোনো সেট এখনো নেই।')); return; }
  add(panel, h('div', { class: 'pr-sets' }, ...sets.map(s => {
    const qs = bank.questions.filter(q => q.set === s.id);
    return h('div', { class: 'pr-set' },
      h('div', {}, h('b', {}, s.label), h('div', { class: 'small muted' }, `${bnNum(qs.length)}টি প্রশ্ন · `,
        h('a', { href: s.src, target: '_blank', rel: 'noopener' }, 'উৎস'))),
      h('button', { class: 'btn omr small', onclick: () => startTest({ title: s.label, questions: qs, set: s.id }) }, 'শুরু'));
  })));
}

function chapterPicker(subs, counts) {
  const box = h('div', { class: 'pr-chapters' });
  const chosen = new Set(pref.chapters);
  for (const s of subs) {
    const list = CHAPTERS[s].filter(([code]) => !counts || counts[code]);
    if (!list.length) continue;
    const boxes = list.map(([code, name]) => h('label', { class: 'pr-ch' },
      h('input', { type: 'checkbox', checked: chosen.has(code), onchange: ev => {
        ev.target.checked ? chosen.add(code) : chosen.delete(code);
        pref.chapters = [...chosen]; savePref(); refreshCount();
      } }),
      h('span', {}, name), counts ? h('span', { class: 'n' }, bnNum(counts[code])) : null));
    const all = h('button', { class: 'chip', onclick: () => {
      const on = !list.every(([c]) => chosen.has(c));
      list.forEach(([c]) => on ? chosen.add(c) : chosen.delete(c));
      boxes.forEach((b, i) => { b.querySelector('input').checked = chosen.has(list[i][0]); });
      pref.chapters = [...chosen]; savePref(); refreshCount();
    } }, 'সব');
    add(box, h('details', { class: 'pr-subj', open: list.some(([c]) => chosen.has(c)) },
      h('summary', {}, SUBJECTS[s], all), ...boxes));
  }
  let refreshCount = () => {};
  box.onCount = f => { refreshCount = f; };
  return box;
}

function chapterPanel(panel, u) {
  const qs = pool(pref.uni, pref.from);
  const counts = {};
  qs.forEach(q => { counts[q.ch] = (counts[q.ch] || 0) + 1; });
  const subs = SUBJECT_ORDER.filter(s => qs.some(q => q.s === s));
  const picker = chapterPicker(subs, counts);
  const info = h('p', { class: 'muted small' });
  const start = h('button', { class: 'btn omr big' }, 'শুরু');
  const sizes = [10, 25, 50, 100];
  if (!sizes.includes(pref.n)) pref.n = 25;
  const sizeChips = h('div', { class: 'chips' }, ...sizes.map(n => h('button', {
    class: `chip${pref.n === n ? ' on' : ''}`, onclick: ev => {
      pref.n = n; savePref();
      sizeChips.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === ev.target));
      upd();
    },
  }, bnNum(n))));
  const upd = () => {
    const sel = qs.filter(q => pref.chapters.includes(q.ch));
    info.textContent = `${bnNum(sel.length)}টি প্রশ্ন বাছাই হয়েছে`;
    start.disabled = !sel.length;
  };
  picker.onCount(upd);
  start.onclick = () => {
    const sel = qs.filter(q => pref.chapters.includes(q.ch));
    const picked = shuffle(sel).slice(0, pref.n);
    picked.sort((a, b) => SUBJECT_ORDER.indexOf(a.s) - SUBJECT_ORDER.indexOf(b.s));
    startTest({ title: `${u.short}: অধ্যায় ভিত্তিক`, questions: picked });
  };
  add(panel, fromChooser(() => renderSetup()), picker, sizeChips, info, start);
  upd();
}

function aiPanel(panel, u) {
  if (!configured || !user) {
    add(panel, h('p', {}, 'AI দিয়ে নতুন প্রশ্নপত্র বানাতে সাইন ইন করুন।'),
      h('button', { class: 'btn big', onclick: () => signIn('examinee') }, googleIcon(), 'Sign in with Google'));
    return;
  }
  const subs = subjectsOf(u, pref.opt);
  const picker = chapterPicker(subs, null);
  const info = h('p', { class: 'muted small' });
  const start = h('button', { class: 'btn omr big' }, 'প্রশ্নপত্র বানাও');
  const sizes = [15, 30];
  if (!sizes.includes(pref.aiN)) pref.aiN = 15;
  const sizeChips = h('div', { class: 'chips' }, ...sizes.map(n => h('button', {
    class: `chip${pref.aiN === n ? ' on' : ''}`, onclick: ev => {
      pref.aiN = n; savePref();
      sizeChips.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === ev.target));
    },
  }, `${bnNum(n)}টি প্রশ্ন`)));
  const upd = () => {
    const n = pref.chapters.filter(c => subs.some(s => CHAPTERS[s].some(([x]) => x === c))).length;
    info.textContent = n ? `${bnNum(n)}টি অধ্যায়` : 'অধ্যায় বাছাই করুন';
    start.disabled = !n;
  };
  picker.onCount(upd);
  start.onclick = () => makeAiPaper(u, subs, start, info);
  add(panel, optChooser(u, () => renderSetup()), picker, sizeChips, info, start);
  upd();
}

async function makeAiPaper(u, subs, btn, info) {
  const chosen = subs.map(s => ({ s, chapters: CHAPTERS[s].filter(([c]) => pref.chapters.includes(c)) })).filter(x => x.chapters.length);
  const share = allocate(Object.fromEntries(chosen.map(x => [x.s, u.subj[x.s]])), Object.fromEntries(chosen.map(x => [x.s, 99])), pref.aiN);
  // calls of at most 15 questions each
  const calls = [];
  let cur = [], size = 0;
  for (const x of chosen) {
    let n = share[x.s];
    while (n > 0) {
      const take = Math.min(n, 15 - size);
      cur.push({ s: x.s, n: take, chapters: x.chapters.map(([code, name]) => ({ code, name })) });
      size += take; n -= take;
      if (size === 15) { calls.push(cur); cur = []; size = 0; }
    }
  }
  if (cur.length) calls.push(cur);
  const real = pool(pref.uni, 'uni');
  const examples = shuffle(real.filter(q => chosen.some(x => x.s === q.s))).slice(0, 10).map(q => ({ q: q.q, o: q.o }));
  btn.disabled = true;
  const t0 = Date.now();
  const tick = setInterval(() => { info.textContent = `AI প্রশ্ন বানাচ্ছে… ${bnNum(Math.round((Date.now() - t0) / 1000))} সেকেন্ড`; }, 500);
  try {
    const results = await Promise.all(calls.map(want => callWithRetry({ mode: 'paper', uni: u.name, want, examples })));
    const questions = results.flatMap(r => r.questions || []).map((q, i) => ({ ...q, set: null, ai: true, id: `ai${i}` }));
    if (!questions.length) throw new Error('AI কোনো প্রশ্ন দেয়নি। আবার চেষ্টা করুন।');
    questions.sort((a, b) => SUBJECT_ORDER.indexOf(a.s) - SUBJECT_ORDER.indexOf(b.s));
    startTest({ title: `${u.short}: AI প্রশ্নপত্র`, questions, ai: true });
  } catch (e) {
    toast(errText(e), 'bad');
    info.textContent = errText(e);
    btn.disabled = false;
  } finally { clearInterval(tick); }
}

async function callWithRetry(body) {
  try { return await callHelper(body); } catch (e) {
    if (!e.retry) throw e;
    return callHelper(body);
  }
}

function historyBox() {
  const hist = load(HIST, []);
  if (!hist.length) return null;
  const last = load(LAST, null);
  return h('div', { class: 'pr-hist' }, h('h3', {}, 'আগের পরীক্ষা'),
    ...hist.slice(0, 10).map((r, i) => h('div', { class: 'pr-hrow' },
      h('span', { class: 'small' }, new Date(r.at).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })),
      h('span', { class: 'name' }, r.title),
      h('b', {}, `${bnNum(fmtMarks(r.score))}/${bnNum(fmtMarks(r.full))}`),
      i === 0 && last ? h('button', { class: 'btn ghost small', onclick: () => renderResult(last) }, 'দেখো') : null)));
}

// ---------- test ----------
function startTest({ title, questions, set = null, ai = false }) {
  if (!questions.length) { toast('কোনো প্রশ্ন পাওয়া যায়নি।', 'bad'); return; }
  const u = UNIS[pref.uni];
  const qs = questions.map((q, i) => ({ ...q, n: i + 1 }));
  test = {
    v: 1, title, uni: pref.uni, ai, set, qs, answers: {},
    mark: u.mark, neg: u.neg, deadline: Date.now() + minutesFor(u, qs.length) * 60_000,
  };
  save(CUR, test);
  renderTest();
}

function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } }

function renderTest() {
  stopTimer();
  document.body.classList.add('in-exam');
  document.getElementById('tabbar')?.remove();
  if (!guard) guard = startGuard({ name: user?.user_metadata?.full_name || '' });
  const subs = SUBJECT_ORDER.filter(s => test.qs.some(q => q.s === s));
  const submit = h('button', { class: 'btn omr', onclick: () => {
    if (submit.dataset.armed) return finishTest();
    submit.dataset.armed = '1'; submit.textContent = 'আবার চাপুন';
    setTimeout(() => { delete submit.dataset.armed; submit.textContent = 'জমা দাও'; }, 4000);
  } }, 'জমা দাও');
  const head = h('div', { class: 'exam-head' },
    h('span', { class: 'title' }, test.title, test.ai ? h('span', { class: 'badge omr', style: 'margin-left:6px' }, 'AI-তৈরি') : null),
    h('span', { class: 'timer', id: 'timer' }, '--:--'),
    h('span', { class: 'progress', id: 'progress' }),
    h('div', { class: 'spacer' }), submit);
  const tabs = subs.length > 1 ? h('div', { class: 'tabs' },
    h('button', { class: 'tab on', onclick: ev => filterSubj(null, ev.target) }, 'সব'),
    ...subs.map(s => h('button', { class: 'tab', onclick: ev => filterSubj(s, ev.target) }, SUBJECTS[s]))) : null;
  const paper = h('div', { id: 'paper' });
  const omr = h('aside', { class: 'omr' },
    h('div', { class: 'omr-title' }, h('b', {}, 'উত্তরপত্র'), h('span', {}, 'OMR ANSWER SHEET')),
    h('h4', {}, h('span', { class: 'small' }, test.title), h('span', { id: 'omr-count' })));
  for (const s of subs) {
    const list = test.qs.filter(q => q.s === s);
    add(paper, h('h3', { class: 'sec-title', dataset: { sec: s } }, SUBJECTS[s], h('span', { class: 'badge gray' }, `${bnNum(list.length)}টি`)));
    list.forEach(q => add(paper, questionCard(q)));
    add(omr, h('div', { class: 'omr-sec' }, SUBJECTS[s]));
    const grid = h('div', { class: 'omr-grid', style: `--rows:${Math.min(25, Math.ceil(list.length / 2))}` });
    for (const q of list) {
      add(grid, h('div', { class: 'omr-row', id: `omr-${q.n}` },
        h('span', { class: 'n', onclick: () => document.getElementById(`q-${q.n}`)?.scrollIntoView({ behavior: 'smooth' }) }, bnNum(q.n)),
        ...L.map((l, i) => h('span', { class: 'bubble sm', dataset: { i }, onclick: () => choose(q, i) }, l))));
    }
    add(omr, grid);
  }
  app.innerHTML = '';
  put(head, ...(tabs ? [tabs] : []), h('div', { class: 'exam-layout' }, paper, omr));
  test.qs.forEach(refreshQ);
  refreshCount();
  tick();
  timerId = setInterval(tick, 500);
  window.scrollTo(0, 0);
}

function questionCard(q) {
  return h('div', { class: 'qcard', id: `q-${q.n}`, dataset: { sec: q.s } },
    h('div', { class: 'qtop' },
      h('span', { class: 'qnum' }, `${bnNum(q.n)}.`),
      mathEl('div', { class: 'qbody', style: 'flex:1' }, q.q),
      h('span', { class: 'lockmark', id: `lock-${q.n}` })),
    h('div', { class: 'opts' }, ...L.map((l, i) => h('div', { class: 'opt', dataset: { i }, onclick: () => choose(q, i) },
      h('span', { class: 'bubble', dataset: { i } }, l), mathEl('span', {}, q.o[i] || '')))));
}

function filterSubj(s, btn) {
  $$('.tab').forEach(t => t.classList.toggle('on', t === btn));
  $$('#paper [data-sec]').forEach(el => el.classList.toggle('hidden', s != null && el.dataset.sec !== s));
}

function choose(q, i) {
  if (!test || test.done) return;
  if (test.answers[q.n] != null) { toast('এই উত্তর বদলানো যাবে না।'); return; }
  if (Date.now() >= test.deadline) { finishTest(); return; }
  test.answers[q.n] = i;
  save(CUR, test);
  refreshQ(q);
  refreshCount();
}

function refreshQ(q) {
  const c = test.answers[q.n];
  const locked = c != null;
  for (const root of [document.getElementById(`q-${q.n}`), document.getElementById(`omr-${q.n}`)]) {
    if (!root) continue;
    root.classList.toggle('locked', locked);
    root.querySelectorAll('.bubble').forEach(b => b.classList.toggle('filled', locked && Number(b.dataset.i) === c));
    root.querySelectorAll('.opt').forEach(o => o.classList.toggle('chosen', locked && Number(o.dataset.i) === c));
  }
  const lm = document.getElementById(`lock-${q.n}`);
  if (lm) lm.textContent = locked ? '🔒' : '';
}

function refreshCount() {
  const n = Object.keys(test.answers).length, total = test.qs.length;
  const p = $('#progress'); if (p) p.textContent = `${bnNum(n)}/${bnNum(total)}`;
  const c = $('#omr-count'); if (c) c.textContent = `${bnNum(n)}/${bnNum(total)}`;
}

function tick() {
  const ms = test.deadline - Date.now();
  const t = $('#timer');
  if (t) {
    const s = Math.max(0, Math.floor(ms / 1000));
    t.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    t.classList.toggle('low', s <= 300);
  }
  if (ms <= 0) finishTest(true);
}

function finishTest(auto) {
  if (!test || test.done) return;
  stopTimer();
  test.done = true;
  guard?.stop(); guard = null;
  document.body.classList.remove('in-exam');
  if (auto) toast('সময় শেষ।');
  let right = 0, wrong = 0;
  for (const q of test.qs) {
    const c = test.answers[q.n];
    if (c == null) continue;
    c === q.a ? right++ : wrong++;
  }
  const r = {
    ...test, at: Date.now(), right, wrong, skipped: test.qs.length - right - wrong,
    score: Math.round((right * test.mark - wrong * test.neg) * 100) / 100,
    full: Math.round(test.qs.length * test.mark * 100) / 100,
  };
  const hist = load(HIST, []);
  hist.unshift({ at: r.at, title: r.title, score: r.score, full: r.full });
  save(HIST, hist.slice(0, 30));
  save(LAST, r);
  localStorage.removeItem(CUR);
  test = null;
  renderResult(r);
}

// ---------- result ----------
function renderResult(r) {
  stopTimer();
  app.innerHTML = '';
  const subs = SUBJECT_ORDER.filter(s => r.qs.some(q => q.s === s));
  put(
    h('h2', { class: 'pr-title' }, r.title, r.ai ? h('span', { class: 'badge omr', style: 'margin-left:6px' }, 'AI-তৈরি') : null),
    h('div', { class: 'score-hero' },
      h('div', { class: 'stat main' }, h('div', { class: 'v' }, bnNum(fmtMarks(r.score))), h('div', { class: 'k' }, `${bnNum(fmtMarks(r.full))} এর মধ্যে`)),
      h('div', { class: 'stat' }, h('div', { class: 'v', style: 'color:var(--good)' }, bnNum(r.right)), h('div', { class: 'k' }, 'সঠিক')),
      h('div', { class: 'stat' }, h('div', { class: 'v', style: 'color:var(--bad)' }, bnNum(r.wrong)), h('div', { class: 'k' }, 'ভুল')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, bnNum(r.skipped)), h('div', { class: 'k' }, 'উত্তর নেই'))),
    subs.length > 1 ? h('div', { class: 'sec-list' }, ...subs.map(s => {
      const list = r.qs.filter(q => q.s === s);
      const ok = list.filter(q => r.answers[q.n] === q.a).length;
      const bad = list.filter(q => r.answers[q.n] != null && r.answers[q.n] !== q.a).length;
      return h('div', { class: 'sec-item' }, h('span', { class: 'name' }, SUBJECTS[s]),
        h('span', { class: 'small muted' }, `${bnNum(ok)} সঠিক, ${bnNum(bad)} ভুল, ${bnNum(list.length)}টির মধ্যে`));
    })) : null,
    h('div', { class: 'row', style: 'margin:14px 0' },
      h('button', { class: 'btn omr', onclick: () => { history.replaceState(null, '', 'practice.html'); renderSetup(); } }, 'নতুন পরীক্ষা')));
  const filters = h('div', { class: 'filters' }, ...[['all', 'সব'], ['wrong', 'ভুল'], ['skip', 'উত্তর নেই']].map(([k, t], i) =>
    h('button', { class: `tab${i === 0 ? ' on' : ''}`, onclick: ev => {
      $$('.filters .tab').forEach(b => b.classList.toggle('on', b === ev.target));
      $$('.pr-ans').forEach(c => c.classList.toggle('hidden', k !== 'all' && c.dataset.kind !== k));
    } }, t)));
  put(filters);
  for (const q of r.qs) {
    const c = r.answers[q.n];
    const kind = c == null ? 'skip' : c === q.a ? 'right' : 'wrong';
    const set = q.set ? setOf(q.set) : null;
    put(h('div', { class: 'qcard locked pr-ans', dataset: { kind } },
      h('div', { class: 'qtop' },
        h('span', { class: 'qnum' }, `${bnNum(q.n)}.`),
        mathEl('div', { class: 'qbody', style: 'flex:1' }, q.q),
        h('span', { class: `badge ${kind === 'right' ? 'good' : kind === 'wrong' ? 'omr' : 'gray'}` },
          kind === 'right' ? 'সঠিক' : kind === 'wrong' ? 'ভুল' : 'উত্তর নেই')),
      h('div', { class: 'opts' }, ...L.map((l, i) => {
        const cls = ['opt', i === q.a ? 'is-correct' : '', i === c && i !== q.a ? 'is-wrong' : ''].join(' ');
        const bcls = ['bubble', i === c ? 'filled' : '', i === q.a ? 'correct' : '', i === c && i !== q.a ? 'wrong' : ''].join(' ');
        return h('div', { class: cls }, h('span', { class: bcls }, l), mathEl('span', {}, q.o[i] || ''));
      })),
      q.x ? mathEl('div', { class: 'small pr-sol' }, q.x) : null,
      h('div', { class: 'small muted pr-src' }, CHAPTER_NAME[q.ch] || '',
        set ? [' · ', h('a', { href: set.src, target: '_blank', rel: 'noopener' }, set.label)] : null)));
  }
  window.scrollTo(0, 0);
}

// ---------- start ----------
async function main() {
  pref = { ...pref, ...load(PREF, {}) };
  if (!UNIS[pref.uni]) pref.uni = 'jnu';
  user = configured ? await getUser().catch(() => null) : null;
  renderTopbar(user, user ? await getProfile(user).catch(() => null) : null);
  const res = await fetch(new URL(`../bank/bank.json?v=${APP_VERSION}`, import.meta.url));
  if (!res.ok) throw new Error('প্রশ্ন ব্যাংক খোলা যায়নি।');
  bank = await res.json();
  const cur = load(CUR, null);
  if (cur && cur.v === 1 && Array.isArray(cur.qs) && !cur.done) {
    test = cur;
    pref.uni = cur.uni in UNIS ? cur.uni : pref.uni;
    if (Date.now() >= test.deadline) { finishTest(true); return; }
    renderTest();
    return;
  }
  if (location.hash === '#result' && load(LAST, null)) { renderResult(load(LAST, null)); return; }
  renderSetup();
}

main().catch(e => { app.innerHTML = ''; put(h('div', { class: 'card warn' }, errText(e))); });
