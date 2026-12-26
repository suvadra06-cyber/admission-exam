// Builds bank/bank.json from bank/src/*.txt (real past questions, each set with its source).
// Line format: subj|chapter|question|o1|o2|o3|o4|answer(1-4); "|" inside $...$ is math, not a separator.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const dir = new URL('./src/', import.meta.url);

function split(line) {
  const out = []; let cur = '', math = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '\\' && line[i + 1] === '$') { cur += '\\$'; i++; continue; }
    if (c === '$') math = !math;
    if (c === '|' && !math) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out.map(s => s.trim());
}

const sets = [], questions = [], errors = [];
for (const f of readdirSync(dir).filter(f => f.endsWith('.txt')).sort()) {
  let set = null;
  readFileSync(new URL(f, dir), 'utf8').split('\n').forEach((raw, n) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    if (line.startsWith('@set|')) {
      const [, id, uni, unit, label, year, src] = line.split('|');
      set = { id, uni, unit, label, year: +year, src };
      sets.push(set); return;
    }
    const p = split(line);
    const where = `${f}:${n + 1}`;
    if (!set) return errors.push(where + ' no @set before it');
    if (p.length !== 8) return errors.push(`${where} has ${p.length} fields`);
    const [s, ch, q, o1, o2, o3, o4, a] = p;
    if (!['phy', 'chem', 'math', 'bio'].includes(s)) errors.push(where + ' bad subject ' + s);
    if (!/^[pcmb][12]-\d+$/.test(ch)) errors.push(where + ' bad chapter ' + ch);
    if (!/^[1-4]$/.test(a)) errors.push(where + ' bad answer ' + a);
    for (const t of [q, o1, o2, o3, o4]) if (((t.match(/(?<!\\)\$/g) || []).length) % 2) errors.push(where + ' odd $ in: ' + t);
    questions.push({ set: set.id, s, ch, q, o: [o1, o2, o3, o4], a: +a - 1 });
  });
}
const ids = new Set();
for (const s of sets) { if (ids.has(s.id)) errors.push('duplicate set ' + s.id); ids.add(s.id); }
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
writeFileSync(new URL('./bank.json', import.meta.url), JSON.stringify({ v: 1, sets, questions }));
console.log(`${questions.length} questions in ${sets.length} sets`);
