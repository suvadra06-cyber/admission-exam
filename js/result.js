import { mathEl } from './math.js';
import { sb, configured, $, $$, h, getUser, getProfile, renderTopbar, notConfiguredBox, fmtMarks, toast, errText,
  labelsFor, bnNum, qparam, sectionName } from './common.js';

const app = $('#app');

async function main() {
  if (!configured) { renderTopbar(null, null); app.innerHTML = ''; app.append(notConfiguredBox()); return; }
  const user = await getUser();
  renderTopbar(user, await getProfile(user));
  const t = qparam('t');
  if (!user && !t) { location.replace('index.html'); return; }
  const { data: r, error } = t
    ? await sb.rpc('ex_join_result', { p_attempt: qparam('attempt'), p_token: t })
    : await sb.rpc('ex_get_result', { p_attempt: qparam('attempt') });
  app.innerHTML = '';
  if (error) { app.append(h('div', { class: 'card warn' }, errText(error))); return; }

  const a = r.attempt, e = r.exam, L = labelsFor(e.option_labels);
  const items = r.items || [];
  const showKey = items.some(it => it.correct != null);

  app.append(
    h('div', { class: 'card' },
      h('span', { class: 'badge omr' }, 'ফলাফল'),
      h('h2', { style: 'margin-top:8px' }, e.title),
      h('p', { class: 'muted small', style: 'margin:0' },
        `সঠিকে +${bnNum(fmtMarks(e.marks_correct))}` + (Number(e.marks_wrong) > 0 ? `, ভুলে −${bnNum(fmtMarks(e.marks_wrong))}` : ', ভুলে কাটা নেই'))),
    h('div', { class: 'score-hero' },
      h('div', { class: 'stat main' }, h('div', { class: 'v' }, `${fmtMarks(a.score)}`), h('div', { class: 'k' }, `${bnNum(fmtMarks(r.full_marks))} এর মধ্যে`)),
      h('div', { class: 'stat' }, h('div', { class: 'v', style: 'color:var(--good)' }, a.correct), h('div', { class: 'k' }, 'সঠিক')),
      h('div', { class: 'stat' }, h('div', { class: 'v', style: 'color:var(--bad)' }, a.wrong), h('div', { class: 'k' }, 'ভুল')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, a.skipped), h('div', { class: 'k' }, 'উত্তর নেই')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, `${bnNum(r.rank)}`), h('div', { class: 'k' }, `মেধাক্রম (${bnNum(r.total_finished)} জন)`))));

  const secs = (a.details?.sections || []).sort((x, y) => e.sections.findIndex(s => s.key === x.section) - e.sections.findIndex(s => s.key === y.section));
  app.append(h('h3', {}, 'বিষয়ভিত্তিক'), h('div', { class: 'sec-list' }, ...secs.map(s =>
    h('div', { class: 'sec-item' },
      h('span', { class: 'name' }, sectionName(e.sections, s.section)),
      h('span', { class: 'badge' }, `${bnNum(fmtMarks(s.marks))} নম্বর`),
      h('span', { class: 'small muted' }, `সঠিক ${bnNum(s.correct)}, ভুল ${bnNum(s.wrong)}, বাকি ${bnNum(s.skipped)} / ${bnNum(s.total)}`)))));

  // answer sheet review
  const list = h('div', { id: 'review' });
  const filters = h('div', { class: 'filters' },
    ...[['all', 'সব'], ['wrong', 'ভুল'], ['skipped', 'উত্তর নেই'], ['right', 'সঠিক']].map(([k, label], idx) =>
      h('button', { class: `tab${idx === 0 ? ' on' : ''}`, onclick: ev => {
        $$('.filters .tab').forEach(t => t.classList.toggle('on', t === ev.target));
        $$('#review .qcard').forEach(c => c.classList.toggle('hidden', k !== 'all' && c.dataset.kind !== k));
      } }, label)));
  app.append(h('h3', {}, 'তোমার উত্তরপত্র'), showKey ? filters : h('p', { class: 'muted' }, 'সঠিক উত্তর পরে দেখানো হবে।'), list);

  for (const it of items) {
    const kind = it.choice == null ? 'skipped' : (it.correct != null && it.choice === it.correct ? 'right' : 'wrong');
    const showImg = it.image_url && (it.body_as_image || !it.body);
    list.append(h('div', { class: 'qcard locked', dataset: { kind } },
      h('div', { class: 'qtop' },
        h('span', { class: 'qnum' }, `${bnNum(it.number)}.`),
        h('div', { style: 'flex:1' },
          showImg ? null : mathEl('div', { class: 'qbody' }, it.body),
          it.image_url ? h('img', { class: 'qimg', src: it.image_url, alt: '', loading: 'lazy' }) : null),
        showKey ? h('span', { class: `badge ${kind === 'right' ? '' : kind === 'wrong' ? 'omr' : 'gray'}` },
          kind === 'right' ? 'সঠিক' : kind === 'wrong' ? 'ভুল' : 'উত্তর নেই') : null),
      h('div', { class: 'opts' }, ...L.map((l, i) => {
        const isChoice = it.choice === i, isCorrect = it.correct === i;
        const cls = ['opt', isCorrect ? 'is-correct' : '', isChoice && !isCorrect && it.correct != null ? 'is-wrong' : '', isChoice && it.correct == null ? 'chosen' : ''].join(' ');
        const bcls = ['bubble', isChoice ? 'filled' : '', isCorrect ? 'correct' : '', isChoice && !isCorrect && it.correct != null ? 'wrong' : ''].join(' ');
        return h('div', { class: cls }, h('span', { class: bcls }, l), mathEl('span', {}, (it.options || [])[i] || ''));
      })),
      it.explanation ? mathEl('p', { class: 'small muted', style: 'margin:8px 0 0' }, it.explanation) : null));
  }
  app.append(h('div', { class: 'center', style: 'margin-top:20px' }, h('a', { class: 'btn ghost', href: 'index.html' }, 'হোমে ফিরে যাও')));
}

main().catch(e => { app.innerHTML = ''; app.append(h('div', { class: 'card warn' }, errText(e))); toast(errText(e), 'bad'); });
