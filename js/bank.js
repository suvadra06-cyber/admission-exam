// The question bank as the site reads it (tables ex_bank_sets and ex_bank_questions). Signed-in people only.
// A question here is { id, set, n, s: subject, ch: chapter, lv: level, q: text, o: options, a: 0-4, x: solution, img: figure, w: written?, m: marks,
//   rep: in how many past papers the same question was asked (1 = once), key: the group of those repeats }.
import { sb, APP_VERSION } from './common.js';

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
  if (qs.some(q => q.lite)) return inEnglishLite(qs);
  const byId = new Map((await bankSets()).map(s => [s.id, s]));
  const twins = [...new Set(qs.map(q => q.set))].map(id => byId.get(`${id}-en`)).filter(Boolean);
  const at = new Map((await setQuestions(twins)).map(q => [`${q.set}#${q.n}#${q.s}`, q]));
  return qs.map(q => {
    const e = at.get(`${q.set}-en#${q.n}#${q.s}`);
    return e && e.a === q.a && e.o.length === q.o.length ? { ...q, q: e.q, o: e.o, x: e.x || q.x, img: e.img || q.img, svg: e.svg || q.svg, en: true } : q;
  });
}

export async function questionsByIds(ids) {
  // all batches at once, not one after another, so a long mistake list still opens quickly
  const chunks = [];
  for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
  const [sets, ...parts] = await Promise.all([bankSets(), ...chunks.map(c => sb.from('ex_bank_questions').select(COLS).in('id', c))]);
  const ai = new Set(sets.filter(s => s.ai).map(s => s.id)), out = [];
  for (const { data, error } of parts) { if (error) throw error; out.push(...data.map(q => shape(q, ai.has(q.set_id)))); }
  return out.filter(q => !q.w && q.a != null);
}

// ---------------------------------------------------------------- the light index, for lists, counts and picking
// Only what lists and test-picking need: no question text, options, explanation or figure. The words are fetched
// (fillIn) only for the questions that go into a test, so pages open fast even on a slow phone.
// It is kept on the phone for 6 hours (IndexedDB), so the second visit opens at once.
const LITE = 'id, set_id, number, subject, chapter, qtype, marks, answer, seen_n, seen_key';
const liteShape = (q, ai) => ({ id: q.id, set: q.set_id, n: q.number, s: q.subject, ch: q.chapter, a: q.answer, w: q.qtype === 'written', m: q.marks,
  rep: q.seen_n || 1, key: q.seen_key ?? null, ai: !!ai, lite: true, q: '', o: [], x: '', img: null });
const liteCache = new Map(), KEEP = 6 * 3600_000;
let dbP = null;
const db = () => (dbP ||= new Promise(ok => {
  try { const r = indexedDB.open('nk-bank', 1); r.onupgradeneeded = () => r.result.createObjectStore('sets'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }
  catch { ok(null); }
}));
async function idbGet(keys) {
  const d = await db(); if (!d) return keys.map(() => null);
  return Promise.all(keys.map(k => new Promise(ok => { try { const r = d.transaction('sets').objectStore('sets').get(k); r.onsuccess = () => ok(r.result || null); r.onerror = () => ok(null); } catch { ok(null); } })));
}
async function idbPut(pairs) {
  const d = await db(); if (!d) return;
  try { const st = d.transaction('sets', 'readwrite').objectStore('sets'); pairs.forEach(([k, v]) => st.put(v, k)); } catch { /* storage full or private mode: it still works, just not kept */ }
}
const stamp = s => `${APP_VERSION}|${s.id}|${s.created_at || ''}`;

export async function setIndex(sets) {
  const need = sets.filter(s => !liteCache.has(s.id));
  if (need.length) {
    const p = (async () => {
      const got = new Map(need.map(s => [s.id, null])), saved = await idbGet(need.map(stamp));
      need.forEach((s, i) => { const v = saved[i]; if (v && Date.now() - v.at < KEEP) got.set(s.id, v.rows); });
      const miss = need.filter(s => !got.get(s.id)), ai = new Set(need.filter(s => s.ai).map(s => s.id));
      if (miss.length) {
        const fresh = new Map(miss.map(s => [s.id, []]));
        // several small requests side by side are faster than one long one that is read page by page
        const chunks = []; for (let i = 0; i < miss.length; i += 6) chunks.push(miss.slice(i, i + 6).map(s => s.id));
        const rows = (await Promise.all(chunks.map(ids => pull(() => sb.from('ex_bank_questions').select(LITE).in('set_id', ids).order('set_id').order('number'))))).flat();
        rows.forEach(q => fresh.get(q.set_id)?.push(q));
        idbPut(miss.map(s => [stamp(s), { at: Date.now(), rows: fresh.get(s.id) }]));
        fresh.forEach((v, k) => got.set(k, v));
      }
      for (const s of need) { let l = (got.get(s.id) || []).map(q => liteShape(q, ai.has(s.id))); if (s.pattern?.per) l = firstPer(l, s.pattern.per); got.set(s.id, l); }
      return got;
    })();
    need.forEach(s => liteCache.set(s.id, p.then(g => g.get(s.id))));
    p.catch(() => need.forEach(s => liteCache.delete(s.id)));
  }
  return (await Promise.all(sets.map(s => liteCache.get(s.id)))).flat();
}

// bankQuestions, light: for counting and picking. Fill the picked ones in with fillIn before showing them.
export async function bankIndex(uni = '') {
  return (await setIndex((await bankSets()).filter(s => s.pattern?.lang !== 'en' && (!uni || s.uni === uni || s.pattern?.also?.includes(uni))))).filter(q => !q.w && q.a != null);
}

// The English words for light questions: each gets the id of its twin in the English paper (same number, subject and answer).
async function inEnglishLite(qs) {
  const byId = new Map((await bankSets()).map(s => [s.id, s]));
  const twins = [...new Set(qs.map(q => q.set))].map(id => byId.get(`${id}-en`)).filter(Boolean);
  const at = new Map((await setIndex(twins)).map(q => [`${q.set}#${q.n}#${q.s}`, q]));
  return qs.map(q => { const e = at.get(`${q.set}-en#${q.n}#${q.s}`); return e && e.a === q.a ? { ...q, tid: e.id, en: true } : q; });
}

// The words, options, explanation and figure for light questions, fetched only for these (in parallel batches).
export async function fillIn(qs) {
  if (!qs.some(q => q.lite)) return qs;
  const ids = [...new Set(qs.flatMap(q => (q.lite ? [q.id, q.tid] : []).filter(Boolean)))], batches = [];
  for (let i = 0; i < ids.length; i += 80) batches.push(ids.slice(i, i + 80));
  const rows = (await Promise.all(batches.map(async b => { const { data, error } = await sb.from('ex_bank_questions').select(COLS).in('id', b); if (error) throw error; return data; }))).flat();
  const full = new Map(rows.map(r => [r.id, shape(r)]));
  return qs.map(q => {
    if (!q.lite) return q;
    const b = full.get(q.id); if (!b) return null;
    const out = { ...b, set: q.set, n: q.n, s: q.s, ch: q.ch, a: q.a, rep: q.rep, key: q.key, ai: q.ai };
    const e = q.tid && full.get(q.tid);
    return e && e.o.length === b.o.length ? { ...out, q: e.q, o: e.o, x: e.x || b.x, img: e.img || b.img, svg: e.svg || b.svg, en: true } : out;
  }).filter(Boolean);
}

// What this student has already met: id -> { wrong, at }
export async function seenMap() {
  const rows = await pull(() => sb.from('ex_seen').select('question_id, wrong, last_choice, last_at').order('question_id'));
  // skip: met in a test but never answered yet (it goes in the mistake notebook too)
  return new Map(rows.map(r => [r.question_id, { wrong: r.wrong, skip: !r.wrong && r.last_choice == null, at: r.last_at }]));
}
