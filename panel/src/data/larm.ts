// Larmet via panelens server (/larm): läget som iPad och telefoner delar, händelser med bild
// och notiser till telefonerna. Se netlify/edge-functions/larm.ts.

import type { AlarmMode } from './model';

export interface LarmEvent {
  id: string;
  at: number;
  /** rorelse | larm | avstangt | info */
  kind: string;
  text: string;
  image: boolean;
  decided?: string;
}

export interface LarmServer {
  mode: AlarmMode;
  since: number;
  by: string;
  siren: boolean;
  codeSet: boolean;
  events: LarmEvent[];
  vapidKey: string;
  phones: string[];
  telefoner?: { name: string; person: string | null; at: number }[];
}

export class LarmError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

export class LarmClient {
  constructor(private fetchImpl: typeof fetch = (...a) => fetch(...a), private base = '/larm') {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(this.base + path, { cache: 'no-store', ...init, headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    } catch {
      throw new LarmError('Ingen kontakt med panelens server.');
    }
    const text = await res.text();
    let data: unknown = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new LarmError('Larmservern finns bara på den publicerade panelen.', 404);
    }
    if (!res.ok) throw new LarmError((data as { error?: string }).error ?? `Servern svarade ${res.status}.`, res.status);
    return data as T;
  }

  get(): Promise<LarmServer> {
    return this.call('');
  }
  setMode(mode: AlarmMode, code: string, by: string): Promise<{ ok: boolean }> {
    return this.call('/lage', { method: 'POST', body: JSON.stringify({ mode, code, by }) });
  }
  setCode(hash: string, old = ''): Promise<{ ok: boolean }> {
    return this.call('/kod', { method: 'POST', body: JSON.stringify({ hash, old }) });
  }
  event(kind: string, text: string, image?: string): Promise<{ id: string; sent: number }> {
    return this.call('/handelse', { method: 'POST', body: JSON.stringify({ kind, text, image }) });
  }
  decide(id: string, beslut: 'ok' | 'siren', namn: string, code = ''): Promise<{ ok: boolean }> {
    return this.call('/beslut', { method: 'POST', body: JSON.stringify({ id, beslut, namn, code }) });
  }
  sirenDone(): Promise<{ ok: boolean }> {
    return this.call('/sirenen-klar', { method: 'POST' });
  }
  subscribe(sub: PushSubscriptionJSON, namn: string, person?: string): Promise<{ ok: boolean; test: number }> {
    return this.call('/prenumerera', { method: 'POST', body: JSON.stringify({ sub, namn, person }) });
  }
  find(person: string, fran: string): Promise<{ ok: boolean; sent: number }> {
    return this.call('/hitta', { method: 'POST', body: JSON.stringify({ person, fran }) });
  }
  unsubscribe(endpoint: string): Promise<{ ok: boolean }> {
    return this.call('/prenumerera', { method: 'DELETE', body: JSON.stringify({ endpoint }) });
  }
  notify(title: string, body: string): Promise<{ ok: boolean; sent: number }> {
    return this.call('/notis', { method: 'POST', body: JSON.stringify({ title, body }) });
  }
  imageUrl(id: string): string {
    return `${this.base}/bild/${id}`;
  }
}
