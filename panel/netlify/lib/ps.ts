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
  nextDateTimeRange?: { start?: string; end?: string };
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

/**
 * Dagens gräns i sekunder. 0 = spärrad, null = obegränsat.
 * En ändring bara för i dag (ONCE) går först. Annars raden i veckoschemat vars
 * tidsintervall täcker just nu (Sony skickar en rad per veckodag), sedan DAILY.
 */
export function todayLimit(pt: Playtime | null | undefined, now = Date.now()): { sec: number | null; once: boolean } {
  const limits = pt?.limitSettings?.limits ?? [];
  if (!limits.length) return { sec: null, once: false };
  const rec = (l: Limit) => l.recurrence?.toUpperCase();
  const covers = (l: Limit) => {
    const a = Date.parse(l.nextDateTimeRange?.start ?? ''), b = Date.parse(l.nextDateTimeRange?.end ?? '');
    return Number.isFinite(a) && Number.isFinite(b) && a <= now && now <= b;
  };
  const pick = limits.find((l) => rec(l) === 'ONCE') ?? limits.find((l) => rec(l) !== 'ONCE' && covers(l)) ?? limits.find((l) => rec(l) === 'DAILY') ?? limits[0];
  return { sec: parsePt(pick.duration), once: rec(pick) === 'ONCE' };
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
  /** Samma sak i sekunder, så exakt som Sony räknar. */
  anvSek?: number;
  kvarSek?: number | null;
  /** När Sony senast räknade speltiden (ms). Medan barnet spelar räknar panelen ned därifrån. */
  uppdaterad?: number;
  /** När servern såg att barnet började spela (ms), om den har sett det. */
  sedan?: number;
  slutAtgard?: string;
  /** Speltiden gick inte att läsa (då visas inga siffror). */
  fel?: string;
}

/**
 * Hur Sony tolkar updateTodaysPlaytimeLimit: som en ändring som läggs till (delta) eller som
 * dagens nya gräns (absolut). Fältet heter playtimeDurationChange och familjen såg +1 h bli
 * +2 h när panelen skickade den nya gränsen, så standard är delta. Panelen läser alltid
 * tillbaka efter en ändring och lär sig rätt sätt om Sony gör på det andra.
 */
export type SonySatt = 'delta' | 'absolut';

/** Vad som ska skickas för att gå från `fore` till `mal` sekunder. Noll återställer veckoschemat. */
export function sonyVarde(satt: SonySatt, fore: number | null, mal: number): string {
  if (satt === 'absolut' || fore === null) return mal ? formatPt(mal) : 'PT0M';
  const d = mal - fore;
  return d ? formatPt(d) : 'PT0M';
}

/**
 * Tolka det Sony visar efter en ändring. `ok` när dagens gräns blev målet. Annars
 * `annatSatt` när resultatet passar det andra sättet (då har vi lärt oss något).
 */
export function tolkaSvar(satt: SonySatt, fore: number | null, mal: number, efter: number | null): { ok: boolean; annatSatt: boolean } {
  if (efter === mal) return { ok: true, annatSatt: false };
  if (efter === null || fore === null) return { ok: false, annatSatt: false };
  // Skickade delta men Sony satte gränsen till deltat: absolut.
  if (satt === 'delta' && efter === mal - fore) return { ok: false, annatSatt: true };
  // Skickade målet men Sony lade till det: delta.
  if (satt === 'absolut' && efter === fore + mal) return { ok: false, annatSatt: true };
  return { ok: false, annatSatt: false };
}

/** Minsta gräns panelen sätter (noll återställer schemat hos Sony). */
export const MIN_LIMIT = 5 * 60;

/**
 * Ny gräns i dag efter +/- minuter, i hela minuter (eller i `steg` minuter när panelen
 * har sett att Sony avrundar). Aldrig under fem minuter eller ett steg.
 */
export function nextLimit(currentSec: number | null, deltaMin: number, steg = 1): number {
  const base = currentSec ?? 0;
  const q = Math.max(60, Math.round(steg) * 60);
  return Math.max(MIN_LIMIT, q, Math.round((base + deltaMin * 60) / q) * q);
}

/** Visar Sony en gräns som är målet avrundat till hela kvartar (på något av sätten)? */
export function avrundatTillKvart(fore: number | null, mal: number, efter: number | null): boolean {
  if (efter === null || efter === mal || efter % QUANTUM) return false;
  if (efter === quantize(mal) && efter !== fore) return true;
  return fore !== null && efter !== fore && efter === fore + quantize(mal - fore);
}

/** Varning till telefonerna när så här mycket speltid är kvar. */
export const VARNA_SEK = 5 * 60;

/**
 * Hur mycket ett barn som spelar har kvar just nu, och när servern ska titta igen.
 * Sony räknar om speltiden då och då (`uppdaterad`). Tid som spelats sedan dess, eller
 * sedan barnet började spela (`sedan`, det som kom sist), är inte med i Sonys siffra.
 */
export function vaktLage(o: { now: number; limSek: number | null; anvSek: number; uppdaterad?: number; sedan: number | null }): { kvar: number | null; varna: boolean; om: number } {
  const IDLE = 5 * 60_000;
  if (o.limSek === null || o.limSek === 0) return { kvar: null, varna: false, om: IDLE };
  const fran = Math.max(o.uppdaterad ?? 0, o.sedan ?? 0) || o.now;
  const kvar = Math.max(0, o.limSek - o.anvSek - Math.max(0, o.now - fran) / 1000);
  // En halv minuts marginal, så att varningen inte missas för att servern vaknade lite tidigt.
  const varna = kvar > 0 && kvar <= VARNA_SEK + 30;
  const tillVarning = (kvar - VARNA_SEK) * 1000;
  const om = varna || kvar === 0 ? 3 * 60_000 : Math.min(3 * 60_000, Math.max(60_000, tillVarning));
  return { kvar: Math.round(kvar), varna, om };
}

/** Datum i Stockholm (en varning per barn, dag och gräns). */
export const dagSthlm = (t: number) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });
