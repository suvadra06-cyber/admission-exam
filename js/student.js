// One student, for the owner and admins: who they are, every exam and practice test with marks,
// remarks sent to them and what they reported. From here the owner can write to them, give premium,
// let them sit an exam again, or save their marks as a spreadsheet.
import { sb, configured, $, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox,
  toast, errText, ROLE_NAME, isAdmin, bnNum, ask, sheet, fmtMarks, qparam, icon, saveCsv, ACT_WORD, timeAgo, labelsFor, kindTabs } from './common.js';
import { mathEl } from './math.js';
import { UNIS } from './syllabus.js';

const app = $('#app');
const when = t => t ? new Date(t).toLocaleString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
const marks = (s, f) => s == null ? '—' : `${bnNum(fmtMarks(s))}${f ? `/${bnNum(fmtMarks(f))}` : ''}`;

async function main() {
  if (!configured) { app.replaceChildren(notConfiguredBox()); return; }
  const user = await getUser();
  const me = user ? await getProfile(user) : null;
  renderTopbar(user, me);
  if (!user) { app.replaceChildren(h('div', { class: 'card center' }, h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যান'))); return; }
  if (!isAdmin(me)) { app.replaceChildren(h('div', { class: 'card warn' }, 'এই পাতা প্রতিষ্ঠাতা ও অ্যাডমিনের জন্য।')); return; }
  const id = qparam('id');
  if (!id) { location.replace('panel.html#users'); return; }
  ctx.me = me; ctx.id = id;
  await draw();
}
const ctx = {};
async function draw() {
  const { me, id } = ctx, owner = me.role === 'owner';
  const { data: d, error } = await sb.rpc('ex_owner_student', { p_user: id });
  if (error) { app.replaceChildren(h('div', { class: 'card warn' }, errText(error))); return; }
  const p = d.profile, name = p.full_name || p.email || 'শিক্ষার্থী';
  document.title = `${name} | নির্ণায়ক`;
  const self = p.id === me.id;

  // ---- who they are
  const premBtn = !self && p.role !== 'owner' ? h('button', { class: `btn small ghost${p.premium ? ' on' : ''}`, onclick: async () => {
    const { error: e } = await sb.rpc('ex_admin_set_premium', { p_user: p.id, p_on: !p.premium });
    if (e) return toast(errText(e), 'bad');
    p.premium = !p.premium; toast(p.premium ? 'প্রিমিয়াম চালু হয়েছে' : 'প্রিমিয়াম বন্ধ হয়েছে', 'good'); draw();
  } }, p.premium ? 'প্রিমিয়াম আছে' : 'প্রিমিয়াম দিন') : null;
  const head = h('div', { class: 'card' },
    h('a', { class: 'btn ghost small stu-back', href: 'panel.html#users' }, icon('back'), h('span', {}, 'সব শিক্ষার্থী')),
    h('div', { class: 'stu-head', style: 'margin-top:12px' },
      p.avatar_url ? h('img', { class: 'avatar', src: p.avatar_url, alt: '', referrerpolicy: 'no-referrer' }) : h('span', { class: 'avatar letter' }, (name.trim()[0] || '?').toUpperCase()),
      h('div', { class: 'grow' },
        h('h1', { style: 'margin:0;font-size:22px' }, name),
        h('div', { class: 'small muted' }, p.email || ''),
        h('div', { class: 'prof-badges', style: 'margin-top:8px' },
          h('span', { class: `badge role-${p.suspended ? 'suspended' : p.role}` }, p.suspended ? 'স্থগিত' : ROLE_NAME[p.role] || p.role),
          p.premium ? h('span', { class: 'badge prem' }, icon('crown'), h('span', {}, 'প্রিমিয়াম')) : null))),
    // what the student filled in on their own profile
    p.bio ? h('p', { class: 'prof-bio', style: 'margin-top:12px' }, p.bio) : null,
    (() => { const facts = [
      p.institution ? ['cap', p.institution] : null,
      p.hsc_year ? ['calendar', `HSC ${bnNum(p.hsc_year)}`] : null,
      p.target_uni ? ['target', `লক্ষ্য: ${UNIS[p.target_uni]?.short || p.target_uni}`] : null,
      p.district ? ['pin', p.district] : null].filter(Boolean);
      return facts.length ? h('div', { class: 'prof-facts', style: 'margin-top:12px' }, ...facts.map(([ic, t]) => h('span', { class: 'prof-fact' }, icon(ic), h('span', {}, t))))
        : h('div', { class: 'small muted', style: 'margin-top:12px' }, 'প্রোফাইলে কলেজ, HSC সাল বা লক্ষ্য এখনো দেয়নি।'); })(),
    h('div', { class: 'small muted', style: 'margin-top:10px' },
      `যোগ দিয়েছে ${when(p.created_at)}`, p.last_seen ? ` · শেষ দেখা ${timeAgo(p.last_seen)}` : p.last_sign_in_at ? ` · শেষ সাইন ইন ${timeAgo(p.last_sign_in_at)}` : ''),
    p.suspended && p.suspended_reason ? h('div', { class: 'small', style: 'color:var(--bad)' }, `কারণ: ${p.suspended_reason}`) : null,
    h('div', { class: 'row', style: 'margin-top:12px;flex-wrap:wrap;gap:8px' },
      owner && !self ? h('button', { class: 'btn small', onclick: () => remark(p) }, 'মন্তব্য পাঠান') : null, premBtn,
      h('button', { class: 'btn small ghost', onclick: () => saveCsv(`${name} - marks`, ['Kind', 'Title', 'Score', 'Full marks', 'Right', 'Wrong', 'Blank', 'Date'], [
        ...d.exams.filter(x => x.finished_at).map(x => ['exam', x.title, fmtMarks(x.score), x.full_marks ?? '', x.correct ?? '', x.wrong ?? '', x.skipped ?? '', new Date(x.finished_at).toLocaleString()]),
        ...d.practice.map(x => ['practice', x.title, fmtMarks(x.score), x.full_marks ?? '', x.right ?? '', x.wrong ?? '', x.skip ?? '', new Date(x.at).toLocaleString()])]) }, 'CSV')));

  // ---- numbers at a glance
  const done = d.exams.filter(x => x.finished_at);
  const pct = [...done.filter(x => x.full_marks).map(x => x.score / x.full_marks), ...d.practice.filter(x => x.full_marks).map(x => x.score / x.full_marks)];
  const stats = h('div', { class: 'dash-stats four' },
    h('div', { class: 'stat' }, h('b', {}, bnNum(done.length)), h('span', {}, 'পরীক্ষা')),
    h('div', { class: 'stat' }, h('b', {}, bnNum(d.practice.length)), h('span', {}, 'অনুশীলন')),
    h('div', { class: 'stat' }, h('b', {}, pct.length ? `${bnNum(Math.round(pct.reduce((a, b) => a + b, 0) / pct.length * 100))}%` : '—'), h('span', {}, 'গড়')),
    h('div', { class: 'stat' }, h('b', {}, bnNum(d.remarks.length)), h('span', {}, 'মন্তব্য')));

  // ---- exams, with the answer sheet and "sit again"
  const exams = h('div', { class: 'card' }, h('h2', {}, 'পরীক্ষাগুলো'),
    ...(d.exams.length ? d.exams.map(x => h('div', { class: 'stu-row' },
      h('div', { class: 'grow' }, h('b', {}, x.title),
        h('div', { class: 'small muted' }, x.finished_at ? `${when(x.finished_at)} · সঠিক ${bnNum(x.correct ?? 0)} · ভুল ${bnNum(x.wrong ?? 0)} · বাকি ${bnNum(x.skipped ?? 0)}${x.tab_switches ? ` · ট্যাব বদল ${bnNum(x.tab_switches)}` : ''}` : `${when(x.started_at)} · এখনো জমা দেয়নি`)),
      x.finished_at ? h('span', { class: 'sc' }, marks(x.score, x.full_marks)) : h('span', { class: 'badge warn' }, 'চলছে'),
      x.finished_at ? h('a', { class: 'btn small ghost', href: `result.html?attempt=${x.id}` }, 'উত্তরপত্র') : null,
      h('button', { class: 'btn small ghost', onclick: async () => {
        if (!await ask('আবার দিতে দেবেন?', `${name}-র "${x.title}" পরীক্ষার উত্তর আর নম্বর চিরতরে মুছে যাবে, ফেরানো যাবে না। তারপর আবার দিতে পারবে।`, 'হ্যাঁ, মুছে দিন', { danger: true })) return;
        const { error: e } = await sb.rpc('ex_reset_attempt', { p_attempt: x.id });
        if (e) return toast(errText(e), 'bad');
        toast('মুছে দেওয়া হয়েছে, এখন আবার দিতে পারবে', 'good'); draw();
      } }, 'আবার দিতে দিন'))) : [h('p', { class: 'muted', style: 'margin:0' }, 'এখনো কোনো পরীক্ষা দেয়নি।')]));

  const practice = h('div', { class: 'card' }, h('h2', {}, 'অনুশীলনগুলো'),
    ...(d.practice.length ? d.practice.slice(0, 60).map(x => h('div', { class: 'stu-row', style: x.id ? 'cursor:pointer' : null, role: x.id ? 'button' : null, onclick: x.id ? () => openSheet(x.id) : null },
      h('div', { class: 'grow' }, h('b', {}, x.title), h('div', { class: 'small muted' }, `${when(x.at)} · সঠিক ${bnNum(x.right ?? 0)} · ভুল ${bnNum(x.wrong ?? 0)} · বাকি ${bnNum(x.skip ?? 0)}`)),
      h('span', { class: 'sc' }, marks(x.score, x.full_marks)), x.id ? h('span', { class: 'btn small ghost' }, icon('eye'), h('span', {}, 'উত্তরপত্র')) : null)) : [h('p', { class: 'muted', style: 'margin:0' }, 'এখনো অনুশীলন করেনি।')]),
    d.practice.length > 60 ? h('p', { class: 'small muted' }, `আরও ${bnNum(d.practice.length - 60)}টি CSV ফাইলে আছে।`) : null);

  const remarks = h('div', { class: 'card' }, h('h2', {}, 'পাঠানো মন্তব্য'),
    ...(d.remarks.length ? d.remarks.map(r => h('div', { class: 'report-row' },
      h('div', { class: 'small muted' }, `${r.by || 'কেউ'} · ${when(r.at)} · ${r.read_at ? 'পড়েছে' : 'এখনো পড়েনি'}`), h('p', {}, r.body))) : [h('p', { class: 'muted', style: 'margin:0' }, 'এখনো কিছু নেই।')]));

  const reports = d.reports.length ? h('div', { class: 'card' }, h('h2', {}, 'রিপোর্টগুলো'),
    ...d.reports.map(r => h('div', { class: 'report-row' },
      h('div', { class: 'small muted' }, `${r.kind === 'request' ? 'প্রশ্ন চাই' : 'সমস্যা'} · ${when(r.at)} · ${r.status === 'done' ? 'শেষ' : 'খোলা'}`), h('p', {}, r.body)))) : null;

  const acts = owner && d.activity.length ? h('div', { class: 'card' }, h('h2', {}, 'সাম্প্রতিক কার্যকলাপ'),
    ...d.activity.map(a => h('div', { class: 'log-row' }, h('span', { class: 'small muted' }, when(a.at)), ` ${ACT_WORD[a.kind] || a.kind}`, a.title ? h('span', { class: 'muted' }, `: ${a.title}`) : null))) : null;

  app.replaceChildren(head, stats, exams, practice, remarks, ...[reports, acts].filter(Boolean));
}

function remark(p) {
  const box = h('textarea', { rows: 4, placeholder: 'মন্তব্য লিখুন', maxlength: 2000 });
  const msg = h('p', { class: 'small', style: 'margin:0;color:var(--bad)' });
  const send = h('button', { class: 'btn', onclick: async () => {
    if (!box.value.trim()) return box.focus();
    send.disabled = true; msg.textContent = '';
    const { error } = await sb.rpc('ex_owner_remark', { p_user: p.id, p_body: box.value.trim() });
    send.disabled = false;
    if (error) { msg.textContent = errText(error); return; }
    close(); toast('মন্তব্য পাঠানো হয়েছে।', 'good'); draw();
  } }, 'পাঠান');
  const close = sheet(h('div', { class: 'stack' }, h('h3', {}, `${p.full_name || 'শিক্ষার্থী'}-কে মন্তব্য`), box, msg,
    h('div', { class: 'actions' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'ফিরে যান'), send)));
  setTimeout(() => box.focus(), 50);
}

main().catch(e => app.replaceChildren(h('div', { class: 'card warn' }, errText(e))));

// One practice test's answer sheet: every question, the student's bubble, the right answer.
async function openSheet(id) {
  const body = h('div', { class: 'center' }, h('span', { class: 'spin' }));
  sheet(h('div', {}, body), { wide: true });
  const { data: d, error } = await sb.rpc('ex_owner_practice_sheet', { p_id: id });
  if (error) { body.replaceChildren(h('div', { class: 'card warn' }, errText(error))); return; }
  const L = labelsFor('bn');
  const kind = q => q.c == null ? 'skip' : q.c === q.a ? 'right' : 'wrong';
  const n = { right: 0, wrong: 0, skip: 0 }; d.qs.forEach(q => n[kind(q)]++);
  body.className = '';
  body.replaceChildren(
    h('h3', {}, d.title), h('p', { class: 'small muted' }, `${d.name || ''} · ${when(d.at)} · ${marks(d.score, d.full_marks)}`),
    h('p', { class: 'small' }, `সঠিক ${bnNum(d.right)} · ভুল ${bnNum(d.wrong)} · বাকি ${bnNum(d.skip)}`),
    d.rebuilt ? h('p', { class: 'card notice small' }, d.qs.length ? `এটি আগের অনুশীলন, তাই উত্তরপত্র পুরো রাখা ছিল না। যে ${bnNum(d.qs.length)}টি প্রশ্নের উত্তর খুঁজে পাওয়া গেছে, সেগুলো দেখানো হলো।` : 'এটি আগের অনুশীলন, এর উত্তরপত্র রাখা ছিল না। এখন থেকে নতুন অনুশীলনের পুরো উত্তরপত্র দেখা যাবে।') : null,
    d.qs.length ? kindTabs(body, [['all', 'সব', d.qs.length], ['right', 'সঠিক', n.right], ['wrong', 'ভুল', n.wrong], ['skip', 'বাদ', n.skip]]) : null,
    ...d.qs.map((q, i) => { const k = kind(q); return h('div', { class: 'qcard locked pr-ans', dataset: { kind: k } },
      h('div', { class: 'qtop' }, h('span', { class: 'qnum' }, `${bnNum(i + 1)}.`), h('div', { class: 'qtext' }, mathEl('div', { class: 'qbody' }, q.body || ''), q.img ? h('img', { class: 'qimg', src: q.img, alt: '' }) : null),
        h('span', { class: `badge ${k === 'right' ? 'good' : k === 'wrong' ? 'bad' : 'gray'}` }, k === 'right' ? 'সঠিক' : k === 'wrong' ? 'ভুল' : 'বাদ')),
      h('div', { class: 'opts' }, ...(q.options || []).map((o, j) => h('div', { class: ['opt', j === q.a ? 'is-correct' : '', j === q.c && j !== q.a ? 'is-wrong' : ''].join(' ') },
        h('span', { class: ['bubble', j === q.c ? 'filled' : '', j === q.a ? 'correct' : '', j === q.c && j !== q.a ? 'wrong' : ''].join(' ') }, L[j]), mathEl('span', {}, o || '')))),
      q.ex ? mathEl('div', { class: 'small pr-sol' }, q.ex) : null); }));
}
