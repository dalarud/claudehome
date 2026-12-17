// Bilen från panelen. Anropen går via panelens egen server
// (netlify/edge-functions/kia.ts på /kia), som håller Kia-inloggningen.

import type { KiaVehicle } from './devices';

export interface KiaServerStatus {
  configured: boolean;
  email: string | null;
  vehicles: number;
  error: string;
}

export class KiaError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

export class KiaClient {
  constructor(private fetchImpl: typeof fetch = (...a) => fetch(...a), private base = '/kia') {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(this.base + path, { cache: 'no-store', ...init, headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    } catch {
      throw new KiaError('Ingen kontakt med panelens server.');
    }
    const text = await res.text();
    let data: unknown = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new KiaError('Ingen Kia-koppling på den här servern.', 404);
    }
    if (!res.ok) throw new KiaError((data as { error?: string }).error ?? `Kia svarade ${res.status}.`, res.status);
    return data as T;
  }

  status(): Promise<KiaServerStatus> {
    return this.call('/status');
  }
  login(email: string, password: string, pin: string): Promise<{ ok: boolean; vehicles: { id: string; name: string; model: string }[] }> {
    return this.call('/login', { method: 'POST', body: JSON.stringify({ email, password, pin }) });
  }
  logout(): Promise<{ ok: boolean }> {
    return this.call('/login', { method: 'DELETE' });
  }
  vehicles(fresh = false): Promise<{ vehicles: KiaVehicle[]; at: number; error?: string }> {
    return this.call(fresh ? '/vehicles?fresh=1' : '/vehicles');
  }
  command(id: string, action: string, value?: boolean, opts?: object): Promise<{ ok: boolean; wait?: number }> {
    return this.call('/command', { method: 'POST', body: JSON.stringify({ id, action, value, opts }) });
  }
}
