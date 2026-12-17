// Öppna datakällor som panelen kan läsa direkt från webbläsaren (CORS tillåtet):
// - Spotpris per elområde från elprisetjustnu.se (Nord Pool, kvartspriser, SEK/kWh exkl. moms).
// - Väderprognos från Open-Meteo (ingen nyckel).
// Svaren cachas i localStorage så att panelen fungerar en stund utan internet.

import { hourlyFromQuarters } from '../heat/heatplan';

const CACHE = 'claude-home-cache:';

function cacheGet<T>(key: string, maxAgeMs: number): T | null {
  try {
    const raw = localStorage.getItem(CACHE + key);
    if (!raw) return null;
    const { at, data } = JSON.parse(raw) as { at: number; data: T };
    return Date.now() - at <= maxAgeMs ? data : null;
  } catch {
    return null;
  }
}

function cacheSet(key: string, data: unknown): void {
  try {
    localStorage.setItem(CACHE + key, JSON.stringify({ at: Date.now(), data }));
  } catch {
    /* fullt – strunt i cachen */
  }
}

/** Rensa gamla prisdagar så att lagringen inte växer. */
export function pruneCache(keepDays = 3): void {
  const cutoff = Date.now() - keepDays * 86400_000;
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (!k?.startsWith(CACHE + 'pris:')) continue;
    try {
      if ((JSON.parse(localStorage.getItem(k) ?? '{}') as { at?: number }).at! < cutoff) localStorage.removeItem(k);
    } catch {
      localStorage.removeItem(k);
    }
  }
}

export function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

interface PriceRow {
  SEK_per_kWh: number;
  time_start: string;
}

/**
 * Timpriser (öre/kWh, spot exkl. moms) för ett datum, timme 0–23.
 * Null om priserna inte är publicerade än (morgondagens kommer runt 13:00).
 * Dygn med sommartidsomställning ger 23 eller 25 timmar.
 */
export async function fetchSpotPrices(date: Date, area: string, fetcher: typeof fetch = fetch): Promise<number[] | null> {
  const key = `pris:${area}:${ymd(date)}`;
  const cached = cacheGet<number[]>(key, 7 * 86400_000);
  if (cached) return cached;
  const [y, m, d] = ymd(date).split('-');
  const res = await fetcher(`https://www.elprisetjustnu.se/api/v1/prices/${y}/${m}-${d}_${area}.json`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`elpriset: HTTP ${res.status}`);
  const rows = (await res.json()) as PriceRow[];
  const hourly = pricesFromRows(rows);
  if (hourly.length) cacheSet(key, hourly);
  return hourly.length ? hourly : null;
}

export function pricesFromRows(rows: PriceRow[]): number[] {
  const ore = rows.map((r) => r.SEK_per_kWh * 100);
  // 96 kvartar (eller 92/100 vid tidsomställning) → timmar. Äldre data: 24 timpriser.
  if (rows.length % 4 === 0 && rows.length >= 92) return hourlyFromQuarters(ore).map((p) => Math.round(p * 100) / 100);
  return ore.map((p) => Math.round(p * 100) / 100);
}

export interface Weather {
  now: number | null;
  /** Utetemperatur per timme från midnatt i dag, 48 timmar. */
  hourly: number[];
  /** WMO-väderkod per timme, samma timmar som hourly (saknas i gamla cachade värden). */
  codes?: number[];
  /** WMO-väderkod just nu. */
  code: number | null;
  fetchedAt: number;
}

export async function fetchWeather(lat: number, lon: number, fetcher: typeof fetch = fetch): Promise<Weather> {
  const key = `vader:${lat.toFixed(2)}:${lon.toFixed(2)}`;
  const cached = cacheGet<Weather>(key, 45 * 60_000);
  if (cached?.codes) return cached;
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    '&hourly=temperature_2m,weather_code&current=temperature_2m,weather_code&timezone=Europe%2FStockholm&forecast_days=2';
  const res = await fetcher(url);
  if (!res.ok) throw new Error(`vädret: HTTP ${res.status}`);
  const j = (await res.json()) as {
    current?: { temperature_2m?: number; weather_code?: number };
    hourly?: { temperature_2m?: number[]; weather_code?: number[] };
  };
  const w: Weather = {
    now: j.current?.temperature_2m ?? null,
    hourly: j.hourly?.temperature_2m ?? [],
    codes: j.hourly?.weather_code ?? [],
    code: j.current?.weather_code ?? null,
    fetchedAt: Date.now(),
  };
  cacheSet(key, w);
  return w;
}

/** Senast cachade väder, även om det är gammalt (för start utan nät). */
export function staleWeather(lat: number, lon: number): Weather | null {
  return cacheGet<Weather>(`vader:${lat.toFixed(2)}:${lon.toFixed(2)}`, 7 * 86400_000);
}

export function weatherWord(code: number | null): string {
  if (code === null) return '';
  if (code === 0) return 'klart';
  if (code <= 2) return 'lätt molnigt';
  if (code === 3) return 'mulet';
  if (code <= 48) return 'dimma';
  if (code <= 57) return 'duggregn';
  if (code <= 67) return 'regn';
  if (code <= 77) return 'snö';
  if (code <= 82) return 'regnskurar';
  if (code <= 86) return 'snöbyar';
  return 'åska';
}
