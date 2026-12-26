import { mathEl } from './math.js';
import { sb, configured, $, $$, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox,
  fmtMarks, toast, errText, labelsFor, bnNum, serverOffset, qparam } from './common.js';

const app = $('#app');
const state = {
  exam: null, attempt: null, questions: [], answers: new Map(), pending: new Set(),
  offset: 0, timerId: null, finishing: false, confirmEach: localStorage.getItem('omr_confirm') === '1',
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

async function main() {
  if (!configured) { renderTopbar(null, null); app.innerHTML = ''; app.append(notConfiguredBox()); return; }
  const id = qparam('id');
  const user = await getUser();
  renderTopbar(user, await getProfile(user));
  app.innerHTML = '';
  if (!user) {
    app.append(h('div', { class: 'card center' }, h('h2', {}, 'Sign in to take this exam'),
      h('button', { class: 'btn big', onclick: () => signIn('examinee') }, googleIcon(), 'Sign in with Google')));
    return;
  }
  const { data: exam, error } = await sb.from('ex_exams').select('*').eq('id', id).maybeSingle();
  if (error || !exam) { app.append(h('div', { class: 'card warn' }, 'This exam was not found.')); return; }
  state.exam = exam;
  state.offset = await serverOffset();

  const { data: att } = await sb.from('ex_attempts').select('*').eq('exam_id', id).eq('user_id', user.id).maybeSingle();
  if (att && att.finished_at) { location.replace(`result.html?attempt=${att.id}`); return; }
  if (att) { state.attempt = att; return startPaper(); }
  if (exam.status !== 'published') { app.append(h('div', { class: 'card warn' }, 'This exam is not open now.')); return; }
  showIntro();
}

function showIntro() {
  const e = state.exam;
  const compulsory = e.sections.filter(s => !s.group);
  const groups = Object.entries(e.pick_groups || {});
  const picks = {};
  const choice = groups.map(([g, k]) => {
    const opts = e.sections.filter(s => s.group === g);
    picks[g] = new Set();
    return h('div', { class: 'card' },
      h('h2', {}, k === 1 ? 'Choose your optional subject' : `Choose ${k} optional subjects`),
      h('p', { class: 'muted small' }, 'You can not change this after the exam starts.'),
      h('div', { class: 'row' }, ...opts.map(s => h('label', { class: 'opt', style: 'border:1px solid var(--line)' },
        h('input', { type: k === 1 ? 'radio' : 'checkbox', name: `g_${g}`, value: s.key, onchange: ev => {
          if (k === 1) picks[g] = new Set([s.key]);
          else ev.target.checked ? picks[g].add(s.key) : picks[g].delete(s.key);
        } }),
        h('span', {}, `${s.name_bn || s.name} (${s.count} প্রশ্ন)`)))));
  });

  const rules = h('div', { class: 'card' },
    h('span', { class: 'badge omr' }, 'নির্দেশনা'),
    h('h2', { style: 'margin-top:8px' }, e.title),
    e.instructions ? h('p', {}, e.instructions) : null,
    h('ul', {},
      h('li', {}, `সময়: ${bnNum(e.duration_min)} মিনিট (${e.duration_min} minutes). Time keeps running even if you close the page.`),
      h('li', {}, `প্রতি সঠিক উত্তরে ${bnNum(fmtMarks(e.marks_correct))} নম্বর` + (Number(e.marks_wrong) > 0 ? `, প্রতি ভুল উত্তরে ${bnNum(fmtMarks(e.marks_wrong))} নম্বর কাটা যাবে।` : ', ভুল উত্তরে নম্বর কাটা নেই।')),
      h('li', {}, `বিষয়: ${compulsory.map(s => `${s.name_bn || s.name} ${bnNum(s.count)}টি`).join(', ')}` + (groups.length ? ', আর নিচের ঐচ্ছিক বিষয়।' : '')),
      h('li', {}, h('b', {}, 'একবার বৃত্ত ভরাট করলে উত্তর আর বদলানো বা মোছা যাবে না।'), ' Once you fill a bubble, the answer is final.')));

  const startBtn = h('button', { class: 'btn big omr', onclick: async () => {
    const chosen = groups.flatMap(([g]) => [...picks[g]]);
    for (const [g, k] of groups) if (picks[g].size !== k) { toast(`Please choose ${k} optional subject${k > 1 ? 's' : ''}.`, 'bad'); return; }
    startBtn.disabled = true;
    const { data, error } = await sb.rpc('ex_start_attempt', { p_exam: e.id, p_sections: chosen });
    if (error) { startBtn.disabled = false; toast(errText(error), 'bad'); return; }
    state.attempt = data;
    startPaper();
  } }, 'Start exam / পরীক্ষা শুরু');

  app.append(rules, ...choice, h('div', { class: 'center' }, startBtn));
}

async function startPaper() {
  app.innerHTML = '';
  app.append(h('div', { class: 'center muted', style: 'padding:40px' }, h('span', { class: 'spin' }), ' Loading questions…'));
  const [{ data: qs, error }, { data: ans }] = await Promise.all([
    sb.from('ex_questions').select('id, number, section_key, body, options, image_url, body_as_image').eq('exam_id', state.exam.id).order('number'),
    sb.from('ex_answers').select('question_id, choice').eq('attempt_id', state.attempt.id),
  ]);
  if (error) { toast(errText(error), 'bad'); return; }
  state.questions = qs || [];
  for (const a of ans || []) state.answers.set(a.question_id, a.choice);
  if (remainingMs() <= 0) return finish(true);
  renderPaper();
  tick();
  state.timerId = setInterval(tick, 500);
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
  const confirmToggle = h('label', { class: 'small muted', style: 'display:flex;gap:6px;align-items:center' },
    h('input', { type: 'checkbox', checked: state.confirmEach, onchange: ev => { state.confirmEach = ev.target.checked; localStorage.setItem('omr_confirm', ev.target.checked ? '1' : '0'); } }),
    'Ask before locking');
  const head = h('div', { class: 'exam-head' },
    h('span', { class: 'title' }, e.title),
    h('span', { class: 'timer', id: 'timer' }, '--:--'),
    progress,
    h('div', { class: 'spacer' }),
    confirmToggle,
    h('button', { class: 'btn omr', onclick: () => askSubmit() }, 'Submit'));

  const tabs = h('div', { class: 'tabs' },
    h('button', { class: 'tab on', onclick: ev => filterSec(null, ev.target) }, 'All'),
    ...secs.map(s => h('button', { class: 'tab', onclick: ev => filterSec(s.key, ev.target) }, s.name_bn || s.name)));

  const paper = h('div', { id: 'paper' });
  for (const s of secs) {
    const list = state.questions.filter(q => q.section_key === s.key);
    paper.append(h('h3', { class: 'sec-title', dataset: { sec: s.key } }, s.name_bn || s.name, h('span', { class: 'badge gray' }, `${list.length} questions`)));
    list.forEach(q => paper.append(questionCard(q, L)));
  }
  if (!total) paper.append(h('div', { class: 'card warn' }, 'This exam has no questions yet.'));

  const bigOmr = localStorage.getItem('omr_big') === '1';
  const omr = h('aside', { class: 'omr' },
    h('div', { class: 'omr-title' }, h('b', {}, 'উত্তরপত্র'), h('span', {}, 'OMR ANSWER SHEET')),
    h('h4', {}, h('span', { class: 'small' }, e.title), h('span', { id: 'omr-count' })),
    h('p', { class: 'omr-hint' }, 'Fill one circle per question. A filled circle can not be changed.'));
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
    ev.currentTarget.textContent = on ? 'Smaller OMR sheet' : 'Bigger OMR sheet';
  } }, bigOmr ? 'Smaller OMR sheet' : 'Bigger OMR sheet'), head.querySelector('.spacer').nextSibling);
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
  if (lm) lm.textContent = locked ? '🔒 locked' : '';
}

function refreshCounts() {
  const n = state.answers.size, total = state.questions.length;
  const p = $('#progress'); if (p) p.textContent = `Answered ${n} of ${total}`;
  const c = $('#omr-count'); if (c) c.textContent = `${n}/${total}`;
}

function refreshAll() { state.questions.forEach(refreshQuestion); refreshCounts(); }

async function choose(q, i) {
  if (state.finishing) return;
  if (state.answers.has(q.id) || state.pending.has(q.id)) { toast('This answer is locked.'); return; }
  if (remainingMs() <= 0) { toast('Time is over.', 'bad'); return; }
  const L = labelsFor(state.exam.option_labels);
  if (state.confirmEach) {
    const ok = await modal(`Lock ${L[i]} for question ${bnNum(q.number)}?`, h('p', {}, 'You can not change it after this.'),
      [{ label: 'Cancel', cls: 'ghost', value: false }, { label: `Lock ${L[i]}`, cls: 'omr', value: true }]);
    if (!ok) return;
  }
  state.pending.add(q.id);
  for (const root of [document.getElementById(`q-${q.id}`), document.getElementById(`omr-${q.id}`)]) if (root) root.dataset.pendingChoice = i;
  refreshQuestion(q);
  const { data, error } = await sb.rpc('ex_submit_answer', { p_attempt: state.attempt.id, p_question: q.id, p_choice: i });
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
  const ok = await modal('Submit your answers?',
    h('p', {}, left > 0 ? `You have ${left} unanswered question${left > 1 ? 's' : ''}. ` : '', 'After you submit, you can not answer any more questions.'),
    [{ label: 'Keep going', cls: 'ghost', value: false }, { label: 'Submit', cls: 'omr', value: true }]);
  if (ok) finish(false);
}

async function finish(auto) {
  if (state.finishing) return;
  state.finishing = true;
  clearInterval(state.timerId);
  if (auto) toast('Time is over. Submitting…');
  // wait for answers still being saved
  for (let k = 0; k < 20 && state.pending.size; k++) await new Promise(r => setTimeout(r, 250));
  const { data, error } = await sb.rpc('ex_finish_attempt', { p_attempt: state.attempt.id });
  if (error) { state.finishing = false; toast(errText(error), 'bad'); return; }
  location.replace(`result.html?attempt=${data.id}`);
}

main().catch(e => { app.innerHTML = ''; app.append(h('div', { class: 'card warn' }, errText(e))); });
