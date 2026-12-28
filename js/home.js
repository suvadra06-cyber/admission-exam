import { sb, configured, $, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox, fmtMarks, toast, errText,
  isExaminer, isAdmin, logoMark, themeButton, icon, bnNum, codeFrom, qparam, APP_VERSION, activityRow } from './common.js';
import { bankSets } from './bank.js';
import { pushCard } from './push.js';
import { UNIS, CHAPTER_NAME } from './syllabus.js';

const app = $('#app');

function codeBox() {
  const inp = h('input', { type: 'text', placeholder: 'কোড বা লিংক', 'aria-label': 'পরীক্ষার কোড বা লিংক', autocomplete: 'off' });
  const go = () => { const c = codeFrom(inp.value); if (!c) { inp.focus(); return; } location.href = `join.html?c=${c}`; };
  inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') go(); });
  return h('div', { class: 'codebox' }, inp, h('button', { class: 'btn', onclick: go }, 'জয়েন'));
}

// The sign-in background: rows of OMR answer bubbles, one filled in each row, rising slowly and faded in the middle.
// The row of answer bubbles in the corner of the home card, one of them filled.
function heroBubbles() {
  return h('div', { class: 'hero-bub', 'aria-hidden': 'true' }, ...['ক', 'খ', 'গ', 'ঘ'].map((l, i) => h('span', { class: i === 2 ? 'on' : '' }, l)));
}

function omrBg() {
  const rows = [2, 0, 3, 1].map((on, r) => [0, 1, 2, 3].map(i => `<circle cx="${18 + i * 28}" cy="${20 + r * 36}" r="8"${i === on ? ' class="on"' : ''}/>`).join('')).join('');
  return h('div', { class: 'omr-bg', 'aria-hidden': 'true', html: `<svg><defs><pattern id="omrp" width="132" height="144" patternUnits="userSpaceOnUse">${rows}</pattern></defs><rect width="100%" height="100%" fill="url(#omrp)"/></svg>` });
}

// The sign-in screen: the mark on its tile above four answer bubbles, where গ fills in (নির্ণায়ক decides), then the name and the card.
function authScreen() {
  const opts = h('div', { class: 'auth-opts' }, ...['ক', 'খ', 'গ', 'ঘ'].map((l, i) => h('span', { class: i === 2 ? 'on' : '' }, l)));
  return h('section', { class: 'auth' }, themeButton('corner'), omrBg(),
    h('div', { class: 'auth-in' },
      h('div', { class: 'auth-art', 'aria-hidden': 'true' }, h('div', { class: 'auth-tile' }, logoMark('auth-logo')), opts),
      h('div', { class: 'auth-side' },
        h('h1', { class: 'auth-name' }, 'নির্ণায়ক'),
        h('div', { class: 'auth-latin' }, 'NIRNAYOK', h('small', { class: 'ver' }, `v${APP_VERSION}`)),
        h('p', { class: 'auth-tag' }, 'ভর্তি পরীক্ষার প্রস্তুতি, ', h('em', {}, 'আসল পরীক্ষার মতো')),
        h('div', { class: 'auth-chips' }, ...[['list', 'ভার্চুয়াল ওএমআর'], ['spark', 'Disha AI মডেল টেস্ট'], ['bolt', 'লাইভ পরীক্ষা']].map(([ic, t]) => h('span', {}, icon(ic), t))),
        h('div', { class: 'auth-card' },
          h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যান'),
          h('div', { class: 'auth-or' }, 'পরীক্ষার কোড আছে?'), codeBox(),
          h('a', { class: 'auth-legal small muted', href: 'privacy.html' }, 'গোপনীয়তা নীতি')))));
}

function roleScreen(profile) {
  const pick = async (role, btn) => {
    btn.disabled = true;
    const { data, error } = await sb.rpc('ex_choose_role', { p_role: role });
    if (error) { btn.disabled = false; return toast(errText(error), 'bad'); }
    if (role === 'examiner') toast(data === 'examiner' ? 'আপনি এখন পরীক্ষক।' : 'অনুরোধ পাঠানো হয়েছে। অনুমোদন পেলে জানতে পারবেন।', 'good');
    setTimeout(() => { location.href = role === 'examiner' && data === 'examiner' ? 'admin.html' : 'index.html'; }, 700);
  };
  const first = (profile?.full_name || '').split(' ')[0];
  const opt = (role, ic, title, desc) => {
    const b = h('button', { class: `role-opt ${role}`, onclick: () => pick(role, b) },
      h('span', { class: 'ri' }, icon(ic)), h('span', {}, h('b', {}, title), h('span', { class: 'd' }, desc)));
    return b;
  };
  return h('section', { class: 'auth solo' }, themeButton('corner'), omrBg(),
    h('div', { class: 'auth-card solo' },
      logoMark('auth-logo'),
      h('h1', { class: 'auth-hi' }, first ? `স্বাগতম, ${first}` : 'স্বাগতম'),
      h('p', { class: 'muted' }, 'আপনি কে?'),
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
  // the owner can look at the students' home (suggestions, exams) without being able to sit anything
  const peek = profile?.role === 'owner' && qparam('view') === 'student';
  if (isExaminer(profile) && !peek) return teacherHome(user, profile, first);
  if (peek) app.append(h('div', { class: 'card notice' }, 'আপনি শিক্ষার্থীর চোখে হোম দেখছেন। ', h('a', { href: 'index.html' }, 'নিজের হোমে ফিরুন')));
  const streak = h('a', { class: 'streak hidden', href: 'me.html' }, icon('flame'), h('b', {}));
  const hour = new Date().getHours(), greet = hour < 12 ? 'সুপ্রভাত' : hour < 17 ? 'শুভ দুপুর' : hour < 20 ? 'শুভ সন্ধ্যা' : 'শুভ রাত্রি';
  app.append(h('div', { class: 'hello hero' }, heroBubbles(), h('div', { class: 'hero-t' }, h('span', { class: 'hero-k' }, greet), h('h1', {}, first ? `হ্যালো, ${first}` : 'হ্যালো'), h('p', { class: 'hero-sub' }, 'আজ কোন অধ্যায় ঝালিয়ে নেবেন?')), streak));
  const progressP = sb.rpc('ex_my_progress').then(({ data }) => data, () => null);
  progressP.then(data => { if (data?.streak) { streak.lastChild.textContent = `${bnNum(data.streak)} দিন`; streak.classList.remove('hidden'); } });
  const LET = ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ']; let ti = 0;
  const tile = (cls, href, ic, t) => h('a', { class: `tile ${cls}`, href }, h('span', { class: 'ti' }, icon(ic)), h('b', {}, t), h('i', { class: 'opt-l', 'aria-hidden': 'true' }, LET[ti++ % 6]));
  app.append(h('div', { class: 'tiles' },
    tile('v', 'practice.html?mode=quick', 'bolt', 'দ্রুত পরীক্ষা'), tile('m', 'practice.html?mode=chapter', 'list', 'অধ্যায়ভিত্তিক পরীক্ষা'),
    tile('s', 'practice.html#bank', 'bank', 'প্রশ্নব্যাংক'), tile('p', 'practice.html?mode=custom', 'sliders', 'নিজের মতো পরীক্ষা'),
    tile('m', 'practice.html?mode=mistakes', 'notebook', 'ভুলের খাতা'), tile('s', 'doubt.html', 'help', 'প্রশ্ন জিজ্ঞাসা')));

  const pushSlot = h('div', {});
  app.append(pushSlot);
  pushCard().then(c => { if (c) pushSlot.replaceWith(c); }, () => {});
  const suggBox = h('div', {});
  app.append(suggBox);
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

  suggestions(suggBox, exams, byExam, progressP).catch(() => {});

  const grid = h('div', { class: 'exam-grid' });
  app.append(h('div', { class: 'sec-h' }, h('h2', {}, 'লাইভ পরীক্ষা')), grid);
  if (!exams.length) grid.append(h('div', { class: 'empty' }, h('p', {}, 'এখন কোনো পরীক্ষা খোলা নেই।')));

  for (const e of exams) {
    const a = byExam[e.id];
    const total = (e.sections || []).filter(s => !s.group).reduce((n, s) => n + s.count, 0)
      + Object.entries(e.pick_groups || {}).reduce((n, [g, k]) => n + (e.sections.filter(s => s.group === g).slice(0, k).reduce((m, s) => m + s.count, 0)), 0);
    const href = e.visibility !== 'public' ? `join.html?c=${e.share_code}` : `exam.html?id=${e.id}`;
    let action;
    if (a && a.finished_at) action = h('a', { class: 'btn ghost', href: `result.html?attempt=${a.id}` }, `ফল: ${bnNum(fmtMarks(a.score))}`);
    else if (a) action = h('a', { class: 'btn', href }, 'চালিয়ে যান');
    else if (e.status === 'published') action = h('a', { class: 'btn', href }, 'শুরু করুন');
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

// ---------------------------------------------------------------- suggested for this student
// A few papers picked for this student: past papers of the universities they practise for most (recent tests count
// more), new exams from teachers they haven't sat, and a test on their weakest chapters. Weighted, then drawn at
// random, so the list changes from visit to visit but leans toward what they focus on.
async function suggestions(box, exams, byExam, progressP) {
  const [sets, prog] = await Promise.all([bankSets().catch(() => []), progressP]);
  const practice = prog?.practice || [];
  const done = new Set(practice.map(p => p.set_id).filter(Boolean));
  const uniW = {}; let total = 0;
  practice.slice(-40).forEach((p, i, a) => { if (!p.uni) return; const w = 1 + i / a.length; uniW[p.uni] = (uniW[p.uni] || 0) + w; total += w; });
  const enShare = practice.filter(p => /-en$/.test(p.set_id || '')).length / Math.max(1, practice.filter(p => p.set_id).length);
  const wantEn = enShare > 0.5;
  const top = Object.entries(uniW).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const pool = [];
  for (const s of sets) {
    if (done.has(s.id) || (/-en$/.test(s.id) || s.pattern?.lang === 'en') !== wantEn) continue;
    const unis = [s.uni, ...(s.pattern?.also || [])].filter(k => UNIS[k]);
    if (!unis.length) continue;
    const share = Math.max(...unis.map(k => (uniW[k] || 0) / (total || 1)));
    const k = unis.find(x => uniW[x]) || unis[0];
    pool.push({ w: 1 + 8 * share + (s.year >= 2024 ? 0.5 : 0), href: `practice.html?set=${encodeURIComponent(s.id)}`, title: s.label, tag: UNIS[k].short,
      why: uniW[k] && top[0] === k ? 'আপনি সবচেয়ে বেশি এটার প্রস্তুতি নিচ্ছ' : uniW[k] ? 'আপনার প্রস্তুতির বিশ্ববিদ্যালয়' : 'বিগত বছরের প্রশ্ন' });
  }
  for (const e of exams || []) {
    if (byExam[e.id] || e.status !== 'published') continue;
    pool.push({ w: 6, href: e.visibility !== 'public' ? `join.html?c=${e.share_code}` : `exam.html?id=${e.id}`, title: e.title, tag: e.live ? 'লাইভ' : 'মডেল টেস্ট', why: 'নতুন পরীক্ষা, এখনো দেননি' });
  }
  // weakest chapters: at least 4 answers and under half right
  const sum = {};
  for (const p of practice) for (const [c, [r, w]] of Object.entries(p.by_topic || {})) if (CHAPTER_NAME[c]) { sum[c] ||= [0, 0]; sum[c][0] += r; sum[c][1] += w; }
  const weak = Object.entries(sum).filter(([, [r, w]]) => r + w >= 4 && r / (r + w) < 0.5).sort((a, b) => a[1][0] / (a[1][0] + a[1][1]) - b[1][0] / (b[1][0] + b[1][1])).slice(0, 3).map(([c]) => c);
  const fixed = [];
  // a full model test in the real pattern of the university they prepare for most, made from the bank for them
  const mu = top.find(k => sets.some(s => s.uni === k || s.pattern?.also?.includes(k))) || Object.keys(UNIS).find(k => sets.some(s => s.uni === k));
  if (mu) fixed.push({ href: `practice.html?mode=model&uni=${mu}`, title: `${UNIS[mu].short} পূর্ণ মডেল টেস্ট`, tag: 'Disha AI Special Model Test', why: weak.length ? 'আপনার দুর্বল অধ্যায় আর নতুন প্রশ্ন মিলিয়ে' : 'আসল পরীক্ষার মতো, নতুন প্রশ্ন আগে' });
  // the newest Disha AI model test (MT-1, MT-2, ...) of that university that they haven't taken yet
  const mtNum = s => Number(s.id.split('-').pop()) || 0;
  const mt = mu && sets.filter(s => /^othoi-mt-/.test(s.id) && s.uni === mu && !done.has(s.id)).sort((a, b) => mtNum(b) - mtNum(a))[0];
  if (mt) { fixed.push({ href: `practice.html?set=${encodeURIComponent(mt.id)}`, title: `${UNIS[mu].short}: ${mt.label}`, tag: 'Disha AI', why: 'Disha AI-এর নতুন মডেল টেস্ট, এখনো দেননি' }); for (let i = pool.length - 1; i >= 0; i--) if (pool[i].href === fixed.at(-1).href) pool.splice(i, 1); }
  if (weak.length) fixed.push({ href: `practice.html?mode=custom&ch=${weak.join(',')}`, title: weak.map(c => CHAPTER_NAME[c]).join(', '), tag: 'দুর্বল অধ্যায়', why: 'এখানে অর্ধেকের কম সঠিক হয়েছে' });
  else if ((prog?.mistakes || 0) >= 5) fixed.push({ href: 'practice.html?mode=mistakes', title: 'ভুলের খাতা', tag: `${bnNum(prog.mistakes)}টি প্রশ্ন`, why: 'আগে ভুল হওয়া প্রশ্ন আবার' });

  const draw = () => {
    const picked = pool.map(x => ({ x, k: Math.random() ** (1 / x.w) })).sort((a, b) => b.k - a.k).slice(0, 4 - fixed.length).map(o => o.x);
    const items = [...fixed, ...picked];
    if (!items.length) { box.replaceChildren(); return; }
    box.replaceChildren(h('div', { class: 'sec-h' }, h('h2', {}, 'আপনার জন্য'), h('button', { class: 'btn ghost small', onclick: draw, 'aria-label': 'আরও দেখান' }, icon('rotate'))),
      h('div', { class: 'sugg-grid' }, ...items.map(it => h('a', { class: 'card sugg', href: it.href },
        h('span', { class: 'badge' }, it.tag), h('b', {}, it.title), h('span', { class: 'small muted' }, it.why)))));
  };
  draw();
}

// ---------------------------------------------------------------- teacher's home
// Teachers set, run and mark exams, so their home is about their exams, not about taking any.
async function teacherHome(user, profile, first) {
  const admin = isAdmin(profile), owner = profile.role === 'owner';
  app.append(h('div', { class: 'hello hero t' }, heroBubbles(), h('div', { class: 'hero-t' }, h('span', { class: 'hero-k' }, { owner: 'মালিক', admin: 'অ্যাডমিন' }[profile.role] || 'পরীক্ষক'), h('h1', {}, first ? `হ্যালো, ${first}` : 'হ্যালো'), h('p', { class: 'hero-sub' }, 'পরীক্ষা বানান, চালান আর ফল দেখুন এক জায়গায়।'))));
  const LET = ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ']; let ti = 0;
  const tile = (cls, href, ic, t) => h('a', { class: `tile ${cls}`, href }, h('span', { class: 'ti' }, icon(ic)), h('b', {}, t), h('i', { class: 'opt-l', 'aria-hidden': 'true' }, LET[ti++ % 6]));
  app.append(h('div', { class: 'tiles' },
    tile('v', 'admin.html?new=1', 'pen', 'নতুন পরীক্ষা'), tile('m', 'admin.html', 'grid', admin ? 'সব পরীক্ষা' : 'আমার পরীক্ষা'),
    tile('s', 'community.html', 'people', 'কমিউনিটি'), admin ? tile('p', 'bank.html', 'bank', 'প্রশ্নব্যাংক') : tile('p', 'doubt.html', 'help', 'প্রশ্ন জিজ্ঞাসা')));
  await notices();
  if (owner) { app.append(h('div', { class: 'row', style: 'margin:-2px 0 4px' }, h('a', { class: 'btn ghost small', href: 'index.html?view=student' }, icon('eye'), h('span', {}, 'শিক্ষার্থীরা হোমে কী দেখে, দেখুন')))); ownerFeed(); }
  let q = sb.from('ex_exams').select('id, title, status, live, starts_at, created_by').order('created_at', { ascending: false }).limit(admin ? 8 : 20);
  if (!admin) q = q.eq('created_by', user.id);
  const [{ data: exams }, { data: stats }] = await Promise.all([q, sb.rpc('ex_exam_stats')]);
  const st = Object.fromEntries((stats || []).map(x => [x.exam_id, x]));
  const word = { draft: 'খসড়া', published: 'চলছে', closed: 'বন্ধ' };
  const list = h('div', { class: 'card' });
  app.append(h('div', { class: 'sec-h' }, h('h2', {}, admin ? 'সাম্প্রতিক পরীক্ষা' : 'আমার পরীক্ষা'), h('a', { class: 'btn ghost small', href: 'admin.html' }, 'সব')), list);
  if (!exams?.length) { list.append(h('div', { class: 'empty' }, h('p', {}, 'এখনো কোনো পরীক্ষা নেই।'), h('a', { class: 'btn', href: 'admin.html?new=1' }, 'প্রথম পরীক্ষা বানান'))); return; }
  for (const e of exams) {
    const s = st[e.id] || {};
    list.append(h('a', { class: 'topic', href: `admin.html?exam=${e.id}${s.finished ? '&tab=res' : ''}` },
      h('span', { class: 'grow' }, e.title, h('div', { class: 'small muted' }, `${bnNum(s.questions ?? 0)}টি প্রশ্ন · ${bnNum(s.finished ?? 0)} জন জমা দিয়েছে`)),
      e.live ? h('span', { class: 'badge live' }, 'লাইভ') : null, h('span', { class: `badge ${e.status === 'published' ? '' : 'gray'}` }, word[e.status] || e.status)));
  }
}

// The owner's latest activity: sign-ups, sign-ins and exams taken. Needs update-11.sql.
async function ownerFeed() {
  const box = h('div', {});
  app.append(box);
  const { data, error } = await sb.rpc('ex_owner_activity', { p_limit: 6 });
  if (error || !data?.length) return;
  box.append(h('div', { class: 'sec-h' }, h('h2', {}, 'সাম্প্রতিক কার্যকলাপ'), h('a', { class: 'btn ghost small', href: 'panel.html#activity' }, 'সব দেখুন', icon('next'))),
    h('div', { class: 'card act-list' }, ...data.map(r => activityRow(r))));
}

async function notices() {
  const { data } = await sb.from('ex_announcements').select('id, title, body, created_at').eq('active', true).order('created_at', { ascending: false }).limit(5);
  // a student can close a notice with ×; it stays closed on this device
  const KEY = 'othoi-closed-notices';
  let shut = []; try { shut = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { /* none */ }
  for (const n of (data || []).filter(n => !shut.includes(n.id))) {
    const card = h('div', { class: 'card notice notice-x' },
      h('button', { class: 'x', type: 'button', 'aria-label': 'বন্ধ করুন', title: 'বন্ধ করুন', onclick: () => {
        shut = [...shut.filter(x => x !== n.id), n.id].slice(-50); localStorage.setItem(KEY, JSON.stringify(shut));
        card.classList.add('gone'); setTimeout(() => card.remove(), 220);
      } }, '×'),
      h('b', {}, n.title), n.body ? h('p', { style: 'margin:6px 0 0;white-space:pre-line' }, n.body) : null);
    app.append(card);
  }
}

main().catch(e => { app.innerHTML = ''; app.append(h('div', { class: 'card warn' }, errText(e))); });
