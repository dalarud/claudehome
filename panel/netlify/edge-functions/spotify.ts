// Spotify Connect via panelens egen server (Netlify Edge Function).
//
// Familjen skapar en egen app på developer.spotify.com (gratis) och klistrar in
// dess Client ID i panelen. Inloggningen sker med PKCE, så ingen hemlig nyckel
// behövs. Nycklarna sparas här på servern (Netlify Blobs), aldrig på plattan.
// Allt ligger bakom kodspärren (gate.ts).
//
//   GET    /spotify/status            → { configured, connected, redirect, user }
//   POST   /spotify/config {clientId} → spara appens Client ID
//   GET    /spotify/login             → skickar vidare till Spotifys inloggning
//   GET    /spotify/callback          → Spotify skickar tillbaka hit, nycklar sparas
//   DELETE /spotify/login             → logga ut
//   GET    /spotify/token             → { token, expires } till panelens egen spelare (Web Playback SDK)
//   *      /spotify/api/<sökväg>      → api.spotify.com/v1/<sökväg> (me/…, search, artists, albums, playlists, tracks)
//
// Behörigheterna utökades i december 2026 (spara låtar, spellistor, favoritartister).
// Status säger relogin: true när inloggningen saknar någon av dem.

import { getStore } from '@netlify/blobs';
import { noteraFel } from '../lib/halsa-fel';

const ACCOUNTS = 'https://accounts.spotify.com';
const API = 'https://api.spotify.com/v1/';
const SCOPES = [
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'playlist-read-private',
  'user-read-recently-played',
  'playlist-read-collaborative',
  'playlist-modify-private',
  'playlist-modify-public',
  'user-library-read',
  'user-library-modify',
  'user-top-read',
  // Panelen som egen Spotify-högtalare (Web Playback SDK).
  'streaming',
  'user-read-email',
  'user-read-private',
].join(' ');

type Tokens = { access: string; refresh: string; expires: number; user?: string; scope?: string };
type Pending = { verifier: string; state: string; at: number };

/** Det panelen får nå i Spotifys API. */
export const ALLOWED = /^(me(\/|$)|search$|artists\/[A-Za-z0-9]+(\/albums)?$|albums\/[A-Za-z0-9]+(\/tracks)?$|playlists\/[A-Za-z0-9]+(\/(items|tracks))?$|tracks$)/;

/** Behörigheter som panelen vill ha men inloggningen saknar. Okänt (gammal inloggning) räknas som saknat. */
export function missingScopes(granted?: string): string[] {
  const have = new Set((granted ?? '').split(/\s+/).filter(Boolean));
  return SCOPES.split(' ').filter((x) => !have.has(x));
}

const store = () => getStore({ name: 'spotify', consistency: 'strong' });

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (n: number) => b64u(crypto.getRandomValues(new Uint8Array(n)));

async function clientId(): Promise<string> {
  return ((await store().get('clientId', { type: 'text' })) ?? '').trim();
}

async function tokenCall(form: Record<string, string>): Promise<Tokens | string> {
  let res: Response;
  try {
    res = await fetch(ACCOUNTS + '/api/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form),
    });
  } catch {
    return 'Ingen kontakt med Spotify.';
  }
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string };
  if (!res.ok || !data.access_token) return data.error_description || data.error || `Spotify svarade ${res.status}.`;
  return {
    access: data.access_token,
    refresh: data.refresh_token ?? form.refresh_token ?? '',
    expires: Date.now() + ((data.expires_in ?? 3600) - 60) * 1000,
    ...(data.scope !== undefined ? { scope: data.scope } : {}),
  };
}

/** Giltig åtkomstnyckel, förnyad vid behov. */
async function access(): Promise<Tokens | null> {
  const s = store();
  const t = (await s.get('tokens', { type: 'json' })) as Tokens | null;
  if (!t) return null;
  if (t.expires > Date.now()) return t;
  const id = await clientId();
  const r = await tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: id });
  if (typeof r === 'string') {
    if (/invalid_grant|revoked/i.test(r)) {
      await s.delete('tokens');
      await noteraFel('spotify', 'Spotify-inloggningen har gått ut');
    }
    return null;
  }
  const next = { ...r, user: t.user, scope: r.scope ?? t.scope };
  await s.setJSON('tokens', next);
  return next;
}

/** Spotify-anrop från serverns egna funktioner (väckarklockan). null om Spotify inte är kopplat. */
export async function spotifyApi(path: string, init: RequestInit = {}): Promise<Response | null> {
  const t = await access();
  if (!t) return null;
  const method = init.method ?? 'GET';
  const headers: Record<string, string> = { authorization: `Bearer ${t.access}` };
  if (method !== 'GET') headers['content-type'] = 'application/json';
  try {
    return await fetch(API + path, { ...init, method, headers, body: method === 'GET' ? undefined : (init.body ?? '{}') });
  } catch {
    return null;
  }
}

export default async (req: Request) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/spotify\/?/, '');
  const redirect = `${url.origin}/spotify/callback`;
  const s = store();

  if (path === 'status' && req.method === 'GET') {
    const id = await clientId();
    const t = id ? await access() : null;
    return json({ configured: !!id, connected: !!t, redirect, user: t?.user ?? '', relogin: !!t && missingScopes(t.scope).length > 0 });
  }

  if (path === 'token' && req.method === 'GET') {
    // Spelaren i panelen behöver nyckeln i webbläsaren. Den gäller en timme och ligger bakom kodspärren.
    const t = await access();
    if (!t) return json({ error: 'Spotify är inte kopplat.' }, 401);
    if (missingScopes(t.scope).includes('streaming')) return json({ error: 'Logga in igen för att panelen ska få spela själv.' }, 403);
    return json({ token: t.access, expires: t.expires });
  }

  if (path === 'config' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as { clientId?: string };
    const id = String(body.clientId ?? '').trim();
    if (!id) {
      await s.delete('clientId');
      await s.delete('tokens');
      return json({ ok: true });
    }
    if (!/^[0-9a-f]{32}$/i.test(id)) return json({ error: 'Client ID ska vara 32 tecken (0–9, a–f). Kopiera det från appens sida hos Spotify.' }, 400);
    await s.set('clientId', id);
    await s.delete('tokens');
    return json({ ok: true });
  }

  if (path === 'login' && req.method === 'GET') {
    const id = await clientId();
    if (!id) return Response.redirect(`${url.origin}/#/kopplingar`, 302);
    const verifier = random(48);
    const state = random(16);
    const challenge = b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    await s.setJSON('pending', { verifier, state, at: Date.now() } satisfies Pending);
    const q = new URLSearchParams({
      client_id: id, response_type: 'code', redirect_uri: redirect, scope: SCOPES,
      code_challenge_method: 'S256', code_challenge: challenge, state,
    });
    return Response.redirect(`${ACCOUNTS}/authorize?${q}`, 302);
  }

  if (path === 'login' && req.method === 'DELETE') {
    await s.delete('tokens');
    return json({ ok: true });
  }

  if (path === 'callback' && req.method === 'GET') {
    const back = (msg: string) => Response.redirect(`${url.origin}/#/kopplingar?spotify=${encodeURIComponent(msg)}`, 302);
    const p = (await s.get('pending', { type: 'json' })) as Pending | null;
    await s.delete('pending');
    if (url.searchParams.get('error')) return back(url.searchParams.get('error') === 'access_denied' ? 'Du sa nej hos Spotify.' : 'Spotify avbröt inloggningen.');
    if (!p || p.state !== url.searchParams.get('state') || Date.now() - p.at > 15 * 60_000) return back('Inloggningen tog för lång tid. Försök igen.');
    const r = await tokenCall({
      grant_type: 'authorization_code', code: url.searchParams.get('code') ?? '', redirect_uri: redirect,
      client_id: await clientId(), code_verifier: p.verifier,
    });
    if (typeof r === 'string') return back(r);
    let user = '';
    try {
      const me = await fetch(API + 'me', { headers: { authorization: `Bearer ${r.access}` } });
      if (me.status === 403) return back('Spotify-appen är i utvecklingsläge. Lägg till ditt konto under User Management hos Spotify.');
      user = ((await me.json()) as { display_name?: string }).display_name ?? '';
    } catch {
      /* namnet är bara trevligt att ha */
    }
    await s.setJSON('tokens', { ...r, user });
    await noteraFel('spotify', null);
    return back('ok');
  }

  if (path.startsWith('api/')) {
    const sub = path.slice(4);
    if (!ALLOWED.test(sub)) return json({ error: 'Den delen av Spotify används inte av panelen.' }, 404);
    const t = await access();
    if (!t) return json({ error: 'Spotify är inte inloggat.' }, 401);
    const init: RequestInit = { method: req.method, headers: { authorization: `Bearer ${t.access}` } };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      // Skicka alltid en kropp: utan den svarar Spotify ibland 411 (Length Required)
      // på paus, nästa, föregående och volym.
      init.body = (await req.text()) || '{}';
      (init.headers as Record<string, string>)['content-type'] = 'application/json';
    }
    let res: Response;
    try {
      res = await fetch(API + sub + url.search, init);
    } catch {
      return json({ error: 'Ingen kontakt med Spotify.' }, 502);
    }
    const text = await res.text();
    if (res.status === 204 || !text) return new Response(null, { status: res.status === 200 ? 204 : res.status });
    return new Response(text, { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' } });
  }

  return json({ error: 'Finns inte.' }, 404);
};

export const config = { path: ['/spotify', '/spotify/*'] };
