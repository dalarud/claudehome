// DEFA-laddaren från panelen. Anropen går via panelens egen server
// (netlify/edge-functions/defa.ts på /defa), som håller inloggningen.

import type { DefaConnector } from './devices';

export interface DefaServerStatus {
  configured: boolean;
  phone: string | null;
  pending: boolean;
}

export class DefaError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

export class DefaClient {
  constructor(private fetchImpl: typeof fetch = (...a) => fetch(...a), private base = '/defa') {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(this.base + path, { cache: 'no-store', ...init, headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    } catch {
      throw new DefaError('Ingen kontakt med panelens server.');
    }
    const text = await res.text();
    let data: unknown = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new DefaError('Ingen DEFA-koppling på den här servern.', 404);
    }
    if (!res.ok) throw new DefaError((data as { error?: string }).error ?? `DEFA svarade ${res.status}.`, res.status);
    return data as T;
  }

  status(): Promise<DefaServerStatus> {
    return this.call('/status');
  }

  async sendCode(phone: string): Promise<void> {
    await this.call('/login/start', { method: 'POST', body: JSON.stringify({ phone }) });
  }

  login(code: string): Promise<{ ok: boolean; connectors?: number }> {
    return this.call('/login/finish', { method: 'POST', body: JSON.stringify({ code }) });
  }

  async logout(): Promise<void> {
    await this.call('/login', { method: 'DELETE' });
  }

  async connectors(): Promise<DefaConnector[]> {
    return (await this.call<{ connectors?: DefaConnector[] }>('/chargers')).connectors ?? [];
  }

  async command(id: string, action: string, value?: number | boolean): Promise<void> {
    await this.call('/command', { method: 'POST', body: JSON.stringify({ id, action, value }) });
  }
}
