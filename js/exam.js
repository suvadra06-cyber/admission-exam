import { mathEl } from './math.js';
import { sb, configured, $, $$, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox,
  fmtMarks, toast, errText, rawError, labelsFor, bnNum, serverOffset, qparam, codeFrom, sheet, enterExam, deviceId, icon, isExaminer } from './common.js';
import { photoButtons, blobToBase64 } from './photo.js';
import { trackSwitches } from './guard.js';
import { makePalette, showCard } from './qtools.js';

const app = $('#app');
const state = {
  exam: null, attempt: null, questions: [], answers: new Map(), written: new Map(), pending: new Set(), saving: new Set(),
  offset: 0, timerId: null, finishing: false,
};

function modal(title, body, buttons) {
  return new Promise(resolve => {
    let v = false;
    const close = sheet(h('div', {}, h('h3', {}, title), body,
      h('div', { class: 'actions' }, ...buttons.map(b => h('button', { class: `btn ${b.cls || ''}`, onclick: () => { v = b.value; close(); } }, b.label)))),
    { onClose: () => resolve(v) });
  });
}

const JOIN = qparam('c');
let tracker = null;
const tokenKey = () => `join_${JOIN}`;
// Kept for this tab only: once the tab is closed, the name and the link to the attempt are forgotten here.
const savedJoin = () => { try { return JSON.parse(sessionStorage.getItem(tokenKey()) || 'null'); } catch { return null; } };
const keepJoin = d => { try { sessionStorage.setItem(tokenKey(), JSON.stringify({ attempt: d.attempt, token: d.token })); } catch { /* private mode */ } };
const tok = () => state.token || null;

async function main() {
  if (!configured) { renderTopbar(null, null); app.innerHTML = ''; app.append(notConfiguredBox()); return; }
  const user = await getUser();
  state.user = user;
  const profile = await getProfile(user);
  renderTopbar(user, profile);
  app.innerHTML = '';
  if (user && isExaminer(profile)) return teacherStop();
  state.offset = await serverOffset();

  if (JOIN != null || !qparam('id')) return joinMain(user);

  const id = qparam('id');
  if (!user) {
    app.append(h('div', { class: 'card center' }, h('h2', {}, 'পরীক্ষা দিতে সাইন ইন করুন'),
      h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যান')));
    return;
  }
  const { data: exam, error } = await sb.from('ex_exams').select('*').eq('id', id).maybeSingle();
  if (error || !exam) { app.append(h('div', { class: 'card warn' }, 'পরীক্ষাটি পাওয়া যায়নি।')); return; }
  if (exam.share_code) { location.replace(`join.html?c=${exam.share_code}`); return; }
  state.exam = exam;

  const { data: att } = await sb.from('ex_attempts').select('id, finished_at').eq('exam_id', id).eq('user_id', user.id).maybeSingle();
  if (att && att.finished_at) { location.replace(`result.html?attempt=${att.id}`); return; }
  if (att) { state.attemptId = att.id; return startPaper(); }
  if (exam.status !== 'published') { app.append(h('div', { class: 'card warn' }, 'এই পরীক্ষা এখন খোলা নেই।')); return; }
  showIntro(async chosen => {
    const { data, error: err } = await sb.rpc('ex_start_attempt', { p_exam: exam.id, p_sections: chosen });
    if (err) throw err;
    state.attemptId = data.id;
  });
}

// Teachers set and run exams; they don't sit them. They get the paper and the results instead.
async function teacherStop() {
  let id = qparam('id');
  const code = JOIN != null ? codeFrom(JOIN) : null;
  if (!id && code) { const { data } = await sb.rpc('ex_join_info', { p_code: code }); id = data?.id || null; }
  app.append(h('div', { class: 'card center join-card gate' }, icon('lock'), h('h1', {}, 'পরীক্ষকরা পরীক্ষা দেন না'),
    h('p', { class: 'muted' }, 'আপনি পরীক্ষক হিসেবে সাইন ইন করেছেন। প্রশ্নপত্র উত্তরসহ দেখতে বা ফল দেখতে নিচের বোতাম চাপুন।'),
    h('div', { class: 'row', style: 'justify-content:center;gap:8px;flex-wrap:wrap' },
      id ? h('a', { class: 'btn', href: `print.html?exam=${id}` }, 'প্রশ্নপত্র দেখুন') : null,
      id ? h('a', { class: 'btn ghost', href: `admin.html?exam=${id}&tab=res` }, 'ফলাফল') : h('a', { class: 'btn', href: 'admin.html' }, 'পরীক্ষা পাতা'))));
}

// ---------------------------------------------------------------- join by link
async function joinMain(user) {
  const code = codeFrom(JOIN);
  if (!code) return joinAsk();
  const saved = savedJoin();
  const { data: info, error } = await sb.rpc('ex_join_info', { p_code: code });
  if (error) { app.append(h('div', { class: 'card warn join-card' }, errText(error)), joinBox()); return; }
  state.exam = info;
  // Resume: the signed-in account's attempt, or the attempt this phone keeps a token for.
  if (user) {
    const { data: att } = await sb.from('ex_attempts').select('id, finished_at').eq('exam_id', info.id).eq('user_id', user.id).maybeSingle();
    if (att) { state.attemptId = att.id; return att.finished_at ? goResult() : startPaper(); }
  } else if (!(qparam('again') && !saved)) {
    // the attempt of this tab, or one still running on this browser (after a crash, say)
    const { data, error: err } = await sb.rpc('ex_join_start', { p_code: code, p_name: null, p_sections: null, p_token: saved?.token || null, p_device: deviceId() });
    if (data?.attempt) { state.attemptId = data.attempt; state.token = data.token; keepJoin(data); return data.finished ? goResult() : startPaper(); }
    if (err && /already submitted/i.test(rawError(err))) { app.append(h('div', { class: 'card warn join-card' }, h('h2', {}, info.title), errText(err))); return; }
  }
  if (!info.member) { app.append(h('div', { class: 'card warn join-card' }, h('h2', {}, info.title), user ? `এই পরীক্ষা শুধু “${info.community || ''}” কমিউনিটির সদস্যদের জন্য।` : 'সাইন ইন করুন।',
    user ? null : h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যান'))); return; }
  if (info.status !== 'published') { app.append(h('div', { class: 'card warn join-card' }, 'এই পরীক্ষা এখন বন্ধ।')); return; }
  if (!user && !info.allow_guests) {
    app.append(h('div', { class: 'card center join-card' }, h('h2', {}, info.title), h('p', { class: 'muted' }, 'এই পরীক্ষা দিতে সাইন ইন লাগবে।'),
      h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যান')));
    return;
  }
  showIntro(async (chosen, name) => {
    const { data, error: err } = await sb.rpc('ex_join_start', { p_code: code, p_name: name || null, p_sections: chosen, p_token: null, p_device: deviceId() });
    if (err) throw err;
    state.attemptId = data.attempt;
    if (!user) { state.token = data.token; keepJoin(data); }
    if (data.finished) { goResult(); return 'done'; }
  }, !user);
}

function joinBox() {
  const inp = h('input', { type: 'text', placeholder: 'পরীক্ষার কোড বা লিংক', autocomplete: 'off' });
  const go = () => { const c = codeFrom(inp.value); if (c) location.href = `join.html?c=${c}`; else inp.focus(); };
  inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') go(); });
  return h('div', { class: 'card join-card' }, h('h2', {}, 'কোড দিয়ে পরীক্ষা'),
    h('div', { class: 'codebox' }, inp, h('button', { class: 'btn', onclick: go }, 'জয়েন')));
}
function joinAsk() { app.append(joinBox()); }

function goResult() {
  location.replace(state.token ? `result.html?attempt=${state.attemptId}&t=${state.token}` : `result.html?attempt=${state.attemptId}`);
}

function showIntro(begin, askName = false) {
  const e = state.exam;
  const compulsory = e.sections.filter(s => !s.group);
  const groups = Object.entries(e.pick_groups || {});
  const picks = {};
  const choice = groups.map(([g, k]) => {
    const opts = e.sections.filter(s => s.group === g);
    picks[g] = new Set();
    return h('div', { class: 'card join-card' },
      h('h2', {}, k === 1 ? 'ঐচ্ছিক বিষয় বেছে নিন' : `${bnNum(k)}টি ঐচ্ছিক বিষয় বেছে নিন`),
      h('div', { class: 'row' }, ...opts.map(s => h('label', { class: 'opt', style: 'border:1px solid var(--line)' },
        h('input', { type: k === 1 ? 'radio' : 'checkbox', name: `g_${g}`, value: s.key, onchange: ev => {
          if (k === 1) picks[g] = new Set([s.key]);
          else ev.target.checked ? picks[g].add(s.key) : picks[g].delete(s.key);
        } }),
        h('span', {}, `${s.name_bn || s.name} (${bnNum(s.count)}টি প্রশ্ন)`)))));
  });

  const nameInp = askName ? h('input', { type: 'text', placeholder: 'আপনার নাম', maxlength: 60, autocomplete: 'off' }) : null;
  const total = compulsory.reduce((n, x) => n + x.count, 0);
  const fact = (ic, t) => h('div', { class: 'fact' }, icon(ic), h('span', {}, t));
  const rules = h('div', { class: 'card join-card' },
    h('h1', {}, e.title),
    e.host ? h('div', { class: 'join-host' }, `পরীক্ষক: ${e.host}`) : null,
    e.instructions ? h('p', { class: 'intro-note' }, e.instructions) : null,
    h('div', { class: 'fact-grid' },
      fact('clock', `${bnNum(e.duration_min)} মিনিট`), fact('list', `${bnNum(e.questions ?? total)}টি প্রশ্ন`),
      fact('check', `সঠিকে +${bnNum(fmtMarks(e.marks_correct))}`), fact('cross', Number(e.marks_wrong) > 0 ? `ভুলে −${bnNum(fmtMarks(e.marks_wrong))}` : 'ভুলে কাটা নেই'),
      fact('lock', 'উত্তর একবারই'), fact('eye', 'ট্যাব বদল গোনা হয়'), e.written ? fact('camera', `লিখিত ${bnNum(e.written)}টি`) : null),
    nameInp ? h('label', { class: 'field' }, h('span', {}, 'নাম'), nameInp) : null);

  const startBtn = h('button', { class: 'btn big', onclick: async () => {
    const chosen = groups.flatMap(([g]) => [...picks[g]]);
    for (const [g, k] of groups) if (picks[g].size !== k) { toast('ঐচ্ছিক বিষয় বেছে নিন।', 'bad'); return; }
    const name = nameInp ? nameInp.value.trim() : '';
    if (nameInp && !name) { toast('আপনার নাম লিখুন।', 'bad'); nameInp.focus(); return; }
    startBtn.disabled = true;
    try { if (await begin(chosen, name) === 'done') return; } catch (err) { startBtn.disabled = false; toast(errText(err), 'bad'); return; }
    startPaper();
  } }, 'পরীক্ষা শুরু');

  const box = h('div', { class: 'center' }, startBtn);
  if (e.live && e.starts_at) {
    // everyone waits for the same moment, counted on the server's clock
    const now = () => Date.now() + state.offset, start = new Date(e.starts_at).getTime(), end = new Date(e.ends_at).getTime();
    if (now() >= end) { app.append(rules, h('div', { class: 'card warn join-card' }, 'লাইভ পরীক্ষা শেষ।')); return; }
    const n = [0, 1, 2, 3].map(() => h('b', {}, '০০'));
    const clock = h('div', { class: 'card join-card live-wait' }, h('span', { class: 'badge live' }, 'লাইভ'), h('div', { class: 'small muted' }, new Date(start).toLocaleString('bn-BD', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })),
      h('div', { class: 'count' }, ...['দিন', 'ঘণ্টা', 'মিনিট', 'সেকেন্ড'].map((t, i) => h('div', {}, n[i], h('span', {}, t)))));
    const tickWait = () => {
      const s = Math.max(0, Math.ceil((start - now()) / 1000));
      [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].forEach((v, i) => { n[i].textContent = bnNum(String(v).padStart(2, '0')); });
      startBtn.disabled = s > 0;
      if (!s) { clearInterval(t); clock.querySelector('.count').replaceWith(h('div', { class: 'live-on' }, 'পরীক্ষা চলছে')); }
    };
    const t = setInterval(tickWait, 250); app.append(rules, ...choice, clock, box); tickWait();
    return;
  }
  app.append(rules, ...choice, box);
}

async function startPaper() {
  app.innerHTML = '';
  app.append(h('div', { class: 'center muted', style: 'padding:40px' }, h('span', { class: 'spin' }), ' প্রশ্ন লোড হচ্ছে…'));
  const { data, error } = await sb.rpc('ex_join_paper', { p_attempt: state.attemptId, p_token: tok() });
  if (error) { app.innerHTML = ''; app.append(h('div', { class: 'card warn' }, errText(error))); return; }
  state.attempt = data.attempt;
  state.exam = { ...(state.exam || {}), ...data.exam };
  if (state.attempt.finished_at) return goResult();
  state.questions = data.questions || [];
  for (const a of data.answers || []) state.answers.set(a.question_id, a.choice);
  state.written = new Map(Object.entries(data.written || {}));
  if (remainingMs() <= 0) return finish(true);
  enterExam();
  renderPaper();
  showSwitches(state.attempt.tab_switches || 0);
  tracker = trackSwitches({ start: state.attempt.tab_switches || 0, onCount: showSwitches,
    send: async n => { const { error: err } = await sb.rpc('ex_tab_switch', { p_attempt: state.attemptId, p_token: tok(), p_count: n }); return !err; } });
  tick();
  state.timerId = setInterval(tick, 500);
  watchStop();
}

// An invigilator can stop a sitting from live invigilation; the paper asks every 20 seconds and then goes to the result.
function watchStop() {
  const t = setInterval(async () => {
    if (state.finishing || !document.body.classList.contains('in-exam')) { clearInterval(t); return; }
    const { data } = await sb.rpc('ex_attempt_stopped', { p_attempt: state.attemptId, p_token: tok() });
    if (data === true) { clearInterval(t); clearInterval(state.timerId); state.finishing = true; tracker?.stop(); toast('পরিদর্শক আপনার পরীক্ষা বন্ধ করেছেন। যা দিয়েছেন তা জমা হয়েছে।', 'bad'); setTimeout(goResult, 2500); }
  }, 20000);
}

function showSwitches(n) {
  const el = $('#tabcount');
  if (el) { el.textContent = `ট্যাব বদল ${bnNum(n)}`; el.hidden = !n; }
}

function remainingMs() {
  return new Date(state.attempt.deadline).getTime() - (Date.now() + state.offset);
}

function tick() {
  const ms = remainingMs();
  const t = $('#timer');
  if (t) {
    const s = Math.max(0, Math.floor(ms / 1000));
    t.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    t.classList.toggle('low', s <= 300);
  }
  if (ms <= 0 && !state.finishing) { clearInterval(state.timerId); finish(true); }
}

function sectionsInPaper() {
  return state.exam.sections.filter(s => state.attempt.sections.includes(s.key));
}

function renderPaper() {
  const e = state.exam;
  const L = labelsFor(e.option_labels);
  const secs = sectionsInPaper();
  const total = state.questions.length;

  const progress = h('span', { class: 'progress', id: 'progress' });
  // question palette: jump to any question, flag some to look at again (flags stay on this tab, answers are never changed)
  state.pal = makePalette({ key: `flags_${state.attemptId}`, jump: id => showCard(document.getElementById(`q-${id}`)),
    list: () => secs.flatMap(s => state.questions.filter(q => q.section_key === s.key).map(q => ({ id: q.id, n: q.number, sec: s.key, secName: s.name_bn || s.name,
      done: q.qtype === 'written' ? !!state.written.get(q.id) : state.answers.has(q.id) }))) });
  const head = h('div', { class: 'exam-head' },
    h('span', { class: 'title' }, e.title),
    h('span', { class: 'timer', id: 'timer' }, '--:--'),
    progress,
    h('span', { class: 'tabcount', id: 'tabcount', hidden: true }),
    h('div', { class: 'spacer' }),
    total ? state.pal.button : null,
    h('button', { class: 'btn', onclick: () => askSubmit() }, 'জমা দিন'));

  const tabs = h('div', { class: 'tabs' },
    h('button', { class: 'tab on', onclick: ev => filterSec(null, ev.target) }, 'সব'),
    ...secs.map(s => h('button', { class: 'tab', onclick: ev => filterSec(s.key, ev.target) }, s.name_bn || s.name)));

  const paper = h('div', { id: 'paper' });
  for (const s of secs) {
    const list = state.questions.filter(q => q.section_key === s.key);
    paper.append(h('h3', { class: 'sec-title', dataset: { sec: s.key } }, s.name_bn || s.name, h('span', { class: 'badge gray' }, `${bnNum(list.length)}টি`)));
    list.forEach(q => paper.append(questionCard(q, L)));
  }
  if (!total) paper.append(h('div', { class: 'card warn' }, 'এই পরীক্ষায় এখনো প্রশ্ন নেই।'));

  app.innerHTML = '';
  app.append(head, secs.length > 1 ? tabs : null || '', h('div', { class: 'exam-paper' }, paper), total ? state.pal.side : '');
  refreshAll();
}

function questionCard(q, L) {
  const showImg = q.image_url && (q.body_as_image || !q.body);
  const top = h('div', { class: 'qtop' }, h('span', { class: 'qnum' }, `${bnNum(q.number)}.`),
    h('div', { class: 'qtext' }, showImg ? null : mathEl('div', { class: 'qbody' }, q.body),
      q.image_url ? h('img', { class: 'qimg', src: q.image_url, alt: `প্রশ্ন ${bnNum(q.number)}`, loading: 'lazy' }) : null),
    q.qtype === 'written' ? h('span', { class: 'badge gray' }, `${bnNum(fmtMarks(q.marks || 1))} নম্বর`) : h('span', { class: 'lockmark', id: `lock-${q.id}` }),
    state.pal ? state.pal.flagBtn(q.id) : null);
  if (q.qtype === 'written') return h('div', { class: 'qcard written', id: `q-${q.id}`, dataset: { sec: q.section_key } }, top, writtenBox(q));
  return h('div', { class: 'qcard', id: `q-${q.id}`, dataset: { sec: q.section_key } }, top,
    h('div', { class: 'opts' }, ...L.slice(0, Math.max(4, (q.options || []).length)).map((l, i) => {
      const text = (q.options || [])[i] || '';
      return h('div', { class: 'opt', dataset: { i }, onclick: () => choose(q, i) }, h('span', { class: 'bubble', dataset: { i } }, l), mathEl('span', {}, showImg && !text ? '' : text));
    })));
}

// A written answer: photos of the page, straightened on this phone and sent one by one.
function writtenBox(q) {
  const thumbs = h('div', { class: 'w-pages' });
  const n = () => state.written.get(q.id) || 0;
  const mine = [];
  const paint = () => {
    thumbs.replaceChildren(...Array.from({ length: n() }, (_, i) => h('div', { class: 'w-page' }, mine[i] ? h('img', { src: mine[i], alt: '' }) : icon('note'), h('span', {}, `পাতা ${bnNum(i + 1)}`))),
      n() ? h('button', { class: 'linkbtn', onclick: async () => {
        const { error } = await sb.rpc('ex_written_clear', { p_attempt: state.attemptId, p_token: tok(), p_question: q.id });
        if (error) return toast(errText(error), 'bad');
        state.written.delete(q.id); mine.length = 0; paint(); refreshCounts();
      } }, 'সব সরিয়ে আবার দিন') : '');
  };
  const send = async blob => {
    const wait = h('div', { class: 'w-page busy' }, h('span', { class: 'spin' })); thumbs.append(wait);
    const image = await blobToBase64(blob);
    let err;
    for (let t = 0; t < 3; t++) {
      const { data, error } = await sb.functions.invoke('written', { body: { action: 'send', attempt: state.attemptId, token: tok(), question: q.id, image } });
      if (!error && data?.pages) { state.written.set(q.id, data.pages); mine[data.pages - 1] = URL.createObjectURL(blob); err = null; break; }
      err = error; try { const j = await error?.context?.json(); if (j?.error) { err = new Error(j.error); break; } } catch { /* network: try again */ }
      await new Promise(r => setTimeout(r, 1200));
    }
    paint(); refreshCounts();
    if (err) toast(errText(err), 'bad'); else toast('পাতাটি জমা হয়েছে', 'good');
  };
  paint();
  return h('div', { class: 'w-box' }, thumbs, photoButtons(send, { count: n }));
}

function filterSec(key, btn) {
  $$('.tab').forEach(t => t.classList.toggle('on', t === btn));
  $$('#paper [data-sec]').forEach(el => el.classList.toggle('hidden', key != null && el.dataset.sec !== key));
}

function refreshQuestion(q) {
  const choice = state.answers.get(q.id);
  const pending = state.pending.has(q.id);
  const locked = choice != null;
  for (const root of [document.getElementById(`q-${q.id}`)]) {
    if (!root || q.qtype === 'written') continue;
    root.classList.toggle('locked', locked || pending);
    root.querySelectorAll('.bubble').forEach(b => {
      const i = Number(b.dataset.i);
      b.classList.toggle('filled', locked && i === choice);
      b.classList.toggle('pending', pending && !locked && i === Number(root.dataset.pendingChoice));
    });
    root.querySelectorAll('.opt').forEach(o => o.classList.toggle('chosen', locked && Number(o.dataset.i) === choice));
  }
  const lm = document.getElementById(`lock-${q.id}`);
  if (lm) lm.replaceChildren(...(locked ? [icon('lock')] : []));
}

const doneCount = () => state.answers.size + [...state.written.values()].filter(Boolean).length;
function refreshCounts() {
  const n = doneCount(), total = state.questions.length;
  const p = $('#progress'); if (p) p.textContent = `${bnNum(n)}/${bnNum(total)}`;
  state.pal?.refresh();
}

function refreshAll() { state.questions.forEach(refreshQuestion); refreshCounts(); }

async function choose(q, i) {
  if (state.finishing) return;
  if (state.answers.has(q.id) || state.pending.has(q.id)) { toast('এই উত্তর লক হয়ে গেছে।'); return; }
  if (remainingMs() <= 0) { toast('সময় শেষ।', 'bad'); return; }
  state.pending.add(q.id);
  const root = document.getElementById(`q-${q.id}`); if (root) root.dataset.pendingChoice = i;
  refreshQuestion(q);
  const call = sb.rpc('ex_join_answer', { p_attempt: state.attemptId, p_token: tok(), p_question: q.id, p_choice: i });
  state.saving.add(call);
  const { data, error } = await call;
  state.saving.delete(call);
  state.pending.delete(q.id);
  if (error) {
    toast(errText(error), 'bad');
    if (/time is over|already submitted/i.test(rawError(error))) finish(true);
  } else {
    state.answers.set(q.id, data.choice);
  }
  refreshQuestion(q);
  refreshCounts();
}

async function askSubmit() {
  const left = state.questions.length - doneCount();
  const ok = await modal('জমা দেবেন?',
    h('p', {}, left > 0 ? `${bnNum(left)}টি প্রশ্নের উত্তর দেওয়া হয়নি। ` : '', 'জমা দেওয়ার পর আর উত্তর দেওয়া যাবে না।'),
    [{ label: 'ফিরে যান', cls: 'ghost', value: false }, { label: 'জমা দিন', value: true }]);
  if (ok) finish(false);
}

async function finish(auto) {
  if (state.finishing) return;
  state.finishing = true;
  clearInterval(state.timerId);
  if (auto) toast('সময় শেষ। জমা হচ্ছে…');
  // wait for answers still being saved (up to 15 seconds), so a slow network doesn't lose them
  if (state.saving.size) await Promise.race([Promise.allSettled([...state.saving]), new Promise(r => setTimeout(r, 15000))]);
  const { error } = await sb.rpc('ex_join_finish', { p_attempt: state.attemptId, p_token: tok() });
  // already submitted (for example by an earlier try whose reply was lost): go to the result
  if (error && !/already submitted/i.test(rawError(error))) { submitFailed(error); return; }
  submitBar?.remove(); submitBar = null;
  tracker?.stop();
  goResult();
}

// If submitting fails (no internet, server busy), keep a bar on screen with a retry button and try again by itself.
// The answers are already saved one by one; this only marks the paper as submitted.
let submitBar = null, retryTimer = null, retryN = 0;
function submitFailed(error) {
  state.finishing = false;
  clearTimeout(retryTimer);
  if (!submitBar) {
    submitBar = h('div', { class: 'submit-bar', role: 'alert' },
      h('span', {}, 'জমা দেওয়া যায়নি। আপনার উত্তরগুলো সেভ আছে, আবার চেষ্টা করা হচ্ছে…'),
      h('button', { class: 'btn small', onclick: () => { clearTimeout(retryTimer); finish(false); } }, 'আবার জমা দিন'));
    document.body.append(submitBar);
    window.addEventListener('online', () => { if (submitBar && !state.finishing) finish(false); });
  }
  submitBar.querySelector('span').title = errText(error);
  retryN++;
  retryTimer = setTimeout(() => { if (submitBar && !state.finishing) finish(false); }, Math.min(30000, 2000 * 2 ** Math.min(retryN, 4)));
}

main().catch(e => { app.innerHTML = ''; app.append(h('div', { class: 'card warn' }, errText(e))); });
