// Pågående resor: telefonen delar resan med hemmet medan den navigerar.
//
// Bara under själva resan, bara med panelen (bakom koden), och raden försvinner
// när man är framme eller avslutar. Panelen visar "på väg hem, framme ca 17:40"
// och gör det man valt inför hemkomsten när bilen är nära hemmet.

export type P = [number, number];

export interface HemVal {
  /** Enhetens id i panelens register. */
  did: string;
  /** Knappen, t.ex. "switch.on". */
  key: string;
  /** "Tänd Ytterbelysning". */
  label: string;
}

export interface Trip {
  /** Telefonens id (slumpat och sparat i telefonen). */
  id: string;
  namn: string;
  farg: string;
  mal: string;
  /** Hem som mål? */
  hem: boolean;
  /** Ankomst, ms. Tidigast och senast när det är osäkert. */
  eta: number;
  etaLo: number;
  etaHi: number;
  pos: P;
  kvarM: number;
  /** Andel av resan, 0–1. */
  andel: number;
  /** Det personen valt inför hemkomsten. */
  hemkomst: HemVal[];
  framme: boolean;
  startad: number;
  at: number;
}

/** Hur länge en resa visas utan nytt läge från telefonen. */
export const STALE_MS = 10 * 60_000;

const num = (x: unknown, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : null);
const str = (x: unknown, max: number) => String(x ?? '').slice(0, max);

/** Granskar det telefonen skickar; returnerar null om något viktigt saknas. */
export function cleanTrip(b: Record<string, unknown>, now = Date.now()): Trip | null {
  const id = str(b.id, 40);
  const pos = Array.isArray(b.pos) ? [num(b.pos[0], -90, 90), num(b.pos[1], -180, 180)] : [null, null];
  const eta = num(b.eta, now - 86_400_000, now + 3 * 86_400_000);
  if (!/^[a-z0-9-]{6,40}$/i.test(id) || pos[0] === null || pos[1] === null || eta === null) return null;
  const hemkomst = (Array.isArray(b.hemkomst) ? b.hemkomst : [])
    .slice(0, 6)
    .map((h) => h as Record<string, unknown>)
    .map((h) => ({ did: str(h.did, 60), key: str(h.key, 80), label: str(h.label, 80) }))
    .filter((h) => h.did && h.key && h.label);
  return {
    id,
    namn: str(b.namn, 40) || 'Någon',
    farg: /^#[0-9a-f]{3,8}$/i.test(String(b.farg ?? '')) ? String(b.farg) : '#d97757',
    mal: str(b.mal, 80),
    hem: b.hem === true,
    eta,
    etaLo: num(b.etaLo, 0, eta) ?? eta,
    etaHi: Math.max(eta, num(b.etaHi, eta, eta + 86_400_000) ?? eta),
    pos: [Math.round(pos[0]! * 1e5) / 1e5, Math.round(pos[1]! * 1e5) / 1e5],
    kvarM: Math.round(num(b.kvarM, 0, 5_000_000) ?? 0),
    andel: num(b.andel, 0, 1) ?? 0,
    hemkomst,
    framme: b.framme === true,
    startad: num(b.startad, now - 2 * 86_400_000, now + 60_000) ?? now,
    at: now,
  };
}

/** Bara färska resor; de som är framme visas en kort stund till. */
export function activeTrips(trips: Record<string, Trip>, now = Date.now()): Trip[] {
  return Object.values(trips)
    .filter((t) => now - t.at < (t.framme ? 5 * 60_000 : STALE_MS))
    .sort((a, b) => a.eta - b.eta);
}
