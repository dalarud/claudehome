// Spotify Connect från panelen. Anropen går via panelens egen server
// (netlify/edge-functions/spotify.ts på /spotify), som håller inloggningen.
// Spotify styr högtalare som syns i Spotify Connect: Nest-högtalaren (Cast),
// tv:n, telefonerna. Cast-högtalare syns bara en stund efter att de använts.

export interface SpotifyStatus {
  configured: boolean;
  connected: boolean;
  redirect: string;
  user: string;
}

export interface SpotifyDevice {
  id: string;
  name: string;
  type: string;
  active: boolean;
  volume: number | null;
}

export interface SpotifyNow {
  playing: boolean;
  track: string;
  artist: string;
  album: string;
  image: string;
  progressMs: number;
  durationMs: number;
  device: SpotifyDevice | null;
  shuffle: boolean;
  context: string;
}

export interface SpotifyPlaylist {
  uri: string;
  name: string;
  image: string;
  owner: string;
}

export class SpotifyError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

interface RawDevice { id: string | null; name: string; type: string; is_active: boolean; volume_percent: number | null; is_restricted?: boolean }
interface RawImage { url: string; width?: number | null }

const dev = (d: RawDevice): SpotifyDevice => ({ id: d.id ?? '', name: d.name, type: d.type, active: d.is_active, volume: d.volume_percent });
const smallest = (imgs?: RawImage[]) => (imgs?.length ? [...imgs].sort((a, b) => (a.width ?? 0) - (b.width ?? 0)).find((i) => (i.width ?? 300) >= 200)?.url ?? imgs[0].url : '');

export class SpotifyClient {
  constructor(private fetchImpl: typeof fetch = (...a) => fetch(...a), private base = '/spotify') {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T | null> {
    let res: Response;
    try {
      res = await this.fetchImpl(this.base + path, { cache: 'no-store', ...init, headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    } catch {
      throw new SpotifyError('Ingen kontakt med panelens server.');
    }
    if (res.status === 204) return null;
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new SpotifyError('Ingen Spotify-koppling på den här servern.', 404);
    }
    if (!res.ok) {
      const e = data as { error?: string | { message?: string; reason?: string } };
      const reason = typeof e?.error === 'object' ? e.error.reason : '';
      const msg = typeof e?.error === 'string' ? e.error : e?.error?.message;
      if (reason === 'NO_ACTIVE_DEVICE') throw new SpotifyError('Ingen högtalare är vald. Välj en högtalare först.', res.status);
      if (reason === 'PREMIUM_REQUIRED') throw new SpotifyError('Det här kräver Spotify Premium.', res.status);
      throw new SpotifyError(msg || `Spotify svarade ${res.status}.`, res.status);
    }
    return data as T;
  }

  async status(): Promise<SpotifyStatus> {
    return (await this.call<SpotifyStatus>('/status'))!;
  }

  async setClientId(clientId: string): Promise<void> {
    await this.call('/config', { method: 'POST', body: JSON.stringify({ clientId }) });
  }

  async logout(): Promise<void> {
    await this.call('/login', { method: 'DELETE' });
  }

  loginUrl(): string {
    return this.base + '/login';
  }

  async now(): Promise<SpotifyNow | null> {
    type Raw = {
      is_playing: boolean; progress_ms: number | null; shuffle_state: boolean; device: RawDevice;
      context: { uri: string } | null;
      item: { name: string; duration_ms: number; artists?: { name: string }[]; album?: { name: string; images?: RawImage[] }; show?: { name: string; images?: RawImage[] }; images?: RawImage[] } | null;
    };
    const r = await this.call<Raw>('/api/me/player?additional_types=episode');
    if (!r) return null;
    const it = r.item;
    return {
      playing: r.is_playing,
      track: it?.name ?? '',
      artist: it?.artists?.map((a) => a.name).join(', ') ?? it?.show?.name ?? '',
      album: it?.album?.name ?? '',
      image: smallest(it?.album?.images ?? it?.images ?? it?.show?.images),
      progressMs: r.progress_ms ?? 0,
      durationMs: it?.duration_ms ?? 0,
      device: r.device ? dev(r.device) : null,
      shuffle: r.shuffle_state,
      context: r.context?.uri ?? '',
    };
  }

  async devices(): Promise<SpotifyDevice[]> {
    const r = await this.call<{ devices: RawDevice[] }>('/api/me/player/devices');
    return (r?.devices ?? []).filter((d) => d.id && !d.is_restricted).map(dev);
  }

  async playlists(): Promise<SpotifyPlaylist[]> {
    type P = { uri: string; name: string; images?: RawImage[] | null; owner?: { display_name?: string } };
    const r = await this.call<{ items: (P | null)[] }>('/api/me/playlists?limit=30');
    return (r?.items ?? []).filter((p): p is P => !!p).map((p) => ({ uri: p.uri, name: p.name, image: smallest(p.images ?? undefined), owner: p.owner?.display_name ?? '' }));
  }

  async play(opts: { deviceId?: string; context?: string } = {}): Promise<void> {
    const q = opts.deviceId ? `?device_id=${encodeURIComponent(opts.deviceId)}` : '';
    await this.call('/api/me/player/play' + q, { method: 'PUT', body: opts.context ? JSON.stringify({ context_uri: opts.context }) : undefined });
  }

  async pause(): Promise<void> {
    await this.call('/api/me/player/pause', { method: 'PUT' });
  }

  async next(): Promise<void> {
    await this.call('/api/me/player/next', { method: 'POST' });
  }

  async previous(): Promise<void> {
    await this.call('/api/me/player/previous', { method: 'POST' });
  }

  async volume(pct: number): Promise<void> {
    await this.call(`/api/me/player/volume?volume_percent=${Math.max(0, Math.min(100, Math.round(pct)))}`, { method: 'PUT' });
  }

  async transfer(deviceId: string, play = true): Promise<void> {
    await this.call('/api/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [deviceId], play }) });
  }
}
