// Written answers (Supabase Edge Function, Deno). "Verify JWT" must be OFF: guests send answers without an account.
// Every call is checked in the database with the caller's own sign-in or their attempt token.
//   { action: "send", attempt, token, question, image }   image: JPEG as base64, one page of an answer
//   { action: "view", attempt, token }                    links to the pages, good for one hour
// Photos go to the private bucket "answers"; nobody can list or open them without this check.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BASE64 = 2_800_000;   // about 2 MB

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const apikey = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '';
    const auth = req.headers.get('Authorization') || `Bearer ${apikey}`;
    const b = await req.json().catch(() => ({}));
    if (!UUID.test(b.attempt || '') || (b.token && !UUID.test(b.token))) return json({ error: 'Attempt not found' }, 400);
    const token = b.token || null;
    // rpc with the caller's own rights
    const ask = async (fn: string, args: unknown) => {
      const r = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey, Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
      const d = await r.json().catch(() => null);
      if (!r.ok) throw new Error(d?.message || 'Not allowed');
      return d;
    };
    const admin = { apikey: service, Authorization: `Bearer ${service}` };

    if (b.action === 'send') {
      if (!UUID.test(b.question || '')) return json({ error: 'Question not in this exam' }, 400);
      if (typeof b.image !== 'string' || b.image.length < 100 || b.image.length > MAX_BASE64) return json({ error: 'The photo is too big' }, 400);
      if (await ask('ex_written_can', { p_attempt: b.attempt, p_token: token, p_question: b.question }) !== true) return json({ error: 'Time is over, or this question already has 6 pages' }, 403);
      const bytes = Uint8Array.from(atob(b.image), (c) => c.charCodeAt(0));
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return json({ error: 'Send a JPEG photo' }, 400);
      const path = `${b.attempt}/${crypto.randomUUID()}.jpg`;
      const up = await fetch(`${url}/storage/v1/object/answers/${path}`, { method: 'POST', headers: { ...admin, 'Content-Type': 'image/jpeg' }, body: bytes });
      if (!up.ok) return json({ error: 'The photo could not be saved' }, 500);
      const add = await fetch(`${url}/rest/v1/rpc/ex_written_add`, { method: 'POST', headers: { ...admin, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_attempt: b.attempt, p_question: b.question, p_path: path }) });
      if (!add.ok) return json({ error: 'The photo could not be saved' }, 500);
      return json({ pages: await add.json() });
    }

    if (b.action === 'view') {
      const rows = await ask('ex_written_paths', { p_attempt: b.attempt, p_token: token }) as { question: string; pages: string[]; marked: string[] }[];
      const all = [...new Set(rows.flatMap((r) => [...r.pages, ...r.marked]))];
      if (!all.length) return json({ items: [] });
      const s = await fetch(`${url}/storage/v1/object/sign/answers`, { method: 'POST', headers: { ...admin, 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: 3600, paths: all }) });
      const signed = await s.json();
      if (!s.ok) return json({ error: 'The photos could not be opened' }, 500);
      const link = new Map(signed.map((x: any) => [x.path, x.signedURL ? `${url}/storage/v1${x.signedURL}` : null]));
      return json({ items: rows.map((r) => ({ question: r.question, pages: r.pages.map((p) => link.get(p)).filter(Boolean), marked: r.marked.map((p) => link.get(p)).filter(Boolean) })) });
    }
    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});
