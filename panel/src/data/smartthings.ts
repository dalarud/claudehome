// SmartThings från panelen.
//
// Anropen går via panelens egen server (netlify/edge-functions/st.ts på /st),
// som håller inloggningen till SmartThings och ligger bakom panelens kodspärr.
// Plattan har alltså ingen SmartThings-token själv.
//
// Två sätt att logga in (görs under Inställningar):
//  - Personlig token (PAT) från account.smartthings.com/tokens. Enkelt, men
//    Samsung låter en ny token bara gälla i 24 timmar.
//  - "Logga in med SmartThings" (OAuth). Kräver en egen SmartThings-app
//    (ST_CLIENT_ID och ST_CLIENT_SECRET hos Netlify). Förnyas automatiskt.

import type { StCommand, StDevice, StStatus } from './devices';

export interface StServerStatus {
  configured: boolean;
  kind: 'pat' | 'oauth' | null;
  oauth: boolean;
  expires: number | null;
}

export class SmartThingsError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

export function stFriendly(err: unknown): string {
  if (err instanceof SmartThingsError) {
    if (err.status === 401) return 'SmartThings svarar inte panelen. Sedan 15 december kräver Samsung en betald plan för det, annars har inloggningen gått ut.';
    if (err.status === 403) return 'SmartThings nekade. Sedan 15 december kräver Samsung en betald plan; annars saknar token behörighet.';
    if (err.status === 404) return 'Panelens SmartThings-koppling finns inte här (fungerar på den publicerade panelen).';
    if (err.status === 409 || err.status === 422) return 'Maskinen tog inte emot kommandot. Är fjärrstyrning påslagen på den?';
    if (err.status === 429) return 'För många anrop till SmartThings just nu.';
    return err.message;
  }
  return 'Ingen kontakt med SmartThings.';
}

export class SmartThingsClient {
  constructor(private fetchImpl: typeof fetch = (...a) => fetch(...a), private base = '/st') {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(this.base + path, { cache: 'no-store', ...init, headers: { accept: 'application/json', ...(init.headers ?? {}) } });
    } catch {
      throw new SmartThingsError('Ingen kontakt med SmartThings.');
    }
    const text = await res.text();
    let data: unknown = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      // Vites utvecklingsserver svarar med index.html: ingen server här.
      throw new SmartThingsError('Ingen SmartThings-koppling på den här servern.', 404);
    }
    if (!res.ok) throw new SmartThingsError((data as { error?: string }).error ?? `SmartThings svarade ${res.status}.`, res.status);
    return data as T;
  }

  status(): Promise<StServerStatus> {
    return this.call<StServerStatus>('/status');
  }

  saveToken(token: string): Promise<{ ok: boolean; devices: number }> {
    return this.call('/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
  }

  /** Skapa en egen OAuth-app i SmartThings (med den sparade token) så att inloggningen kan förnyas. */
  async setupOAuth(): Promise<void> {
    await this.call('/oauth/setup', { method: 'POST' });
  }

  async saveClient(id: string, secret: string): Promise<void> {
    await this.call('/oauth/client', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, secret }) });
  }

  async disconnect(): Promise<void> {
    await this.call('/token', { method: 'DELETE' });
  }

  async devices(): Promise<StDevice[]> {
    return (await this.call<{ items?: StDevice[] }>('/api/devices')).items ?? [];
  }

  /** Rummen på en plats. Kräver r:locations (finns med permanent inloggning, inte alltid med personlig token). */
  async rooms(locationId: string): Promise<{ roomId: string; name: string }[]> {
    return (await this.call<{ items?: { roomId: string; name: string }[] }>(`/api/locations/${encodeURIComponent(locationId)}/rooms`)).items ?? [];
  }

  deviceStatus(id: string): Promise<StStatus> {
    return this.call<StStatus>(`/api/devices/${encodeURIComponent(id)}/status`);
  }

  async command(id: string, cmd: StCommand): Promise<void> {
    await this.call(`/api/devices/${encodeURIComponent(id)}/commands`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ commands: [cmd] }),
    });
  }
}
