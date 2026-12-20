// Resor: trafikläge, väglag och vägytans temperatur längs en rutt, från
// Trafikverkets öppna API (api.trafikinfo.trafikverket.se). Nyckeln är gratis
// och skaffas av familjen själv på data.trafikverket.se. Den sparas här på
// servern, aldrig i panelen, och allt ligger bakom kodspärren (gate.ts).
//
//   GET    /resa/status              → { configured, error }
//   PUT    /resa/nyckel {key}        → provar nyckeln och sparar den
//   DELETE /resa/nyckel
//   POST   /resa/platser {points, kind, match?, radius?} → platser längs vägen (OpenStreetMap)
//   POST   /resa/trafik {points: [[lat, lon], …]}
//          → { situations, conditions, stations, at, error? }
//
// Vägvalet och vädret hämtar panelen själv (OSRM och Open-Meteo).

import { getStore } from '@netlify/blobs';
import { noteraFel } from '../lib/halsa-fel';
import { placesAlong, speedLimit, type Kind } from '../lib/platser';
import { activeTrips, cleanTrip, type HemVal, type Trip } from '../lib/pagaende';

const API = 'https://api.trafikinfo.trafikverket.se/v2/data.json';
const store = () => getStore({ name: 'resa', consistency: 'strong' });
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

class TvError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);

/** Ett anrop med en eller flera frågor. Svarar med resultatet per fråga, eller fel. */
async function ask(key: string, queries: string[]): Promise<{ ok: Record<string, unknown>[]; errors: (string | null)[] }> {
  const body = `<REQUEST><LOGIN authenticationkey="${esc(key)}"/>${queries.join('')}</REQUEST>`;
  const res = await fetch(API, { method: 'POST', headers: { 'content-type': 'text/xml' }, body });
  const text = await res.text();
  let data: { RESPONSE?: { RESULT?: Record<string, unknown>[] } } = {};
  try {
    data = JSON.parse(text);
  } catch {
    throw new TvError(`Trafikverket svarade konstigt (${res.status}).`);
  }
  const results = data.RESPONSE?.RESULT ?? [];
  const errors = results.map((r) => {
    const e = r.ERROR as { SOURCE?: string; MESSAGE?: string } | undefined;
    return e ? `${e.SOURCE ?? ''}: ${e.MESSAGE ?? ''}` : null;
  });
  if (res.status === 401 || errors.some((e) => e && /security|authentic/i.test(e))) {
    await noteraFel('resa', 'Trafikverket godkänner inte nyckeln längre');
    throw new TvError('Trafikverket godkände inte nyckeln.', 401);
  }
  await noteraFel('resa', null);
  return { ok: results, errors };
}

// ---- geometri -------------------------------------------------------------------
type P = [number, number]; // [lat, lon]
const R = 6371000;
function dist(a: P, b: P): number {
  const toR = Math.PI / 180;
  const dLat = (b[0] - a[0]) * toR;
  const dLon = (b[1] - a[1]) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Alla koordinater i ett objekt (WKT-strängar som "POINT (14.1 57.7)" eller "LINESTRING (…)"). */
export function coordsIn(o: unknown): P[] {
  const out: P[] = [];
  const s = JSON.stringify(o ?? '');
  for (const m of s.matchAll(/(POINT|LINESTRING|MULTILINESTRING|MULTIPOINT)\s*(?:Z\s*)?\(([^"]*?)\)+/g))
    for (const pair of m[2].replace(/[()]/g, '').split(',')) {
      const [lon, lat] = pair.trim().split(/\s+/).map(Number);
      if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90) out.push([lat, lon]);
    }
  return out;
}

/** Närmaste avstånd mellan ett objekts koordinater och rutten, och var på rutten (0–1). */
export function nearRoute(cs: P[], route: P[]): { m: number; at: number } {
  let best = { m: Infinity, at: 0 };
  for (const c of cs)
    for (let i = 0; i < route.length; i++) {
      const d = dist(c, route[i]);
      if (d < best.m) best = { m: d, at: route.length > 1 ? i / (route.length - 1) : 0 };
    }
  return best;
}

// ---- frågorna ---------------------------------------------------------------------
const box = (pts: P[], padKm: number) => {
  const lat = pts.map((p) => p[0]);
  const lon = pts.map((p) => p[1]);
  const dLat = padKm / 111;
  const dLon = padKm / (111 * Math.cos((Math.min(...lat) * Math.PI) / 180));
  return { minLat: Math.min(...lat) - dLat, maxLat: Math.max(...lat) + dLat, minLon: Math.min(...lon) - dLon, maxLon: Math.max(...lon) + dLon };
};
const inBox = (c: P, b: ReturnType<typeof box>) => c[0] >= b.minLat && c[0] <= b.maxLat && c[1] >= b.minLon && c[1] <= b.maxLon;

let memo: { key: string; data: { situations: Record<string, any>[]; conditions: Record<string, any>[]; stations: Record<string, any>[]; at: number } } | null = null;

/** Trafikverkets data för hela landet, sparad en stund (frågan blir då oberoende av geometrifilter). */
async function national(key: string): Promise<{ situations: Record<string, any>[]; conditions: Record<string, any>[]; stations: Record<string, any>[]; at: number }> {
  // Hela landet är för stort för lagringen; det hålls i minnet några minuter.
  if (memo && memo.key === key && Date.now() - memo.data.at < 4 * 60_000) return memo.data;
  const now = new Date().toISOString();
  const { ok, errors } = await ask(key, [
    // Pågående händelser: olyckor, vägarbeten, hinder, köer.
    `<QUERY objecttype="Situation" schemaversion="1.5" limit="6000"><FILTER><GT name="Deviation.EndTime" value="${now}"/></FILTER></QUERY>`,
    // Väglag som inte är normalt.
    `<QUERY objecttype="RoadCondition" schemaversion="1.2" limit="4000"><FILTER><GT name="ConditionCode" value="1"/></FILTER></QUERY>`,
    // Väderstationerna vid vägarna: vägytans temperatur, is, snö.
    `<QUERY objecttype="WeatherMeasurepoint" schemaversion="2.1" limit="2000"><FILTER><EQ name="Deleted" value="false"/></FILTER></QUERY>`,
  ]);
  const pick = (i: number, name: string) => ((ok[i]?.[name] as Record<string, any>[]) ?? []);
  const out = { situations: pick(0, 'Situation'), conditions: pick(1, 'RoadCondition'), stations: pick(2, 'WeatherMeasurepoint'), at: Date.now() };
  if (errors.every((e) => e) && !out.situations.length) throw new TvError(`Trafikverket: ${errors.find(Boolean)}`);
  if (errors.some(Boolean)) await store().set('error', errors.filter(Boolean).join(' · ').slice(0, 300));
  else await store().delete('error');
  memo = { key, data: out };
  return out;
}

const s = (v: unknown) => (v === undefined || v === null ? '' : String(v));
const num = (v: unknown) => (v === undefined || v === null || v === '' || isNaN(Number(v)) ? null : Number(v));
const pathOf = (o: any, p: string) => p.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);

/** Trafikverkets läge längs en väg, eller null utan nyckel (för Claudes planering). */
export async function trafficFor(route: P[]): Promise<ReturnType<typeof routeReport> | null> {
  const key = await store().get('key', { type: 'text' });
  if (!key) return null;
  return routeReport(await national(key), route);
}

export function routeReport(data: Awaited<ReturnType<typeof national>>, route: P[]) {
  const b = box(route, 15);
  const situations: Record<string, unknown>[] = [];
  for (const sit of data.situations)
    for (const d of (sit.Deviation ?? []) as Record<string, any>[]) {
      const cs = coordsIn(d.Geometry ?? d);
      if (!cs.length || !cs.some((c) => inBox(c, b))) continue;
      const near = nearRoute(cs, route);
      if (near.m > 600) continue;
      situations.push({
        id: s(d.Id),
        type: s(d.MessageType),
        header: s(d.Header || d.MessageCode || d.MessageType),
        message: s(d.Message).slice(0, 280),
        severity: s(d.SeverityText),
        severityCode: num(d.SeverityCode),
        road: s(d.RoadNumber),
        where: s(d.LocationDescriptor).slice(0, 160),
        start: s(d.StartTime),
        end: s(d.EndTime),
        at: near.at,
        m: Math.round(near.m),
      });
    }
  const conditions: Record<string, unknown>[] = [];
  for (const c of data.conditions) {
    const cs = coordsIn(c.Geometry ?? c);
    if (!cs.length || !cs.some((x) => inBox(x, b))) continue;
    const near = nearRoute(cs, route);
    if (near.m > 400) continue;
    conditions.push({ code: num(c.ConditionCode), text: s(c.ConditionText), road: s(c.RoadNumber), warning: [c.Warning].flat().filter(Boolean).join(', '), cause: [c.Cause].flat().filter(Boolean).join(', '), at: near.at });
  }
  const stations: Record<string, unknown>[] = [];
  for (const w of data.stations) {
    const cs = coordsIn(w.Geometry ?? w);
    if (!cs.length || !inBox(cs[0], b)) continue;
    const near = nearRoute(cs.slice(0, 1), route);
    if (near.m > 5000) continue;
    const o = w.Observation ?? {};
    stations.push({
      name: s(w.Name),
      surface: num(pathOf(o, 'Surface.Temperature.Value')),
      air: num(pathOf(o, 'Air.Temperature.Value')),
      ice: pathOf(o, 'Surface.Ice') === true || pathOf(o, 'Surface.Ice.Value') === true || null,
      snow: pathOf(o, 'Surface.Snow') === true || pathOf(o, 'Surface.Snow.Value') === true || null,
      water: pathOf(o, 'Surface.Water') === true || pathOf(o, 'Surface.Water.Value') === true || null,
      precip: s(pathOf(o, 'Weather.Precipitation')),
      sample: s(o.Sample),
      at: near.at,
      m: Math.round(near.m),
    });
  }
  situations.sort((x, y) => Number(x.at) - Number(y.at));
  conditions.sort((x, y) => Number(x.at) - Number(y.at));
  stations.sort((x, y) => Number(x.at) - Number(y.at));
  return { situations: situations.slice(0, 20), conditions: conditions.slice(0, 20), stations: stations.slice(0, 12), at: data.at };
}

export default async (req: Request) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/resa/, '').replace(/\/+$/, '') || '/';
  try {
    if (path === '/status') {
      const key = await store().get('key', { type: 'text' });
      return json({ configured: !!key, error: key ? ((await store().get('error', { type: 'text' })) ?? '') : '' });
    }
    if (path === '/nyckel' && req.method === 'PUT') {
      const b = (await req.json().catch(() => ({}))) as { key?: string };
      const key = String(b.key ?? '').trim();
      if (!/^[A-Za-z0-9-]{16,64}$/.test(key)) return json({ error: 'Nyckeln ser inte rätt ut. Kopiera den från data.trafikverket.se.' }, 400);
      await ask(key, [`<QUERY objecttype="WeatherMeasurepoint" schemaversion="2.1" limit="1"></QUERY>`]);
      await store().set('key', key);
      await noteraFel('resa', null);
      memo = null;
      await store().delete('error');
      return json({ ok: true });
    }
    if (path === '/nyckel' && req.method === 'DELETE') {
      await store().delete('key');
      await noteraFel('resa', null);
      memo = null;
      return json({ ok: true });
    }
    if (path === '/trafik' && req.method === 'POST') {
      const key = await store().get('key', { type: 'text' });
      if (!key) return json({ error: 'Trafikverket är inte kopplat.' }, 409);
      const b = (await req.json().catch(() => ({}))) as { points?: unknown };
      const pts = (Array.isArray(b.points) ? b.points : [])
        .map((p) => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] : null))
        .filter((p): p is P => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]))
        .slice(0, 400);
      if (pts.length < 2) return json({ error: 'Rutten saknas.' }, 400);
      const data = await national(key);
      return json(routeReport(data, pts));
    }
    if (path === '/platser' && req.method === 'POST') {
      const b = (await req.json().catch(() => ({}))) as { points?: unknown; kind?: string; match?: string; radius?: number };
      const pts = (Array.isArray(b.points) ? b.points : []).map((p) => [Number((p as number[])[0]), Number((p as number[])[1])] as P).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])).slice(0, 2000);
      const kind = String(b.kind ?? 'mat') as Kind;
      if (pts.length < 2 || !['mat', 'bad', 'laddning', 'sevardhet', 'rast'].includes(kind)) return json({ error: 'Rutt eller typ saknas.' }, 400);
      return json({ places: await placesAlong(pts, kind, 0, 1, Number(b.radius ?? 3000), String(b.match ?? '')) });
    }
    // ---- pågående resor (telefonen delar resan med hemmet) ----
    if (path === '/pagaende' && req.method === 'GET') {
      const trips = ((await store().get('trips', { type: 'json' })) ?? {}) as Record<string, Trip>;
      return json({ trips: activeTrips(trips), now: Date.now() });
    }
    if (path === '/pagaende' && req.method === 'PUT') {
      const t = cleanTrip((await req.json().catch(() => ({}))) as Record<string, unknown>);
      if (!t) return json({ error: 'Resan saknar position eller ankomsttid.' }, 400);
      const trips = ((await store().get('trips', { type: 'json' })) ?? {}) as Record<string, Trip>;
      trips[t.id] = t;
      // Städa bort gamla resor.
      for (const [k, v] of Object.entries(trips)) if (Date.now() - v.at > 86_400_000) delete trips[k];
      await store().setJSON('trips', trips);
      return json({ ok: true });
    }
    if (path.startsWith('/pagaende/') && req.method === 'DELETE') {
      const trips = ((await store().get('trips', { type: 'json' })) ?? {}) as Record<string, Trip>;
      delete trips[path.slice('/pagaende/'.length)];
      await store().setJSON('trips', trips);
      return json({ ok: true });
    }
    // Det panelen kan göra vid hemkomst (panelen skriver, telefonerna läser).
    if (path === '/hemval' && req.method === 'GET') return json({ val: ((await store().get('hemval', { type: 'json' })) ?? []) as HemVal[] });
    if (path === '/hemval' && req.method === 'PUT') {
      const b = (await req.json().catch(() => ({}))) as { val?: unknown };
      const val = (Array.isArray(b.val) ? b.val : []).slice(0, 20).map((h) => h as Record<string, unknown>).map((h) => ({ did: String(h.did ?? '').slice(0, 60), key: String(h.key ?? '').slice(0, 80), label: String(h.label ?? '').slice(0, 80) })).filter((h) => h.did && h.key && h.label);
      await store().setJSON('hemval', val);
      return json({ ok: true });
    }
    if (path === '/fartgrans' && req.method === 'POST') {
      const b = (await req.json().catch(() => ({}))) as { lat?: number; lon?: number; heading?: number | null };
      const lat = Number(b.lat);
      const lon = Number(b.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return json({ error: 'Position saknas.' }, 400);
      const h = b.heading === null || b.heading === undefined || !Number.isFinite(Number(b.heading)) ? null : Number(b.heading);
      try {
        return json(await speedLimit([lat, lon], h));
      } catch (err) {
        return json({ error: (err as Error).message }, 502);
      }
    }
    return json({ error: 'Okänd adress.' }, 404);
  } catch (err) {
    if (!(err instanceof TvError) && path === '/platser') return json({ error: (err as Error).message }, 502);
    const e = err instanceof TvError ? err : new TvError('Ingen kontakt med Trafikverket.');
    if (e.status !== 401) await store().set('error', e.message).catch(() => undefined);
    return json({ error: e.message }, e.status);
  }
};

export const config = { path: ['/resa', '/resa/*'] };
