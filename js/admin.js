import { sb, configured, $, $$, h, getUser, getProfile, renderTopbar, etaClock, signIn, googleIcon, notConfiguredBox,
  fmtMarks, toast, errText, labelsFor, qparam, isAdmin, isExaminer, moreMenu, bnNum, ask, sheet, rawError, fit, setLabel, liveNow, pageFailed, PREVIEW, track, icon } from './common.js';
import { parseQuestions, assignByCount, toAsciiDigits } from './parser.js';
import { aiCard, callHelper, canvasToJpeg, svgToPng, drawFigure, boxToPx, questionCanvas } from './aihelper.js';
import { setMath, hasMath } from './math.js';
import { shareCard, resultsDash, questionLab, joinLink, linkSheet, subjOf } from './examiner.js';
import { bankQuestions, inEnglish } from './bank.js';

const app = $('#app');
const me = { profile: null };
const BUCKET = 'exam-images';
let reader = null; // loaded only when needed
const loadReader = async () => (reader ||= await import('./reader.js'));

async function main() {
  if (!configured) { renderTopbar(null, null); app.innerHTML = ''; app.append(notConfiguredBox()); return; }
  const user = await getUser();
  const profile = await getProfile(user);
  renderTopbar(user, profile);
  app.innerHTML = '';
  if (!user) {
    app.append(h('div', { class: 'card center' }, h('h2', {}, 'পরীক্ষক'), h('button', { class: 'btn big gbtn', onclick: () => signIn('examiner') }, googleIcon(), 'Google দিয়ে চালিয়ে যান')));
    return;
  }
  me.profile = profile;
  if (!isExaminer(profile)) {
    const pending = profile?.requested_role === 'examiner';
    app.append(h('div', { class: 'card warn' }, h('h2', {}, 'আপনি এখনো পরীক্ষক নন'),
      h('p', {}, pending ? 'আপনার অনুরোধ অনুমোদনের অপেক্ষায় আছে।' : 'অনুরোধ পাঠান, অনুমোদন পেলেই পরীক্ষা নিতে পারবেন।'),
      pending || profile?.suspended ? null : h('button', { class: 'btn', onclick: async () => {
        const { data, error } = await sb.rpc('ex_request_examiner');
        if (error) return toast(errText(error), 'bad');
        toast(data === 'examiner' ? 'আপনি এখন পরীক্ষক।' : 'অনুরোধ পাঠানো হয়েছে।', 'good');
        setTimeout(() => location.reload(), 900);
      } }, 'পরীক্ষক হতে চাই')));
    return;
  }
  const examId = qparam('exam');
  if (examId) await editor(examId); else await listView();
}

// ---------------------------------------------------------------- list
async function listView() {
  const admin = isAdmin(me.profile);
  const [{ data: formats }, { data: exams }, { data: stats }] = await Promise.all([
    sb.from('ex_formats').select('*').order('sort_order'),
    admin ? sb.from('ex_exams').select('*').order('created_at', { ascending: false })
          : sb.from('ex_exams').select('*').eq('created_by', me.profile.id).order('created_at', { ascending: false }),
    sb.rpc('ex_exam_stats'),
  ]);
  const st = Object.fromEntries((stats || []).map(s => [s.exam_id, s]));
  let names = {};
  if (admin && exams?.length) {
    const ids = [...new Set(exams.map(e => e.created_by).filter(Boolean))];
    const { data: ps } = await sb.from('ex_profiles').select('id, full_name, email').in('id', ids);
    names = Object.fromEntries((ps || []).map(p => [p.id, p.full_name || p.email]));
  }

  const communities = (await sb.from('ex_communities').select('id, name').order('name')).data || [];
  const newExam = (lab, community = '') => {
    const fmts = (formats || []).filter(f => PREVIEW || !String(f.id).endsWith('_nk'));   // the 11 new templates show in the new look first
    let picked = fmts[0];
    const title = h('input', { type: 'text', placeholder: 'পরীক্ষার নাম' });
    let vis = community ? 'community' : 'private';
    const comm = h('select', { class: community ? '' : 'hidden', 'aria-label': 'কমিউনিটি' }, ...communities.map(c => h('option', { value: c.id, selected: c.id === community }, c.name)));
    const visSeg = h('div', { class: 'seg' }, ...[['private', 'প্রাইভেট (লিংক)'], ['public', 'সবার জন্য'], ...(communities.length ? [['community', 'কমিউনিটি']] : [])].map(([v, t]) => h('button', { type: 'button', class: v === vis ? 'on' : '',
      onclick: ev => { vis = v; comm.classList.toggle('hidden', v !== 'community'); visSeg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === ev.currentTarget)); } }, t)));
    const neg = negField(() => Number(picked?.marks_correct || 1), Number(picked?.marks_wrong || 0));
    const make = h('button', { class: 'btn big', onclick: async () => {
      if (!picked) return;
      make.disabled = true;
      const { data, error } = await sb.from('ex_exams').insert({
        format_id: picked.id, title: title.value.trim() || `${picked.name_bn || picked.name} মডেল টেস্ট`,
        duration_min: picked.duration_min, marks_correct: picked.marks_correct, marks_wrong: neg.value(),
        sections: picked.sections, pick_groups: picked.pick_groups, option_labels: picked.option_labels || 'bn', visibility: vis, community_id: vis === 'community' ? comm.value : null,
      }).select().single();
      if (error) { make.disabled = false; return toast(errText(error), 'bad'); }
      location.href = `admin.html?exam=${data.id}${lab ? '&add=lab' : ''}`;
    } }, 'তৈরি করুন');
    sheet(h('div', { class: 'stack' }, h('h3', {}, 'নতুন পরীক্ষা'),
      h('div', { class: 'fmt-grid' }, ...fmts.map((f, i) => h('label', { class: 'fmt-card' },
        h('input', { type: 'radio', name: 'fmt', checked: i === 0, onchange: () => { picked = f; neg.set(Number(f.marks_wrong)); } }),
        h('span', {}, h('b', {}, f.name_bn || f.name),
          h('span', { class: 'small muted' }, `${bnNum((f.sections || []).filter(x => !x.group).reduce((n, x) => n + x.count, 0) + Object.entries(f.pick_groups || {}).reduce((n, [g, k]) => n + k * ((f.sections || []).find(x => x.group === g)?.count || 0), 0))} MCQ · ${bnNum(f.duration_min)} মিনিট`))))),
      title, visSeg, comm, neg.el, make));
  };
  if (qparam('new')) setTimeout(() => newExam(false, communities.some(c => c.id === qparam('community')) ? qparam('community') : ''), 0);

  app.append(h('div', { class: 'page-head' }, h('h1', {}, admin ? 'সব পরীক্ষা' : 'আমার পরীক্ষা'),
    h('button', { class: 'btn ghost', onclick: () => newExam(true) }, 'প্রশ্ন ল্যাব'),
    h('button', { class: 'btn', onclick: () => newExam(false) }, '+ নতুন'),
    moreMenu([h('a', { class: 'more-item', href: 'community.html' }, 'কমিউনিটি'), h('button', { class: 'more-item', onclick: brandSheet }, 'ব্র্যান্ড: নাম ও লোগো')])));

  app.append(liveNow());
  const list = h('div', {});
  app.append(list);
  if (!exams?.length) list.append(h('div', { class: 'empty' }, h('p', {}, 'এখনো কোনো পরীক্ষা নেই।'), h('button', { class: 'btn', onclick: () => newExam(false) }, 'প্রথম পরীক্ষা বানান')));
  for (const e of exams || []) {
    const s = st[e.id] || {};
    list.append(h('div', { class: 'card admin-exam' },
      h('div', { class: 't' },
        h('b', {}, e.title), ' ',
        statusBadge(e),
        e.visibility === 'private' ? h('span', { class: 'badge gray' }, 'প্রাইভেট') : null,
        h('div', { class: 'small muted' }, `${bnNum(s.questions ?? 0)}টি প্রশ্ন · ${bnNum(s.finished ?? 0)} জন জমা দিয়েছে`
          + (admin && e.created_by && e.created_by !== me.profile.id ? ` · ${names[e.created_by] || 'অন্য পরীক্ষক'}` : ''))),
      h('a', { class: 'btn small', href: `admin.html?exam=${e.id}` }, 'খুলুন'),
      moreMenu([
      h('a', { class: 'more-item', href: `admin.html?exam=${e.id}&tab=res` }, 'ফলাফল'),
      h('a', { class: 'more-item', href: `admin.html?exam=${e.id}&add=lab` }, 'প্রশ্ন ল্যাব'),
      h('a', { class: 'more-item', href: `print.html?exam=${e.id}` }, 'প্রশ্নপত্র ও উত্তর'),
      e.share_code ? h('button', { class: 'more-item', onclick: async () => {
        try { await navigator.clipboard.writeText(joinLink(e)); toast('লিংক কপি হয়েছে', 'good'); } catch { linkSheet(joinLink(e)); }
      } }, 'লিংক কপি করুন') : null,
      h('button', { class: 'more-item danger', onclick: async () => {
        if (!await ask('পরীক্ষাটি মুছবেন?', `“${e.title}”, এর সব প্রশ্ন আর ফলাফল মুছে যাবে।`, 'মুছে দিন', { danger: true })) return;
        await removeImages(e.id);
        const { error } = await sb.from('ex_exams').delete().eq('id', e.id);
        if (error) return toast(errText(error), 'bad');
        location.reload();
      } }, 'মুছে দিন')])));
  }
}

const STATUS = { draft: ['warn', 'খসড়া'], published: ['good', 'চালু'], closed: ['gray', 'বন্ধ'] };
const statusBadge = e => h('span', { class: `badge ${STATUS[e.status]?.[0] || ''}` }, STATUS[e.status]?.[1] || e.status);

// Premium: the examiner's own name and logo on printed papers, beside Nirnayok's.
function brandSheet() {
  const p = me.profile;
  if (!p.premium && p.role !== 'owner') { sheet(h('div', { class: 'stack' }, h('h3', {}, 'প্রিমিয়াম সুবিধা'), h('p', { class: 'muted' }, 'প্রিন্ট করা প্রশ্নপত্রে নিজের নাম ও লোগো দেওয়া যায়। চালু করতে সাইটের প্রতিষ্ঠাতাকে জানান।'), h('div', { class: 'actions' }, h('button', { class: 'btn', 'data-close': '1' }, 'ঠিক আছে')))); return; }
  let logo = p.brand_logo || null;
  const name = h('input', { type: 'text', maxlength: 80, placeholder: 'কোচিং বা ব্যাচের নাম', value: p.brand_name || '' }), prev = h('div', { class: 'lab-fig' });
  const show = () => prev.replaceChildren(...(logo ? [h('img', { src: logo, alt: '' }), h('button', { class: 'linkbtn', onclick: () => { logo = null; show(); } }, 'সরান')] : []));
  const file = h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: async () => {
    const bmp = await createImageBitmap(file.files[0]).catch(() => null); file.value = ''; if (!bmp) return toast('ছবিটি খোলা যায়নি।', 'bad');
    const k = Math.min(1, 320 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); logo = c.toDataURL('image/png'); show();
  } });
  const close = sheet(h('div', { class: 'stack' }, h('h3', {}, 'আপনার ব্র্যান্ড'), name, prev, file, h('button', { class: 'btn ghost', onclick: () => file.click() }, 'লোগোর ছবি দিন'), h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: async () => {
    const { error } = await sb.rpc('ex_set_brand', { p_name: name.value, p_logo: logo }); if (error) return toast(errText(error), 'bad');
    p.brand_name = name.value.trim(); p.brand_logo = logo; close(); toast('সেভ হয়েছে', 'good');
  } }, 'সেভ করুন')))); show();
}

async function removeImages(examId) {
  const { data } = await sb.storage.from(BUCKET).list(examId, { limit: 1000 });
  if (data?.length) await sb.storage.from(BUCKET).remove(data.map(f => `${examId}/${f.name}`));
}

// ---------------------------------------------------------------- editor
const ed = { exam: null, qs: [], pages: [], deleted: new Set(), finished: 0 };

async function editor(examId) {
  const [{ data: exam, error }, { data: qs }, { data: stats }] = await Promise.all([
    sb.from('ex_exams').select('*').eq('id', examId).single(),
    sb.from('ex_questions').select('*').eq('exam_id', examId).order('number'),
    sb.rpc('ex_exam_stats'),
  ]);
  if (error) { app.append(h('div', { class: 'card warn' }, errText(error))); return; }
  const { data: keys } = qs?.length ? await sb.from('ex_keys').select('*').in('question_id', qs.map(q => q.id)) : { data: [] };
  ed.exam = exam;
  const k = Object.fromEntries((keys || []).map(x => [x.question_id, x]));
  ed.communities = (await sb.from('ex_communities').select('id, name').order('name')).data || [];
  ed.qs = (qs || []).map(q => ({ ...q, correct: k[q.id]?.correct ?? null, explanation: k[q.id]?.explanation ?? '', saved: true }));
  ed.finished = (stats || []).find(s => s.exam_id === examId)?.finished || 0;
  renderEditor();
}

function sectionOptions() { return ed.exam.sections.map(s => ({ key: s.key, label: s.name_bn || s.name })); }

function renderEditor() {
  const e = ed.exam;
  app.innerHTML = '';
  const statusBtn = e.status === 'published'
    ? h('button', { class: 'btn ghost', onclick: () => setStatus('closed') }, 'বন্ধ করুন')
    : h('button', { class: 'btn', onclick: () => setStatus('published') }, e.status === 'closed' ? 'আবার চালু করুন' : 'প্রকাশ করুন');
  app.append(h('a', { class: 'backlink', href: 'admin.html' }, '← পরীক্ষা'),
    h('div', { class: 'page-head' }, h('div', { class: 'grow' }, h('h1', {}, e.title), statusBadge(e)), statusBtn,
      moreMenu([
        h('a', { class: 'more-item', href: `print.html?exam=${e.id}`, target: '_blank' }, 'PDF / প্রিন্ট'),
      ])));

  // Ways to add questions: one open at a time.
  const ways = {
    up: ['আপলোড', uploadCard()], lab: ['প্রশ্ন ল্যাব', questionLab(ed, labAdd)],
    ai: ['Disha AI', aiCard({ ed, loadReader, refresh: () => { ed.show = null; renderCounts(); renderQuestions(); } })], key: ['উত্তরমালা', keyCard()],
  };
  const wayBtns = h('div', { class: 'ways' }, ...Object.entries(ways).map(([k, [label]]) => h('button', { class: 'way', dataset: { k }, onclick: () => openWay(ed.way === k ? null : k) }, label)));
  const openWay = k => {
    ed.way = k;
    for (const [x, [, el]] of Object.entries(ways)) el.classList.toggle('hidden', x !== k);
    wayBtns.querySelectorAll('.way').forEach(b => b.classList.toggle('on', b.dataset.k === k));
  };
  const results = resultsDash(ed);
  const panes = {
    q: h('div', {}, wayBtns, ...Object.values(ways).map(w => w[1]), h('div', { id: 'counts' }), questionsToolbar(), h('div', { id: 'jobbar', class: 'jobbar hidden' }), h('div', { id: 'qlist' })),
    set: settingsCard(), share: shareCard(ed, renderEditor), res: results,
  };
  const tabs = h('div', { class: 'tabs' }, ...[['q', 'প্রশ্ন'], ['set', 'সেটিংস'], ['share', 'শেয়ার'], ['res', 'ফলাফল']].map(([k, t]) =>
    h('button', { class: 'tab', dataset: { k }, onclick: () => openTab(k) }, t, k === 'res' && ed.finished ? h('span', { class: 'n' }, bnNum(ed.finished)) : null)));
  const openTab = k => {
    ed.tab = k;
    for (const [x, el] of Object.entries(panes)) el.classList.toggle('hidden', x !== k);
    tabs.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.k === k));
    if (k === 'res') results.load();
  };
  app.append(tabs, ...Object.values(panes));
  if (ed.way === undefined) ed.way = qparam('add') === 'lab' ? 'lab' : ed.qs.length ? null : 'up';
  openWay(ed.way); openTab(ed.tab || (panes[qparam('tab')] ? qparam('tab') : 'q'));
  renderCounts();
  renderQuestions();
}

function settingsCard() {
  const e = ed.exam;
  const f = {
    title: h('input', { type: 'text', value: e.title }),
    instructions: h('textarea', {}, e.instructions || ''),
    duration: h('input', { type: 'number', min: 1, value: e.duration_min }),
    right: h('input', { type: 'number', step: '0.01', min: 0.01, value: e.marks_correct, oninput: () => f.wrong.refresh() }),
    labels: h('select', {}, h('option', { value: 'bn', selected: e.option_labels === 'bn' }, 'ক খ গ ঘ'), h('option', { value: 'en', selected: e.option_labels === 'en' }, 'A B C D')),
    show: h('input', { type: 'checkbox', checked: e.show_answers_after }),
    many: h('input', { type: 'checkbox', checked: !e.one_per_browser }), login: h('input', { type: 'checkbox', checked: !e.allow_guests || e.visibility === 'community', disabled: e.visibility === 'community' }),
    live: h('input', { type: 'checkbox', checked: !!e.live, onchange: () => f.at.classList.toggle('hidden', !f.live.checked) }),
    at: h('input', { type: 'datetime-local', class: e.live ? '' : 'hidden', 'aria-label': 'শুরুর তারিখ ও সময়', value: e.starts_at ? localTime(e.starts_at) : '' }),
  };
  f.wrong = negField(() => Number(f.right.value) || 0, Number(e.marks_wrong));
  const subj = subjectEditor(e);
  return h('div', { class: 'card' },
    h('div', {},
      h('label', { class: 'field' }, h('span', {}, 'নাম'), f.title),
      h('label', { class: 'field' }, h('span', {}, 'পরীক্ষার আগে নির্দেশনা'), f.instructions),
      h('div', { class: 'row' },
        h('label', { class: 'field' }, h('span', {}, 'সময় (মিনিট)'), f.duration),
        h('label', { class: 'field' }, h('span', {}, 'সঠিক উত্তরে নম্বর'), f.right),
        h('label', { class: 'field' }, h('span', {}, 'অপশনের অক্ষর'), f.labels)),
      f.wrong.el,
      h('div', { class: 'small muted', style: 'margin:10px 0 6px' }, 'বিষয় ও প্রশ্নসংখ্যা'),
      subj.el,
      h('div', { class: 'toggles' }, h('label', { class: 'check' }, f.show, 'ফলাফলে সঠিক উত্তর দেখান'), h('label', { class: 'check' }, f.many, 'এক ব্রাউজার থেকে একাধিকবার দেওয়া যাবে'), h('label', { class: 'check' }, f.login, 'সাইন ইন বাধ্যতামূলক'),
        h('label', { class: 'check' }, f.live, 'লাইভ পরীক্ষা (সবাই একসাথে শুরু)'), f.at),
      h('button', { class: 'btn', onclick: async () => {
        const sub = subj.read();
        if (sub.error) return toast(sub.error, 'bad');
        if (f.live.checked && !f.at.value) { f.at.focus(); return toast('লাইভ পরীক্ষার তারিখ ও সময় দিন।', 'bad'); }
        const removed = ed.exam.sections.filter(x => !sub.sections.some(y => y.key === x.key)).map(x => x.key);
        if (removed.some(k => ed.qs.some(q => q.section_key === k))) return toast('আগে ওই বিষয়ের প্রশ্নগুলো সরান বা মুছুন।', 'bad');
        if (!(Number(f.right.value) > 0)) return toast('সঠিক উত্তরের নম্বর ০-র বেশি হতে হবে।', 'bad');
        const patch = { title: f.title.value.trim() || e.title, instructions: f.instructions.value.trim() || null,
          duration_min: Number(f.duration.value), marks_correct: Number(f.right.value), marks_wrong: f.wrong.value(),
          option_labels: f.labels.value, show_answers_after: f.show.checked, one_per_browser: !f.many.checked, allow_guests: !f.login.checked,
          live: f.live.checked, starts_at: f.live.checked ? new Date(f.at.value).toISOString() : null, sections: sub.sections, pick_groups: sub.pick_groups };
        const { data, error } = await sb.from('ex_exams').update(patch).eq('id', e.id).select().single();
        if (error) return toast(errText(error), 'bad');
        ed.exam = data;
        if (ed.finished && (patch.marks_correct !== Number(e.marks_correct) || patch.marks_wrong !== Number(e.marks_wrong))) await rescore();
        if (ed.finished && removed.length) toast('কেউ কেউ আগের বিষয় নিয়ে পরীক্ষা দিয়ে ফেলেছে।', '');
        toast('সেটিংস সেভ হয়েছে', 'good');
        renderEditor();
      } }, 'সেভ করুন')));
}

// A time for a datetime-local box, in this device's own time zone.
const localTime = t => { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

async function setStatus(status) {
  if (status === 'published') {
    const unsaved = ed.qs.some(q => !q.saved);
    if (unsaved) return toast('আগে প্রশ্ন সেভ করুন।', 'bad');
    if (!ed.qs.length) return toast('আগে প্রশ্ন যোগ করুন।', 'bad');
    const noKey = ed.qs.filter(q => q.correct == null && q.qtype !== 'written').length;
    if (noKey && !await ask('উত্তর ছাড়া প্রশ্ন আছে', `${bnNum(noKey)}টি প্রশ্নে সঠিক উত্তর নেই। এগুলোর নম্বর কেউ পাবে না।`, 'তবু প্রকাশ করুন')) return;
  }
  const patch = { status, ...(status === 'published' && !ed.exam.published_at ? { published_at: new Date().toISOString() } : {}) };
  const { data, error } = await sb.from('ex_exams').update(patch).eq('id', ed.exam.id).select().single();
  if (error) return toast(errText(error), 'bad');
  ed.exam = data; renderEditor();
  // Say what still looks wrong, so it can be fixed while the exam is live.
  const notes = [];
  if (status === 'published') {
    const blank = ed.qs.filter(q => q.qtype !== 'written' && (q.options || []).some(o => !String(o || '').trim())).length;
    if (blank) notes.push(`${bnNum(blank)}টি প্রশ্নে অপশন খালি`);
    for (const s of ed.exam.sections) { const n = ed.qs.filter(q => q.section_key === s.key).length; if (s.count && n !== s.count) notes.push(`${s.name_bn || s.name} ${bnNum(n)}/${bnNum(s.count)}`); }
  }
  toast(status === 'published' ? `প্রকাশ হয়েছে।${notes.length ? ' দেখে নিন: ' + notes.join(', ') : ''}` : 'পরীক্ষা বন্ধ হয়েছে।', notes.length ? '' : 'good');
}

// ---------------------------------------------------------------- upload + read
function uploadCard() {
  // Two pickers: "Photos" opens the phone's gallery, where many photos can be ticked at once;
  // "Files" also takes PDFs. Picked pages wait in a list (add more, reorder, remove) until "Read".
  const input = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, class: 'hidden' });
  const photoInput = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'hidden' });
  const queue = [];
  const queueList = h('div', { class: 'queue' });
  const readBtn = h('button', { class: 'btn primary', onclick: () => { const files = queue.splice(0); renderQueue(); run(files); } }, 'পড়ুন');
  const clearBtn = h('button', { class: 'btn ghost', onclick: () => { queue.length = 0; renderQueue(); } }, 'বাদ দিন');
  const queueBox = h('div', { class: 'queue-box hidden' }, queueList,
    h('div', { class: 'row', style: 'gap:8px;margin-top:8px' }, readBtn, clearBtn));
  const thumbUrls = new WeakMap();
  function renderQueue() {
    queueList.replaceChildren(...queue.map((f, i) => {
      let thumb;
      if (f.type.startsWith('image/')) {
        if (!thumbUrls.has(f)) thumbUrls.set(f, URL.createObjectURL(f));
        thumb = h('img', { src: thumbUrls.get(f), alt: '' });
      } else thumb = h('span', { class: 'qthumb-pdf' }, 'PDF');
      return h('div', { class: 'qitem' }, h('span', { class: 'qnum' }, String(i + 1)), thumb,
        h('span', { class: 'qname small' }, f.name || `পাতা ${bnNum(i + 1)}`),
        h('span', { class: 'qbtns' },
          h('button', { class: 'btn ghost small', title: 'উপরে', disabled: i === 0, onclick: () => { [queue[i - 1], queue[i]] = [queue[i], queue[i - 1]]; renderQueue(); } }, '↑'),
          h('button', { class: 'btn ghost small', title: 'নিচে', disabled: i === queue.length - 1, onclick: () => { [queue[i + 1], queue[i]] = [queue[i], queue[i + 1]]; renderQueue(); } }, '↓'),
          h('button', { class: 'btn ghost small', title: 'সরান', onclick: () => { queue.splice(i, 1); renderQueue(); } }, '✕')));
    }));
    queueBox.classList.toggle('hidden', !queue.length);
    readBtn.textContent = `${bnNum(queue.length)}টি ফাইল পড়ুন`;
  }
  function addFiles(list) {
    const ok = [...(list || [])].filter(f => f.type.startsWith('image/') || f.type === 'application/pdf' || /\.(pdf|jpe?g|png|webp|heic)$/i.test(f.name));
    if (!ok.length) return;
    queue.push(...ok);
    renderQueue();
    queueBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  const mode = h('select', { class: 'mode-select' },
    h('option', { value: 'ai', selected: true }, 'Disha AI (সেরা)'),
    h('option', { value: 'auto' }, 'PDF লেখা / OCR'),
    h('option', { value: 'ocr' }, 'শুধু OCR'));
  const stepDefs = [['read', 'প্রশ্ন পড়া'], ['check', 'মিলিয়ে দেখা'], ['draw', 'চিত্র আঁকা'], ['solve', 'সমাধান'], ['number', 'নম্বর']];
  const stepEls = Object.fromEntries(stepDefs.map(([k, t]) => [k, h('li', { class: 'step', dataset: { state: 'todo' } }, h('span', { class: 'dot' }), h('span', {}, t), h('span', { class: 'small muted note' }))]));
  const pagesEl = h('div', { class: 'small muted' });
  const stepsBox = h('ol', { class: 'steps hidden' }, ...Object.values(stepEls));
  const steps = {
    set: (k, state, note = '') => { const el = stepEls[k]; el.dataset.state = state; el.querySelector('.note').textContent = note ? ` ${note}` : (state === 'skipped' ? ' লাগেনি' : ''); },
    pages: text => { pagesEl.textContent = text ? `পাতা ${text}` : ''; },
  };
  const replace = h('input', { type: 'checkbox', checked: ed.qs.length === 0 });
  const bar = h('div', { class: 'bar' }, h('div', {}));
  const logEl = h('div', { class: 'small muted' });
  const etaEl = h('div', { class: 'eta' });
  const prog = h('div', { class: 'hidden' }, h('div', { class: 'barrow' }, bar, etaEl), logEl);
  const drop = h('div', { class: 'drop' },
    h('b', {}, 'প্রশ্নপত্রের ছবি বা PDF'),
    h('div', { class: 'row drop-btns' },
      h('button', { class: 'btn primary', onclick: ev => { ev.stopPropagation(); photoInput.click(); } }, 'ছবি'),
      h('button', { class: 'btn', onclick: ev => { ev.stopPropagation(); input.click(); } }, 'PDF / ফাইল')));
  drop.addEventListener('dragover', ev => { ev.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', ev => { ev.preventDefault(); drop.classList.remove('over'); addFiles(ev.dataTransfer.files); });
  input.addEventListener('change', () => { addFiles(input.files); input.value = ''; });
  photoInput.addEventListener('change', () => { addFiles(photoInput.files); photoInput.value = ''; });

  async function run(files) {
    if (!files?.length) return;
    if (ed.finished && replace.checked) { toast('কেউ পরীক্ষা দিয়ে ফেলেছে, তাই নতুনগুলো যোগ হবে।', 'bad'); replace.checked = false; }
    prog.classList.remove('hidden');
    const fill = bar.firstChild;
    const eta = etaClock(etaEl);
    const log = (msg, p) => { if (msg) logEl.textContent = msg; if (p != null) { fill.style.width = `${Math.round(p * 100)}%`; if (p < 1) eta.update(p); } };
    try {
      if (mode.value === 'ai') {
        stepsBox.classList.remove('hidden');
        Object.keys(stepEls).forEach(k => steps.set(k, 'todo'));
        const { autoRead } = await import('./autoread.js');
        const t0 = Date.now();
        const res = await autoRead({ ed, files: [...files], replaceAll: replace.checked, log, steps, loadReader,
          refresh: () => { ed.show = null; renderCounts(); renderQuestions(); }, labels: labelsFor(ed.exam.option_labels) });
        steps.set('number', 'done', res.renumbered ? `${bnNum(res.renumbered)}টি বদলেছে` : '');
        const need = res.added.filter(q => (q.warnings || []).some(w => w !== 'no answer' || q.correct == null)).length;
        const want = ed.exam.sections.reduce((a, s) => a + (s.count || 0), 0);
        log(`${bnNum(Math.round((Date.now() - t0) / 1000))} সেকেন্ডে ${bnNum(res.added.length)}টি প্রশ্ন।` +
          (want && ed.qs.length > want ? ` দরকার ${bnNum(want)}টি: বাকিগুলোর টিক তুলে দিন।` : '') +
          (need ? ` ${bnNum(need)}টি দেখে নিন (হলুদ)।` : '') + (res.notes.length ? ' ' + res.notes.join(' ') : ''), 1);
        $('#qlist')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        // Pages the AI could not read came out by OCR only: have the AI fix those questions straight away.
        const ocrOnly = res.added.filter(q => q._check === 'ocr-only');
        if (ocrOnly.length) fixAll(ocrOnly, 'ঠিক করা হচ্ছে');
        return;
      }
      const r = await loadReader();
      const { pages, lines } = await r.readFiles([...files], { mode: mode.value, log, startPage: ed.pages.length });
      ed.pages.push(...pages);
      log('প্রশ্ন খোঁজা হচ্ছে…', 1);
      const parsed = parseQuestions(lines);
      await addParsed(parsed, pages, replace.checked);
      const withWarn = parsed.questions.filter(q => q.warnings.length).length;
      log(`${bnNum(parsed.questions.length)}টি প্রশ্ন` + (parsed.keyFound ? `, ${bnNum(parsed.keyFound)}টির উত্তর` : '') +
        (withWarn ? `। ${bnNum(withWarn)}টি দেখে নিন (হলুদ)।` : '।'), 1);
    } catch (err) {
      console.error(err);
      log('ফাইল পড়া যায়নি: ' + errText(err));
      toast(errText(err), 'bad');
    } finally {
      eta.stop();
    }
  }

  return h('div', { class: 'card' },
    drop, input, photoInput, queueBox,
    h('div', { class: 'row', style: 'margin-top:10px;align-items:center' },
      h('label', { class: 'small', style: 'display:flex;gap:8px;align-items:center;flex:0 0 auto' }, replace, 'আগের প্রশ্ন বদলে দিন'),
      h('label', { class: 'small mode-label' }, h('span', {}, 'পড়ার ধরন'), mode)),
    prog, stepsBox, pagesEl);
}

// Questions from the Question Lab: unsaved until the examiner presses Save.
function labAdd(list) {
  let num = Math.max(0, ...ed.qs.map(q => q.number));
  for (const p of list) {
    ed.qs.push({
      id: crypto.randomUUID(), number: ++num, section_key: p.section_key, body: p.body, options: fit(p.options),
      correct: Number.isInteger(p.correct) ? p.correct : null, explanation: p.explanation || '',
      qtype: p.qtype || 'mcq', marks: p.marks || null, image_url: p.image_url || null, body_as_image: false, saved: false, isNew: true, warnings: [], origin: p.origin || 'own', source: p.source || null,
      _blob: p.blob || null, _preview: p.blob ? URL.createObjectURL(p.blob) : null, _figs: p.blob && p.drawn ? { drawn: p.blob } : undefined, _userPic: !!p.blob && !p.drawn,
    });
  }
  ed.show = null;
  renderCounts(); renderQuestions();
  toast(`${bnNum(list.length)}টি প্রশ্ন যোগ হয়েছে। সেভ করুন।`, 'good');
}

async function addParsed(parsed, pages, replaceAll) {
  const r = await loadReader();
  const validKeys = new Set(ed.exam.sections.map(s => s.key));
  let list = parsed.questions.map(q => ({ ...q, section: validKeys.has(q.section) ? q.section : null }));
  if (!list.some(q => q.section)) {
    // no subject headings found: split by the format's question counts, in paper order
    const order = ed.exam.sections.filter(s => !s.group).concat(ed.exam.sections.filter(s => s.group));
    assignByCount(list, order);
  } else {
    let last = list.find(q => q.section)?.section;
    for (const q of list) { if (q.section) last = q.section; else q.section = last; }
  }
  if (replaceAll) {
    ed.qs.forEach(q => { if (q.id && q.saved !== 'new') ed.deleted.add(q.id); });
    ed.qs = [];
  }
  const startNum = replaceAll ? 0 : Math.max(0, ...ed.qs.map(q => q.number));
  const usedNums = new Set(ed.qs.map(q => q.number));
  for (const p of list) {
    let number = p.number;
    if (usedNums.has(number)) number = startNum + p.number;
    usedNums.add(number);
    const page = ed.pages[p.page];
    const fromOcr = page?.method === 'ocr';
    const q = {
      id: crypto.randomUUID(), number, origin: 'paper', section_key: p.section || ed.exam.sections[0].key,
      body: p.body, options: p.options, correct: p.answer, explanation: '',
      image_url: null, body_as_image: false, saved: false, isNew: true, warnings: fromOcr ? [...p.warnings, 'read by OCR only'] : p.warnings,
      _page: page ? p.page : null, _bbox: p.bbox || null,
    };
    // kept only so Fix with AI can read it; never shown
    if (page && p.bbox) q._src = await r.cropToBlob(page.canvas, p.bbox);
    ed.qs.push(q);
  }
  ed.qs.sort((a, b) => a.number - b.number);
  renderCounts(); renderQuestions();
}

// ---------------------------------------------------------------- AI reading
async function cropBox(canvas, px, pad) {
  if (!px || px.x1 - px.x0 < 8 || px.y1 - px.y0 < 8) return null;
  return (await loadReader()).cropToBlob(canvas, px, pad);
}

// Figure for a question the AI read: the figure cut from the paper (exact), and the AI's redraw as a second choice.
async function figuresFor(q, canvas) {
  const out = {};
  if (q.figure_box) out.paper = await cropBox(canvas, boxToPx(q.figure_box, canvas), 10);
  if (q.diagram_svg) out.drawn = await svgToPng(q.diagram_svg);
  return out;
}

// A picture is a LaTeX drawing, or one the examiner chose; anything else was cut from the page.
const isDrawn = q => (q._blob && (q._blob === q._figs?.drawn)) || (!q._blob && /-tikz-/.test(q.image_url || ''));
const isChosen = q => q._userPic || (!q._blob && /-pic-/.test(q.image_url || ''));

// The question as printed is still at hand (a cut of the page, or the page itself): Fix with AI can read it again.
const hasPaper = q => !!(q._src || (q._page != null && q._bbox && ed.pages[q._page]) ||
  ((q._blob || q.image_url) && !isDrawn(q) && !isChosen(q)));
const hasText = q => !!((q.body || '').trim() || (q.options || []).some(o => (o || '').trim()));

async function fixWithAi(q, { draw = false } = {}) {
  if (q._busy) return;
  // no picture of the printed question (typed, or only its drawn figure is left): fix the text itself
  if (!hasPaper(q)) {
    if (!hasText(q)) { q._checkNote = 'আগে প্রশ্নটি লিখুন।'; renderQuestions(); return; }
    if (q.qtype === 'written') { toast('লিখিত প্রশ্ন নিজে ঠিক করুন।'); return; }
    return repairQs([q], { solo: true });
  }
  if (!isDrawn(q) && !isChosen(q)) draw = true;
  q._busy = true; renderQuestions();
  try {
    const canvas = await questionCanvas(q, ed.pages);
    if (!canvas) throw new Error('এই প্রশ্নের ছবি নেই।');
    const L = labelsFor(ed.exam.option_labels);
    const ocr = [q._ocr || q.body, ...q.options.map((o, i) => `${L[i]}) ${o}`)].join('\n');
    const out = await callHelper({ mode: 'fix', draw, exam_id: ed.exam.id, sections: ed.exam.sections.map(s => ({ key: s.key, name: s.name_bn || s.name })),
      images: [{ mime: 'image/jpeg', data: canvasToJpeg(canvas) }], ocr });
    const a = (out.questions || [])[0];
    if (!a) throw new Error('AI প্রশ্নটি পড়তে পারেনি।');
    const before = [q.body, ...q.options].join('\n');
    q._undo ||= { body: q.body, options: [...q.options], correct: q.correct, faults: q._faultsWere || q._faults, check: q._check };
    q.body = a.uddipok ? `উদ্দীপক: ${a.uddipok}\n\n${a.stem}` : a.stem;
    q.options = fit(a.options);
    let keyNote = '';
    if (a.answer != null && a.answer !== q.correct) { keyNote = q.correct == null ? `উত্তর ${L[a.answer]} দেওয়া হলো। ` : `উত্তর ${L[q.correct]} থেকে ${L[a.answer]} করা হলো। `; q.correct = a.answer; }
    if (a.figure_text) q._figText = a.figure_text;
    const fig = await figuresFor(a, canvas);
    // a figure cut from the paper is redrawn, then checked against the original and corrected
    if (draw && fig.paper) { try { const png = await drawFigure(fig.paper, q.body, ed.exam.id); if (png) fig.drawn = png; } catch { /* keep the first drawing */ } }
    const old = q._figs || {};
    q._figs = { paper: fig.paper || old.paper || null, drawn: fig.drawn || old.drawn || null, whole: old.whole || q._blob || null };
    // Only a LaTeX drawing (or a picture the examiner chose) is shown. A cut of the page never is:
    // it is kept aside for reading and for ⋯ › Use figure from paper.
    const hasFig = !!(a.figure_box || fig.drawn);
    let figNote = '';
    if (!q._src && !isDrawn(q) && !isChosen(q) && q._blob) q._src = q._blob;
    if (fig.drawn) { q._blob = fig.drawn; q._preview = URL.createObjectURL(fig.drawn); }
    else if (!isDrawn(q) && !isChosen(q) && (q._blob || q.image_url)) {
      q._blob = null; q._preview = null; q.image_url = null;
      figNote = hasFig ? 'চিত্রটি এখনো আঁকা যায়নি। ' : '';
    }
    q.body_as_image = false; q.saved = false;
    q.warnings = (q.warnings || []).filter(w => w === 'no answer' && q.correct == null);
    if (hasFig && !fig.drawn && !isDrawn(q) && !isChosen(q)) q.warnings.push('figure not redrawn');
    q._check = 'fixed'; q._faults = null;
    const same = before === [q.body, ...q.options].join('\n');
    q._checkNote = keyNote + figNote + (draw && hasFig && !fig.drawn ? 'চিত্রটি মেলেনি। ' : '') + (String(out.message || '').replace(/\b(question|q\.?|প্রশ্ন)\s*(no\.?\s*)?#?\d+\b/gi, 'this question').replace(/^\s*\d+[.)]\s*/, '') || (same ? 'লেখা আগেই ঠিক ছিল।' : 'লেখা ঠিক করা হয়েছে।'));
    if (!ed.batch) q._flash = true;
    $('#saveall')?.classList.add('pulse');
  } catch (err) {
    q._checkNote = 'ঠিক করা যায়নি: ' + errText(err);
    q._failed = true;
    if (!ed.batch) q._flash = true;
    if (!ed.batch) toast(errText(err), 'bad');
  } finally {
    q._busy = false;
    renderQuestions(); renderCounts();
  }
}

// Fix questions in their text with the AI: broken LaTeX or OCR, an empty option, the answer key.
// Every change is listed on the card and can be undone; what could not be fixed stays marked in red.
const ANSWER_FAULT = /উত্তর|answer|key|অপশন সঠিক|সঠিক উত্তর/i;
async function repairQs(list, { solo = false, onDone } = {}) {
  const L = labelsFor(ed.exam.option_labels);
  const secName = Object.fromEntries(ed.exam.sections.map(s => [s.key, s.name_bn || s.name]));
  list.forEach(q => { q._busy = true; });
  renderQuestions();
  let failed = 0;
  try {
    const parts = [];
    for (let k = 0; k < list.length; k += 8) parts.push(list.slice(k, k + 8));
    let next = 0;
    const worker = async () => {
      while (next < parts.length && !(ed.job?.stopped)) {
        const part = parts[next++];
        try {
          const out = await callHelper({ mode: 'repair', exam_id: ed.exam.id, questions: part.map((q, i) => ({
            i, section: secName[q.section_key] || '', body: q.body || '', options: q.options, answer: q.correct,
            problems: q._faultsWere || q._faults || [], has_picture: !!(q._blob || q.image_url) })) });
          const got = new Map((out.items || []).map(it => [it.i, it]));
          part.forEach((q, i) => {
            const it = got.get(i);
            if (!it) { failed++; q._checkNote = 'AI এই প্রশ্ন ফেরত দেয়নি। আবার চেষ্টা করুন।'; q._failed = true; return; }
            q._undo ||= { body: q.body, options: [...q.options], correct: q.correct, faults: q._faultsWere || q._faults, check: q._check };
            const notes = [...it.changed];
            const dup = (q._faultsWere || q._faults || []).filter(f => /এর সাথে একই/.test(f));
            if (it.body?.trim()) q.body = it.body;
            q.options = fit(q.options).map((o, k) => it.options[k] ?? o);
            // the AI is the supervisor: its answer is final
            if (it.answer != null && it.answer !== q.correct) {
              notes.push(q.correct == null ? `উত্তর ${L[it.answer]} দেওয়া হলো` : `উত্তর ${L[q.correct]} থেকে ${L[it.answer]}`); q.correct = it.answer;
            }
            q.warnings = (q.warnings || []).filter(w => !/thinks the answer/i.test(w));
            const left = [...dup, ...it.left];
            q._faults = left.length ? left : null;
            q._check = 'fixed'; q._failed = false; q.saved = false;
            q._checkNote = (notes.length ? 'ঠিক করা হয়েছে: ' + notes.join(' · ') + '।' : dup.length ? '' : 'কোনো পরিবর্তন লাগেনি।') +
              (dup.length ? ' একই প্রশ্ন আগেও আছে: এটি মুছুন বা বদলান।' : left.length ? ' বাকি আছে (লাল দাগে)।' : '');
            if (!notes.length) q._undo = null;
          });
        } catch (err) {
          failed += part.length;
          part.forEach(q => { q._checkNote = 'ঠিক করা যায়নি: ' + errText(err); q._failed = true; });
          if (solo) toast(errText(err), 'bad');
        }
        onDone?.(part.length);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  } finally {
    list.forEach(q => { q._busy = false; q._faultsWere = null; });
    if (solo) list[0]._flash = true;
    $('#saveall')?.classList.add('pulse');
    renderQuestions(); renderCounts();
  }
  return failed;
}

// Ask the AI for a harder question on the same idea. It takes this one's place and is marked as AI-made; Undo brings the old one back.
async function harder(q) {
  q._busy = true; renderQuestions();
  try {
    const out = await callHelper({ mode: 'vary', harder: true, level: 'difficult', exam_id: ed.exam.id, questions: [{ s: '', ch: '', q: q.body, o: q.options }] });
    const n = out.questions?.[0]; if (!n) throw new Error('AI নতুন প্রশ্ন দিতে পারেনি।');
    q._undo = { body: q.body, options: [...q.options], correct: q.correct, explanation: q.explanation, origin: q.origin, source: q.source, faults: null, check: q._check };
    Object.assign(q, { body: n.q, options: fit(n.o), correct: n.a, explanation: n.x, origin: 'ai', source: null, saved: false, _faults: null, _checkNote: 'আরও কঠিন করা হয়েছে।' });
  } catch (e) { toast(errText(e), 'bad'); }
  q._busy = false; renderQuestions(); renderCounts();
}

function undoFix(q) {
  const u = q._undo; if (!u) return;
  q.body = u.body; q.options = [...u.options]; q.correct = u.correct;
  if ('origin' in u) { q.origin = u.origin; q.source = u.source; q.explanation = u.explanation; }
  q._faults = u.faults?.length ? [...u.faults] : null; q._check = u.check === 'fixed' ? null : u.check; q._justFixed = false;
  q._undo = null; q._checkNote = 'আগের মতো করা হয়েছে।'; q.saved = false;
  renderQuestions(); renderCounts();
}

// ---------------------------------------------------------------- answer key
function keyCard() {
  const ta = h('textarea', { placeholder: '১.ক ২.গ ৩.খ  বা  1-a, 2-c, 3-b' });
  return h('div', { class: 'card' },
    h('div', {}, ta,
      h('div', { class: 'row', style: 'margin-top:8px' },
        h('button', { class: 'btn', style: 'flex:0', onclick: () => {
          const map = { 'ক': 0, 'খ': 1, 'গ': 2, 'ঘ': 3, 'ঙ': 4, a: 0, b: 1, c: 2, d: 3, e: 4, A: 0, B: 1, C: 2, D: 3, E: 4 };
          let n = 0;
          for (const m of toAsciiDigits(ta.value).matchAll(/(\d{1,3})\s*[.):\-–]?\s*\(?\s*([কখগঘঙa-eA-E])(?![a-zA-Z])/g)) {
            const q = ed.qs.find(x => x.number === Number(m[1]));
            if (q) { q.correct = map[m[2]]; q.saved = false; n++; }
          }
          toast(`${bnNum(n)}টি প্রশ্নে উত্তর বসেছে।`, n ? 'good' : 'bad');
          renderQuestions();
        } }, 'বসান'),
        h('button', { class: 'btn ghost', style: 'flex:0', onclick: () => showKeySheet() }, 'উত্তরপত্রে দাগান'))));
}

function showKeySheet() {
  const L = labelsFor(ed.exam.option_labels);
  const back = h('div', { class: 'modal-back' });
  const grid = h('div', { class: 'keysheet' });
  const draw = () => {
    grid.innerHTML = '';
    for (const q of ed.qs.filter(x => x.qtype !== 'written')) grid.append(h('div', { class: 'key-row' }, h('span', { class: 'n' }, q.number),
      ...L.slice(0, Math.max(4, q.options.length)).map((l, i) => h('span', { class: `bubble sm${q.correct === i ? ' filled' : ''}`, onclick: () => { q.correct = q.correct === i ? null : i; q.saved = false; draw(); } }, l))));
  };
  draw();
  back.append(h('div', { class: 'modal wide' }, h('h3', {}, 'উত্তরমালা'), grid,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => { back.remove(); renderQuestions(); renderCounts(); } }, 'হয়েছে'))));
  document.body.append(back);
}

// ---------------------------------------------------------------- questions
// An answer fault is settled once the key says what the AI said (by key sheet, a tap on an option or "Use ক").
function settleFaults() {
  for (const q of ed.qs) {
    if (!q._faults?.length || q._aiAnswer == null || q.correct !== q._aiAnswer) continue;
    const rest = q._faults.filter(f => !ANSWER_FAULT.test(f) || /একই/.test(f));
    if (rest.length !== q._faults.length) q._faults = rest.length ? rest : null;
  }
}

function renderCounts() {
  const box = $('#counts'); if (!box) return;
  box.innerHTML = '';
  const chips = ed.exam.sections.map(s => {
    const n = ed.qs.filter(q => q.section_key === s.key && q._keep !== false).length;
    const text = `${s.name_bn || s.name} ${bnNum(n)}/${bnNum(s.count)}`;
    if (!PREVIEW) return h('span', { class: `badge ${n === s.count ? '' : 'warn'}` }, text);
    return h('button', { class: `badge chipbtn ${n === s.count ? '' : 'warn'}${ed.sec === s.key ? ' on' : ''}`, 'aria-pressed': String(ed.sec === s.key), title: 'শুধু এই বিভাগ দেখান',
      onclick: () => { ed.sec = ed.sec === s.key ? null : s.key; renderCounts(); renderQuestionsNow(); } }, text);
  });
  settleFaults();
  const kept = ed.qs.filter(q => q._keep !== false);
  const keyed = kept.filter(q => q.correct != null || q.qtype === 'written').length;
  const offN = ed.qs.length - kept.length;
  const faulty = ed.qs.filter(q => q._faults?.length && q._keep !== false).length;
  const fixedN = ed.qs.filter(q => q._justFixed).length;
  // A repeated question is not something the AI can fix, so it gets its own button.
  const onlyRepeat = q => q._faults.every(f => /এর সাথে একই/.test(f));
  const repeats = ed.qs.filter(q => q._faults?.length && q._keep !== false && onlyRepeat(q));
  const fixable = ed.qs.filter(q => q._faults?.length && q._keep !== false && !onlyRepeat(q)).length;
  if (ed.show === 'faulty' && !faulty) ed.show = null;
  if (ed.show === 'fixed' && !fixedN) ed.show = null;
  const viewChip = (kind, n, label, cls) => n ? h('button', { class: `badge ${cls} chipbtn${ed.show === kind ? ' on' : ''}`,
    onclick: () => { ed.show = ed.show === kind ? null : kind; renderCounts(); renderQuestionsNow(); } },
    ed.show === kind ? `${label} ${bnNum(n)} · সব দেখান` : `${label} ${bnNum(n)}`) : null;
  const faultChip = [viewChip('faulty', faulty, 'ত্রুটি', 'bad'), viewChip('fixed', fixedN, 'ঠিক করা', 'good')];
  if (!ed.qs.length) return;
  box.append(h('div', { class: 'countbar' },
    h('div', { class: 'counts' }, ...chips, h('span', { class: `badge ${keyed === kept.length && keyed ? '' : 'warn'}` }, `উত্তর ${bnNum(keyed)}/${bnNum(kept.length)}`), faultChip,
      offN ? h('span', { class: 'badge muted' }, `বাদ ${bnNum(offN)}`) : null),
    (fixable || repeats.length) && !ed.batch ? h('div', { class: 'faultbar' },
      fixable ? h('button', { class: 'btn ai small', onclick: () => fixFaulty() }, `${bnNum(fixable)}টি ত্রুটি ঠিক করুন`) : null,
      repeats.length ? h('button', { class: 'btn ghost small', onclick: () => { repeats.forEach(q => { q._keep = false; }); renderCounts(); renderQuestions();
        toast(`${bnNum(repeats.length)}টি একই প্রশ্নের টিক তোলা হয়েছে।`); } }, `একই ${bnNum(repeats.length)}টির টিক তুলুন`) : null) : null));
}

function questionsToolbar() {
  const item = (text, fn, cls = '') => h('button', { class: `more-item ${cls}`, onclick: fn }, text);
  return h('div', { class: 'qtools' },
    moreMenu([
      item('AI দিয়ে সব ঠিক করুন', () => fixAll()),
      item('ত্রুটি খুঁজুন', () => findFaulty()),
      item('ত্রুটি ঠিক করুন', () => fixFaulty()),
      item('সেরা সেট বেছে দিন', () => suggestSet()),
      item('লিখিত প্রশ্ন যোগ করুন', () => { labAdd([{ section_key: ed.qs.at(-1)?.section_key || ed.exam.sections[0].key, body: '', options: [], correct: null, origin: 'own', qtype: 'written', marks: 5 }]); setTimeout(() => $(`#edq-${ed.qs.at(-1).id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 200); }),
      item('একটি প্রশ্ন যোগ করুন', () => {
        const n = Math.max(0, ...ed.qs.map(q => q.number)) + 1;
        ed.qs.push({ id: crypto.randomUUID(), number: n, section_key: ed.qs.at(-1)?.section_key || ed.exam.sections[0].key, body: '', options: ['', '', '', ''], correct: null, explanation: '', image_url: null, body_as_image: false, saved: false, isNew: true, warnings: [], origin: 'own', _flash: true });
        ed.show = null; renderQuestions(); renderCounts();
        setTimeout(() => $(`#edq-${ed.qs.at(-1).id} textarea`)?.focus({ preventScroll: true }), 400);
      }),
      item('১, ২, ৩… নম্বর দিন', () => {
        ed.qs.sort((a, b) => a.number - b.number).forEach((q, i) => { if (q.number !== i + 1) { q.number = i + 1; q.saved = false; } });
        renderQuestions(); $('#saveall')?.classList.add('pulse');
      }),
      item('সব লেখা হিসেবে দেখান', () => { let n = 0; ed.qs.forEach(q => { if (q.body_as_image) { q.body_as_image = false; q.saved = false; n++; } }); renderQuestions(); toast(n ? `${bnNum(n)}টি প্রশ্ন এখন লেখা হিসেবে আছে।` : 'সব প্রশ্ন আগেই লেখা হিসেবে আছে।', n ? 'good' : ''); }),
      h('a', { class: 'more-item', href: `print.html?exam=${ed.exam.id}`, target: '_blank' }, 'PDF / প্রিন্ট'),
      item('টিক ছাড়াগুলো মুছুন', async () => {
        const drop = ed.qs.filter(q => q._keep === false);
        if (!drop.length) return toast('যেগুলো চান না সেগুলোর টিক তুলুন।', '');
        if (!await ask('মুছে দেবেন?', `${bnNum(drop.length)}টি প্রশ্ন বাদ যাবে। সেভ করলে স্থায়ী হবে।`, 'মুছে দিন', { danger: true })) return;
        drop.forEach(q => { if (!q.isNew) ed.deleted.add(q.id); });
        ed.qs = ed.qs.filter(q => q._keep !== false);
        renderQuestions(); renderCounts(); $('#saveall')?.classList.add('pulse');
      }, 'danger'),
    ], 'আরও'),
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn', id: 'saveall', onclick: saveAll }, 'সেভ করুন'));
}

// ---------------------------------------------------------------- whole-list jobs
// A bar above the list with progress, time left and Stop.
function startJob(title) {
  const bar = $('#jobbar');
  const fill = h('div', {});
  const etaEl = h('span', { class: 'eta' });
  const label = h('span', { class: 'job-t' }, title);
  const job = { stopped: false };
  ed.job = job;
  const stop = h('button', { class: 'btn ghost small', onclick: () => { job.stopped = true; stop.disabled = true; stop.textContent = 'থামছে…'; } }, 'থামান');
  bar.innerHTML = '';
  bar.append(h('div', { class: 'job-top' }, label, etaEl, h('div', { class: 'spacer' }), stop), h('div', { class: 'bar' }, fill));
  bar.classList.remove('hidden');
  const eta = etaClock(etaEl);
  job.set = (text, p) => { if (text) label.textContent = text; if (p != null) { fill.style.width = `${Math.round(p * 100)}%`; eta.update(p); } };
  job.end = (text, action) => {
    eta.stop(); stop.remove(); label.textContent = text; fill.style.width = '100%';
    if (ed.job === job) ed.job = null;
    const close = h('button', { class: 'btn ghost small', onclick: () => bar.classList.add('hidden') }, 'ঠিক আছে');
    bar.querySelector('.job-top').append(...[action, close].filter(Boolean));
    if (!action) setTimeout(() => { if (!ed.job) bar.classList.add('hidden'); }, 8000);
  };
  return job;
}

// Questions with their printed picture are read again from it; typed ones (or ones with only a drawn
// figure left) are fixed in their text. Faulty ones send their problems along.
async function fixAll(only, title = 'ঠিক করা হচ্ছে') {
  if (ed.batch) return toast('আগের কাজ শেষ হোক।');
  const list = (only || ed.qs).filter(q => q.qtype !== 'written' && q._keep !== false && !q._busy && (hasPaper(q) || hasText(q)));
  if (!list.length) return toast(only ? 'ঠিক করার কিছু নেই।' : 'এখনো প্রশ্ন নেই।', 'bad');
  const paper = list.filter(hasPaper), text = list.filter(q => !hasPaper(q));
  const job = startJob(`${title} ০/${bnNum(list.length)}`);
  ed.batch = true;
  let finished = 0, failed = 0, next = 0;
  const tick = n => { finished += n; job.set(`${title} ${bnNum(finished)}/${bnNum(list.length)}`, finished / list.length); };
  ed.qs.forEach(q => { q._justFixed = false; });
  list.forEach(q => { q._failed = false; q._justFixed = true; });
  const worker = async () => {
    while (!job.stopped && next < paper.length) {
      const q = paper[next++];
      const faults = q._faults;
      await fixWithAi(q);
      if (q._failed) { failed++; tick(1); continue; }
      // problems found before (a wrong key, a unit) go on to the text fix as well
      if (faults?.length) { q._faultsWere = faults; text.push(q); } else tick(1);
    }
  };
  try {
    await Promise.all([worker(), worker(), worker()]);
    if (!job.stopped && text.length) failed += await repairQs(text, { onDone: tick });
  } finally {
    ed.batch = false;
    ed.show = 'fixed';
    renderCounts(); renderQuestionsNow();
    const left = list.filter(q => q._faults?.length).length;
    job.end(`${job.stopped ? 'থামানো হয়েছে। ' : ''}${bnNum(Math.max(0, finished - failed))}/${bnNum(list.length)} ঠিক হয়েছে` +
      `${failed ? `, ${bnNum(failed)}টি হয়নি` : ''}${left ? `, ${bnNum(left)}টিতে ত্রুটি বাকি` : ''}। সেভ করুন।`);
    $('#saveall')?.classList.add('pulse');
  }
}

async function fixFaulty() {
  const pick = () => ed.qs.filter(q => q._faults?.length && q._keep !== false && !q._faults.every(f => /এর সাথে একই/.test(f)));
  // Not checked yet: find the faulty ones first, then fix them in the same go.
  if (!ed.qs.some(q => q._faults) && !ed.checked) { await findFaulty(); if (ed.batch) return; }
  const bad = pick();
  if (!bad.length) return toast(ed.qs.some(q => q._faults) ? 'শুধু একই প্রশ্নগুলো বাকি। টিক তুলে দিন।' : 'কোনো ত্রুটি নেই।', '');
  await fixAll(bad);
}

// The AI solves every question and marks the faulty ones: wrong key, two or no right options, missing data,
// broken text, a figure that is not there. Repeated questions are found here on the device.
async function findFaulty() {
  if (ed.batch) return toast('আগের কাজ শেষ হোক।');
  const list = ed.qs.filter(q => q.qtype !== 'written' && q._keep !== false && ((q.body || '').trim() || q.image_url || q._preview));
  if (!list.length) return toast('দেখার মতো প্রশ্ন নেই।', 'bad');
  const L = labelsFor(ed.exam.option_labels);
  const secName = Object.fromEntries(ed.exam.sections.map(s => [s.key, s.name_bn || s.name]));
  const parts = [];
  for (let s = 0; s < list.length; s += 15) parts.push(list.slice(s, s + 15));
  const job = startJob(`দেখা হচ্ছে ০/${bnNum(list.length)}`);
  ed.batch = true;
  let done = 0, failed = 0, next = 0;
  for (const q of list) q._faults = null;
  const worker = async () => {
    while (!job.stopped && next < parts.length) {
      const part = parts[next++];
      try {
        const out = await callHelper({ mode: 'audit', exam_id: ed.exam.id, questions: part.map((q, i) => ({
          i, section: secName[q.section_key] || '', body: q.body || '(picture question)', options: q.options, answer: q.correct,
          has_picture: !!(q._blob || q.image_url || q._optFigs?.some(Boolean) || (q.options || []).some(o => /^\[fig:/.test(o || ''))) })) });
        for (const it of out.items || []) {
          const q = part[it.i]; if (!q) continue;
          const probs = [...it.problems];
          if (it.answer != null && q.correct != null && it.answer !== q.correct && !probs.some(p => /উত্তর|answer|key/i.test(p))) probs.unshift(`উত্তর ভুল, সঠিক উত্তর ${L[it.answer]}`);
          if (it.answer != null && q.correct == null && !probs.some(p => /উত্তর/.test(p))) probs.push(`উত্তর দেওয়া নেই, সঠিক উত্তর ${L[it.answer]}`);
          q._faults = probs.length ? probs : null;
          q._aiAnswer = it.answer;
        }
      } catch (err) { failed += part.length; job.err = errText(err); }
      done += part.length;
      job.set(`দেখা হচ্ছে ${bnNum(done)}/${bnNum(list.length)}`, done / list.length);
    }
  };
  // same question twice (by its text)
  const norm = q => (q.body || '').replace(/[\s$\\{}()।,.?]/g, '').toLowerCase();
  const seen = new Map();
  try {
    await Promise.all([worker(), worker(), worker()]);
    for (const q of list) {
      const k = norm(q); if (k.length < 12) continue;
      if (seen.has(k)) (q._faults ||= []).push(`প্রশ্ন ${seen.get(k).number} এর সাথে একই`); else seen.set(k, q);
    }
  } finally {
    ed.batch = false; ed.checked = true;
    const bad = list.filter(q => q._faults?.length).length;
    ed.show = bad > 0 ? 'faulty' : null;
    renderCounts(); renderQuestionsNow();
    job.end(`${job.stopped ? 'থামানো হয়েছে। ' : ''}${bad ? `${bnNum(bad)}টিতে ত্রুটি (লাল)।` : 'কোনো ত্রুটি নেই।'}` +
      (failed ? ` ${bnNum(failed)}টি দেখা যায়নি${job.err ? ` (${job.err})` : ''}।` : ''));
  }
}

// The AI picks the questions that make the best set for this exam's format; the rest are unticked.
async function suggestSet() {
  if (ed.batch) return toast('আগের কাজ শেষ হোক।');
  const secs = ed.exam.sections.filter(s => s.count > 0);
  const pool = ed.qs.filter(q => q.qtype !== 'written' && (q.body || '').trim() || q.image_url || q._preview);
  const extra = secs.filter(s => pool.filter(q => q.section_key === s.key).length > s.count);
  if (!extra.length) return toast('কোনো বিষয়ে বাড়তি প্রশ্ন নেই।', '');
  const job = startJob('বাছাই চলছে…');
  ed.batch = true;
  let pct = 0.05; const creep = setInterval(() => { pct = Math.min(0.9, pct + 0.04); job.set(null, pct); }, 1000);
  try {
    const items = pool.map((q, i) => ({ i, section: q.section_key, body: q.body || '(picture question)', options: q.options,
      answered: q.correct != null, complete: q.options.filter(o => (o || '').trim()).length >= 4 }));
    const out = await callHelper({ mode: 'suggest', exam_id: ed.exam.id, questions: items,
      sections: secs.map(s => ({ key: s.key, name: s.name_bn || s.name, count: s.count })) });
    const picked = new Set((out.picks || []).map(i => pool[i]).filter(Boolean));
    // subjects that need all their questions keep all of them
    for (const s of secs) if (!extra.includes(s)) pool.filter(q => q.section_key === s.key).forEach(q => picked.add(q));
    // the AI may give too few or too many: fill up or cut down in paper order, so every subject has exactly its count
    for (const s of extra) {
      const mine = pool.filter(q => q.section_key === s.key);
      let chosen = [...picked].filter(q => q.section_key === s.key);   // in the AI's order
      for (const q of mine) { if (chosen.length >= s.count) break; if (!picked.has(q)) { picked.add(q); chosen.push(q); } }
      chosen.slice(s.count).forEach(q => picked.delete(q));
    }
    let off = 0;
    for (const q of ed.qs) { const keep = q.qtype === 'written' || picked.has(q) || !secs.some(s => s.key === q.section_key); if (!keep) off++; q._keep = keep; }
    job.end(`${bnNum(ed.qs.length - off)}টি বাছাই, ${bnNum(off)}টি বাদ। ${out.message || ''}`);
  } catch (err) {
    job.end('বাছাই হয়নি: ' + errText(err));
    toast(errText(err), 'bad');
  } finally {
    clearInterval(creep);
    ed.batch = false; renderCounts(); renderQuestionsNow();
  }
}

// Where a question came from. Only the notable ones get a badge; an AI-made question always does.
const ORIGIN = { ai: 'Disha AI', bank: 'প্রশ্নব্যাংক' };
// The warnings kept on a question, as shown.
const WARN_BN = { 'no answer': 'উত্তর নেই', 'an option is empty': 'অপশন খালি', 'mentions a figure, none found': 'চিত্র পাওয়া যায়নি',
  'figure not redrawn': 'চিত্র মেলেনি', 'option picture not redrawn': 'অপশনের চিত্র মেলেনি', 'read by OCR only': 'শুধু OCR',
  'AI and OCR read this differently, check it against the paper': 'কাগজের সাথে মেলান' };

const CHECK_BADGE = {
  agree: ['good', '✓ মিলেছে'],
  rechecked: ['good', '✓ আবার পড়া'],
  differ: ['warn', 'কাগজের সাথে মেলান'],
  'no-ocr': ['gray', 'শুধু AI'],
  'ocr-only': ['warn', 'শুধু OCR'],
  waiting: ['gray', 'মেলানো হচ্ছে…'],
  fixed: ['good', '✓ ঠিক করা'],
};

// Text box with a typeset preview of its LaTeX under it.
function mathBox(tag, attrs, value, onChange) {
  const prev = h('div', { class: 'mathprev' });
  const show = v => { prev.classList.toggle('hidden', !hasMath(v)); if (hasMath(v)) setMath(prev, v); };
  const el = h(tag, { ...attrs, oninput: ev => { onChange(ev.target.value); show(ev.target.value); } }, tag === 'textarea' ? value || '' : null);
  if (tag !== 'textarea') el.value = value || '';
  show(value);
  return [el, prev];
}

// During "Fix all" many questions finish one after another: draw the list at most every 700 ms.
let renderLater = null;
function renderQuestions() {
  if (ed.batch) { renderLater ||= setTimeout(() => { renderLater = null; renderQuestionsNow(); }, 700); return; }
  renderQuestionsNow();
}
function renderQuestionsNow() {
  const box = $('#qlist'); if (!box) return;
  settleFaults();
  box.innerHTML = '';
  const L = labelsFor(ed.exam.option_labels);
  if (!ed.qs.length) box.append(h('div', { class: 'empty' }, h('p', {}, 'এখনো প্রশ্ন নেই।')));
  for (const q of ed.qs) {
    if (ed.show === 'faulty' && !q._faults?.length) continue;
    if (ed.show === 'fixed' && !q._justFixed) continue;
    if (PREVIEW && ed.sec && q.section_key !== ed.sec) continue;
    const dirty = () => { q.saved = false; $('#saveall')?.classList.add('pulse'); };
    const img = q._preview || q.image_url;
    const warn = (q.warnings || []).filter(w => !(w === 'no answer' && q.correct != null));
    // new look: a short row per question; tap it to edit. Questions that need a look stay open.
    if (PREVIEW && !q._open && !q._busy && !q._faults?.length && !q._flash && !warn.length) { box.append(compactRow(q, L, img)); continue; }
    const radioName = `c_${q.id}`;
    const badge = CHECK_BADGE[q._check];
    const card = h('div', { class: `edq${warn.length ? ' has-warn' : ''}${q._keep === false ? ' dropped' : ''}${q._flash ? ' flash' : ''}${q._busy ? ' busy' : ''}${q._faults?.length ? ' faulty' : ''}`, id: `edq-${q.id}` },
      h('div', { class: 'edq-head' },
        h('label', { class: 'keep', title: 'রাখুন' }, h('input', { type: 'checkbox', checked: q._keep !== false, onchange: ev => { q._keep = ev.target.checked; card.classList.toggle('dropped', !q._keep); dirty(); renderCounts(); } })),
        h('input', { type: 'number', 'aria-label': 'নম্বর', value: q.number, onchange: ev => { q.number = Number(ev.target.value); dirty(); } }),
        q._orig != null && q._orig !== q.number ? h('span', { class: 'small muted' }, `(ছাপা ${bnNum(q._orig)})`) : null,
        h('select', { onchange: ev => { q.section_key = ev.target.value; dirty(); renderCounts(); } },
          ...sectionOptions().map(s => h('option', { value: s.key, selected: s.key === q.section_key }, s.label))),
        q.saved ? null : h('span', { class: 'dot-unsaved', title: 'সেভ হয়নি' }),
        ORIGIN[q.origin] ? h('span', { class: `badge ${q.origin === 'ai' ? 'ai' : 'gray'}` }, q.origin === 'bank' && q.source ? q.source : ORIGIN[q.origin]) : null,
        badge ? h('span', { class: `badge ${badge[0]}` }, badge[1]) : null,
        warn.length ? h('span', { class: 'warnline' }, warn.map(w => WARN_BN[w] || w).join(', ')) : null,
        h('div', { class: 'spacer' }),
        PREVIEW && q._open ? h('button', { class: 'btn ghost small', onclick: () => { q._open = false; renderQuestionsNow(); } }, 'ছোট করুন') : null),
      q._busy ? h('div', { class: 'busyline' }, h('span', { class: 'spin' }), 'কাজ চলছে…') : null,
      q._faults?.length ? h('div', { class: 'faultnote' }, h('b', {}, 'ত্রুটি: '), q._faults.join(' · '),
        q._aiAnswer != null && q._aiAnswer !== q.correct ? h('button', { class: 'btn small', onclick: () => { q.correct = q._aiAnswer; q._faults = q._faults.filter(f => !/উত্তর/.test(f)); if (!q._faults.length) q._faults = null; dirty(); renderCounts(); renderQuestions(); } }, `${L[q._aiAnswer]} বসান`) : null) : null,
      q._checkNote ? h('div', { class: `ainote${q._failed ? ' bad' : ''}` }, 'AI: ', q._checkNote,
        q._undo && !q._busy ? h('button', { class: 'btn ghost small', onclick: () => undoFix(q) }, 'ফেরান') : null) : null,
      ...mathBox('textarea', { placeholder: 'প্রশ্ন (সূত্র $…$ এর মধ্যে)' }, q.body, v => { q.body = v; dirty(); }),
      q.qtype === 'written' ? h('label', { class: 'lab-row' }, h('span', { class: 'badge' }, 'লিখিত'), h('span', { class: 'small muted' }, 'পূর্ণমান'), h('input', { type: 'number', min: 0.25, step: 0.25, class: 'w-marks', value: q.marks || 1, onchange: ev => { q.marks = Math.max(0.25, Number(ev.target.value) || 1); dirty(); } }))
        : h('div', { class: 'edq-opts' }, ...L.slice(0, Math.max(4, q.options.length)).map((l, i) => h('label', { class: 'edq-opt' },
        h('input', { type: 'radio', name: radioName, title: 'সঠিক উত্তর', checked: q.correct === i, onchange: () => { q.correct = i; dirty(); const had = q._faults?.length; renderCounts(); if (had !== q._faults?.length) renderQuestions(); } }),
        h('b', {}, l),
        h('div', { style: 'flex:1;min-width:0' },
          q._optPreview?.[i] ? h('img', { class: 'optfig', src: q._optPreview[i], alt: '' }) : null,
          ...mathBox('input', { type: 'text', placeholder: `অপশন ${l}`, class: /^\[fig:/.test(q.options[i] || '') ? 'figsrc' : '' }, q.options[i], v => { q.options[i] = v; dirty(); }))))),
      h('div', { class: 'edq-img' },
        img ? h('img', { src: img, alt: '' }) : null,
        h('div', { class: 'edq-tools' },
          hasPaper(q) || hasText(q) ? h('button', { class: 'btn ai small', disabled: q._busy || ed.batch, onclick: () => fixWithAi(q) }, 'AI দিয়ে ঠিক করুন') : null,
          img && q.body_as_image ? h('label', { class: 'small switch' },
            h('input', { type: 'checkbox', checked: q.body_as_image, onchange: ev => { q.body_as_image = ev.target.checked; dirty(); } }), 'ছবি হিসেবে') : null,
          moreMenu([
            ...figButtons(q),
            hasPaper(q) ? h('button', { class: 'more-item', disabled: q._busy || ed.batch, onclick: () => fixWithAi(q, { draw: true }) }, 'চিত্র আবার আঁকুন') : null,
            ed.pages.length ? h('button', { class: 'more-item', onclick: () => cropDialog(q) }, 'চিত্রের জায়গা দেখান') : null,
            h('label', { class: 'more-item' }, 'ছবি দিন', h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: ev => {
              const f = ev.target.files[0]; if (!f) return;
              q._blob = f; q._preview = URL.createObjectURL(f); q._userPic = true; dirty(); renderQuestions();
            } })),
            img ? h('button', { class: 'more-item', onclick: () => { q._blob = null; q._preview = null; q.image_url = null; q.body_as_image = false; dirty(); renderQuestions(); } }, 'ছবি সরান') : null,
            q.qtype === 'written' ? null : h('button', { class: 'more-item', disabled: q._busy || ed.batch, onclick: () => harder(q) }, 'আরও কঠিন করুন'),
            h('button', { class: 'more-item', onclick: () => { q.qtype = q.qtype === 'written' ? 'mcq' : 'written'; if (q.qtype === 'written') q.marks ||= 5; dirty(); renderCounts(); renderQuestions(); } }, q.qtype === 'written' ? 'MCQ বানান' : 'লিখিত প্রশ্ন বানান'),
            q.qtype === 'written' ? null : h('button', { class: 'more-item', onclick: () => { q.options = q.options.length > 4 ? q.options.slice(0, 4) : [...q.options, '']; if (q.correct > q.options.length - 1) q.correct = null; dirty(); renderQuestions(); } }, q.options.length > 4 ? 'পঞ্চম অপশন সরান' : 'পঞ্চম অপশন দিন'),
            h('button', { class: 'more-item danger', onclick: async () => {
              if (!await ask(`প্রশ্ন ${bnNum(q.number)} মুছবেন?`, ed.finished && !q.isNew ? 'এর দেওয়া উত্তরগুলোও মুছে যাবে।' : '', 'মুছে দিন', { danger: true })) return;
              if (!q.isNew) ed.deleted.add(q.id);
              ed.qs = ed.qs.filter(x => x !== q); renderQuestions(); renderCounts();
            } }, 'মুছে দিন'),
          ]))),
      h('div', { class: 'small muted', style: 'margin-top:8px' }, q.qtype === 'written' ? 'নমুনা উত্তর' : 'সমাধান'),
      ...mathBox('textarea', { class: 'solution', placeholder: 'সমাধান, প্রতি লাইনে এক ধাপ' }, q.explanation, v => { q.explanation = v; dirty(); }));
    box.append(card);
  }
  // a question fixed on its own is shown once; then the page stays where the examiner is
  const flashed = ed.qs.filter(q => q._flash);
  flashed.forEach(q => { q._flash = false; });
  if (flashed.length === 1 && !ed.batch) {
    const el = $(`#edq-${flashed[0].id}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => el?.classList.remove('flash'), 2500);
  }
}

// One short row for a question in the editor (new look). Tap to open the full editor; Swap puts in another bank
// question of the same subject that the paper doesn't have yet.
function compactRow(q, L, img) {
  const sec = ed.exam.sections.find(s => s.key === q.section_key);
  const body = h('div', { class: 'edr-body' });
  setMath(body, (q.body || '').replace(/\s+/g, ' ').slice(0, 260) || '(প্রশ্ন নেই)');
  const open = () => { q._open = true; renderQuestionsNow(); setTimeout(() => $(`#edq-${q.id}`)?.scrollIntoView({ block: 'nearest' }), 0); };
  const swap = h('button', { class: 'btn ghost small', title: 'ব্যাংক থেকে আরেকটি প্রশ্ন', onclick: async ev => {
    ev.stopPropagation(); swap.disabled = true;
    try { await swapQuestion(q); } catch (e) { toast(errText(e), 'bad'); }
    swap.disabled = false;
  } }, icon('rotate'), h('span', {}, 'বদলান'));
  return h('div', { class: `edr${q._keep === false ? ' dropped' : ''}`, id: `edq-${q.id}`, role: 'button', tabindex: 0, onclick: open,
    onkeydown: ev => { if (ev.key === 'Enter') open(); } },
    h('span', { class: 'edr-n' }, bnNum(q.number)),
    h('div', { class: 'edr-main' },
      h('div', { class: 'edr-meta small muted' }, sec?.name_bn || sec?.name || '', q.saved ? '' : ' · সেভ হয়নি', img ? ' · ছবি' : '',
        q.origin === 'ai' ? ' · AI' : q.origin === 'bank' ? ' · ব্যাংক' : ''),
      body),
    h('span', { class: `edr-key${q.correct == null && q.qtype !== 'written' ? ' none' : ''}` }, q.qtype === 'written' ? 'লিখিত' : q.correct == null ? '?' : L[q.correct]),
    q.qtype === 'written' ? null : swap);
}

async function swapQuestion(q) {
  const sec = ed.exam.sections.find(s => s.key === q.section_key) || {};
  const subj = subjOf(sec);
  if (!subj) { toast('এই বিভাগের জন্য ব্যাংকে প্রশ্ন নেই।', 'bad'); return; }
  const used = new Set(ed.qs.map(x => (x.body || '').trim()));
  const pool = (await bankQuestions()).filter(b => b.s === subj && !used.has(b.q.trim()));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  let pick = pool[0];
  if (ed.exam.option_labels === 'en' && subj !== 'eng') pick = (await inEnglish(pool.slice(0, 12))).find(b => b.en);
  if (!pick) { toast('ব্যাংকে এই বিষয়ের আর নতুন প্রশ্ন নেই।', 'bad'); return; }
  Object.assign(q, { body: pick.q, options: fit(pick.o), correct: Number.isInteger(pick.a) ? pick.a : null, explanation: pick.x || '', origin: 'bank', source: null,
    image_url: pick.img || null, body_as_image: false, _blob: pick.svg ? await svgToPng(pick.svg) : null, warnings: [], _faults: null, saved: false });
  q._preview = q._blob ? URL.createObjectURL(q._blob) : null;
  track('lab:swap');
  $('#saveall')?.classList.add('pulse');
  renderCounts(); renderQuestionsNow();
}

// Go back to the drawing after another picture was put in its place. A cut of the page is never offered.
function figButtons(q) {
  const f = q._figs;
  if (!f?.drawn || q._blob === f.drawn || isDrawn(q)) return [];
  return [h('button', { class: 'more-item', onclick: () => { q._blob = f.drawn; q._preview = URL.createObjectURL(f.drawn); q._userPic = false; q.body_as_image = false; q.saved = false; renderQuestions(); } }, 'আঁকা চিত্রটি দিন')];
}

// The examiner shows where the figure is on the page; it is then redrawn and checked. The cut itself is never shown.
function cropDialog(q) {
  let pageIdx = 0;
  const back = h('div', { class: 'modal-back' });
  const sel = h('div', { class: 'cropsel hidden' });
  const wrap = h('div', { class: 'cropwrap' });
  const pick = h('select', { style: 'width:auto', onchange: ev => { pageIdx = Number(ev.target.value); show(); } },
    ...ed.pages.map((p, i) => h('option', { value: i }, p.name)));
  let box = null, start = null;
  const show = () => {
    wrap.innerHTML = '';
    const c = ed.pages[pageIdx].canvas;
    const view = document.createElement('canvas');
    view.width = c.width; view.height = c.height;
    view.getContext('2d').drawImage(c, 0, 0);
    wrap.append(view, sel);
    sel.classList.add('hidden'); box = null;
  };
  const toPage = ev => {
    const cv = wrap.querySelector('canvas'); const r = cv.getBoundingClientRect();
    return { x: (ev.clientX - r.left) * cv.width / r.width, y: (ev.clientY - r.top) * cv.height / r.height, sx: ev.clientX - r.left, sy: ev.clientY - r.top };
  };
  wrap.addEventListener('pointerdown', ev => { start = toPage(ev); wrap.setPointerCapture(ev.pointerId); });
  wrap.addEventListener('pointermove', ev => {
    if (!start) return;
    const p = toPage(ev);
    Object.assign(sel.style, { left: `${Math.min(start.sx, p.sx)}px`, top: `${Math.min(start.sy, p.sy)}px`, width: `${Math.abs(p.sx - start.sx)}px`, height: `${Math.abs(p.sy - start.sy)}px` });
    sel.classList.remove('hidden');
    box = { x0: Math.min(start.x, p.x), y0: Math.min(start.y, p.y), x1: Math.max(start.x, p.x), y1: Math.max(start.y, p.y) };
  });
  wrap.addEventListener('pointerup', () => { start = null; });
  back.append(h('div', { class: 'modal wide' },
    h('h3', {}, `প্রশ্ন ${bnNum(q.number)}-এর চিত্র`),
    h('p', { class: 'small muted' }, 'শুধু চিত্রটির চারপাশে টেনে বাক্স আঁকুন।'),
    pick, h('div', { style: 'margin-top:10px;max-height:65vh;overflow:auto' }, wrap),
    h('div', { class: 'actions' },
      h('button', { class: 'btn ghost', onclick: () => back.remove() }, 'বাতিল'),
      h('button', { class: 'btn', onclick: async () => {
        if (!box || box.x1 - box.x0 < 10) return toast('আগে চিত্রের চারপাশে টেনে বাক্স আঁকুন।', 'bad');
        const r = await loadReader();
        const cut = await r.cropToBlob(ed.pages[pageIdx].canvas, box, 4);
        back.remove();
        q._figs = { ...(q._figs || {}), paper: cut }; q._busy = true; renderQuestions();
        try {
          const png = await drawFigure(cut, q.body, ed.exam.id);
          q.warnings = (q.warnings || []).filter(w => w !== 'figure not redrawn' && w !== 'mentions a figure, none found');
          if (png) { q._figs.drawn = png; q._blob = png; q._preview = URL.createObjectURL(png); q._userPic = false; q.saved = false; }
          else { q.warnings.push('figure not redrawn'); toast('আঁকা চিত্রটি মূলের সাথে মেলেনি। আবার চেষ্টা করুন।', 'bad'); }
        } catch (err) { toast(errText(err), 'bad'); }
        q._busy = false; renderQuestions();
      } }, 'আঁকুন'))));
  document.body.append(back);
  show();
}

async function saveAll() {
  const btn = $('#saveall');
  const nums = ed.qs.map(q => q.number);
  if (nums.some(n => !Number.isInteger(n) || n < 1)) return toast('সব প্রশ্নে ১ বা তার বেশি নম্বর দিন।', 'bad');
  const dup = nums.find((n, i) => nums.indexOf(n) !== i);
  if (dup) return toast(`${bnNum(dup)} নম্বর দুইবার আছে।`, 'bad');
  btn.disabled = true; setLabel(btn, 'সেভ হচ্ছে…');
  try {
    const examId = ed.exam.id;
    // pictures
    for (const q of ed.qs) {
      if (!q._blob) continue;
      const kind = q._blob === q._figs?.drawn ? 'tikz-' : q._userPic ? 'pic-' : '';
      const path = `${examId}/${q.id}-${kind}${Date.now()}.png`;
      const { error } = await sb.storage.from(BUCKET).upload(path, q._blob, { contentType: q._blob.type || 'image/png' });
      if (error) throw error;
      q.image_url = sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
      q._blob = null; q._userPic = false;
    }
    // options that are pictures: each picture is saved and the option becomes [fig:link]
    for (const q of ed.qs) {
      if (!q._optFigs) continue;
      for (const [k, b] of q._optFigs.entries()) {
        if (!b) continue;
        const path = `${examId}/${q.id}-opt${k}-${Date.now()}.png`;
        const { error } = await sb.storage.from(BUCKET).upload(path, b, { contentType: b.type || 'image/png' });
        if (error) throw error;
        q.options[k] = `[fig:${sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl}]`;
      }
      q._optFigs = null; q._optPreview = null;
    }
    if (ed.deleted.size) {
      const { error } = await sb.from('ex_questions').delete().in('id', [...ed.deleted]);
      if (error) throw error;
      ed.deleted.clear();
    }
    const rows = ed.qs.map(q => ({ id: q.id, exam_id: examId, number: q.number, section_key: q.section_key, body: q.body || '',
      options: fit(q.options), image_url: q.image_url, body_as_image: !!q.body_as_image && !!q.image_url, origin: q.origin || 'own', source: q.source || null, qtype: q.qtype || 'mcq', marks: q.qtype === 'written' ? q.marks || 1 : null }));
    if (rows.length) {
      let { error } = await sb.from('ex_questions').upsert(rows, { onConflict: 'id' });
      // a database without the newest updates has no origin, source, qtype and marks columns yet: save the rest rather than lose the work
      if (error && /origin|source|qtype|marks/.test(rawError(error)) && /column/i.test(rawError(error)) && !rows.some(r => r.qtype === 'written')) {
        ({ error } = await sb.from('ex_questions').upsert(rows.map(({ origin, source, qtype, marks, ...x }) => x), { onConflict: 'id' }));
      }
      if (error) throw error;
    }
    const keyRows = ed.qs.filter(q => q.correct != null || (q.qtype === 'written' && (q.explanation || '').trim())).map(q => ({ question_id: q.id, correct: q.qtype === 'written' ? null : q.correct, explanation: q.explanation || null }));
    if (keyRows.length) {
      const { error } = await sb.from('ex_keys').upsert(keyRows, { onConflict: 'question_id' });
      if (error) throw error;
    }
    const noKey = ed.qs.filter(q => q.correct == null && !(q.qtype === 'written' && (q.explanation || '').trim()) && !q.isNew).map(q => q.id);
    if (noKey.length) { const { error } = await sb.from('ex_keys').delete().in('question_id', noKey); if (error) throw error; }
    ed.qs.forEach(q => { q.saved = true; q.isNew = false; });
    if (ed.finished) await rescore();
    toast('সেভ হয়েছে', 'good');
  } catch (err) {
    toast('সেভ হয়নি: ' + errText(err), 'bad');
  } finally {
    btn.disabled = false; setLabel(btn, 'সেভ করুন');
    renderQuestions(); renderCounts();
  }
}

async function rescore() {
  const { data, error } = await sb.rpc('ex_rescore_exam', { p_exam: ed.exam.id });
  if (error) toast(errText(error), 'bad'); else if (data) toast(`${bnNum(data)}টি উত্তরপত্রের নম্বর আবার হিসাব হয়েছে।`, 'good');
}

// ---------------------------------------------------------------- negative marking
// "1 wrong = 25%" means a wrong answer cuts a quarter of a right answer's marks.
const NEG_PRESETS = [
  { v: 0, label: 'নম্বর কাটা নেই' },
  { v: 0.2, label: '২০%' },
  { v: 0.25, label: '২৫%' },
  { v: 1 / 3, label: '৩৩%' },
  { v: 0.5, label: '৫০%' },
  { v: 1, label: '১০০%' },
];
function negField(getRight, initialWrong) {
  const sel = h('select', {});
  const num = h('input', { type: 'number', step: '0.01', min: 0 });
  const note = h('div', { class: 'small muted' });
  for (const p of NEG_PRESETS) sel.append(h('option', { value: String(p.v) }, p.label));
  sel.append(h('option', { value: 'custom' }, 'নিজে লিখুন'));
  const round = x => Math.round(x * 10000) / 10000;
  const refresh = () => {
    const right = getRight() || 0;
    if (sel.value !== 'custom') num.value = String(round(Number(sel.value) * right));
    num.disabled = sel.value !== 'custom';
    const w = Number(num.value) || 0;
    const pct = right ? Math.round((w / right) * 1000) / 10 : 0;
    note.textContent = w > 0 ? `প্রতি ভুলে ${bnNum(fmtMarks(w))} কাটবে (${bnNum(pct)}%)` : '';
  };
  const set = w => {
    const right = getRight() || 0;
    const match = NEG_PRESETS.find(p => Math.abs(round(p.v * right) - Number(w)) < 0.00051);
    sel.value = match ? String(match.v) : 'custom';
    num.value = String(Number(w) || 0);
    refresh();
  };
  sel.addEventListener('change', refresh);
  num.addEventListener('input', refresh);
  set(initialWrong);
  return {
    el: h('div', { class: 'neg-field' }, h('label', { class: 'field' }, h('span', {}, 'নেগেটিভ মার্কিং'), h('div', { class: 'row' }, sel, num)), note),
    value: () => Math.max(0, Number(num.value) || 0),
    set, refresh,
  };
}

// ---------------------------------------------------------------- subjects
function subjectEditor(exam) {
  const groupNeed = Number((exam.pick_groups || {}).opt || 1);
  const rows = h('div', { class: 'subj-rows' });
  const pickN = h('input', { type: 'number', min: 1, value: groupNeed, style: 'width:80px' });
  const add = s => {
    const row = h('div', { class: 'subj-row', dataset: { key: s.key || '' } },
      h('input', { type: 'text', value: s.name_bn || '', placeholder: 'নাম (বাংলা)', class: 'nm-bn' }),
      h('input', { type: 'text', value: s.name || '', placeholder: 'Name (English)', class: 'nm-en' }),
      h('input', { type: 'number', min: 0, value: s.count ?? 10, class: 'cnt', title: 'প্রশ্নসংখ্যা' }),
      h('label', { class: 'small', title: 'ঐচ্ছিক বিষয়' },
        h('input', { type: 'checkbox', class: 'opt', checked: !!s.group }), ' ঐচ্ছিক'),
      h('button', { class: 'btn ghost small', onclick: () => row.remove() }, '✕'));
    rows.append(row);
  };
  (exam.sections || []).forEach(add);
  const slug = t => (t || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30);
  return {
    el: h('div', {}, rows,
      h('div', { class: 'row', style: 'align-items:center;margin-top:8px' },
        h('button', { class: 'btn ghost small', style: 'flex:0 0 auto', onclick: () => add({ name: '', name_bn: '', count: 10, group: null }) }, '+ বিষয়'),
        h('label', { class: 'small', style: 'display:flex;gap:6px;align-items:center;flex:0 0 auto' }, 'ঐচ্ছিক থেকে', pickN, 'টি বাছবে'))),
    read() {
      const used = new Set();
      const sections = [];
      for (const r of rows.children) {
        const name = r.querySelector('.nm-en').value.trim(), name_bn = r.querySelector('.nm-bn').value.trim();
        if (!name && !name_bn) continue;
        let key = r.dataset.key || slug(name) || 'subj';
        while (used.has(key)) key += '_2';
        used.add(key);
        sections.push({ key, name: name || name_bn, name_bn: name_bn || null, count: Math.max(0, Number(r.querySelector('.cnt').value) || 0),
          group: r.querySelector('.opt').checked ? 'opt' : null });
      }
      if (!sections.length) return { error: 'অন্তত একটি বিষয় দিন।' };
      const opts = sections.filter(x => x.group).length;
      const need = Math.max(1, Number(pickN.value) || 1);
      if (opts && need > opts) return { error: `${bnNum(opts)}টি ঐচ্ছিক থেকে ${bnNum(need)}টি বাছা যায় না।` };
      return { sections, pick_groups: opts ? { opt: need } : {} };
    },
  };
}

// ---------------------------------------------------------------- results
window.addEventListener('beforeunload', ev => { if (ed.qs.some(q => !q.saved)) { ev.preventDefault(); ev.returnValue = ''; } });

main().catch(pageFailed);
