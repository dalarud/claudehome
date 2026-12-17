// Familjens platser från panelen. Positionerna kommer från var och ens iPhone
// (en automation i Genvägar) via panelens server (netlify/edge-functions/plats.ts).
// Hemma eller borta kan också komma från SmartThings-appens närvaro.

export interface PlatsPos {
  lat: number;
  lon: number;
  acc: number | null;
  batt: number | null;
  event: string;
  at: number;
}

export interface PlatsPerson {
  id: string;
  name: string;
  color: string;
  stId: string | null;
  pos: PlatsPos | null;
  /** Bara när personen hämtas en och en: adressen telefonen skickar till. */
  url?: string;
}

export class PlatsError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

export class PlatsClient {
  constructor(private fetchImpl: typeof fetch = (...a) => fetch(...a), private base = '/plats') {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(this.base + path, { cache: 'no-store', ...init, headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    } catch {
      throw new PlatsError('Ingen kontakt med panelens server.');
    }
    const text = await res.text();
    let data: unknown = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new PlatsError('Platser finns bara på den publicerade panelen.', 404);
    }
    if (!res.ok) throw new PlatsError((data as { error?: string }).error ?? `Servern svarade ${res.status}.`, res.status);
    return data as T;
  }

  setHome(lat: number, lon: number): Promise<unknown> {
    return this.call('/hem', { method: 'PUT', body: JSON.stringify({ lat, lon }) });
  }
  async people(): Promise<PlatsPerson[]> {
    return (await this.call<{ people: PlatsPerson[] }>('')).people;
  }
  add(name: string, color: string): Promise<PlatsPerson> {
    return this.call('/personer', { method: 'POST', body: JSON.stringify({ name, color }) });
  }
  get(id: string): Promise<PlatsPerson> {
    return this.call(`/personer/${id}`);
  }
  patch(id: string, patch: { name?: string; color?: string; stId?: string | null; newToken?: boolean }): Promise<PlatsPerson> {
    return this.call(`/personer/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
  }
  remove(id: string): Promise<{ ok: boolean }> {
    return this.call(`/personer/${id}`, { method: 'DELETE' });
  }
  forget(id: string): Promise<{ ok: boolean }> {
    return this.call(`/personer/${id}/position`, { method: 'DELETE' });
  }
}

/** Avstånd i meter mellan två punkter. */
export function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371e3;
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLon = r(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Inom så här många meter från hemmet räknas man som hemma. */
export const HOME_RADIUS = 150;

export function distText(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m bort`;
  const km = m / 1000;
  return `${(km < 10 ? Math.round(km * 10) / 10 : Math.round(km)).toString().replace('.', ',')} km bort`;
}

export function ageText(at: number, now: number): string {
  const min = Math.max(0, Math.round((now - at) / 60_000));
  if (min < 2) return 'nyss';
  if (min < 60) return `för ${min} min sedan`;
  const h = Math.round(min / 60);
  if (h < 24) return `för ${h} h sedan`;
  const d = Math.round(h / 24);
  return `för ${d} ${d === 1 ? 'dag' : 'dagar'} sedan`;
}

export type Where = 'hemma' | 'borta' | 'okant';

/**
 * Var är personen? SmartThings-närvaro väger tyngst (den säger hemma/borta
 * direkt), annars positionen om den är färsk nog (12 h).
 */
export function whereIs(o: { pos: PlatsPos | null; present: boolean | null; home: { lat: number; lon: number }; now: number }): { where: Where; dist: number | null; text: string } {
  const fresh = o.pos && o.now - o.pos.at < 12 * 3600_000 ? o.pos : null;
  const dist = o.pos ? distanceM(o.pos, o.home) : null;
  if (o.present === true) return { where: 'hemma', dist, text: 'Hemma' };
  if (o.present === false) return { where: 'borta', dist, text: dist !== null && dist >= HOME_RADIUS ? `Borta · ${distText(dist)}` : 'Borta' };
  if (fresh && dist !== null) return dist < HOME_RADIUS ? { where: 'hemma', dist, text: 'Hemma' } : { where: 'borta', dist, text: `Borta · ${distText(dist)}` };
  if (o.pos && dist !== null) return { where: 'okant', dist, text: dist < HOME_RADIUS ? 'Senast hemma' : `Senast ${distText(dist)}` };
  return { where: 'okant', dist: null, text: 'Delar inte sin plats än' };
}

export const PERSON_COLORS = ['#d97757', '#6f9fc8', '#7fa98a', '#c9a76b', '#b08cc8', '#c88c9e'];
