import { mathEl } from './math.js';
import { sb, configured, $, $$, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox,
  fmtMarks, toast, errText, labelsFor, bnNum, serverOffset, qparam, codeFrom } from './common.js';
import { startGuard } from './guard.js';

const app = $('#app');
const state = {
  exam: null, attempt: null, questions: [], answers: new Map(), pending: new Set(),
  offset: 0, timerId: null, finishing: false,
};

function modal(title, body, buttons) {
  return new Promise(resolve => {
    const back = h('div', { class: 'modal-back' });
    const close = v => { back.remove(); resolve(v); };
    back.append(h('div', { class: 'modal' }, h('h3', {}, title), body,
      h('div', { class: 'actions' }, ...buttons.map(b => h('button', { class: `btn ${b.cls || ''}`, onclick: () => close(b.value) }, b.label)))));
    document.body.append(back);
  });
}

function totalFor(exam, chosen) {
  return exam.sections.filter(s => chosen.includes(s.key)).reduce((n, s) => n + s.count, 0);
}

const JOIN = qparam('c');
let guard = null;
const tokenKey = () => `join_${JOIN}`;
const savedJoin = () => { try { return JSON.parse(localStorage.getItem(tokenKey()) || 'null'); } catch { return null; } };
const tok = () => state.token || null;

async function main() {
  if (!configured) { renderTopbar(null, null); app.innerHTML = ''; app.append(notConfiguredBox()); return; }
  const user = await getUser();
  state.user = user;
  renderTopbar(user, await getProfile(user));
  app.innerHTML = '';
  state.offset = await serverOffset();

  if (JOIN != null) return joinMain(user);

  const id = qparam('id');
  if (!user) {
    app.append(h('div', { class: 'card center' }, h('h2', {}, 'পরীক্ষা দিতে সাইন ইন করো'),
      h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যাও')));
    return;
  }
  const { data: exam, error } = await sb.from('ex_exams').select('*').eq('id', id).maybeSingle();
  if (error || !exam) { app.append(h('div', { class: 'card warn' }, 'পরীক্ষাটি পাওয়া যায়নি।')); return; }
  if (exam.visibility === 'private' && exam.share_code) { location.replace(`join.html?c=${exam.share_code}`); return; }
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
  } else if (saved?.token) {
    const { data } = await sb.rpc('ex_join_start', { p_code: code, p_name: null, p_sections: null, p_token: saved.token });
    if (data?.attempt) { state.attemptId = data.attempt; state.token = data.token; return data.finished ? goResult() : startPaper(); }
  }
  if (info.status !== 'published') { app.append(h('div', { class: 'card warn join-card' }, 'এই পরীক্ষা এখন বন্ধ।')); return; }
  if (!user && !info.allow_guests) {
    app.append(h('div', { class: 'card center join-card' }, h('h2', {}, info.title), h('p', { class: 'muted' }, 'এই পরীক্ষা দিতে সাইন ইন লাগবে।'),
      h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যাও')));
    return;
  }
  showIntro(async (chosen, name) => {
    const { data, error: err } = await sb.rpc('ex_join_start', { p_code: code, p_name: name || null, p_sections: chosen, p_token: null });
    if (err) throw err;
    state.attemptId = data.attempt;
    if (!user) { state.token = data.token; localStorage.setItem(tokenKey(), JSON.stringify({ attempt: data.attempt, token: data.token })); }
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
    return h('div', { class: 'card' },
      h('h2', {}, k === 1 ? 'ঐচ্ছিক বিষয় বেছে নাও' : `${bnNum(k)}টি ঐচ্ছিক বিষয় বেছে নাও`),
      h('div', { class: 'row' }, ...opts.map(s => h('label', { class: 'opt', style: 'border:1px solid var(--line)' },
        h('input', { type: k === 1 ? 'radio' : 'checkbox', name: `g_${g}`, value: s.key, onchange: ev => {
          if (k === 1) picks[g] = new Set([s.key]);
          else ev.target.checked ? picks[g].add(s.key) : picks[g].delete(s.key);
        } }),
        h('span', {}, `${s.name_bn || s.name} (${bnNum(s.count)}টি প্রশ্ন)`)))));
  });

  const nameInp = askName ? h('input', { type: 'text', placeholder: 'তোমার নাম', maxlength: 60, autocomplete: 'name' }) : null;
  const rules = h('div', { class: 'card' },
    h('span', { class: 'badge omr' }, 'নির্দেশনা'),
    h('h2', { style: 'margin-top:8px' }, e.title),
    e.host ? h('div', { class: 'join-host' }, `পরীক্ষক: ${e.host}`) : null,
    e.instructions ? h('p', {}, e.instructions) : null,
    h('ul', {},
      h('li', {}, `সময়: ${bnNum(e.duration_min)} মিনিট। পাতা বন্ধ করলেও সময় চলতে থাকবে।`),
      h('li', {}, `প্রতি সঠিক উত্তরে ${bnNum(fmtMarks(e.marks_correct))} নম্বর` + (Number(e.marks_wrong) > 0 ? `, প্রতি ভুলে ${bnNum(fmtMarks(e.marks_wrong))} কাটা যাবে।` : ', ভুলে নম্বর কাটা নেই।')),
      h('li', {}, `বিষয়: ${compulsory.map(s => `${s.name_bn || s.name} ${bnNum(s.count)}টি`).join(', ')}` + (groups.length ? ', আর একটি ঐচ্ছিক বিষয়।' : '')),
      h('li', {}, h('b', {}, 'একবার বৃত্ত ভরাট করলে উত্তর আর বদলানো যাবে না।')),
      h('li', {}, 'অন্য ট্যাব বা অ্যাপে গেলে পরীক্ষক তা দেখতে পাবেন। কপি বা প্রিন্ট বন্ধ থাকবে।')),
    nameInp ? h('label', { class: 'field' }, h('span', {}, 'নাম'), nameInp) : null);

  const startBtn = h('button', { class: 'btn big omr', onclick: async () => {
    const chosen = groups.flatMap(([g]) => [...picks[g]]);
    for (const [g, k] of groups) if (picks[g].size !== k) { toast('ঐচ্ছিক বিষয় বেছে নাও।', 'bad'); return; }
    const name = nameInp ? nameInp.value.trim() : '';
    if (nameInp && !name) { toast('তোমার নাম লেখো।', 'bad'); nameInp.focus(); return; }
    startBtn.disabled = true;
    try { if (await begin(chosen, name) === 'done') return; } catch (err) { startBtn.disabled = false; toast(errText(err), 'bad'); return; }
    startPaper();
  } }, 'পরীক্ষা শুরু');

  app.append(rules, ...choice, h('div', { class: 'center' }, startBtn));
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
  if (remainingMs() <= 0) return finish(true);
  document.body.classList.add('in-exam');
  document.getElementById('tabbar')?.remove();
  renderPaper();
  const who = state.attempt.name || state.user?.user_metadata?.full_name || state.user?.email?.split('@')[0] || '';
  guard = startGuard({ name: who, log: kind => sb.rpc('ex_attempt_event', { p_attempt: state.attemptId, p_token: tok(), p_kind: kind })
    .then(({ data: n }) => { if (typeof n === 'number') showSwitches(n); }) });
  tick();
  state.timerId = setInterval(tick, 500);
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
  const head = h('div', { class: 'exam-head' },
    h('span', { class: 'title' }, e.title),
    h('span', { class: 'timer', id: 'timer' }, '--:--'),
    progress,
    h('span', { class: 'tabcount', id: 'tabcount', hidden: true }),
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn omr', onclick: () => askSubmit() }, 'জমা দাও'));

  const tabs = h('div', { class: 'tabs' },
    h('button', { class: 'tab on', onclick: ev => filterSec(null, ev.target) }, 'All'),
    ...secs.map(s => h('button', { class: 'tab', onclick: ev => filterSec(s.key, ev.target) }, s.name_bn || s.name)));

  const paper = h('div', { id: 'paper' });
  for (const s of secs) {
    const list = state.questions.filter(q => q.section_key === s.key);
    paper.append(h('h3', { class: 'sec-title', dataset: { sec: s.key } }, s.name_bn || s.name, h('span', { class: 'badge gray' }, `${bnNum(list.length)}টি`)));
    list.forEach(q => paper.append(questionCard(q, L)));
  }
  if (!total) paper.append(h('div', { class: 'card warn' }, 'এই পরীক্ষায় এখনো প্রশ্ন নেই।'));

  const bigOmr = localStorage.getItem('omr_big') === '1';
  const omr = h('aside', { class: 'omr' },
    h('div', { class: 'omr-title' }, h('b', {}, 'উত্তরপত্র'), h('span', {}, 'OMR ANSWER SHEET')),
    h('h4', {}, h('span', { class: 'small' }, e.title), h('span', { id: 'omr-count' })),
    h('p', { class: 'omr-hint' }, 'প্রতি প্রশ্নে একটি বৃত্ত। ভরাট বৃত্ত বদলানো যাবে না।'));
  for (const s of secs) {
    const list = state.questions.filter(q => q.section_key === s.key);
    if (!list.length) continue;
    omr.append(h('div', { class: 'omr-sec' }, s.name_bn || s.name));
    const grid = h('div', { class: 'omr-grid', style: `--rows:${Math.min(25, Math.ceil(list.length / 2))}` });
    for (const q of list) {
      grid.append(h('div', { class: 'omr-row', id: `omr-${q.id}`, dataset: { q: q.id } },
        h('span', { class: 'n', onclick: () => document.getElementById(`q-${q.id}`)?.scrollIntoView({ behavior: 'smooth' }) }, bnNum(q.number)),
        ...L.map((l, i) => h('span', { class: 'bubble sm', dataset: { i }, onclick: () => choose(q, i) }, l))));
    }
    omr.append(grid);
  }

  app.innerHTML = '';
  const layout = h('div', { class: `exam-layout${bigOmr ? ' big-omr' : ''}` }, paper, omr);
  head.insertBefore(h('button', { class: 'btn ghost small sheet-toggle', onclick: ev => {
    const on = layout.classList.toggle('big-omr');
    localStorage.setItem('omr_big', on ? '1' : '0');
    ev.currentTarget.textContent = on ? 'ছোট OMR' : 'বড় OMR';
  } }, bigOmr ? 'ছোট OMR' : 'বড় OMR'), head.querySelector('.spacer').nextSibling);
  app.append(head, tabs, layout);
  refreshAll();
}

function questionCard(q, L) {
  const showImg = q.image_url && (q.body_as_image || !q.body);
  const card = h('div', { class: 'qcard', id: `q-${q.id}`, dataset: { sec: q.section_key } },
    h('div', { class: 'qtop' },
      h('span', { class: 'qnum' }, `${bnNum(q.number)}.`),
      h('div', { style: 'flex:1' },
        showImg ? null : mathEl('div', { class: 'qbody' }, q.body),
        q.image_url ? h('img', { class: 'qimg', src: q.image_url, alt: `Question ${q.number}`, loading: 'lazy' }) : null),
      h('span', { class: 'lockmark', id: `lock-${q.id}` })),
    h('div', { class: 'opts' }, ...L.map((l, i) => {
      const text = (q.options || [])[i] || '';
      return h('div', { class: 'opt', dataset: { i }, onclick: () => choose(q, i) },
        h('span', { class: 'bubble', dataset: { i } }, l),
        mathEl('span', {}, showImg && !text ? '' : text));
    })));
  return card;
}

function filterSec(key, btn) {
  $$('.tab').forEach(t => t.classList.toggle('on', t === btn));
  $$('#paper [data-sec]').forEach(el => el.classList.toggle('hidden', key != null && el.dataset.sec !== key));
}

function refreshQuestion(q) {
  const choice = state.answers.get(q.id);
  const pending = state.pending.has(q.id);
  const locked = choice != null;
  for (const root of [document.getElementById(`q-${q.id}`), document.getElementById(`omr-${q.id}`)]) {
    if (!root) continue;
    root.classList.toggle('locked', locked || pending);
    root.querySelectorAll('.bubble').forEach(b => {
      const i = Number(b.dataset.i);
      b.classList.toggle('filled', locked && i === choice);
      b.classList.toggle('pending', pending && !locked && i === Number(root.dataset.pendingChoice));
    });
    root.querySelectorAll('.opt').forEach(o => o.classList.toggle('chosen', locked && Number(o.dataset.i) === choice));
  }
  const lm = document.getElementById(`lock-${q.id}`);
  if (lm) lm.textContent = locked ? '🔒' : '';
}

function refreshCounts() {
  const n = state.answers.size, total = state.questions.length;
  const p = $('#progress'); if (p) p.textContent = `${bnNum(n)}/${bnNum(total)}`;
  const c = $('#omr-count'); if (c) c.textContent = `${n}/${total}`;
}

function refreshAll() { state.questions.forEach(refreshQuestion); refreshCounts(); }

async function choose(q, i) {
  if (state.finishing) return;
  if (state.answers.has(q.id) || state.pending.has(q.id)) { toast('এই উত্তর লক হয়ে গেছে।'); return; }
  if (remainingMs() <= 0) { toast('সময় শেষ।', 'bad'); return; }
  state.pending.add(q.id);
  for (const root of [document.getElementById(`q-${q.id}`), document.getElementById(`omr-${q.id}`)]) if (root) root.dataset.pendingChoice = i;
  refreshQuestion(q);
  const { data, error } = await sb.rpc('ex_join_answer', { p_attempt: state.attemptId, p_token: tok(), p_question: q.id, p_choice: i });
  state.pending.delete(q.id);
  if (error) {
    toast(errText(error), 'bad');
    if (/time is over|already submitted/i.test(errText(error))) finish(true);
  } else {
    state.answers.set(q.id, data.choice);
  }
  refreshQuestion(q);
  refreshCounts();
}

async function askSubmit() {
  const left = state.questions.length - state.answers.size;
  const ok = await modal('জমা দেবে?',
    h('p', {}, left > 0 ? `${bnNum(left)}টি প্রশ্নের উত্তর দেওয়া হয়নি। ` : '', 'জমা দেওয়ার পর আর উত্তর দেওয়া যাবে না।'),
    [{ label: 'ফিরে যাও', cls: 'ghost', value: false }, { label: 'জমা দাও', cls: 'omr', value: true }]);
  if (ok) finish(false);
}

async function finish(auto) {
  if (state.finishing) return;
  state.finishing = true;
  clearInterval(state.timerId);
  if (auto) toast('সময় শেষ। জমা হচ্ছে…');
  // wait for answers still being saved
  for (let k = 0; k < 20 && state.pending.size; k++) await new Promise(r => setTimeout(r, 250));
  const { error } = await sb.rpc('ex_join_finish', { p_attempt: state.attemptId, p_token: tok() });
  if (error) { state.finishing = false; toast(errText(error), 'bad'); return; }
  guard?.stop();
  goResult();
}

main().catch(e => { app.innerHTML = ''; app.append(h('div', { class: 'card warn' }, errText(e))); });
