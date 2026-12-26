// Printable question paper (and answer key and solutions) for an exam, typeset with LaTeX.
// "Save as PDF" opens the browser's print dialog, where the phone or laptop saves it as a PDF.
import { sb, configured, $, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox,
  fmtMarks, toast, errText, labelsFor, bnNum, qparam, isExaminer } from './common.js';
import { mathEl, mathReady } from './math.js';

const app = $('#app');

async function main() {
  if (!configured) { renderTopbar(null, null); app.innerHTML = ''; app.append(notConfiguredBox()); return; }
  const user = await getUser();
  const profile = await getProfile(user);
  renderTopbar(user, profile);
  app.innerHTML = '';
  if (!user) {
    app.append(h('div', { class: 'card center' }, h('h2', {}, 'Sign in to print this paper'),
      h('button', { class: 'btn big omr', onclick: () => signIn('examiner') }, googleIcon(), 'Sign in')));
    return;
  }
  const id = qparam('exam');
  const [{ data: exam, error }, { data: qs, error: qerr }] = await Promise.all([
    sb.from('ex_exams').select('*').eq('id', id).maybeSingle(),
    sb.from('ex_questions').select('id, number, section_key, body, options, image_url, body_as_image').eq('exam_id', id).order('number'),
  ]);
  if (error || !exam) { app.append(h('div', { class: 'card warn' }, 'This exam was not found.')); return; }
  if (qerr) { app.append(h('div', { class: 'card warn' }, errText(qerr))); return; }
  let keys = {};
  if (isExaminer(profile) && qs?.length) {
    const { data } = await sb.from('ex_keys').select('question_id, correct, explanation').in('question_id', qs.map(q => q.id));
    keys = Object.fromEntries((data || []).map(k => [k.question_id, k]));
  }
  render(exam, qs || [], keys);
}

function render(e, qs, keys) {
  const L = labelsFor(e.option_labels);
  const hasKeys = Object.keys(keys).length > 0;
  const opt = { key: hasKeys, sol: hasKeys, cols: true };
  const paper = h('div', { class: 'print-paper' });

  const draw = () => {
    paper.innerHTML = '';
    paper.classList.toggle('one-col', !opt.cols);
    paper.append(h('header', { class: 'pp-head' },
      h('h1', {}, e.title),
      h('div', { class: 'pp-meta' },
        h('span', {}, `সময়: ${bnNum(e.duration_min)} মিনিট`),
        h('span', {}, `পূর্ণমান: ${bnNum(fmtMarks(qs.length * Number(e.marks_correct || 1)))}`),
        h('span', {}, Number(e.marks_wrong) > 0 ? `প্রতি ভুল উত্তরে ${bnNum(fmtMarks(e.marks_wrong))} নম্বর কাটা যাবে` : 'ভুল উত্তরে নম্বর কাটা নেই')),
      e.instructions ? h('p', { class: 'pp-inst' }, e.instructions) : null));
    const body = h('div', { class: 'pp-body' });
    for (const s of e.sections) {
      const list = qs.filter(q => q.section_key === s.key);
      if (!list.length) continue;
      body.append(h('h2', { class: 'pp-sec' }, s.name_bn || s.name));
      for (const q of list) {
        const showImg = q.image_url && (q.body_as_image || !q.body);
        body.append(h('div', { class: 'pp-q' },
          h('div', { class: 'pp-qtop' }, h('b', {}, `${bnNum(q.number)}.`),
            h('div', {}, showImg ? null : mathEl('div', { class: 'qbody' }, q.body),
              q.image_url ? h('img', { src: q.image_url, alt: '' }) : null)),
          h('div', { class: 'pp-opts' }, ...L.map((l, i) => h('div', {}, h('span', { class: 'pp-l' }, `(${l})`), ' ',
            mathEl('span', {}, (q.options || [])[i] || ''))))));
      }
    }
    paper.append(body);
    if (opt.key && hasKeys) {
      paper.append(h('h2', { class: 'pp-sec pp-break' }, 'উত্তরমালা'),
        h('div', { class: 'pp-key' }, ...qs.map(q => h('span', {}, `${bnNum(q.number)}. ${keys[q.id]?.correct != null ? L[keys[q.id].correct] : '–'}`))));
    }
    if (opt.sol && hasKeys) {
      const withSol = qs.filter(q => (keys[q.id]?.explanation || '').trim());
      if (withSol.length) {
        paper.append(h('h2', { class: 'pp-sec pp-break' }, 'সমাধান'),
          h('div', { class: 'pp-body' }, ...withSol.map(q => h('div', { class: 'pp-q' },
            h('div', { class: 'pp-qtop' }, h('b', {}, `${bnNum(q.number)}.`), mathEl('div', { class: 'qbody' }, keys[q.id].explanation))))));
      }
    }
  };

  const tick = (k, label) => h('label', { class: 'small', style: 'display:flex;gap:6px;align-items:center' },
    h('input', { type: 'checkbox', checked: opt[k], onchange: ev => { opt[k] = ev.target.checked; draw(); } }), label);
  const printBtn = h('button', { class: 'btn omr', onclick: async () => {
    printBtn.disabled = true; printBtn.textContent = 'Getting it ready…';
    try {
      await mathReady();
      await document.fonts?.ready;
      await Promise.all([...paper.querySelectorAll('img')].map(img => img.complete ? null : new Promise(ok => { img.onload = img.onerror = ok; })));
      window.print();
    } catch (err) { toast(errText(err), 'bad'); }
    finally { printBtn.disabled = false; printBtn.textContent = 'Save as PDF'; }
  } }, 'Save as PDF');

  app.append(h('div', { class: 'card no-print' },
    h('h2', {}, 'Printable paper'),
    h('p', { class: 'small muted' }, 'Press Save as PDF. On a phone, pick "Save as PDF" as the printer; on a laptop, pick "Save as PDF" or a printer.'),
    h('div', { class: 'row', style: 'align-items:center;gap:14px;flex-wrap:wrap' },
      tick('cols', 'Two columns'),
      hasKeys ? tick('key', 'Answer key at the end') : null,
      hasKeys ? tick('sol', 'Solutions at the end') : null,
      h('div', { class: 'spacer' }), printBtn),
    qs.length ? null : h('p', { class: 'warnline' }, 'This exam has no saved questions yet. Press Save all in the editor first.')),
    paper);
  draw();
}

main().catch(err => { app.innerHTML = ''; app.append(h('div', { class: 'card warn' }, errText(err))); });
