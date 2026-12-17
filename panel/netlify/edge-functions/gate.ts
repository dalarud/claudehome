// Kodspärr för den publicerade panelen (Netlify Edge Function).
//
// Netlifys gratisplan saknar lösenordsskydd, så spärren görs här i stället.
// Sifferkoden ligger i miljövariabeln PANEL_CODE hos Netlify, aldrig i
// koden. Den som skrivit rätt kod får en kaka som gäller i ett år.
// Saknas variabeln släpps ingen in (spärren stänger hellre än öppnar).
//
// Koden är kort (fyra siffror), därför:
// - kakan är en HMAC med en slumpad hemlighet som bara finns på servern (Blobs),
//   så den går inte att räkna fram ur koden;
// - felaktiga försök spärras: högst 5 per enhet och kvart, och högst 20 totalt per
//   timme. Redan inloggade enheter påverkas inte av spärren.

import { getStore } from '@netlify/blobs';

declare const Netlify: { env: { get(name: string): string | undefined } };

interface Ctx {
  ip?: string;
  cookies: {
    get(name: string): string | undefined;
    set(opts: Record<string, unknown>): void;
  };
}

const COOKIE = 'ch_gate';
const LOGIN = '/__login';
// Koppla med telefonen: paddan skapar en engångslänk (QR-kod) som släpper in
// telefonen i ett dygn, så att inloggningar kan göras där i stället för att
// koder och lösenord skrivs över till paddan.
const PAR = '/__par/';
const PAR_MS = 10 * 60_000;
const PAR_WHAT = /^(spotify|smartthings|defa|kia|platser|ps)(-[\w-]{1,40})?$/;

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const store = () => getStore({ name: 'gate', consistency: 'strong' });

let secret: string | null = null;
async function getSecret(): Promise<string> {
  if (secret) return secret;
  const s = store();
  let v = (await s.get('secret', { type: 'text' })) as string | null;
  if (!v) {
    v = hex(crypto.getRandomValues(new Uint8Array(32)));
    await s.set('secret', v, { onlyIfNew: true });
    v = ((await s.get('secret', { type: 'text' })) as string | null) ?? v;
  }
  secret = v;
  return v;
}

async function tokenFor(code: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(await getSecret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`claude-home-gate:${code}`)));
}

interface Fails { n: number; first: number }
const LIMITS = { ip: { n: 5, ms: 15 * 60_000 }, all: { n: 20, ms: 60 * 60_000 } };

async function blocked(ip: string): Promise<number> {
  const s = store();
  const now = Date.now();
  let wait = 0;
  for (const [k, lim] of [[`fail:${ip}`, LIMITS.ip], ['fail:all', LIMITS.all]] as const) {
    const f = (await s.get(k, { type: 'json' })) as Fails | null;
    if (f && now - f.first < lim.ms && f.n >= lim.n) wait = Math.max(wait, f.first + lim.ms - now);
  }
  return wait;
}

async function failed(ip: string): Promise<void> {
  const s = store();
  const now = Date.now();
  for (const [k, lim] of [[`fail:${ip}`, LIMITS.ip], ['fail:all', LIMITS.all]] as const) {
    const f = (await s.get(k, { type: 'json' })) as Fails | null;
    await s.setJSON(k, f && now - f.first < lim.ms ? { n: f.n + 1, first: f.first } : { n: 1, first: now });
  }
}

function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function page(fel: boolean | string, status: number, next = '/'): Response {
  const safeNext = next.replace(/["<>&]/g, '');
  const html = `<!doctype html>
<html lang="sv"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Claude Home</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1f1e1d;color:#f5f4ef;
       font:16px/1.5 Inter,-apple-system,system-ui,sans-serif}
  form{width:min(360px,90vw);display:grid;gap:14px}
  h1{font-size:22px;font-weight:600;margin:0}
  p{margin:0;color:#b8b5a9}
  input,button{font:inherit;min-height:52px;border-radius:12px;border:1px solid #3d3b37;padding:0 16px}
  input{background:#2b2a27;color:#f5f4ef;font-size:24px;letter-spacing:.3em;text-align:center}
  button{background:#d97757;border-color:#d97757;color:#1f1e1d;font-weight:600}
  .fel{color:#e5897a}
</style></head><body>
<form method="post" action="${LOGIN}">
  <h1>Claude Home</h1>
  <p>Skriv koden för panelen.</p>
  ${fel ? `<p class="fel">${typeof fel === 'string' ? fel : 'Fel kod. Försök igen.'}</p>` : ''}
  <input type="hidden" name="next" value="${safeNext}">
  <input type="password" name="losenord" inputmode="numeric" pattern="[0-9]*" autocomplete="current-password" autofocus required aria-label="Kod">
  <button type="submit">Öppna</button>
</form>
<script>
  // Adressens #-del (t.ex. #/maskiner) skickas inte till servern; lägg till den så att man hamnar rätt.
  document.querySelector('[name=next]').value += location.hash;
</script></body></html>`;
  return new Response(html, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export default async (request: Request, context: Ctx) => {
  const password = Netlify.env.get('PANEL_CODE');
  if (!password) return new Response('Panelen är inte konfigurerad.', { status: 503 });
  const token = await tokenFor(password);

  const url = new URL(request.url);
  if (url.pathname === LOGIN && request.method === 'POST') {
    const form = await request.formData();
    const next0 = String(form.get('next') ?? '/');
    const ip = context.ip ?? request.headers.get('x-nf-client-connection-ip') ?? 'okänd';
    const wait = await blocked(ip);
    if (wait > 0) return page(`För många försök. Vänta ${Math.ceil(wait / 60_000)} min.`, 429, next0);
    const given = String(form.get('losenord') ?? '').replace(/\s+/g, '');
    if (!same(await tokenFor(given), token)) {
      await failed(ip);
      await new Promise((r) => setTimeout(r, 800));
      return page(true, 401, next0);
    }
    context.cookies.set({
      name: COOKIE,
      value: token,
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      expires: new Date(Date.now() + 365 * 24 * 3600 * 1000),
    });
    const next = String(form.get('next') ?? '/');
    const target = /^\/(?![/\\])/.test(next) && next !== LOGIN ? next : '/';
    return new Response(null, { status: 303, headers: { location: target } });
  }

  const cookie = context.cookies.get(COOKIE);
  const inne = !!cookie && same(cookie, token);

  if (url.pathname === PAR + 'ny' && request.method === 'POST') {
    if (!inne) return new Response(JSON.stringify({ error: 'Logga in på panelen först.' }), { status: 401, headers: { 'content-type': 'application/json' } });
    const body = (await request.json().catch(() => ({}))) as { what?: string };
    const what = PAR_WHAT.test(String(body.what)) ? String(body.what) : 'spotify';
    const t = hex(crypto.getRandomValues(new Uint8Array(16)));
    const exp = Date.now() + PAR_MS;
    await store().setJSON(`par:${t}`, { exp, what });
    return new Response(JSON.stringify({ url: `${url.origin}${PAR}${t}`, exp }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  }

  if (url.pathname.startsWith(PAR) && request.method === 'GET') {
    const t = url.pathname.slice(PAR.length);
    const ip = context.ip ?? request.headers.get('x-nf-client-connection-ip') ?? 'okänd';
    const gone = () => page('Länken har redan använts eller gått ut. Visa en ny QR-kod på paddan.', 410);
    if (!/^[0-9a-f]{32}$/.test(t)) return gone();
    if ((await blocked(ip)) > 0) return page('För många försök. Vänta en stund.', 429);
    const s = store();
    const p = (await s.get(`par:${t}`, { type: 'json' })) as { exp: number; what: string } | null;
    if (!p || p.exp < Date.now()) {
      await failed(ip);
      return gone();
    }
    await s.delete(`par:${t}`); // engångs
    context.cookies.set({ name: COOKIE, value: token, path: '/', httpOnly: true, secure: true, sameSite: 'Lax', expires: new Date(Date.now() + 24 * 3600 * 1000) });
    return new Response(null, { status: 303, headers: { location: `/#/koppla/${p.what}`, 'cache-control': 'no-store' } });
  }

  if (inne) return; // släpp igenom till sidan

  return page(false, 401, request.method === 'GET' ? url.pathname + url.search : '/');
};

// Ingen inline-config här: spärren deklareras i netlify.toml så att den alltid
// körs FÖRE de andra edge-funktionerna (inline-funktioner körs i bokstavsordning,
// och defa.ts kom då före gate.ts).
