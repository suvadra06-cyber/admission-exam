// Examiner tools in the exam editor: sharing, the results dashboard and the Question Lab.
import { sb, h, toast, errText, fmtMarks, bnNum, ask, sheet, LOGO_SVG, fit, icon, PREVIEW, track } from './common.js';
import { bankSets, bankQuestions, inEnglish } from './bank.js';
import { setMath, hasMath } from './math.js';
import { callHelper, svgToPng, canvasToJpeg } from './aihelper.js';
import { SUBJECTS, CHAPTERS, CHAPTER_NAME, UNIS, LEVELS, QTYPES } from './syllabus.js';

const SITE = new URL('.', location.href).href;
export const joinLink = e => `${SITE}join.html?c=${e.share_code}`;

// Word sets for spotting the same question twice, even with a word changed or the maths written differently
const words = t => new Set(String(t || '').toLowerCase().replace(/\\[a-z]+|[$^_{}()[\]\\.,:;?!'"‘’“”–—|=+\-*/<>]/g, ' ').split(/\s+/).filter(w => w.length > 1));
const alike = (a, b) => { if (!a.size || !b.size) return false; let n = 0; for (const w of a) if (b.has(w)) n++; return n / Math.min(a.size, b.size) >= 0.75 && n / Math.max(a.size, b.size) >= 0.6; };

// Which syllabus subject an exam section is.
export function subjOf(sec) {
  const k = `${sec.key} ${sec.name || ''} ${sec.name_bn || ''}`.toLowerCase();
  if (/phys|পদার্থ/.test(k)) return 'phy';
  if (/chem|রসায়ন/.test(k)) return 'chem';
  if (/math|গণিত/.test(k)) return 'math';
  if (/bio|bot|zoo|জীব|উদ্ভিদ|প্রাণি/.test(k)) return 'bio';
  if (/engl|ইংরেজি/.test(k)) return 'eng';
  if (/bang|বাংলা/.test(k)) return 'ban';
  if (/ict|আইসিটি|তথ্য ও যোগ/.test(k)) return 'ict';
  if (/gk|general|সাধারণ জ্ঞান/.test(k)) return 'gk';
  return null;
}

function seg(options, value, onPick) {
  const el = h('div', { class: 'seg' });
  const draw = v => { el.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); };
  for (const [v, label] of options) el.append(h('button', { type: 'button', dataset: { v }, onclick: () => { draw(v); onPick(v); } }, label));
  draw(value);
  return el;
}

// When the browser won't copy by itself: the link in a box, ready to select.
export function linkSheet(link) {
  const inp = h('input', { type: 'text', value: link, readonly: true });
  sheet(h('div', {}, h('h3', {}, 'লিংক'), inp, h('div', { class: 'actions' }, h('button', { class: 'btn', 'data-close': '1' }, 'ঠিক আছে'))));
  inp.focus(); inp.select();
}

// ---------------------------------------------------------------- share
export function shareCard(ed, onSaved) {
  const e = ed.exam;
  const save = async patch => {
    const { data, error } = await sb.from('ex_exams').update(patch).eq('id', e.id).select().single();
    if (error) return toast(errText(error), 'bad');
    ed.exam = data; onSaved?.(); toast('সেভ হয়েছে', 'good');
  };
  const link = joinLink(e);
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); toast('লিংক কপি হয়েছে', 'good'); }
    catch { linkSheet(link); }
  };
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: e.title, text: `${e.title} পরীক্ষা দিন:`, url: link }); } catch { /* closed */ } }
    else copy();
  };
  const guests = h('input', { type: 'checkbox', checked: e.allow_guests !== false, onchange: ev => save({ allow_guests: ev.target.checked }) });
  return h('div', { class: 'card' },
    h('div', { class: 'stack' },
      seg([['public', 'সবার জন্য'], ['private', 'প্রাইভেট (লিংক)'], ...(ed.communities?.length ? [['community', 'কমিউনিটি']] : [])], e.visibility || 'public', v => save({ visibility: v, community_id: v === 'community' ? e.community_id || ed.communities[0].id : null })),
      e.visibility === 'community' ? h('select', { 'aria-label': 'কমিউনিটি', onchange: ev => save({ community_id: ev.target.value }) }, ...ed.communities.map(c => h('option', { value: c.id, selected: c.id === e.community_id }, c.name))) : null,
      e.visibility === 'community' ? null : h('label', { class: 'check' }, guests, 'সাইন ইন ছাড়া শুধু নাম দিয়ে দিতে পারবে'),
      h('div', { class: 'sharebox' }, h('code', {}, link), h('button', { class: 'btn small ghost', onclick: copy }, 'কপি')),
      h('div', { class: 'lab-row' },
        h('span', { class: 'small muted' }, 'কোড: ', h('b', {}, e.share_code)),
        h('button', { class: 'btn small', onclick: share }, 'গ্রুপে পাঠান')),
      e.status !== 'published' ? h('div', { class: 'small muted' }, 'প্রকাশ করলে লিংক চালু হবে।') : null));
}

// ---------------------------------------------------------------- results dashboard
const fmtTime = s => { if (s == null) return '—'; const m = Math.floor(s / 60); return `${m}:${String(Math.round(s % 60)).padStart(2, '0')}`; };
const took = r => r.finished_at && r.started_at ? (new Date(r.finished_at) - new Date(r.started_at)) / 1000 : null;

export function resultsDash(ed) {
  const body = h('div', { class: 'small muted' }, h('span', { class: 'spin' }));
  const card = h('div', { class: 'card' }, body);
  card.load = load;
  let rows = [];
  async function load() {
    const { data, error } = await sb.rpc('ex_exam_results', { p_exam: ed.exam.id });
    body.innerHTML = ''; body.className = '';
    if (error) { body.append(errText(error)); return; }
    rows = data || [];
    if (!rows.length) { body.append(h('p', { class: 'muted' }, 'এখনো কেউ পরীক্ষা দেয়নি।')); return; }
    draw();
  }
  function draw(filter = '') {
    body.innerHTML = '';
    const done = rows.filter(r => r.finished_at);
    const scores = done.map(r => Number(r.score));
    const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    const flagged = rows.filter(r => r.tab_switches > 0).length;
    body.append(h('div', { class: 'dash-stats' },
      h('div', { class: 'stat' }, h('b', {}, bnNum(rows.length)), h('span', {}, 'অংশ নিয়েছে')),
      h('div', { class: 'stat' }, h('b', {}, bnNum(done.length)), h('span', {}, 'জমা দিয়েছে')),
      h('div', { class: 'stat' }, h('b', {}, scores.length ? bnNum(fmtMarks(Math.max(...scores))) : '—'), h('span', {}, 'সর্বোচ্চ')),
      h('div', { class: 'stat' }, h('b', {}, scores.length ? bnNum(fmtMarks(Math.round(avg * 100) / 100)) : '—'), h('span', {}, 'গড়')),
      h('div', { class: 'stat' }, h('b', { style: flagged ? 'color:var(--bad)' : '' }, bnNum(flagged)), h('span', {}, 'ট্যাব বদলেছে'))));
    const search = h('input', { type: 'search', placeholder: 'নাম খুঁজুন', value: filter, oninput: ev => paint(ev.target.value) });
    body.append(h('div', { class: 'res-tools' }, search,
      h('button', { class: 'btn small', onclick: () => downloadCsv(ed.exam, rows) }, 'CSV'),
      h('button', { class: 'btn small ghost', onclick: () => printSheet(ed.exam, rows) }, 'র‍্যাঙ্কশিট (PDF)'),
      ed.qs.some(q => q.qtype === 'written') ? h('a', { class: 'btn small', href: `check.html?exam=${ed.exam.id}` }, 'খাতা দেখুন') : null,
      h('button', { class: 'btn small ghost', onclick: load }, 'রিফ্রেশ')));
    const list = h('div', {});
    body.append(list);
    function paint(q) {
      list.innerHTML = '';
      const t = q.trim().toLowerCase();
      for (const r of rows.filter(x => !t || (x.name || '').toLowerCase().includes(t) || (x.email || '').toLowerCase().includes(t))) list.append(row(r));
    }
    paint(filter);
  }
  function row(r) {
    const left = r.tab_switches || 0;
    const times = (r.events || []).filter(x => x.k === 'hidden' && x.t).map(x => new Date(x.t).toLocaleTimeString('bn-BD', { hour: 'numeric', minute: '2-digit' }));
    return h('div', { class: 'res-row2' },
      h('span', { class: 'rk' }, r.rank ? `#${bnNum(r.rank)}` : '…'),
      h('span', { class: 'nm' }, h('b', {}, r.name || 'নাম নেই'),
        r.guest ? h('span', { class: 'badge gray' }, 'অতিথি') : h('span', { class: 'small muted' }, r.email || '')),
      r.finished_at ? h('span', { class: 'sc' }, bnNum(fmtMarks(r.score))) : h('span', { class: 'badge warn' }, 'লিখছে'),
      h('div', { class: 'meta' },
        r.finished_at ? h('span', {}, `সঠিক ${bnNum(r.correct)} · ভুল ${bnNum(r.wrong)} · বাকি ${bnNum(r.skipped)}`) : null,
        h('span', {}, `সময় ${bnNum(fmtTime(took(r)))}`),
        left ? h('button', { class: 'linkbtn warnt', onclick: () => sheet(h('div', {}, h('h3', {}, `${r.name}: ট্যাব বদল ${bnNum(left)} বার`),
          h('p', { class: 'muted' }, times.length ? times.join(' · ') : 'সময় রাখা হয়নি।'), h('div', { class: 'actions' }, h('button', { class: 'btn ghost', 'data-close': '1' }, 'বন্ধ')))) }, `ট্যাব বদল ${bnNum(left)}`) : h('span', {}, 'ট্যাব বদল ০'),
        r.finished_at ? h('a', { href: `result.html?attempt=${r.attempt_id}` }, 'উত্তরপত্র') : null,
        r.finished_at && !r.guest ? h('button', { class: 'linkbtn', onclick: () => remark(r) }, 'মন্তব্য') : null,
        h('button', { class: 'linkbtn', onclick: async () => {
          if (!await ask('আবার দিতে দেবেন?', `${r.name || 'এই পরীক্ষার্থী'}-র আগের উত্তর আর নম্বর চিরতরে মুছে যাবে, ফেরানো যাবে না।`, 'হ্যাঁ, মুছে দিন', { danger: true })) return;
          const { error } = await sb.rpc('ex_reset_attempt', { p_attempt: r.attempt_id });
          if (error) return toast(errText(error), 'bad');
          toast('আবার দিতে পারবে', 'good'); load();
        } }, 'আবার দিতে দিন')));
  }
  return card;
}

// A name that starts like a formula (=, +, -, @) gets a quote mark, so a spreadsheet never runs it.
// A remark to one student about this exam. It goes to their Remarks page; they can't answer.
function remark(r) {
  const t = h('textarea', { rows: 4, maxlength: 2000, placeholder: 'কোথায় ভালো, কোথায় জোর দেবে…' });
  const close = sheet(h('div', { class: 'stack' }, h('h3', {}, `${r.name}: মন্তব্য`), t, h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: async () => {
    if (!t.value.trim()) return t.focus();
    const { error } = await sb.rpc('ex_remark_send', { p_attempt: r.attempt_id, p_body: t.value.trim() });
    if (error) return toast(errText(error), 'bad'); close(); toast('পাঠানো হয়েছে', 'good');
  } }, 'পাঠান')))); t.focus();
}

const csvCell = v => { let s = v == null ? '' : String(v); if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function downloadCsv(exam, rows) {
  const head = ['Rank', 'Name', 'Email', 'Guest', 'Score', 'Right', 'Wrong', 'Blank', 'Time taken (m:s)', 'Tab switches', 'Started', 'Submitted'];
  const lines = [head.join(',')];
  for (const r of rows) {
    lines.push([r.rank ?? '', r.name, r.email ?? '', r.guest ? 'yes' : 'no', r.finished_at ? fmtMarks(r.score) : '', r.correct ?? '', r.wrong ?? '', r.skipped ?? '',
      fmtTime(took(r)), r.tab_switches ?? 0, r.started_at ? new Date(r.started_at).toLocaleString() : '', r.finished_at ? new Date(r.finished_at).toLocaleString() : ''].map(csvCell).join(','));
  }
  const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `${exam.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'results'} - ranking.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function printSheet(exam, rows) {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const done = rows.filter(r => r.finished_at).sort((a, b) => (a.rank || 1e9) - (b.rank || 1e9));
  const full = (exam.sections || []).filter(s => !s.group).reduce((n, s) => n + s.count, 0)
    + Object.entries(exam.pick_groups || {}).reduce((n, [g, k]) => n + exam.sections.filter(s => s.group === g).slice(0, k).reduce((m, s) => m + s.count, 0), 0);
  const html = `<!doctype html><html lang="bn"><head><meta charset="utf-8"><title>${esc(exam.title)} - Ranking</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&display=swap">
<style>body{font-family:'Hind Siliguri',system-ui,sans-serif;margin:28px;color:#17142b}h1{margin:0;font-size:22px}
.sub{color:#6b6785;margin:4px 0 18px;font-size:13px}table{width:100%;border-collapse:collapse;font-size:13px}
th,td{border-bottom:1px solid #e6e3f2;padding:7px 6px;text-align:left}th{background:#eeeaff;color:#3a249f}
td.n{text-align:right;font-variant-numeric:tabular-nums}.top{font-weight:700}.flag{color:#c92a2a}
.brand{display:flex;align-items:center;gap:8px;font-weight:800;color:#5538d8;margin-bottom:14px}
.foot{margin-top:18px;text-align:center;font-size:11px;color:#6b6785}@media print{body{margin:10mm}}</style></head><body>
<div class="brand">${LOGO_SVG.replace('<svg', '<svg width="30" height="30"')} Nirnayok</div>
<h1>${esc(exam.title)}</h1>
<div class="sub">${done.length} জন · পূর্ণমান ${fmtMarks(full * Number(exam.marks_correct))} · সঠিকে +${fmtMarks(exam.marks_correct)}, ভুলে −${fmtMarks(exam.marks_wrong)} · ${new Date().toLocaleString()}</div>
<table><thead><tr><th>মেধা</th><th>নাম</th><th>নম্বর</th><th>সঠিক</th><th>ভুল</th><th>বাকি</th><th>সময়</th><th>ট্যাব বদল</th></tr></thead><tbody>
${done.map((r, i) => `<tr class="${i < 3 ? 'top' : ''}"><td>${r.rank ?? ''}</td><td>${esc(r.name)}${r.guest ? ' (অতিথি)' : ''}</td><td class="n">${fmtMarks(r.score)}</td><td class="n">${r.correct}</td><td class="n">${r.wrong}</td><td class="n">${r.skipped}</td><td class="n">${fmtTime(took(r))}</td><td class="n ${r.tab_switches ? 'flag' : ''}">${r.tab_switches || 0}</td></tr>`).join('')}
</tbody></table><div class="foot">© 2026 Nirnayok, by Suvadra</div></body></html>`;
  // printed from a hidden frame, so no pop-up is needed; the print window saves it as a PDF
  document.getElementById('print-frame')?.remove();
  const fr = h('iframe', { id: 'print-frame', style: 'position:fixed;width:0;height:0;border:0;right:0;bottom:0', title: 'Ranking' });
  fr.srcdoc = html;
  fr.onload = async () => { try { await fr.contentDocument.fonts?.ready; } catch { /* print anyway */ } setTimeout(() => { fr.contentWindow.focus(); fr.contentWindow.print(); }, 250); };
  document.body.append(fr);
}

// ---------------------------------------------------------------- question lab
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// add(list) puts new questions into the editor: [{section_key, body, options, correct, explanation, source}]
const LAB_PREF = 'lab_pref';
const labPref = () => { try { return JSON.parse(localStorage.getItem(LAB_PREF) || '{}') || {}; } catch { return {}; } };
const labKeep = patch => { try { localStorage.setItem(LAB_PREF, JSON.stringify({ ...labPref(), ...patch })); } catch { /* private mode */ } };

export function questionLab(ed, add) {
  const secs = ed.exam.sections;
  const saved = PREVIEW ? labPref() : {};
  let level = saved.level || 'moderate';
  const have = key => ed.qs.filter(q => q.section_key === key).length;
  const need = key => Math.max(0, (secs.find(s => s.key === key)?.count || 0) - have(key));
  const pane = h('div', { class: 'lab-pane' });
  // Five ways in, each a card that says in a line what it does; picking one opens just that one.
  const WAYS = [
    ['bank', 'bank', 'ব্যাংক থেকে', 'বিগত বছরের আসল প্রশ্ন, অধ্যায় বেছে'],
    ['ai', 'spark', 'Disha AI', 'অধ্যায় দিলে নতুন প্রশ্ন বানিয়ে দেবে'],
    ['write', 'pen', 'নিজে লিখুন', 'একটা একটা করে প্রশ্ন টাইপ করুন'],
    ['vary', 'rotate', 'বদলে নতুন', 'ব্যাংকের প্রশ্ন একটু বদলে নতুন'],
    ['note', 'notebook', 'নোট থেকে', 'ক্লাস নোটের ছবি বা PDF থেকে'],
  ];
  const progress = h('div', { class: 'lab-prog' });
  const paintProgress = () => progress.replaceChildren(...secs.map(s => {
    const got = have(s.key), full = s.count || 0, done = full && got >= full;
    return h('span', { class: `lab-pill${done ? ' done' : ''}` }, h('b', {}, s.name_bn || s.name || SUBJECTS[s.key] || SUBJECTS[subjOf(s)] || s.key), ` ${bnNum(got)}/${bnNum(full)}`);
  }));
  const picker = h('div', { class: 'lab-ways' }, ...WAYS.map(([k, ic, t, d]) => h('button', { class: 'lab-way', onclick: () => show(k) },
    h('span', { class: 'lw-i' }, icon(ic)), h('span', { class: 'lw-t' }, h('b', {}, t), h('span', {}, d)))));
  const head = h('div', { class: 'lab-head' });
  const secSelect = () => { const first = PREVIEW ? secs.find(s => need(s.key) > 0)?.key : null;
    return h('select', {}, ...secs.map(s => h('option', { value: s.key, selected: s.key === first }, `${s.name_bn || s.name}${PREVIEW ? ` (${bnNum(have(s.key))}/${bnNum(s.count || 0)})` : ''}`))); };
  const levelSeg = () => h('div', { class: 'lab-row' }, h('span', { class: 'small muted' }, 'লেভেল'),
    seg(LEVELS, level, v => { level = v; if (PREVIEW) labKeep({ level: v }); }));

  const fill = PREVIEW ? fillAll() : null;
  const card = h('div', { class: 'card lab-card' },
    h('div', { class: 'lab-top' }, h('h3', {}, 'প্রশ্ন যোগ করুন'), progress), fill, picker, head, pane);

  // Chapters as chips in syllabus order: tap to pick, tap again to drop. None picked means all.
  function chapterBox(sel) {
    const box = h('div', { class: 'lab-chips' });
    const fill = () => {
      box.innerHTML = '';
      const subj = subjOf(secs.find(s => s.key === sel.value) || {});
      if (!subj) { box.append(h('div', { class: 'lab-note' }, 'এই বিষয়ের অধ্যায় তালিকা নেই।')); return; }
      for (const [code, name] of CHAPTERS[subj]) box.append(h('button', { type: 'button', class: 'lab-chip', dataset: { code }, 'aria-pressed': 'false',
        onclick: ev => { const b = ev.currentTarget, on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); } }, name));
    };
    sel.addEventListener('change', fill); fill();
    return { el: box, picked: () => [...box.querySelectorAll('[aria-pressed=true]')].map(b => b.dataset.code), subj: () => subjOf(secs.find(s => s.key === sel.value) || {}) };
  }

  // Text box with its LaTeX shown typeset underneath.
  const mathField = (tag, attrs) => {
    const prev = h('div', { class: 'mathprev hidden' });
    const el = h(tag, { ...attrs, oninput: () => show() });
    const show = () => { prev.classList.toggle('hidden', !hasMath(el.value)); if (hasMath(el.value)) setMath(prev, el.value); };
    return { el, box: h('div', {}, el, prev), clear: () => { el.value = ''; show(); } };
  };

  // Fill the whole paper in one tap: every section gets what it still needs, from the bank first (the exam's
  // university first, the wanted level first), then Disha AI writes the rest, 15 at a time. Language, level and
  // source are remembered on this device for next time.
  function fillAll() {
    let lng = saved.lang || (ed.exam.option_labels === 'en' ? 'en' : 'bn'), src = saved.src || 'both';
    const info = h('div', { class: 'lab-note' });
    const uniKey = (ed.exam.format_id || '').split('_')[0];
    const left = () => secs.reduce((n, s) => n + need(s.key), 0);
    const btn = h('button', { class: 'btn big fill-btn', type: 'button', onclick: async () => {
      const todo = secs.filter(s => need(s.key) > 0);
      if (!todo.length) { info.textContent = 'সব বিভাগে প্রশ্ন পূর্ণ আছে।'; return; }
      btn.disabled = true; track('lab:fill');
      let added = 0; const skipped = [];
      try {
        let byUni = [], all = [], sets = [];
        if (src !== 'ai') {
          info.textContent = 'ব্যাংক থেকে প্রশ্ন আনা হচ্ছে…';
          [sets, all] = await Promise.all([bankSets(), bankQuestions()]);
          const uniSets = new Set(sets.filter(x => x.uni === uniKey || x.pattern?.also?.includes(uniKey)).map(x => x.id));
          byUni = all.filter(q => uniSets.has(q.set));
        }
        const setLabel = Object.fromEntries(sets.map(x => [x.id, x.label]));
        for (const [k, sec] of todo.entries()) {
          const subj = subjOf(sec), want = need(sec.key), name = sec.name_bn || sec.name;
          if (!want) continue;
          if (!subj) { skipped.push(name); continue; }
          info.textContent = `${name}: ${bnNum(k + 1)}/${bnNum(todo.length)} বিভাগ`;
          // Botany and Zoology sections of a biology paper each take their own half of the syllabus (b1 = botany, b2 = zoology)
          const half = /bot|উদ্ভিদ/i.test(`${sec.key} ${sec.name || ''} ${name || ''}`) ? 'b1-' : /zoo|প্রাণি/i.test(`${sec.key} ${sec.name || ''} ${name || ''}`) ? 'b2-' : '';
          const picked = ed.qs.map(q => words(`${q.body} ${(q.options || []).join(' ')}`));
          let got = [];
          if (src !== 'ai') {
            const fit1 = q => q.s === subj && !q.w && (!half || !q.ch || q.ch.startsWith(half));
            const rank = list => { const l = shuffle(list.filter(fit1)); const lv = x => [...x.filter(q => q.lv === level), ...x.filter(q => q.lv !== level)]; return half ? [...lv(l.filter(q => q.ch)), ...lv(l.filter(q => !q.ch))] : lv(l); };
            let pool = [...rank(byUni), ...rank(all.filter(q => !byUni.includes(q)))];
            if (lng === 'en' && subj !== 'eng') pool = (await inEnglish(pool.slice(0, want * 4))).filter(q => q.en);
            // the same question (or a near copy with a word or two changed) goes in once
            for (const q of pool) { if (got.length >= want) break; const w = words(`${q.q} ${(q.o || []).join(' ')}`); if (picked.some(p => alike(p, w))) continue; picked.push(w); got.push(q); }
            if (got.length) add(await Promise.all(got.map(async q => ({ section_key: sec.key, body: q.q, options: q.o, correct: q.a, explanation: q.x || '',
              origin: q.ai ? 'ai' : 'bank', source: setLabel[q.set] || null, ...(q.svg ? { blob: await svgToPng(q.svg), drawn: true } : { image_url: q.img || null }) }))));
            added += got.length;
          }
          let rest = want - got.length;
          if (rest > 0 && src !== 'bank') {
            const chapters = (CHAPTERS[subj] || []).filter(([code]) => !half || code.startsWith(half)).map(([code]) => ({ code, name: CHAPTER_NAME[code] }));
            const examples = shuffle((all.length ? all : await bankQuestions().catch(() => [])).filter(q => q.s === subj)).slice(0, 8).map(q => ({ q: q.q, o: q.o }));
            while (rest > 0) {
              const n = Math.min(15, rest);
              info.textContent = `${name}: Disha AI ${bnNum(n)}টি প্রশ্ন লিখছে… (${bnNum(k + 1)}/${bnNum(todo.length)} বিভাগ)`;
              const out = await callHelper({ mode: 'paper', exam_id: ed.exam.id, level, lang: lng, uni: ed.exam.title, want: [{ s: subj, n, chapters }], examples });
              const qs = (out.questions || []).filter(q => { const w = words(`${q.q} ${(q.o || []).join(' ')}`); if (picked.some(p => alike(p, w))) return false; picked.push(w); return true; }).slice(0, n);
              if (!qs.length) break;
              add(qs.map(q => ({ section_key: sec.key, body: q.q, options: q.o, correct: q.a, explanation: q.x || '', origin: 'ai' })));
              added += qs.length; rest -= qs.length;
            }
          }
          if (need(sec.key) > 0) skipped.push(`${name} (${bnNum(need(sec.key))}টি বাকি)`);
        }
        info.textContent = `${bnNum(added)}টি প্রশ্ন যোগ হয়েছে।${skipped.length ? ` পূর্ণ হয়নি: ${skipped.join(', ')}।` : ''} নিচে দেখে সেভ করুন।`;
      } catch (e) { info.textContent = `${bnNum(added)}টি যোগ হয়েছে, তারপর থেমেছে: ${errText(e)}`; toast(errText(e), 'bad'); }
      btn.disabled = false; paintBtn();
    } });
    const paintBtn = () => { const n = left(); btn.replaceChildren(icon('spark'), h('span', {}, n ? `পুরো প্রশ্নপত্র পূরণ করুন (${bnNum(n)}টি বাকি)` : 'সব বিভাগ পূর্ণ')); btn.disabled = !n; };
    paintBtn();
    const wrap = h('div', { class: 'lab-fill' },
      h('div', { class: 'lab-row' }, h('span', { class: 'small muted' }, 'ভাষা'), seg([['bn', 'বাংলা'], ['en', 'English']], lng, v => { lng = v; labKeep({ lang: v }); })),
      h('div', { class: 'lab-row' }, h('span', { class: 'small muted' }, 'উৎস'), seg([['both', 'ব্যাংক, তারপর AI'], ['bank', 'শুধু ব্যাংক'], ['ai', 'শুধু AI']], src, v => { src = v; labKeep({ src: v }); })),
      levelSeg(), btn, info,
      h('div', { class: 'lab-or small muted' }, 'অথবা একটি একটি করে যোগ করুন'));
    wrap.repaint = paintBtn;
    return wrap;
  }

  function writePane() {
    const sel = secSelect();
    const body = mathField('textarea', { placeholder: 'প্রশ্ন, যেমন $v=u+at$', rows: 3 });
    const opts = [0, 1, 2, 3].map(i => mathField('input', { type: 'text', placeholder: `অপশন ${'কখগঘ'[i]}` }));
    let right = 0, written = false;
    const full = h('input', { type: 'number', min: 0.25, step: 0.25, value: 5, 'aria-label': 'পূর্ণমান' }), fullRow = h('div', { class: 'lab-row hidden' }, h('span', { class: 'small muted' }, 'পূর্ণমান'), full);
    const kind = seg([['', 'MCQ'], ['w', 'লিখিত']], '', v => { written = !!v; optBox.classList.toggle('hidden', written); fullRow.classList.toggle('hidden', !written); });
    const marks = [0, 1, 2, 3].map(i => h('button', { type: 'button', class: `bubble${i ? '' : ' filled'}`, title: 'সঠিক উত্তর', onclick: () => {
      right = i; marks.forEach((b, k) => b.classList.toggle('filled', k === i));
    } }, 'কখগঘ'[i]));
    const sol = mathField('textarea', { placeholder: 'সমাধান (ঐচ্ছিক)', rows: 2 });
    let fig = null;
    const figBox = h('div', { class: 'lab-fig' });
    const file = h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: () => { if (file.files[0]) setFig(file.files[0]); file.value = ''; } });
    const setFig = b => { fig = b; figBox.replaceChildren(...(b ? [h('img', { src: URL.createObjectURL(b), alt: '' }), h('button', { class: 'btn ghost small', onclick: () => setFig(null) }, 'সরান')] : [])); };
    const want = h('input', { type: 'text', placeholder: 'চিত্রের বর্ণনা, যেমন: 6Ω ও 3Ω সমান্তরালে' });
    const draw = h('button', { class: 'btn ghost', onclick: async () => {
      if (!want.value.trim()) return want.focus();
      draw.disabled = true; draw.textContent = 'আঁকছে…';
      try {
        const out = await callHelper({ mode: 'make', exam_id: ed.exam.id, sections: secs.map(s => ({ key: s.key, name: s.name })), count: 1,
          text: `Write one MCQ whose figure is exactly this, and draw that figure in diagram_svg: ${want.value.trim()}` });
        const png = out.questions?.[0]?.diagram_svg ? await svgToPng(out.questions[0].diagram_svg) : null;
        if (!png) throw new Error('চিত্রটি আঁকা যায়নি। অন্যভাবে লিখুন।');
        setFig(png);
      } catch (err) { toast(errText(err), 'bad'); }
      finally { draw.disabled = false; draw.textContent = 'AI আঁকুক'; }
    } }, 'AI আঁকুক');
    const optBox = h('div', { class: 'lab-opts' }, ...opts.map((o, i) => h('div', { class: 'lab-opt' }, marks[i], o.box)));
    return [h('div', { class: 'lab-row' }, kind, sel), body.box, optBox, fullRow,
      h('details', { class: 'plain' }, h('summary', {}, 'চিত্র'), h('div', { class: 'stack' },
        h('div', { class: 'lab-row' }, h('button', { class: 'btn ghost', onclick: () => file.click() }, 'ছবি দিন'), file), h('div', { class: 'lab-row' }, want, draw), figBox)),
      sol.box,
      h('button', { class: 'btn', onclick: () => {
        if ((!body.el.value.trim() && !fig) || (!written && opts.some(o => !o.el.value.trim()))) return toast(written ? 'প্রশ্নটি লিখুন।' : 'প্রশ্ন আর চারটি অপশন লিখুন।', 'bad');
        add([{ section_key: sel.value, body: body.el.value.trim(), options: written ? [] : opts.map(o => o.el.value.trim()), correct: written ? null : right, ...(written ? { qtype: 'written', marks: Math.max(0.25, Number(full.value) || 1) } : {}), explanation: sol.el.value.trim(), blob: fig, origin: 'own' }]);
        body.clear(); sol.clear(); opts.forEach(o => o.clear()); setFig(null); want.value = ''; body.el.focus();
      } }, 'যোগ করুন')];
  }

  function bankPane() {
    const sel = secSelect();
    const ch = chapterBox(sel);
    const n = h('input', { type: 'number', min: 1, max: 100, 'aria-label': 'কয়টি', value: Math.max(1, need(sel.value)) || 10 });
    sel.addEventListener('change', () => { n.value = Math.max(1, need(sel.value)) || 10; });
    const uni = h('select', {}, h('option', { value: '' }, 'সব বিশ্ববিদ্যালয়'),
      ...Object.entries(UNIS).map(([v, u]) => h('option', { value: v }, u.short)));
    const info = h('div', { class: 'lab-note' });
    const take = async ai => {
      const subj = ch.subj();
      if (!subj) return toast('এই বিষয়ের প্রশ্ন ব্যাংকে নেই।', 'bad');
      const chs = new Set(ch.picked());
      const used = new Set(ed.qs.map(q => (q.body || '').trim()));
      let sets, all;
      try { [sets, all] = await Promise.all([bankSets(), bankQuestions(uni.value)]); } catch (err) { info.textContent = errText(err); return; }
      let pool = all.filter(q => q.s === subj && (!chs.size || chs.has(q.ch)) && !used.has(q.q.trim()));
      // questions already marked with the wanted level come first; the unmarked ones fill up
      const marked = pool.filter(q => q.lv === level);
      const want = Math.max(1, Math.min(100, Number(n.value) || 1));
      if (!pool.length) { info.textContent = 'এই বাছাইয়ে ব্যাংকে প্রশ্ন নেই।'; return; }
      let chosen;
      if (marked.length >= want) pool = marked;
      if (ai && pool.length > want) {
        info.textContent = 'AI বাছাই করছে…';
        pool = shuffle(pool).slice(0, 120);
        try {
          const out = await callHelper({ mode: 'suggest', exam_id: ed.exam.id, level,
            questions: pool.map((q, i) => ({ i, section: 'x', body: q.q, options: q.o, answered: true, complete: true })),
            sections: [{ key: 'x', name: SUBJECTS[subj], count: want }] });
          chosen = (out.picks || []).map(i => pool[i]).filter(Boolean).slice(0, want);
          if (chosen.length < want) chosen.push(...pool.filter(q => !chosen.includes(q)).slice(0, want - chosen.length));
        } catch (err) { info.textContent = errText(err); return; }
      } else chosen = shuffle(pool).slice(0, want);
      const setOf = Object.fromEntries(sets.map(s => [s.id, s]));
      add(await Promise.all(chosen.map(async q => ({ section_key: sel.value, body: q.q, options: q.o, correct: q.a, explanation: q.x || '',
        origin: q.ai ? 'ai' : 'bank', source: setOf[q.set]?.label || null,
        ...(q.svg ? { blob: await svgToPng(q.svg), drawn: true } : { image_url: q.img || null }) }))));
      info.textContent = `${bnNum(chosen.length)}টি প্রশ্ন যোগ হয়েছে (ব্যাংকে ছিল ${bnNum(pool.length)}টি)।`;
    };
    return [h('div', { class: 'lab-row' }, sel, uni), h('div', { class: 'lab-note' }, 'অধ্যায় বাছুন (না বাছলে সব অধ্যায়)'), ch.el,
      h('div', { class: 'lab-row' }, h('span', { class: 'small muted' }, 'কয়টি'), n), levelSeg(),
      h('div', { class: 'lab-row' },
        h('button', { class: 'btn ghost', onclick: () => take(false) }, 'র‍্যান্ডম নিন'),
        h('button', { class: 'btn', onclick: () => take(true) }, 'AI বেছে দিক')),
      info];
  }

  // New questions made by changing real ones from the bank. They are AI-made, so they are marked so.
  function varyPane() {
    const sel = secSelect(), ch = chapterBox(sel), info = h('div', { class: 'lab-note' });
    const n = h('input', { type: 'number', min: 1, max: 15, value: 5, 'aria-label': 'কয়টি' });
    const btn = h('button', { class: 'btn', onclick: async () => {
      const subj = ch.subj(), chs = new Set(ch.picked());
      if (!subj) return toast('এই বিষয়ের প্রশ্ন ব্যাংকে নেই।', 'bad');
      btn.disabled = true; info.textContent = 'AI বদলাচ্ছে…';
      try {
        const pool = shuffle((await bankQuestions()).filter(q => q.s === subj && !q.img && (!chs.size || chs.has(q.ch)))).slice(0, Math.max(1, Math.min(15, Number(n.value) || 5)));
        if (!pool.length) throw new Error('এই বাছাইয়ে ব্যাংকে প্রশ্ন নেই।');
        const out = await callHelper({ mode: 'vary', level, exam_id: ed.exam.id, questions: pool.map(q => ({ s: q.s, ch: q.ch, q: q.q, o: q.o })) });
        const old = new Set(pool.map(q => q.q.replace(/\s+/g, ''))), qs = (out.questions || []).filter(q => !old.has(q.q.replace(/\s+/g, '')));
        if (!qs.length) throw new Error('AI কোনো প্রশ্ন দেয়নি। আবার চেষ্টা করুন।');
        add(qs.map(q => ({ section_key: sel.value, body: q.q, options: q.o, correct: q.a, explanation: q.x, origin: 'ai' }))); info.textContent = `${bnNum(qs.length)}টি নতুন প্রশ্ন যোগ হয়েছে।`;
      } catch (e) { info.textContent = errText(e); toast(errText(e), 'bad'); }
      btn.disabled = false;
    } }, 'বদলে নতুন বানান');
    return [sel, h('div', { class: 'lab-note' }, 'অধ্যায় বাছুন (না বাছলে সব অধ্যায়)'), ch.el, h('div', { class: 'lab-row' }, h('span', { class: 'small muted' }, 'কয়টি (১৫ পর্যন্ত)'), n), levelSeg(), btn, info];
  }

  // Questions from the examiner's own class note (PDF or photos), for topics the past papers don't cover.
  function notePane() {
    const sel = secSelect(), info = h('div', { class: 'lab-note' }), files = [], names = h('div', { class: 'filechips' });
    const n = h('input', { type: 'number', min: 1, max: 30, value: 10, 'aria-label': 'কয়টি' });
    const paint = () => names.replaceChildren(...files.map((f, i) => h('span', { class: 'filechip' }, f.name, h('button', { 'aria-label': 'সরান', onclick: () => { files.splice(i, 1); paint(); } }, '✕'))));
    const file = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, class: 'hidden', onchange: () => { files.push(...file.files); file.value = ''; paint(); } });
    const btn = h('button', { class: 'btn', onclick: async () => {
      if (!files.length) return toast('আগে নোটের ছবি বা PDF দিন।', 'bad');
      btn.disabled = true; info.textContent = 'নোট পড়া হচ্ছে…';
      try {
        const { renderPages } = await import('./reader.js'), pages = await renderPages(files, { maxPages: 18 });
        // six pages a call; the questions are shared out among the calls
        const parts = []; for (let i = 0; i < pages.length; i += 6) parts.push(pages.slice(i, i + 6));
        const want = Math.max(1, Math.min(30, Number(n.value) || 10)), got = [];
        for (const [k, part] of parts.entries()) {
          const share = Math.min(15, Math.floor(want / parts.length) + (k < want % parts.length ? 1 : 0)); if (!share) continue;
          info.textContent = `প্রশ্ন লেখা হচ্ছে ${bnNum(k + 1)}/${bnNum(parts.length)}`;
          const out = await callHelper({ mode: 'note', level, count: share, subject: subjOf(secs.find(s => s.key === sel.value) || {}) || '', exam_id: ed.exam.id, images: part.map(p => ({ mime: 'image/jpeg', data: canvasToJpeg(p.canvas) })) });
          got.push(...(out.questions || []));
        }
        if (!got.length) throw new Error('নোট থেকে প্রশ্ন বানানো যায়নি। আরও স্পষ্ট ছবি দিন।');
        add(got.map(q => ({ section_key: sel.value, body: q.q, options: q.o, correct: q.a, explanation: q.x, origin: 'ai', source: 'ক্লাস নোট' }))); info.textContent = `${bnNum(got.length)}টি প্রশ্ন যোগ হয়েছে।${pages.cut ? ' প্রথম ১৮ পাতা পড়া হয়েছে।' : ''}`;
      } catch (e) { info.textContent = errText(e); toast(errText(e), 'bad'); }
      btn.disabled = false;
    } }, 'প্রশ্ন বানান');
    return [sel, file, h('button', { class: 'btn ghost', onclick: () => file.click() }, 'ছবি / PDF দিন'), names, h('div', { class: 'lab-row' }, h('span', { class: 'small muted' }, 'কয়টি (৩০ পর্যন্ত)'), n), levelSeg(), btn, info];
  }

  function aiPane() {
    const sel = secSelect();
    const ch = chapterBox(sel);
    let qtype = '';
    const n = h('input', { type: 'number', min: 1, max: 15, value: Math.min(15, Math.max(1, need(sel.value)) || 10) });
    const info = h('div', { class: 'lab-note' });
    const btn = h('button', { class: 'btn', onclick: async () => {
      const subj = ch.subj();
      if (!subj) return toast('এই বিষয়ের জন্য AI প্রশ্ন বানাতে পারবে না।', 'bad');
      const picked = ch.picked();
      const chapters = (picked.length ? picked : CHAPTERS[subj].map(([c]) => c)).map(code => ({ code, name: CHAPTER_NAME[code] }));
      const want = Math.max(1, Math.min(15, Number(n.value) || 10));
      const examples = shuffle((await bankQuestions().catch(() => [])).filter(q => q.s === subj)).slice(0, 8).map(q => ({ q: q.q, o: q.o }));
      btn.disabled = true;
      const t0 = Date.now();
      const tick = setInterval(() => { info.textContent = `AI বানাচ্ছে… ${bnNum(Math.round((Date.now() - t0) / 1000))} সেকেন্ড`; }, 500);
      try {
        const out = await callHelper({ mode: 'paper', exam_id: ed.exam.id, level, qtype, lang: ed.exam.option_labels === 'en' ? 'en' : 'bn', uni: ed.exam.title, want: [{ s: subj, n: want, chapters }], examples });
        const qs = out.questions || [];
        if (!qs.length) throw new Error('AI কোনো প্রশ্ন দেয়নি। আবার চেষ্টা করুন।');
        add(qs.map(q => ({ section_key: sel.value, body: q.q, options: q.o, correct: q.a, explanation: q.x || '', origin: 'ai' })));
        info.textContent = `${bnNum(qs.length)}টি নতুন প্রশ্ন যোগ হয়েছে।`;
      } catch (err) { info.textContent = errText(err); toast(errText(err), 'bad'); }
      finally { clearInterval(tick); btn.disabled = false; }
    } }, 'AI দিয়ে বানান');
    return [sel, h('div', { class: 'lab-note' }, 'অধ্যায় বাছুন (না বাছলে পুরো সিলেবাস)'), ch.el,
      h('div', { class: 'lab-row' }, h('span', { class: 'small muted' }, 'কয়টি (১৫ পর্যন্ত)'), n), levelSeg(),
      h('div', { class: 'lab-row' }, h('span', { class: 'small muted' }, 'ধরন'), seg(QTYPES, qtype, v => { qtype = v; })), btn, info];
  }

  function show(v) {
    pane.innerHTML = ''; head.innerHTML = '';
    picker.classList.toggle('hidden', !!v);
    if (!v) return;
    const w = WAYS.find(x => x[0] === v) || WAYS[0];
    head.append(h('button', { class: 'back-btn', 'aria-label': 'অন্য উপায়', onclick: () => show(null) }, icon('back')),
      h('span', { class: 'lw-i' }, icon(w[1])), h('div', {}, h('b', {}, w[2]), h('div', { class: 'small muted' }, w[3])));
    pane.append(...({ write: writePane, ai: aiPane, vary: varyPane, note: notePane }[v] || bankPane)());
  }
  // every add re-counts the sections
  const add0 = add; add = list => { const r = add0(list); Promise.resolve(r).finally(() => { paintProgress(); fill?.repaint(); }); return r; };
  paintProgress(); show(null);
  return card;
}
