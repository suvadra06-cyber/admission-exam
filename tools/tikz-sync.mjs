// Run by .github/workflows/tikz.yml: draws the figures Othoi AI MTs are waiting for and sends them back.
// It proves it is this repository's Actions run with GitHub's own OIDC token (audience othoi-tikz).
import fs from 'fs'; import os from 'os'; import path from 'path';
import { draw } from './tikz-lib.mjs';

const FN = 'https://momqgnhkbgkcgirhltmj.supabase.co/functions/v1/tikz-sync';
async function token() {
  const u = `${process.env.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=othoi-tikz`;
  const r = await fetch(u, { headers: { Authorization: `Bearer ${process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` } });
  if (!r.ok) throw new Error(`OIDC token: ${r.status}`);
  return (await r.json()).value;
}
const call = async (method, body) => {
  const r = await fetch(FN, { method, headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method}: ${r.status} ${j.error || ''}`);
  return j;
};

const mode = process.argv[2];
const { todo } = await call('GET');
if (mode === 'count') { fs.appendFileSync(process.env.GITHUB_OUTPUT, `todo=${todo.length}\n`); console.log('figures waiting:', todo.length); process.exit(0); }
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-'));
const items = todo.map(({ id, tikz }) => ({ id, svg: draw(tikz, work) }));
console.log('drawn', items.filter((i) => i.svg).length, 'failed', items.filter((i) => !i.svg).length);
if (items.length) console.log(await call('POST', { items }));
