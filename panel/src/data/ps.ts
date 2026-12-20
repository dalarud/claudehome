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
  children(fresh = false, snabb = false): Promise<{ barn: PsChild[]; at: number }> {
    return this.call(`/ps/barn${fresh ? '?farsk' : snabb ? '?snabb' : ''}`);
  }
  /** Ge (+) eller ta (−) tid i dag, i kvartar. `ok` = Sony visar den nya gränsen; `barn` = läget efteråt. */
  change(c: PsChild, minuter: number, vem: string): Promise<{ ok: boolean; entry: PsLogg; barn?: PsChild }> {
    return this.call('/ps/tid', { method: 'POST', body: JSON.stringify({ memberId: c.memberId, accountId: c.accountId, minuter, vem }) });
  }
  /** Ångra: sätt tillbaka dagens gräns (null = tillbaka till veckoschemat). */
  restore(memberId: string, accountId: string, satt: number | null, vem: string): Promise<{ ok: boolean; entry: PsLogg; barn?: PsChild }> {
    return this.call('/ps/tid', { method: 'POST', body: JSON.stringify({ memberId, accountId, satt, vem }) });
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

/** Dagens gräns efter +/- minuter, som servern räknar (hela kvartar, minst en kvart). */
export function psNext(gransMin: number | null, deltaMin: number): number {
  return Math.max(15, Math.round(((gransMin ?? 0) + deltaMin) / 15) * 15);
}
