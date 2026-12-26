import { mathEl } from './math.js';
import { sb, configured, $, $$, h, getUser, getProfile, renderTopbar, notConfiguredBox, fmtMarks, toast, errText,
  labelsFor, bnNum, qparam, sectionName } from './common.js';

const app = $('#app');

async function main() {
  if (!configured) { renderTopbar(null, null); app.innerHTML = ''; app.append(notConfiguredBox()); return; }
  const user = await getUser();
  renderTopbar(user, await getProfile(user));
  if (!user) { location.replace('index.html'); return; }
  const { data: r, error } = await sb.rpc('ex_get_result', { p_attempt: qparam('attempt') });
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
        `+${fmtMarks(e.marks_correct)} for each right answer` + (Number(e.marks_wrong) > 0 ? `, −${fmtMarks(e.marks_wrong)} for each wrong answer` : ', no negative marking'))),
    h('div', { class: 'score-hero' },
      h('div', { class: 'stat main' }, h('div', { class: 'v' }, `${fmtMarks(a.score)}`), h('div', { class: 'k' }, `out of ${fmtMarks(r.full_marks)}`)),
      h('div', { class: 'stat' }, h('div', { class: 'v', style: 'color:var(--good)' }, a.correct), h('div', { class: 'k' }, 'Right')),
      h('div', { class: 'stat' }, h('div', { class: 'v', style: 'color:var(--bad)' }, a.wrong), h('div', { class: 'k' }, 'Wrong')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, a.skipped), h('div', { class: 'k' }, 'Not answered')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, `${r.rank}`), h('div', { class: 'k' }, `Rank of ${r.total_finished}`))));

  const secs = (a.details?.sections || []).sort((x, y) => e.sections.findIndex(s => s.key === x.section) - e.sections.findIndex(s => s.key === y.section));
  app.append(h('h3', {}, 'By subject'), h('div', { class: 'sec-list' }, ...secs.map(s =>
    h('div', { class: 'sec-item' },
      h('span', { class: 'name' }, sectionName(e.sections, s.section)),
      h('span', { class: 'badge' }, `${fmtMarks(s.marks)} ${Number(s.marks) === 1 ? "mark" : "marks"}`),
      h('span', { class: 'small muted' }, `${s.correct} right, ${s.wrong} wrong, ${s.skipped} skipped of ${s.total}`)))));

  // answer sheet review
  const list = h('div', { id: 'review' });
  const filters = h('div', { class: 'filters' },
    ...[['all', 'All'], ['wrong', 'Wrong'], ['skipped', 'Not answered'], ['right', 'Right']].map(([k, label], idx) =>
      h('button', { class: `tab${idx === 0 ? ' on' : ''}`, onclick: ev => {
        $$('.filters .tab').forEach(t => t.classList.toggle('on', t === ev.target));
        $$('#review .qcard').forEach(c => c.classList.toggle('hidden', k !== 'all' && c.dataset.kind !== k));
      } }, label)));
  app.append(h('h3', {}, 'Your answer sheet'), showKey ? filters : h('p', { class: 'muted' }, 'Correct answers will be shown later.'), list);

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
          kind === 'right' ? 'Right' : kind === 'wrong' ? 'Wrong' : 'Not answered') : null),
      h('div', { class: 'opts' }, ...L.map((l, i) => {
        const isChoice = it.choice === i, isCorrect = it.correct === i;
        const cls = ['opt', isCorrect ? 'is-correct' : '', isChoice && !isCorrect && it.correct != null ? 'is-wrong' : '', isChoice && it.correct == null ? 'chosen' : ''].join(' ');
        const bcls = ['bubble', isChoice ? 'filled' : '', isCorrect ? 'correct' : '', isChoice && !isCorrect && it.correct != null ? 'wrong' : ''].join(' ');
        return h('div', { class: cls }, h('span', { class: bcls }, l), mathEl('span', {}, (it.options || [])[i] || ''));
      })),
      it.explanation ? mathEl('p', { class: 'small muted', style: 'margin:8px 0 0' }, it.explanation) : null));
  }
  app.append(h('div', { class: 'center', style: 'margin-top:20px' }, h('a', { class: 'btn ghost', href: 'index.html' }, 'Back to exams')));
}

main().catch(e => { app.innerHTML = ''; app.append(h('div', { class: 'card warn' }, errText(e))); toast(errText(e), 'bad'); });
