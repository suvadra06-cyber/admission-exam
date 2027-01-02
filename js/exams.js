// The Exams page (new look): a code box, then every open exam and model test, filtered by university.
// Tests already taken sit in their own group at the end, so the open ones are what a student sees first.
import { sb, configured, $, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox, toast, errText,
  isExaminer, icon, bnNum, codeFrom, qparam, pageFailed, track, PREVIEW } from './common.js';
import { bankSets } from './bank.js';
import { UNIS } from './syllabus.js';
import { preferEn, modelTests, over, examUni, uniShort, mtCard, examCard } from './examcards.js';

const app = $('#app');

function codeBox() {
  const inp = h('input', { type: 'text', placeholder: 'কোড বা লিংক', 'aria-label': 'পরীক্ষার কোড বা লিংক', autocomplete: 'off', autocapitalize: 'off' });
  const go = () => { const c = codeFrom(inp.value); if (!c) { inp.focus(); return; } track('exams:code'); location.href = `join.html?c=${c}`; };
  inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') go(); });
  return h('div', { class: 'card code-card' }, h('div', { class: 'small muted' }, 'শিক্ষক কোড বা লিংক দিয়েছেন?'),
    h('div', { class: 'codebox' }, inp, h('button', { class: 'btn', onclick: go }, 'জয়েন')));
}

async function main() {
  if (!configured) { renderTopbar(null, null); app.replaceChildren(notConfiguredBox()); return; }
  if (!PREVIEW) { location.replace('index.html#exams'); return; }   // the old look keeps exams on the home page
  const user = await getUser();
  const profile = user ? await getProfile(user).catch(() => null) : null;
  renderTopbar(user, profile);
  app.replaceChildren();
  const head = h('div', { class: 'pr-head' }, h('h1', { class: 'pr-title' }, 'পরীক্ষা'));
  if (!user) {
    app.append(head, codeBox(), h('div', { class: 'card center join-card gate' }, icon('lock'), h('h2', {}, 'মডেল টেস্ট ও লাইভ পরীক্ষা'),
      h('p', { class: 'muted' }, 'সব পরীক্ষা দেখতে সাইন ইন করুন।'), h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যান')));
    return;
  }
  const peek = profile?.role === 'owner' && qparam('view') === 'student';
  if (isExaminer(profile) && !peek) {
    app.append(head, h('div', { class: 'card center join-card gate' }, icon('grid'), h('p', { class: 'muted' }, 'পরীক্ষক হিসেবে আপনার পরীক্ষাগুলো পরীক্ষা পাতায় আছে।'),
      h('a', { class: 'btn', href: 'admin.html' }, 'পরীক্ষা পাতা'), h('a', { class: 'btn ghost', href: 'exams.html?view=student' }, 'শিক্ষার্থীর চোখে দেখুন')));
    return;
  }
  track('exams');
  const chipsBox = h('div', { class: 'uni-tabs', role: 'tablist', 'aria-label': 'বিশ্ববিদ্যালয়' });
  const openBox = h('div', { class: 'exam-grid' }, h('div', { class: 'center', style: 'padding:30px' }, h('span', { class: 'spin' })));
  const doneBox = h('div', {});
  app.append(head, codeBox(), chipsBox, openBox, doneBox);

  const [{ data: exams, error }, { data: attempts }, { data: formats }, sets, prog] = await Promise.all([
    sb.from('ex_exams').select('*').in('status', ['published', 'closed']).order('published_at', { ascending: false }),
    sb.from('ex_attempts').select('id, exam_id, finished_at, deadline, score').eq('user_id', user.id),
    sb.from('ex_formats').select('id, name, name_bn'),
    bankSets().catch(() => []),
    sb.rpc('ex_my_progress').then(({ data }) => data, () => null),
  ]);
  if (error) { openBox.replaceChildren(h('div', { class: 'card warn' }, errText(error))); return; }
  const byExam = Object.fromEntries((attempts || []).map(a => [a.exam_id, a]));
  const fmt = Object.fromEntries((formats || []).map(f => [f.id, f]));
  const doneSet = {}; for (const p of prog?.practice || []) if (p.set_id) doneSet[p.set_id.replace(/-en$/, '')] = p;
  const wantEn = preferEn();

  // one list of cards, each with its university, whether it is open, and whether it is done
  const all = [];
  for (const e of (exams || []).filter(e => !over(examUni(e), e.published_at || e.created_at))) {
    const a = byExam[e.id];
    all.push({ uni: examUni(e), at: e.published_at || e.created_at, live: !!e.live, open: e.status === 'published', done: !!a?.finished_at, el: () => examCard(e, a, fmt) });
  }
  for (const m of modelTests(sets).filter(m => !over(m.uni, m.at)))
    all.push({ uni: m.uni, at: m.at, open: true, done: !!doneSet[m.id], el: () => mtCard(m, wantEn, doneSet[m.id], { challenge: true }) });
  all.sort((a, b) => (b.live - a.live) || (b.open - a.open) || (new Date(b.at) - new Date(a.at)));

  const unis = [...new Set(all.map(c => c.uni))].sort((a, b) => (UNIS[a] ? 0 : 1) - (UNIS[b] ? 0 : 1));
  let pick = sessionStorage.getItem('exams_uni') || '';
  if (pick && !unis.includes(pick)) pick = '';
  const chip = (k, label, n) => h('button', { class: `uni-tab${k === pick ? ' on' : ''}`, role: 'tab', 'aria-selected': String(k === pick), onclick: () => { pick = k; sessionStorage.setItem('exams_uni', k); paint(); } },
    h('b', {}, label), h('span', { class: 'n' }, bnNum(n)));
  const paint = () => {
    chipsBox.replaceChildren(chip('', 'সব', all.filter(c => !c.done).length), ...unis.map(k => chip(k, UNIS[k] ? uniShort(k) : 'অন্যান্য', all.filter(c => c.uni === k && !c.done).length)));
    const mine = all.filter(c => !pick || c.uni === pick), open = mine.filter(c => !c.done), done = mine.filter(c => c.done);
    openBox.replaceChildren(...(open.length ? open.map(c => c.el()) : [h('div', { class: 'card empty' }, h('p', {}, done.length ? 'এখানের সব পরীক্ষা আপনি দিয়েছেন।' : 'এখন কোনো পরীক্ষা খোলা নেই।'),
      h('a', { class: 'btn ghost', href: 'practice.html' }, 'অনুশীলনে যান'))]));
    doneBox.replaceChildren(...(done.length ? [h('details', { class: 'done-group' }, h('summary', {}, `দেওয়া হয়েছে · ${bnNum(done.length)}টি`), h('div', { class: 'exam-grid' }, ...done.map(c => c.el())))] : []));
  };
  paint();
}

main().catch(pageFailed);
