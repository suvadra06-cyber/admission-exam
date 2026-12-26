import { sb, configured, $, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox, fmtMarks, toast, errText, BN, isExaminer } from './common.js';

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
      user ? null : signInChoice()),
    heroSheet()));

  await notices();

  if (!user) {
    app.append(h('div', { class: 'card' }, h('h2', {}, 'Exams'), h('p', { class: 'muted' }, 'Sign in with your Google account to see the exams.')));
    return;
  }
  if (profile?.suspended) return;
  app.append(roleCard(profile));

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

function signInChoice() {
  return h('div', { class: 'signin-choice' },
    h('button', { class: 'btn big', onclick: () => signIn('examinee') }, googleIcon(), 'Sign in as Examinee'),
    h('button', { class: 'btn big omr', onclick: () => signIn('examiner') }, googleIcon(), 'Sign in as Examiner'),
    h('p', { class: 'small muted', style: 'margin:6px 0 0' }, 'Examinee: take exams. Examiner: upload question papers and set exams (the owner approves new examiners).'));
}

async function notices() {
  const { data } = await sb.from('ex_announcements').select('id, title, body, created_at').eq('active', true).order('created_at', { ascending: false }).limit(5);
  for (const n of data || []) {
    app.append(h('div', { class: 'card notice' }, h('b', {}, '📢 ', n.title), n.body ? h('p', { style: 'margin:6px 0 0;white-space:pre-line' }, n.body) : null));
  }
}

function roleCard(p) {
  if (!p) return '';
  if (isExaminer(p)) {
    return h('div', { class: 'card examiner-strip' },
      h('div', {}, h('b', {}, 'You can set exams. '), h('span', { class: 'muted small' }, 'Upload a question paper and it becomes an OMR exam.')),
      h('a', { class: 'btn omr', href: 'admin.html' }, 'Go to my exams'));
  }
  if (p.requested_role === 'examiner') {
    return h('div', { class: 'card examiner-strip' },
      h('div', {}, h('b', {}, 'Examiner request sent. '), h('span', { class: 'muted small' }, 'The owner or an admin will approve it. Until then you can take exams.')),
      h('button', { class: 'btn ghost small', onclick: async () => {
        const { error } = await sb.rpc('ex_cancel_request');
        if (error) return toast(errText(error), 'bad');
        location.reload();
      } }, 'Cancel request'));
  }
  return h('div', { class: 'card examiner-strip' },
    h('div', {}, h('b', {}, 'Want to set exams? '), h('span', { class: 'muted small' }, 'Ask to become an examiner.')),
    h('button', { class: 'btn ghost small', onclick: async () => {
      const { data, error } = await sb.rpc('ex_request_examiner');
      if (error) return toast(errText(error), 'bad');
      toast(data === 'examiner' ? 'You are now an examiner.' : 'Request sent.', 'good');
      setTimeout(() => location.reload(), 900);
    } }, 'Become an examiner'));
}

main().catch(e => { app.innerHTML = ''; app.append(h('div', { class: 'card warn' }, errText(e))); });
