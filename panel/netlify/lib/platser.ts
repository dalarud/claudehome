// Platser längs en väg ur OpenStreetMap (Overpass): mat, bad, laddning,
// sevärdheter och rastplatser. Används av Claudes reseplanering och av /resa/platser.

export type P = [number, number]; // [lat, lon]

export type Kind = 'mat' | 'bad' | 'laddning' | 'sevardhet' | 'rast';

export interface Found {
  name: string;
  kind: Kind;
  what: string; // t.ex. "hamburgare (McDonald's)", "badplats", "inomhusbad"
  lat: number;
  lon: number;
  /** Fågelvägen från vägen, meter. */
  offM: number;
  /** Hur långt in på vägen (0–1). */
  at: number;
  hours?: string;
  extra?: string;
}

const R = 6371000;
export function distM(a: P, b: P): number {
  const toR = Math.PI / 180;
  const dLat = (b[0] - a[0]) * toR;
  const dLon = (b[1] - a[1]) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Punkter med jämnt avstånd längs vägen (ungefär var `stepM` meter), med andel av sträckan. */
export function sample(coords: P[], stepM: number): { p: P; at: number }[] {
  if (coords.length < 2) return coords.map((p) => ({ p, at: 0 }));
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + distM(coords[i - 1], coords[i]));
  const total = cum[cum.length - 1] || 1;
  const n = Math.max(2, Math.min(120, Math.round(total / stepM) + 1));
  const out: { p: P; at: number }[] = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const target = (total * k) / (n - 1);
    while (j < cum.length - 1 && cum[j + 1] < target) j++;
    out.push({ p: coords[j], at: cum[j] / total });
  }
  return out;
}

/** Overpass-servrar i tur och ordning; de fria servrarna ligger ibland nere. */
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const BURGER = /mcdonald|max|sibylla|burger king|frasses|bastard burgers|o'learys|prime burger|tugg/i;

const QUERIES: Record<Kind, (around: string) => string> = {
  mat: (a) => `nwr["amenity"~"^(fast_food|restaurant)$"]["name"](${a});`,
  bad: (a) => `nwr["leisure"="swimming_area"](${a});nwr["natural"="beach"]["name"](${a});nwr["leisure"="water_park"](${a});nwr["leisure"="sports_centre"]["sport"~"swimming"](${a});nwr["amenity"="public_bath"](${a});nwr["leisure"="swimming_pool"]["access"!~"private|no"]["name"](${a});`,
  laddning: (a) => `nwr["amenity"="charging_station"](${a});`,
  sevardhet: (a) => `nwr["tourism"~"^(attraction|viewpoint|museum|theme_park|zoo)$"]["name"](${a});nwr["historic"~"^(castle|church|monument|ruins)$"]["name"]["wikipedia"](${a});`,
  rast: (a) => `nwr["highway"="rest_area"](${a});nwr["highway"="services"](${a});`,
};

function describe(kind: Kind, t: Record<string, string>): { what: string; extra?: string } {
  if (kind === 'mat') {
    const brand = t.brand || (BURGER.test(t.name ?? '') ? t.name : '');
    const cuisine = (t.cuisine ?? '').replace(/;/g, ', ');
    const fast = t.amenity === 'fast_food';
    return { what: `${fast ? 'snabbmat' : 'restaurang'}${cuisine ? ` (${cuisine})` : ''}${brand ? `, ${brand}` : ''}`, extra: [t['drive_through'] === 'yes' ? 'drive-in' : '', t['outdoor_seating'] === 'yes' ? 'uteservering' : ''].filter(Boolean).join(', ') || undefined };
  }
  if (kind === 'bad') {
    const indoor = t.leisure === 'sports_centre' || t.leisure === 'water_park' || t.amenity === 'public_bath' || t.indoor === 'yes' || t.building || t.covered === 'yes';
    return { what: t.leisure === 'water_park' ? 'äventyrsbad' : indoor ? 'inomhusbad' : t.natural === 'beach' ? 'strand' : 'badplats', extra: t.fee === 'yes' ? 'avgift' : undefined };
  }
  if (kind === 'laddning') {
    const ccs = Object.keys(t).some((k) => /socket:type2_combo/.test(k)) || /ccs/i.test(t['socket'] ?? '');
    const power = Object.entries(t).filter(([k]) => /socket:.*:output$/.test(k)).map(([, v]) => v).join('/');
    return { what: `laddstation${ccs ? ' med snabbladdning (CCS)' : ''}`, extra: [t.operator || t.brand || t.network, power, t.capacity ? `${t.capacity} platser` : ''].filter(Boolean).join(', ') || undefined };
  }
  if (kind === 'rast') return { what: t.highway === 'services' ? 'servicestation' : 'rastplats', extra: t.toilets === 'yes' ? 'toaletter' : undefined };
  return { what: t.tourism || t.historic || 'sevärdhet', extra: t.wikipedia ? `wikipedia: ${t.wikipedia}` : undefined };
}

/**
 * Sök längs en del av vägen (från–till som andel 0–1), inom `radiusM` från vägen.
 * Svarar med de närmaste och mest relevanta, sorterade längs vägen.
 */
export async function placesAlong(coords: P[], kind: Kind, fromAt = 0, toAt = 1, radiusM = 3000, match = '', limit = 25, f: typeof fetch = (u, i) => fetch(u, i)): Promise<Found[]> {
  const all = sample(coords, 1500);
  const part = all.filter((x) => x.at >= fromAt - 0.001 && x.at <= toAt + 0.001);
  const pts = (part.length >= 2 ? part : all).filter((_, i, a) => a.length <= 60 || i % Math.ceil(a.length / 60) === 0);
  const around = `around:${Math.min(15000, Math.max(300, radiusM))},${pts.map((x) => `${x.p[0].toFixed(5)},${x.p[1].toFixed(5)}`).join(',')}`;
  const q = `[out:json][timeout:25];(${QUERIES[kind](around)});out center tags 250;`;
  let data: { elements?: { lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }[] } | null = null;
  const fails: string[] = [];
  for (const host of OVERPASS) {
    try {
      const res = await f(host, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'claude-home-panel (familjens hemmapanel)' }, body: 'data=' + encodeURIComponent(q) });
      if (!res.ok) {
        fails.push(`${new URL(host).host} ${res.status}`);
        continue;
      }
      const text = await res.text();
      if (!text.trimStart().startsWith('{')) {
        fails.push(`${new URL(host).host}: ${overpassRemark(text)}`);
        continue;
      }
      data = JSON.parse(text);
      break;
    } catch (err) {
      fails.push(`${new URL(host).host} ${(err as Error).message}`.slice(0, 120));
    }
  }
  if (!data) throw new Error(`Platssökningen (OpenStreetMap) svarar inte just nu (${fails.join('; ')}).`);
  const re = match ? new RegExp(match.split(/[,|]/).map((s) => s.trim().replace(/[.*+?^${}()[\]\\]/g, '\\$&')).filter(Boolean).join('|'), 'i') : null;
  const out: Found[] = [];
  for (const e of data.elements ?? []) {
    const lat = e.lat ?? e.center?.lat;
    const lon = e.lon ?? e.center?.lon;
    const t = e.tags ?? {};
    if (lat === undefined || lon === undefined) continue;
    const d = describe(kind, t);
    const name = t.name || t.brand || t.operator || d.what;
    if (re && !re.test(`${name} ${t.brand ?? ''} ${t.cuisine ?? ''} ${d.what}`)) continue;
    let best = { m: Infinity, at: 0 };
    for (const s of all) {
      const m = distM([lat, lon], s.p);
      if (m < best.m) best = { m, at: s.at };
    }
    out.push({ name, kind, what: d.what, lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5, offM: Math.round(best.m), at: Math.round(best.at * 1000) / 1000, hours: t.opening_hours, extra: d.extra });
  }
  // Ta bort dubbletter (samma namn nära varandra) och behåll de som ligger närmast vägen.
  const seen: Found[] = [];
  for (const x of out.sort((a, b) => a.offM - b.offM)) if (!seen.some((s) => s.name === x.name && distM([s.lat, s.lon], [x.lat, x.lon]) < 500)) seen.push(x);
  return seen.slice(0, limit).sort((a, b) => a.at - b.at);
}

/** Riktning i grader (0 = norr) från a till b. */
function bearingOf(a: P, b: P): number {
  const toR = Math.PI / 180;
  const y = Math.sin((b[1] - a[1]) * toR) * Math.cos(b[0] * toR);
  const x = Math.cos(a[0] * toR) * Math.sin(b[0] * toR) - Math.sin(a[0] * toR) * Math.cos(b[0] * toR) * Math.cos((b[1] - a[1]) * toR);
  return ((Math.atan2(y, x) / toR) + 360) % 360;
}

/**
 * Hastighetsgränsen där bilen är: närmaste bilväg i OpenStreetMap med "maxspeed",
 * där vägens riktning stämmer med färdriktningen (så att en korsande väg inte vinner).
 */
export async function speedLimit(p: P, heading: number | null, f: typeof fetch = (u, i) => fetch(u, i)): Promise<{ maxspeed: number | null; road: string }> {
  const fails: string[] = [];
  const q = `[out:json][timeout:10];way(around:35,${p[0].toFixed(5)},${p[1].toFixed(5)})["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|motorway_link|trunk_link|primary_link|secondary_link|living_street|service)$"];out tags geom;`;
  for (const host of OVERPASS) {
    try {
      const res = await f(host, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'claude-home-panel (familjens hemmapanel)' }, body: 'data=' + encodeURIComponent(q) });
      if (!res.ok) {
        fails.push(`${new URL(host).host} ${res.status}`);
        continue;
      }
      const text = await res.text();
      if (!text.trimStart().startsWith('{')) {
        fails.push(`${new URL(host).host}: ${overpassRemark(text)}`);
        continue;
      }
      const d = JSON.parse(text) as { elements?: { tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[] };
      let best: { score: number; max: number | null; road: string } | null = null;
      for (const w of d.elements ?? []) {
        const g = (w.geometry ?? []).map((x) => [x.lat, x.lon] as P);
        for (let i = 0; i < g.length - 1; i++) {
          const mid: P = [(g[i][0] + g[i + 1][0]) / 2, (g[i][1] + g[i + 1][1]) / 2];
          const dist = Math.min(distM(p, g[i]), distM(p, g[i + 1]), distM(p, mid));
          let score = dist;
          if (heading !== null) {
            const b = bearingOf(g[i], g[i + 1]);
            const diff = Math.abs(((b - heading + 540) % 360) - 180);
            score += Math.min(diff, 180 - diff) * 0.6; // vägen kan vara ritad åt andra hållet
          }
          if (!best || score < best.score) {
            const t = w.tags ?? {};
            const n = parseInt(t.maxspeed ?? '', 10);
            best = { score, max: Number.isFinite(n) ? n : null, road: t.ref || t.name || '' };
          }
        }
      }
      return { maxspeed: best?.max ?? null, road: best?.road ?? '' };
    } catch (err) {
      fails.push(`${new URL(host).host} ${(err as Error).message}`.slice(0, 120));
    }
  }
  throw new Error(`Hastighetsgränsen gick inte att hämta (${fails.join('; ')}).`);
}

/** Felet ur ett Overpass-svar som inte är JSON (de skickas som HTML/XML). */
function overpassRemark(text: string): string {
  const m = text.match(/<remark>([\s\S]*?)<\/remark>/) ?? text.match(/<strong[^>]*>Error<\/strong>:([\s\S]*?)<\/p>/);
  return (m ? m[1] : text.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 160);
}
