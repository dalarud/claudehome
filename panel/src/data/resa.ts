// Resor: sök ett mål, räkna fram vägen och bedöm resan längs hela sträckan.
//
// Vägvalet kommer från OSRM (OpenStreetMap), sökningen från Photon/Nominatim
// och vädret från Open-Meteo, alla utan nyckel. Med Trafikverkets nyckel
// (på panelens server, /resa) kommer olyckor, vägarbeten, väglag och vägytans
// temperatur. Själva körningen sker i Apple Kartor, Google Maps eller Waze;
// panelen talar om hur resan ser ut innan man åker.

export type P = [number, number]; // [lat, lon]

export interface Place {
  name: string;
  sub: string;
  lat: number;
  lon: number;
}

export interface Dest extends Place {
  id: string;
  icon?: string;
}

export interface Route {
  durationS: number;
  distanceM: number;
  summary: string;
  coords: P[];
  /** Meter per väg ("E4", "väg 40", gatunamn). */
  roadM?: Record<string, number>;
}

export interface WxPoint {
  at: number; // 0–1 längs rutten
  time: number; // ms när man är där
  temp: number | null;
  dew: number | null;
  precip: number; // mm den timmen
  snow: number; // cm den timmen
  precipBefore: number; // mm de tre timmarna innan
  gust: number | null; // m/s
  code: number | null;
}

export interface TvSituation {
  id: string;
  type: string;
  header: string;
  message: string;
  severity: string;
  severityCode: number | null;
  road: string;
  where: string;
  end: string;
  at: number;
}

export interface TvReport {
  situations: TvSituation[];
  conditions: { code: number | null; text: string; road: string; warning: string; cause: string; at: number }[];
  stations: { name: string; surface: number | null; air: number | null; ice: boolean | null; snow: boolean | null; water: boolean | null; precip: string; at: number }[];
  at: number;
}

export interface CarInfo {
  name: string;
  soc: number | null;
  range: number | null; // km enligt bilen
  ev: boolean;
}

export type Tone = 'ok' | 'obs' | 'warn';

export interface Assessment {
  tone: Tone;
  headline: string;
  lines: { text: string; tone: Tone }[];
  extraMin: number;
  /** Beräknad restid med väglaget inräknat. */
  minutes: number;
}

// ---- hjälpare -------------------------------------------------------------------
const R = 6371000;
export function distM(a: P, b: P): number {
  const toR = Math.PI / 180;
  const dLat = (b[0] - a[0]) * toR;
  const dLon = (b[1] - a[1]) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Punkter längs rutten med ungefär jämnt avstånd, med andelen av sträckan (0–1). */
export function along(coords: P[], n: number): { p: P; at: number }[] {
  if (coords.length < 2) return coords.map((p) => ({ p, at: 0 }));
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + distM(coords[i - 1], coords[i]));
  const total = cum[cum.length - 1] || 1;
  const out: { p: P; at: number }[] = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const target = (total * k) / Math.max(1, n - 1);
    while (j < cum.length - 1 && cum[j + 1] < target) j++;
    out.push({ p: coords[j], at: cum[j] / total });
  }
  return out;
}

export const minText = (min: number) => {
  const m = Math.max(1, Math.round(min));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
};
export const kmText = (m: number) => (m < 10_000 ? `${(Math.round(m / 100) / 10).toString().replace('.', ',')} km` : `${Math.round(m / 1000)} km`);
export const clock = (t: number) => new Date(t).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });

// ---- sökning --------------------------------------------------------------------
type F = typeof fetch;
const defaultFetch: F = (...a) => fetch(...a);

export async function searchPlaces(q: string, near: P | null, f: F = defaultFetch): Promise<Place[]> {
  const query = q.trim();
  if (query.length < 2) return [];
  try {
    const u = new URL('https://photon.komoot.io/api/');
    u.searchParams.set('q', query);
    u.searchParams.set('limit', '7');
    if (near) {
      u.searchParams.set('lat', String(near[0]));
      u.searchParams.set('lon', String(near[1]));
    }
    const res = await f(u.toString());
    if (!res.ok) throw new Error(String(res.status));
    const d = (await res.json()) as { features?: { geometry: { coordinates: [number, number] }; properties: Record<string, string> }[] };
    const out = (d.features ?? []).map((x) => {
      const p = x.properties;
      const street = [p.street, p.housenumber].filter(Boolean).join(' ');
      const name = p.name || street || p.city || 'Okänd plats';
      const sub = [p.name && street ? street : '', p.city || p.district || p.county, p.country !== 'Sverige' && p.country !== 'Sweden' ? p.country : ''].filter((s) => s && s !== name).join(', ');
      return { name, sub, lat: x.geometry.coordinates[1], lon: x.geometry.coordinates[0] };
    });
    if (out.length) return dedupe(out);
  } catch {
    /* prova Nominatim */
  }
  const u = new URL('https://nominatim.openstreetmap.org/search');
  u.searchParams.set('q', query);
  u.searchParams.set('format', 'jsonv2');
  u.searchParams.set('limit', '7');
  u.searchParams.set('accept-language', 'sv');
  if (near) u.searchParams.set('viewbox', `${near[1] - 1.5},${near[0] + 1},${near[1] + 1.5},${near[0] - 1}`);
  const res = await f(u.toString());
  if (!res.ok) throw new Error('Sökningen svarar inte just nu.');
  const d = (await res.json()) as { name?: string; display_name: string; lat: string; lon: string }[];
  return dedupe(
    d.map((x) => {
      const parts = x.display_name.split(', ');
      return { name: x.name || parts[0], sub: parts.slice(1, 3).join(', '), lat: Number(x.lat), lon: Number(x.lon) };
    }),
  );
}

function dedupe(list: Place[]): Place[] {
  const seen = new Set<string>();
  return list.filter((p) => {
    const k = `${p.name}|${p.lat.toFixed(3)}|${p.lon.toFixed(3)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// ---- vägen ----------------------------------------------------------------------
type OsrmRoute = { duration: number; distance: number; geometry: { coordinates: [number, number][] }; legs: { summary?: string; steps?: { name?: string; ref?: string; distance: number }[] }[] };

async function osrm(pts: P[], alternatives: boolean, f: F): Promise<OsrmRoute[]> {
  const u = `https://router.project-osrm.org/route/v1/driving/${pts.map((p) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(';')}?overview=full&geometries=geojson&alternatives=${alternatives}&steps=true`;
  const res = await f(u);
  if (!res.ok) throw new Error('Vägvalet svarar inte just nu. Försök igen om en stund.');
  const d = (await res.json()) as { code: string; routes?: OsrmRoute[] };
  if (d.code !== 'Ok' || !d.routes?.length) throw new Error('Hittade ingen väg dit.');
  return d.routes;
}

const toRoute = (r: OsrmRoute): Route => ({
  durationS: r.duration,
  distanceM: r.distance,
  summary: roads(r.legs.flatMap((l) => l.steps ?? [])) || r.legs[0]?.summary || '',
  coords: r.geometry.coordinates.map(([lon, lat]) => [lat, lon] as P),
  roadM: Object.fromEntries(roadMeters(r.legs.flatMap((l) => l.steps ?? []))),
});

/** Vad som skiljer ett alternativ från den snabbaste vägen, t.ex. "via väg 47". */
export function viaText(alt: Route, best: Route): string {
  const a = alt.roadM ?? {};
  const b = best.roadM ?? {};
  const diff = Object.entries(a).map(([k, m]) => [k, m - (b[k] ?? 0)] as const).filter(([, m]) => m > 800).sort((x, y) => y[1] - x[1]);
  return diff.length ? `via ${diff[0][0]}` : alt.summary;
}

/** Vänder vägen tillbaka samma väg (en omväg in och ut ur en återvändsgata)? */
export function backtracks(c: P[]): boolean {
  const pts = along(c, 60).map((x) => x.p);
  for (let i = 0; i < pts.length; i++) for (let j = i + 4; j < pts.length; j++) if (distM(pts[i], pts[j]) < 60) return true;
  return false;
}

/** Hur stor del av rutten b som går på samma väg som a (0–1). */
export function overlap(a: P[], b: P[]): number {
  const step = Math.max(1, Math.floor(b.length / 40));
  let same = 0;
  let n = 0;
  for (let i = 0; i < b.length; i += step) {
    n++;
    for (let j = 0; j < a.length; j += Math.max(1, Math.floor(a.length / 300))) if (distM(a[j], b[i]) < 120) { same++; break; }
  }
  return n ? same / n : 1;
}

/**
 * Vägen dit och upp till två rimliga alternativ. OSRM ger sällan egna alternativ,
 * så panelen provar också vägar via en punkt vid sidan av den snabbaste.
 */
export async function routes(from: P, to: P, f: F = defaultFetch): Promise<Route[]> {
  const first = (await osrm([from, to], true, f)).map(toRoute);
  const out = [first[0]];
  const keep = (r: Route) => !backtracks(r.coords) && r.durationS < out[0].durationS * 1.4 && out.every((o) => overlap(o.coords, r.coords) < 0.8);
  for (const r of first.slice(1)) if (out.length < 3 && keep(r)) out.push(r);
  if (out.length < 3 && first[0].distanceM > 3000) {
    const mid = along(first[0].coords, 3)[1].p;
    const dLat = to[0] - from[0];
    const dLon = (to[1] - from[1]) * Math.cos((from[0] * Math.PI) / 180);
    const len = Math.hypot(dLat, dLon) || 1;
    const base = first[0].distanceM / 111_000;
    const vias: P[] = [];
    for (const k of [0.07, 0.13])
      for (const side of [1, -1]) {
        const off = Math.min(0.3, Math.max(0.006, base * k)) * side;
        vias.push([mid[0] + (-dLon / len) * off, mid[1] + ((dLat / len) * off) / Math.cos((mid[0] * Math.PI) / 180)]);
      }
    const extra = await Promise.allSettled(vias.map((v) => osrm([from, v, to], false, f)));
    const cands = extra.flatMap((e) => (e.status === 'fulfilled' ? [toRoute(e.value[0])] : [])).sort((x, y) => x.durationS - y.durationS);
    for (const r of cands) if (out.length < 3) {
      if (keep(r)) out.push(r);
    }
  }
  return out.sort((a, b) => a.durationS - b.durationS);
}

/** De vägar man kör längst på, t.ex. "E4 och väg 40". */
export function roads(steps: { name?: string; ref?: string; distance: number }[]): string {
  const by = roadMeters(steps);
  const top = [...by].sort((a, b) => b[1] - a[1]).filter(([, m]) => m > 1500).slice(0, 2).map(([k]) => k);
  return top.length === 2 ? `${top[0]} och ${top[1]}` : top[0] ?? '';
}

function roadMeters(steps: { name?: string; ref?: string; distance: number }[]): Map<string, number> {
  const by = new Map<string, number>();
  for (const s of steps) {
    const ref = (s.ref ?? '').split(';')[0].trim();
    const key = ref ? (/^E\s?\d/.test(ref) ? ref.replace(/\s/g, '') : `väg ${ref.replace(/^[A-Z]{1,2}\s+/, '')}`) : (s.name ?? '').trim();
    if (key) by.set(key, (by.get(key) ?? 0) + s.distance);
  }
  return by;
}

// ---- vädret längs vägen ------------------------------------------------------------
export async function weatherAlong(route: Route, depart: number, f: F = defaultFetch): Promise<WxPoint[]> {
  const n = Math.min(6, Math.max(2, Math.round(route.distanceM / 15_000) + 2));
  const pts = along(route.coords, n);
  const u = new URL('https://api.open-meteo.com/v1/forecast');
  u.searchParams.set('latitude', pts.map((x) => x.p[0].toFixed(3)).join(','));
  u.searchParams.set('longitude', pts.map((x) => x.p[1].toFixed(3)).join(','));
  u.searchParams.set('hourly', 'temperature_2m,dew_point_2m,precipitation,snowfall,weather_code,wind_gusts_10m');
  u.searchParams.set('past_hours', '6');
  u.searchParams.set('forecast_hours', '30');
  u.searchParams.set('timeformat', 'unixtime');
  u.searchParams.set('wind_speed_unit', 'ms');
  const res = await f(u.toString());
  if (!res.ok) throw new Error('Vädret svarar inte just nu.');
  type H = { hourly: { time: number[]; temperature_2m: (number | null)[]; dew_point_2m: (number | null)[]; precipitation: (number | null)[]; snowfall: (number | null)[]; weather_code: (number | null)[]; wind_gusts_10m: (number | null)[] } };
  const raw = (await res.json()) as H | H[];
  const list = Array.isArray(raw) ? raw : [raw];
  return pts.map((pt, i) => {
    const h = list[i]?.hourly;
    const time = depart + pt.at * route.durationS * 1000;
    if (!h) return { at: pt.at, time, temp: null, dew: null, precip: 0, snow: 0, precipBefore: 0, gust: null, code: null };
    let k = 0;
    for (let j = 0; j < h.time.length; j++) if (Math.abs(h.time[j] * 1000 - time) < Math.abs(h.time[k] * 1000 - time)) k = j;
    let before = 0;
    for (let j = Math.max(0, k - 3); j < k; j++) before += h.precipitation[j] ?? 0;
    return {
      at: pt.at,
      time,
      temp: h.temperature_2m[k] ?? null,
      dew: h.dew_point_2m[k] ?? null,
      precip: h.precipitation[k] ?? 0,
      snow: h.snowfall[k] ?? 0,
      precipBefore: before,
      gust: h.wind_gusts_10m[k] ?? null,
      code: h.weather_code[k] ?? null,
    };
  });
}

// ---- bedömningen -------------------------------------------------------------------
const where = (at: number) => (at < 0.2 ? 'i början' : at > 0.8 ? 'mot slutet' : 'på vägen');

/**
 * Hur resan ser ut: väglag, väder, händelser och om bilen räcker.
 * Reglerna är enkla och förklarbara; Claude formulerar dem sedan om det finns en nyckel.
 */
export function assess(route: Route, wx: WxPoint[], tv: TvReport | null, car: CarInfo | null): Assessment {
  const lines: { text: string; tone: Tone }[] = [];
  let factor = 1;
  const temps = wx.map((w) => w.temp).filter((t): t is number => t !== null);
  const minT = temps.length ? Math.min(...temps) : null;
  const maxT = temps.length ? Math.max(...temps) : null;

  // Snö och halka från vädret.
  const snowing = wx.filter((w) => w.snow >= 0.2);
  const freezingRain = wx.filter((w) => w.temp !== null && w.temp <= 0.5 && w.precip >= 0.1 && w.snow < 0.1 && w.code !== null && [56, 57, 66, 67].includes(w.code));
  const refreeze = wx.filter((w) => w.temp !== null && w.temp <= 0.5 && w.temp >= -6 && (w.precipBefore >= 0.3 || (w.dew !== null && w.temp - w.dew < 1)));
  if (freezingRain.length) {
    lines.push({ text: `Underkylt regn ${where(freezingRain[0].at)}: risk för svår ishalka.`, tone: 'warn' });
    factor = Math.max(factor, 1.3);
  }
  if (snowing.length) {
    const most = snowing.reduce((a, b) => (b.snow > a.snow ? b : a));
    lines.push({ text: `Snöfall ${where(most.at)}${most.snow >= 1 ? ', ganska mycket' : ''}. Räkna med sämre väglag.`, tone: most.snow >= 1 ? 'warn' : 'obs' });
    factor = Math.max(factor, most.snow >= 1 ? 1.25 : 1.12);
  } else if (refreeze.length) {
    lines.push({ text: `Risk för halka ${where(refreeze[0].at)}: runt nollan och fuktigt.`, tone: 'obs' });
    factor = Math.max(factor, 1.08);
  }
  const gusty = wx.filter((w) => (w.gust ?? 0) >= 18);
  if (gusty.length) lines.push({ text: `Hårda vindbyar, upp till ${Math.round(Math.max(...gusty.map((g) => g.gust ?? 0)))} m/s.`, tone: 'obs' });

  // Trafikverket: väglag, vägytans temperatur och händelser.
  if (tv) {
    const bad = tv.conditions.filter((c) => (c.code ?? 0) >= 2);
    if (bad.length) {
      const worst = bad.reduce((a, b) => ((b.code ?? 0) > (a.code ?? 0) ? b : a));
      const t = worst.text || 'Besvärligt väglag';
      lines.push({ text: `${t}${worst.road ? ` på väg ${worst.road}` : ''}${worst.warning ? ` (${worst.warning.toLowerCase()})` : ''}.`, tone: (worst.code ?? 0) >= 3 ? 'warn' : 'obs' });
      factor = Math.max(factor, (worst.code ?? 0) >= 3 ? 1.25 : 1.1);
    }
    const iced = tv.stations.filter((s) => s.ice || s.snow);
    const coldRoad = tv.stations.filter((s) => s.surface !== null && s.surface <= 0);
    if (iced.length) lines.push({ text: `Is eller snö på vägbanan vid ${iced[0].name}.`, tone: 'warn' });
    else if (coldRoad.length) {
      const c = coldRoad.reduce((a, b) => ((b.surface ?? 0) < (a.surface ?? 0) ? b : a));
      const wet = coldRoad.some((s) => s.water);
      lines.push({ text: `Vägbanan är ${String(c.surface).replace('.', ',')}° vid ${c.name}${wet ? ' och fuktig: risk för halka' : ''}.`, tone: wet ? 'warn' : 'obs' });
      if (wet) factor = Math.max(factor, 1.1);
    }
    const serious = tv.situations.filter((s) => /olycka|accident/i.test(s.type + s.header) || (s.severityCode ?? 0) >= 4);
    const roadworks = tv.situations.filter((s) => /vägarbete|roadwork/i.test(s.type + s.header));
    const other = tv.situations.filter((s) => !serious.includes(s) && !roadworks.includes(s) && !/färjor|ferr/i.test(s.type));
    for (const s of serious.slice(0, 2)) {
      lines.push({ text: `${s.header || 'Olycka'}${s.road ? ` på väg ${s.road}` : ''}${s.where ? `: ${s.where}` : ''}.`, tone: 'warn' });
      factor = Math.max(factor, 1.15);
    }
    if (roadworks.length) lines.push({ text: roadworks.length === 1 ? `Vägarbete${roadworks[0].road ? ` på väg ${roadworks[0].road}` : ''}${roadworks[0].where ? `: ${roadworks[0].where}` : ''}.` : `${roadworks.length} vägarbeten längs vägen.`, tone: 'obs' });
    for (const s of other.slice(0, 2)) lines.push({ text: `${s.header || s.type}${s.road ? ` på väg ${s.road}` : ''}.`, tone: 'obs' });
    if (!bad.length && !tv.situations.length && !iced.length && !coldRoad.length) lines.push({ text: 'Trafikverket har inga händelser längs vägen.', tone: 'ok' });
  }

  // Elbilen: räcker batteriet dit och hem? Kyla tar räckvidd.
  if (car?.ev && car.range !== null) {
    const cold = minT === null ? 1 : minT < -10 ? 0.75 : minT < 0 ? 0.85 : minT < 8 ? 0.92 : 1;
    const range = car.range * cold * 1000;
    const there = route.distanceM * 1.05;
    if (range < there + 10_000) lines.push({ text: `${car.name} har ${Math.round(car.range)} km kvar${cold < 1 ? ', mindre i kylan' : ''}. Ladda innan du åker.`, tone: 'warn' });
    else if (range < there * 2 + 15_000) lines.push({ text: `Batteriet räcker dit men inte säkert hem. Planera att ladda på vägen.`, tone: 'obs' });
    else lines.push({ text: `Batteriet räcker dit och hem (${Math.round(car.range)} km kvar${car.soc !== null ? `, ${Math.round(car.soc)} %` : ''}).`, tone: 'ok' });
  }

  if (!lines.some((l) => l.tone !== 'ok') && minT !== null && minT > 2) lines.unshift({ text: `Inget som stör: ${Math.round(minT)}–${Math.round(maxT ?? minT)}° och torrt längs vägen.`, tone: 'ok' });
  else if (minT !== null && !lines.some((l) => /°/.test(l.text))) lines.push({ text: `${Math.round(minT)}${maxT !== null && Math.round(maxT) !== Math.round(minT) ? `–${Math.round(maxT)}` : ''}° i luften längs vägen.`, tone: 'ok' });

  const minutes = (route.durationS / 60) * factor;
  const extraMin = Math.round((route.durationS / 60) * (factor - 1));
  const tone: Tone = lines.some((l) => l.tone === 'warn') ? 'warn' : lines.some((l) => l.tone === 'obs') ? 'obs' : 'ok';
  const headline = tone === 'warn' ? 'Kör försiktigt' : tone === 'obs' ? 'Lite att tänka på' : 'Bra förutsättningar';
  return { tone, headline, lines, extraMin, minutes };
}

/** Fakta till Claude, kort och utan personuppgifter. */
export function tripFacts(dest: Place, route: Route, a: Assessment, depart: number): string {
  return [
    `Resmål: ${dest.name}${dest.sub ? ` (${dest.sub})` : ''}.`,
    `Avresa ${clock(depart)}. Sträcka ${kmText(route.distanceM)}${route.summary ? ` via ${route.summary}` : ''}. Normal restid ${minText(route.durationS / 60)}, med väglaget ungefär ${minText(a.minutes)}.`,
    ...a.lines.map((l) => `- ${l.text}`),
  ].join('\n');
}

// ---- öppna i en kartapp ----------------------------------------------------------------
export function navUrl(app: 'apple' | 'google' | 'waze', to: Place): string {
  const ll = `${to.lat},${to.lon}`;
  if (app === 'apple') return `https://maps.apple.com/?daddr=${ll}&dirflg=d&q=${encodeURIComponent(to.name)}`;
  if (app === 'google') return `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=driving`;
  return `https://waze.com/ul?ll=${ll}&navigate=yes`;
}

/** Google Maps med stoppen på vägen (Apple Kartor tar inte emot stopp via länk). */
export function googleVia(stops: { lat: number; lon: number }[]): string {
  const dest = stops[stops.length - 1];
  const via = stops.slice(0, -1).map((s) => `${s.lat},${s.lon}`).join('|');
  return `https://www.google.com/maps/dir/?api=1&destination=${dest.lat},${dest.lon}${via ? `&waypoints=${encodeURIComponent(via)}` : ''}&travelmode=driving`;
}

// ---- Claudes reseplan --------------------------------------------------------------------
export type StopKind = 'mat' | 'bad' | 'laddning' | 'sevardhet' | 'paus' | 'mal';
export interface PlanStop {
  namn: string;
  typ: StopKind;
  lat: number;
  lon: number;
  ankomst: string;
  minuter: number;
  varfor: string;
}
export interface TripPlan {
  titel: string;
  sammanfattning: string;
  avresa: string;
  framme: string;
  stopp: PlanStop[];
  tips: string[];
  varningar: string[];
}
export interface SavedPlan {
  at: number;
  request: string;
  from: { lat: number; lon: number; name?: string };
  plan: TripPlan;
}

/** Läser en NDJSON-ström rad för rad. */
export async function readLines(res: Response, on: (o: Record<string, unknown>) => void): Promise<void> {
  if (!res.body) {
    for (const line of (await res.text()).split('\n')) if (line.trim()) on(JSON.parse(line));
    return;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) on(JSON.parse(line));
    }
    if (done) break;
  }
  if (buf.trim()) on(JSON.parse(buf));
}

/** "HH:MM" eller "ÅÅÅÅ-MM-DDTHH:MM" → "HH:MM". */
export const hhmm = (s: string) => (String(s).match(/(\d{1,2}:\d{2})(?!.*\d{1,2}:\d{2})/)?.[1] ?? '');

export interface AlongPlace {
  name: string;
  kind: string;
  what: string;
  lat: number;
  lon: number;
  offM: number;
  /** Andel av vägen, 0–1. */
  at: number;
  hours?: string;
  extra?: string;
}

export interface ClaudeAnswer {
  /** Det som läses upp. */
  tal: string;
  /** Ett stopp Claude föreslår, som man kan lägga till med ett tryck. */
  forslag: { name: string; lat: number; lon: number; stay?: number; why?: string } | null;
}

// ---- panelens server --------------------------------------------------------------------
export class ResaClient {
  constructor(private f: F = defaultFetch) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.f(path, { cache: 'no-store', ...init, headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(data.error ?? `Servern svarade ${res.status}.`);
    return data;
  }

  status(): Promise<{ configured: boolean; error: string }> {
    return this.call('/resa/status');
  }
  setKey(key: string): Promise<{ ok: boolean }> {
    return this.call('/resa/nyckel', { method: 'PUT', body: JSON.stringify({ key }) });
  }
  removeKey(): Promise<{ ok: boolean }> {
    return this.call('/resa/nyckel', { method: 'DELETE' });
  }
  traffic(coords: P[]): Promise<TvReport> {
    const pts = along(coords, Math.min(300, Math.max(20, coords.length))).map((x) => [Math.round(x.p[0] * 1e5) / 1e5, Math.round(x.p[1] * 1e5) / 1e5]);
    return this.call('/resa/trafik', { method: 'POST', body: JSON.stringify({ points: pts }) });
  }
  dests(): Promise<{ mal: Dest[] }> {
    return this.call('/plats/mal');
  }
  saveDests(mal: Dest[]): Promise<{ mal: Dest[] }> {
    return this.call('/plats/mal', { method: 'PUT', body: JSON.stringify({ mal: mal.map((m) => ({ ...m, addr: m.sub })) }) });
  }
  home(): Promise<{ home: { lat: number; lon: number } | null }> {
    return this.call('/plats/hem');
  }
  claudeStatus(): Promise<{ configured: boolean; model: string | null }> {
    return this.call('/claude/status');
  }
  latestPlan(): Promise<{ senaste: SavedPlan | null }> {
    return this.call('/claude/senaste');
  }
  /** Låt Claude planera resan. Stegen kommer medan Claude arbetar. */
  async plan(request: string, from: { lat: number; lon: number; name?: string }, onStep: (s: string) => void): Promise<TripPlan> {
    const res = await this.f('/claude/resa', { method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request, from }) });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(d.error ?? `Servern svarade ${res.status}.`);
    }
    let plan: TripPlan | null = null;
    let fel = '';
    await readLines(res, (o) => {
      if (typeof o.steg === 'string') onStep(o.steg);
      if (o.plan) plan = o.plan as TripPlan;
      if (typeof o.fel === 'string') fel = o.fel;
    });
    if (plan) return plan;
    throw new Error(fel || 'Claude blev inte klar. Försök igen.');
  }
  // ---- resan delad med hemmet ----
  hemval(): Promise<{ val: { did: string; key: string; label: string }[] }> {
    return this.call('/resa/hemval');
  }
  share(trip: Record<string, unknown>): Promise<{ ok: boolean }> {
    return this.call('/resa/pagaende', { method: 'PUT', body: JSON.stringify(trip) });
  }
  unshare(id: string): Promise<{ ok: boolean }> {
    return this.call(`/resa/pagaende/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }
  /** Platser längs resten av vägen (OpenStreetMap). */
  placesAlong(coords: P[], kind: 'mat' | 'bad' | 'laddning' | 'sevardhet' | 'rast', radius = 3000): Promise<{ places: AlongPlace[] }> {
    const pts = along(coords, Math.min(200, Math.max(10, coords.length))).map((x) => [Math.round(x.p[0] * 1e5) / 1e5, Math.round(x.p[1] * 1e5) / 1e5]);
    return this.call('/resa/platser', { method: 'POST', body: JSON.stringify({ points: pts, kind, radius }) });
  }
  /** Fråga Claude under färd. Kort svar som läses upp, ibland ett stopp att lägga till. */
  ask(body: Record<string, unknown>): Promise<ClaudeAnswer> {
    return this.call('/claude/fraga', { method: 'POST', body: JSON.stringify(body) });
  }
  car(): Promise<CarInfo | null> {
    return this.call<{ vehicles?: { name: string; soc: number | null; range: number | null; ev: boolean }[] }>('/kia/vehicles')
      .then((d) => {
        const v = d.vehicles?.[0];
        return v ? { name: v.name, soc: v.soc, range: v.range, ev: v.ev } : null;
      })
      .catch(() => null);
  }
}
