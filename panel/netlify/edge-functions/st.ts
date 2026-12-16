// SmartThings via panelens egen server (Netlify Edge Function).
//
// Inloggningen till SmartThings sparas här på servern (Netlify Blobs), inte på
// plattan. Då fungerar den på alla enheter som skrivit panelens kod, och
// OAuth-token förnyas på ett ställe. Allt ligger bakom kodspärren (gate.ts).
//
//   GET    /st/status          → { configured, kind, oauth, expires }
//   POST   /st/token {token}   → spara en personlig token (PAT, gäller 24 h hos Samsung)
//   DELETE /st/token           → koppla från
//   GET    /st/oauth/start     → Samsungs inloggning (kräver ST_CLIENT_ID/ST_CLIENT_SECRET)
//   GET    /st/oauth/callback  → byter koden mot token och sparar
//   *      /st/api/...         → https://api.smartthings.com/v1/... med sparad token

import { getStore } from '@netlify/blobs';

declare const Netlify: { env: { get(name: string): string | undefined } };

interface Ctx {
  cookies: { get(name: string): string | undefined; set(opts: Record<string, unknown>): void };
}

type Auth =
  | { kind: 'pat'; token: string; saved: number }
  | { kind: 'oauth'; access: string; refresh: string; expires: number };

const API = 'https://api.smartthings.com/v1';
const AUTHORIZE = 'https://api.smartthings.com/oauth/authorize';
const TOKEN = 'https://auth-global.api.smartthings.com/oauth/token';
const SCOPES = 'r:devices:* x:devices:* r:locations:*';
// Bara de delar av API:t som panelen behöver.
const ALLOWED = /^\/(devices|locations|rooms)(\/|$)/;
const KEY = 'auth';

const store = () => getStore({ name: 'smartthings', consistency: 'strong' });

function creds() {
  const id = Netlify.env.get('ST_CLIENT_ID');
  const secret = Netlify.env.get('ST_CLIENT_SECRET');
  return id && secret ? { id, secret } : null;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

async function tokenRequest(body: Record<string, string>, c: { id: string; secret: string }) {
  return fetch(TOKEN, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: 'Basic ' + btoa(`${c.id}:${c.secret}`) },
    body: new URLSearchParams({ client_id: c.id, ...body }),
  });
}

async function loadAuth(): Promise<Auth | null> {
  return (await store().get(KEY, { type: 'json' })) as Auth | null;
}

async function saveOAuth(j: { access_token: string; refresh_token?: string; expires_in?: number }, prevRefresh = '') {
  const a: Auth = { kind: 'oauth', access: j.access_token, refresh: j.refresh_token || prevRefresh, expires: Date.now() + (j.expires_in || 86_400) * 1000 };
  await store().setJSON(KEY, a);
  return a;
}

/** Giltig access-token, förnyad vid behov. */
async function accessToken(force = false): Promise<string | null> {
  const a = await loadAuth();
  if (!a) return null;
  if (a.kind === 'pat') return a.token;
  if (!force && a.expires - Date.now() > 5 * 60_000) return a.access;
  const c = creds();
  if (!c) return null;
  const res = await tokenRequest({ grant_type: 'refresh_token', refresh_token: a.refresh }, c);
  if (!res.ok) return null;
  return (await saveOAuth(await res.json(), a.refresh)).access;
}

async function forward(request: Request, rest: string, search: string, token: string, body?: string) {
  return fetch(API + rest + search, {
    method: request.method,
    headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body,
  });
}

export default async (request: Request, context: Ctx) => {
  const url = new URL(request.url);
  const path = url.pathname;
  const c = creds();

  if (path.startsWith('/st/api/')) {
    const rest = path.slice('/st/api'.length);
    if (!ALLOWED.test(rest)) return json({ error: 'not allowed' }, 403);
    let token = await accessToken();
    if (!token) return json({ error: 'SmartThings är inte kopplat' }, 401);
    const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.text();
    let res = await forward(request, rest, url.search, token, body);
    if (res.status === 401) {
      const a = await loadAuth();
      if (a?.kind === 'oauth') {
        token = await accessToken(true);
        if (token) res = await forward(request, rest, url.search, token, body);
      }
    }
    return new Response(res.body, { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' } });
  }

  if (path === '/st/status') {
    const a = await loadAuth();
    return json({
      configured: !!a,
      kind: a?.kind ?? null,
      oauth: !!c,
      // En PAT slutar gälla 24 h efter att den skapades hos Samsung; vi vet bara när den sparades.
      expires: a?.kind === 'pat' ? a.saved + 24 * 3600_000 : null,
    });
  }

  if (path === '/st/token') {
    if (request.method === 'DELETE') {
      await store().delete(KEY);
      return json({ ok: true });
    }
    if (request.method === 'POST') {
      const { token } = (await request.json()) as { token?: string };
      const t = String(token ?? '').trim();
      if (!/^[\w-]{20,}$/.test(t)) return json({ error: 'Det ser inte ut som en SmartThings-token.' }, 400);
      const test = await fetch(`${API}/devices`, { headers: { authorization: `Bearer ${t}`, accept: 'application/json' } });
      if (!test.ok) return json({ error: `SmartThings godkände inte token (${test.status}).` }, 400);
      const n = ((await test.json()) as { items?: unknown[] }).items?.length ?? 0;
      await store().setJSON(KEY, { kind: 'pat', token: t, saved: Date.now() } satisfies Auth);
      return json({ ok: true, devices: n });
    }
  }

  const redirect = `${url.origin}/st/oauth/callback`;

  if (path === '/st/oauth/start') {
    if (!c) return json({ error: 'Ingen SmartThings-app är konfigurerad.' }, 404);
    const state = crypto.randomUUID();
    context.cookies.set({ name: 'st_state', value: state, path: '/st/oauth', httpOnly: true, secure: true, sameSite: 'Lax', expires: new Date(Date.now() + 600_000) });
    const q = new URLSearchParams({ client_id: c.id, response_type: 'code', redirect_uri: redirect, scope: SCOPES, state });
    return Response.redirect(`${AUTHORIZE}?${q}`, 302);
  }

  if (path === '/st/oauth/callback') {
    const back = (msg: string) => Response.redirect(`${url.origin}/#/maskiner?st=${encodeURIComponent(msg)}`, 302);
    if (!c) return back('ingen-app');
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    if (!code || !state || state !== context.cookies.get('st_state')) return back('avbrutet');
    const res = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirect }, c);
    if (!res.ok) return back(`nej-${res.status}`);
    await saveOAuth(await res.json());
    return back('ok');
  }

  return json({ error: 'okänd väg' }, 404);
};

export const config = { path: '/st/*' };
