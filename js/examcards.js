// Exam and model test cards, shared by the home page and the Exams page.
import { h, bnNum, fmtMarks, icon, startChoice, PREVIEW } from './common.js';
import { UNIS } from './syllabus.js';

// English Version first for everyone (the owner's choice, Dec 31); the Bangla paper stays one tap away on each card.
export function preferEn() { return true; }
// Model tests: Disha AI's (othoi-mt-…) and the ones we post (final / model test papers). A Bangla paper and its English twin are one test.
export function modelTests(sets) {
  const isMt = s => /^othoi-mt-/.test(s.id) || /(^|-)(final|model|mt)(-|$)/.test(s.id) || /মডেল টেস্ট|model test/i.test(s.label || '');
  const by = {};
  for (const s of sets) {
    if (!isMt(s) || s.pattern?.hide) continue;
    const base = s.id.replace(/-en$/, ''), en = /-en$/.test(s.id) || s.pattern?.lang === 'en';
    const m = by[base] ||= { id: base, uni: s.uni, ai: s.origin === 'ai', at: s.created_at };
    m[en ? 'en' : 'bn'] = s;
    if (s.created_at && (!m.at || s.created_at < m.at)) m.at = s.created_at;
  }
  return Object.values(by).filter(m => m.bn || m.en);
}
// the real exam of this university is over and this test was put up before that (UNIS.held)
export const over = (uni, at) => !!UNIS[uni]?.held && (!at || new Date(at) < new Date(UNIS[uni].held));
export const examUni = e => (e.format_id || '').split('_')[0];
export function uniShort(k) { return UNIS[k]?.short || (k || '').toUpperCase(); }
export function dayText(t) { return t ? new Date(t).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' }) : ''; }
export function mtCard(m, wantEn, done, opts = {}) {
  // one start button; a tap shows English Version and Bangla Version, the same colour until one is tapped
  const url = t => `practice.html?set=${encodeURIComponent(t.id)}&go=1`;
  const main = m.en || m.bn;
  return h('div', { class: 'card exam-card' },
    h('div', {}, h('span', { class: 'badge' }, uniShort(m.uni)), h('span', { class: `badge ${m.ai ? 'live' : ''}` }, m.ai ? 'Disha AI' : 'মডেল টেস্ট')),
    h('h3', {}, /^Disha AI/.test(main.label) ? `${uniShort(m.uni)} ${main.label}` : (m.bn || main).label.replace(/\s*\(English\)$/, '')),
    h('div', { class: 'facts' }, m.at ? h('span', { class: 'badge' }, dayText(m.at)) : null,
      done ? h('a', { class: 'badge gray', href: 'me.html' }, `ফল: ${bnNum(fmtMarks(done.score))}/${bnNum(fmtMarks(done.full_marks))}`) : null),
    h('div', { class: 'actions' }, startChoice(m.en && m.bn ? [{ label: 'ইংরেজি ভার্সন', href: url(m.en) }, { label: 'বাংলা ভার্সন', href: url(m.bn) }] : [{ href: url(main) }], { label: done ? 'আবার দিন' : 'শুরু করুন' }),
      // the paper's own page has the challenge button, so a friend can be challenged before either of them starts
      opts.challenge ? h('a', { class: 'btn ghost small chal-link', href: `practice.html?set=${encodeURIComponent(main.id)}`, title: 'বন্ধুকে চ্যালেঞ্জ করুন' }, icon('people'), h('span', {}, 'চ্যালেঞ্জ')) : null));
}

export function examCard(e, a, fmt) {
  const total = (e.sections || []).filter(s => !s.group).reduce((n, s) => n + s.count, 0)
    + Object.entries(e.pick_groups || {}).reduce((n, [g, k]) => n + (e.sections.filter(s => s.group === g).slice(0, k).reduce((m, s) => m + s.count, 0)), 0);
  const href = e.visibility !== 'public' ? `join.html?c=${e.share_code}` : `exam.html?id=${e.id}`;
  let action;
  if (a && a.finished_at) action = h('a', { class: 'btn ghost', href: `result.html?attempt=${a.id}` }, `ফল: ${bnNum(fmtMarks(a.score))}`);
  else if (a) action = h('a', { class: 'btn', href }, 'চালিয়ে যান');
  else if (e.status === 'published') action = h('a', { class: 'btn', href }, 'শুরু করুন');
  else action = h('span', { class: 'badge gray' }, 'বন্ধ');
  return h('div', { class: 'card exam-card' },
    h('div', {}, e.format_id && fmt[e.format_id] ? h('span', { class: 'badge' }, fmt[e.format_id].name_bn || fmt[e.format_id].name) : null,
      e.live ? h('span', { class: 'badge live' }, 'লাইভ') : null, e.visibility === 'community' ? h('span', { class: 'badge gray' }, 'কমিউনিটি') : null,
      e.visibility === 'private' ? h('span', { class: 'badge gray' }, 'প্রাইভেট') : null),
    h('h3', {}, e.title),
    h('div', { class: 'facts' },
      h('span', { class: 'badge' }, `${bnNum(total)} প্রশ্ন`),
      h('span', { class: 'badge' }, `${bnNum(e.duration_min)} মিনিট`),
      h('span', { class: 'badge' }, `+${bnNum(fmtMarks(e.marks_correct))} / −${bnNum(fmtMarks(e.marks_wrong))}`)),
    e.live && e.starts_at ? h('div', { class: 'live-at' }, icon('clock'), new Date(e.starts_at).toLocaleString('bn-BD', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : null,
    h('div', { class: 'actions' }, action));
}

