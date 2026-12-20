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
import ps, { psTick, vaktPlanerad } from '../netlify/edge-functions/ps';
import radio from '../netlify/edge-functions/radio';
import data from '../netlify/edge-functions/data';
import halsa, { halsaTick, TICK_MS } from '../netlify/edge-functions/halsa';
import diag from '../netlify/edge-functions/diag';
import skicka from '../netlify/edge-functions/skicka';
import { modell } from './modell';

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
  [/^\/data(\/|$)/, data as Handler],
  [/^\/halsa(\/|$)/, halsa as Handler],
  [/^\/diag$/, diag as Handler],
  [/^\/skicka(\/|$)/, skicka as Handler],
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
    if (url.pathname.startsWith('/hf/') || url.pathname.startsWith('/ort/')) return (await modell(req, url.pathname)) ?? new Response('Finns inte.', { status: 404 });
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
    // En väckning för allt som ska hända av sig själv: väckarklockan (hem.ts) och speltidsvakten (ps.ts).
    const g = globalThis as unknown as Record<string, (at: number | null) => Promise<void>>;
    g.__hemSchedule = (at) => this.plan('hem', at);
    g.__psSchedule = (at) => this.plan('ps', at);
    // Kopplingarnas hälsa: kom igång första gången panelen frågar, sedan var tredje timme av sig själv.
    g.__halsaSchedule = async (at) => {
      if (!(await this.ctx.storage.get('__next:halsa'))) await this.plan('halsa', at);
    };
  }
  /** Spara när en del vill väckas, och ställ väckningen på den som kommer först. */
  private async plan(kind: 'hem' | 'ps' | 'halsa', at: number | null): Promise<void> {
    if (at) await this.ctx.storage.put(`__next:${kind}`, at);
    else await this.ctx.storage.delete(`__next:${kind}`);
    const all: number[] = [];
    for (const k of ['hem', 'ps', 'halsa']) {
      const v = (await this.ctx.storage.get(`__next:${k}`)) as number | undefined;
      if (v) all.push(v);
    }
    if (all.length) await this.ctx.storage.setAlarm(Math.max(Math.min(...all), Date.now() + 1000));
    else await this.ctx.storage.deleteAlarm();
  }
  /** Durable Objects väckning: ring, snooza, höj volymen; titta på speltiden; planera nästa. */
  async alarm(): Promise<void> {
    this.inside();
    const now = Date.now() + 1000;
    const hemNext = (await this.ctx.storage.get('__next:hem')) as number | undefined;
    const psNext = (await this.ctx.storage.get('__next:ps')) as number | undefined;
    // Väckarklockan körs alltid (den vet själv vad som är dags); fel i den ena stoppar inte den andra.
    const hem = await hemTick().catch(() => hemNext ?? null);
    await this.plan('hem', hem);
    if (psNext && psNext <= now) {
      const next = await psTick().catch(() => Date.now() + 5 * 60_000);
      await vaktPlanerad(next);
      await this.plan('ps', next);
    }
    const halsaNext = (await this.ctx.storage.get('__next:halsa')) as number | undefined;
    if (halsaNext && halsaNext <= now) await this.plan('halsa', await halsaTick().catch(() => Date.now() + TICK_MS));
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
