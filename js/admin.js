import { sb, configured, $, $$, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox,
  fmtMarks, toast, errText, labelsFor, qparam, isAdmin, isExaminer } from './common.js';
import { parseQuestions, assignByCount, toAsciiDigits } from './parser.js';
import { aiCard, callHelper, canvasToJpeg, svgToPng, boxToPx, questionCanvas } from './aihelper.js';
import { setMath, hasMath } from './math.js';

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
    app.append(h('div', { class: 'card center' }, h('h2', {}, 'Examiner'), h('button', { class: 'btn big omr', onclick: () => signIn('examiner') }, googleIcon(), 'Sign in as Examiner')));
    return;
  }
  me.profile = profile;
  if (!isExaminer(profile)) {
    const pending = profile?.requested_role === 'examiner';
    app.append(h('div', { class: 'card warn' }, h('h2', {}, 'This account is not an examiner yet'),
      h('p', {}, pending ? 'Your examiner request is waiting for the owner or an admin to approve it.'
        : 'Examiners upload question papers and set exams. Ask to become one, and the owner or an admin will approve it.'),
      pending || profile?.suspended ? null : h('button', { class: 'btn omr', onclick: async () => {
        const { data, error } = await sb.rpc('ex_request_examiner');
        if (error) return toast(errText(error), 'bad');
        toast(data === 'examiner' ? 'You are now an examiner.' : 'Request sent.', 'good');
        setTimeout(() => location.reload(), 900);
      } }, 'Become an examiner')));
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

  let picked = formats?.[0];
  const title = h('input', { type: 'text', placeholder: 'Exam title, e.g. JnU A unit Model Test 1' });
  const neg = negField(() => Number(picked?.marks_correct || 1), Number(picked?.marks_wrong || 0));
  const fmtCards = h('div', { class: 'fmt-grid' }, ...(formats || []).map((f, i) => h('label', { class: 'card fmt-card', style: 'cursor:pointer;margin:0' },
    h('input', { type: 'radio', name: 'fmt', checked: i === 0, onchange: () => { picked = f; neg.set(Number(f.marks_wrong)); } }),
    h('b', {}, ` ${f.name_bn || f.name}`),
    h('div', { class: 'small muted' }, f.info),
    h('div', { class: 'small muted' }, `Source: ${f.source || 'n/a'}`))));

  app.append(
    h('h1', {}, admin ? 'All exams' : 'My exams'),
    h('div', { class: 'card' },
      h('h2', {}, 'New exam'),
      h('p', { class: 'muted small' }, 'Pick a template. The subjects, number of questions, time and marking follow it, and you can change all of them after.'),
      fmtCards,
      h('div', { style: 'margin-top:12px' }, neg.el),
      h('div', { class: 'row', style: 'margin-top:12px' }, title,
        h('button', { class: 'btn', style: 'flex:0', onclick: async () => {
          if (!picked) return;
          const row = {
            format_id: picked.id, title: title.value.trim() || `${picked.name_bn || picked.name} মডেল টেস্ট`,
            duration_min: picked.duration_min, marks_correct: picked.marks_correct, marks_wrong: neg.value(),
            sections: picked.sections, pick_groups: picked.pick_groups, option_labels: picked.option_labels || 'bn',
          };
          const { data, error } = await sb.from('ex_exams').insert(row).select().single();
          if (error) return toast(errText(error), 'bad');
          location.href = `admin.html?exam=${data.id}`;
        } }, 'Create'))));

  const list = h('div', {});
  app.append(h('h2', {}, admin ? 'Every exam on the site' : 'Your exams'), list);
  if (!exams?.length) list.append(h('p', { class: 'muted' }, 'No exams yet.'));
  for (const e of exams || []) {
    const s = st[e.id] || {};
    list.append(h('div', { class: 'card admin-exam' },
      h('div', { class: 't' },
        h('b', {}, e.title), ' ',
        h('span', { class: `badge ${e.status === 'published' ? '' : e.status === 'draft' ? 'warn' : 'gray'}` }, e.status),
        h('div', { class: 'small muted' }, `${s.questions ?? 0} questions, ${s.keyed ?? 0} with answers, ${s.attempts ?? 0} attempts (${s.finished ?? 0} submitted)`
          + (admin && e.created_by && e.created_by !== me.profile.id ? `. Made by ${names[e.created_by] || 'someone else'}` : ''))),
      h('a', { class: 'btn small', href: `admin.html?exam=${e.id}` }, 'Edit'),
      e.status === 'published' ? h('a', { class: 'btn small ghost', href: `exam.html?id=${e.id}` }, 'Open') : null,
      h('button', { class: 'btn small danger', onclick: async () => {
        if (!confirm(`Delete "${e.title}" with all its questions and results?`)) return;
        await removeImages(e.id);
        const { error } = await sb.from('ex_exams').delete().eq('id', e.id);
        if (error) return toast(errText(error), 'bad');
        location.reload();
      } }, 'Delete')));
  }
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
  ed.qs = (qs || []).map(q => ({ ...q, correct: k[q.id]?.correct ?? null, explanation: k[q.id]?.explanation ?? '', saved: true }));
  ed.finished = (stats || []).find(s => s.exam_id === examId)?.finished || 0;
  renderEditor();
}

function sectionOptions() { return ed.exam.sections.map(s => ({ key: s.key, label: s.name_bn || s.name })); }

function renderEditor() {
  const e = ed.exam;
  app.innerHTML = '';
  app.append(h('p', {}, h('a', { href: 'admin.html' }, '← All exams')));

  // status bar
  const statusBtn = e.status === 'published'
    ? h('button', { class: 'btn ghost', onclick: () => setStatus('closed') }, 'Close exam')
    : h('button', { class: 'btn omr', onclick: () => setStatus('published') }, e.status === 'closed' ? 'Open again' : 'Publish');
  app.append(h('div', { class: 'card admin-exam' },
    h('div', { class: 't' }, h('h2', { style: 'margin:0' }, e.title), h('span', { class: `badge ${e.status === 'published' ? '' : 'warn'}` }, e.status),
      ed.finished ? h('span', { class: 'small muted' }, ` ${ed.finished} submitted`) : null),
    e.status === 'published' ? h('a', { class: 'btn ghost', href: `exam.html?id=${e.id}`, target: '_blank' }, 'Open exam page') : null,
    statusBtn));

  app.append(settingsCard(), uploadCard(), keyCard(),
    aiCard({ ed, loadReader, refresh: () => { renderCounts(); renderQuestions(); } }),
    h('div', { id: 'counts' }), questionsToolbar(), h('div', { id: 'qlist' }), resultsCard());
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
  };
  f.wrong = negField(() => Number(f.right.value) || 0, Number(e.marks_wrong));
  const subj = subjectEditor(e);
  return h('details', { class: 'card' },
    h('summary', {}, h('b', {}, 'Exam settings'), h('span', { class: 'small muted' }, ` ${e.duration_min} min, +${fmtMarks(e.marks_correct)} / −${fmtMarks(e.marks_wrong)}`)),
    h('div', { style: 'margin-top:12px' },
      h('label', { class: 'field' }, h('span', {}, 'Title'), f.title),
      h('label', { class: 'field' }, h('span', {}, 'Instructions shown before the exam'), f.instructions),
      h('div', { class: 'row' },
        h('label', { class: 'field' }, h('span', {}, 'Time (minutes)'), f.duration),
        h('label', { class: 'field' }, h('span', {}, 'Marks for a right answer'), f.right),
        h('label', { class: 'field' }, h('span', {}, 'Option letters'), f.labels)),
      f.wrong.el,
      h('div', { class: 'small muted', style: 'margin:10px 0 6px' }, 'Subjects and number of questions'),
      subj.el,
      h('label', { class: 'small', style: 'display:flex;gap:8px;align-items:center;margin:6px 0 12px' }, f.show, 'Show correct answers on the result page'),
      h('button', { class: 'btn', onclick: async () => {
        const sub = subj.read();
        if (sub.error) return toast(sub.error, 'bad');
        const removed = ed.exam.sections.filter(x => !sub.sections.some(y => y.key === x.key)).map(x => x.key);
        if (removed.some(k => ed.qs.some(q => q.section_key === k))) return toast('Move or delete the questions of a subject before removing it.', 'bad');
        if (!(Number(f.right.value) > 0)) return toast('Marks for a right answer must be more than 0.', 'bad');
        const patch = { title: f.title.value.trim() || e.title, instructions: f.instructions.value.trim() || null,
          duration_min: Number(f.duration.value), marks_correct: Number(f.right.value), marks_wrong: f.wrong.value(),
          option_labels: f.labels.value, show_answers_after: f.show.checked, sections: sub.sections, pick_groups: sub.pick_groups };
        const { data, error } = await sb.from('ex_exams').update(patch).eq('id', e.id).select().single();
        if (error) return toast(errText(error), 'bad');
        ed.exam = data;
        if (ed.finished && (patch.marks_correct !== Number(e.marks_correct) || patch.marks_wrong !== Number(e.marks_wrong))) await rescore();
        if (ed.finished && removed.length) toast('Some people already took this exam with the old subjects.', '');
        toast('Settings saved', 'good');
        renderEditor();
      } }, 'Save settings')));
}

async function setStatus(status) {
  if (status === 'published') {
    const unsaved = ed.qs.some(q => !q.saved);
    if (unsaved) return toast('Save the questions first.', 'bad');
    if (!ed.qs.length) return toast('Add questions first.', 'bad');
    const noKey = ed.qs.filter(q => q.correct == null).length;
    if (noKey && !confirm(`${noKey} question(s) have no correct answer set. They will not count for anyone. Publish anyway?`)) return;
  }
  const patch = { status, ...(status === 'published' && !ed.exam.published_at ? { published_at: new Date().toISOString() } : {}) };
  const { data, error } = await sb.from('ex_exams').update(patch).eq('id', ed.exam.id).select().single();
  if (error) return toast(errText(error), 'bad');
  ed.exam = data; renderEditor();
  toast(status === 'published' ? 'Published: signed-in users can now take it.' : 'Exam closed.', 'good');
}

// ---------------------------------------------------------------- upload + read
function uploadCard() {
  // Two pickers: "Photos" opens the phone's gallery, where many photos can be ticked at once;
  // "Files" also takes PDFs. Picked pages wait in a list (add more, reorder, remove) until "Read".
  const input = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, class: 'hidden' });
  const photoInput = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'hidden' });
  const queue = [];
  const queueList = h('div', { class: 'queue' });
  const readBtn = h('button', { class: 'btn primary', onclick: () => { const files = queue.splice(0); renderQueue(); run(files); } }, 'Read');
  const clearBtn = h('button', { class: 'btn ghost', onclick: () => { queue.length = 0; renderQueue(); } }, 'Clear');
  const queueBox = h('div', { class: 'queue-box hidden' }, h('div', { class: 'small muted' }, 'Pages are read in this order. Add more, or press Read.'), queueList,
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
        h('span', { class: 'qname small' }, f.name || `Page ${i + 1}`),
        h('span', { class: 'qbtns' },
          h('button', { class: 'btn ghost small', title: 'Move up', disabled: i === 0, onclick: () => { [queue[i - 1], queue[i]] = [queue[i], queue[i - 1]]; renderQueue(); } }, '↑'),
          h('button', { class: 'btn ghost small', title: 'Move down', disabled: i === queue.length - 1, onclick: () => { [queue[i + 1], queue[i]] = [queue[i], queue[i + 1]]; renderQueue(); } }, '↓'),
          h('button', { class: 'btn ghost small', title: 'Remove', onclick: () => { queue.splice(i, 1); renderQueue(); } }, '✕')));
    }));
    queueBox.classList.toggle('hidden', !queue.length);
    readBtn.textContent = queue.length === 1 ? 'Read 1 file' : `Read ${queue.length} files`;
  }
  function addFiles(list) {
    const ok = [...(list || [])].filter(f => f.type.startsWith('image/') || f.type === 'application/pdf' || /\.(pdf|jpe?g|png|webp|heic)$/i.test(f.name));
    if (!ok.length) return;
    queue.push(...ok);
    renderQueue();
    queueBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  const mode = h('select', { class: 'mode-select' },
    h('option', { value: 'ai', selected: true }, 'Automatic: AI + OCR check (best)'),
    h('option', { value: 'auto' }, 'Without AI: PDF text or OCR'),
    h('option', { value: 'ocr' }, 'Without AI: always OCR'));
  const stepDefs = [['read', 'AI copies every question (LaTeX formulas, figures)'], ['check', 'Cross-check with OCR, AI re-reads disagreements'], ['solve', 'Solutions: from the paper, or written by AI'], ['draw', 'Figures redrawn in LaTeX (TikZ) style'], ['number', 'Number the questions 1, 2, 3…']];
  const stepEls = Object.fromEntries(stepDefs.map(([k, t]) => [k, h('li', { class: 'step', dataset: { state: 'todo' } }, h('span', { class: 'dot' }), h('span', {}, t), h('span', { class: 'small muted note' }))]));
  const pagesEl = h('div', { class: 'small muted' });
  const stepsBox = h('ol', { class: 'steps hidden' }, ...Object.values(stepEls));
  const steps = {
    set: (k, state, note = '') => { const el = stepEls[k]; el.dataset.state = state; el.querySelector('.note').textContent = note ? ` ${note}` : (state === 'skipped' ? ' not needed' : ''); },
    pages: text => { pagesEl.textContent = text ? `Pages: ${text}` : ''; },
  };
  const replace = h('input', { type: 'checkbox', checked: ed.qs.length === 0 });
  const bar = h('div', { class: 'bar' }, h('div', {}));
  const logEl = h('div', { class: 'small muted' });
  const prog = h('div', { class: 'hidden' }, bar, logEl);
  const drop = h('div', { class: 'drop' },
    h('b', {}, 'Upload question paper (photos or PDF)'),
    h('div', { class: 'small muted' }, 'Pick as many pages as you like, in one go or a few at a time.'),
    h('div', { class: 'row drop-btns' },
      h('button', { class: 'btn primary', onclick: ev => { ev.stopPropagation(); photoInput.click(); } }, 'Photos'),
      h('button', { class: 'btn', onclick: ev => { ev.stopPropagation(); input.click(); } }, 'Files or PDF')));
  drop.addEventListener('dragover', ev => { ev.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', ev => { ev.preventDefault(); drop.classList.remove('over'); addFiles(ev.dataTransfer.files); });
  input.addEventListener('change', () => { addFiles(input.files); input.value = ''; });
  photoInput.addEventListener('change', () => { addFiles(photoInput.files); photoInput.value = ''; });

  async function run(files) {
    if (!files?.length) return;
    if (ed.finished && replace.checked) { toast('People already took this exam, so I will add, not replace.', 'bad'); replace.checked = false; }
    prog.classList.remove('hidden');
    const fill = bar.firstChild;
    const log = (msg, p) => { if (msg) logEl.textContent = msg; if (p != null) fill.style.width = `${Math.round(p * 100)}%`; };
    try {
      if (mode.value === 'ai') {
        stepsBox.classList.remove('hidden');
        Object.keys(stepEls).forEach(k => steps.set(k, 'todo'));
        const { autoRead } = await import('./autoread.js');
        const t0 = Date.now();
        const res = await autoRead({ ed, files: [...files], replaceAll: replace.checked, log, steps, loadReader,
          refresh: () => { renderCounts(); renderQuestions(); }, labels: labelsFor(ed.exam.option_labels) });
        steps.set('number', 'done', res.renumbered ? `${res.renumbered} changed from the printed numbers` : '');
        const need = res.added.filter(q => (q.warnings || []).some(w => w !== 'no answer' || q.correct == null)).length;
        const want = ed.exam.sections.reduce((a, s) => a + (s.count || 0), 0);
        log(`Done in ${Math.round((Date.now() - t0) / 1000)} s: ${res.added.length} questions` +
          (want && ed.qs.length > want ? `. The format needs ${want}: untick the ones you don't want, then press "Remove unticked".` : '') +
          (need ? ` ${need} need a look (yellow).` : '') + (res.notes.length ? ' ' + res.notes.join(' ') : '') + ' Then press Save all.', 1);
        $('#qlist')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const r = await loadReader();
      const { pages, lines } = await r.readFiles([...files], { mode: mode.value, log, startPage: ed.pages.length });
      ed.pages.push(...pages);
      log('Finding questions…', 1);
      const parsed = parseQuestions(lines);
      await addParsed(parsed, pages, replace.checked);
      const withWarn = parsed.questions.filter(q => q.warnings.length).length;
      log(`Found ${parsed.questions.length} questions` + (parsed.keyFound ? `, and an answer key for ${parsed.keyFound}` : '') +
        (withWarn ? `. ${withWarn} need a look (marked in yellow).` : '.') + ' Check them, then press Save all.', 1);
    } catch (err) {
      console.error(err);
      log('Could not read the file: ' + errText(err));
      toast(errText(err), 'bad');
    }
  }

  return h('div', { class: 'card' },
    h('h2', {}, '1. Upload the question paper'),
    drop, input, photoInput, queueBox,
    h('div', { class: 'row', style: 'margin-top:10px;align-items:center' },
      h('label', { class: 'small', style: 'display:flex;gap:8px;align-items:center;flex:0 0 auto' }, replace, 'Replace the questions below'),
      h('label', { class: 'small mode-label' }, h('span', {}, 'Reading:'), mode)),
    h('p', { class: 'small muted' }, 'Automatic sends each page to Google Gemini, which copies every question word for word with formulas in LaTeX and cuts each figure from the paper. The free OCR reads the same pages and every question is cross-checked; where they disagree, Gemini looks again. Questions without a solution on the paper get one in your note style. Every question is kept, even more than the format needs, and numbered 1, 2, 3… "Fix with AI" on a question is a second check.'),
    prog, stepsBox, pagesEl);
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
      id: crypto.randomUUID(), number, section_key: p.section || ed.exam.sections[0].key,
      body: p.body, options: p.options, correct: p.answer, explanation: '',
      image_url: null, body_as_image: fromOcr, saved: false, isNew: true, warnings: p.warnings,
      _page: page ? p.page : null, _bbox: p.bbox || null,
    };
    if (page && p.bbox) {
      q._blob = await r.cropToBlob(page.canvas, p.bbox);
      q._preview = URL.createObjectURL(q._blob);
    }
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

async function fixWithAi(q, { draw = false } = {}) {
  if (q._busy) return;
  q._busy = true; renderQuestions();
  try {
    const canvas = await questionCanvas(q, ed.pages);
    if (!canvas) throw new Error('This question has no picture from the paper. Cut one first.');
    const L = labelsFor(ed.exam.option_labels);
    const ocr = [q._ocr || q.body, ...q.options.map((o, i) => `${L[i]}) ${o}`)].join('\n');
    const out = await callHelper({ mode: 'fix', draw, exam_id: ed.exam.id, sections: ed.exam.sections.map(s => ({ key: s.key, name: s.name_bn || s.name })),
      images: [{ mime: 'image/jpeg', data: canvasToJpeg(canvas) }], ocr });
    const a = (out.questions || [])[0];
    if (!a) throw new Error('The AI could not read this question.');
    const before = [q.body, ...q.options].join('\n');
    q.body = a.uddipok ? `উদ্দীপক: ${a.uddipok}\n\n${a.stem}` : a.stem;
    q.options = [0, 1, 2, 3].map(k => a.options[k] || '');
    if (a.answer != null && q.correct == null) q.correct = a.answer;
    if (a.figure_text) q._figText = a.figure_text;
    const fig = await figuresFor(a, canvas);
    const old = q._figs || {};
    q._figs = { paper: fig.paper || old.paper || null, drawn: fig.drawn || old.drawn || null, whole: old.whole || q._blob || null };
    const pic = draw ? (fig.drawn || fig.paper) : (fig.paper || (q._blob ? null : fig.drawn));
    if (pic) { q._blob = pic; q._preview = URL.createObjectURL(pic); }
    q.body_as_image = false; q.saved = false;
    q.warnings = (q.warnings || []).filter(w => w === 'no answer' && q.correct == null);
    if (a.answer != null && q.correct != null && a.answer !== q.correct) q.warnings.push(`AI thinks the answer is ${L[a.answer]}`);
    q._check = 'fixed';
    const same = before === [q.body, ...q.options].join('\n');
    q._checkNote = (draw && !fig.drawn ? 'Could not draw the figure. ' : '') + (out.message || (same ? 'The text was already right.' : 'Text corrected.')) + ' Press Save all to keep it.';
    q._flash = true;
    $('#saveall')?.classList.add('pulse');
  } catch (err) {
    q._checkNote = 'Fix with AI failed: ' + errText(err);
    q._flash = true;
    toast(errText(err), 'bad');
  } finally {
    q._busy = false;
    renderQuestions(); renderCounts();
  }
}

// ---------------------------------------------------------------- answer key
function keyCard() {
  const ta = h('textarea', { placeholder: 'Paste an answer key, e.g.  1.ক 2.গ 3.খ   or   1-a, 2-c, 3-b' });
  return h('details', { class: 'card' },
    h('summary', {}, h('b', {}, '2. Answer key'), h('span', { class: 'small muted' }, ' paste it, or tap the bubbles in the key sheet')),
    h('div', { style: 'margin-top:10px' }, ta,
      h('div', { class: 'row', style: 'margin-top:8px' },
        h('button', { class: 'btn', style: 'flex:0', onclick: () => {
          const map = { 'ক': 0, 'খ': 1, 'গ': 2, 'ঘ': 3, a: 0, b: 1, c: 2, d: 3, A: 0, B: 1, C: 2, D: 3 };
          let n = 0;
          for (const m of toAsciiDigits(ta.value).matchAll(/(\d{1,3})\s*[.):\-–]?\s*\(?\s*([কখগঘa-dA-D])(?![a-zA-Z])/g)) {
            const q = ed.qs.find(x => x.number === Number(m[1]));
            if (q) { q.correct = map[m[2]]; q.saved = false; n++; }
          }
          toast(`Answer set for ${n} questions. Press Save all.`, n ? 'good' : 'bad');
          renderQuestions();
        } }, 'Apply key'),
        h('button', { class: 'btn ghost', style: 'flex:0', onclick: () => showKeySheet() }, 'Open key sheet'))));
}

function showKeySheet() {
  const L = labelsFor(ed.exam.option_labels);
  const back = h('div', { class: 'modal-back' });
  const grid = h('div', { class: 'keysheet' });
  const draw = () => {
    grid.innerHTML = '';
    for (const q of ed.qs) grid.append(h('div', { class: 'omr-row' }, h('span', { class: 'n' }, q.number),
      ...L.map((l, i) => h('span', { class: `bubble sm${q.correct === i ? ' filled' : ''}`, onclick: () => { q.correct = q.correct === i ? null : i; q.saved = false; draw(); } }, l))));
  };
  draw();
  back.append(h('div', { class: 'modal wide' }, h('h3', {}, 'Answer key sheet'), h('p', { class: 'small muted' }, 'Tap the right bubble for each question. Tap again to clear.'), grid,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => { back.remove(); renderQuestions(); } }, 'Done'))));
  document.body.append(back);
}

// ---------------------------------------------------------------- questions
function renderCounts() {
  const box = $('#counts'); if (!box) return;
  box.innerHTML = '';
  const chips = ed.exam.sections.map(s => {
    const n = ed.qs.filter(q => q.section_key === s.key).length;
    return h('span', { class: `badge ${n === s.count ? '' : 'warn'}` }, `${s.name_bn || s.name}: ${n}/${s.count}`);
  });
  const keyed = ed.qs.filter(q => q.correct != null).length;
  box.append(h('div', { class: 'card' }, h('h2', {}, '3. Check the questions'),
    h('div', { class: 'counts' }, ...chips, h('span', { class: `badge ${keyed === ed.qs.length && keyed ? '' : 'warn'}` }, `Answers set: ${keyed}/${ed.qs.length}`))));
}

function questionsToolbar() {
  return h('div', { class: 'row', style: 'margin:0 0 12px;align-items:center' },
    h('button', { class: 'btn ghost small', style: 'flex:0 0 auto', onclick: () => { ed.qs.forEach(q => { if (q.image_url || q._blob) { q.body_as_image = true; q.saved = false; } }); renderQuestions(); } }, 'Show all as picture'),
    h('button', { class: 'btn ghost small', style: 'flex:0 0 auto', onclick: () => { ed.qs.forEach(q => { q.body_as_image = false; q.saved = false; }); renderQuestions(); } }, 'Show all as text'),
    h('button', { class: 'btn ghost small', style: 'flex:0 0 auto', onclick: () => {
      const n = Math.max(0, ...ed.qs.map(q => q.number)) + 1;
      ed.qs.push({ id: crypto.randomUUID(), number: n, section_key: ed.qs.at(-1)?.section_key || ed.exam.sections[0].key, body: '', options: ['', '', '', ''], correct: null, explanation: '', image_url: null, body_as_image: false, saved: false, isNew: true, warnings: [] });
      renderQuestions(); renderCounts();
    } }, '+ Add question'),
    h('button', { class: 'btn ghost small', style: 'flex:0 0 auto', onclick: () => {
      const drop = ed.qs.filter(q => q._keep === false);
      if (!drop.length) return toast('Untick the questions you do not want first.', '');
      if (!confirm(`Remove ${drop.length} unticked question(s)? Saved ones are deleted when you press Save all.`)) return;
      drop.forEach(q => { if (!q.isNew) ed.deleted.add(q.id); });
      ed.qs = ed.qs.filter(q => q._keep !== false);
      renderQuestions(); renderCounts(); $('#saveall')?.classList.add('pulse');
    } }, 'Remove unticked'),
    h('button', { class: 'btn ghost small', style: 'flex:0 0 auto', onclick: () => {
      ed.qs.sort((a, b) => a.number - b.number).forEach((q, i) => { if (q.number !== i + 1) { q.number = i + 1; q.saved = false; } });
      renderQuestions(); $('#saveall')?.classList.add('pulse');
    } }, 'Number 1, 2, 3…'),
    h('a', { class: 'btn ghost small', style: 'flex:0 0 auto', href: `print.html?exam=${ed.exam.id}`, target: '_blank' }, 'Printable PDF'),
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn omr', style: 'flex:0 0 auto', id: 'saveall', onclick: saveAll }, 'Save all'));
}

const CHECK_BADGE = {
  agree: ['good', '✓ AI and OCR agree'],
  rechecked: ['good', '✓ AI re-read it'],
  differ: ['warn', 'AI and OCR differ'],
  'no-ocr': ['gray', 'AI only (OCR saw no text)'],
  'ocr-only': ['warn', 'OCR only'],
  waiting: ['gray', 'cross-checking…'],
  fixed: ['good', '✓ Fixed with AI'],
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

function renderQuestions() {
  const box = $('#qlist'); if (!box) return;
  box.innerHTML = '';
  const L = labelsFor(ed.exam.option_labels);
  if (!ed.qs.length) box.append(h('p', { class: 'muted' }, 'No questions yet. Upload a paper above.'));
  for (const q of ed.qs) {
    const dirty = () => { q.saved = false; $('#saveall')?.classList.add('pulse'); };
    const img = q._preview || q.image_url;
    const warn = (q.warnings || []).filter(w => !(w === 'no answer' && q.correct != null));
    const radioName = `c_${q.id}`;
    const badge = CHECK_BADGE[q._check];
    const card = h('div', { class: `edq${warn.length ? ' has-warn' : ''}${q._keep === false ? ' dropped' : ''}${q._flash ? ' flash' : ''}${q._busy ? ' busy' : ''}`, id: `edq-${q.id}` },
      h('div', { class: 'edq-head' },
        h('label', { class: 'keep', title: 'Keep this question' }, h('input', { type: 'checkbox', checked: q._keep !== false, onchange: ev => { q._keep = ev.target.checked; card.classList.toggle('dropped', !q._keep); } })),
        h('b', {}, 'Q'), h('input', { type: 'number', value: q.number, onchange: ev => { q.number = Number(ev.target.value); dirty(); } }),
        q._orig != null && q._orig !== q.number ? h('span', { class: 'small muted' }, `(printed ${q._orig})`) : null,
        h('select', { onchange: ev => { q.section_key = ev.target.value; dirty(); renderCounts(); } },
          ...sectionOptions().map(s => h('option', { value: s.key, selected: s.key === q.section_key }, s.label))),
        q.saved ? null : h('span', { class: 'badge warn' }, 'not saved'),
        badge ? h('span', { class: `badge ${badge[0]}` }, badge[1]) : null,
        warn.length ? h('span', { class: 'warnline' }, warn.join(', ')) : null,
        h('div', { class: 'spacer' }),
        h('button', { class: 'btn ghost small', onclick: () => {
          if (!confirm(`Delete question ${q.number}?` + (ed.finished && !q.isNew ? ' Answers people gave to it will be removed too.' : ''))) return;
          if (!q.isNew) ed.deleted.add(q.id);
          ed.qs = ed.qs.filter(x => x !== q); renderQuestions(); renderCounts();
        } }, 'Delete')),
      q._busy ? h('div', { class: 'busyline' }, h('span', { class: 'spin' }), 'AI is reading this question from the paper…') : null,
      q._checkNote ? h('div', { class: 'ainote' }, 'AI: ', q._checkNote) : null,
      ...mathBox('textarea', { placeholder: 'Question text (formulas in LaTeX between $ signs)' }, q.body, v => { q.body = v; dirty(); }),
      q._figText ? h('div', { class: 'small muted' }, 'Figure: ', q._figText) : null,
      h('div', { class: 'edq-opts' }, ...L.map((l, i) => h('label', { class: 'edq-opt' },
        h('input', { type: 'radio', name: radioName, title: 'Correct answer', checked: q.correct === i, onchange: () => { q.correct = i; dirty(); renderCounts(); } }),
        h('b', {}, l),
        h('div', { style: 'flex:1;min-width:0' }, ...mathBox('input', { type: 'text', placeholder: `Option ${l}` }, q.options[i], v => { q.options[i] = v; dirty(); }))))),
      h('div', { class: 'edq-img' },
        img ? h('img', { src: img, alt: '' }) : h('span', { class: 'small muted' }, 'No picture'),
        h('div', { style: 'display:grid;gap:6px' },
          img ? h('label', { class: 'small', style: 'display:flex;gap:6px;align-items:center' },
            h('input', { type: 'checkbox', checked: q.body_as_image, onchange: ev => { q.body_as_image = ev.target.checked; dirty(); } }), 'Show the picture instead of the text') : null,
          (img || (q._page != null && q._bbox)) ? h('button', { class: 'btn ai small', disabled: q._busy, onclick: () => fixWithAi(q) }, q._busy ? 'AI is reading…' : 'Fix with AI') : null,
          (img || (q._page != null && q._bbox)) ? h('button', { class: 'btn ghost small', disabled: q._busy, onclick: () => fixWithAi(q, { draw: true }) }, 'Draw figure with AI') : null,
          ...figButtons(q),
          ed.pages.length ? h('button', { class: 'btn ghost small', onclick: () => cropDialog(q) }, img ? 'Cut again from the paper' : 'Cut from the paper') : null,
          h('label', { class: 'btn ghost small' }, 'Picture from file', h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: ev => {
            const f = ev.target.files[0]; if (!f) return;
            q._blob = f; q._preview = URL.createObjectURL(f); dirty(); renderQuestions();
          } })),
          img ? h('button', { class: 'btn ghost small', onclick: () => { q._blob = null; q._preview = null; q.image_url = null; q.body_as_image = false; dirty(); renderQuestions(); } }, 'Remove picture') : null)),
      h('div', { class: 'small muted', style: 'margin-top:8px' }, 'Solution (shown after the exam)'),
      ...mathBox('textarea', { class: 'solution', placeholder: 'Solution, one step per line, formulas in LaTeX' }, q.explanation, v => { q.explanation = v; dirty(); }));
    box.append(card);
  }
  const flashed = ed.qs.find(q => q._flash);
  if (flashed) {
    $(`#edq-${flashed.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => { flashed._flash = false; $(`#edq-${flashed.id}`)?.classList.remove('flash'); }, 2500);
  }
}

// Switch between the figure cut from the paper, the AI's redraw, and the whole question.
function figButtons(q) {
  const f = q._figs; if (!f) return [];
  const use = (blob, asImage) => { q._blob = blob; q._preview = URL.createObjectURL(blob); q.body_as_image = asImage; q.saved = false; renderQuestions(); };
  return [
    f.paper && q._blob !== f.paper ? h('button', { class: 'btn ghost small', onclick: () => use(f.paper, false) }, 'Use figure from the paper') : null,
    f.drawn && q._blob !== f.drawn ? h('button', { class: 'btn ghost small', onclick: () => use(f.drawn, false) }, 'Use LaTeX-style drawing') : null,
    f.whole && q._blob !== f.whole ? h('button', { class: 'btn ghost small', onclick: () => use(f.whole, false) }, 'Use picture of the whole question') : null,
  ].filter(Boolean);
}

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
    h('h3', {}, `Cut the picture for question ${q.number}`),
    h('p', { class: 'small muted' }, 'Drag a box around the question (and its options if you want them in the picture).'),
    pick, h('div', { style: 'margin-top:10px;max-height:65vh;overflow:auto' }, wrap),
    h('div', { class: 'actions' },
      h('button', { class: 'btn ghost', onclick: () => back.remove() }, 'Cancel'),
      h('button', { class: 'btn omr', onclick: async () => {
        if (!box || box.x1 - box.x0 < 10) return toast('Drag a box first.', 'bad');
        const r = await loadReader();
        q._blob = await r.cropToBlob(ed.pages[pageIdx].canvas, box, 4);
        q._preview = URL.createObjectURL(q._blob); q.saved = false;
        back.remove(); renderQuestions();
      } }, 'Use this picture'))));
  document.body.append(back);
  show();
}

async function saveAll() {
  const btn = $('#saveall');
  const nums = ed.qs.map(q => q.number);
  if (nums.some(n => !Number.isInteger(n) || n < 1)) return toast('Every question needs a number of 1 or more.', 'bad');
  const dup = nums.find((n, i) => nums.indexOf(n) !== i);
  if (dup) return toast(`Question number ${dup} is used twice.`, 'bad');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const examId = ed.exam.id;
    // pictures
    for (const q of ed.qs) {
      if (!q._blob) continue;
      const path = `${examId}/${q.id}-${Date.now()}.png`;
      const { error } = await sb.storage.from(BUCKET).upload(path, q._blob, { contentType: q._blob.type || 'image/png', upsert: true });
      if (error) throw error;
      q.image_url = sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
      q._blob = null;
    }
    if (ed.deleted.size) {
      const { error } = await sb.from('ex_questions').delete().in('id', [...ed.deleted]);
      if (error) throw error;
      ed.deleted.clear();
    }
    const rows = ed.qs.map(q => ({ id: q.id, exam_id: examId, number: q.number, section_key: q.section_key, body: q.body || '',
      options: [0, 1, 2, 3].map(i => q.options[i] || ''), image_url: q.image_url, body_as_image: !!q.body_as_image && !!q.image_url }));
    if (rows.length) {
      const { error } = await sb.from('ex_questions').upsert(rows, { onConflict: 'id' });
      if (error) throw error;
    }
    const keyRows = ed.qs.filter(q => q.correct != null).map(q => ({ question_id: q.id, correct: q.correct, explanation: q.explanation || null }));
    if (keyRows.length) {
      const { error } = await sb.from('ex_keys').upsert(keyRows, { onConflict: 'question_id' });
      if (error) throw error;
    }
    const noKey = ed.qs.filter(q => q.correct == null && !q.isNew).map(q => q.id);
    if (noKey.length) await sb.from('ex_keys').delete().in('question_id', noKey);
    ed.qs.forEach(q => { q.saved = true; q.isNew = false; });
    if (ed.finished) await rescore();
    toast('All saved', 'good');
  } catch (err) {
    toast('Save failed: ' + errText(err), 'bad');
  } finally {
    btn.disabled = false; btn.textContent = 'Save all';
    renderQuestions(); renderCounts();
  }
}

async function rescore() {
  const { data, error } = await sb.rpc('ex_rescore_exam', { p_exam: ed.exam.id });
  if (error) toast(errText(error), 'bad'); else if (data) toast(`Scores worked out again for ${data} submitted sheets.`, 'good');
}

// ---------------------------------------------------------------- negative marking
// "1 wrong = 25%" means a wrong answer cuts a quarter of a right answer's marks.
const NEG_PRESETS = [
  { v: 0, label: 'No negative marking' },
  { v: 0.2, label: '20% (1 wrong cuts 1/5 of a right answer)' },
  { v: 0.25, label: '25% (1 wrong cuts 1/4, e.g. −0.25 for a 1-mark question)' },
  { v: 1 / 3, label: '33% (1 wrong cuts 1/3; 3 wrongs cancel 1 right)' },
  { v: 0.5, label: '50% (1 wrong cuts half)' },
  { v: 1, label: '100% (1 wrong cuts a full mark)' },
];
function negField(getRight, initialWrong) {
  const sel = h('select', {});
  const num = h('input', { type: 'number', step: '0.01', min: 0 });
  const note = h('div', { class: 'small muted' });
  for (const p of NEG_PRESETS) sel.append(h('option', { value: String(p.v) }, p.label));
  sel.append(h('option', { value: 'custom' }, 'Custom amount'));
  const round = x => Math.round(x * 10000) / 10000;
  const refresh = () => {
    const right = getRight() || 0;
    if (sel.value !== 'custom') num.value = String(round(Number(sel.value) * right));
    num.disabled = sel.value !== 'custom';
    const w = Number(num.value) || 0;
    const pct = right ? Math.round((w / right) * 1000) / 10 : 0;
    note.textContent = w > 0 ? `Each wrong answer cuts ${fmtMarks(w)} marks (${pct}% of a right answer). A blank answer cuts nothing.` : 'Wrong answers cut nothing.';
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
    el: h('div', { class: 'neg-field' }, h('label', { class: 'field' }, h('span', {}, 'Negative marking'), h('div', { class: 'row' }, sel, num)), note),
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
      h('input', { type: 'number', min: 0, value: s.count ?? 10, class: 'cnt', title: 'Questions' }),
      h('label', { class: 'small', title: 'Examinee picks from the optional subjects' },
        h('input', { type: 'checkbox', class: 'opt', checked: !!s.group }), ' optional'),
      h('button', { class: 'btn ghost small', onclick: () => row.remove() }, '✕'));
    rows.append(row);
  };
  (exam.sections || []).forEach(add);
  const slug = t => (t || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30);
  return {
    el: h('div', {}, rows,
      h('div', { class: 'row', style: 'align-items:center;margin-top:8px' },
        h('button', { class: 'btn ghost small', style: 'flex:0 0 auto', onclick: () => add({ name: '', name_bn: '', count: 10, group: null }) }, '+ Add subject'),
        h('label', { class: 'small', style: 'display:flex;gap:6px;align-items:center;flex:0 0 auto' }, 'Examinee picks', pickN, 'of the optional subjects'))),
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
      if (!sections.length) return { error: 'Add at least one subject.' };
      const opts = sections.filter(x => x.group).length;
      const need = Math.max(1, Number(pickN.value) || 1);
      if (opts && need > opts) return { error: `Examinees can't pick ${need} of ${opts} optional subjects.` };
      return { sections, pick_groups: opts ? { opt: need } : {} };
    },
  };
}

// ---------------------------------------------------------------- results
function resultsCard() {
  const body = h('div', { class: 'small muted' }, 'Loading…');
  const card = h('details', { class: 'card', ontoggle: () => { if (card.open) load(); } },
    h('summary', {}, h('b', {}, '4. Results'), h('span', { class: 'small muted' }, ' who took this exam and their marks')), body);
  async function load() {
    const { data, error } = await sb.rpc('ex_exam_results', { p_exam: ed.exam.id });
    body.innerHTML = '';
    if (error) { body.append(errText(error)); return; }
    if (!data?.length) { body.append('Nobody has taken it yet.'); return; }
    const list = h('div', { class: 'res-list' });
    for (const r of data) {
      list.append(h('div', { class: 'res-row' },
        h('span', { class: 'rank' }, r.rank ? `#${r.rank}` : '…'),
        h('span', { class: 'nm' }, r.name),
        r.finished_at
          ? h('span', {}, h('b', {}, fmtMarks(r.score)), h('span', { class: 'muted' }, ` (${r.correct} right, ${r.wrong} wrong, ${r.skipped} blank)`))
          : h('span', { class: 'badge warn' }, 'still writing'),
        r.finished_at ? h('a', { class: 'btn ghost small', href: `result.html?attempt=${r.attempt_id}` }, 'Sheet') : null,
        h('button', { class: 'btn ghost small', title: 'Delete this attempt so the person can take the exam again', onclick: async () => {
          if (!confirm(`Let ${r.name} take this exam again? Their answers and marks for it will be deleted.`)) return;
          const { error: e2 } = await sb.from('ex_attempts').delete().eq('id', r.attempt_id);
          if (e2) return toast(errText(e2), 'bad');
          toast('Done. They can take it again.', 'good'); load();
        } }, 'Allow retake')));
    }
    body.append(list);
  }
  return card;
}

window.addEventListener('beforeunload', ev => { if (ed.qs.some(q => !q.saved)) { ev.preventDefault(); ev.returnValue = ''; } });

main().catch(e => { app.innerHTML = ''; app.append(h('div', { class: 'card warn' }, errText(e))); });
