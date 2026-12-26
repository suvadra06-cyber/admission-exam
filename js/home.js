import { sb, configured, $, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox, fmtMarks, toast, errText,
  isExaminer, logoMark, icon, bnNum, codeFrom } from './common.js';
import { APP_NAME, APP_NAME_BN } from './config.js';

const app = $('#app');

function codeBox() {
  const inp = h('input', { type: 'text', placeholder: 'পরীক্ষার কোড বা লিংক', autocomplete: 'off' });
  const go = () => { const c = codeFrom(inp.value); if (!c) { inp.focus(); return; } location.href = `join.html?c=${c}`; };
  inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') go(); });
  return h('div', { class: 'codebox' }, inp, h('button', { class: 'btn', onclick: go }, 'জয়েন'));
}

function authScreen() {
  return h('section', { class: 'auth' },
    h('div', { class: 'auth-card' },
      logoMark('auth-logo'),
      h('h1', { class: 'auth-name' }, APP_NAME),
      h('p', { class: 'auth-bn' }, APP_NAME_BN),
      h('div', { class: 'bubbles' }, h('i'), h('i', { class: 'f' }), h('i'), h('i')),
      h('p', { class: 'auth-tag' }, 'প্রতিটি দাগে ', h('em', {}, 'এক ধাপ এগিয়ে')),
      h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যাও'),
      h('div', { class: 'auth-or' }, 'পরীক্ষকের লিংক আছে?'),
      codeBox(),
      h('div', { class: 'auth-foot' }, h('a', { href: 'practice.html' }, 'সাইন ইন ছাড়াই প্র্যাকটিস →'))));
}

function roleScreen(profile) {
  const pick = async (role, btn) => {
    btn.disabled = true;
    const { data, error } = await sb.rpc('ex_choose_role', { p_role: role });
    if (error) { btn.disabled = false; return toast(errText(error), 'bad'); }
    if (role === 'examiner') toast(data === 'examiner' ? 'তুমি এখন পরীক্ষক।' : 'অনুরোধ পাঠানো হয়েছে। মালিক বা অ্যাডমিন অনুমোদন দিলে পরীক্ষক হবে।', 'good');
    setTimeout(() => { location.href = role === 'examiner' && data === 'examiner' ? 'admin.html' : 'index.html'; }, 700);
  };
  const first = (profile?.full_name || '').split(' ')[0];
  const opt = (role, emoji, bg, title, desc) => {
    const b = h('button', { class: 'role-opt', onclick: () => pick(role, b) },
      h('span', { class: 'ri', style: `background:${bg}` }, emoji), h('span', {}, h('b', {}, title), h('span', { class: 'd' }, desc)));
    return b;
  };
  return h('section', { class: 'auth' },
    h('div', { class: 'auth-card' },
      logoMark('auth-logo'),
      h('p', { class: 'auth-tag', style: 'margin-bottom:4px' }, first ? `স্বাগতম, ${first}!` : 'স্বাগতম!'),
      h('p', { class: 'muted', style: 'margin:0' }, 'তুমি কে?'),
      h('div', { class: 'roles' },
        opt('examinee', '🎓', 'var(--mint-soft)', 'শিক্ষার্থী', 'পরীক্ষা দেবো, প্র্যাকটিস করবো'),
        opt('examiner', '🧑‍🏫', 'var(--brand-soft)', 'পরীক্ষক', 'প্রশ্ন বানাবো, পরীক্ষা নেবো'))));
}

async function main() {
  if (!configured) { renderTopbar(null, null); app.innerHTML = ''; app.append(notConfiguredBox()); return; }
  const user = await getUser();
  const profile = await getProfile(user);
  renderTopbar(user, profile);
  app.innerHTML = '';

  if (!user) { app.append(authScreen()); return; }
  if (profile && profile.onboarded === false && !isExaminer(profile) && !profile.suspended) { app.append(roleScreen(profile)); return; }

  const first = (profile?.full_name || user.user_metadata?.full_name || '').split(' ')[0];
  app.append(h('div', { class: 'hello' }, h('h1', {}, first ? `হ্যালো, ${first}` : 'হ্যালো')));
  app.append(h('div', { class: 'tiles' },
    h('a', { class: 'tile v', href: 'practice.html' }, h('span', { class: 'ti' }, icon('book')), h('b', {}, 'প্র্যাকটিস')),
    h('a', { class: 'tile m', href: 'join.html' }, h('span', { class: 'ti' }, icon('join')), h('b', {}, 'কোড দিয়ে পরীক্ষা')),
    isExaminer(profile) ? h('a', { class: 'tile s', href: 'admin.html' }, h('span', { class: 'ti' }, icon('grid')), h('b', {}, 'পরীক্ষক ড্যাশবোর্ড')) : null));

  await notices();
  if (profile?.suspended) return;
  if (profile?.requested_role === 'examiner' && !isExaminer(profile)) {
    app.append(h('div', { class: 'card examiner-strip' },
      h('div', { class: 'muted small' }, 'পরীক্ষক হওয়ার অনুরোধ পাঠানো হয়েছে।'),
      h('button', { class: 'btn ghost small', onclick: async () => {
        const { error } = await sb.rpc('ex_cancel_request');
        if (error) return toast(errText(error), 'bad');
        location.reload();
      } }, 'বাতিল')));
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
  app.append(h('div', { class: 'sec-h' }, h('h2', {}, 'পরীক্ষা')), grid);
  if (!exams.length) grid.append(h('div', { class: 'card muted' }, 'এখন কোনো পরীক্ষা খোলা নেই।'));

  for (const e of exams) {
    const a = byExam[e.id];
    const total = (e.sections || []).filter(s => !s.group).reduce((n, s) => n + s.count, 0)
      + Object.entries(e.pick_groups || {}).reduce((n, [g, k]) => n + (e.sections.filter(s => s.group === g).slice(0, k).reduce((m, s) => m + s.count, 0)), 0);
    const href = e.visibility === 'private' ? `join.html?c=${e.share_code}` : `exam.html?id=${e.id}`;
    let action;
    if (a && a.finished_at) action = h('a', { class: 'btn ghost', href: `result.html?attempt=${a.id}` }, `ফল: ${bnNum(fmtMarks(a.score))}`);
    else if (a) action = h('a', { class: 'btn omr', href }, 'চালিয়ে যাও');
    else if (e.status === 'published') action = h('a', { class: 'btn', href }, 'শুরু করো');
    else action = h('span', { class: 'badge gray' }, 'বন্ধ');
    grid.append(h('div', { class: 'card exam-card' },
      h('div', {}, e.format_id && fmt[e.format_id] ? h('span', { class: 'badge omr' }, fmt[e.format_id].name_bn || fmt[e.format_id].name) : null,
        e.visibility === 'private' ? h('span', { class: 'badge gray' }, ' প্রাইভেট') : null),
      h('h3', {}, e.title),
      h('div', { class: 'facts' },
        h('span', { class: 'badge' }, `${bnNum(total)} MCQ`),
        h('span', { class: 'badge' }, `${bnNum(e.duration_min)} মিনিট`),
        h('span', { class: 'badge' }, `+${bnNum(fmtMarks(e.marks_correct))} / −${bnNum(fmtMarks(e.marks_wrong))}`)),
      h('div', { class: 'actions' }, action)));
  }
}

async function notices() {
  const { data } = await sb.from('ex_announcements').select('id, title, body, created_at').eq('active', true).order('created_at', { ascending: false }).limit(5);
  for (const n of data || []) {
    app.append(h('div', { class: 'card notice' }, h('b', {}, '📢 ', n.title), n.body ? h('p', { style: 'margin:6px 0 0;white-space:pre-line' }, n.body) : null));
  }
}

main().catch(e => { app.innerHTML = ''; app.append(h('div', { class: 'card warn' }, errText(e))); });
