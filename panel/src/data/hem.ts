// Telefonerna som brygga (kalender, inköpslista) och väckarklockan, via panelens
// server (/hem). Se netlify/edge-functions/hem.ts.

export interface HemCalEvent {
  date: string;
  time: string;
  end?: string;
  title: string;
  cal?: string;
  people: string[];
}

export interface HemShop {
  id: string;
  name: string;
  done: boolean;
  at: number;
  by?: string;
}

export interface Vackning {
  id: string;
  time: string;
  /** 0 = söndag. Tom = en gång. */
  days: number[];
  on: boolean;
  label: string;
  sound: { kind: 'spotify'; uri: string; name: string } | { kind: 'ton'; ton: string };
  speaker: { id: string; name: string } | null;
  volume: number;
  ramp: boolean;
  preheat: boolean;
  person?: string | null;
  skip?: number | null;
  snooze?: number | null;
  ring?: { at: number; ok: boolean; err?: string; vol: number; step: number; next: number | null } | null;
  /** Nästa väckning (ms), eller null. */
  next: number | null;
}

export type VackningInput = Partial<Omit<Vackning, 'next' | 'ring' | 'snooze' | 'skip'>>;

export interface HemServer {
  now: number;
  kalender: HemCalEvent[];
  handla: HemShop[];
  vack: Vackning[];
  /** v: genvägens version i telefonen (2: kan ta bort händelser). */
  synk: { person: string; at: number; cal: number; shop: number; v?: number }[];
  /** Telefonernas händelser som väntar på att tas bort av genvägen. */
  tabort?: { date: string; time: string; title: string; at: number; person: string }[];
  /** Signerade genvägsfiler uppladdade. */
  filer?: { synka: boolean; handla: boolean; plats?: boolean; skicka?: boolean; dela?: boolean };
}

export class HemError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

export class HemClient {
  constructor(private fetchImpl: typeof fetch = (...a) => fetch(...a), private base = '/hem') {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(this.base + path, { cache: 'no-store', ...init, headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    } catch {
      throw new HemError('Ingen kontakt med panelens server.');
    }
    const text = await res.text();
    let data: unknown = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new HemError('Det här finns bara på den publicerade panelen.', 404);
    }
    if (!res.ok) throw new HemError((data as { error?: string }).error ?? `Servern svarade ${res.status}.`, res.status);
    return data as T;
  }

  get(): Promise<HemServer> {
    return this.call('');
  }
  putEvents(events: { id: string; date: string; time: string; title: string; end?: string; plats?: string; vem?: string[] }[]): Promise<{ ok: boolean }> {
    return this.call('/kalender', { method: 'PUT', body: JSON.stringify({ events }) });
  }
  tabort(date: string, time: string, title: string): Promise<{ ok: boolean; telefoner: { id: string; name: string; v: number }[] }> {
    return this.call('/tabort', { method: 'POST', body: JSON.stringify({ date, time, title }) });
  }
  angraTabort(date: string, time: string, title: string): Promise<{ ok: boolean }> {
    return this.call('/tabort', { method: 'DELETE', body: JSON.stringify({ date, time, title }) });
  }
  putShop(items: { id: string; name: string; done: boolean }[], known: string[]): Promise<{ handla: HemShop[] }> {
    return this.call('/handla', { method: 'PUT', body: JSON.stringify({ items, known }) });
  }
  saveAlarm(v: VackningInput): Promise<{ vack: Vackning }> {
    return this.call('/vack', { method: 'POST', body: JSON.stringify(v) });
  }
  removeAlarm(id: string): Promise<{ ok: boolean }> {
    return this.call(`/vack/${id}`, { method: 'DELETE' });
  }
  stop(id: string, snooze: boolean, paus = false): Promise<{ ok: boolean }> {
    return this.call(`/vack/${id}/stopp`, { method: 'POST', body: JSON.stringify({ snooze, paus }) });
  }
  skip(id: string): Promise<{ vack: Vackning }> {
    return this.call(`/vack/${id}/hoppa`, { method: 'POST' });
  }
  due(id: string): Promise<{ vack: Vackning[] }> {
    return this.call(`/vack/${id}/nu`, { method: 'POST' });
  }
  test(id: string): Promise<{ ok: boolean; panel?: boolean }> {
    return this.call(`/vack/${id}/prova`, { method: 'POST' });
  }
  async uploadShortcut(namn: 'synka' | 'handla' | 'plats' | 'skicka' | 'dela', data: ArrayBuffer): Promise<void> {
    await this.call(`/fil/${namn}`, { method: 'PUT', body: data, headers: {} } as RequestInit);
  }
  shortcut(person: string): Promise<{ name: string; synk: string; handla: string; plats: string; skicka?: string; dela?: string; kalender?: string }> {
    return this.call(`/genvag/${person}`);
  }
}

export const DAYS = ['sön', 'mån', 'tis', 'ons', 'tor', 'fre', 'lör'];

/** "Vardagar", "Varje dag", "Helger", "Engång", "mån, ons". */
export function daysText(days: number[]): string {
  const s = [...days].sort().join(',');
  if (!days.length) return 'En gång';
  if (s === '0,1,2,3,4,5,6') return 'Varje dag';
  if (s === '1,2,3,4,5') return 'Vardagar';
  if (s === '0,6') return 'Helger';
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)).map((d) => DAYS[d]).join(', ');
}

/** "i morgon 06:30", "fredag 06:30", "i dag 21:00". */
export function whenText(ms: number, now: number): string {
  const d = new Date(ms);
  const n = new Date(now);
  const day = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()) / 86400_000);
  const t = d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
  if (day === 0) return `i dag ${t}`;
  if (day === 1) return `i morgon ${t}`;
  return `${d.toLocaleDateString('sv-SE', { weekday: 'long' })} ${t}`;
}
