// Svensk formatering. Minustecken är U+2212 som i designen.

const DAYS_SHORT = ['Sön', 'Mån', 'Tis', 'Ons', 'Tor', 'Fre', 'Lör'];
const DAYS = ['Söndag', 'Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag'];
const MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];

export const pad = (n: number) => String(n).padStart(2, '0');

export function clock(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function shortDate(d: Date): string {
  return `${DAYS_SHORT[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
}

export function longDate(d: Date): string {
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function monthName(d: Date): string {
  return MONTHS[d.getMonth()];
}

export function num(x: number, decimals = 0): string {
  return x.toFixed(decimals).replace('.', ',').replace('-', '−');
}

/** Lugna tal: avrundat till halva grader. 21,04 → "21°", 20,4 → "20,5°", null → "–" */
export function deg(x: number | null | undefined, decimals?: number): string {
  if (x === null || x === undefined || Number.isNaN(x)) return '–';
  if (decimals !== undefined) return num(x, decimals) + '°';
  const h = Math.round(x * 2) / 2;
  return num(h, Number.isInteger(h) ? 0 : 1) + '°';
}

export function minutesLeft(seconds: number): string {
  const m = Math.max(0, Math.round(seconds / 60));
  return `${m} min`;
}

export function mmss(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

export function parseDuration(v: string | undefined | null): number {
  // "0:12:40" → 760 sekunder
  if (!v) return 0;
  const parts = v.split(':').map(Number);
  if (parts.some(Number.isNaN)) return 0;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}
