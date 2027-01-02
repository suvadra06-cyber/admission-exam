import { sb, configured, $, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox, fmtMarks, toast, errText,
  isExaminer, isAdmin, logoMark, themeButton, icon, bnNum, codeFrom, qparam, APP_VERSION, activityRow, startChoice, liveNow, pageFailed, PREVIEW, track, sheet, onSwipe } from './common.js';
import { preferEn, modelTests, over, examUni, uniShort, dayText, mtCard, examCard } from './examcards.js';
import { feedbackCard, feedbackPopup } from './feedback.js';
import { duo } from './duo.js';
import { bankSets } from './bank.js';
import { pushCard } from './push.js';
import { UNIS, CHAPTER_NAME, CHAPTERS, SUBJECTS } from './syllabus.js';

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
        h('div', { class: 'auth-latin' }, 'NIRNAYOK'),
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
  // A plain home: a greeting line, six shortcuts, then four tabs (for you, exams, drills, challenges). No hero block.
  document.body.classList.add('home-s');
  if (PREVIEW) document.body.classList.add('home-v');   // new look: more room between parts, tabs with icons and a sliding switch
  const streak = h('a', { class: 'streak hidden', href: 'me.html' }, icon('flame'), h('b', {}));
  const hour = new Date().getHours(), greet = hour < 12 ? 'সুপ্রভাত' : hour < 17 ? 'শুভ দুপুর' : hour < 20 ? 'শুভ সন্ধ্যা' : 'শুভ রাত্রি';
  app.append(h('div', { class: 'home-hello' }, h('div', {}, h('div', { class: 'small muted' }, greet), h('h1', {}, first ? `হ্যালো, ${first}` : 'হ্যালো')), streak));
  const progressP = sb.rpc('ex_my_progress').then(({ data }) => data, () => null);
  progressP.then(data => { if (data?.streak) { streak.lastChild.textContent = `${bnNum(data.streak)} দিন`; streak.classList.remove('hidden'); } });
  // new look: each shortcut gets a small solid colour icon, and the question bank opens its own page
  const tile = (href, ic, t, c) => h('a', { class: PREVIEW ? `tile pk ${c}` : 'tile', href }, h('span', { class: 'ti' }, icon(ic)), h('b', {}, t));
  app.append(h('div', { class: 'tiles' },
    tile('practice.html?mode=quick', 'bolt', 'দ্রুত পরীক্ষা', 'c-purple'), tile('practice.html?mode=chapter', 'list', 'অধ্যায়ভিত্তিক পরীক্ষা', 'c-teal'),
    tile(PREVIEW ? 'papers.html' : 'practice.html#bank', 'bank', 'প্রশ্নব্যাংক', 'c-amber'), tile('practice.html?mode=custom', 'sliders', 'নিজের মতো পরীক্ষা', 'c-blue'),
    tile('practice.html?mode=mistakes', 'notebook', 'ভুলের খাতা', 'c-pink'), tile('doubt.html', 'help', 'প্রশ্ন জিজ্ঞাসা', 'c-teal')));

  const pushSlot = h('div', {});
  app.append(pushSlot);
  pushCard().then(c => { if (c) pushSlot.replaceWith(c); }, () => {});
  const suggBox = h('div', {}), examBox = h('div', {}), drillBox = h('div', {}), chalBox = h('div', {});
  const panes = { sugg: suggBox, exams: examBox, drill: drillBox, chal: chalBox };
  const TABS = [['sugg', 'আপনার জন্য'], ['exams', 'পরীক্ষা'], ['drill', 'ড্রিল'], ['chal', 'চ্যালেঞ্জ']];
  let on = panes[location.hash.slice(1)] ? location.hash.slice(1) : sessionStorage.getItem('home_tab') || 'sugg';
  const TAB_IC = { sugg: ['spark', 'c-purple'], exams: ['grid', 'c-blue'], drill: ['target', 'c-teal'], chal: ['trophy', 'c-amber'] };
  const thumb = PREVIEW ? h('span', { class: 'ht-thumb', 'aria-hidden': 'true' }) : null;
  const tabBar = h('div', { class: PREVIEW ? 'home-tabs ht' : 'home-tabs', role: 'tablist' }, thumb, ...TABS.map(([k, t]) => h('button', { type: 'button', role: 'tab', dataset: { k }, class: PREVIEW ? TAB_IC[k][1] : null, onclick: () => show(k) },
    PREVIEW ? h('span', { class: 'ht-i' }, icon(TAB_IC[k][0])) : null, PREVIEW ? h('span', { class: 'ht-t' }, t) : t)));
  const order = TABS.map(([k]) => k);
  const show = k => {
    const from = order.indexOf(on);
    on = panes[k] ? k : 'sugg'; sessionStorage.setItem('home_tab', on);
    tabBar.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.k === on)));
    Object.entries(panes).forEach(([kk, el]) => { el.hidden = kk !== on; });
    if (!PREVIEW) return;
    const to = order.indexOf(on);
    thumb.style.transform = `translateX(${to * 100}%)`;
    // the new pane slides in from the side of the tab that was pressed
    const el = panes[on]; el.classList.remove('pane-l', 'pane-r'); void el.offsetWidth;
    if (from !== to && from >= 0) el.classList.add(to > from ? 'pane-r' : 'pane-l');
  };
  addEventListener('hashchange', () => { if (panes[location.hash.slice(1)]) show(location.hash.slice(1)); });
  // swipe the list sideways to move to the next or the previous tab
  Object.values(panes).forEach(el => onSwipe(el, () => show(order[Math.min(order.length - 1, order.indexOf(on) + 1)]), () => show(order[Math.max(0, order.indexOf(on) - 1)])));
  await notices();
  app.append(tabBar, suggBox, examBox, drillBox, chalBox);
  show(on);
  feedbackPopup(profile, sheet);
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

  const setsP = bankSets().catch(() => []);
  suggestions(suggBox, exams, byExam, progressP, setsP).catch(() => {});
  drills(drillBox, progressP).catch(() => {});
  challenges(chalBox).catch(() => {});

  // Every exam a teacher has put up and every model test (Disha AI's and ours), newest first. New ones show on the next visit.
  const grid = h('div', { class: 'exam-grid' });
  examBox.append(h('div', { class: 'sec-h' }, h('h2', {}, 'লাইভ পরীক্ষা ও মডেল টেস্ট')), grid);
  const [sets, prog] = await Promise.all([setsP, progressP]);
  const practice = prog?.practice || [];
  const doneSet = {}; for (const p of practice) if (p.set_id) doneSet[p.set_id.replace(/-en$/, '')] = p;   // the latest try of each test
  const wantEn = preferEn(practice);
  const cards = [];
  for (const e of exams.filter(e => !over(examUni(e), e.published_at || e.created_at))) cards.push({ at: e.published_at || e.created_at, open: e.status === 'published', el: examCard(e, byExam[e.id], fmt) });
  for (const m of modelTests(sets).filter(m => !over(m.uni, m.at))) cards.push({ at: m.at, open: true, el: mtCard(m, wantEn, doneSet[m.id]) });
  cards.sort((a, b) => (b.open - a.open) || (new Date(b.at) - new Date(a.at)));
  if (!cards.length) grid.append(h('div', { class: 'empty' }, h('p', {}, 'এখন কোনো পরীক্ষা খোলা নেই।')));
  const SHOW = 8;
  grid.append(...cards.slice(0, SHOW).map(c => c.el));
  if (cards.length > SHOW) {
    const more = h('button', { class: 'btn ghost', onclick: () => { more.remove(); grid.append(...cards.slice(SHOW).map(c => c.el)); } }, `আরও ${bnNum(cards.length - SHOW)}টি দেখুন`);
    examBox.append(h('div', { class: 'center', style: 'margin-top:10px' }, more));
  }
}

// Accuracy by chapter from the student's practice (right, wrong, skipped), used by the For You tab and the Drill tab.
function chapterStats(practice) {
  const sum = {};
  for (const p of practice) for (const [c, v] of Object.entries(p.by_topic || {})) if (CHAPTER_NAME[c]) { const [r, w, sk = 0] = v; sum[c] ||= [0, 0, 0]; sum[c][0] += r; sum[c][1] += w; sum[c][2] += sk; }
  return sum;
}
const accOf = ([r, w, sk]) => r / Math.max(1, r + w + sk);
const SUBJ_OF = Object.fromEntries(Object.entries(CHAPTERS).flatMap(([s, list]) => list.map(([c]) => [c, s])));

// The Drill tab: every chapter they have answered at least 4 questions from, weakest first, each one tap from a drill.
async function drills(box, progressP) {
  const prog = await progressP, practice = prog?.practice || [];
  const sum = chapterStats(practice);
  const rows = Object.entries(sum).filter(([, v]) => v[0] + v[1] + v[2] >= 4).sort((a, b) => accOf(a[1]) - accOf(b[1]));
  const weak = rows.filter(([, v]) => accOf(v) < 0.6);
  const head = h('div', { class: 'sec-h' }, h('h2', {}, 'এক চাপে ড্রিল'));
  if (!rows.length) {
    box.replaceChildren(head, h('div', { class: 'card empty' }, h('p', {}, 'কয়েকটি পরীক্ষা দিলে এখানে অধ্যায় ধরে আপনার সঠিকের হার আর ড্রিল আসবে।'), h('a', { class: 'btn', href: 'practice.html?mode=chapter' }, 'অধ্যায়ভিত্তিক পরীক্ষা')));
    return;
  }
  const row = ([c, v]) => { const pct = Math.round(accOf(v) * 100);
    return h('a', { class: 'drill-row', href: `practice.html?mode=custom&ch=${c}` },
      h('span', { class: 'drill-t' }, h('b', {}, CHAPTER_NAME[c]), h('small', { class: 'muted' }, `${SUBJECTS[SUBJ_OF[c]] || ''} · ${bnNum(v[0] + v[1] + v[2])}টি উত্তর`)),
      h('span', { class: 'meter' }, h('i', { class: pct < 40 ? 'bad' : pct < 60 ? 'warn' : 'ok', style: `width:${Math.max(3, pct)}%` })),
      h('b', { class: 'drill-p' }, `${bnNum(pct)}%`), h('span', { class: 'btn small ghost' }, 'ড্রিল')); };
  const SHOW = 10, listEl = h('div', { class: 'card drill-list' }, ...rows.slice(0, SHOW).map(row));
  const more = rows.length > SHOW ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => { more.remove(); listEl.append(...rows.slice(SHOW).map(row)); } }, `আরও ${bnNum(rows.length - SHOW)}টি দেখুন`) : null;
  box.replaceChildren(head,
    weak.length > 1 ? h('a', { class: 'card drill-all', href: `practice.html?mode=custom&ch=${weak.slice(0, 3).map(([c]) => c).join(',')}` },
      h('span', { class: 'grow' }, h('b', {}, `দুর্বল ${bnNum(Math.min(3, weak.length))}টি অধ্যায় একসাথে`), h('small', { class: 'muted' }, weak.slice(0, 3).map(([c]) => CHAPTER_NAME[c]).join(', '))), h('span', { class: 'btn small' }, 'শুরু')) : null,
    listEl, more ? h('div', { class: 'center', style: 'margin:-2px 0 12px' }, more) : null,
    (prog?.mistakes || 0) > 0 ? h('a', { class: 'card drill-all', href: 'practice.html?mode=mistakes' }, h('span', { class: 'grow' }, h('b', {}, 'ভুলের খাতা'), h('small', { class: 'muted' }, `${bnNum(prog.mistakes)}টি ভুল ও বাদ দেওয়া প্রশ্ন`)), h('span', { class: 'btn small ghost' }, 'খুলুন')) : null);
}

// The Challenge tab: challenges from the last 14 days, and how to start one.
async function challenges(box) {
  const { data } = await sb.rpc('ex_my_challenges');
  const list = data || [];
  box.replaceChildren(h('div', { class: 'sec-h' }, h('h2', {}, 'বন্ধুর সাথে চ্যালেঞ্জ')),
    h('p', { class: 'small muted' }, 'যেকোনো প্রশ্নপত্রের পাতা বা ফলের পাতা থেকে “বন্ধুকে চ্যালেঞ্জ করুন” চাপুন, লিংকটি বন্ধুকে পাঠান। নিজে দেওয়ার পর বন্ধুর প্রতিটি টিক লাইভ দেখা যায়। একই সময়ে দিলে কেউ কারও উত্তর দেখে না।'),
    list.length ? h('div', { class: 'card drill-list' }, ...list.map(c => h('a', { class: 'drill-row', href: `practice.html?challenge=${c.id}` },
      h('span', { class: 'drill-t' }, h('b', {}, c.title || ''), h('small', { class: 'muted' }, `${c.mine ? 'আপনি দিয়েছেন' : `${c.host} দিয়েছে`} · ${bnNum(c.people)} জন · ${dayText(c.created_at)}`)),
      h('span', { class: 'btn small ghost' }, 'দেখুন'))))
      : h('div', { class: 'card empty' }, h('p', {}, 'এখনো কোনো চ্যালেঞ্জ নেই।'), h('a', { class: 'btn', href: 'practice.html#bank' }, 'প্রশ্নব্যাংক থেকে বেছে নিন')));
}

// ---------------------------------------------------------------- suggested for this student
// Built from this student's own results, in a fixed order so it reads like advice:
// a score forecast for the university they prepare for most, the newest model test they haven't sat,
// their weakest chapters as one-tap drills, the newest question bank of that university they haven't done,
// a full model test in the real pattern, the mistake notebook, and teacher exams they haven't sat.
async function suggestions(box, exams, byExam, progressP, setsP) {
  const items = await suggestItems(exams, byExam, progressP, setsP);
  if (!items.length) { box.replaceChildren(); return; }
  box.replaceChildren(h('div', { class: 'sugg-grid' }, ...items.slice(0, 7).map(it => h('a', { class: 'card sugg', href: it.href },
      h('span', { class: 'badge' }, it.tag), h('b', {}, it.title), it.why ? h('small', { class: 'muted' }, it.why) : null))));
}
async function suggestItems(exams, byExam, progressP, setsP) {
  const [sets, prog] = await Promise.all([setsP, progressP]);
  const practice = prog?.practice || [];
  const done = new Set(practice.map(p => p.set_id).filter(Boolean).map(id => id.replace(/-en$/, '')));
  const wantEn = preferEn(practice);
  const uniW = {};
  practice.slice(-40).forEach((p, i, a) => { if (p.uni && UNIS[p.uni] && !UNIS[p.uni].held) uniW[p.uni] = (uniW[p.uni] || 0) + 1 + i / a.length; });
  const top = Object.entries(uniW).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  // a university whose real exam is over (held) is not suggested any more
  const mu = top[0] || ['agri', ...Object.keys(UNIS)].find(k => !UNIS[k].held && sets.some(s => s.uni === k));
  const items = [];

  // 1. forecast: the average of the last five tests of that university, scaled to the real paper
  const mine = practice.filter(p => p.uni === mu && p.full_marks > 0);
  if (mine.length >= 3 && mine.slice(-5).some(p => p.right_n > 0) && mine.slice(-5).reduce((t, p) => t + p.score / p.full_marks, 0) / Math.min(5, mine.length) * (UNIS[mu]?.of || 100) >= 1) {
    const pct = l => l.reduce((t, p) => t + p.score / p.full_marks, 0) / l.length;
    const last = mine.slice(-5), prev = mine.slice(-10, -5), now = pct(last), of = UNIS[mu]?.of || 100;
    const trend = prev.length >= 2 ? now - pct(prev) : 0;
    items.push({ href: 'me.html', tag: 'পূর্বাভাস', title: `${uniShort(mu)}-এ সম্ভাব্য নম্বর ≈ ${bnNum(Math.max(0, Math.round(now * of)))}/${bnNum(of)}`,
      why: `শেষ ${bnNum(last.length)}টি পরীক্ষার গড় থেকে${trend > 0.03 ? ', বাড়ছে' : trend < -0.03 ? ', কমছে' : ''}` });
  }
  // 2. the newest model tests they haven't sat (their university first)
  const mts = modelTests(sets).filter(m => !done.has(m.id) && !over(m.uni, m.at)).sort((a, b) => ((b.uni === mu) - (a.uni === mu)) || (new Date(b.at) - new Date(a.at)));
  for (const m of mts.slice(0, practice.length ? 1 : 2)) {
    const s = (wantEn ? m.en : m.bn) || m.en || m.bn;
    items.push({ href: `practice.html?set=${encodeURIComponent(s.id)}`, tag: m.ai ? 'Disha AI' : 'নতুন মডেল টেস্ট', title: `${uniShort(m.uni)}: ${s.label}`, why: `${dayText(m.at)} প্রকাশিত, এখনো দেননি` });
  }
  // 3. weakest chapters: at least 4 answers and under 60% right, each its own drill
  const sum = chapterStats(practice), acc = accOf;
  const weak = Object.entries(sum).filter(([, v]) => v[0] + v[1] + v[2] >= 4 && acc(v) < 0.6).sort((a, b) => acc(a[1]) - acc(b[1])).slice(0, 2);
  for (const [c, v] of weak) items.push({ href: `practice.html?mode=custom&ch=${c}`, tag: 'দুর্বল অধ্যায়', title: CHAPTER_NAME[c], why: `${bnNum(Math.round(acc(v) * 100))}% সঠিক · এক চাপে ড্রিল` });
  if (weak.length) items.push({ href: 'index.html#drill', tag: 'ড্রিল', title: 'সব অধ্যায়ের ড্রিল', why: 'দুর্বল থেকে শক্ত, এক জায়গায়' });
  // 4. a question bank: the newest past paper of that university they haven't done
  const mtIds = new Set(modelTests(sets).flatMap(m => [m.bn?.id, m.en?.id]));
  const bank = sets.filter(s => !mtIds.has(s.id) && s.origin !== 'ai' && !s.pattern?.hide && !done.has(s.id.replace(/-en$/, ''))
    && (s.uni === mu || s.pattern?.also?.includes(mu)) && !/-en$/.test(s.id))
    .sort((a, b) => (b.year || 0) - (a.year || 0))[0];
  const bankEn = bank && wantEn && sets.find(s => s.id === bank.id + '-en');
  if (bank) items.push({ href: `practice.html?set=${encodeURIComponent((bankEn || bank).id)}`, tag: 'প্রশ্নব্যাংক', title: (bankEn || bank).label, why: `${uniShort(mu)}-এর বিগত প্রশ্ন, এখনো দেননি` });
  // 5. a full model test in the real pattern, made for them
  if (mu) items.push({ href: `practice.html?mode=model&uni=${mu}`, tag: 'Disha AI স্পেশাল মডেল টেস্ট', title: `${uniShort(mu)} পূর্ণ মডেল টেস্ট`, why: weak.length ? 'দুর্বল অধ্যায় আর নতুন প্রশ্ন মিলিয়ে' : 'আসল পরীক্ষার মতো' });
  // 6. the mistake notebook (wrong and skipped questions)
  if ((prog?.mistakes || 0) >= 5) items.push({ href: 'practice.html?mode=mistakes', tag: 'ভুলের খাতা', title: `${bnNum(prog.mistakes)}টি প্রশ্ন আবার`, why: 'ভুল ও বাদ দেওয়া প্রশ্ন' });
  // 7. teacher exams they haven't sat
  for (const e of (exams || []).filter(e => !byExam[e.id] && e.status === 'published' && !over(examUni(e), e.published_at || e.created_at)).slice(0, 2))
    items.push({ href: e.visibility !== 'public' ? `join.html?c=${e.share_code}` : `exam.html?id=${e.id}`, tag: e.live ? 'লাইভ' : 'পরীক্ষা', title: e.title, why: 'নতুন পরীক্ষা, এখনো দেননি' });
  if (!practice.length) items.push({ href: 'practice.html?mode=chapter', tag: 'অধ্যায়ভিত্তিক', title: 'একটি অধ্যায় দিয়ে শুরু করুন', why: 'ফল দেখে পরের পরামর্শ আসবে' });

  return items;
}

// ---------------------------------------------------------------- the new home (preview)
// One column that reads top to bottom: hello, what to do next, where the exams are, the rest of the suggestions,
// challenges, then the two cards that can be closed. Practice tools live on the Practice tab only, exams on the Exams tab.
async function homePreview(user, profile, first) {
  document.body.classList.add('home-s', 'home-p');
  track('home');
  const streak = h('a', { class: 'streak-chip hidden', href: 'me.html' }, duo('flame'), h('b', {}));
  const now = new Date(), hour = now.getHours(), greet = hour < 12 ? 'সুপ্রভাত' : hour < 17 ? 'শুভ দুপুর' : hour < 20 ? 'শুভ সন্ধ্যা' : 'শুভ রাত্রি';
  const today = now.toLocaleDateString('bn-BD', { weekday: 'long', day: 'numeric', month: 'long' });
  app.append(h('div', { class: 'home-hello' }, h('div', {}, h('div', { class: 'small muted' }, `${greet} · ${today}`), h('h1', {}, first ? `হ্যালো, ${first}` : 'হ্যালো')), streak));
  const progressP = sb.rpc('ex_my_progress').then(({ data }) => data, () => null);
  progressP.then(data => { if (data?.streak) { streak.lastChild.textContent = `${bnNum(data.streak)} দিন`; streak.classList.remove('hidden'); } });
  await notices();
  if (profile?.suspended) return;

  // the four places, each with its own colour and picture, so a student sees at once where everything is
  const place = (cls, href, ic, t, d) => h('a', { class: `place ${cls}`, href }, h('span', { class: 'pi' }, duo(ic)), h('b', {}, t), h('small', {}, d), h('span', { class: 'pn' }));
  const pExam = place('c-purple', 'exams.html', 'exam', 'পরীক্ষা', 'লাইভ পরীক্ষা ও মডেল টেস্ট');
  const pPrac = place('c-teal', 'practice.html', 'target', 'অনুশীলন', 'দ্রুত, অধ্যায়ভিত্তিক, নিজের মতো');
  const pBank = place('c-amber', 'papers.html', 'books', 'প্রশ্নব্যাংক', 'বিগত বছরের প্রশ্নপত্র');
  const pProg = place('c-blue', 'me.html', 'bars', 'অগ্রগতি', 'নম্বর, র‍্যাংক, ভুলের খাতা');
  const nextBox = h('div', { class: 'next-slot' }, h('div', { class: 'card next-up skel' }));
  const forYou = h('div', {}), chal = h('div', {}), pushSlot = h('div', {});
  app.append(nextBox, h('div', { class: 'places' }, pExam, pPrac, pBank, pProg), forYou, chal, pushSlot);
  pushCard().then(c => { if (c) pushSlot.replaceWith(c); }, () => {});
  const fb = feedbackCard(); if (fb) app.append(fb);

  const [{ data: exams }, { data: attempts }] = await Promise.all([
    sb.from('ex_exams').select('*').in('status', ['published', 'closed']).order('published_at', { ascending: false }),
    sb.from('ex_attempts').select('id, exam_id, finished_at, deadline, score').eq('user_id', user.id),
  ]);
  const byExam = Object.fromEntries((attempts || []).map(a => [a.exam_id, a]));
  const setsP = bankSets().catch(() => []);
  const [sets, items, prog] = await Promise.all([setsP, suggestItems(exams || [], byExam, progressP, setsP).catch(() => []), progressP]);

  const pill = (el, text) => el.querySelector('.pn').replaceChildren(h('span', { class: 'pill' }, text));
  const openN = (exams || []).filter(e => e.status === 'published' && !byExam[e.id] && !over(examUni(e), e.published_at || e.created_at)).length
    + modelTests(sets).filter(m => !over(m.uni, m.at)).length;
  if (openN) pill(pExam, `${bnNum(openN)}টি খোলা`);
  const mtIds = new Set(modelTests(sets).flatMap(m => [m.bn?.id, m.en?.id]));
  const papers = sets.filter(s => !mtIds.has(s.id) && s.origin !== 'ai' && !s.pattern?.hide && !/-en$/.test(s.id)).length;
  if (papers) pill(pBank, `${bnNum(papers)}টি প্রশ্নপত্র`);
  const tests = (prog?.practice?.length || 0) + (prog?.exams?.length || 0);
  if (tests) pill(pProg, `${bnNum(tests)}টি পরীক্ষা দিয়েছেন`);
  if (prog?.mistakes) pill(pPrac, `ভুলের খাতায় ${bnNum(prog.mistakes)}`);

  // the first suggestion, big, with one button
  const top = items.find(it => it.tag !== 'পূর্বাভাস') || null, rest = items.filter(it => it !== top);
  nextBox.replaceChildren(...(top ? [h('a', { class: 'card next-up', href: top.href },
    h('span', { class: 'nu-art', 'aria-hidden': 'true' }, duo(tagIcon(top.tag))),
    h('div', { class: 'nu-k' }, 'এরপর যা দেবেন'), h('span', { class: 'nu-tag' }, top.tag), h('h2', {}, top.title), top.why ? h('p', {}, top.why) : null,
    h('span', { class: 'btn ghost' }, icon('play'), h('span', {}, 'শুরু করুন'))) ] : []));
  if (rest.length) forYou.replaceChildren(h('div', { class: 'sec-h' }, h('h2', {}, 'আপনার জন্য')),
    h('div', { class: 'card list-card' }, ...rest.slice(0, 5).map(it => h('a', { class: 'list-row', href: it.href },
      h('span', { class: `ri ${tagColor(it.tag)}` }, duo(tagIcon(it.tag))),
      h('span', { class: 'grow' }, h('small', { class: 'rk' }, it.tag), h('b', {}, it.title), it.why ? h('small', { class: 'muted' }, it.why) : null), icon('next')))));

  const { data: cl } = await sb.rpc('ex_my_challenges').then(r => r, () => ({ data: [] }));
  if (cl?.length) chal.replaceChildren(h('div', { class: 'sec-h' }, h('h2', {}, 'চ্যালেঞ্জ')),
    h('div', { class: 'card list-card' }, ...cl.slice(0, 3).map(c => h('a', { class: 'list-row', href: `practice.html?challenge=${c.id}` },
      h('span', { class: 'ri c-pink' }, duo('duel')),
      h('span', { class: 'grow' }, h('b', {}, c.title || ''), h('small', { class: 'muted' }, `${c.mine ? 'আপনি দিয়েছেন' : `${c.host} দিয়েছে`} · ${bnNum(c.people)} জন · ${dayText(c.created_at)}`)), icon('next')))));
}
const tagIcon = t => /পূর্বাভাস/.test(t) ? 'trophy' : /দুর্বল|ড্রিল/.test(t) ? 'flask' : /প্রশ্নব্যাংক/.test(t) ? 'books' : /Disha|মডেল/.test(t) ? 'spark' : /ভুল/.test(t) ? 'redo' : /অধ্যায়/.test(t) ? 'target' : 'exam';
const tagColor = t => /পূর্বাভাস/.test(t) ? 'c-blue' : /দুর্বল|ড্রিল|ভুল/.test(t) ? 'c-pink' : /প্রশ্নব্যাংক/.test(t) ? 'c-amber' : /অধ্যায়/.test(t) ? 'c-teal' : 'c-purple';

// ---------------------------------------------------------------- teacher's home
// Teachers set, run and mark exams, so their home is about their exams, not about taking any.
async function teacherHome(user, profile, first) {
  const admin = isAdmin(profile), owner = profile.role === 'owner';
  app.append(h('div', { class: 'hello hero t' }, heroBubbles(), h('div', { class: 'hero-t' }, h('span', { class: 'hero-k' }, { owner: 'প্রতিষ্ঠাতা', admin: 'অ্যাডমিন' }[profile.role] || 'পরীক্ষক'), h('h1', {}, first ? `হ্যালো, ${first}` : 'হ্যালো'))));
  const LET = ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ']; let ti = 0;
  const tile = (cls, href, ic, t) => h('a', { class: `tile ${cls}`, href }, h('span', { class: 'ti' }, icon(ic)), h('b', {}, t), h('i', { class: 'opt-l', 'aria-hidden': 'true' }, LET[ti++ % 6]));
  app.append(h('div', { class: 'tiles' },
    tile('v', 'admin.html?new=1', 'pen', 'নতুন পরীক্ষা'), tile('m', 'admin.html', 'grid', admin ? 'সব পরীক্ষা' : 'আমার পরীক্ষা'),
    tile('s', 'community.html', 'people', 'কমিউনিটি'), admin ? tile('p', 'bank.html', 'bank', 'প্রশ্নব্যাংক') : tile('p', 'doubt.html', 'help', 'প্রশ্ন জিজ্ঞাসা')));
  app.append(liveNow());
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

main().catch(pageFailed);
