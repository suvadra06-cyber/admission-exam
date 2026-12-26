// Examiner tools in the exam editor: sharing, the results dashboard and the Question Lab.
import { sb, h, toast, errText, fmtMarks, bnNum } from './common.js';
import { callHelper } from './aihelper.js';
import { SUBJECTS, CHAPTERS, CHAPTER_NAME } from './syllabus.js';

const SITE = new URL('.', location.href).href;
export const joinLink = e => `${SITE}join.html?c=${e.share_code}`;

// Which syllabus subject an exam section is.
export function subjOf(sec) {
  const k = `${sec.key} ${sec.name || ''} ${sec.name_bn || ''}`.toLowerCase();
  if (/phys|পদার্থ/.test(k)) return 'phy';
  if (/chem|রসায়ন/.test(k)) return 'chem';
  if (/math|গণিত/.test(k)) return 'math';
  if (/bio|bot|zoo|জীব|উদ্ভিদ|প্রাণি/.test(k)) return 'bio';
  return null;
}

function seg(options, value, onPick) {
  const el = h('div', { class: 'seg' });
  const draw = v => { el.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); };
  for (const [v, label] of options) el.append(h('button', { type: 'button', dataset: { v }, onclick: () => { draw(v); onPick(v); } }, label));
  draw(value);
  return el;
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
    catch { prompt('লিংক কপি করো', link); }
  };
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: e.title, text: `${e.title} পরীক্ষা দাও:`, url: link }); } catch { /* closed */ } }
    else copy();
  };
  const guests = h('input', { type: 'checkbox', checked: e.allow_guests !== false, onchange: ev => save({ allow_guests: ev.target.checked }) });
  return h('details', { class: 'card', open: e.visibility === 'private' },
    h('summary', {}, h('b', {}, 'শেয়ার'), h('span', { class: 'small muted' }, e.visibility === 'private' ? ' প্রাইভেট, লিংক দিয়ে' : ' সবার জন্য')),
    h('div', { style: 'margin-top:12px;display:grid;gap:10px' },
      seg([['public', 'সবার জন্য'], ['private', 'প্রাইভেট (লিংক)']], e.visibility || 'public', v => save({ visibility: v })),
      h('label', { class: 'small', style: 'display:flex;gap:8px;align-items:center' }, guests, 'সাইন ইন ছাড়া শুধু নাম দিয়ে দিতে পারবে'),
      h('div', { class: 'sharebox' }, h('code', {}, link), h('button', { class: 'btn small ghost', onclick: copy }, 'কপি')),
      h('div', { class: 'lab-row' },
        h('span', { class: 'small muted' }, 'কোড: ', h('b', {}, e.share_code)),
        h('button', { class: 'btn small', onclick: share }, 'গ্রুপে পাঠাও')),
      e.status !== 'published' ? h('div', { class: 'small muted' }, 'Publish করলে লিংক চালু হবে।') : null));
}

// ---------------------------------------------------------------- results dashboard
const fmtTime = s => { if (s == null) return '—'; const m = Math.floor(s / 60); return `${m}:${String(Math.round(s % 60)).padStart(2, '0')}`; };
const took = r => r.finished_at && r.started_at ? (new Date(r.finished_at) - new Date(r.started_at)) / 1000 : null;

export function resultsDash(ed) {
  const body = h('div', { class: 'small muted' }, 'লোড হচ্ছে…');
  const card = h('details', { class: 'card', ontoggle: () => { if (card.open) load(); } },
    h('summary', {}, h('b', {}, 'ফলাফল ও পরীক্ষার্থী'), ed.finished ? h('span', { class: 'small muted' }, ` ${bnNum(ed.finished)} জন জমা দিয়েছে`) : null), body);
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
    const search = h('input', { type: 'search', placeholder: 'নাম খোঁজো', value: filter, oninput: ev => paint(ev.target.value) });
    body.append(h('div', { class: 'res-tools' }, search,
      h('button', { class: 'btn small', onclick: () => downloadCsv(ed.exam, rows) }, 'CSV'),
      h('button', { class: 'btn small ghost', onclick: () => printSheet(ed.exam, rows) }, 'র‍্যাঙ্কশিট (PDF)'),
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
    const left = r.events?.length ? r.events.filter(x => x.k === 'hidden').length : r.tab_switches;
    const copies = (r.events || []).filter(x => x.k === 'copy' || x.k === 'print' || x.k === 'shot').length;
    return h('div', { class: 'res-row2' },
      h('span', { class: 'rk' }, r.rank ? `#${bnNum(r.rank)}` : '…'),
      h('span', { class: 'nm' }, h('b', {}, r.name || 'নাম নেই'),
        r.guest ? h('span', { class: 'badge gray' }, 'অতিথি') : h('span', { class: 'small muted' }, r.email || '')),
      r.finished_at ? h('span', { class: 'sc' }, bnNum(fmtMarks(r.score))) : h('span', { class: 'badge warn' }, 'লিখছে'),
      h('div', { class: 'meta' },
        r.finished_at ? h('span', {}, `সঠিক ${bnNum(r.correct)} · ভুল ${bnNum(r.wrong)} · বাকি ${bnNum(r.skipped)}`) : null,
        h('span', {}, `সময় ${fmtTime(took(r))}`),
        left ? h('span', { class: 'warnt' }, `ট্যাব বদল ${bnNum(left)}`) : h('span', {}, 'ট্যাব বদল ০'),
        copies ? h('span', { class: 'warnt' }, `কপি/স্ক্রিনশট চেষ্টা ${bnNum(copies)}`) : null,
        r.finished_at ? h('a', { href: `result.html?attempt=${r.attempt_id}` }, 'উত্তরপত্র') : null,
        h('a', { href: '#', onclick: async ev => {
          ev.preventDefault();
          if (!confirm(`${r.name || 'এই পরীক্ষার্থী'} আবার পরীক্ষা দিতে পারবে। আগের উত্তর মুছে যাবে।`)) return;
          const { error } = await sb.from('ex_attempts').delete().eq('id', r.attempt_id);
          if (error) return toast(errText(error), 'bad');
          toast('আবার দিতে পারবে', 'good'); load();
        } }, 'আবার দিতে দাও')));
  }
  return card;
}

const csvCell = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function downloadCsv(exam, rows) {
  const head = ['Rank', 'Name', 'Email', 'Guest', 'Score', 'Right', 'Wrong', 'Blank', 'Time taken (m:s)', 'Tab switches', 'Copy/screenshot tries', 'Started', 'Submitted'];
  const lines = [head.join(',')];
  for (const r of rows) {
    const copies = (r.events || []).filter(x => x.k === 'copy' || x.k === 'print' || x.k === 'shot').length;
    lines.push([r.rank ?? '', r.name, r.email ?? '', r.guest ? 'yes' : 'no', r.finished_at ? fmtMarks(r.score) : '', r.correct ?? '', r.wrong ?? '', r.skipped ?? '',
      fmtTime(took(r)), r.tab_switches ?? 0, copies, r.started_at ? new Date(r.started_at).toLocaleString() : '', r.finished_at ? new Date(r.finished_at).toLocaleString() : ''].map(csvCell).join(','));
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
th,td{border-bottom:1px solid #e6e3f2;padding:7px 6px;text-align:left}th{background:#eeeaff;color:#2a1a9e}
td.n{text-align:right;font-variant-numeric:tabular-nums}.top{font-weight:700}.flag{color:#c92a2a}
.brand{display:flex;align-items:center;gap:8px;font-weight:800;color:#4b2fd9;margin-bottom:14px}
@media print{body{margin:10mm}}</style></head><body>
<div class="brand">Ovikkha · অভীক্ষা</div>
<h1>${esc(exam.title)}</h1>
<div class="sub">${done.length} জন · পূর্ণমান ${fmtMarks(full * Number(exam.marks_correct))} · সঠিকে +${fmtMarks(exam.marks_correct)}, ভুলে −${fmtMarks(exam.marks_wrong)} · ${new Date().toLocaleString()}</div>
<table><thead><tr><th>মেধা</th><th>নাম</th><th>নম্বর</th><th>সঠিক</th><th>ভুল</th><th>বাকি</th><th>সময়</th><th>ট্যাব বদল</th></tr></thead><tbody>
${done.map((r, i) => `<tr class="${i < 3 ? 'top' : ''}"><td>${r.rank ?? ''}</td><td>${esc(r.name)}${r.guest ? ' (অতিথি)' : ''}</td><td class="n">${fmtMarks(r.score)}</td><td class="n">${r.correct}</td><td class="n">${r.wrong}</td><td class="n">${r.skipped}</td><td class="n">${fmtTime(took(r))}</td><td class="n ${r.tab_switches ? 'flag' : ''}">${r.tab_switches || 0}</td></tr>`).join('')}
</tbody></table><script>setTimeout(()=>print(),600)<\/script></body></html>`;
  const w = window.open('', '_blank');
  if (!w) { toast('পপ-আপ বন্ধ আছে। CSV নামাও।', 'bad'); return; }
  w.document.write(html); w.document.close();
}

// ---------------------------------------------------------------- question lab
let bank = null;
const loadBank = async () => (bank ||= await fetch('bank/bank.json').then(r => r.json()));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// add(list) puts new questions into the editor: [{section_key, body, options, correct, explanation, source}]
export function questionLab(ed, add) {
  const secs = ed.exam.sections;
  let level = 'moderate';
  const pane = h('div', { class: 'lab-pane' });
  const card = h('details', { class: 'card' },
    h('summary', {}, h('b', {}, 'প্রশ্ন ল্যাব'), h('span', { class: 'small muted' }, ' নিজে লেখো, ব্যাংক থেকে নাও বা AI দিয়ে বানাও')),
    h('div', { style: 'margin-top:12px' },
      h('div', { class: 'lab-tabs' }, seg([['write', 'নিজে লেখো'], ['bank', 'ব্যাংক থেকে'], ['ai', 'AI নতুন']], 'bank', v => show(v))),
      pane));

  const secSelect = () => h('select', {}, ...secs.map(s => h('option', { value: s.key }, s.name_bn || s.name)));
  const levelSeg = () => h('div', { class: 'lab-row' }, h('span', { class: 'small muted' }, 'লেভেল'),
    seg([['easy', 'সহজ'], ['moderate', 'মাঝারি'], ['difficult', 'কঠিন']], level, v => { level = v; }));
  const have = key => ed.qs.filter(q => q.section_key === key).length;
  const need = key => Math.max(0, (secs.find(s => s.key === key)?.count || 0) - have(key));

  function chapterBox(sel) {
    const box = h('div', { class: 'lab-ch' });
    const fill = () => {
      box.innerHTML = '';
      const subj = subjOf(secs.find(s => s.key === sel.value) || {});
      if (!subj) { box.append(h('div', { class: 'lab-note' }, 'এই বিষয়ের অধ্যায় তালিকা নেই।')); return; }
      for (const [code, name] of CHAPTERS[subj]) box.append(h('label', { class: 'small', style: 'display:flex;gap:8px;padding:4px 0' }, h('input', { type: 'checkbox', value: code }), name));
    };
    sel.addEventListener('change', fill); fill();
    return { el: box, picked: () => [...box.querySelectorAll('input:checked')].map(i => i.value), subj: () => subjOf(secs.find(s => s.key === sel.value) || {}) };
  }

  function writePane() {
    const sel = secSelect();
    const body = h('textarea', { placeholder: 'প্রশ্ন (LaTeX চলবে, যেমন $v=u+at$)', rows: 3 });
    const opts = [0, 1, 2, 3].map(i => h('input', { type: 'text', placeholder: `অপশন ${'কখগঘ'[i]}` }));
    const right = h('select', {}, ...[0, 1, 2, 3].map(i => h('option', { value: i }, `সঠিক: ${'কখগঘ'[i]}`)));
    const sol = h('textarea', { placeholder: 'সমাধান (ঐচ্ছিক)', rows: 2 });
    return [h('div', { class: 'lab-row' }, sel, right), body, ...opts, sol,
      h('button', { class: 'btn', onclick: () => {
        if (!body.value.trim() || opts.some(o => !o.value.trim())) return toast('প্রশ্ন আর চারটি অপশন লেখো।', 'bad');
        add([{ section_key: sel.value, body: body.value.trim(), options: opts.map(o => o.value.trim()), correct: Number(right.value), explanation: sol.value.trim() }]);
        body.value = ''; sol.value = ''; opts.forEach(o => { o.value = ''; }); body.focus();
      } }, 'যোগ করো')];
  }

  function bankPane() {
    const sel = secSelect();
    const ch = chapterBox(sel);
    const n = h('input', { type: 'number', min: 1, max: 100, value: Math.max(1, need(sel.value)) || 10 });
    sel.addEventListener('change', () => { n.value = Math.max(1, need(sel.value)) || 10; });
    const uni = h('select', {}, h('option', { value: '' }, 'সব বিশ্ববিদ্যালয়'),
      ...[['jnu', 'জবি'], ['agri', 'কৃষি গুচ্ছ'], ['gst', 'জিএসটি'], ['ju', 'জাবি'], ['med', 'মেডিকেল']].map(([v, l]) => h('option', { value: v }, l)));
    const info = h('div', { class: 'lab-note' });
    const take = async ai => {
      const b = await loadBank();
      const subj = ch.subj();
      if (!subj) return toast('এই বিষয়ের প্রশ্ন ব্যাংকে নেই।', 'bad');
      const chs = new Set(ch.picked());
      const sets = new Set(b.sets.filter(s => !uni.value || s.uni === uni.value).map(s => s.id));
      const used = new Set(ed.qs.map(q => (q.body || '').trim()));
      let pool = b.questions.filter(q => q.s === subj && sets.has(q.set) && (!chs.size || chs.has(q.ch)) && !used.has(q.q.trim()));
      const want = Math.max(1, Math.min(100, Number(n.value) || 1));
      if (!pool.length) { info.textContent = 'এই বাছাইয়ে ব্যাংকে প্রশ্ন নেই।'; return; }
      let chosen;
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
      const setLabel = Object.fromEntries(b.sets.map(s => [s.id, s.label]));
      add(chosen.map(q => ({ section_key: sel.value, body: q.q, options: q.o, correct: q.a, explanation: q.x || '', source: setLabel[q.set] })));
      info.textContent = `${bnNum(chosen.length)}টি প্রশ্ন যোগ হয়েছে (ব্যাংকে মিলেছে ${bnNum(pool.length)}টি)। সেভ করতে ভুলো না।`;
    };
    return [h('div', { class: 'lab-row' }, sel, uni), h('div', { class: 'lab-note' }, 'অধ্যায় (কিছু না বাছলে সব)'), ch.el,
      h('div', { class: 'lab-row' }, h('span', { class: 'small muted' }, 'কয়টি'), n), levelSeg(),
      h('div', { class: 'lab-row' },
        h('button', { class: 'btn ghost', onclick: () => take(false) }, 'র‍্যান্ডম নাও'),
        h('button', { class: 'btn', onclick: () => take(true) }, 'AI বেছে দিক')),
      info];
  }

  function aiPane() {
    const sel = secSelect();
    const ch = chapterBox(sel);
    const n = h('input', { type: 'number', min: 1, max: 15, value: Math.min(15, Math.max(1, need(sel.value)) || 10) });
    const info = h('div', { class: 'lab-note' });
    const btn = h('button', { class: 'btn', onclick: async () => {
      const subj = ch.subj();
      if (!subj) return toast('এই বিষয়ের জন্য AI প্রশ্ন বানাতে পারবে না।', 'bad');
      const picked = ch.picked();
      const chapters = (picked.length ? picked : CHAPTERS[subj].map(([c]) => c)).map(code => ({ code, name: CHAPTER_NAME[code] }));
      const want = Math.max(1, Math.min(15, Number(n.value) || 10));
      const b = await loadBank();
      const examples = shuffle(b.questions.filter(q => q.s === subj)).slice(0, 8).map(q => ({ q: q.q, o: q.o }));
      btn.disabled = true;
      const t0 = Date.now();
      const tick = setInterval(() => { info.textContent = `AI বানাচ্ছে… ${bnNum(Math.round((Date.now() - t0) / 1000))} সেকেন্ড`; }, 500);
      try {
        const out = await callHelper({ mode: 'paper', exam_id: ed.exam.id, level, uni: ed.exam.title, want: [{ s: subj, n: want, chapters }], examples });
        const qs = out.questions || [];
        if (!qs.length) throw new Error('AI কোনো প্রশ্ন দেয়নি। আবার চেষ্টা করো।');
        add(qs.map(q => ({ section_key: sel.value, body: q.q, options: q.o, correct: q.a, explanation: q.x || '', source: 'AI' })));
        info.textContent = `${bnNum(qs.length)}টি নতুন প্রশ্ন যোগ হয়েছে। দেখে নিয়ে সেভ করো।`;
      } catch (err) { info.textContent = errText(err); toast(errText(err), 'bad'); }
      finally { clearInterval(tick); btn.disabled = false; }
    } }, 'AI দিয়ে বানাও');
    return [sel, h('div', { class: 'lab-note' }, 'অধ্যায় (কিছু না বাছলে পুরো সিলেবাস)'), ch.el,
      h('div', { class: 'lab-row' }, h('span', { class: 'small muted' }, 'কয়টি (১৫ পর্যন্ত)'), n), levelSeg(), btn, info];
  }

  function show(v) {
    pane.innerHTML = '';
    pane.append(...(v === 'write' ? writePane() : v === 'ai' ? aiPane() : bankPane()));
  }
  show('bank');
  return card;
}
