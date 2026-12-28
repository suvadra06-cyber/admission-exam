// Nirnayok push notifications (Supabase Edge Function, Deno). Verify JWT off: anyone may call it, but it only
// sends what the database has already queued (ex_push_queue), so a call can never make up a message.
//   GET  -> { key }      the public VAPID key the browser needs to subscribe
//   POST -> { sent, gone } sends the queued notifications to the saved phones and browsers
// The VAPID key pair is made here the first time it is needed and kept in ex_push_keys, which only the
// service role can read. Web Push encryption (RFC 8291, aes128gcm) and VAPID (RFC 8292) use Web Crypto only.

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, apikey, authorization' };
const SITE = 'https://suvadra06-cyber.github.io/admission-exam/';
const te = new TextEncoder();

const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

function env() {
  const url = Deno.env.get('SUPABASE_URL')!, sk = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const head = { apikey: sk, Authorization: `Bearer ${sk}`, 'Content-Type': 'application/json' };
  return {
    get: (path: string) => fetch(`${url}/rest/v1/${path}`, { headers: head }).then((r) => r.json()),
    post: (path: string, body: unknown, prefer = '') => fetch(`${url}/rest/v1/${path}`, { method: 'POST', headers: { ...head, ...(prefer ? { Prefer: prefer } : {}) }, body: JSON.stringify(body) }),
    del: (path: string) => fetch(`${url}/rest/v1/${path}`, { method: 'DELETE', headers: head }),
  };
}

// The VAPID key pair, made once.
async function vapid(db: ReturnType<typeof env>) {
  let row = (await db.get('ex_push_keys?id=eq.1&select=public_key,private_jwk'))?.[0];
  if (!row) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const pub = b64u(await crypto.subtle.exportKey('raw', kp.publicKey));
    const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    await db.post('ex_push_keys?on_conflict=id', { id: 1, public_key: pub, private_jwk: jwk }, 'resolution=ignore-duplicates');
    row = (await db.get('ex_push_keys?id=eq.1&select=public_key,private_jwk'))[0];   // whichever call won keeps its pair
  }
  const key = await crypto.subtle.importKey('jwk', row.private_jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return { pub: row.public_key as string, key };
}

async function vapidHeader(endpoint: string, v: { pub: string; key: CryptoKey }) {
  const aud = new URL(endpoint).origin;
  const head = b64u(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(te.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SITE })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, v.key, te.encode(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${v.pub}`;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, bytes * 8));
}

// RFC 8291: encrypt one message for one subscription.
export async function encrypt(p256dh: string, authSecret: string, text: string) {
  const ua = unb64u(p256dh), auth = unb64u(authSecret);
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(auth, shared, cat(te.encode('WebPush: info\0'), ua, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(te.encode(text), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]);   // record size 4096
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}

async function send(sub: { endpoint: string; p256dh: string; auth: string }, msg: unknown, v: { pub: string; key: CryptoKey }) {
  const body = await encrypt(sub.p256dh, sub.auth, JSON.stringify(msg));
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { Authorization: await vapidHeader(sub.endpoint, v), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal' },
    body,
  });
  await r.body?.cancel();
  return r.status;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  try {
    const db = env();
    const v = await vapid(db);
    if (req.method === 'GET') return json({ key: v.pub });
    let sent = 0, gone = 0;
    for (let round = 0; round < 5; round++) {
      // ex_push_claim marks up to 50 queued messages as taken and returns them, so two calls never send one twice.
      const jobs = await (await db.post('rpc/ex_push_claim', {})).json();
      if (!Array.isArray(jobs) || !jobs.length) break;
      for (const j of jobs) {
        const msg = { title: j.title, body: j.body || '', url: j.url || './', tag: j.tag || undefined };
        const subs = j.user_id ? await db.get(`ex_push_subs?user_id=eq.${j.user_id}&select=endpoint,p256dh,auth`) : [];
        if (!j.user_id) for (let from = 0; ; from += 1000) {   // everyone: read the list in pages
          const page = await db.get(`ex_push_subs?select=endpoint,p256dh,auth&order=endpoint&offset=${from}&limit=1000`);
          if (!Array.isArray(page) || !page.length) break;
          subs.push(...page);
          if (page.length < 1000) break;
        }
        await Promise.all((Array.isArray(subs) ? subs : []).map(async (s) => {
          try {
            const st = await send(s, msg, v);
            if (st === 404 || st === 410) { gone++; await db.del(`ex_push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`); }
            else if (st < 300) sent++;
          } catch { /* one bad phone must not stop the rest */ }
        }));
      }
    }
    return json({ sent, gone });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
