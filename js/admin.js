import { sb, configured, $, $$, h, getUser, getProfile, renderTopbar, etaClock, signIn, googleIcon, notConfiguredBox,
  fmtMarks, toast, errText, labelsFor, qparam, isAdmin, isExaminer, moreMenu } from './common.js';
import { parseQuestions, assignByCount, toAsciiDigits } from './parser.js';
import { aiCard, callHelper, canvasToJpeg, svgToPng, drawFigure, boxToPx, questionCanvas } from './aihelper.js';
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
    )));

  app.append(
    h('h1', {}, admin ? 'All exams' : 'My exams'),
    h('div', { class: 'card' },
      h('h2', {}, 'New exam'),
      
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
  app.append(h('h2', {}, admin ? 'Every exam' : 'Your exams'), list);
  if (!exams?.length) list.append(h('p', { class: 'muted' }, 'No exams yet.'));
  for (const e of exams || []) {
    const s = st[e.id] || {};
    list.append(h('div', { class: 'card admin-exam' },
      h('div', { class: 't' },
        h('b', {}, e.title), ' ',
        h('span', { class: `badge ${e.status === 'published' ? '' : e.status === 'draft' ? 'warn' : 'gray'}` }, e.status),
        h('div', { class: 'small muted' }, `${s.questions ?? 0} questions · ${s.keyed ?? 0} keyed · ${s.finished ?? 0} submitted`
          + (admin && e.created_by && e.created_by !== me.profile.id ? `. Made by ${names[e.created_by] || 'someone else'}` : ''))),
      h('a', { class: 'btn small', href: `admin.html?exam=${e.id}` }, 'Edit'),
      moreMenu([
      e.status === 'published' ? h('a', { class: 'more-item', href: `exam.html?id=${e.id}` }, 'Open as examinee') : null,
      h('button', { class: 'more-item danger', onclick: async () => {
        if (!confirm(`Delete "${e.title}" with all its questions and results?`)) return;
        await removeImages(e.id);
        const { error } = await sb.from('ex_exams').delete().eq('id', e.id);
        if (error) return toast(errText(error), 'bad');
        location.reload();
      } }, 'Delete exam')])));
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
  app.append(h('a', { class: 'backlink', href: 'admin.html' }, '← Exams'));

  // status bar
  const statusBtn = e.status === 'published'
    ? h('button', { class: 'btn ghost', onclick: () => setStatus('closed') }, 'Close exam')
    : h('button', { class: 'btn omr', onclick: () => setStatus('published') }, e.status === 'closed' ? 'Open again' : 'Publish');
  app.append(h('div', { class: 'card admin-exam' },
    h('div', { class: 't' }, h('h2', { style: 'margin:0' }, e.title), h('span', { class: `badge ${e.status === 'published' ? '' : 'warn'}` }, e.status),
      ed.finished ? h('span', { class: 'small muted' }, ` ${ed.finished} submitted`) : null),
    statusBtn,
    moreMenu([
      e.status === 'published' ? h('a', { class: 'more-item', href: `exam.html?id=${e.id}`, target: '_blank' }, 'Open exam page') : null,
      h('a', { class: 'more-item', href: `print.html?exam=${e.id}`, target: '_blank' }, 'Printable PDF'),
    ])));

  app.append(settingsCard(), uploadCard(), keyCard(),
    aiCard({ ed, loadReader, refresh: () => { ed.show = null; renderCounts(); renderQuestions(); } }),
    h('div', { id: 'counts' }), questionsToolbar(), h('div', { id: 'jobbar', class: 'jobbar hidden' }), h('div', { id: 'qlist' }), resultsCard());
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
  // Say what still looks wrong, so it can be fixed while the exam is live.
  const notes = [];
  if (status === 'published') {
    const blank = ed.qs.filter(q => (q.options || []).some(o => !String(o || '').trim())).length;
    if (blank) notes.push(`${blank} question(s) have an empty option`);
    for (const s of ed.exam.sections) { const n = ed.qs.filter(q => q.section_key === s.key).length; if (s.count && n !== s.count) notes.push(`${s.name_bn || s.name} has ${n} of ${s.count}`); }
  }
  toast(status === 'published' ? `Published: signed-in users can now take it.${notes.length ? ' Check: ' + notes.join(', ') + '.' : ''}` : 'Exam closed.', notes.length ? '' : 'good');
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
    h('option', { value: 'ai', selected: true }, 'AI (best)'),
    h('option', { value: 'auto' }, 'PDF text or OCR'),
    h('option', { value: 'ocr' }, 'OCR only'));
  const stepDefs = [['read', 'Read questions'], ['check', 'Cross-check'], ['solve', 'Solutions'], ['draw', 'Draw figures'], ['number', 'Number']];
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
  const etaEl = h('div', { class: 'eta' });
  const prog = h('div', { class: 'hidden' }, h('div', { class: 'barrow' }, bar, etaEl), logEl);
  const drop = h('div', { class: 'drop' },
    h('b', {}, 'Add pages'),
    h('div', { class: 'row drop-btns' },
      h('button', { class: 'btn primary', onclick: ev => { ev.stopPropagation(); photoInput.click(); } }, 'Photos'),
      h('button', { class: 'btn', onclick: ev => { ev.stopPropagation(); input.click(); } }, 'PDF or files')));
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
        steps.set('number', 'done', res.renumbered ? `${res.renumbered} changed from the printed numbers` : '');
        const need = res.added.filter(q => (q.warnings || []).some(w => w !== 'no answer' || q.correct == null)).length;
        const want = ed.exam.sections.reduce((a, s) => a + (s.count || 0), 0);
        log(`Done in ${Math.round((Date.now() - t0) / 1000)} s: ${res.added.length} questions` +
          (want && ed.qs.length > want ? `. The format needs ${want}: untick the ones you don't want, then press "Remove unticked".` : '') +
          (need ? ` ${need} need a look (yellow).` : '') + (res.notes.length ? ' ' + res.notes.join(' ') : '') + ' Then press Save all.', 1);
        $('#qlist')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        // Pages the AI could not read came out by OCR only: have the AI fix those questions straight away.
        const ocrOnly = res.added.filter(q => q._check === 'ocr-only');
        if (ocrOnly.length) fixAll(ocrOnly, 'Fixing OCR-only questions');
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
    } finally {
      eta.stop();
    }
  }

  return h('div', { class: 'card' },
    h('h2', {}, '1. Upload the question paper'),
    drop, input, photoInput, queueBox,
    h('div', { class: 'row', style: 'margin-top:10px;align-items:center' },
      h('label', { class: 'small', style: 'display:flex;gap:8px;align-items:center;flex:0 0 auto' }, replace, 'Replace current questions'),
      h('label', { class: 'small mode-label' }, h('span', {}, 'Mode'), mode)),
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
    if (!hasText(q)) { q._checkNote = 'Nothing to fix yet: type the question or add its picture.'; renderQuestions(); return; }
    return repairQs([q], { solo: true });
  }
  if (!isDrawn(q) && !isChosen(q)) draw = true;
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
    q._undo ||= { body: q.body, options: [...q.options], correct: q.correct, faults: q._faultsWere || q._faults, check: q._check };
    q.body = a.uddipok ? `উদ্দীপক: ${a.uddipok}\n\n${a.stem}` : a.stem;
    q.options = [0, 1, 2, 3].map(k => a.options[k] || '');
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
      figNote = hasFig ? 'Took away the page picture; the figure could not be drawn yet. ' : 'Took away the page picture. ';
    }
    q.body_as_image = false; q.saved = false;
    q.warnings = (q.warnings || []).filter(w => w === 'no answer' && q.correct == null);
    if (hasFig && !fig.drawn && !isDrawn(q) && !isChosen(q)) q.warnings.push('figure not redrawn');
    q._check = 'fixed'; q._faults = null;
    const same = before === [q.body, ...q.options].join('\n');
    q._checkNote = keyNote + figNote + (draw && hasFig && !fig.drawn ? 'Could not draw the figure. ' : '') + (String(out.message || '').replace(/\b(question|q\.?|প্রশ্ন)\s*(no\.?\s*)?#?\d+\b/gi, 'this question').replace(/^\s*\d+[.)]\s*/, '') || (same ? 'The text was already right.' : 'Text corrected.')) + ' Press Save all to keep it.';
    if (!ed.batch) q._flash = true;
    $('#saveall')?.classList.add('pulse');
  } catch (err) {
    q._checkNote = 'Fix with AI failed: ' + errText(err);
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
            if (!it) { failed++; q._checkNote = 'The AI did not return this question. Try Fix with AI again.'; q._failed = true; return; }
            q._undo ||= { body: q.body, options: [...q.options], correct: q.correct, faults: q._faultsWere || q._faults, check: q._check };
            const notes = [...it.changed];
            const dup = (q._faultsWere || q._faults || []).filter(f => /এর সাথে একই/.test(f));
            if (it.body?.trim()) q.body = it.body;
            q.options = [0, 1, 2, 3].map(k => it.options[k] ?? q.options[k] ?? '');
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
          part.forEach(q => { q._checkNote = 'Fix failed: ' + errText(err); q._failed = true; });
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

function undoFix(q) {
  const u = q._undo; if (!u) return;
  q.body = u.body; q.options = [...u.options]; q.correct = u.correct;
  q._faults = u.faults?.length ? [...u.faults] : null; q._check = u.check === 'fixed' ? null : u.check; q._justFixed = false;
  q._undo = null; q._checkNote = 'Changes undone.'; q.saved = false;
  renderQuestions(); renderCounts();
}

// ---------------------------------------------------------------- answer key
function keyCard() {
  const ta = h('textarea', { placeholder: 'Paste an answer key, e.g.  1.ক 2.গ 3.খ   or   1-a, 2-c, 3-b' });
  return h('details', { class: 'card' },
    h('summary', {}, h('b', {}, '2. Answer key'), null),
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
  back.append(h('div', { class: 'modal wide' }, h('h3', {}, 'Answer key sheet'), grid,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => { back.remove(); renderQuestions(); } }, 'Done'))));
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
    return h('span', { class: `badge ${n === s.count ? '' : 'warn'}` }, `${s.name_bn || s.name}: ${n}/${s.count}`);
  });
  settleFaults();
  const kept = ed.qs.filter(q => q._keep !== false);
  const keyed = kept.filter(q => q.correct != null).length;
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
    ed.show === kind ? `${label}: ${n} · show all` : `${label}: ${n}`) : null;
  const faultChip = [viewChip('faulty', faulty, 'Faulty', 'bad'), viewChip('fixed', fixedN, 'Just fixed', '')];
  box.append(h('div', { class: 'card' }, h('h2', {}, '3. Check the questions'),
    h('div', { class: 'counts' }, ...chips, h('span', { class: `badge ${keyed === kept.length && keyed ? '' : 'warn'}` }, `Answers set: ${keyed}/${kept.length}`), faultChip,
      offN ? h('span', { class: 'badge muted' }, `Unticked: ${offN}`) : null),
    (fixable || repeats.length) && !ed.batch ? h('div', { class: 'faultbar' },
      fixable ? h('button', { class: 'btn ai small', onclick: () => fixFaulty() }, `Fix all ${fixable} faulty with AI`) : null,
      repeats.length ? h('button', { class: 'btn ghost small', onclick: () => { repeats.forEach(q => { q._keep = false; }); renderCounts(); renderQuestions();
        toast(`Unticked ${repeats.length} repeated question(s). More › Remove unticked deletes them.`); } }, `Untick ${repeats.length} repeated`) : null) : null));
}

function questionsToolbar() {
  const item = (text, fn, cls = '') => h('button', { class: `more-item ${cls}`, onclick: fn }, text);
  return h('div', { class: 'qtools' },
    moreMenu([
      item('Fix all with AI', () => fixAll()),
      item('Find faulty questions', () => findFaulty()),
      item('Fix faulty questions', () => fixFaulty()),
      item('Suggest questions', () => suggestSet()),
      item('Add a question', () => {
        const n = Math.max(0, ...ed.qs.map(q => q.number)) + 1;
        ed.qs.push({ id: crypto.randomUUID(), number: n, section_key: ed.qs.at(-1)?.section_key || ed.exam.sections[0].key, body: '', options: ['', '', '', ''], correct: null, explanation: '', image_url: null, body_as_image: false, saved: false, isNew: true, warnings: [], _flash: true });
        ed.show = null; renderQuestions(); renderCounts();
        setTimeout(() => $(`#edq-${ed.qs.at(-1).id} textarea`)?.focus({ preventScroll: true }), 400);
      }),
      item('Number 1, 2, 3…', () => {
        ed.qs.sort((a, b) => a.number - b.number).forEach((q, i) => { if (q.number !== i + 1) { q.number = i + 1; q.saved = false; } });
        renderQuestions(); $('#saveall')?.classList.add('pulse');
      }),
      item('All as text', () => { let n = 0; ed.qs.forEach(q => { if (q.body_as_image) { q.body_as_image = false; q.saved = false; n++; } }); renderQuestions(); toast(n ? `${n} question(s) now show their text. Press Save all.` : 'Every question already shows its text.', n ? 'good' : ''); }),
      h('a', { class: 'more-item', href: `print.html?exam=${ed.exam.id}`, target: '_blank' }, 'Printable PDF'),
      item('Remove unticked', () => {
        const drop = ed.qs.filter(q => q._keep === false);
        if (!drop.length) return toast('Untick the questions you do not want first.', '');
        if (!confirm(`Remove ${drop.length} unticked question(s)? Saved ones are deleted when you press Save all.`)) return;
        drop.forEach(q => { if (!q.isNew) ed.deleted.add(q.id); });
        ed.qs = ed.qs.filter(q => q._keep !== false);
        renderQuestions(); renderCounts(); $('#saveall')?.classList.add('pulse');
      }, 'danger'),
    ], 'More'),
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn omr', id: 'saveall', onclick: saveAll }, 'Save all'));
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
  const stop = h('button', { class: 'btn ghost small', onclick: () => { job.stopped = true; stop.disabled = true; stop.textContent = 'Stopping…'; } }, 'Stop');
  bar.innerHTML = '';
  bar.append(h('div', { class: 'job-top' }, label, etaEl, h('div', { class: 'spacer' }), stop), h('div', { class: 'bar' }, fill));
  bar.classList.remove('hidden');
  const eta = etaClock(etaEl);
  job.set = (text, p) => { if (text) label.textContent = text; if (p != null) { fill.style.width = `${Math.round(p * 100)}%`; eta.update(p); } };
  job.end = (text, action) => {
    eta.stop(); stop.remove(); label.textContent = text; fill.style.width = '100%';
    if (ed.job === job) ed.job = null;
    const close = h('button', { class: 'btn ghost small', onclick: () => bar.classList.add('hidden') }, 'OK');
    bar.querySelector('.job-top').append(...[action, close].filter(Boolean));
    if (!action) setTimeout(() => { if (!ed.job) bar.classList.add('hidden'); }, 8000);
  };
  return job;
}

// Questions with their printed picture are read again from it; typed ones (or ones with only a drawn
// figure left) are fixed in their text. Faulty ones send their problems along.
async function fixAll(only, title = 'Fixing') {
  if (ed.batch) return toast('Already working on the list.');
  const list = (only || ed.qs).filter(q => q._keep !== false && !q._busy && (hasPaper(q) || hasText(q)));
  if (!list.length) return toast(only ? 'Nothing to fix.' : 'No questions yet.', 'bad');
  const paper = list.filter(hasPaper), text = list.filter(q => !hasPaper(q));
  const job = startJob(`${title} 0 of ${list.length}…`);
  ed.batch = true;
  let finished = 0, failed = 0, next = 0;
  const tick = n => { finished += n; job.set(`${title} ${finished} of ${list.length}…`, finished / list.length); };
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
    job.end(`${job.stopped ? 'Stopped. ' : ''}Fixed ${Math.max(0, finished - failed)} of ${list.length}` +
      `${failed ? `, ${failed} failed (marked)` : ''}${left ? `, ${left} still faulty (red)` : ''}. Press Save all to keep it.`);
    $('#saveall')?.classList.add('pulse');
  }
}

async function fixFaulty() {
  const pick = () => ed.qs.filter(q => q._faults?.length && q._keep !== false && !q._faults.every(f => /এর সাথে একই/.test(f)));
  // Not checked yet: find the faulty ones first, then fix them in the same go.
  if (!ed.qs.some(q => q._faults) && !ed.checked) { await findFaulty(); if (ed.batch) return; }
  const bad = pick();
  if (!bad.length) return toast(ed.qs.some(q => q._faults) ? 'Only repeated questions are left. Untick them to remove.' : 'No faulty question found.', '');
  await fixAll(bad, 'Fixing faulty');
}

// The AI solves every question and marks the faulty ones: wrong key, two or no right options, missing data,
// broken text, a figure that is not there. Repeated questions are found here on the device.
async function findFaulty() {
  if (ed.batch) return toast('Already working on the list.');
  const list = ed.qs.filter(q => q._keep !== false && ((q.body || '').trim() || q.image_url || q._preview));
  if (!list.length) return toast('No questions to check.', 'bad');
  const L = labelsFor(ed.exam.option_labels);
  const secName = Object.fromEntries(ed.exam.sections.map(s => [s.key, s.name_bn || s.name]));
  const parts = [];
  for (let s = 0; s < list.length; s += 15) parts.push(list.slice(s, s + 15));
  const job = startJob(`Checking 0 of ${list.length}…`);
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
      job.set(`Checking ${done} of ${list.length}…`, done / list.length);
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
    job.end(`${job.stopped ? 'Stopped. ' : ''}${bad ? `${bad} faulty, shown in red.` : 'No faulty question found.'}` +
      (failed ? ` ${failed} could not be checked${job.err ? ` (${job.err})` : ''}.` : ''));
  }
}

// The AI picks the questions that make the best set for this exam's format; the rest are unticked.
async function suggestSet() {
  if (ed.batch) return toast('Already working on the list.');
  const secs = ed.exam.sections.filter(s => s.count > 0);
  const pool = ed.qs.filter(q => (q.body || '').trim() || q.image_url || q._preview);
  const extra = secs.filter(s => pool.filter(q => q.section_key === s.key).length > s.count);
  if (!extra.length) return toast('Every subject has no more questions than the format needs, so nothing to choose.', '');
  const job = startJob('Choosing questions…');
  ed.batch = true;
  let pct = 0.05; const creep = setInterval(() => { pct = Math.min(0.9, pct + 0.04); job.set(null, pct); }, 1000);
  try {
    const items = pool.map((q, i) => ({ i, section: q.section_key, body: q.body || '(picture question)', options: q.options,
      answered: q.correct != null, complete: q.options.filter(o => (o || '').trim()).length === 4 }));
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
    for (const q of ed.qs) { const keep = picked.has(q) || !secs.some(s => s.key === q.section_key); if (!keep) off++; q._keep = keep; }
    job.end(`Suggested ${ed.qs.length - off}, unticked ${off}. ${out.message || ''} Check the ticks, then More › Remove unticked.`.replace(/\s+/g, ' '));
  } catch (err) {
    job.end('Could not choose: ' + errText(err));
    toast(errText(err), 'bad');
  } finally {
    clearInterval(creep);
    ed.batch = false; renderCounts(); renderQuestionsNow();
  }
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
  if (!ed.qs.length) box.append(h('p', { class: 'muted' }, 'No questions yet. Upload a paper above.'));
  for (const q of ed.qs) {
    if (ed.show === 'faulty' && !q._faults?.length) continue;
    if (ed.show === 'fixed' && !q._justFixed) continue;
    const dirty = () => { q.saved = false; $('#saveall')?.classList.add('pulse'); };
    const img = q._preview || q.image_url;
    const warn = (q.warnings || []).filter(w => !(w === 'no answer' && q.correct != null));
    const radioName = `c_${q.id}`;
    const badge = CHECK_BADGE[q._check];
    const card = h('div', { class: `edq${warn.length ? ' has-warn' : ''}${q._keep === false ? ' dropped' : ''}${q._flash ? ' flash' : ''}${q._busy ? ' busy' : ''}${q._faults?.length ? ' faulty' : ''}`, id: `edq-${q.id}` },
      h('div', { class: 'edq-head' },
        h('label', { class: 'keep', title: 'Keep this question' }, h('input', { type: 'checkbox', checked: q._keep !== false, onchange: ev => { q._keep = ev.target.checked; card.classList.toggle('dropped', !q._keep); dirty(); renderCounts(); } })),
        h('b', {}, 'Q'), h('input', { type: 'number', value: q.number, onchange: ev => { q.number = Number(ev.target.value); dirty(); } }),
        q._orig != null && q._orig !== q.number ? h('span', { class: 'small muted' }, `(printed ${q._orig})`) : null,
        h('select', { onchange: ev => { q.section_key = ev.target.value; dirty(); renderCounts(); } },
          ...sectionOptions().map(s => h('option', { value: s.key, selected: s.key === q.section_key }, s.label))),
        q.saved ? null : h('span', { class: 'badge warn' }, 'not saved'),
        badge ? h('span', { class: `badge ${badge[0]}` }, badge[1]) : null,
        warn.length ? h('span', { class: 'warnline' }, warn.join(', ')) : null,
        h('div', { class: 'spacer' })),
      q._busy ? h('div', { class: 'busyline' }, h('span', { class: 'spin' }), 'Reading…') : null,
      q._faults?.length ? h('div', { class: 'faultnote' }, h('b', {}, 'ত্রুটি: '), q._faults.join(' · '),
        q._aiAnswer != null && q._aiAnswer !== q.correct ? h('button', { class: 'btn small', onclick: () => { q.correct = q._aiAnswer; q._faults = q._faults.filter(f => !/উত্তর/.test(f)); if (!q._faults.length) q._faults = null; dirty(); renderCounts(); renderQuestions(); } }, `Use ${L[q._aiAnswer]}`) : null) : null,
      q._checkNote ? h('div', { class: `ainote${q._failed ? ' bad' : ''}` }, 'AI: ', q._checkNote,
        q._undo && !q._busy ? h('button', { class: 'btn ghost small', onclick: () => undoFix(q) }, 'Undo') : null) : null,
      ...mathBox('textarea', { placeholder: 'Question text (formulas in LaTeX between $ signs)' }, q.body, v => { q.body = v; dirty(); }),
      q._figText ? h('div', { class: 'small muted' }, 'Figure: ', q._figText) : null,
      h('div', { class: 'edq-opts' }, ...L.map((l, i) => h('label', { class: 'edq-opt' },
        h('input', { type: 'radio', name: radioName, title: 'Correct answer', checked: q.correct === i, onchange: () => { q.correct = i; dirty(); const had = q._faults?.length; renderCounts(); if (had !== q._faults?.length) renderQuestions(); } }),
        h('b', {}, l),
        h('div', { style: 'flex:1;min-width:0' },
          q._optPreview?.[i] ? h('img', { class: 'optfig', src: q._optPreview[i], alt: '' }) : null,
          ...mathBox('input', { type: 'text', placeholder: `Option ${l}`, class: /^\[fig:/.test(q.options[i] || '') ? 'figsrc' : '' }, q.options[i], v => { q.options[i] = v; dirty(); }))))),
      h('div', { class: 'edq-img' },
        img ? h('img', { src: img, alt: '' }) : null,
        h('div', { class: 'edq-tools' },
          hasPaper(q) || hasText(q) ? h('button', { class: 'btn ai small', disabled: q._busy || ed.batch, onclick: () => fixWithAi(q) }, q._busy ? 'Reading…' : 'Fix with AI') : null,
          img && q.body_as_image ? h('label', { class: 'small switch' },
            h('input', { type: 'checkbox', checked: q.body_as_image, onchange: ev => { q.body_as_image = ev.target.checked; dirty(); } }), 'Show as picture') : null,
          moreMenu([
            ...figButtons(q),
            hasPaper(q) ? h('button', { class: 'more-item', disabled: q._busy || ed.batch, onclick: () => fixWithAi(q, { draw: true }) }, 'Redraw figure') : null,
            ed.pages.length ? h('button', { class: 'more-item', onclick: () => cropDialog(q) }, 'Cut from the paper') : null,
            h('label', { class: 'more-item' }, 'Picture from file', h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: ev => {
              const f = ev.target.files[0]; if (!f) return;
              q._blob = f; q._preview = URL.createObjectURL(f); q._userPic = true; dirty(); renderQuestions();
            } })),
            img ? h('button', { class: 'more-item', onclick: () => { q._blob = null; q._preview = null; q.image_url = null; q.body_as_image = false; dirty(); renderQuestions(); } }, 'Remove picture') : null,
            h('button', { class: 'more-item danger', onclick: () => {
              if (!confirm(`Delete question ${q.number}?` + (ed.finished && !q.isNew ? ' Answers people gave to it will be removed too.' : ''))) return;
              if (!q.isNew) ed.deleted.add(q.id);
              ed.qs = ed.qs.filter(x => x !== q); renderQuestions(); renderCounts();
            } }, 'Delete question'),
          ]))),
      h('div', { class: 'small muted', style: 'margin-top:8px' }, 'Solution'),
      ...mathBox('textarea', { class: 'solution', placeholder: 'Solution, one step per line, formulas in LaTeX' }, q.explanation, v => { q.explanation = v; dirty(); }));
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

// Switch between the figure cut from the paper, the AI's redraw, and the whole question.
function figButtons(q) {
  const f = q._figs; if (!f) return [];
  const use = (blob, asImage) => { q._blob = blob; q._preview = URL.createObjectURL(blob); q._userPic = blob !== f.drawn; q.body_as_image = asImage; q.saved = false; renderQuestions(); };
  return [
    f.drawn && q._blob !== f.drawn ? h('button', { class: 'more-item', onclick: () => use(f.drawn, false) }, 'Use LaTeX drawing') : null,
    f.paper && q._blob !== f.paper ? h('button', { class: 'more-item', onclick: () => use(f.paper, false) }, 'Use figure from paper') : null,
    f.whole && q._blob !== f.whole ? h('button', { class: 'more-item', onclick: () => use(f.whole, false) }, 'Use whole question') : null,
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
    h('p', { class: 'small muted' }, 'Drag a box around the question.'),
    pick, h('div', { style: 'margin-top:10px;max-height:65vh;overflow:auto' }, wrap),
    h('div', { class: 'actions' },
      h('button', { class: 'btn ghost', onclick: () => back.remove() }, 'Cancel'),
      h('button', { class: 'btn omr', onclick: async () => {
        if (!box || box.x1 - box.x0 < 10) return toast('Drag a box first.', 'bad');
        const r = await loadReader();
        q._blob = await r.cropToBlob(ed.pages[pageIdx].canvas, box, 4);
        q._preview = URL.createObjectURL(q._blob); q._userPic = true; q.saved = false;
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
    note.textContent = w > 0 ? `Each wrong answer cuts ${fmtMarks(w)} ${Number(w) === 1 ? "mark" : "marks"} (${pct}% of a right answer). A blank answer cuts nothing.` : 'Wrong answers cut nothing.';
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
    h('summary', {}, h('b', {}, '4. Results'), null), body);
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
