// tikz-sync (Supabase Edge Function, Deno). The GitHub Actions job .github/workflows/tikz.yml draws the TikZ
// figures of Othoi AI MTs (XeLaTeX + dvisvgm cannot run here). GET lists the figures still to draw; POST sends
// back { items: [{ id, svg }] } (svg null when one would not draw). Only Actions runs of this repository get in:
// each call carries GitHub's own signed OIDC token, checked here against GitHub's public keys. No secret is kept.
// Deploy with "Verify JWT" off, since the caller's token is GitHub's, not Supabase's.

const REPO = 'suvadra06-cyber/admission-exam';
const ISSUER = 'https://token.actions.githubusercontent.com';
const AUDIENCE = 'othoi-tikz';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

let keys: { at: number; list: any[] } | null = null;
async function githubKeys(): Promise<any[]> {
  if (keys && Date.now() - keys.at < 3_600_000) return keys.list;
  const r = await fetch(`${ISSUER}/.well-known/jwks`);
  if (!r.ok) throw new Error('GitHub keys unavailable');
  keys = { at: Date.now(), list: (await r.json()).keys || [] };
  return keys.list;
}

async function checkToken(req: Request): Promise<boolean> {
  const m = (req.headers.get('authorization') || '').match(/^Bearer\s+([\w-]+)\.([\w-]+)\.([\w-]+)$/);
  if (!m) return false;
  const [, h, p, sig] = m;
  const head = JSON.parse(new TextDecoder().decode(b64url(h)));
  if (head.alg !== 'RS256') return false;
  const jwk = (await githubKeys()).find((k) => k.kid === head.kid);
  if (!jwk) return false;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(sig), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) return false;
  const c = JSON.parse(new TextDecoder().decode(b64url(p)));
  const now = Date.now() / 1000;
  return c.iss === ISSUER && c.aud === AUDIENCE && c.repository === REPO && c.exp > now && (c.nbf ?? 0) <= now + 60;
}

async function rpc(name: string, args: unknown) {
  const url = Deno.env.get('SUPABASE_URL'), sk = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const r = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST', headers: { apikey: sk!, Authorization: `Bearer ${sk}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args),
  });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${name}: ${body?.message || r.status}`);
  return body;
}

Deno.serve(async (req) => {
  try {
    if (!(await checkToken(req))) return json({ error: 'Not allowed' }, 401);
    if (req.method === 'GET') return json({ todo: await rpc('ex_tikz_todo', {}) });
    if (req.method !== 'POST') return json({ error: 'Use GET or POST' }, 405);
    const items = ((await req.json())?.items || []).slice(0, 40);
    const done: string[] = [];
    for (const it of items) {
      if (typeof it?.id !== 'string') continue;
      const svg = typeof it.svg === 'string' && it.svg.length < 300_000 ? it.svg : null;
      done.push(await rpc('ex_tikz_put', { p_id: it.id, p_svg: svg }));
    }
    return json({ ok: true, done: done.length });
  } catch (e) {
    console.log(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
