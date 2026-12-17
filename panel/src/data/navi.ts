// Navigering i telefonen: vägen sväng för sväng, med svensk röst.
//
// Vägen och manövrerna kommer från OSRM (OpenStreetMap). Den här modulen är ren
// logik utan DOM så att den går att testa: instruktionstexter, var på vägen
// telefonen är, när rösten ska säga något och när vägen behöver räknas om.

import { distM, type P } from './resa';

type F = (input: string, init?: RequestInit) => Promise<Response>;

export interface NavStep {
  type: string;
  modifier?: string;
  exit?: number;
  name: string;
  ref: string;
  destinations: string;
  /** Var manövern sker. */
  loc: P;
  /** Index i vägens koordinater där manövern sker. */
  idx: number;
  /** Meter från vägens början till manövern. */
  at: number;
  /** Vilken delsträcka (0 = start till första stoppet). */
  leg: number;
  /** Sekunder från vägens början till manövern (utan köer). */
  t: number;
}

export interface NavRoute {
  coords: P[];
  /** Meter från början till varje punkt. */
  cum: number[];
  steps: NavStep[];
  distanceM: number;
  durationS: number;
  /** Var varje delsträcka slutar (meter från början). */
  legEnds: number[];
}

type OsrmStep = {
  name?: string;
  ref?: string;
  destinations?: string;
  distance: number;
  duration: number;
  geometry: { coordinates: [number, number][] };
  maneuver: { type: string; modifier?: string; exit?: number; location: [number, number] };
};
type OsrmNav = { duration: number; distance: number; legs: { steps: OsrmStep[]; distance: number; duration: number }[] };

/** Väg med manövrer genom punkterna i ordning (start, stopp, mål). */
export async function navRoute(points: P[], f: F = (u, i) => fetch(u, i)): Promise<NavRoute> {
  const u = `https://router.project-osrm.org/route/v1/driving/${points.map((p) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(';')}?overview=false&geometries=geojson&steps=true`;
  const res = await f(u);
  if (!res.ok) throw new Error('Vägvalet svarar inte just nu.');
  const d = (await res.json()) as { code: string; routes?: OsrmNav[] };
  if (d.code !== 'Ok' || !d.routes?.length) throw new Error('Hittade ingen väg.');
  return buildRoute(d.routes[0]);
}

export function buildRoute(r: OsrmNav): NavRoute {
  const coords: P[] = [];
  const steps: NavStep[] = [];
  let t = 0;
  r.legs.forEach((leg, li) => {
    for (const s of leg.steps) {
      const pts = s.geometry.coordinates.map(([lon, lat]) => [lat, lon] as P);
      // Stegets första punkt är samma som föregående stegs sista.
      const start = coords.length ? coords.length - 1 : 0;
      for (const [k, p] of pts.entries()) if (k > 0 || !coords.length) coords.push(p);
      steps.push({
        type: s.maneuver.type,
        modifier: s.maneuver.modifier,
        exit: s.maneuver.exit,
        name: s.name ?? '',
        ref: s.ref ?? '',
        destinations: s.destinations ?? '',
        loc: [s.maneuver.location[1], s.maneuver.location[0]],
        idx: start,
        at: 0,
        leg: li,
        t,
      });
      t += s.duration;
    }
  });
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + distM(coords[i - 1], coords[i]));
  for (const s of steps) s.at = cum[Math.min(s.idx, cum.length - 1)];
  const legEnds: number[] = [];
  r.legs.forEach((_, li) => {
    const arrive = steps.filter((s) => s.leg === li).pop();
    legEnds.push(arrive ? arrive.at : cum[cum.length - 1]);
  });
  return { coords, cum, steps, distanceM: cum[cum.length - 1] ?? 0, durationS: r.duration, legEnds };
}

// ---- texten --------------------------------------------------------------------------
const ORD = ['första', 'andra', 'tredje', 'fjärde', 'femte', 'sjätte', 'sjunde', 'åttonde'];

/** "E4", "väg 40" eller gatunamnet. */
export function roadName(s: { name: string; ref: string }): string {
  const ref = s.ref.split(';')[0].trim();
  if (ref) return /^E\s?\d/.test(ref) ? ref.replace(/\s/g, '') : `väg ${ref.replace(/^[A-Za-z]{1,3}\s+/, '')}`;
  return s.name;
}

const side = (m?: string) => (m?.includes('left') ? 'vänster' : m?.includes('right') ? 'höger' : '');

function turnText(m?: string): string {
  switch (m) {
    case 'uturn':
      return 'Vänd';
    case 'sharp left':
    case 'sharp right':
      return `Sväng skarpt ${side(m)}`;
    case 'slight left':
    case 'slight right':
      return `Håll ${side(m)}`;
    case 'left':
    case 'right':
      return `Sväng ${side(m)}`;
    default:
      return 'Fortsätt rakt fram';
  }
}

/** Instruktionen för en manöver, t.ex. "Sväng höger in på väg 40". */
export function instruction(s: NavStep, stopName?: string): string {
  const road = roadName(s);
  const toward = s.destinations ? ` mot ${s.destinations.split(',')[0].split(':').pop()!.trim()}` : '';
  switch (s.type) {
    case 'depart':
      return road ? `Kör ut på ${road}` : 'Kör iväg';
    case 'arrive':
      return stopName ? `Du är framme vid ${stopName}` : 'Du är framme';
    case 'roundabout':
    case 'rotary':
    case 'roundabout turn': {
      const n = s.exit && s.exit <= ORD.length ? ORD[s.exit - 1] : null;
      return `${n ? `I rondellen, ta ${n} avfarten` : 'Kör in i rondellen'}${road ? ` mot ${road}` : toward}`;
    }
    case 'exit roundabout':
    case 'exit rotary':
      return road ? `Kör ut ur rondellen mot ${road}` : 'Kör ut ur rondellen';
    case 'on ramp':
      return `Ta påfarten${road ? ` till ${road}` : ''}${toward}`;
    case 'off ramp':
      return `Ta avfarten${toward || (road ? ` mot ${road}` : '')}`;
    case 'fork':
      return `Håll ${side(s.modifier) || 'rakt fram'}${toward || (road ? ` mot ${road}` : '')}`;
    case 'merge':
      return `Kör ut på ${road || 'vägen'}`;
    case 'end of road':
      return `I slutet av vägen, sväng ${side(s.modifier) || 'av'}${road ? ` in på ${road}` : ''}`;
    case 'new name':
    case 'continue':
      if (!s.modifier || s.modifier === 'straight') return road ? `Fortsätt på ${road}` : 'Fortsätt rakt fram';
      return `${turnText(s.modifier)}${road ? ` och fortsätt på ${road}` : ''}`;
    default:
      return `${turnText(s.modifier)}${road ? ` in på ${road}` : ''}`;
  }
}

/** "om 300 meter", "om 2 km". */
export function distText(m: number): string {
  if (m < 30) return 'nu';
  if (m < 1000) return `om ${m < 200 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50} meter`;
  const km = m < 10_000 ? Math.round(m / 100) / 10 : Math.round(m / 1000);
  return `om ${String(km).replace('.', ',')} km`;
}

/** Kort avstånd för skärmen: "300 m", "2,4 km". */
export function distShort(m: number): string {
  if (m < 1000) return `${m < 200 ? Math.max(0, Math.round(m / 10) * 10) : Math.round(m / 50) * 50} m`;
  return `${String(m < 10_000 ? Math.round(m / 100) / 10 : Math.round(m / 1000)).replace('.', ',')} km`;
}

// ---- var är vi? ----------------------------------------------------------------------
export interface Fix {
  /** Meter från vägens början. */
  along: number;
  /** Meter från vägen. */
  off: number;
  /** Punkten på vägen. */
  on: P;
  i: number;
}

/** Närmaste punkt på vägen, i första hand framåt från förra läget. */
export function project(route: NavRoute, pos: P, hint = 0): Fix {
  const c = route.coords;
  const search = (from: number, to: number): Fix => {
    let best: Fix = { along: 0, off: Infinity, on: c[0], i: 0 };
    const cosLat = Math.cos((pos[0] * Math.PI) / 180);
    for (let i = Math.max(0, from); i < Math.min(c.length - 1, to); i++) {
      const a = c[i];
      const b = c[i + 1];
      const ax = (b[1] - a[1]) * cosLat;
      const ay = b[0] - a[0];
      const px = (pos[1] - a[1]) * cosLat;
      const py = pos[0] - a[0];
      const len2 = ax * ax + ay * ay;
      const k = len2 ? Math.max(0, Math.min(1, (px * ax + py * ay) / len2)) : 0;
      const on: P = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
      const d = distM(pos, on);
      if (d < best.off) best = { along: route.cum[i] + distM(a, on), off: d, on, i };
    }
    return best;
  };
  if (c.length < 2) return { along: 0, off: c[0] ? distM(pos, c[0]) : Infinity, on: c[0] ?? pos, i: 0 };
  // Framåt från förra läget först, så att vägar som går nära sig själva inte förvirrar.
  const near = search(hint - 3, hint + 600);
  return near.off < 60 ? near : (() => {
    const all = search(0, c.length);
    return all.off < near.off ? all : near;
  })();
}

/** Nästa manöver efter den här punkten på vägen. */
export function nextStep(route: NavRoute, along: number): number {
  const i = route.steps.findIndex((s, k) => k > 0 && s.at > along + 8);
  return i === -1 ? route.steps.length - 1 : i;
}

/** Sekunder kvar, efter OSRM:s tider för resten av vägen. */
export function remainingS(route: NavRoute, along: number): number {
  const total = route.distanceM || 1;
  // OSRM:s tid per meter varierar; använd stegens tider så att motorväg och stadsgata vägs rätt.
  const k = nextStep(route, along);
  const s = route.steps[k];
  const prev = route.steps[k - 1] ?? route.steps[0];
  const segLen = Math.max(1, s.at - prev.at);
  const segT = Math.max(0, s.t - prev.t);
  const left = Math.max(0, s.at - along);
  const rest = route.durationS - s.t;
  return Math.max(0, rest + (segT * left) / segLen) || (route.durationS * (total - along)) / total;
}

/**
 * När rösten ska säga något om nästa manöver: "far" en bit innan (längre på
 * snabba vägar), "near" strax innan och "now" vid själva svängen.
 */
export function cue(dist: number, speedMs: number, stepLen: number): 'far' | 'near' | 'now' | null {
  const fast = speedMs > 18; // över ca 65 km/h
  const now = Math.max(35, speedMs * 3);
  const near = fast ? 700 : 250;
  const far = fast ? 2000 : 800;
  if (dist <= now) return 'now';
  if (dist <= near) return stepLen > near * 0.6 ? 'near' : null;
  if (dist <= far && stepLen > far * 0.8) return 'far';
  return null;
}

/** Följer avvikelser: räkna om vägen efter tre fix i rad långt från vägen. */
export class OffRoute {
  private n = 0;
  private last = -Infinity;
  constructor(private limitM = 45, private needed = 3, private waitMs = 12_000) {}
  check(off: number, accuracy: number, now = Date.now()): boolean {
    const limit = Math.max(this.limitM, Math.min(accuracy, 80));
    this.n = off > limit ? this.n + 1 : 0;
    if (this.n >= this.needed && now - this.last > this.waitMs) {
      this.n = 0;
      this.last = now;
      return true;
    }
    return false;
  }
}

/** Ikon för manövern (för pilen i bannern). */
export function arrowOf(s: NavStep): 'left' | 'right' | 'slight-left' | 'slight-right' | 'uturn' | 'straight' | 'round' | 'arrive' {
  if (s.type === 'arrive') return 'arrive';
  if (s.type.includes('roundabout') || s.type === 'rotary') return 'round';
  switch (s.modifier) {
    case 'left':
    case 'sharp left':
      return 'left';
    case 'right':
    case 'sharp right':
      return 'right';
    case 'slight left':
      return 'slight-left';
    case 'slight right':
      return 'slight-right';
    case 'uturn':
      return 'uturn';
    default:
      return 'straight';
  }
}

// ---- kameran ----------------------------------------------------------------------------
/** Riktning i grader (0 = norr, 90 = öster) från a till b. */
export function bearing(a: P, b: P): number {
  const toR = Math.PI / 180;
  const y = Math.sin((b[1] - a[1]) * toR) * Math.cos(b[0] * toR);
  const x = Math.cos(a[0] * toR) * Math.sin(b[0] * toR) - Math.sin(a[0] * toR) * Math.cos(b[0] * toR) * Math.cos((b[1] - a[1]) * toR);
  return (Math.atan2(y, x) / toR + 360) % 360;
}

/** Punkten `along` meter in på vägen. */
export function pointAt(route: NavRoute, along: number): P {
  const { coords: c, cum } = route;
  if (!c.length) return [0, 0];
  if (along <= 0) return c[0];
  if (along >= cum[cum.length - 1]) return c[c.length - 1];
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= along) lo = mid;
    else hi = mid;
  }
  const k = (along - cum[lo]) / Math.max(1e-6, cum[hi] - cum[lo]);
  return [c[lo][0] + (c[hi][0] - c[lo][0]) * k, c[lo][1] + (c[hi][1] - c[lo][1]) * k];
}

/** Vägens riktning där bilen är: från en bit bakom till en bit framför, så att kurvor blir mjuka. */
export function routeBearing(route: NavRoute, along: number, ahead = 45): number {
  return bearing(pointAt(route, Math.max(0, along - 10)), pointAt(route, along + ahead));
}

/** Kortaste vägen mellan två vinklar, en andel `t` av vägen. */
export function lerpAngle(a: number, b: number, t: number): number {
  const d = ((b - a + 540) % 360) - 180;
  return (a + d * t + 360) % 360;
}

/**
 * Ärlig ankomsttid: ett spann i stället för en exakt minut. OSRM räknar utan köer,
 * så det senaste tänkbara drar ut med resans längd och med händelser framåt
 * (vägarbeten, olyckor). Stopp i planen läggs på båda.
 */
export function etaRange(restS: number, staysS: number, eventsAhead: number, now = Date.now()): { eta: number; lo: number; hi: number } {
  const lo = now + (restS * 0.95 + staysS) * 1000;
  const eta = now + (restS * 1.02 + staysS) * 1000;
  const hi = now + (restS * 1.08 + 60 + Math.min(3, eventsAhead) * 300 + staysS * 1.15) * 1000;
  return { eta, lo, hi };
}

/** Kört utan rast: räknas när bilen rullar, nollas efter en paus på minst 10 minuter. */
export class DriveClock {
  drivenS = 0;
  private stillS = 0;
  private last: number | null = null;
  tick(speedMs: number, now = Date.now()): number {
    const dt = this.last !== null ? Math.min(30, (now - this.last) / 1000) : 0;
    this.last = now;
    if (speedMs > 3) {
      this.drivenS += dt;
      this.stillS = 0;
    } else if ((this.stillS += dt) >= 600) this.drivenS = 0;
    return this.drivenS;
  }
}
