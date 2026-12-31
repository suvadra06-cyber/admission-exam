// The question bank as the site reads it (tables ex_bank_sets and ex_bank_questions). Signed-in people only.
// A question here is { id, set, n, s: subject, ch: chapter, lv: level, q: text, o: options, a: 0-4, x: solution, img: figure, w: written?, m: marks,
//   rep: in how many past papers the same question was asked (1 = once), key: the group of those repeats }.
import { sb } from './common.js';

const PAGE = 1000;   // the database gives at most 1000 rows at a time
const COLS = 'id, set_id, number, subject, chapter, level, qtype, marks, body, options, answer, explanation, figure_svg, image_url, source, seen_n, seen_key';
let setsP = null;
const cache = new Map();

export const svgUrl = svg => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export function bankSets() {
  return (setsP ||= (async () => {
    const { data, error } = await sb.from('ex_bank_sets').select('id, uni, unit, year, label, source, origin, pattern, created_at').eq('live', true).order('year', { ascending: false });
    if (error) throw error;
    return data.map(s => ({ ...s, src: s.source, ai: s.origin === 'ai' }));
  })().catch(e => { setsP = null; throw e; }));
}

const shape = (q, ai) => ({ id: q.id, set: q.set_id, n: q.number, s: q.subject, ch: q.chapter, lv: q.level, q: q.body, o: q.options || [], a: q.answer, x: q.explanation || '',
  img: q.image_url || (q.figure_svg ? svgUrl(q.figure_svg) : null), svg: q.figure_svg || null, src: q.source, ai: !!ai, w: q.qtype === 'written', m: q.marks, rep: q.seen_n || 1, key: q.seen_key ?? null });

async function pull(build) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...data);
    if (data.length < PAGE) return out;
  }
}

// A paper whose rule says how many questions of each subject the real test has (pattern.per) gives only that many,
// the first ones by number. The rest stay in the bank, so changing the rule back brings them back.
function firstPer(qs, per) {
  const seen = {};
  return qs.filter(q => q.w || (seen[q.s] = (seen[q.s] || 0) + 1) <= per);
}

// Everything in the given sets. Sets already fetched are not fetched again.
export async function setQuestions(sets) {
  const need = sets.filter(s => !cache.has(s.id));
  if (need.length) {
    const ids = need.map(s => s.id), got = new Map(ids.map(id => [id, []]));
    const p = pull(() => sb.from('ex_bank_questions').select(COLS).in('set_id', ids).order('set_id').order('number'))
      .then(rows => { const ai = new Set(need.filter(s => s.ai).map(s => s.id)); rows.forEach(q => got.get(q.set_id)?.push(shape(q, ai.has(q.set_id))));
        for (const s of need) if (s.pattern?.per) got.set(s.id, firstPer(got.get(s.id), s.pattern.per)); return got; });
    ids.forEach(id => cache.set(id, p.then(g => g.get(id))));
    p.catch(() => ids.forEach(id => cache.delete(id)));
  }
  return (await Promise.all(sets.map(s => cache.get(s.id)))).flat();
}

// Multiple-choice questions of one university ('' = the whole bank) that have an answer. English papers are left out: they repeat a Bangla one.
export async function bankQuestions(uni = '') {
  return (await setQuestions((await bankSets()).filter(s => s.pattern?.lang !== 'en' && (!uni || s.uni === uni || s.pattern?.also?.includes(uni))))).filter(q => !q.w && q.a != null);
}

// The same questions in English: each paper's English twin (its id plus "-en") has the same question under the same
// number with the same answer, so only the words are swapped and the id, answer, subject and chapter stay.
export async function inEnglish(qs) {
  const byId = new Map((await bankSets()).map(s => [s.id, s]));
  const twins = [...new Set(qs.map(q => q.set))].map(id => byId.get(`${id}-en`)).filter(Boolean);
  const at = new Map((await setQuestions(twins)).map(q => [`${q.set}#${q.n}#${q.s}`, q]));
  return qs.map(q => {
    const e = at.get(`${q.set}-en#${q.n}#${q.s}`);
    return e && e.a === q.a && e.o.length === q.o.length ? { ...q, q: e.q, o: e.o, x: e.x || q.x, img: e.img || q.img, svg: e.svg || q.svg, en: true } : q;
  });
}

export async function questionsByIds(ids) {
  const ai = new Set((await bankSets()).filter(s => s.ai).map(s => s.id)), out = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from('ex_bank_questions').select(COLS).in('id', ids.slice(i, i + 100));
    if (error) throw error;
    out.push(...data.map(q => shape(q, ai.has(q.set_id))));
  }
  return out.filter(q => !q.w && q.a != null);
}

// What this student has already met: id -> { wrong, at }
export async function seenMap() {
  const rows = await pull(() => sb.from('ex_seen').select('question_id, wrong, last_choice, last_at').order('question_id'));
  // skip: met in a test but never answered yet (it goes in the mistake notebook too)
  return new Map(rows.map(r => [r.question_id, { wrong: r.wrong, skip: !r.wrong && r.last_choice == null, at: r.last_at }]));
}
