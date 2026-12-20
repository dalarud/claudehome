// PlayStation Family från panelen och telefonen (via panelens server, /ps).

export interface PsChild {
  memberId: string;
  accountId: string;
  namn: string;
  bild?: string;
  online: boolean;
  spelar: { titel: string; plattform: string } | null;
  senast?: string;
  /** Dagens gräns i minuter; null = obegränsat, 0 = spärrad. */
  gransMin: number | null;
  idag: boolean;
  anvMin: number;
  kvarMin: number | null;
  /** Samma sak i sekunder, så exakt som Sony räknar. */
  anvSek?: number;
  kvarSek?: number | null;
  /** När Sony senast räknade speltiden (ms). */
  uppdaterad?: number;
  /** När servern såg att barnet började spela (ms). */
  sedan?: number;
  /** Speltiden gick inte att läsa. */
  fel?: string;
}

export interface PsLogg {
  id: string;
  at: number;
  text: string;
  vem: string;
  memberId: string;
  accountId: string;
  fore: number | null;
  efter: number;
  angra: number | null;
}

type F = (u: string, i?: RequestInit) => Promise<Response>;

export class PsClient {
  constructor(private f: F = (u, i) => fetch(u, i)) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.f(path, { cache: 'no-store', ...init, headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    const d = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(d.error ?? `Servern svarade ${res.status}.`);
    return d;
  }
  status(): Promise<{ configured: boolean; refreshExp: number | null; expired: boolean }> {
    return this.call('/ps/status');
  }
  login(npsso: string): Promise<{ ok: boolean; barn: string[] }> {
    return this.call('/ps/nyckel', { method: 'PUT', body: JSON.stringify({ npsso }) });
  }
  logout(): Promise<{ ok: boolean }> {
    return this.call('/ps/nyckel', { method: 'DELETE' });
  }
  /** `fresh`: hämta från Sony nu. `snabb`: det sparade läget direkt, hur gammalt det än är. */
  children(fresh = false, snabb = false): Promise<{ barn: PsChild[]; at: number; steg?: number }> {
    return this.call(`/ps/barn${fresh ? '?farsk' : snabb ? '?snabb' : ''}`);
  }
  /** Ge (+) eller ta (−) tid i dag, i minuter. `ok` = Sony visar den nya gränsen; `barn` = läget efteråt. */
  change(c: PsChild, minuter: number, vem: string): Promise<{ ok: boolean; entry: PsLogg; barn?: PsChild; steg?: number }> {
    return this.call('/ps/tid', { method: 'POST', body: JSON.stringify({ memberId: c.memberId, accountId: c.accountId, minuter, vem }) });
  }
  /** Ångra: sätt tillbaka dagens gräns (null = tillbaka till veckoschemat). */
  restore(memberId: string, accountId: string, satt: number | null, vem: string): Promise<{ ok: boolean; entry: PsLogg; barn?: PsChild; steg?: number }> {
    return this.call('/ps/tid', { method: 'POST', body: JSON.stringify({ memberId, accountId, satt, vem }) });
  }
  /** Push till telefonerna när fem minuter är kvar (på som standard). */
  varna(pa?: boolean): Promise<{ pa: boolean }> {
    return pa === undefined ? this.call('/ps/varna') : this.call('/ps/varna', { method: 'PUT', body: JSON.stringify({ pa }) });
  }
  log(after: number): Promise<{ logg: PsLogg[] }> {
    return this.call(`/ps/logg?efter=${after}`);
  }
}

/** "1 h 30 min", "45 min". */
export function psMin(m: number): string {
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** Dagens gräns efter +/- minuter, som servern räknar: hela minuter (eller `steg`), minst fem minuter. */
export function psNext(gransMin: number | null, deltaMin: number, steg = 1): number {
  const q = Math.max(1, Math.round(steg));
  return Math.max(5, q, Math.round(((gransMin ?? 0) + deltaMin) / q) * q);
}

/**
 * Sekunder kvar just nu. Sony räknar om speltiden då och då (`uppdaterad`); medan barnet
 * spelar går tiden sedan dess också åt. Är Sonys siffra gammal räknas från när panelen
 * hämtade den (`hamtad`), så att nedräkningen aldrig drar av tid som inte spelats. Är
 * själva hämtningen äldre än fem minuter vet vi inte om barnet spelar kvar: ingen nedräkning.
 */
export function kvarNu(c: { kvarSek?: number | null; kvarMin: number | null; uppdaterad?: number; sedan?: number; spelar: unknown }, now: number, hamtad: number): number | null {
  const kvar = c.kvarSek ?? (c.kvarMin === null ? null : c.kvarMin * 60);
  if (kvar === null) return null;
  if (!c.spelar || now - hamtad > 5 * 60_000) return Math.max(0, kvar);
  // Det som hänt sist av Sonys omräkning och att barnet började spela (enligt servern).
  const upp = c.uppdaterad && hamtad - c.uppdaterad <= 20 * 60_000 && c.uppdaterad <= now ? c.uppdaterad : 0;
  const sedan = c.sedan && c.sedan <= now ? c.sedan : 0;
  const fran = Math.max(upp, sedan) || hamtad;
  return Math.max(0, Math.round(kvar - Math.max(0, now - fran) / 1000));
}

/**
 * "1 h 5 min", "23 min", "7 min 05 s", "45 s". Sekunder visas under tio minuter, och
 * alltid med `sekunder` (medan barnet spelar och tiden räknas ned).
 */
export function kvarText(sek: number, sekunder = sek < 600): string {
  const s = Math.max(0, Math.round(sek));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const ss = sekunder ? ` ${String(r).padStart(2, '0')} s` : '';
  if (h) return `${h} h${m || sekunder ? ` ${m} min` : ''}${ss}`;
  if (m) return `${m} min${sekunder ? ss : ''}`;
  return `${r} s`;
}
