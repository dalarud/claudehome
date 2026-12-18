// Spotify Connect från panelen. Anropen går via panelens egen server
// (netlify/edge-functions/spotify.ts på /spotify), som håller inloggningen.
// Spotify styr högtalare som syns i Spotify Connect: Nest-högtalaren (Cast),
// tv:n, telefonerna. Cast-högtalare syns bara en stund efter att de använts.

export interface SpotifyStatus {
  configured: boolean;
  connected: boolean;
  redirect: string;
  user: string;
  /** Inloggningen saknar behörigheter som kom till senare (spara, spellistor). */
  relogin?: boolean;
}

export interface SpotifyDevice {
  id: string;
  name: string;
  type: string;
  active: boolean;
  volume: number | null;
  /** Telefoner och vissa högtalare tillåter inte volym utifrån. */
  supportsVolume?: boolean;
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
  /** Låtens uri (spotify:track:…), tom för poddar. */
  uri?: string;
  albumUri?: string;
  artistId?: string;
}

export interface SpotifyTrack {
  uri: string;
  name: string;
  artist: string;
  artistId: string;
  album: string;
  albumUri: string;
  image: string;
  durationMs: number;
}

export interface SpotifyAlbum {
  uri: string;
  id: string;
  name: string;
  artist: string;
  image: string;
  year: string;
  /** Utgivningsdatum (ÅÅÅÅ, ÅÅÅÅ-MM eller ÅÅÅÅ-MM-DD), för att sortera nytt först. */
  date: string;
  /** album, single eller compilation */
  type: string;
}

export interface SpotifyArtist {
  uri: string;
  id: string;
  name: string;
  image: string;
}

export interface SpotifySearch {
  tracks: SpotifyTrack[];
  artists: SpotifyArtist[];
  albums: SpotifyAlbum[];
  playlists: SpotifyPlaylist[];
}

/** Ett ställe att spela från: lista, album, artist eller Gillade låtar. */
export interface SpotifyCollection {
  uri: string;
  name: string;
  sub: string;
  image: string;
  tracks: SpotifyTrack[];
  /** Kan spelas som sammanhang (uri + offset). Gillade låtar spelas som lista av uris. */
  playable: boolean;
  /** Egen spellista: går att lägga till låtar. */
  own?: boolean;
}

export interface SpotifyPlaylist {
  uri: string;
  name: string;
  image: string;
  owner: string;
  id?: string;
  ownerId?: string;
}

export class SpotifyError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

/** 401/403 på att spara eller ändra listor betyder nästan alltid att inloggningen saknar behörigheten. */
function scopeHint(e: unknown): Error {
  if (e instanceof SpotifyError && (e.status === 403 || e.status === 401) && !/Premium/.test(e.message))
    return new SpotifyError('Spotify behöver en ny inloggning för att panelen ska få spara. Tryck Logga in igen.', e.status);
  return e as Error;
}

interface RawDevice { id: string | null; name: string; type: string; is_active: boolean; volume_percent: number | null; is_restricted?: boolean; supports_volume?: boolean }
interface RawImage { url: string; width?: number | null }
interface RawArtist { id: string; uri: string; name: string; images?: RawImage[] }
interface RawAlbum { id: string; uri: string; name: string; images?: RawImage[]; artists?: RawArtist[]; release_date?: string; album_type?: string }
interface RawTrack { uri: string; name: string; duration_ms: number; artists?: RawArtist[]; album?: RawAlbum; is_local?: boolean; type?: string }
interface RawPlaylist { id: string; uri: string; name: string; images?: RawImage[] | null; owner?: { id?: string; display_name?: string } }

const dev = (d: RawDevice): SpotifyDevice => ({ id: d.id ?? '', name: d.name, type: d.type, active: d.is_active, volume: d.volume_percent, supportsVolume: d.supports_volume !== false });
const smallest = (imgs?: RawImage[]) => (imgs?.length ? [...imgs].sort((a, b) => (a.width ?? 0) - (b.width ?? 0)).find((i) => (i.width ?? 300) >= 200)?.url ?? imgs[0].url : '');

export const toTrack = (t: RawTrack, album?: RawAlbum): SpotifyTrack => {
  const al = t.album ?? album;
  return {
    uri: t.uri,
    name: t.name,
    artist: t.artists?.map((a) => a.name).join(', ') ?? '',
    artistId: t.artists?.[0]?.id ?? '',
    album: al?.name ?? '',
    albumUri: al?.uri ?? '',
    image: smallest(al?.images),
    durationMs: t.duration_ms,
  };
};
export const toAlbum = (a: RawAlbum): SpotifyAlbum => ({
  uri: a.uri, id: a.id, name: a.name, artist: a.artists?.map((x) => x.name).join(', ') ?? '', image: smallest(a.images), year: (a.release_date ?? '').slice(0, 4), date: a.release_date ?? '', type: a.album_type ?? 'album',
});
export const toArtist = (a: RawArtist): SpotifyArtist => ({ uri: a.uri, id: a.id, name: a.name, image: smallest(a.images) });
export const toPlaylist = (p: RawPlaylist): SpotifyPlaylist => ({ uri: p.uri, id: p.id, name: p.name, image: smallest(p.images ?? undefined), owner: p.owner?.display_name ?? '', ownerId: p.owner?.id ?? '' });
const idOf = (uri: string) => uri.split(':').pop() ?? '';
const isTrack = (t: RawTrack | null | undefined): t is RawTrack => !!t && !t.is_local && (t.type ?? 'track') === 'track' && t.uri?.startsWith('spotify:track:');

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
      item: { uri?: string; name: string; duration_ms: number; artists?: { id?: string; name: string }[]; album?: { uri?: string; name: string; images?: RawImage[] }; show?: { name: string; images?: RawImage[] }; images?: RawImage[] } | null;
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
      uri: it?.uri?.startsWith('spotify:track:') ? it.uri : '',
      albumUri: it?.album?.uri ?? '',
      artistId: it?.artists?.[0]?.id ?? '',
    };
  }

  async devices(): Promise<SpotifyDevice[]> {
    const r = await this.call<{ devices: RawDevice[] }>('/api/me/player/devices');
    return (r?.devices ?? []).filter((d) => d.id && !d.is_restricted).map(dev);
  }

  async playlists(): Promise<SpotifyPlaylist[]> {
    const r = await this.call<{ items: (RawPlaylist | null)[] }>('/api/me/playlists?limit=50');
    return (r?.items ?? []).filter((p): p is RawPlaylist => !!p).map(toPlaylist);
  }

  /** Inloggad användares id (för att veta vilka spellistor som är egna). */
  async me(): Promise<{ id: string; name: string }> {
    const r = await this.call<{ id: string; display_name?: string }>('/api/me');
    return { id: r?.id ?? '', name: r?.display_name ?? '' };
  }

  /** Sök. Spotify tillåter högst 10 träffar per typ för egna appar. */
  async search(q: string, types: ('track' | 'artist' | 'album' | 'playlist')[] = ['track', 'artist', 'album', 'playlist'], limit = 10): Promise<SpotifySearch> {
    const p = new URLSearchParams({ q, type: types.join(','), limit: String(Math.min(10, limit)), market: 'from_token' });
    type R = { tracks?: { items: (RawTrack | null)[] }; artists?: { items: (RawArtist | null)[] }; albums?: { items: (RawAlbum | null)[] }; playlists?: { items: (RawPlaylist | null)[] } };
    const r = await this.call<R>('/api/search?' + p);
    return {
      tracks: (r?.tracks?.items ?? []).filter(isTrack).map((t) => toTrack(t)),
      artists: (r?.artists?.items ?? []).filter((a): a is RawArtist => !!a).map(toArtist),
      albums: (r?.albums?.items ?? []).filter((a): a is RawAlbum => !!a).map(toAlbum),
      playlists: (r?.playlists?.items ?? []).filter((x): x is RawPlaylist => !!x).map(toPlaylist),
    };
  }

  async topArtists(limit = 12): Promise<SpotifyArtist[]> {
    const r = await this.call<{ items: RawArtist[] }>(`/api/me/top/artists?limit=${limit}&time_range=medium_term`);
    return (r?.items ?? []).map(toArtist);
  }

  async recent(limit = 20): Promise<SpotifyTrack[]> {
    const r = await this.call<{ items: { track: RawTrack }[] }>(`/api/me/player/recently-played?limit=${limit}`);
    const seen = new Set<string>();
    return (r?.items ?? []).map((x) => x.track).filter(isTrack).filter((t) => !seen.has(t.uri) && !!seen.add(t.uri)).map((t) => toTrack(t));
  }

  async artistAlbums(id: string, limit = 20): Promise<SpotifyAlbum[]> {
    const r = await this.call<{ items: RawAlbum[] }>(`/api/artists/${encodeURIComponent(id)}/albums?include_groups=album,single&limit=${limit}&market=from_token`);
    return (r?.items ?? []).map(toAlbum);
  }

  /** Nytt från de artister ni lyssnar mest på (Spotifys egen nyhetslista är stängd för egna appar). */
  async newFromFavorites(artists: SpotifyArtist[], limit = 12): Promise<SpotifyAlbum[]> {
    const per = await Promise.all(artists.slice(0, 10).map((a) => this.artistAlbums(a.id, 3).catch(() => [] as SpotifyAlbum[])));
    const seen = new Set<string>();
    return per
      .flat()
      .filter((a) => !seen.has(a.id) && !!seen.add(a.id))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, limit);
  }

  async artist(id: string): Promise<SpotifyArtist> {
    return toArtist((await this.call<RawArtist>(`/api/artists/${encodeURIComponent(id)}`))!);
  }

  /** Artistens sida: populära låtar via sökning (topplistan är stängd för egna appar) och skivorna. */
  async artistPage(a: SpotifyArtist): Promise<SpotifyCollection & { albums: SpotifyAlbum[] }> {
    const [hits, albums] = await Promise.all([
      this.search(`artist:"${a.name}"`, ['track']).catch(() => ({ tracks: [] as SpotifyTrack[] })),
      this.artistAlbums(a.id).catch(() => [] as SpotifyAlbum[]),
    ]);
    const tracks = hits.tracks.filter((t) => t.artistId === a.id || t.artist.includes(a.name));
    return { uri: a.uri, name: a.name, sub: 'Artist', image: a.image, tracks, playable: true, albums };
  }

  async album(id: string): Promise<SpotifyCollection> {
    const a = await this.call<RawAlbum & { tracks: { items: RawTrack[] } }>(`/api/albums/${encodeURIComponent(id)}?market=from_token`);
    if (!a) throw new SpotifyError('Albumet finns inte.', 404);
    return {
      uri: a.uri, name: a.name, sub: [a.artists?.map((x) => x.name).join(', '), (a.release_date ?? '').slice(0, 4)].filter(Boolean).join(' · '), image: smallest(a.images),
      tracks: (a.tracks?.items ?? []).filter(isTrack).map((t) => toTrack(t, a)), playable: true,
    };
  }

  /** Spellistans låtar. Spotify bytte /tracks mot /items (och track mot item) 2026; båda tolkas. */
  async playlist(p: SpotifyPlaylist, myId = ''): Promise<SpotifyCollection> {
    const id = p.id || idOf(p.uri);
    type Row = { track?: RawTrack | null; item?: RawTrack | null };
    let r: { items: Row[] } | null;
    try {
      r = await this.call<{ items: Row[] }>(`/api/playlists/${encodeURIComponent(id)}/items?limit=100&market=from_token`);
    } catch (e) {
      if (!(e instanceof SpotifyError) || (e.status !== 404 && e.status !== 403)) throw e;
      r = await this.call<{ items: Row[] }>(`/api/playlists/${encodeURIComponent(id)}/tracks?limit=100&market=from_token`);
    }
    const tracks = (r?.items ?? []).map((x) => x.item ?? x.track).filter(isTrack).map((t) => toTrack(t));
    return { uri: p.uri, name: p.name, sub: p.owner ? `Spellista · ${p.owner}` : 'Spellista', image: p.image, tracks, playable: true, own: !!myId && p.ownerId === myId };
  }

  async liked(limit = 50): Promise<SpotifyCollection> {
    const r = await this.call<{ items: { track: RawTrack }[]; total?: number }>(`/api/me/tracks?limit=${limit}&market=from_token`);
    const tracks = (r?.items ?? []).map((x) => x.track).filter(isTrack).map((t) => toTrack(t));
    return { uri: 'liked', name: 'Gillade låtar', sub: r?.total ? `${r.total} låtar` : 'Era sparade låtar', image: '', tracks, playable: false };
  }

  /** Vilka av låtarna är sparade i Gillade låtar? */
  async saved(uris: string[]): Promise<boolean[]> {
    if (!uris.length) return [];
    try {
      return (await this.call<boolean[]>(`/api/me/library/contains?uris=${encodeURIComponent(uris.slice(0, 40).join(','))}`)) ?? [];
    } catch (e) {
      if (!(e instanceof SpotifyError) || (e.status !== 404 && e.status !== 403)) throw e;
      return (await this.call<boolean[]>(`/api/me/tracks/contains?ids=${uris.slice(0, 40).map(idOf).join(',')}`)) ?? [];
    }
  }

  /** Spara eller ta bort ur Gillade låtar (nya /me/library, med äldre /me/tracks som reserv). */
  async setSaved(uris: string[], save: boolean): Promise<void> {
    const method = save ? 'PUT' : 'DELETE';
    try {
      await this.call(`/api/me/library?uris=${encodeURIComponent(uris.join(','))}`, { method });
    } catch (e) {
      if (!(e instanceof SpotifyError) || (e.status !== 404 && e.status !== 405)) throw scopeHint(e);
      await this.call(`/api/me/tracks?ids=${uris.map(idOf).join(',')}`, { method }).catch((x) => {
        throw scopeHint(x);
      });
    }
  }

  async createPlaylist(name: string, description = 'Skapad i Claude Home'): Promise<SpotifyPlaylist> {
    try {
      const r = await this.call<RawPlaylist>('/api/me/playlists', { method: 'POST', body: JSON.stringify({ name, public: false, description }) });
      return toPlaylist(r!);
    } catch (e) {
      throw scopeHint(e);
    }
  }

  async addToPlaylist(p: SpotifyPlaylist, uris: string[]): Promise<void> {
    const id = p.id || idOf(p.uri);
    const body = JSON.stringify({ uris });
    try {
      await this.call(`/api/playlists/${encodeURIComponent(id)}/items`, { method: 'POST', body });
    } catch (e) {
      if (!(e instanceof SpotifyError) || (e.status !== 404 && e.status !== 405)) throw scopeHint(e);
      await this.call(`/api/playlists/${encodeURIComponent(id)}/tracks`, { method: 'POST', body }).catch((x) => {
        throw scopeHint(x);
      });
    }
  }

  async queue(uri: string, deviceId?: string): Promise<void> {
    const q = new URLSearchParams({ uri, ...(deviceId ? { device_id: deviceId } : {}) });
    await this.call('/api/me/player/queue?' + q, { method: 'POST' });
  }

  /** Spela ett sammanhang (lista, album, artist), från en viss låt, eller bara några låtar. */
  async play(opts: { deviceId?: string; context?: string; uris?: string[]; offset?: string } = {}): Promise<void> {
    const q = opts.deviceId ? `?device_id=${encodeURIComponent(opts.deviceId)}` : '';
    let body: Record<string, unknown> | undefined;
    if (opts.context) {
      body = { context_uri: opts.context };
      // Offset fungerar bara för album och spellistor, inte för artister.
      if (opts.offset && !opts.context.startsWith('spotify:artist:')) body.offset = { uri: opts.offset };
    } else if (opts.uris?.length) {
      const i = opts.offset ? Math.max(0, opts.uris.indexOf(opts.offset)) : 0;
      body = { uris: opts.uris.slice(0, 100), ...(i ? { offset: { position: i } } : {}) };
    }
    await this.call('/api/me/player/play' + q, { method: 'PUT', body: body ? JSON.stringify(body) : undefined });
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
