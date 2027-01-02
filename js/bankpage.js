// The question bank page (owner and admins): fill the bank from past papers.
//
// 1. A paper is a "set": university, unit, year and where it came from. Nothing is saved without a source.
// 2. Its questions come in three ways: photos or PDFs read by the AI and OCR, a file or pasted text, or by hand.
// 3. They are reviewed here, then saved in one go. A set can stay hidden from students until it is checked.
import { sb, configured, $, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox, toast, errText, isAdmin,
  bnNum, qparam, ask, sheet, moreMenu, etaClock, labelsFor, fit, setLabel, pageFailed } from './common.js';
import { SUBJECTS, SUBJECT_ORDER, CHAPTERS, UNIS, LEVELS } from './syllabus.js';
import { setMath, hasMath } from './math.js';
import { callHelper, drawFigure, svgToPng } from './aihelper.js';
import { svgUrl } from './bank.js';

const app = $('#app');
const BUCKET = 'exam-images';
const L = labelsFor('bn');
const st = { set: null, isNew: true, qs: [], pages: [], filter: 'all', dirty: false };
let reader = null;
const loadReader = async () => (reader ||= await import('./reader.js'));

async function main() {
  if (!configured) { renderTopbar(null, null); app.innerHTML = ''; app.append(notConfiguredBox()); return; }
  const user = await getUser();
  const profile = await getProfile(user);
  renderTopbar(user, profile);
  app.innerHTML = '';
  if (!user) {
    app.append(h('div', { class: 'card center' }, h('h2', {}, 'প্রশ্নব্যাংক'), h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যান')));
    return;
  }
  if (!isAdmin(profile)) { app.append(h('div', { class: 'card warn' }, 'এই পাতা প্রতিষ্ঠাতা ও অ্যাডমিনের জন্য।')); return; }
  const id = qparam('set');
  if (id) await openSet(id); else await listSets();
}

// ---------------------------------------------------------------- list
async function listSets() {
  const { data: sets, error } = await sb.from('ex_bank_sets').select('*, ex_bank_questions(count)').order('created_at', { ascending: false });
  app.innerHTML = '';
  if (error) {
    app.append(h('div', { class: 'card warn' }, /ex_bank_sets/.test(error.message || '') ? 'ডেটাবেসে প্রশ্নব্যাংকের টেবিল নেই। supabase/update-9.sql চালান।' : errText(error)));
    return;
  }
  const count = s => s.ex_bank_questions?.[0]?.count ?? 0;
  const file = h('input', { type: 'file', accept: '.json,.txt,application/json,text/plain', multiple: true, class: 'hidden', onchange: async () => {
    const files = [...file.files]; file.value = '';
    await importSets(await Promise.all(files.map(f => f.text())));
  } });
  let uni = '';
  const list = h('div', { class: 'list' });
  const fillNote = h('div', { class: 'card notice fill-note hidden' });
  const paint = () => {
    const show = sets.filter(s => !uni || s.uni === uni);
    list.replaceChildren(...(show.length ? show.map(row) : [h('div', { class: 'empty' }, h('p', {}, 'এখনো কোনো প্রশ্নপত্র নেই।'))]));
  };
  const row = s => h('div', { class: 'card admin-exam' },
    h('a', { class: 't', href: `bank.html?set=${s.id}` }, h('b', {}, s.label), ' ',
      s.origin === 'ai' ? h('span', { class: 'badge ai' }, 'Disha AI') : null, s.live ? null : h('span', { class: 'badge warn' }, 'লুকানো'), s.pattern?.hide ? h('span', { class: 'badge gray' }, 'অসম্পূর্ণ') : null,
      h('div', { class: 'small muted' }, `${UNIS[s.uni]?.short || s.uni} · ${bnNum(count(s))}টি প্রশ্ন`)),
    h('a', { class: 'btn small', href: `bank.html?set=${s.id}` }, 'খুলুন'),
    moreMenu([
      h('button', { class: 'more-item', onclick: async () => {
        const { error: e } = await sb.from('ex_bank_sets').update({ live: !s.live }).eq('id', s.id);
        if (e) return toast(errText(e), 'bad'); s.live = !s.live; paint();
      } }, s.live ? 'শিক্ষার্থীদের থেকে লুকান' : 'শিক্ষার্থীদের দেখান'),
      h('button', { class: 'more-item danger', onclick: async () => {
        if (!await ask('প্রশ্নপত্রটি মুছবেন?', `“${s.label}” আর এর ${bnNum(count(s))}টি প্রশ্ন মুছে যাবে।`, 'মুছে দিন', { danger: true })) return;
        const { error: e } = await sb.from('ex_bank_sets').delete().eq('id', s.id);
        if (e) return toast(errText(e), 'bad'); sets.splice(sets.indexOf(s), 1); paint();
      } }, 'মুছে দিন')]));

  const have = new Set(sets.map(s => s.id));
  // question sets that came with the site, not in the database yet
  const site = await fetch('bank/import/index.json').then(r => (r.ok ? r.json() : [])).catch(() => []);
  const missing = site.filter(s => !have.has(s.id));
  // sets the site now has in a fuller version (more questions than the copy in the database)
  const fuller = site.filter(s => { const d = sets.find(x => x.id === s.id); return d && s.count > count(d); });
  // sets whose real-exam rule (marks, time, subjects to pick) changed on the site; only the rule is updated, the questions stay
  const canon = o => (o ? JSON.stringify(o, Object.keys(o).sort()) : '');
  const ruled = site.filter(s => { const d = sets.find(x => x.id === s.id); return d && s.pattern && !fuller.includes(s) && canon(s.pattern) !== canon(d.pattern); });
  const total = sets.reduce((n, s) => n + count(s), 0);
  const tabs = h('div', { class: 'tabs' }, ...[['', 'সব'], ...Object.entries(UNIS).map(([k, u]) => [k, u.short])].map(([k, t]) =>
    h('button', { class: `tab${k === uni ? ' on' : ''}`, onclick: ev => { uni = k; tabs.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b === ev.currentTarget)); paint(); } }, t)));
  app.append(h('div', { class: 'page-head' }, h('div', { class: 'grow' }, h('h1', {}, 'প্রশ্নব্যাংক'), h('span', { class: 'small muted' }, `${bnNum(sets.length)}টি প্রশ্নপত্র · ${bnNum(total)}টি প্রশ্ন`)),
    h('a', { class: 'btn', href: 'bank.html?set=new' }, '+ প্রশ্নপত্র'),
    moreMenu([h('button', { class: 'more-item', onclick: () => file.click() }, 'ফাইল থেকে আনুন (JSON/TXT)'),
      missing.length ? h('button', { class: 'more-item', onclick: () => bringOld(missing) }, `সাইটের ${bnNum(missing.length)}টি প্রশ্নপত্র আনুন`) : null])),
  missing.length ? h('div', { class: 'card notice bring' }, h('span', { class: 'grow' }, `${bnNum(missing.length)}টি তৈরি প্রশ্নপত্র (${bnNum(missing.reduce((n, s) => n + s.count, 0))}টি প্রশ্ন) যোগ করা যাবে।`), h('button', { class: 'btn', onclick: ev => bringOld(missing, ev.currentTarget) }, 'সব আনুন')) : '',
  fuller.length ? h('div', { class: 'card notice bring' }, h('span', { class: 'grow' }, `${fuller.map(s => s.label).join(', ')}: পূর্ণ প্রশ্নপত্র এসেছে (${fuller.map(s => bnNum(s.count)).join(', ')}টি প্রশ্ন)।`),
    h('button', { class: 'btn', onclick: async ev => {
      if (!await ask('পূর্ণ প্রশ্নপত্র দিয়ে বদলাবেন?', `${fuller.map(s => `${s.label}: ${bnNum(count(sets.find(x => x.id === s.id)))} থেকে ${bnNum(s.count)}টি প্রশ্ন`).join('; ')}। আগের প্রশ্নগুলো বদলে যাবে।`, 'বদলে দিন')) return;
      bringOld(fuller, ev.currentTarget);
    } }, 'হালনাগাদ করুন')) : '',
  ruled.length ? h('div', { class: 'card notice bring' }, h('span', { class: 'grow' }, `${ruled.map(s => s.label).join(', ')}: আসল পরীক্ষার নিয়ম (নম্বর, সময়, বিষয় বাছাই) এসেছে। প্রশ্ন বদলাবে না।`),
    h('button', { class: 'btn', onclick: async ev => {
      ev.currentTarget.disabled = true;
      for (const s of ruled) { const { error: e } = await sb.from('ex_bank_sets').update({ pattern: s.pattern }).eq('id', s.id); if (e) { toast(errText(e), 'bad'); return; } }
      toast('নিয়ম ঠিক হয়েছে'); location.reload();
    } }, 'নিয়ম ঠিক করুন')) : '',
  fillNote, file, tabs, list);
  paint();
  // explanations and twins that Disha AI is still writing, and answers it could not match with the key
  sb.rpc('ex_fill_status').then(({ data: f }) => {
    if (!f) return;
    const flags = f.flags || [];
    if (!f.left && !f.twins && !flags.length) return;
    fillNote.replaceChildren(
      f.left || f.twins ? h('div', { class: 'small' }, `Disha AI ব্যাখ্যা লিখছে: ${bnNum(f.left)}টি প্রশ্ন বাকি` + (f.twins ? ` · ${bnNum(f.twins)}টি প্রশ্নপত্রের অন্য ভাষার ভার্সন তৈরি হচ্ছে` : '')) : null,
      flags.length ? h('details', {}, h('summary', { class: 'small' }, `${bnNum(flags.length)}টি প্রশ্নে উত্তর মেলেনি বা চিত্র লাগবে, দেখে নিন`),
        ...flags.map(x => h('a', { class: 'small block', href: `bank.html?set=${x.set}` }, `${x.set} · ${bnNum(x.n)} · ${x.note || ''}`))) : null);
    fillNote.classList.remove('hidden');
  });
}

async function bringOld(missing, btn) {
  if (btn) btn.disabled = true;
  let n = 0;
  try {
    for (const [i, s] of missing.entries()) {
      if (btn) setLabel(btn, `${bnNum(i + 1)}/${bnNum(missing.length)}`);
      const p = await fetch(`bank/import/${s.file}`).then(r => { if (!r.ok) throw new Error(`ফাইল পাওয়া যায়নি: ${s.file}`); return r.json(); });
      const { data, error } = await sb.rpc('ex_bank_import', { p });
      if (error) throw error; n += data.questions;
    }
    toast(`${bnNum(n)}টি প্রশ্ন যোগ হয়েছে।`, 'good');
  } catch (e) { toast(errText(e), 'bad'); }
  await listSets();
}

// Files with whole sets, saved straight to the bank.
async function importSets(texts) {
  let ok = 0, n = 0;
  try {
    const papers = texts.flatMap(parseBankFile);
    if (papers.some(p => !p.set)) throw new Error('ফাইলে কোন প্রশ্নপত্র তা লেখা নেই। প্রশ্নপত্র খুলে সেখানে ফাইলটি দিন।');
    const { data: same } = await sb.from('ex_bank_sets').select('id, label').in('id', papers.map(p => p.set.id));
    if (same?.length && !await ask('আগের প্রশ্ন বদলে যাবে', `${same.map(s => s.label).join(', ')} আগে থেকেই আছে। ফাইলের প্রশ্ন দিয়ে বদলে দেবেন?`, 'বদলে দিন', { danger: true })) return;
    for (const p of papers) {
      const { data, error } = await sb.rpc('ex_bank_import', { p });
      if (error) throw error;
      ok++; n += data.questions;
    }
    toast(`${bnNum(ok)}টি প্রশ্নপত্র, ${bnNum(n)}টি প্রশ্ন যোগ হয়েছে।`, 'good');
  } catch (e) { toast(errText(e), 'bad'); }
  await listSets();
}

// ---------------------------------------------------------------- files
// Three shapes are read:
//  - JSON as ex_bank_import takes it: { set: {...}, questions: [{subject, chapter, body, options, answer, explanation}] }, or a list of these
//  - JSON as in bank/bank.json: { sets: [...], questions: [{set, s, ch, q, o, a, x}] }
//  - text lines: subject|chapter|question|ক|খ|গ|ঘ|answer 1-4|solution, with an optional "@set|id|uni|unit|label|year|source" line first
const ANSWER = { 'ক': 0, 'খ': 1, 'গ': 2, 'ঘ': 3, 'ঙ': 4, a: 0, b: 1, c: 2, d: 3, e: 4 };
function answerOf(v, base = 0) {
  if (v == null || v === '') return null;
  const t = String(v).trim().toLowerCase();
  if (t in ANSWER) return ANSWER[t];
  const n = Number(t) - base;
  return Number.isInteger(n) && n >= 0 && n <= 4 ? n : null;
}
function cleanQ(q) {
  const options = (q.options || q.o || []).map(o => String(o ?? ''));
  if (q.qtype === 'written') return { ...cleanQ({ ...q, qtype: 'mcq' }), qtype: 'written', marks: Number(q.marks) || null, options: [], answer: null };
  return { subject: q.subject || q.s || '', chapter: q.chapter || q.ch || null, level: q.level || null, body: String(q.body ?? q.q ?? ''),
    options: fit(options), answer: answerOf(q.answer ?? q.a), explanation: q.explanation || q.x || null,
    figure_tikz: q.figure_tikz || null, figure_svg: q.figure_svg || null, image_url: q.image_url || null, source: q.source || null };
}
function splitLine(line) {   // "|" inside $...$ is math, not a separator
  const out = []; let cur = '', math = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '\\' && line[i + 1] === '$') { cur += '\\$'; i++; continue; }
    if (c === '$') math = !math;
    if (c === '|' && !math) { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  return [...out, cur.trim()];
}
export function parseBankFile(text) {
  const t = text.replace(/^\ufeff/, '').trim();
  if (/^[[{]/.test(t)) {
    let j;
    try { j = JSON.parse(t); } catch (e) { throw new Error('JSON ফাইলটিতে ভুল আছে: ' + e.message); }
    if (j.sets) {
      return j.sets.map(s => ({ set: { id: s.id, uni: s.uni, unit: s.unit, year: s.year, label: s.label, source: s.source || s.src, origin: s.origin || 'past', live: s.live ?? true, ...(s.pattern ? { pattern: s.pattern } : {}) },
        questions: j.questions.filter(q => (q.set ?? q.set_id) === s.id).map(cleanQ) }));
    }
    const list = Array.isArray(j) ? (j[0]?.questions ? j : [{ questions: j }]) : [j];
    return list.map(p => ({ set: p.set || null, ...(p.replace === false ? { replace: false } : {}), questions: (p.questions || []).map(cleanQ) }));
  }
  const out = []; let cur = null;
  t.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    if (line.startsWith('@set|')) {
      const [, id, uni, unit, label, year, source] = line.split('|');
      out.push(cur = { set: { id, uni, unit, label, year: Number(year) || null, source, origin: 'past', live: true }, questions: [] });
      return;
    }
    if (!cur) out.push(cur = { set: null, questions: [] });
    const p = splitLine(line);
    if (p.length < 8) throw new Error(`${bnNum(i + 1)} নম্বর লাইনে ${bnNum(p.length)}টি অংশ আছে, ৮টি লাগবে।`);
    cur.questions.push(cleanQ({ subject: p[0], chapter: p[1], body: p[2], options: p.slice(3, 7), answer: answerOf(p[7], 1), explanation: p[8] || null }));
  });
  if (!out.length) throw new Error('ফাইলে কোনো প্রশ্ন নেই।');
  return out;
}

// ---------------------------------------------------------------- one set
const toQ = q => ({ key: crypto.randomUUID(), keep: true, ...q, options: [...q.options] });

async function openSet(id) {
  st.isNew = id === 'new';
  if (st.isNew) st.set = { id: '', uni: 'jnu', unit: 'A', year: new Date().getFullYear(), label: '', source: '', origin: 'past', live: true };
  else {
    const [{ data: set, error }, { data: qs, error: e2 }] = await Promise.all([
      sb.from('ex_bank_sets').select('*').eq('id', id).maybeSingle(),
      sb.from('ex_bank_questions').select('*').eq('set_id', id).order('number').range(0, 999)]);
    if (error || e2 || !set) { app.append(h('div', { class: 'card warn' }, error || e2 ? errText(error || e2) : 'প্রশ্নপত্রটি পাওয়া যায়নি।')); return; }
    st.set = set; st.qs = qs.map(toQ);
  }
  renderSet();
}

function field(label, el) { return h('label', { class: 'field' }, h('span', {}, label), el); }

function renderSet() {
  const s = st.set;
  app.innerHTML = '';
  const touch = () => { st.dirty = true; $('#banksave')?.classList.add('pulse'); };
  const bind = (key, attrs, num) => h('input', { ...attrs, value: s[key] ?? '', oninput: ev => { s[key] = num ? Number(ev.target.value) || null : ev.target.value; touch(); } });
  const uni = h('select', { onchange: ev => { s.uni = ev.target.value; touch(); } }, ...Object.entries(UNIS).map(([k, u]) => h('option', { value: k, selected: k === s.uni }, u.name)));
  const info = h('details', { class: 'card', open: st.isNew },
    h('summary', {}, h('b', {}, 'প্রশ্নপত্রের তথ্য')),
    h('div', { class: 'form-grid' }, field('বিশ্ববিদ্যালয়', uni), field('ইউনিট', bind('unit', { type: 'text' })), field('সাল', bind('year', { type: 'number', min: 1980, max: 2100 }, true)),
      field('নাম', bind('label', { type: 'text', placeholder: 'যেমন: জবি A ইউনিট ২০২৫-২৬' })),
      h('div', { class: 'wide' }, field('উৎস (বই ও পাতা, বা লিংক)', bind('source', { type: 'text' }))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.live, onchange: ev => { s.live = ev.target.checked; touch(); } }), 'শিক্ষার্থীরা দেখতে পাবে')));

  app.append(h('a', { class: 'backlink', href: 'bank.html' }, '← প্রশ্নব্যাংক'),
    h('div', { class: 'page-head' }, h('div', { class: 'grow' }, h('h1', {}, st.isNew ? 'নতুন প্রশ্নপত্র' : s.label))),
    info, addCard(touch), h('div', { id: 'bankbar' }), h('div', { id: 'banklist' }));
  renderBar(); renderList();
}

// ---------------------------------------------------------------- adding questions
const SECS = SUBJECT_ORDER.map(k => ({ key: k, name: SUBJECTS[k], name_bn: SUBJECTS[k] }));

function addCard(touch) {
  const picked = [];
  const files = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, class: 'hidden', onchange: () => { picked.push(...files.files); files.value = ''; paint(); } });
  const names = h('div', { class: 'filechips' });
  const read = h('button', { class: 'btn', onclick: () => run(picked.splice(0)) });
  const paint = () => {
    names.replaceChildren(...picked.map((f, i) => h('span', { class: 'filechip' }, f.name, h('button', { 'aria-label': 'সরান', onclick: () => { picked.splice(i, 1); paint(); } }, '✕'))));
    read.classList.toggle('hidden', !picked.length); setLabel(read, `${bnNum(picked.length)}টি ফাইল পড়ুন`);
  };
  const fill = h('div', {}), eta = h('div', { class: 'eta' }), logEl = h('div', { class: 'small muted' });
  const prog = h('div', { class: 'hidden' }, h('div', { class: 'barrow' }, h('div', { class: 'bar' }, fill), eta), logEl);

  async function run(list) {
    if (!list.length) return;
    paint(); read.disabled = true; prog.classList.remove('hidden');
    const clock = etaClock(eta);
    const log = (m, p) => { if (m) logEl.textContent = m; if (p != null) { fill.style.width = `${Math.round(p * 100)}%`; clock.update(p); } };
    try {
      const { autoRead } = await import('./autoread.js');
      // the reader works on an exam-like object; "bank" tells the AI function to check for an admin instead of an exam
      const ed = { exam: { id: 'bank', sections: SECS, option_labels: 'bn' }, qs: [], pages: [], deleted: new Set() };
      const res = await autoRead({ ed, files: list, replaceAll: false, log, loadReader, refresh: () => {}, labels: L, steps: { set() {}, pages() {} } });
      const added = [];
      for (const q of res.added) {
        added.push(toQ({ subject: q.section_key, chapter: null, level: null, body: q.body, options: q.options, answer: q.correct, explanation: q.explanation || null,
          figure_svg: q._figs?.drawn?.svg || null, figure_tikz: q._figs?.drawn?.tikz || null, image_url: null, source: null,
          warn: q.warnings.filter(w => w !== 'no answer'), paper: q._figs?.paper && !q._figs.drawn ? q._figs.paper : null, optFigs: q._optFigs }));
      }
      st.qs.push(...added); touch(); renderBar(); renderList();
      logEl.textContent = `${bnNum(added.length)}টি প্রশ্ন পড়া হয়েছে। ${res.notes.join(' ')}`;
      await tagChapters(added, log);
    } catch (e) { logEl.textContent = errText(e); toast(errText(e), 'bad'); }
    finally { clock.stop(); fill.style.width = '100%'; read.disabled = false; renderBar(); renderList(); }
  }

  const textFile = h('input', { type: 'file', accept: '.json,.txt,application/json,text/plain', class: 'hidden', onchange: async () => { const f = textFile.files[0]; textFile.value = ''; if (f) addText(await f.text()); } });
  const addText = text => {
    try {
      const parts = parseBankFile(text);
      const qs = parts.flatMap(p => p.questions);
      if (st.isNew && parts.length === 1 && parts[0].set) Object.assign(st.set, parts[0].set, { id: '' });
      st.qs.push(...qs.map(toQ)); st.dirty = true; renderSet();
      toast(`${bnNum(qs.length)}টি প্রশ্ন যোগ হয়েছে।`, 'good');
      return true;
    } catch (e) { toast(errText(e), 'bad'); return false; }
  };
  const paste = () => {
    const ta = h('textarea', { rows: 9, placeholder: 'phy|p1-3|প্রশ্ন|ক|খ|গ|ঘ|2|সমাধান' });
    const close = sheet(h('div', { class: 'stack' }, h('h3', {}, 'লেখা থেকে যোগ করুন'), h('p', { class: 'small muted' }, 'প্রতি লাইনে একটি প্রশ্ন, বা JSON।'), ta,
      h('div', { class: 'actions' }, h('button', { class: 'btn ghost', onclick: () => textFile.click() }, 'ফাইল দিন'),
        h('button', { class: 'btn', onclick: () => { if (addText(ta.value)) close(); } }, 'যোগ করুন'))), { wide: true });
    ta.focus();
  };
  paint();
  return h('div', { class: 'card' }, h('div', { class: 'ways flat' },
    h('button', { class: 'way', onclick: () => files.click() }, 'ছবি / PDF'),
    h('button', { class: 'way', onclick: paste }, 'লেখা / ফাইল'),
    h('button', { class: 'way', onclick: () => { st.qs.push(toQ({ subject: st.qs.at(-1)?.subject || 'phy', chapter: null, body: '', options: ['', '', '', ''], answer: null, explanation: null })); st.filter = 'all'; touch(); renderBar(); renderList(true); } }, 'হাতে লিখুন')),
  files, textFile, names, read, prog);
}

// The AI puts each question into its chapter and marks how hard it is.
async function tagChapters(list, log) {
  const todo = list.filter(q => !q.chapter && q.body.trim());
  const parts = [];
  for (const s of SUBJECT_ORDER) {
    const mine = todo.filter(q => q.subject === s);
    for (let i = 0; i < mine.length; i += 25) parts.push([s, mine.slice(i, i + 25)]);
  }
  let k = 0, failed = 0;
  for (const [s, part] of parts) {
    log?.(`অধ্যায় বসানো হচ্ছে ${bnNum(++k)}/${bnNum(parts.length)}`);
    try {
      const out = await callHelper({ mode: 'tag', exam_id: 'bank', chapters: CHAPTERS[s].map(([code, name]) => ({ code, name })), questions: part.map((q, i) => ({ i, body: q.body, options: q.options })) });
      for (const it of out.items || []) if (part[it.i]) { part[it.i].chapter = it.ch; part[it.i].level = it.level; }
    } catch (e) { failed += part.length; if (!e.retry) { toast(errText(e), 'bad'); break; } }
  }
  log?.(failed ? `${bnNum(failed)}টি প্রশ্নে অধ্যায় বসেনি।` : 'অধ্যায় বসানো হয়েছে।');
}

// ---------------------------------------------------------------- review
const problems = q => [!q.body.trim() && !q.figure_svg && !q.image_url ? 'প্রশ্ন খালি' : '', q.qtype !== 'written' && q.options.some(o => !o.trim()) ? 'অপশন খালি' : '', q.qtype !== 'written' && q.answer == null ? 'উত্তর নেই' : '',
  !q.chapter ? 'অধ্যায় নেই' : '', q.paper ? 'চিত্র মেলেনি' : '', (q.warn || []).some(w => /paper/.test(w)) ? 'কাগজের সাথে মেলান' : ''].filter(Boolean);

function renderBar() {
  const box = $('#bankbar'); if (!box) return;
  const bad = st.qs.filter(q => q.keep && problems(q).length).length;
  const off = st.qs.filter(q => !q.keep).length;
  const chip = (k, t) => h('button', { class: `chip${st.filter === k ? ' on' : ''}`, onclick: () => { st.filter = k; renderBar(); renderList(); } }, t);
  box.replaceChildren(h('div', { class: 'qtools' },
    chip('all', `সব ${bnNum(st.qs.length)}`), bad ? chip('bad', `দেখুন ${bnNum(bad)}`) : null, h('div', { class: 'spacer' }),
    moreMenu([
      h('button', { class: 'more-item', onclick: async () => { toast('অধ্যায় বসানো হচ্ছে…'); await tagChapters(st.qs); touchSave(); renderBar(); renderList(); toast('হয়ে গেছে', 'good'); } }, 'AI দিয়ে অধ্যায় বসান'),
      h('button', { class: 'more-item', onclick: solveMissing }, 'AI দিয়ে উত্তর ও সমাধান লিখুন'),
      off ? h('button', { class: 'more-item danger', onclick: () => { st.qs = st.qs.filter(q => q.keep); touchSave(); renderBar(); renderList(); } }, `টিক ছাড়া ${bnNum(off)}টি বাদ দিন`) : null,
    ], 'আরও'),
    h('button', { class: `btn${st.dirty ? ' pulse' : ''}`, id: 'banksave', onclick: saveSet }, 'সেভ করুন')));
}
const touchSave = () => { st.dirty = true; $('#banksave')?.classList.add('pulse'); };

async function solveMissing() {
  const todo = st.qs.filter(q => q.body.trim() && q.qtype !== 'written' && (q.answer == null || !(q.explanation || '').trim()));
  if (!todo.length) return toast('সব প্রশ্নে উত্তর ও সমাধান আছে।');
  let done = 0;
  try {
    for (let i = 0; i < todo.length; i += 5) {
      toast(`সমাধান ${bnNum(i + 1)}–${bnNum(Math.min(todo.length, i + 5))}/${bnNum(todo.length)}`);
      const part = todo.slice(i, i + 5);
      const out = await callHelper({ mode: 'explain', exam_id: 'bank', sections: SECS.map(s => ({ key: s.key, name: s.name })),
        questions: part.map((q, k) => ({ i: k, body: q.body, options: q.options, correct: q.answer })) });
      for (const it of out.items || []) {
        const q = part[it.i]; if (!q) continue;
        // the paper's own answer stays: this is a record of a past paper
        if (q.answer == null && it.answer != null) q.answer = it.answer;
        if (!(q.explanation || '').trim() && it.explanation) { q.explanation = it.explanation; done++; }
      }
      touchSave(); renderList();
    }
    toast(`${bnNum(done)}টি সমাধান লেখা হয়েছে।`, 'good');
  } catch (e) { toast(errText(e), 'bad'); }
  renderBar();
}

function mathBox(tag, attrs, value, onChange) {
  const prev = h('div', { class: 'mathprev' });
  const show = v => { prev.classList.toggle('hidden', !hasMath(v)); if (hasMath(v)) setMath(prev, v); };
  const el = h(tag, { ...attrs, oninput: ev => { onChange(ev.target.value); show(ev.target.value); } });
  el.value = value || ''; show(value || '');
  return [el, prev];
}

let shown = 40;
function renderList(toEnd = false) {
  const box = $('#banklist'); if (!box) return;
  const list = st.qs.filter(q => st.filter === 'all' || (q.keep && problems(q).length));
  if (toEnd) shown = Math.max(shown, list.length);
  box.replaceChildren(...list.slice(0, shown).map(card),
    list.length > shown ? h('button', { class: 'btn ghost wide', onclick: () => { shown += 40; renderList(); } }, 'আরও দেখান') : '',
    list.length ? '' : h('div', { class: 'empty' }, h('p', {}, 'এখনো প্রশ্ন নেই।')));
  if (toEnd) box.querySelector('.edq:last-of-type')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function card(q) {
  const el = h('div', {});
  const paint = () => {
    const bad = problems(q);
    const note = h('span', { class: 'warnline' }, bad.join(', '));
    const upd = () => { touchSave(); const p = problems(q); note.textContent = p.join(', '); el.classList.toggle('has-warn', p.length > 0); };
    el.className = `edq${bad.length ? ' has-warn' : ''}${q.keep ? '' : ' dropped'}`;
    const chap = h('select', { 'aria-label': 'অধ্যায়', onchange: ev => { q.chapter = ev.target.value || null; upd(); } }, h('option', { value: '' }, 'অধ্যায়…'),
      ...(CHAPTERS[q.subject] || []).map(([c, n]) => h('option', { value: c, selected: c === q.chapter }, n)));
    const pic = h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: () => { if (pic.files[0]) { q.blob = pic.files[0]; q.figure_svg = q.figure_tikz = null; q.image_url = URL.createObjectURL(q.blob); q.paper = null; touchSave(); paint(); } } });
    const src = q.image_url || (q.figure_svg ? svgUrl(q.figure_svg) : null);
    el.replaceChildren(
      h('div', { class: 'edq-head' },
        h('label', { class: 'keep' }, h('input', { type: 'checkbox', checked: q.keep, 'aria-label': 'রাখুন', onchange: ev => { q.keep = ev.target.checked; el.classList.toggle('dropped', !q.keep); touchSave(); renderBar(); } })),
        h('b', {}, bnNum(st.qs.indexOf(q) + 1)),
        h('select', { 'aria-label': 'বিষয়', onchange: ev => { q.subject = ev.target.value; q.chapter = null; touchSave(); paint(); } }, ...SUBJECT_ORDER.map(s => h('option', { value: s, selected: s === q.subject }, SUBJECTS[s]))),
        chap,
        h('select', { 'aria-label': 'লেভেল', onchange: ev => { q.level = ev.target.value || null; touchSave(); } }, h('option', { value: '' }, 'লেভেল…'), ...LEVELS.map(([v, t]) => h('option', { value: v, selected: v === q.level }, t))),
        note),
      ...mathBox('textarea', { rows: 2, placeholder: 'প্রশ্ন (সূত্র $…$ এর মধ্যে)' }, q.body, v => { q.body = v; upd(); }),
      src ? h('div', { class: 'edq-img' }, h('img', { src, alt: '' })) : '',
      q.qtype === 'written' ? h('div', { class: 'lab-row' }, h('span', { class: 'badge' }, 'লিখিত'), h('span', { class: 'small muted' }, 'পূর্ণমান'), h('input', { type: 'number', min: 0.25, step: 0.25, class: 'w-marks', value: q.marks || 10, onchange: ev => { q.marks = Number(ev.target.value) || null; touchSave(); } }))
        : h('div', { class: 'edq-opts' }, ...L.slice(0, Math.max(4, q.options.length)).map((l, i) => h('div', { class: 'edq-opt' },
        h('button', { type: 'button', class: `bubble sm${q.answer === i ? ' filled' : ''}`, title: 'সঠিক উত্তর', onclick: () => { q.answer = q.answer === i ? null : i; touchSave(); paint(); } }, l),
        h('div', { class: 'grow' }, q.optFigs?.[i] ? h('img', { class: 'optfig', src: URL.createObjectURL(q.optFigs[i]), alt: '' }) : '', ...mathBox('input', { type: 'text', placeholder: `অপশন ${l}` }, q.options[i], v => { q.options[i] = v; upd(); }))))),
      h('details', { class: 'plain', open: !!q.explanation }, h('summary', {}, 'সমাধান'), ...mathBox('textarea', { class: 'solution', placeholder: 'সমাধান, প্রতি লাইনে এক ধাপ' }, q.explanation, v => { q.explanation = v; touchSave(); })),
      h('div', { class: 'edq-tools' }, pic, moreMenu([
        q.paper ? h('button', { class: 'more-item', onclick: async () => {
          toast('চিত্র আঁকা হচ্ছে…');
          try { const png = await drawFigure(q.paper, q.body, 'bank', 0, { tikz: true }); if (!png) return toast('আঁকা চিত্রটি মেলেনি।', 'bad'); q.figure_svg = png.svg; q.figure_tikz = png.tikz; q.paper = null; touchSave(); paint(); }
          catch (e) { toast(errText(e), 'bad'); }
        } }, 'চিত্র আবার আঁকুন') : null,
        h('button', { class: 'more-item', onclick: () => { const w = q.qtype !== 'written'; q.qtype = w ? 'written' : 'mcq'; q.options = w ? [] : ['', '', '', '']; q.answer = null; q.marks = w ? 10 : null; touchSave(); paint(); } }, q.qtype === 'written' ? 'MCQ বানান' : 'লিখিত প্রশ্ন বানান'),
        h('button', { class: 'more-item', onclick: () => pic.click() }, 'ছবি দিন'),
        h('button', { class: 'more-item', onclick: () => tikzSheet(q, () => { touchSave(); paint(); }) }, 'SVG / TikZ কোড'),
        src ? h('button', { class: 'more-item', onclick: () => { q.figure_svg = q.figure_tikz = q.image_url = q.blob = null; touchSave(); paint(); } }, 'ছবি সরান') : null,
        h('button', { class: 'more-item danger', onclick: () => { st.qs = st.qs.filter(x => x !== q); touchSave(); renderBar(); renderList(); } }, 'মুছে দিন')])));
  };
  paint();
  return el;
}

function tikzSheet(q, done) {
  const svg = h('textarea', { rows: 5, placeholder: '<svg …>' }), tikz = h('textarea', { rows: 5, placeholder: '\\begin{tikzpicture} …' });
  svg.value = q.figure_svg || ''; tikz.value = q.figure_tikz || '';
  const close = sheet(h('div', { class: 'stack' }, h('h3', {}, 'চিত্রের কোড'), field('SVG (এটিই দেখানো হয়)', svg), field('TikZ (উৎস)', tikz),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: async () => {
      const s = svg.value.trim();
      if (s && !(await svgToPng(s))) return toast('SVG কোডে ভুল আছে।', 'bad');
      q.figure_svg = s || null; q.figure_tikz = tikz.value.trim() || null; if (s) { q.image_url = q.blob = q.paper = null; }
      close(); done();
    } }, 'বসান'))), { wide: true });
}

// ---------------------------------------------------------------- save
const upload = async (blob, name) => {
  const path = `bank/${st.set.id}/${name}-${Date.now()}.png`;
  const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || 'image/png' });
  if (error) throw error;
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
};

async function saveSet() {
  const s = st.set, btn = $('#banksave');
  const need = !s.label.trim() ? 'প্রশ্নপত্রের নাম লিখুন।' : !s.source.trim() ? 'উৎস লিখুন। উৎস ছাড়া প্রশ্নব্যাংকে রাখা যায় না।' : '';
  if (need) { toast(need, 'bad'); app.querySelector('details.card').open = true; return; }
  const keep = st.qs.filter(q => q.keep);
  const empty = keep.findIndex(q => (!q.body.trim() && !q.figure_svg && !q.image_url));
  if (empty >= 0) return toast(`${bnNum(st.qs.indexOf(keep[empty]) + 1)} নম্বর প্রশ্ন খালি।`, 'bad');
  btn.disabled = true; setLabel(btn, 'সেভ হচ্ছে…');
  try {
    if (!s.id) s.id = [s.uni, (s.unit || '').toLowerCase().replace(/[^a-z0-9]/g, ''), s.year, Date.now().toString(36).slice(-4)].filter(Boolean).join('-');
    for (const [i, q] of keep.entries()) {
      if (q.blob) { q.image_url = await upload(q.blob, `q${i + 1}`); q.blob = null; }
      if (q.optFigs) { for (const [k, b] of q.optFigs.entries()) if (b) q.options[k] = `[fig:${await upload(b, `q${i + 1}-o${k}`)}]`; q.optFigs = null; }
    }
    const { error } = await sb.rpc('ex_bank_import', { p: {
      set: { id: s.id, uni: s.uni, unit: s.unit, year: s.year, label: s.label.trim(), source: s.source.trim(), origin: s.origin || 'past', live: s.live, ...(s.pattern ? { pattern: s.pattern } : {}) },
      questions: keep.map(q => ({ subject: q.subject, chapter: q.chapter, level: q.level, qtype: q.qtype || 'mcq', marks: q.marks || null, body: q.body, options: q.options, answer: q.answer, explanation: q.explanation,
        figure_tikz: q.figure_tikz, figure_svg: q.figure_svg, image_url: q.image_url, source: q.source })) } });
    if (error) throw error;
    st.qs = keep; st.isNew = false; st.dirty = false;
    history.replaceState(null, '', `bank.html?set=${s.id}`);
    toast('সেভ হয়েছে', 'good');
    renderSet();
  } catch (e) { toast('সেভ হয়নি: ' + errText(e), 'bad'); btn.disabled = false; setLabel(btn, 'সেভ করুন'); }
}

window.addEventListener('beforeunload', ev => { if (st.dirty) { ev.preventDefault(); ev.returnValue = ''; } });

main().catch(pageFailed);
