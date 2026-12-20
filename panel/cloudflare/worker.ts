// Panelen på Cloudflare Workers: samma serverkod som på Netlify (netlify/edge-functions),
// körd här. Kodspärren går först, sedan API:erna (i en Durable Object med lagring),
// sist de statiska filerna från dist/.

import { DurableObject } from 'cloudflare:workers';
import { setBackend, type Backend } from './blobs-shim';
import { FILES } from './assets.gen';
import gate from '../netlify/edge-functions/gate';
import st from '../netlify/edge-functions/st';
import defa from '../netlify/edge-functions/defa';
import kia from '../netlify/edge-functions/kia';
import plats from '../netlify/edge-functions/plats';
import larm from '../netlify/edge-functions/larm';
import spotify from '../netlify/edge-functions/spotify';
import hem, { hemTick } from '../netlify/edge-functions/hem';
import resa from '../netlify/edge-functions/resa';
import claude from '../netlify/edge-functions/claude';
import ps from '../netlify/edge-functions/ps';
import radio from '../netlify/edge-functions/radio';

interface Env {
  HOME: DurableObjectNamespace<HomeStore>;
  PANEL_CODE?: string;
  [k: string]: unknown;
}

type Handler = (req: Request, ctx: Ctx) => Promise<Response | undefined | void> | Response | undefined | void;

interface Ctx {
  ip?: string;
  cookies: { get(name: string): string | undefined; set(opts: Record<string, unknown>): void };
}

const API: [RegExp, Handler][] = [
  [/^\/st(\/|$)/, st as Handler],
  [/^\/defa(\/|$)/, defa as Handler],
  [/^\/kia(\/|$)/, kia as Handler],
  [/^\/plats(\/|$)/, plats as Handler],
  [/^\/larm(\/|$)/, larm as Handler],
  [/^\/spotify(\/|$)/, spotify as Handler],
  [/^\/hem(\/|$)/, hem as Handler],
  [/^\/resa(\/|$)/, resa as Handler],
  [/^\/claude(\/|$)/, claude as Handler],
  [/^\/ps(\/|$)/, ps as Handler],
  [/^\/radio(\/|$)/, radio as Handler],
];
/** Sådant som hämtas utan kaka (hemskärmsikonen, telefonernas Genvägar med egen nyckel). */
const OPEN = /^\/(manifest\.webmanifest$|icons\/|plats\/rapport\/|hem\/g\/)/;

function useEnv(env: Env) {
  (globalThis as unknown as { Netlify: unknown }).Netlify = { env: { get: (k: string) => (typeof env[k] === 'string' ? (env[k] as string) : undefined) } };
}

function makeCtx(req: Request): Ctx & { setCookies: string[] } {
  const jar = new Map<string, string>();
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) jar.set(part.slice(0, i).trim(), decodeURIComponent(part.slice(i + 1).trim()));
  }
  const setCookies: string[] = [];
  return {
    ip: req.headers.get('cf-connecting-ip') ?? undefined,
    setCookies,
    cookies: {
      get: (n) => jar.get(n),
      set: (o) => {
        const parts = [`${o.name}=${encodeURIComponent(String(o.value))}`, `Path=${o.path ?? '/'}`];
        if (o.httpOnly) parts.push('HttpOnly');
        if (o.secure) parts.push('Secure');
        if (o.sameSite) parts.push(`SameSite=${o.sameSite}`);
        if (o.expires instanceof Date) parts.push(`Expires=${o.expires.toUTCString()}`);
        setCookies.push(parts.join('; '));
      },
    },
  };
}

function withCookies(res: Response, cookies: string[]): Response {
  if (!cookies.length) return res;
  const r = new Response(res.body, res);
  for (const c of cookies) r.headers.append('set-cookie', c);
  return r;
}

const bytes = new Map<string, Uint8Array>();
function file(path: string): Response {
  // Okända sökvägar får index.html (appen sköter #-adresserna själv).
  const p = FILES[path] ? path : FILES[path + '/index.html'] ? path + '/index.html' : path.includes('.') && !path.endsWith('.html') ? '' : '/index.html';
  if (!p) return new Response('Finns inte.', { status: 404 });
  let b = bytes.get(p);
  if (!b) {
    b = Uint8Array.from(atob(FILES[p][1]), (c) => c.charCodeAt(0));
    bytes.set(p, b);
  }
  const cache = p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : p.startsWith('/icons/') ? 'public, max-age=86400' : 'no-cache';
  return new Response(b, { headers: { 'content-type': FILES[p][0], 'cache-control': cache } });
}

const home = (env: Env) => env.HOME.get(env.HOME.idFromName('home'));

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    useEnv(env);
    const url = new URL(req.url);
    const stub = home(env);
    setBackend(stub as unknown as Backend);

    if (!OPEN.test(url.pathname)) {
      const ctx = makeCtx(req);
      const r = await gate(req, ctx);
      if (r) return withCookies(r, ctx.setCookies);
    }
    if (API.some(([re]) => re.test(url.pathname))) return stub.fetch(req);

    return file(url.pathname);
  },
};

/** All lagring och alla API-anrop i en enda instans ("home"). */
export class HomeStore extends DurableObject<Env> implements Backend {
  async kvGet(key: string): Promise<unknown> {
    return (await this.ctx.storage.get(key)) ?? null;
  }
  async kvPut(key: string, value: unknown): Promise<void> {
    await this.ctx.storage.put(key, value);
  }
  async kvDelete(key: string): Promise<void> {
    await this.ctx.storage.delete(key);
  }
  private inside() {
    useEnv(this.env);
    setBackend({ kvGet: (k) => this.kvGet(k), kvPut: (k, v) => this.kvPut(k, v), kvDelete: (k) => this.kvDelete(k) });
    // Väckarklockan (hem.ts) planerar nästa väckning här.
    (globalThis as unknown as { __hemSchedule: (at: number | null) => Promise<void> }).__hemSchedule = async (at) => {
      if (at) await this.ctx.storage.setAlarm(Math.max(at, Date.now() + 1000));
      else await this.ctx.storage.deleteAlarm();
    };
  }
  /** Durable Objects väckning: ring, snooza, höj volymen, och planera nästa. */
  async alarm(): Promise<void> {
    this.inside();
    const next = await hemTick();
    if (next) await this.ctx.storage.setAlarm(Math.max(next, Date.now() + 1000));
  }
  async fetch(req: Request): Promise<Response> {
    this.inside();
    const path = new URL(req.url).pathname;
    const h = API.find(([re]) => re.test(path))?.[1];
    if (!h) return new Response('Finns inte.', { status: 404 });
    const ctx = makeCtx(req);
    const r = await h(req, ctx);
    return withCookies(r ?? new Response('Finns inte.', { status: 404 }), ctx.setCookies);
  }
}
