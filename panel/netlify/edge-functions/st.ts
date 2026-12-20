// SmartThings via panelens egen server (Netlify Edge Function).
//
// Inloggningen till SmartThings sparas här på servern (Netlify Blobs), inte på
// plattan. Då fungerar den på alla enheter som skrivit panelens kod, och
// OAuth-token förnyas på ett ställe. Allt ligger bakom kodspärren (gate.ts).
//
//   GET    /st/status          → { configured, kind, oauth, expires }
//   POST   /st/token {token}   → spara en personlig token (PAT, gäller 24 h hos Samsung)
//   DELETE /st/token           → koppla från
//   POST   /st/oauth/setup     → skapa en egen OAuth-app i SmartThings med den sparade token
//   POST   /st/oauth/client    → spara klient-id och hemlighet för en app man skapat själv
//   GET    /st/oauth/start     → Samsungs inloggning (en gång; sen förnyas den automatiskt)
//   GET    /st/oauth/callback  → byter koden mot token och sparar
//   *      /st/api/...         → https://api.smartthings.com/v1/... med sparad token

import { getStore } from '@netlify/blobs';
import { noteraFel } from '../lib/halsa-fel';

declare const Netlify: { env: { get(name: string): string | undefined } };

interface Ctx {
  cookies: { get(name: string): string | undefined; set(opts: Record<string, unknown>): void };
}

type Auth =
  | { kind: 'pat'; token: string; saved: number }
  | { kind: 'oauth'; access: string; refresh: string; expires: number };

const API = 'https://api.smartthings.com/v1';
const AUTHORIZE = 'https://api.smartthings.com/oauth/authorize';
const TOKEN = 'https://api.smartthings.com/oauth/token';
const SCOPES = 'r:devices:* x:devices:* r:locations:*';
// Bara de delar av API:t som panelen behöver.
const ALLOWED = /^\/(devices|locations|rooms)(\/|$)/;
const KEY = 'auth';

const store = () => getStore({ name: 'smartthings', consistency: 'strong' });

type Client = { id: string; secret: string };

/** OAuth-appen: från miljövariabler hos Netlify, annars den panelen skapat (Blobs). */
async function creds(): Promise<Client | null> {
  const id = Netlify.env.get('ST_CLIENT_ID');
  const secret = Netlify.env.get('ST_CLIENT_SECRET');
  if (id && secret) return { id, secret };
  const c = (await store().get('client', { type: 'json' })) as Client | null;
  return c?.id && c?.secret ? c : null;
}

async function hmac(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// state utan kaka: tid + signatur. Fungerar även om inloggningen avslutas i en annan
// webbläsarflik än den som började (vanligt på iPad när panelen ligger på hemskärmen).
async function makeState(c: Client): Promise<string> {
  const t = String(Date.now());
  return `${t}.${await hmac(c.secret, t)}`;
}
async function checkState(c: Client, state: string): Promise<boolean> {
  const [t, sig] = state.split('.');
  if (!t || !sig || Date.now() - Number(t) > 20 * 60_000) return false;
  return sig === (await hmac(c.secret, t));
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

async function tokenRequest(body: Record<string, string>, c: Client) {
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
  await noteraFel('st', null);
  return a;
}

/** Giltig access-token, förnyad vid behov. */
async function accessToken(force = false): Promise<string | null> {
  const a = await loadAuth();
  if (!a) return null;
  if (a.kind === 'pat') return a.token;
  if (!force && a.expires - Date.now() > 5 * 60_000) return a.access;
  const c = await creds();
  if (!c) return null;
  const res = await tokenRequest({ grant_type: 'refresh_token', refresh_token: a.refresh }, c);
  if (!res.ok) {
    // Två samtidiga förnyelser: den andra misslyckas, men den första har sparat ny token.
    const now = await loadAuth();
    if (now?.kind === 'oauth' && now.access !== a.access && now.expires > Date.now()) return now.access;
    return null;
  }
  return (await saveOAuth(await res.json(), a.refresh)).access;
}

async function forward(request: Request, rest: string, search: string, token: string, body?: string) {
  return fetch(API + rest + search, {
    method: request.method,
    headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body,
  });
}

export default async (request: Request, _context: Ctx) => {
  const url = new URL(request.url);
  const path = url.pathname;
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
    // 401: nyckeln gäller inte längre. (403 är Samsungs betalplan, inte inloggningen.)
    if (res.status === 401) await noteraFel('st', 'SmartThings godtar inte inloggningen längre');
    else if (res.ok) await noteraFel('st', null);
    return new Response(res.body, { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' } });
  }

  const c = await creds();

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
      await noteraFel('st', null);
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
      await noteraFel('st', null);
      return json({ ok: true, devices: n });
    }
  }

  const redirect = `${url.origin}/st/oauth/callback`;

  if (path === '/st/oauth/setup' && request.method === 'POST') {
    if (c) return json({ ok: true, existed: true });
    const a = await loadAuth();
    if (a?.kind !== 'pat') return json({ error: 'Koppla först med en personlig token.' }, 400);
    const suffix = crypto.randomUUID().slice(0, 8);
    const body = {
      appName: `claude-home-${suffix}`,
      displayName: 'Claude Home',
      description: 'Familjens hemmapanel: läser och styr tvättmaskin, torktumlare m.m.',
      singleInstance: true,
      appType: 'API_ONLY',
      classifications: ['CONNECTED_SERVICE'],
      principalType: 'LOCATION',
      oauth: { clientName: 'Claude Home', scope: SCOPES.split(' '), redirectUris: [redirect] },
    };
    const res = await fetch(`${API}/apps?signatureType=ST_PADLOCK&requireConfirmation=false`, {
      method: 'POST',
      headers: { authorization: `Bearer ${a.token}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) {
      const why = res.status === 403 || res.status === 401
        ? 'Token saknar behörighet att skapa appar (kryssa i Apps när du skapar token), eller så tillåter Samsung inte det för ditt konto.'
        : `SmartThings svarade ${res.status}.`;
      return json({ error: why, status: res.status, detail: text.slice(0, 300) }, 400);
    }
    const j = JSON.parse(text) as { oauthClientId?: string; oauthClientSecret?: string; app?: { appId?: string } };
    if (!j.oauthClientId || !j.oauthClientSecret) return json({ error: 'SmartThings skapade appen men gav inget klient-id.', detail: text.slice(0, 300) }, 400);
    await store().setJSON('client', { id: j.oauthClientId, secret: j.oauthClientSecret, appId: j.app?.appId ?? '' });
    return json({ ok: true });
  }

  if (path === '/st/oauth/client' && request.method === 'POST') {
    const { id, secret } = (await request.json()) as { id?: string; secret?: string };
    if (!id?.trim() || !secret?.trim()) return json({ error: 'Både klient-id och hemlighet behövs.' }, 400);
    await store().setJSON('client', { id: id.trim(), secret: secret.trim() });
    return json({ ok: true });
  }

  if (path === '/st/oauth/start') {
    if (!c) return json({ error: 'Ingen SmartThings-app är konfigurerad.' }, 404);
    const state = await makeState(c);
    const q = new URLSearchParams({ client_id: c.id, response_type: 'code', redirect_uri: redirect, scope: SCOPES, state });
    return Response.redirect(`${AUTHORIZE}?${q}`, 302);
  }

  if (path === '/st/oauth/callback') {
    const back = (msg: string) => Response.redirect(`${url.origin}/#/kopplingar?st=${encodeURIComponent(msg)}`, 302);
    if (!c) return back('ingen-app');
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    if (!code || !state || !(await checkState(c, state))) return back('avbrutet');
    const res = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirect }, c);
    if (!res.ok) return back(`nej-${res.status}`);
    await saveOAuth(await res.json());
    return back('ok');
  }

  return json({ error: 'okänd väg' }, 404);
};

export const config = { path: '/st/*' };
