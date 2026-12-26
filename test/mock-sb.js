// A pretend Supabase for test/admin-sim.html: the real editor runs on it, with no sign-in and no real data.
// The AI answers are made up here, so every menu and button can be tried on a phone screen.
const wait = ms => new Promise(r => setTimeout(r, ms));
const uid = () => crypto.randomUUID();
const EXAM = 'e1';
const sec = (key, name, name_bn, group = null) => ({ key, name, name_bn, count: 3, group });
const db = {
  ex_profiles: [{ id: 'u1', full_name: 'Demo Examiner', role: 'owner', suspended: false }],
  ex_formats: [{ id: 'jnu_a', name: 'Jagannath University A unit (Science)', name_bn: 'জগন্নাথ বিশ্ববিদ্যালয় ‘এ’ ইউনিট', info: 'Test format',
    duration_min: 60, marks_correct: 1, marks_wrong: 0.25, sort_order: 1, option_labels: 'bn', pick_groups: { opt: 1 },
    sections: [sec('physics', 'Physics', 'পদার্থবিজ্ঞান'), sec('chemistry', 'Chemistry', 'রসায়ন'), sec('math', 'Mathematics', 'গণিত', 'opt'), sec('biology', 'Biology', 'জীববিজ্ঞান', 'opt')] }],
  ex_exams: [],
  ex_questions: [],
  ex_keys: [],
  ex_attempts: [{ id: 'a1', exam_id: EXAM }],
};
db.ex_exams.push({ id: EXAM, format_id: 'jnu_a', title: 'JnU A unit Model Test 1', instructions: '', duration_min: 60, marks_correct: 1, marks_wrong: 0.25,
  sections: db.ex_formats[0].sections, pick_groups: { opt: 1 }, option_labels: 'bn', status: 'draft', show_answers_after: true, created_by: 'u1',
  created_at: new Date().toISOString() });
const here = new URL('.', import.meta.url).href;
// Exam and result test pages: the exam is open, and the one sitting is kept for this tab.
const SIT = 'mock_sitting';
const sitting = () => JSON.parse(sessionStorage.getItem(SIT) || 'null');
const saveSitting = v => sessionStorage.setItem(SIT, JSON.stringify(v));
if (new URLSearchParams(location.search).get('pub') === '1') db.ex_exams[0].status = 'published';
if (sitting()) db.ex_attempts.push(sitting());
const Q = (n, section_key, body, options, correct, extra = {}) => {
  const id = `q${n}`; // fixed ids, so the exam and result test pages agree
  db.ex_questions.push({ id, exam_id: EXAM, number: n, section_key, body, options, image_url: null, body_as_image: false, ...extra });
  if (correct != null) db.ex_keys.push({ question_id: id, correct, explanation: '' });
};
Q(1, 'physics', 'একটি গাড়ি $5\\,\\text{s}$ এ $100\\,\\text{m}$ যায়। গাড়ির বেগ কত?', ['$10\\,\\text{m/s}$', '$20\\,\\text{m/s}$', '$25\\,\\text{m/s}$', '$50\\,\\text{m/s}$'], 1);
Q(2, 'physics', 'বেগের সূত্র কোনটি? $v = \\frac{d}{t$', ['$v=dt$', '$v=\\frac{d}{t}$', '$v=\\frac{t}{d}$', '$v=d+t$'], 1);
Q(3, 'physics', 'নিচের বর্তনীতে তুল্য রোধ কত?', ['$2\\,\\Omega$', '$3\\,\\Omega$', '$6\\,\\Omega$', '$9\\,\\Omega$'], 0, { image_url: here + 'fig-circuit-drawn.svg#exam/q3-tikz-1.png' });
Q(4, 'physics', 'আলোর বেগ শূন্য মাধ্যমে কত?', ['$3\\times10^8\\,\\text{m/s}$', '$3\\times10^6\\,\\text{m/s}$', '', '$3\\times10^5\\,\\text{km/h}$'], 0);
Q(5, 'physics', 'একটি গাড়ি $5\\,\\text{s}$ এ $100\\,\\text{m}$ যায়। গাড়ির বেগ কত?', ['$10\\,\\text{m/s}$', '$20\\,\\text{m/s}$', '$25\\,\\text{m/s}$', '$50\\,\\text{m/s}$'], 1);
Q(6, 'chemistry', 'পানির রাসায়নিক সংকেত কোনটি?', ['$\\text{H}_2\\text{O}_2$', '$\\text{HO}$', '$\\text{H}_2\\text{O}$', '$\\text{OH}^-$'], 0);
Q(7, 'chemistry', 'NaCl এর মোলার ভর কত?', ['$58.5\\,\\text{g/mol}$', '$40\\,\\text{g/mol}$', '$36.5\\,\\text{g/mol}$', '$23\\,\\text{g/mol}$'], null);
Q(8, 'chemistry', 'কোনটি নিষ্ক্রিয় গ্যাস?', ['Ne', 'N', 'O', 'Cl'], 0);
Q(9, 'chemistry', 'pH 7 হলে দ্রবণটি কেমন?', ['অম্লীয়', 'ক্ষারীয়', 'নিরপেক্ষ', 'লবণাক্ত'], 2);
Q(10, 'math', '$x^2-5x+6=0$ সমীকরণের মূলদ্বয় কত?', ['$2, 3$', '$-2, -3$', '$1, 6$', '$-1, 6$'], 0);
Q(11, 'math', 'নিচের কোন লেখচিত্রটি $y=x^2$ এর?', [`[fig:${here}optA.svg]`, `[fig:${here}optB.svg]`, `[fig:${here}optC.svg]`, `[fig:${here}optD.svg]`], 0);
Q(12, 'math', '$\\int_0^1 2x\\,dx$ এর মান কত?', ['$0$', '$1$', '$2$', '$\\frac{1}{2}$'], 1);
Q(13, 'math', '$\\log_{10} 1000$ = ?', ['$2$', '$3$', '$10$', '$100$'], 1);
Q(14, 'biology', 'কোষের শক্তিঘর কোনটি?', ['রাইবোসোম', 'মাইটোকন্ড্রিয়া', 'গলগি বস্তু', 'নিউক্লিয়াস'], 1);
Q(15, 'biology', 'DNA এর পূর্ণরূপ কী?', ['Deoxyribonucleic acid', 'Diribonucleic acid', 'Deoxyribose acid', ''], 0);

// what the "AI" believes, by a piece of the question
const TRUTH = [[/বেগের সূত্র/, 1], [/আলোর বেগ/, 0], [/পানির রাসায়নিক/, 2], [/NaCl/, 0], [/DNA/, 0], [/গাড়ির বেগ/, 1], [/তুল্য রোধ/, 0], [/নিষ্ক্রিয়/, 0], [/pH 7/, 2],
  [/x\^2-5x/, 0], [/y=x\^2/, 0], [/int_0/, 1], [/log_\{10\}/, 1], [/শক্তিঘর/, 1]];
const truth = b => (TRUTH.find(([re]) => re.test(b || '')) || [null, 1])[1];
const BN = ['ক', 'খ', 'গ', 'ঘ'];
const problemsOf = q => {
  const p = [];
  const b = q.body || '';
  if ((b.match(/\{/g) || []).length !== (b.match(/\}/g) || []).length) p.push('LaTeX ভাঙা: বন্ধনী মেলেনি');
  q.options.forEach((o, k) => { if (!(o || '').trim()) p.push(`অপশন ${BN[k]} খালি`); });
  const t = truth(b);
  if (q.answer != null && q.answer !== t) p.push(`উত্তর সম্ভবত ${BN[t]}`);
  return p;
};
const FILL = { 'আলোর বেগ': '$3\\times10^{10}\\,\\text{cm/s}$', DNA: 'Dinucleic acid' };
const usage = { used_today: 7, limit: 200 };
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect x="20" y="20" width="160" height="60" fill="none" stroke="#000" stroke-width="3"/><text x="100" y="58" font-size="16" text-anchor="middle">6Ω ∥ 3Ω</text></svg>';

async function ai(body) {
  await wait(600 + Math.random() * 600);
  const m = body.mode;
  if (m === 'paper') return { ...usage, questions: body.want.flatMap(w => Array.from({ length: w.n }, (_, k) => ({
    s: w.s, ch: w.chapters[k % w.chapters.length].code,
    q: `AI প্রশ্ন ${k + 1}: $2+${k}$ এর মান কত?`, o: [`$${k + 1}$`, `$${k + 2}$`, `$${k + 3}$`, `$${k + 4}$`], a: 1,
    x: `এখানে,\n$a = 2$\nআমরা জানি,\n$a + ${k} = ${k + 2}$\nউত্তর: (খ)` }))) };
  if (m === 'audit') return { ...usage, items: body.questions.map(q => ({ i: q.i, answer: truth(q.body), problems: problemsOf(q).filter(p => !/^উত্তর/.test(p)) })) };
  if (m === 'repair') return { ...usage, items: body.questions.map(q => {
    const changed = [], left = [];
    let b = q.body;
    if ((b.match(/\{/g) || []).length !== (b.match(/\}/g) || []).length) { b = b.replace('\\frac{d}{t$', '\\frac{d}{t}$'); changed.push('LaTeX বন্ধনী ঠিক করা হলো'); }
    const options = q.options.map((o, k) => {
      if ((o || '').trim()) return o;
      const key = Object.keys(FILL).find(x => b.includes(x));
      if (key) { changed.push(`অপশন ${BN[k]} লেখা হলো`); return FILL[key]; }
      left.push(`অপশন ${BN[k]} পড়া যায়নি`); return '';
    });
    return { i: q.i, body: b, options, answer: truth(b), changed, left };
  }) };
  if (m === 'fix') return { ...usage, message: 'Text corrected.', questions: [{ stem: 'নিচের বর্তনীতে তুল্য রোধ কত?', uddipok: null,
    options: ['$2\\,\\Omega$', '$3\\,\\Omega$', '$6\\,\\Omega$', '$9\\,\\Omega$'], answer: 0, figure_box: null, diagram_svg: SVG }] };
  if (m === 'suggest') {
    const picks = [];
    for (const s of body.sections) body.questions.filter(q => q.section === s.key && q.answered && q.complete).slice(0, s.count).forEach(q => picks.push(q.i));
    return { ...usage, picks, message: 'Picked complete questions with answers.' };
  }
  if (m === 'explain') return { ...usage, items: body.questions.map(q => ({ i: q.i, answer: q.correct ?? truth(q.body),
    explanation: 'এখানে,\n$d = 100\\,\\text{m}$, $t = 5\\,\\text{s}$\n\nআমরা জানি,\n$v = \\dfrac{d}{t}$\n$= \\dfrac{100}{5}$\n$= 20\\,\\text{m/s}$' })) };
  if (m === 'make') return { ...usage, message: '', questions: [0, 1, 2].map(k => ({ number: k + 1, subject: 'physics', uddipok: null,
    stem: ['একটি বস্তুর ভর $2\\,\\text{kg}$ ও ত্বরণ $3\\,\\text{m/s}^2$ হলে বল কত?', 'নিউটনের দ্বিতীয় সূত্র কোনটি?', 'কাজের একক কী?'][k],
    options: [['$6\\,\\text{N}$', '$5\\,\\text{N}$', '$1.5\\,\\text{N}$', '$9\\,\\text{N}$'], ['$F=ma$', '$F=mv$', '$F=m/a$', '$F=a/m$'], ['জুল', 'ওয়াট', 'নিউটন', 'প্যাসকেল']][k],
    answer: 0, question_box: null, figure_box: null })) };
  if (m === 'draw') return { ...usage, items: body.questions.map(q => ({ i: q.i, diagram_svg: SVG })) };
  if (m === 'boxes') return { ...usage, items: [] };
  if (m === 'check') return { ...usage, message: '', questions: body.items.map(() => null).filter(Boolean) };
  return { ...usage, error: `mock: no answer for ${m}` };
}

// ---- query builder
class Query {
  constructor(t) { this.t = t; this.f = []; this.op = 'select'; this.one = null; this.payload = null; this.ret = false; }
  select() { if (this.op !== 'select') this.ret = true; return this; }
  eq(c, v) { this.f.push(r => r[c] === v); return this; }
  in(c, v) { this.f.push(r => v.includes(r[c])); return this; }
  or() { return this; }
  order(c, o = {}) { this.sort = [c, o.ascending !== false]; return this; }
  limit() { return this; }
  single() { this.one = 'single'; return this; }
  maybeSingle() { this.one = 'maybe'; return this; }
  insert(p) { this.op = 'insert'; this.payload = [].concat(p); return this; }
  upsert(p, o = {}) { this.op = 'upsert'; this.payload = [].concat(p); this.key = (o.onConflict || 'id').split(',')[0]; return this; }
  update(p) { this.op = 'update'; this.payload = p; return this; }
  delete() { this.op = 'delete'; return this; }
  run() {
    const rows = db[this.t] ||= [];
    const match = r => this.f.every(f => f(r));
    let out;
    if (this.op === 'insert') { out = this.payload.map(p => ({ id: uid(), created_at: new Date().toISOString(), ...p })); rows.push(...out); }
    else if (this.op === 'upsert') {
      out = this.payload.map(p => { const i = rows.findIndex(r => r[this.key] === p[this.key]); if (i >= 0) { rows[i] = { ...rows[i], ...p }; return rows[i]; } const n = { ...p }; rows.push(n); return n; });
    } else if (this.op === 'update') { out = rows.filter(match); out.forEach(r => Object.assign(r, this.payload)); }
    else if (this.op === 'delete') { out = rows.filter(match); db[this.t] = rows.filter(r => !match(r)); }
    else {
      out = rows.filter(match).map(r => ({ ...r }));
      if (this.sort) { const [c, asc] = this.sort; out.sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1)); }
    }
    if (this.op !== 'select' && !this.ret && !this.one) return { data: null, error: null };
    if (this.one === 'single') return out.length === 1 ? { data: out[0], error: null } : { data: null, error: { message: 'Row not found' } };
    if (this.one === 'maybe') return { data: out[0] || null, error: null };
    return { data: out, error: null };
  }
  then(res, rej) { return wait(120).then(() => this.run()).then(res, rej); }
}

const files = new Map();
const storage = { from: () => ({
  async list(prefix) { return { data: [...files.keys()].filter(k => k.startsWith(prefix + '/')).map(k => ({ name: k.slice(prefix.length + 1) })), error: null }; },
  async upload(path, blob) { await wait(150); files.set(path, URL.createObjectURL(blob)); return { data: { path }, error: null }; },
  async remove(paths) { paths.forEach(p => files.delete(p)); return { data: [], error: null }; },
  getPublicUrl(path) { return { data: { publicUrl: `${files.get(path) || 'about:blank'}#${path}` } }; },
}) };

const user = { id: 'u1', email: 'demo@example.com', user_metadata: { full_name: 'Demo Examiner' } };
globalThis.__MOCK_SB__ = {
  auth: {
    async getSession() { return { data: { session: { user } } }; },
    onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
    async signOut() {}, async signInWithOAuth() { return {}; },
  },
  from: t => new Query(t),
  async rpc(name, args = {}) {
    await wait(120);
    if (name === 'ex_server_time') return { data: new Date().toISOString(), error: null };
    if (name === 'ex_start_attempt') {
      const e = db.ex_exams[0];
      const a = { id: 't1', exam_id: e.id, user_id: 'u1', started_at: new Date().toISOString(), finished_at: null,
        deadline: new Date(Date.now() + e.duration_min * 60000).toISOString(),
        sections: e.sections.filter(s => !s.group || args.p_sections.includes(s.key)).map(s => s.key), answers: {} };
      saveSitting(a); db.ex_attempts.push(a); return { data: a, error: null };
    }
    if (name === 'ex_submit_answer') {
      const a = sitting();
      if (a.finished_at) return { data: null, error: { message: 'Already submitted.' } };
      if (a.answers[args.p_question] != null) return { data: null, error: { message: 'This answer is locked.' } };
      a.answers[args.p_question] = args.p_choice; saveSitting(a); return { data: { choice: args.p_choice }, error: null };
    }
    if (name === 'ex_finish_attempt') { const a = sitting(); a.finished_at = new Date().toISOString(); saveSitting(a); return { data: { id: a.id }, error: null }; }
    if (name === 'ex_get_result') {
      const a = sitting(), e = db.ex_exams[0];
      if (!a) return { data: null, error: { message: 'No sitting yet. Open exam-sim.html first.' } };
      const items = db.ex_questions.filter(q => a.sections.includes(q.section_key)).sort((x, y) => x.number - y.number).map(q => {
        const k = db.ex_keys.find(k => k.question_id === q.id) || {};
        return { ...q, choice: a.answers[q.id] ?? null, correct: k.correct ?? null, explanation: k.explanation || '' };
      });
      const tally = list => {
        const correct = list.filter(i => i.choice != null && i.choice === i.correct).length;
        const skipped = list.filter(i => i.choice == null).length, wrong = list.length - correct - skipped;
        return { correct, wrong, skipped, total: list.length, marks: correct * e.marks_correct - wrong * e.marks_wrong };
      };
      const all = tally(items);
      return { data: { exam: e, items, rank: 1, total_finished: 3, full_marks: items.length * e.marks_correct,
        attempt: { ...a, score: all.marks, correct: all.correct, wrong: all.wrong, skipped: all.skipped,
          details: { sections: a.sections.map(k => ({ section: k, ...tally(items.filter(i => i.section_key === k)) })) } } }, error: null };
    }
    if (name === 'ex_exam_stats') return { data: [{ exam_id: EXAM, finished: 2, started: 3 }], error: null };
    if (name === 'ex_exam_results') return { data: [
      { rank: 1, name: 'Rahim', score: 9.5, correct: 10, wrong: 2, skipped: 0, finished_at: new Date().toISOString(), attempt_id: 'a1' },
      { rank: 2, name: 'Karim', score: 6.25, correct: 7, wrong: 3, skipped: 2, finished_at: new Date().toISOString(), attempt_id: 'a2' },
      { rank: null, name: 'Nadia', finished_at: null, attempt_id: 'a3' }], error: null };
    if (name === 'ex_rescore_exam') return { data: 2, error: null };
    return { data: null, error: null };
  },
  storage,
  functions: { async invoke(fn, { body }) { try { const d = await ai(body); return d.error ? { data: null, error: { message: d.error } } : { data: d, error: null }; } catch (e) { return { data: null, error: e }; } } },
};
globalThis.__MOCK_DB__ = db;
