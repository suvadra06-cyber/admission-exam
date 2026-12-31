// The student's own page: progress, streak and weak topics; remarks from examiners; the leaderboard.
import { $, $$, h, sb, configured, getUser, getProfile, renderTopbar, signIn, googleIcon, toast, errText, bnNum, fmtMarks, icon, isExaminer, reportSheet, sheet, ROLE_NAME, peerSheet } from './common.js';
import { printSpec } from './pdf.js';
import { bankSets, setQuestions } from './bank.js';
import { SUBJECTS, SUBJECT_ORDER, CHAPTER_NAME, CHAPTERS, UNIS } from './syllabus.js';

const app = $('#app');
const NS = 'http://www.w3.org/2000/svg';
const pct = (r, w) => (r + w ? Math.round(r / (r + w) * 100) : null);
const day = t => new Date(t).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' });
const avatar = (url, name) => (url ? h('img', { class: 'avatar', src: url, alt: '', referrerpolicy: 'no-referrer' }) : h('span', { class: 'avatar letter' }, (name || '?').trim()[0]));

// Scores over time, as a share of full marks. One line, one point per test.
function graph(points) {
  const W = 640, H = 220, L = 68, R = 16, T = 14, B = 30, n = points.length;
  const x = i => (n === 1 ? (L + W - R) / 2 : L + i * (W - L - R) / (n - 1)), y = v => T + (100 - v) * (H - T - B) / 100;
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.setAttribute('class', 'graph'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'সময়ের সাথে নম্বর');
  const el = (t, a, txt) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; s.append(e); return e; };
  for (const v of [0, 50, 100]) { el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'g-grid' }); el('text', { x: L - 8, y: y(v) + 4, class: 'g-lab', 'text-anchor': 'end' }, `${bnNum(v)}%`); }
  if (n > 1) el('polyline', { points: points.map((p, i) => `${x(i)},${y(p.v)}`).join(' '), class: 'g-line' });
  points.forEach((p, i) => { const c = el('circle', { cx: x(i), cy: y(p.v), r: n > 40 ? 2.5 : 4.5, class: 'g-dot' }); const t = document.createElementNS(NS, 'title'); t.textContent = `${p.title}: ${bnNum(p.v)}% (${day(p.at)})`; c.append(t); });
  el('text', { x: L, y: H - 8, class: 'g-lab' }, day(points[0].at)); if (n > 1) el('text', { x: W - R, y: H - 8, class: 'g-lab', 'text-anchor': 'end' }, day(points[n - 1].at));
  return s;
}

async function progress(box) {
  const { data: d, error } = await sb.rpc('ex_my_progress');
  if (error) throw error;
  const sum = {};
  for (const p of d.practice) for (const [k, [r, w]] of Object.entries(p.by_topic || {})) { sum[k] ||= [0, 0]; sum[k][0] += r; sum[k][1] += w; }
  const stat = (ic, v, k, href) => h(href ? 'a' : 'div', { class: 'stat with-ic', href }, icon(ic), h('b', {}, bnNum(v)), h('span', {}, k));
  box.append(h('div', { class: 'dash-stats four' }, stat('flame', d.streak, 'টানা দিন'), stat('check', d.points ?? 0, 'পয়েন্ট'), stat('book', d.practice.length + d.exams.length, 'পরীক্ষা'), stat('notebook', d.mistakes, 'ভুলের খাতা', 'practice.html?mode=mistakes')));
  if (!d.practice.length && !d.exams.length) { box.append(h('div', { class: 'empty' }, h('p', {}, 'একটি পরীক্ষা দিলেই এখানে অগ্রগতি দেখা যাবে।'), h('a', { class: 'btn', href: 'practice.html' }, 'শুরু করুন'))); return; }

  if (d.practice.length) {
    // the graph, for all subjects or one
    let sub = '';
    const g = h('div', {});
    const paint = () => {
      const pts = d.practice.map(p => { const t = sub ? p.by_topic?.[sub] : null; const v = sub ? (t ? pct(t[0], t[1]) : null) : Math.max(0, Math.round(p.score / p.full_marks * 100)); return { v, at: p.at, title: p.title }; }).filter(p => p.v != null).slice(-60);
      g.replaceChildren(pts.length ? graph(pts) : h('p', { class: 'muted small' }, 'এখনো তথ্য নেই।'));
    };
    const subs = SUBJECT_ORDER.filter(s => sum[s]);
    const chips = h('div', { class: 'chips' }, ...[['', 'সব'], ...subs.map(s => [s, SUBJECTS[s]])].map(([k, t]) => h('button', { class: `chip${k ? '' : ' on'}`, onclick: ev => { sub = k; chips.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === ev.currentTarget)); paint(); } }, t)));
    box.append(h('div', { class: 'card' }, h('h2', {}, 'নম্বরের ধারা'), subs.length > 1 ? chips : null, g)); paint();

    // weak topics: at least 4 answers and under 50 % right
    const weak = Object.entries(sum).filter(([k, [r, w]]) => CHAPTER_NAME[k] && r + w >= 4 && pct(r, w) < 50).sort((a, b) => pct(...a[1]) - pct(...b[1])).slice(0, 5);
    if (weak.length) box.append(h('div', { class: 'card' }, h('h2', {}, 'যেখানে জোর দিন'), ...weak.map(([k, [r, w]]) => h('div', { class: 'topic' }, h('span', { class: 'grow' }, CHAPTER_NAME[k]), h('b', { class: 'low' }, `${bnNum(pct(r, w))}%`),
      h('a', { class: 'btn small ghost', href: `practice.html?mode=custom&ch=${k}` }, 'অনুশীলন')))));

    box.append(h('div', { class: 'card' }, h('h2', {}, 'বিষয় ও অধ্যায়'), ...subs.map(s => { const [r, w] = sum[s]; const chs = CHAPTERS[s].filter(([c]) => sum[c]);
      return h('details', { class: 'pr-subj' }, h('summary', {}, h('span', { class: 'grow' }, SUBJECTS[s]), h('span', { class: 'meter' }, h('i', { style: `width:${pct(r, w) || 0}%` })), h('b', {}, pct(r, w) == null ? '—' : `${bnNum(pct(r, w))}%`)),
        ...chs.map(([c, n]) => h('div', { class: 'topic' }, h('span', { class: 'grow' }, n), h('span', { class: 'small muted' }, `${bnNum(sum[c][0])}/${bnNum(sum[c][0] + sum[c][1])}`), h('b', {}, pct(...sum[c]) == null ? '—' : `${bnNum(pct(...sum[c]))}%`)))); })));
  }
  if (d.exams.length) box.append(h('div', { class: 'card' }, h('h2', {}, 'পরীক্ষার ফল'), ...d.exams.map(e => h('a', { class: 'topic', href: `result.html?attempt=${e.id}` }, h('span', { class: 'grow' }, e.title, h('div', { class: 'small muted' }, day(e.at))), e.rank ? h('span', { class: 'badge gray' }, `মেধাক্রম ${bnNum(e.rank)}`) : null, h('b', {}, bnNum(fmtMarks(e.score)))))));
  if (d.exams.length) box.lastChild.append(h('p', { class: 'small muted', style: 'margin:8px 0 0' }, 'যেকোনো ফল খুলে উত্তরসহ পুরো প্রশ্নপত্র PDF হিসেবে নামাতে পারেন।'));
  if (d.practice.length) box.append(h('div', { class: 'card' }, h('h2', {}, 'আগের অনুশীলন'), ...d.practice.slice(-15).reverse().map(p => h('div', { class: 'topic' }, h('span', { class: 'grow' }, p.title, h('div', { class: 'small muted' }, day(p.at))), h('b', {}, `${bnNum(fmtMarks(p.score))}/${bnNum(fmtMarks(p.full_marks))}`),
    p.set_id ? h('button', { class: 'btn small ghost', title: 'উত্তরসহ PDF', 'aria-label': 'উত্তরসহ PDF', onclick: ev => setPdf(p, ev.currentTarget) }, icon('download')) : null))));
}

// A past paper taken in practice: the whole set with answers, explanations and the student's last answer to each.
async function setPdf(p, btn) {
  btn.disabled = true;
  try {
    const s = (await bankSets()).find(x => x.id === p.set_id);
    if (!s) throw new Error('প্রশ্নপত্রটি আর নেই।');
    const qs = (await setQuestions([s])).filter(q => !q.w);
    const { data: mine } = await sb.from('ex_seen').select('question_id, last_choice').in('question_id', qs.map(q => q.id));
    const last = new Map((mine || []).map(r => [r.question_id, r.last_choice]));
    const en = s.pattern?.lang === 'en', subs = SUBJECT_ORDER.filter(k => qs.some(q => q.s === k));
    await printSpec({ title: s.label, lang: en ? 'en' : 'bn', score: `${fmtMarks(p.score)} / ${fmtMarks(p.full_marks)}`, right: p.right_n, wrong: p.wrong_n, skipped: p.skip_n,
      groups: subs.map(k => ({ name: SUBJECTS[k], qs: qs.filter(q => q.s === k) })),
      item: q => ({ n: q.n, body: q.q, img: q.img, opts: q.o, choice: last.has(q.id) ? last.get(q.id) : null, correct: q.a, x: q.x, src: '' }) });
  } catch (e) { toast(errText(e), 'bad'); } finally { btn.disabled = false; }
}

async function remarks(box) {
  const { data, error } = await sb.rpc('ex_my_remarks');
  if (error) throw error;
  box.append(h('div', { class: 'page-head slim', style: 'margin-bottom:10px' }, h('span', { class: 'grow' }),
    h('button', { class: 'btn small ghost', onclick: () => reportSheet() }, 'রিপোর্ট বা অনুরোধ')));
  if (!data.length) { box.append(h('div', { class: 'empty' }, h('p', {}, 'পরীক্ষকের মন্তব্য এখানে আসবে।'))); return; }
  for (const r of data) box.append(h('div', { class: `card remark${r.read_at ? '' : ' new'}` }, h('div', { class: 'page-head slim' }, h('b', { class: 'grow' }, r.exam || 'মন্তব্য'), h('span', { class: 'small muted' }, day(r.created_at))), h('p', { class: 'pre' }, r.body),
    h('div', { class: 'small muted' }, r.host || 'পরীক্ষক', r.attempt_id ? [' · ', h('a', { href: `result.html?attempt=${r.attempt_id}` }, 'উত্তরপত্র')] : null)));
}

async function board(box) {
  const list = h('div', { class: 'card lb-list' });
  const search = h('input', { type: 'search', class: 'lb-search', placeholder: 'নাম দিয়ে খুঁজুন', oninput: () => filter() });
  let rows = [];
  const filter = () => {
    const q = search.value.trim().toLowerCase(), shown = q ? rows.filter(r => String(r.name).toLowerCase().includes(q)) : rows;
    list.replaceChildren(...(shown.length ? shown.map(r => h('button', { class: `lb${r.me ? ' me' : ''}`, type: 'button', onclick: () => peerSheet(r.uid) }, h('b', { class: `lb-r r${r.rank}` }, bnNum(r.rank)), avatar(r.avatar, r.name), h('span', { class: 'grow name' }, r.name, r.me ? h('span', { class: 'small muted' }, ' (আপনি)') : null),
      r.streak ? h('span', { class: 'lb-s' }, icon('flame'), bnNum(r.streak)) : null, h('b', { class: 'lb-p' }, bnNum(r.points)), icon('next'))) : [h('p', { class: 'muted center' }, q ? 'এই নামে কেউ নেই।' : 'এখনো কেউ নেই।')]));
  };
  const show = async days => {
    list.replaceChildren(h('div', { class: 'center' }, h('span', { class: 'spin' })));
    const { data, error } = await sb.rpc('ex_leaderboard', { p_days: days });
    if (error) return toast(errText(error), 'bad');
    rows = data || []; filter();
  };
  const seg = h('div', { class: 'seg' }, ...[[7, 'এই সপ্তাহ'], [30, 'এই মাস'], [null, 'সব সময়']].map(([d, t], i) => h('button', { class: i ? '' : 'on', onclick: ev => { seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === ev.currentTarget)); show(d); } }, t)));
  box.append(h('div', { class: 'page-head lb-head' }, seg, search), h('p', { class: 'small muted' }, 'কারও নামে চাপ দিলে তার প্রোফাইল খুলবে।'), list);
  await show(7);
}

// The person's own profile: photo, name, institution, HSC year, target university, district and a short line about them.
function profileCard(user, profile) {
  const name = profile?.full_name || user.user_metadata?.full_name || '';
  const ex = isExaminer(profile);
  const facts = [
    profile?.institution ? [ex ? 'uni' : 'cap', profile.institution] : null,
    !ex && profile?.hsc_year ? ['calendar', `HSC ${bnNum(profile.hsc_year)}`] : null,
    !ex && profile?.target_uni && UNIS[profile.target_uni] ? ['target', `লক্ষ্য: ${UNIS[profile.target_uni].short}`] : null,
    profile?.district ? ['pin', profile.district] : null,
  ].filter(Boolean);
  const missing = !profile?.institution || (!ex && (!profile?.hsc_year || !profile?.target_uni));
  return h('div', { class: 'card prof-card' },
    h('div', { class: 'prof-top' }, avatar(user.user_metadata?.avatar_url, name),
      h('div', { class: 'grow' }, h('h1', { class: 'prof-name' }, name || 'নাম নেই'),
        h('div', { class: 'prof-badges' }, profile?.role ? h('span', { class: `badge role-${profile.role}` }, ROLE_NAME?.[profile.role] || profile.role) : null,
          profile?.premium ? h('span', { class: 'badge prem' }, icon('crown'), 'প্রিমিয়াম') : null)),
      h('button', { class: 'btn ghost small', onclick: () => editProfile(user, profile) }, icon('pen'), 'সম্পাদনা')),
    profile?.bio ? h('p', { class: 'prof-bio' }, profile.bio) : null,
    facts.length ? h('div', { class: 'prof-facts' }, ...facts.map(([ic, t]) => h('span', { class: 'prof-fact' }, icon(ic), t))) : null,
    missing ? h('button', { class: 'prof-nudge', onclick: () => editProfile(user, profile) }, icon('plus'), ex ? 'প্রতিষ্ঠানের নাম যোগ করুন' : 'কলেজ, HSC সাল আর লক্ষ্য যোগ করুন') : null);
}

function editProfile(user, profile) {
  const ex = isExaminer(profile);
  const f = (label, el) => h('label', { class: 'field' }, h('span', {}, label), el);
  const name = h('input', { value: profile?.full_name || '', maxlength: 60, required: true });
  const inst = h('input', { value: profile?.institution || '', maxlength: 120, placeholder: ex ? 'যেমন: উদ্ভাস, ঢাকা' : 'যেমন: নটর ডেম কলেজ' });
  const year = h('select', {}, h('option', { value: '' }, '—'), ...[2024, 2025, 2026, 2027, 2028].map(y => h('option', { value: y, selected: profile?.hsc_year === y }, bnNum(y))));
  const target = h('select', {}, h('option', { value: '' }, '—'), ...Object.entries(UNIS).map(([k, u]) => h('option', { value: k, selected: profile?.target_uni === k }, u.short)));
  const dist = h('input', { value: profile?.district || '', maxlength: 40, placeholder: 'যেমন: ঢাকা' });
  const bio = h('textarea', { maxlength: 300, rows: 3, placeholder: ex ? 'কোন বিষয় পড়ান, কত বছর ধরে' : 'নিজের সম্পর্কে এক লাইন' }, profile?.bio || '');
  const save = h('button', { class: 'btn big', type: 'submit' }, 'সংরক্ষণ');
  const form = h('form', { class: 'prof-form', onsubmit: async ev => {
    ev.preventDefault(); save.disabled = true;
    const row = { full_name: name.value.trim() || profile?.full_name, institution: inst.value.trim() || null, district: dist.value.trim() || null, bio: bio.value.trim() || null };
    if (!ex) Object.assign(row, { hsc_year: year.value ? Number(year.value) : null, target_uni: target.value || null });
    const { error } = await sb.from('ex_profiles').update(row).eq('id', user.id);
    save.disabled = false;
    if (error) { toast(errText(error), 'bad'); return; }
    toast('প্রোফাইল সংরক্ষণ হয়েছে', 'good'); close(); location.reload();
  } },
    h('h2', {}, 'প্রোফাইল'), f('নাম', name), f(ex ? 'প্রতিষ্ঠান' : 'কলেজ', inst),
    ex ? null : h('div', { class: 'two' }, f('HSC সাল', year), f('লক্ষ্য', target)), f('জেলা', dist), f('পরিচয়', bio), save);
  const close = sheet(form);
}

const TABS = [['progress', 'অগ্রগতি', progress], ['remarks', 'মন্তব্য', remarks], ['board', 'লিডারবোর্ড', board]];
async function main() {
  const user = configured ? await getUser() : null;
  const profile = await getProfile(user);
  renderTopbar(user, profile);
  app.replaceChildren();
  if (!user) { app.append(h('div', { class: 'card center join-card gate' }, icon('chart'), h('h1', {}, 'অগ্রগতি'), h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যান'))); return; }
  app.append(profileCard(user, profile));
  // teachers see their profile and the leaderboard here; progress and remarks are a student's own
  const TABS_HERE = isExaminer(profile) ? TABS.filter(x => x[0] === 'board') : TABS;
  const tabs = h('div', { class: 'tabs' }), box = h('div', {});
  app.append(tabs, box);
  let turn = 0;
  const open = async k => {
    const t = ++turn, tab = TABS_HERE.find(x => x[0] === k) || TABS_HERE[0], into = h('div', {});
    $$('.tab', tabs).forEach(b => b.classList.toggle('on', b.dataset.k === tab[0]));
    box.replaceChildren(h('div', { class: 'center', style: 'padding:40px' }, h('span', { class: 'spin' })));
    try { await tab[2](into); } catch (e) { into.append(h('div', { class: 'card warn' }, errText(e))); }
    if (t === turn) box.replaceChildren(into);
  };
  tabs.append(...TABS_HERE.map(([k, t]) => h('button', { class: 'tab', dataset: { k }, onclick: () => { history.replaceState(null, '', `#${k}`); open(k); } }, t)));
  window.addEventListener('hashchange', () => open(location.hash.slice(1)));
  open(location.hash.slice(1));
}
main().catch(e => app.replaceChildren(h('div', { class: 'card warn' }, errText(e))));
