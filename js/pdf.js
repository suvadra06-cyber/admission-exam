// "Download PDF" for a finished exam or practice test: the full question paper with the student's answers,
// the right answers and the explanations. It opens the browser's print dialog, where a phone or laptop
// saves it as a PDF ("Save as PDF"), so nothing is uploaded anywhere.
import { h, toast, errText, bnNum, labelsFor, logoMark, icon } from './common.js';
import { mathEl, mathReady } from './math.js';

// spec: { title, lang, name, score, right, wrong, skipped, keyHidden, groups: [{ name, qs }], item: q => ({ n, body, img, opts, choice, correct, x, src }) }
function build(spec) {
  const en = spec.lang === 'en', L = labelsFor(spec.labels || (en ? 'en' : 'bn')), num = v => (en ? String(v) : bnNum(v));
  const t = (bn, e) => (en ? e : bn);
  const paper = h('div', { class: 'print-paper pdf-paper' });
  paper.append(h('header', { class: 'pp-head' },
    h('div', { class: 'pp-brand' }, logoMark('pp-logo'), 'Nirnayok'),
    h('h1', {}, spec.title),
    h('div', { class: 'pp-meta' },
      spec.name ? h('span', {}, spec.name) : null,
      h('span', {}, new Date().toLocaleDateString(en ? 'en-GB' : 'bn-BD', { day: 'numeric', month: 'long', year: 'numeric' })),
      spec.score != null ? h('span', {}, `${t('নম্বর', 'Score')}: ${num(spec.score)}`) : null,
      spec.right != null ? h('span', {}, `${t('সঠিক', 'Correct')} ${num(spec.right)} · ${t('ভুল', 'Wrong')} ${num(spec.wrong)} · ${t('উত্তর নেই', 'Not answered')} ${num(spec.skipped)}`) : null),
    h('p', { class: 'pp-inst' }, spec.inst ? spec.inst : spec.keyHidden
      ? t('সঠিক উত্তর এখনো প্রকাশ হয়নি; এখানে প্রশ্ন আর আপনার উত্তর আছে।', 'The answer key is not out yet; this has the questions and your answers.')
      : t('✓ সঠিক উত্তর · ✗ আপনার ভুল উত্তর · প্রতিটি প্রশ্নের নিচে ব্যাখ্যা', '✓ right answer · ✗ your wrong answer · explanation under each question'))));
  const keyRows = [];
  for (const g of spec.groups) {
    const body = h('div', { class: 'pp-body' });
    if (g.name) paper.append(h('h2', { class: 'pp-sec' }, g.name));
    for (const q of g.qs) {
      const it = spec.item(q);
      if (!it) continue;
      const known = it.correct != null && !spec.keyHidden;
      const opts = it.opts || [];
      body.append(h('div', { class: 'pp-q' },
        h('div', { class: 'pp-qtop' }, h('b', {}, `${num(it.n)}.`),
          h('div', {}, it.body ? mathEl('div', { class: 'qbody' }, it.body) : null, it.img ? h('img', { src: it.img, alt: '' }) : null)),
        opts.length ? h('div', { class: 'pp-opts' }, ...opts.map((o, i) => {
          const ok = known && i === it.correct, bad = it.choice === i && !(known && i === it.correct);
          return h('div', { class: ok ? 'pp-ok' : bad ? 'pp-bad' : '' }, h('span', { class: 'pp-l' }, `(${L[i]})`), ' ', mathEl('span', {}, o || ''), ok ? ' ✓' : bad && known ? ' ✗' : bad ? ` ${t('(আপনার)', '(yours)')}` : '');
        })) : null,
        h('div', { class: 'pp-ans' },
          known ? `${t('উত্তর', 'Answer')}: (${L[it.correct]})` : null,
          known && it.choice !== undefined ? ' · ' : null,
          it.choice === undefined ? null : it.choice == null ? t('আপনি উত্তর দেননি', 'Not answered') : `${t('আপনার উত্তর', 'Your answer')}: (${L[it.choice]})`),
        known && (it.x || '').trim() ? h('div', { class: 'pp-x' }, h('b', {}, `${t('ব্যাখ্যা', 'Explanation')}: `), mathEl('span', {}, it.x)) : null,
        it.src ? h('div', { class: 'pp-src' }, it.src) : null));
      if (known) keyRows.push(`${num(it.n)}. ${L[it.correct]}`);
    }
    paper.append(body);
  }
  if (keyRows.length) paper.append(h('h2', { class: 'pp-sec pp-break' }, t('উত্তরমালা', 'Answer key')), h('div', { class: 'pp-key' }, ...keyRows.map(k => h('span', {}, k))));
  paper.append(h('footer', { class: 'pp-foot' }, '© 2026 Nirnayok, by Suvadra'));
  return paper;
}

export async function printSpec(spec) {
  document.querySelector('.pdf-sheet')?.remove();
  const sheet = h('div', { class: 'pdf-sheet' }, build(spec));
  document.body.append(sheet);
  document.body.classList.add('pdf-mode');
  const done = () => { document.body.classList.remove('pdf-mode'); sheet.remove(); removeEventListener('afterprint', done); };
  addEventListener('afterprint', done);
  await mathReady();
  await document.fonts?.ready;
  await Promise.all([...sheet.querySelectorAll('img')].map(img => (img.complete ? null : new Promise(ok => { img.onload = img.onerror = ok; setTimeout(ok, 8000); }))));
  if (location.hash === '#pdf-look') { document.body.classList.replace('pdf-mode', 'pdf-look'); scrollTo(0, 0); return; }   // on-screen check of the paper, no print dialog
  const old = document.title;
  document.title = spec.title;   // the saved file takes this name
  window.print();
  setTimeout(() => { document.title = old; }, 1000);
}

export function pdfButton(getSpec, label = 'PDF ডাউনলোড') {
  const b = h('button', { class: 'btn ghost', onclick: async () => {
    b.disabled = true;
    try { await printSpec(await getSpec()); } catch (e) { toast(errText(e), 'bad'); } finally { b.disabled = false; }
  } }, icon('download'), h('span', {}, label));
  return b;
}
