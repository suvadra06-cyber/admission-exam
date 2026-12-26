import { sb, configured, $, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox, fmtMarks, toast, errText, BN } from './common.js';

const app = $('#app');

function heroSheet() {
  // a little decorative OMR strip
  const rows = [];
  const picks = [1, 3, 0, 2, 1];
  for (let i = 0; i < 5; i++) {
    rows.push(h('div', { class: 'omr-row' }, h('span', { class: 'n' }, i + 1),
      ...BN.map((l, j) => h('span', { class: `bubble sm${picks[i] === j ? ' filled' : ''}` }, l))));
  }
  return h('div', { class: 'hero-sheet' },
    h('div', { class: 'omr-sec' }, 'OMR'),
    ...rows,
    h('p', { class: 'small muted', style: 'margin:10px 0 0' }, 'একবার দাগ দিলে আর বদলানো যায় না, ঠিক আসল পরীক্ষার মতো।'));
}

async function main() {
  if (!configured) { renderTopbar(null, null); app.innerHTML = ''; app.append(notConfiguredBox()); return; }
  const user = await getUser();
  const profile = await getProfile(user);
  renderTopbar(user, profile);
  app.innerHTML = '';

  app.append(h('section', { class: 'hero' },
    h('div', {},
      h('h1', {}, 'ভর্তি পরীক্ষার মতো করে মডেল টেস্ট দাও'),
      h('p', {}, 'Real admission-test style: same number of questions, same time, same marking and negative marking, on a virtual OMR sheet. Once you fill a bubble, it is locked.'),
      user ? null : h('button', { class: 'btn big', onclick: signIn }, googleIcon(), 'Sign in with Google')),
    heroSheet()));

  if (!user) {
    app.append(h('div', { class: 'card' }, h('h2', {}, 'Exams'), h('p', { class: 'muted' }, 'Sign in with your Google account to see the exams.')));
    return;
  }

  const [{ data: exams, error }, { data: attempts }, { data: formats }] = await Promise.all([
    sb.from('ex_exams').select('*').in('status', ['published', 'closed']).order('published_at', { ascending: false }),
    sb.from('ex_attempts').select('id, exam_id, finished_at, deadline, score').eq('user_id', user.id),
    sb.from('ex_formats').select('id, name, name_bn'),
  ]);
  if (error) { toast(errText(error), 'bad'); return; }
  const byExam = Object.fromEntries((attempts || []).map(a => [a.exam_id, a]));
  const fmt = Object.fromEntries((formats || []).map(f => [f.id, f]));

  const grid = h('div', { class: 'exam-grid' });
  app.append(h('h2', {}, 'Exams'), grid);
  if (!exams.length) grid.append(h('div', { class: 'card muted' }, 'No exam is open yet.'));

  for (const e of exams) {
    const a = byExam[e.id];
    const total = (e.sections || []).filter(s => !s.group).reduce((n, s) => n + s.count, 0)
      + Object.entries(e.pick_groups || {}).reduce((n, [g, k]) => n + (e.sections.filter(s => s.group === g).slice(0, k).reduce((m, s) => m + s.count, 0)), 0);
    let action;
    if (a && a.finished_at) action = h('a', { class: 'btn ghost', href: `result.html?attempt=${a.id}` }, `Result: ${fmtMarks(a.score)}`);
    else if (a) action = h('a', { class: 'btn omr', href: `exam.html?id=${e.id}` }, 'Continue');
    else if (e.status === 'published') action = h('a', { class: 'btn', href: `exam.html?id=${e.id}` }, 'Start exam');
    else action = h('span', { class: 'badge gray' }, 'Closed');
    grid.append(h('div', { class: 'card exam-card' },
      h('div', {}, e.format_id && fmt[e.format_id] ? h('span', { class: 'badge omr' }, fmt[e.format_id].name_bn || fmt[e.format_id].name) : null),
      h('h3', {}, e.title),
      h('div', { class: 'facts' },
        h('span', { class: 'badge' }, `${total} MCQ`),
        h('span', { class: 'badge' }, `${e.duration_min} min`),
        h('span', { class: 'badge' }, `+${fmtMarks(e.marks_correct)} / −${fmtMarks(e.marks_wrong)}`)),
      e.instructions ? h('p', { class: 'small muted', style: 'margin:0' }, e.instructions) : null,
      h('div', { class: 'actions' }, action)));
  }
}

main().catch(e => { app.innerHTML = ''; app.append(h('div', { class: 'card warn' }, errText(e))); });
