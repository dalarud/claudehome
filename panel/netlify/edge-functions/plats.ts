// Familjens platser via panelens egen server (Netlify Edge Function).
//
// Apple har inget gränssnitt för Hitta. I stället skickar var och en sin
// position från sin egen iPhone med en automation i Genvägar, till en adress
// med en personlig nyckel. Bara den senaste positionen sparas (Netlify Blobs),
// ingen historik. Allt utom själva rapportadressen ligger bakom kodspärren.
//
//   GET    /plats                        → { people: [...] } (utan nycklar)
//   POST   /plats/personer {name, color} → ny person, svarar med rapportadress
//   GET    /plats/personer/:id           → personen med rapportadress (för instruktionerna)
//   PATCH  /plats/personer/:id {name?, color?, stId?}
//   DELETE /plats/personer/:id           → ta bort personen och platsen
//   DELETE /plats/personer/:id/position  → glöm senaste platsen
//   PUT    /plats/hem {lat, lon}          → hemmets läge (från panelen), så att servern vet hemma/borta
//   POST   /plats/rapport/:nyckel {lat, lon, acc?, batt?, event?}  ← från telefonen (ingen kaka)
//          Utan event räknar servern ut det: kommer hem, lämnar, hemma eller borta.

import { getStore } from '@netlify/blobs';
import { pushTo } from './larm.ts';

type Pos = { lat: number; lon: number; acc: number | null; batt: number | null; event: string; at: number };
type Person = { id: string; name: string; color: string; token: string; stId: string | null; pos: Pos | null; created: number };

const store = () => getStore({ name: 'plats', consistency: 'strong' });

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const rid = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function load(): Promise<Person[]> {
  return ((await store().get('people', { type: 'json' })) as Person[] | null) ?? [];
}
async function save(p: Person[]): Promise<void> {
  await store().setJSON('people', p);
}

const pub = (p: Person) => ({ id: p.id, name: p.name, color: p.color, stId: p.stId, pos: p.pos });
const withUrl = (p: Person, origin: string) => ({ ...pub(p), url: `${origin}/plats/rapport/${p.token}` });

/** "57,78" och 57.78 → 57.78. Genvägar skickar ibland text med decimalkomma. */
function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.').replace(/[^\d.+-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

async function body(req: Request): Promise<Record<string, unknown>> {
  const type = req.headers.get('content-type') ?? '';
  try {
    if (type.includes('application/json')) return (await req.json()) as Record<string, unknown>;
    if (type.includes('form')) return Object.fromEntries((await req.formData()).entries());
    const text = await req.text();
    try {
      return JSON.parse(text);
    } catch {
      return Object.fromEntries(new URLSearchParams(text));
    }
  } catch {
    return {};
  }
}

/** Inom så här många meter från hemmet räknas man som hemma (lite mer än panelens 150 m, för GPS-fladder). */
const HOME_RADIUS = 200;

function distM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180;
  const x = (b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  const y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * 6371000;
}

/** Genvägen Dela plats skickar bara läget; jämför med förra läget och hemmet. */
async function guessEvent(pos: Pos, prev: Pos | null): Promise<string> {
  const home = (await store().get('home', { type: 'json' })) as { lat: number; lon: number } | null;
  if (!home) return '';
  const inside = distM(pos, home) < HOME_RADIUS;
  const was = prev ? distM(prev, home) < HOME_RADIUS : null;
  if (inside) return was === false ? 'kommer hem' : 'hemma';
  return was === true ? 'lämnar' : 'borta';
}

/**
 * Delarna hjälper varandra: den som lämnar hemmet får inköpslistan i telefonen,
 * och när sista personen gått utan att larmet är på kommer en påminnelse.
 */
async function whenLeaving(p: Person, people: Person[], origin: string): Promise<void> {
  const hem = getStore({ name: 'hem', consistency: 'strong' });
  const nudges = ((await hem.get('nudges', { type: 'json' })) as Record<string, number> | null) ?? {};
  const now = Date.now();
  const list = ((await hem.get('handla', { type: 'json' })) as { name: string; done: boolean }[] | null) ?? [];
  const open = list.filter((x) => !x.done).map((x) => x.name);
  if (open.length && now - (nudges[`shop:${p.id}`] ?? 0) > 3 * 3600_000) {
    nudges[`shop:${p.id}`] = now;
    const more = open.length > 6 ? ` och ${open.length - 6} till` : '';
    await pushTo(origin, { title: 'Inköpslistan', body: `${open.slice(0, 6).join(', ')}${more}.`, tag: 'handla' }, p.id);
  }
  const home = (x: Person) => x.pos && !/^(l[äa]mna|borta)/i.test(x.pos.event) && now - x.pos.at < 12 * 3600_000;
  const larm = ((await getStore({ name: 'larm', consistency: 'strong' }).get('state', { type: 'json' })) as { mode?: string } | null) ?? {};
  const sharing = people.filter((x) => x.pos);
  if (sharing.length > 1 && !sharing.some(home) && (larm.mode ?? 'disarmed') === 'disarmed' && now - (nudges.away ?? 0) > 3 * 3600_000) {
    nudges.away = now;
    await pushTo(origin, { title: 'Alla har gått', body: 'Larmet är av. Tryck för att slå på bortalarmet.', url: '/#/mobil', tag: 'borta' }, null);
  }
  await hem.setJSON('nudges', nudges);
}

export default async (req: Request) => {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/\/+$/, '').split('/').slice(2); // efter /plats

  // Från telefonen: nyckeln i adressen är behörigheten.
  if (parts[0] === 'rapport') {
    if (req.method !== 'POST') return json({ error: 'Skicka med POST.' }, 405);
    const token = parts[1] ?? '';
    const b = await body(req);
    const lat = num(b.lat ?? b.latitud ?? b.latitude);
    const lon = num(b.lon ?? b.longitud ?? b.longitude);
    if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return json({ error: 'Saknar lat och lon.' }, 400);
    const people = await load();
    const p = token.length >= 32 ? people.find((x) => x.token === token) : undefined;
    if (!p) {
      await new Promise((r) => setTimeout(r, 500));
      return json({ error: 'Okänd nyckel.' }, 404);
    }
    const prev = p.pos;
    const acc = num(b.acc ?? b.noggrannhet);
    const batt = num(b.batt ?? b.batteri);
    p.pos = {
      lat: Math.round(lat * 1e5) / 1e5,
      lon: Math.round(lon * 1e5) / 1e5,
      acc: acc === null ? null : Math.round(acc),
      batt: batt === null ? null : Math.round(batt <= 1 ? batt * 100 : batt),
      event: String(b.event ?? b.handelse ?? '').slice(0, 40),
      at: Date.now(),
    };
    if (!p.pos.event) p.pos.event = await guessEvent(p.pos, prev);
    await save(people);
    if (/^l[äa]mna/i.test(p.pos.event)) await whenLeaving(p, people, url.origin).catch(() => undefined);
    return json({ ok: true, name: p.name });
  }

  if (parts[0] === 'hem' && req.method === 'GET') {
    return json({ home: (await store().get('home', { type: 'json' })) ?? null });
  }

  // Familjens resmål, samma lista på panelen och i telefonen.
  if (parts[0] === 'mal') {
    if (req.method === 'GET') return json({ mal: (await store().get('mal', { type: 'json' })) ?? [] });
    if (req.method === 'PUT') {
      const b = await body(req);
      const list = (Array.isArray(b.mal) ? b.mal : [])
        .map((m: Record<string, unknown>) => ({
          id: String(m.id ?? rid(6)).slice(0, 20),
          name: String(m.name ?? '').trim().slice(0, 40),
          addr: String(m.addr ?? '').slice(0, 120),
          lat: num(m.lat),
          lon: num(m.lon),
          icon: String(m.icon ?? '').slice(0, 12),
        }))
        .filter((m: { name: string; lat: number | null; lon: number | null }) => m.name && m.lat !== null && m.lon !== null)
        .slice(0, 24);
      await store().setJSON('mal', list);
      return json({ ok: true, mal: list });
    }
    return json({ error: 'Fel metod.' }, 405);
  }

  if (parts[0] === 'hem' && req.method === 'PUT') {
    const b = await body(req);
    const lat = num(b.lat);
    const lon = num(b.lon);
    if (lat === null || lon === null) return json({ error: 'Saknar lat och lon.' }, 400);
    const home = { lat, lon };
    await store().setJSON('home', home);
    // Senaste läget bedöms om mot det nya hemmet (bara där servern själv gissade).
    const people = await load();
    let changed = false;
    for (const x of people) {
      if (x.pos && /^(hemma|borta)$/.test(x.pos.event)) {
        const ev = distM(x.pos, home) < HOME_RADIUS ? 'hemma' : 'borta';
        if (ev !== x.pos.event) (x.pos.event = ev), (changed = true);
      }
    }
    if (changed) await save(people);
    return json({ ok: true });
  }

  const people = await load();
  if (parts.length === 0) {
    if (req.method !== 'GET') return json({ error: 'Fel metod.' }, 405);
    return json({ people: people.map(pub) });
  }

  if (parts[0] === 'personer') {
    const id = parts[1];
    if (!id) {
      if (req.method !== 'POST') return json({ error: 'Fel metod.' }, 405);
      const b = await body(req);
      const name = String(b.name ?? '').trim().slice(0, 30);
      if (!name) return json({ error: 'Personen behöver ett namn.' }, 400);
      if (people.length >= 8) return json({ error: 'Högst åtta personer.' }, 400);
      const p: Person = { id: rid(6), name, color: String(b.color ?? '#d97757').slice(0, 9), token: rid(20), stId: null, pos: null, created: Date.now() };
      people.push(p);
      await save(people);
      return json(withUrl(p, url.origin));
    }
    const p = people.find((x) => x.id === id);
    if (!p) return json({ error: 'Personen finns inte.' }, 404);
    if (parts[2] === 'position' && req.method === 'DELETE') {
      p.pos = null;
      await save(people);
      return json({ ok: true });
    }
    if (req.method === 'GET') return json(withUrl(p, url.origin));
    if (req.method === 'PATCH') {
      const b = await body(req);
      if (typeof b.name === 'string' && b.name.trim()) p.name = b.name.trim().slice(0, 30);
      if (typeof b.color === 'string') p.color = b.color.slice(0, 9);
      if ('stId' in b) p.stId = b.stId ? String(b.stId) : null;
      if (b.newToken === true) p.token = rid(20);
      await save(people);
      return json(withUrl(p, url.origin));
    }
    if (req.method === 'DELETE') {
      await save(people.filter((x) => x.id !== id));
      return json({ ok: true });
    }
  }
  return json({ error: 'Okänd adress.' }, 404);
};

export const config = { path: ['/plats', '/plats/*'] };
