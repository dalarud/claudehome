// Kodspärr för den publicerade panelen (Netlify Edge Function).
//
// Netlifys gratisplan saknar lösenordsskydd, så spärren görs här i stället.
// Sifferkoden ligger i miljövariabeln PANEL_CODE hos Netlify, aldrig i
// koden. Den som skrivit rätt kod får en kaka som gäller i ett år.
// Saknas variabeln släpps ingen in (spärren stänger hellre än öppnar).

declare const Netlify: { env: { get(name: string): string | undefined } };

interface Ctx {
  cookies: {
    get(name: string): string | undefined;
    set(opts: Record<string, unknown>): void;
  };
}

const COOKIE = 'ch_gate';
const LOGIN = '/__login';

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function page(fel: boolean, status: number, next = '/'): Response {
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
  ${fel ? '<p class="fel">Fel kod. Försök igen.</p>' : ''}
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
  const token = await sha256(`claude-home-gate:${password}`);

  const url = new URL(request.url);
  if (url.pathname === LOGIN && request.method === 'POST') {
    const form = await request.formData();
    const given = String(form.get('losenord') ?? '').replace(/\s+/g, '');
    if (!same(await sha256(`claude-home-gate:${given}`), token)) {
      await new Promise((r) => setTimeout(r, 800));
      return page(true, 401, String(form.get('next') ?? '/'));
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
  if (cookie && same(cookie, token)) return; // släpp igenom till sidan

  return page(false, 401, request.method === 'GET' ? url.pathname + url.search : '/');
};

export const config = {
  path: '/*',
  // Manifest och ikoner hämtas ibland utan kakor (hemskärmsikonen).
  // Telefonernas platsrapporter har ingen kaka; de har en egen nyckel i adressen (plats.ts).
  excludedPath: ['/manifest.webmanifest', '/icons/*', '/plats/rapport/*'],
};
