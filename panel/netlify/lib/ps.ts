// PlayStation Family: tolkning av speltid. Rena funktioner utan nätverk, så att
// de kan testas. Formatet följer det öppna Python-paketet psnfamily (MIT).
//
// PS Family uttrycker all speltid som ISO-8601-längder ("PT1H30M", "P0D").
// Dagens gräns är en engångsändring (ONCE) om den finns, annars DAILY, annars
// första raden i veckoschemat. P0D betyder spärrad, inte obegränsad. Ingen rad
// alls betyder obegränsat.

const DUR = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i;

/** "PT1H30M" → 5400 sekunder. Tomt → 0. */
export function parsePt(v: string | null | undefined): number {
  if (!v) return 0;
  let t = v.trim();
  let neg = false;
  if (t.startsWith('-')) {
    neg = true;
    t = t.slice(1);
  }
  if (/^PT-/i.test(t)) {
    neg = !neg;
    t = 'PT' + t.slice(3);
  }
  const m = t.match(DUR);
  if (!m) throw new Error(`Okänd tidslängd: ${v}`);
  const [w, d, h, min, s] = m.slice(1).map((x) => Number(x ?? 0));
  const total = Math.round(w * 604800 + d * 86400 + h * 3600 + min * 60 + s);
  return neg ? -total : total;
}

/** 5400 → "PT1H30M", 0 → "PT0M". */
export function formatPt(sec: number): string {
  const neg = sec < 0;
  let s = Math.abs(Math.round(sec));
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  let b = 'PT' + (h ? `${h}H` : '') + (m ? `${m}M` : '') + (s ? `${s}S` : '');
  if (b === 'PT') b = 'PT0M';
  return neg ? '-' + b : b;
}

export const QUANTUM = 15 * 60;
export const quantize = (sec: number) => Math.round(sec / QUANTUM) * QUANTUM;

export interface Limit {
  duration: string;
  recurrence: string;
}
export interface Usage {
  duration: string;
  dateTimeRange?: { start?: string; end?: string };
}
export interface Playtime {
  timezone?: { id?: string; name?: string; utcOffsetInMinutes?: number };
  limitSettings?: { onLimitReached?: string; limits?: Limit[] };
  history?: { usages?: Usage[]; lastUpdatedDate?: string };
}

/** Dagens gräns i sekunder. 0 = spärrad, null = obegränsat. */
export function todayLimit(pt: Playtime | null | undefined): { sec: number | null; once: boolean } {
  const limits = pt?.limitSettings?.limits ?? [];
  if (!limits.length) return { sec: null, once: false };
  const pick = limits.find((l) => l.recurrence?.toUpperCase() === 'ONCE') ?? limits.find((l) => l.recurrence?.toUpperCase() === 'DAILY') ?? limits[0];
  return { sec: parsePt(pick.duration), once: pick.recurrence?.toUpperCase() === 'ONCE' };
}

/** Spelat i dag (i barnets tidszon), sekunder. */
export function usedToday(pt: Playtime | null | undefined, now = Date.now()): number {
  const list = pt?.history?.usages ?? [];
  if (!list.length) return 0;
  const off = (pt?.timezone?.utcOffsetInMinutes ?? 0) * 60_000;
  const day = (t: number) => new Date(t + off).toISOString().slice(0, 10);
  const today = day(now);
  const hit = list.find((u) => {
    const t = Date.parse(u.dateTimeRange?.start ?? '');
    return Number.isFinite(t) && day(t) === today;
  });
  if (hit) return parsePt(hit.duration);
  // Ingen rad som börjar i dag: då har barnet inte spelat i dag.
  return 0;
}

export interface Child {
  memberId: string;
  accountId: string;
  namn: string;
  bild?: string;
  online: boolean;
  spelar: { titel: string; plattform: string } | null;
  senast?: string;
  /** Dagens gräns i minuter; null = obegränsat, 0 = spärrad. */
  gransMin: number | null;
  /** Gränsen är ändrad bara för i dag. */
  idag: boolean;
  anvMin: number;
  /** Kvar i dag; null när obegränsat. */
  kvarMin: number | null;
  slutAtgard?: string;
  /** Speltiden gick inte att läsa (då visas inga siffror). */
  fel?: string;
}

/** Ny gräns i dag efter +/- minuter, i hela kvartar. Aldrig under en kvart (noll återställer schemat hos Sony). */
export function nextLimit(currentSec: number | null, deltaMin: number): number {
  const base = currentSec ?? 0;
  return Math.max(QUANTUM, quantize(base + deltaMin * 60));
}
