import { sb, configured, $, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox, fmtMarks, toast, errText,
  isExaminer, logoMark, themeButton, icon, bnNum, codeFrom, APP_VERSION } from './common.js';

const app = $('#app');

function codeBox() {
  const inp = h('input', { type: 'text', placeholder: 'কোড বা লিংক', 'aria-label': 'পরীক্ষার কোড বা লিংক', autocomplete: 'off' });
  const go = () => { const c = codeFrom(inp.value); if (!c) { inp.focus(); return; } location.href = `join.html?c=${c}`; };
  inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') go(); });
  return h('div', { class: 'codebox' }, inp, h('button', { class: 'btn', onclick: go }, 'জয়েন'));
}

// Deep water along the bottom of the sign-in screens: two waves that drift slowly. অথৈ means water without a floor.
function sea() {
  const wave = y => `<svg viewBox="0 0 2880 200" preserveAspectRatio="none"><path d="M0 ${y}${Array.from({ length: 4 }, (_, i) => `C${i * 720 + 130} ${y - 44} ${i * 720 + 230} ${y - 44} ${i * 720 + 360} ${y}S${i * 720 + 590} ${y + 44} ${i * 720 + 720} ${y}`).join('')}V200H0Z"/></svg>`;
  return h('div', { class: 'sea', 'aria-hidden': 'true', html: [70, 108].map(wave).join('') });
}

// The sign-in screen. Only the mark in one thin orbit, the name, and the card.
function authScreen() {
  return h('section', { class: 'auth' }, themeButton('corner'), sea(),
    h('div', { class: 'auth-in' },
      h('div', { class: 'auth-art', 'aria-hidden': 'true' },
        h('div', { class: 'orbits', html: '<svg viewBox="0 0 500 500"><circle cx="250" cy="250" r="240"/><circle class="d1" cx="250" cy="10" r="8"/></svg>' }), logoMark('auth-logo')),
      h('div', { class: 'auth-side' },
        h('h1', { class: 'auth-name' }, 'othoi', h('small', { class: 'ver' }, `v${APP_VERSION}`)),
        h('p', { class: 'auth-tag' }, 'প্রতিটি দাগে ', h('em', {}, 'এক ধাপ এগিয়ে')),
        h('div', { class: 'auth-card' },
          h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যাও'),
          h('div', { class: 'auth-or' }, 'পরীক্ষার কোড আছে?'), codeBox()))));
}

function roleScreen(profile) {
  const pick = async (role, btn) => {
    btn.disabled = true;
    const { data, error } = await sb.rpc('ex_choose_role', { p_role: role });
    if (error) { btn.disabled = false; return toast(errText(error), 'bad'); }
    if (role === 'examiner') toast(data === 'examiner' ? 'তুমি এখন পরীক্ষক।' : 'অনুরোধ পাঠানো হয়েছে। অনুমোদন পেলে জানতে পারবে।', 'good');
    setTimeout(() => { location.href = role === 'examiner' && data === 'examiner' ? 'admin.html' : 'index.html'; }, 700);
  };
  const first = (profile?.full_name || '').split(' ')[0];
  const opt = (role, ic, title, desc) => {
    const b = h('button', { class: `role-opt ${role}`, onclick: () => pick(role, b) },
      h('span', { class: 'ri' }, icon(ic)), h('span', {}, h('b', {}, title), h('span', { class: 'd' }, desc)));
    return b;
  };
  return h('section', { class: 'auth solo' }, themeButton('corner'), sea(),
    h('div', { class: 'auth-card solo' },
      logoMark('auth-logo'),
      h('h1', { class: 'auth-hi' }, first ? `স্বাগতম, ${first}` : 'স্বাগতম'),
      h('p', { class: 'muted' }, 'তুমি কে?'),
      h('div', { class: 'roles' },
        opt('examinee', 'cap', 'শিক্ষার্থী', 'পরীক্ষা দেবো'),
        opt('examiner', 'pen', 'পরীক্ষক', 'পরীক্ষা নেবো'))));
}

async function main() {
  if (!configured) { renderTopbar(null, null); app.innerHTML = ''; app.append(notConfiguredBox()); return; }
  const user = await getUser();
  const profile = await getProfile(user);
  renderTopbar(user, profile);
  app.innerHTML = '';

  if (!user) { document.body.classList.add('at-auth'); app.append(authScreen()); return; }
  if (profile && profile.onboarded === false && !isExaminer(profile) && !profile.suspended) { document.body.classList.add('at-auth'); app.append(roleScreen(profile)); return; }

  const first = (profile?.full_name || user.user_metadata?.full_name || '').split(' ')[0];
  const streak = h('a', { class: 'streak hidden', href: 'me.html' }, icon('flame'), h('b', {}));
  app.append(h('div', { class: 'hello' }, h('h1', {}, first ? `হ্যালো, ${first}` : 'হ্যালো'), streak));
  sb.rpc('ex_my_progress').then(({ data }) => { if (data?.streak) { streak.lastChild.textContent = `${bnNum(data.streak)} দিন`; streak.classList.remove('hidden'); } }, () => {});
  const tile = (cls, href, ic, t) => h('a', { class: `tile ${cls}`, href }, h('span', { class: 'ti' }, icon(ic)), h('b', {}, t));
  app.append(h('div', { class: 'tiles' },
    tile('v', 'practice.html?mode=quick', 'bolt', 'দ্রুত পরীক্ষা'), tile('m', 'practice.html?mode=custom', 'sliders', 'নিজের মতো'),
    tile('s', 'practice.html', 'cap', 'বিশ্ববিদ্যালয়'), tile('p', 'doubt.html', 'help', 'প্রশ্ন জিজ্ঞাসা')));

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
  if (!exams.length) grid.append(h('div', { class: 'empty' }, h('p', {}, 'এখন কোনো পরীক্ষা খোলা নেই।')));

  for (const e of exams) {
    const a = byExam[e.id];
    const total = (e.sections || []).filter(s => !s.group).reduce((n, s) => n + s.count, 0)
      + Object.entries(e.pick_groups || {}).reduce((n, [g, k]) => n + (e.sections.filter(s => s.group === g).slice(0, k).reduce((m, s) => m + s.count, 0)), 0);
    const href = e.visibility !== 'public' ? `join.html?c=${e.share_code}` : `exam.html?id=${e.id}`;
    let action;
    if (a && a.finished_at) action = h('a', { class: 'btn ghost', href: `result.html?attempt=${a.id}` }, `ফল: ${bnNum(fmtMarks(a.score))}`);
    else if (a) action = h('a', { class: 'btn', href }, 'চালিয়ে যাও');
    else if (e.status === 'published') action = h('a', { class: 'btn', href }, 'শুরু করো');
    else action = h('span', { class: 'badge gray' }, 'বন্ধ');
    grid.append(h('div', { class: 'card exam-card' },
      h('div', {}, e.format_id && fmt[e.format_id] ? h('span', { class: 'badge' }, fmt[e.format_id].name_bn || fmt[e.format_id].name) : null,
        e.live ? h('span', { class: 'badge live' }, 'লাইভ') : null, e.visibility === 'community' ? h('span', { class: 'badge gray' }, 'কমিউনিটি') : null,
        e.visibility === 'private' ? h('span', { class: 'badge gray' }, 'প্রাইভেট') : null),
      h('h3', {}, e.title),
      h('div', { class: 'facts' },
        h('span', { class: 'badge' }, `${bnNum(total)} প্রশ্ন`),
        h('span', { class: 'badge' }, `${bnNum(e.duration_min)} মিনিট`),
        h('span', { class: 'badge' }, `+${bnNum(fmtMarks(e.marks_correct))} / −${bnNum(fmtMarks(e.marks_wrong))}`)),
      e.live && e.starts_at ? h('div', { class: 'live-at' }, icon('clock'), new Date(e.starts_at).toLocaleString('bn-BD', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : null,
      h('div', { class: 'actions' }, action)));
  }
}

async function notices() {
  const { data } = await sb.from('ex_announcements').select('id, title, body, created_at').eq('active', true).order('created_at', { ascending: false }).limit(5);
  for (const n of data || []) {
    app.append(h('div', { class: 'card notice' }, h('b', {}, n.title), n.body ? h('p', { style: 'margin:6px 0 0;white-space:pre-line' }, n.body) : null));
  }
}

main().catch(e => { app.innerHTML = ''; app.append(h('div', { class: 'card warn' }, errText(e))); });
