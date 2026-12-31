import { mathEl } from './math.js';
import { pdfButton } from './pdf.js';
import { sb, configured, $, $$, h, getUser, getProfile, renderTopbar, notConfiguredBox, fmtMarks, toast, errText,
  labelsFor, bnNum, qparam, sectionName, icon, kindTabs, peerSheet } from './common.js';
import { T, reportButton } from './qtools.js';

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
  if (error) {
    // a live exam: wait here, and open the result when it ends
    const { data: live } = await sb.rpc('ex_live_ranks', { p_attempt: qparam('attempt'), p_token: t || null });
    if (live?.ends_at) {
      const off = new Date(live.now) - Date.now(), c = h('b', {});
      app.append(h('div', { class: 'card center join-card live-wait' }, h('span', { class: 'badge live' }, 'লাইভ'), h('h2', {}, 'উত্তরপত্র জমা হয়েছে'), h('p', { class: 'muted' }, 'পরীক্ষা শেষ হলে ফল ও মেধাতালিকা দেখা যাবে।'), h('div', { class: 'count one' }, h('div', {}, c, h('span', {}, 'বাকি')))));
      // after the end the result can take a moment: wait a little longer each time instead of reloading non-stop
      const key = `res_wait_${qparam('attempt')}`;
      let tries = 0; try { tries = Number(sessionStorage.getItem(key)) || 0; } catch { /* private mode */ }
      const run = setInterval(() => {
        const s = Math.ceil((new Date(live.ends_at) - Date.now() - off) / 1000);
        c.textContent = bnNum(`${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`);
        if (s < -1 - Math.min(30, 3 * 2 ** tries) * (tries ? 1 : 0)) {
          clearInterval(run);
          try { sessionStorage.setItem(key, String(tries + 1)); } catch { /* private mode */ }
          location.reload();
        }
      }, 500);
      return;
    }
    app.append(h('div', { class: 'card warn' }, errText(error),
      h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn small', onclick: () => location.reload() }, 'আবার চেষ্টা করুন'))));
    return;
  }

  const a = r.attempt, e = r.exam, L = labelsFor(e.option_labels);
  const items = r.items || [];
  const showKey = items.some(it => it.correct != null);

  app.append(
    h('div', { class: 'card' },
      h('span', { class: 'badge' }, 'ফলাফল'),
      h('h2', { style: 'margin-top:8px' }, e.title),
      h('p', { class: 'muted small', style: 'margin:0' },
        `সঠিকে +${bnNum(fmtMarks(e.marks_correct))}` + (Number(e.marks_wrong) > 0 ? `, ভুলে −${bnNum(fmtMarks(e.marks_wrong))}` : ', ভুলে কাটা নেই'))),
    h('div', { class: 'score-hero' },
      h('div', { class: 'stat main' }, h('div', { class: 'v' }, bnNum(fmtMarks(a.score))), h('div', { class: 'k' }, `${bnNum(fmtMarks(r.full_marks))} এর মধ্যে`)),
      h('div', { class: 'stat' }, h('div', { class: 'v', style: 'color:var(--good)' }, bnNum(a.correct)), h('div', { class: 'k' }, 'সঠিক')),
      h('div', { class: 'stat' }, h('div', { class: 'v', style: 'color:var(--bad)' }, bnNum(a.wrong)), h('div', { class: 'k' }, 'ভুল')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, bnNum(a.skipped)), h('div', { class: 'k' }, 'উত্তর নেই')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, `${bnNum(r.rank)}`), h('div', { class: 'k' }, `মেধাক্রম (${bnNum(r.total_finished)} জন)`))));

  // marks cut for wrong answers (only when the exam cuts marks), and the percentile among everyone who sat this exam
  const pill = (v, k) => h('div', { class: 'res-pill' }, h('b', {}, v), h('span', {}, k));
  const neg = Number(e.marks_wrong) || 0, lost = Math.round((a.wrong || 0) * neg * 100) / 100;
  const more = h('div', { class: 'res-more', hidden: !(neg > 0) }, neg > 0 ? pill(`−${bnNum(fmtMarks(lost))}`, T('ভুলে কাটা', 'Lost to wrong answers')) : null);
  app.append(more);
  sb.rpc('ex_attempt_percentile', { p_attempt: a.id, p_token: t || null }).then(({ data: pc }) => {
    if (pc == null) return;
    more.append(pill(bnNum(Math.round(Number(pc))), T('পার্সেন্টাইল', 'Percentile'))); more.hidden = false;
  }, () => {});

  // the whole paper with answers and explanations, as a PDF
  const order = (e.sections || []).map(x => x.key).filter(k => items.some(it => it.section === k));
  app.append(h('div', { class: 'row after' }, pdfButton(() => ({ title: e.title, lang: 'bn', labels: e.option_labels, keyHidden: !showKey,
    score: `${fmtMarks(a.score)} / ${fmtMarks(r.full_marks)}`, right: a.correct, wrong: a.wrong, skipped: a.skipped,
    groups: order.length ? order.map(k => ({ name: sectionName(e.sections, k), qs: items.filter(it => it.section === k) })) : [{ name: '', qs: items }],
    item: it => ({ n: it.number, body: it.image_url && (it.body_as_image || !it.body) ? '' : it.body, img: it.image_url, opts: it.qtype === 'written' ? [] : L.slice(0, Math.max(4, (it.options || []).length)).map((_, i) => (it.options || [])[i] || ''),
      choice: it.choice ?? null, correct: it.correct ?? null, x: it.explanation, src: '' }) }), 'PDF ডাউনলোড (উত্তরসহ)')));

  const w = a.details?.written;
  if (w && w.checked < w.total) app.append(h('div', { class: 'card notice' }, `লিখিত ${bnNum(w.total - w.checked)}টি উত্তর দেখা বাকি। দেখা হলে নম্বর যোগ হবে।`));
  if (e.again && t) app.append(h('div', { class: 'row after' }, h('a', { class: 'btn ghost', href: `join.html?c=${e.code}&again=1`, onclick: () => { try { sessionStorage.removeItem(`join_${e.code}`); } catch { /* private mode */ } } }, 'আবার পরীক্ষা দিন')));
  if (e.live) {
    const { data: lr } = await sb.rpc('ex_live_ranks', { p_attempt: a.id, p_token: t || null });
    if (lr?.list) app.append(h('h3', {}, 'মেধাতালিকা'), h('div', { class: 'card' }, ...lr.list.map(x => h(x.uid ? 'button' : 'div', { class: `lb${x.me ? ' me' : ''}`, type: x.uid ? 'button' : null, onclick: x.uid ? () => peerSheet(x.uid) : null }, h('b', { class: `lb-r r${x.rank}` }, bnNum(x.rank)), h('span', { class: 'grow name' }, x.name), h('b', { class: 'lb-p' }, bnNum(fmtMarks(x.score))), x.uid ? icon('next') : null))));
  }
  // links to the written pages, marked ones first
  let pics = {};
  if (items.some(it => it.written?.pages)) { const { data: v } = await sb.functions.invoke('written', { body: { action: 'view', attempt: a.id, token: t || null } }); pics = Object.fromEntries((v?.items || []).map(x => [x.question, x])); }

  const secs = (a.details?.sections || []).sort((x, y) => e.sections.findIndex(s => s.key === x.section) - e.sections.findIndex(s => s.key === y.section));
  app.append(h('h3', {}, 'বিষয়ভিত্তিক'), h('div', { class: 'sec-list' }, ...secs.map(s =>
    h('div', { class: 'sec-item' },
      h('span', { class: 'name' }, sectionName(e.sections, s.section)),
      h('span', { class: 'badge' }, `${bnNum(fmtMarks(s.marks))} নম্বর`),
      h('span', { class: 'small muted' }, `সঠিক ${bnNum(s.correct)}, ভুল ${bnNum(s.wrong)}, বাকি ${bnNum(s.skipped)} / ${bnNum(s.total)}`)))));

  // answer sheet review
  const list = h('div', { id: 'review' });
  const kindOf = it => it.qtype === 'written' ? null : it.choice == null ? 'skipped' : (it.correct != null && it.choice === it.correct ? 'right' : 'wrong');
  const cnt = k => items.filter(it => kindOf(it) === k).length;
  const filters = kindTabs(list, [['all', 'সব', items.length], ['right', 'সঠিক', cnt('right')], ['wrong', 'ভুল', cnt('wrong')], ['skipped', 'বাদ', cnt('skipped')]]);
  app.append(h('h3', {}, 'আপনার উত্তরপত্র'), showKey ? filters : h('p', { class: 'muted' }, 'সঠিক উত্তর পরে দেখানো হবে।'), list);

  for (const it of items) {
    if (it.qtype === 'written') { list.append(writtenCard(it, pics[it.id])); continue; }
    const kind = it.choice == null ? 'skipped' : (it.correct != null && it.choice === it.correct ? 'right' : 'wrong');
    const showImg = it.image_url && (it.body_as_image || !it.body);
    list.append(h('div', { class: 'qcard locked', dataset: { kind } },
      h('div', { class: 'qtop' },
        h('span', { class: 'qnum' }, `${bnNum(it.number)}.`),
        h('div', { class: 'qtext' },
          showImg ? null : mathEl('div', { class: 'qbody' }, it.body),
          it.image_url ? h('img', { class: 'qimg', src: it.image_url, alt: '', loading: 'lazy' }) : null),
        showKey ? h('span', { class: `badge ${kind === 'right' ? '' : kind === 'wrong' ? 'bad' : 'gray'}` },
          kind === 'right' ? 'সঠিক' : kind === 'wrong' ? 'ভুল' : 'উত্তর নেই') : null),
      h('div', { class: 'opts' }, ...L.slice(0, Math.max(4, (it.options || []).length)).map((l, i) => {
        const isChoice = it.choice === i, isCorrect = it.correct === i;
        const cls = ['opt', isCorrect ? 'is-correct' : '', isChoice && !isCorrect && it.correct != null ? 'is-wrong' : '', isChoice && it.correct == null ? 'chosen' : ''].join(' ');
        const bcls = ['bubble', isChoice ? 'filled' : '', isCorrect ? 'correct' : '', isChoice && !isCorrect && it.correct != null ? 'wrong' : ''].join(' ');
        return h('div', { class: cls }, h('span', { class: bcls }, l), mathEl('span', {}, (it.options || [])[i] || ''));
      })),
      it.explanation ? mathEl('div', { class: 'small pr-sol' }, it.explanation) : null,
      user && a.user_id === user.id ? h('div', { class: 'qfoot' }, h('span', {}), reportButton('exam', it.id)) : null));
  }
  app.append(h('div', { class: 'center', style: 'margin-top:20px' }, h('a', { class: 'btn ghost', href: 'index.html' }, 'হোমে ফিরে যান')));
}

function writtenCard(it, p) {
  const done = it.written?.checked, shots = (p?.pages || []).map((u, i) => p.marked?.[i] || u);
  return h('div', { class: 'qcard', dataset: { kind: it.written ? 'right' : 'skipped' } }, h('div', { class: 'qtop' }, h('span', { class: 'qnum' }, `${bnNum(it.number)}.`), h('div', { class: 'qtext' }, mathEl('div', { class: 'qbody' }, it.body), it.image_url ? h('img', { class: 'qimg', src: it.image_url, alt: '' }) : null),
    h('span', { class: `badge ${done ? 'good' : 'gray'}` }, done ? `${bnNum(fmtMarks(it.written.marks))}/${bnNum(fmtMarks(it.marks || 1))}` : it.written ? 'দেখা বাকি' : 'উত্তর নেই')),
  shots.length ? h('div', { class: 'w-pages big' }, ...shots.map(u => h('img', { class: 'qimg', src: u, alt: 'খাতার পাতা', loading: 'lazy' }))) : null,
  it.written?.comment ? h('div', { class: 'ainote' }, icon('chat'), h('span', {}, it.written.comment)) : null, it.explanation ? h('details', { class: 'plain' }, h('summary', {}, 'নমুনা উত্তর'), mathEl('div', { class: 'small pr-sol' }, it.explanation)) : null);
}

main().catch(e => { app.innerHTML = ''; app.append(h('div', { class: 'card warn' }, errText(e))); toast(errText(e), 'bad'); });
