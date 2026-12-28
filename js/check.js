// Checking written answers: the examiner opens each page, marks it by hand with a pen, and gives marks.
import { $, h, sb, configured, getUser, getProfile, renderTopbar, toast, errText, bnNum, fmtMarks, qparam, isExaminer, icon, ask } from './common.js';
import { mathEl } from './math.js';

const app = $('#app');
const BUCKET = 'answers';
const COLORS = ['#d6202f', '#1a7f4b', '#2b50d8'];
let rows = [], at = 0;

async function main() {
  const user = configured ? await getUser() : null, profile = await getProfile(user);
  renderTopbar(user, profile); app.replaceChildren();
  if (!isExaminer(profile)) { app.append(h('div', { class: 'card warn' }, 'এই পাতা পরীক্ষকের জন্য।')); return; }
  const exam = qparam('exam');
  const { data, error } = await sb.rpc('ex_written_list', { p_exam: exam });
  if (error) throw error;
  rows = data;
  app.append(h('a', { class: 'backlink', href: `admin.html?exam=${exam}&tab=res` }, '← ফলাফল'));
  if (!rows.length) { app.append(h('div', { class: 'empty' }, h('p', {}, 'দেখার মতো লিখিত উত্তর নেই।'))); return; }
  const first = rows.findIndex(r => !r.checked_at);
  at = first < 0 ? 0 : first;
  app.append(h('div', { id: 'ck' }));
  open(at);
}

const urls = async paths => { const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(paths, 3600); if (error) throw error; return data.map(d => d.signedUrl); };

async function open(i) {
  at = i;
  const r = rows[i], box = $('#ck'), left = rows.filter(x => !x.checked_at).length;
  const pick = h('select', { 'aria-label': 'উত্তর বেছে নিন', onchange: async ev => { if (await leave()) open(Number(ev.target.value)); else ev.target.value = at; } }, ...rows.map((x, k) => h('option', { value: k, selected: k === i }, `${x.checked_at ? '✓ ' : ''}প্রশ্ন ${bnNum(x.number)} · ${x.name}`)));
  const pages = h('div', { class: 'ck-pages' }, h('div', { class: 'center' }, h('span', { class: 'spin' })));
  const marks = h('input', { type: 'number', min: 0, max: r.full_marks, step: 0.25, inputmode: 'decimal', value: r.marks ?? '', 'aria-label': 'নম্বর' }), comment = h('textarea', { rows: 2, maxlength: 1000, placeholder: 'মন্তব্য (ঐচ্ছিক)' }, r.comment || '');
  const quick = [0, 0.25, 0.5, 0.75, 1].map(k => Math.round(r.full_marks * k * 4) / 4);
  const sheets = [];
  let dirty = false;
  const leave = async () => !dirty || ask('সেভ না করে যাবেন?', 'এই পাতার দাগ আর নম্বর হারিয়ে যাবে।', 'হ্যাঁ, যান', { danger: true });
  marks.oninput = comment.oninput = () => { dirty = true; };
  const step = async d => { const n = at + d; if (n >= 0 && n < rows.length && await leave()) open(n); };
  const saveBtn = h('button', { class: 'btn big', onclick: async () => {
    const m = Number(marks.value);
    if (marks.value === '' || !(m >= 0 && m <= r.full_marks)) { toast(`০ থেকে ${bnNum(fmtMarks(r.full_marks))} এর মধ্যে নম্বর দিন।`, 'bad'); marks.focus(); return; }
    saveBtn.disabled = true;
    try {
      const marked = [...(r.marked || [])];
      if (sheets.some(s => s.changed())) {
        for (const [k, s] of sheets.entries()) {
          if (!s.changed() && marked[k]) continue;
          const path = `${r.attempt_id}/m-${crypto.randomUUID()}.jpg`, { error } = await sb.storage.from(BUCKET).upload(path, await s.blob(), { contentType: 'image/jpeg' });
          if (error) throw error; marked[k] = path;
        }
      }
      const { error } = await sb.rpc('ex_mark_written', { p_attempt: r.attempt_id, p_question: r.question_id, p_marks: m, p_comment: comment.value.trim() || null, p_marked: marked });
      if (error) throw error;
      Object.assign(r, { marks: m, comment: comment.value.trim(), marked, checked_at: new Date().toISOString() }); dirty = false;
      const next = rows.findIndex((x, k) => k > at && !x.checked_at), any = next < 0 ? rows.findIndex(x => !x.checked_at) : next;
      toast(any < 0 ? 'সব খাতা দেখা শেষ' : 'সেভ হয়েছে', 'good'); open(any < 0 ? at : any);
    } catch (e) { toast(errText(e), 'bad'); saveBtn.disabled = false; }
  } }, 'সেভ করে পরেরটি');
  box.replaceChildren(h('div', { class: 'ck-top' }, h('button', { class: 'btn ghost small', disabled: !i, 'aria-label': 'আগেরটি', onclick: () => step(-1) }, '‹'), pick, h('button', { class: 'btn ghost small', disabled: i === rows.length - 1, 'aria-label': 'পরেরটি', onclick: () => step(1) }, '›'), h('span', { class: `badge ${left ? 'warn' : 'good'}` }, left ? `বাকি ${bnNum(left)}` : 'সব দেখা')),
    h('div', { class: 'ck' }, h('div', { class: 'ck-main' }, h('div', { class: 'card ck-q' }, h('div', { class: 'qtop' }, h('span', { class: 'qnum' }, `${bnNum(r.number)}.`), h('div', { class: 'qtext' }, mathEl('div', { class: 'qbody' }, r.body), r.image_url ? h('img', { class: 'qimg', src: r.image_url, alt: '' }) : null)),
      r.model ? h('details', { class: 'plain' }, h('summary', {}, 'নমুনা উত্তর'), mathEl('div', { class: 'pr-sol small' }, r.model)) : null), pages),
    h('div', { class: 'card ck-side' }, h('b', {}, r.name), h('div', { class: 'ck-marks' }, marks, h('span', {}, `/ ${bnNum(fmtMarks(r.full_marks))}`)), h('div', { class: 'chips' }, ...[...new Set(quick)].map(q => h('button', { class: 'chip', onclick: () => { marks.value = q; dirty = true; } }, bnNum(fmtMarks(q))))), comment, saveBtn)));
  scrollTo(0, 0);
  try {
    if (!r.pages?.length) { pages.replaceChildren(h('div', { class: 'empty' }, h('p', {}, 'কোনো পাতা জমা দেয়নি।'))); return; }
    // go on from the marked copy when there is one
    const links = await urls(r.pages.map((p, k) => r.marked?.[k] || p));
    const imgs = await Promise.all(links.map(u => new Promise((ok, bad) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => ok(im); im.onerror = () => bad(new Error('ছবিটি খোলা যায়নি।')); im.src = u; })));
    if (at !== i) return;
    const tool = toolbar();
    pages.replaceChildren(tool.el, ...imgs.map(im => { const s = paper(im, tool, () => { dirty = true; }); sheets.push(s); return s.el; }));
  } catch (e) { pages.replaceChildren(h('div', { class: 'card warn' }, errText(e))); }
}

// Pen, tick, cross, circle, text and eraser, shared by all pages of the answer.
function toolbar() {
  const t = { tool: 'pen', color: COLORS[0], last: null };
  const TOOLS = [['pen', 'pen', 'কলম'], ['tick', 'tick', 'ঠিক'], ['cross', 'cross', 'ভুল'], ['text', 'text', 'লেখা'], ['erase', 'eraser', 'মোছা'], ['hand', 'eye', 'শুধু দেখা']];
  const btns = TOOLS.map(([k, ic, name]) => h('button', { class: `ck-t${k === t.tool ? ' on' : ''}`, title: name, 'aria-label': name, onclick: ev => { t.tool = k; btns.forEach(b => b.classList.toggle('on', b === ev.currentTarget)); document.querySelectorAll('.ck-canvas').forEach(c => { c.style.touchAction = k === 'hand' ? 'auto' : 'none'; }); } }, icon(ic)));
  const cols = COLORS.map((c, i) => h('button', { class: `ck-c${i ? '' : ' on'}`, style: `--c:${c}`, 'aria-label': ['লাল', 'সবুজ', 'নীল'][i], onclick: ev => { t.color = c; cols.forEach(b => b.classList.toggle('on', b === ev.currentTarget)); } }));
  t.el = h('div', { class: 'ck-tools' }, ...btns, h('span', { class: 'ck-sep' }), ...cols, h('span', { class: 'ck-sep' }), h('button', { class: 'ck-t', title: 'ফেরান', 'aria-label': 'ফেরান', onclick: () => t.last?.undo() }, icon('undo')));
  return t;
}

// One page: the photo with the examiner's marks drawn over it. Marks are kept as strokes, so each can be undone or rubbed out.
function paper(img, t, touch) {
  const c = h('canvas', { class: 'ck-canvas' }); c.width = img.naturalWidth; c.height = img.naturalHeight; c.style.touchAction = 'none';
  const x = c.getContext('2d'), unit = c.width / 100, items = [];
  let cur = null, changed = false;
  const draw = m => {
    x.strokeStyle = x.fillStyle = m.c; x.lineCap = x.lineJoin = 'round'; x.lineWidth = unit * 0.45;
    if (m.k === 'pen') { x.beginPath(); m.p.forEach((q, i) => { if (!i) x.moveTo(q[0], q[1]); else { const o = m.p[i - 1]; x.quadraticCurveTo(o[0], o[1], (o[0] + q[0]) / 2, (o[1] + q[1]) / 2); } }); const e = m.p.at(-1); x.lineTo(e[0] + 0.1, e[1]); x.stroke(); }
    const [a, b] = m.p[0], s = unit * 3.2;
    if (m.k === 'tick') { x.lineWidth = unit * 0.7; x.beginPath(); x.moveTo(a - s, b); x.lineTo(a - s * 0.2, b + s * 0.8); x.lineTo(a + s * 1.3, b - s); x.stroke(); }
    if (m.k === 'cross') { x.lineWidth = unit * 0.7; x.beginPath(); x.moveTo(a - s * 0.7, b - s * 0.7); x.lineTo(a + s * 0.7, b + s * 0.7); x.moveTo(a + s * 0.7, b - s * 0.7); x.lineTo(a - s * 0.7, b + s * 0.7); x.stroke(); }
    if (m.k === 'text') { x.font = `600 ${unit * 3.4}px 'Hind Siliguri', sans-serif`; x.textBaseline = 'middle'; x.fillText(m.t, a, b, c.width - a); }
  };
  const paint = () => { x.drawImage(img, 0, 0); items.forEach(draw); };
  const pos = ev => { const r = c.getBoundingClientRect(); return [(ev.clientX - r.left) * c.width / r.width, (ev.clientY - r.top) * c.height / r.height]; };
  const mark = () => { changed = true; t.last = api; touch(); };
  const rub = p => { const i = items.findLastIndex(m => m.p.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < unit * 3)); if (i >= 0) { items.splice(i, 1); mark(); paint(); } };
  c.addEventListener('pointerdown', ev => {
    if (t.tool === 'hand' || ev.button) return;
    ev.preventDefault(); const p = pos(ev);
    if (t.tool === 'text') {
      const r = c.getBoundingClientRect(), inp = h('input', { type: 'text', class: 'ck-text', maxlength: 80, style: `left:${Math.min(ev.clientX - r.left, r.width - 150)}px;top:${ev.clientY - r.top - 20}px;color:${t.color}` });
      const col = t.color; let done = false;
      const end = () => { if (done) return; done = true; if (inp.value.trim()) { items.push({ k: 'text', c: col, p: [p], t: inp.value.trim() }); mark(); paint(); } inp.remove(); };
      inp.addEventListener('blur', end); inp.addEventListener('keydown', e => { if (e.key === 'Enter') end(); });
      el.append(inp); setTimeout(() => inp.focus(), 30); return;
    }
    if (t.tool === 'erase') { rub(p); cur = 'erase'; } else { const m = { k: t.tool, c: t.color, p: [p] }; items.push(m); mark(); paint(); cur = t.tool === 'pen' ? m : null; }
    if (cur) c.setPointerCapture(ev.pointerId);
  });
  c.addEventListener('pointermove', ev => {
    if (!cur) return;
    if (cur === 'erase') return rub(pos(ev));
    for (const e of ev.getCoalescedEvents?.() || [ev]) cur.p.push(pos(e)); paint();
  });
  const up = () => { cur = null; }; c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  const el = h('div', { class: 'ck-page' }, c);
  const api = { el, changed: () => changed && true, undo() { if (items.pop()) { touch(); paint(); } }, blob: () => new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.82)) };
  paint();
  return api;
}
main().catch(e => app.replaceChildren(h('div', { class: 'card warn' }, errText(e))));
