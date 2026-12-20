// Kopplingarnas hälsa: inloggningar som går ut eller har slutat fungera.
// Läser bara det som redan sparats på servern; frågar inga tjänster.
//
//   GET /halsa → { kopplingar: [{ id, namn, lage: ok|snart|ute|fel, text, till, sedan }] }
//
// halsaTick (var tredje timme, se cloudflare/worker.ts) skickar push till telefonerna
// 7 och 2 dagar innan en känd utgång, när den gått ut, och när ett fel funnits en timme.

import { getStore } from '@netlify/blobs';

import { bedom, nastaPush, pushTitel, type Indata, type Koppling } from '../lib/halsa';
import { lasFel, noteraFel } from '../lib/halsa-fel';
import { pushTo } from './larm.ts';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const get = async <T>(store: string, key: string, type: 'json' | 'text' = 'json'): Promise<T | null> =>
  (await getStore({ name: store, consistency: 'strong' }).get(key, { type } as { type: 'json' })) as T | null;

export const TICK_MS = 3 * 3600_000;

async function indata(): Promise<Indata> {
  const ps = await get<{ refreshExp: number }>('ps', 'auth');
  const st = await get<{ kind: 'pat' | 'oauth'; saved?: number; expires?: number }>('smartthings', 'auth');
  const kia = await get<unknown>('kia', 'auth');
  // Kia sparar sitt senaste fel själv; gör det till en anteckning med "sedan".
  const kiaFel = kia ? ((await get<string>('kia', 'error', 'text')) ?? '') : '';
  await noteraFel('kia', kiaFel ? `Kia: ${kiaFel}` : null);
  return {
    ps: ps?.refreshExp ? { refreshExp: ps.refreshExp } : null,
    st: st ? { kind: st.kind, expires: st.kind === 'pat' && st.saved ? st.saved + 24 * 3600_000 : null } : null,
    defa: !!(await get<unknown>('defa', 'auth')),
    kia: !!kia,
    spotify: !!(await get<unknown>('spotify', 'tokens')),
    resa: !!(await get<string>('resa', 'key', 'text')),
    fel: await lasFel(),
  };
}

export async function kopplingar(now = Date.now()): Promise<Koppling[]> {
  return bedom(await indata(), now);
}

/** Skicka det som inte redan skickats. Svarar med nästa gång. */
export async function halsaTick(origin?: string): Promise<number> {
  const now = Date.now();
  const s = getStore({ name: 'halsa', consistency: 'strong' });
  const from = origin ?? (await s.get('origin', { type: 'text' })) ?? '';
  const skickat = ((await s.get('skickat', { type: 'json' })) as string[] | null) ?? [];
  const nya: string[] = [];
  for (const k of await kopplingar(now)) {
    const steg = nastaPush(k, now);
    if (!steg || skickat.includes(steg)) continue;
    if (from) await pushTo(String(from), { title: pushTitel(k, now), body: k.text, url: '/#/mobil', tag: `koppling-${k.id}` }, null, false).catch(() => 0);
    nya.push(steg);
  }
  if (nya.length) await s.setJSON('skickat', [...skickat, ...nya].slice(-60));
  return now + TICK_MS;
}

export default async (req: Request): Promise<Response> => {
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.pathname.replace(/\/+$/, '') !== '/halsa') return json({ error: 'Finns inte.' }, 404);
  const s = getStore({ name: 'halsa', consistency: 'strong' });
  if ((await s.get('origin', { type: 'text' })) !== url.origin) await s.set('origin', url.origin);
  await (globalThis as { __halsaSchedule?: (at: number) => Promise<void> }).__halsaSchedule?.(Date.now() + 60_000);
  return json({ kopplingar: await kopplingar() });
};

export const config = { path: ['/halsa', '/halsa/*'] };
