// Panelen som egen högtalare: Sveriges Radio direkt i paddan (vanlig <audio>, ingen
// inloggning). Spotify kan inte spela i Safari, så det som ska låta i själva panelen
// är radio och panelens egna ljud. Med AirPlay kan radion skickas vidare till tv:n.

export interface Station {
  id: number;
  name: string;
  tagline: string;
  color: string;
  image: string;
  url: string;
}

const img = (id: number, f: string) => `https://static-cdn.sr.se/images/${id}/${f}.jpg?preset=api-default-square`;
const stream = (id: number) => `https://www.sverigesradio.se/topsy/direkt/srapi/${id}.mp3`;

export const STATIONS: Station[] = [
  { id: 203, name: 'P4 Jönköping', tagline: 'Lokalt, trafik och väder', color: '#c31eaa', image: img(203, 'b9b991eb-22be-4142-8e49-f66db562a62d'), url: stream(203) },
  { id: 164, name: 'P3', tagline: 'Ny musik och nyheter', color: '#19a972', image: img(164, '1adb95c9-cc4e-452f-b1ed-0602b3e15c46'), url: stream(164) },
  { id: 132, name: 'P1', tagline: 'Samhälle, kultur, nyheter', color: '#31a1bd', image: img(132, '4a5e66b7-c935-415d-a524-c060ea227de2'), url: stream(132) },
  { id: 163, name: 'P2', tagline: 'Klassiskt och jazz', color: '#ff5a00', image: img(163, '684f7bac-3e2e-4a7a-969e-6892b70069d6'), url: stream(163) },
  { id: 2562, name: 'P2 Musik', tagline: 'Bara musik, inget prat', color: '#ff5a00', image: img(2562, '19ccfced-f682-4cd4-a94f-60400ac8891e'), url: stream(2562) },
  { id: 4951, name: 'P4 Plus', tagline: 'Musik från förr', color: '#c31eaa', image: img(4951, 'ee4c11b6-b958-400e-8c18-e770a7871ce7'), url: stream(4951) },
];

/** "Vad sänds nu": program och, för musikkanaler, låten. */
export interface OnAir {
  program: string;
  song: string;
  image: string;
}

export interface RadioState {
  station: Station | null;
  playing: boolean;
  loading: boolean;
  error: string;
  /** iPad låter inte webbsidor ändra volymen; då ställs den med knapparna. */
  volumeFixed: boolean;
  volume: number;
  airplay: boolean;
  onAir: Record<number, OnAir>;
}

const srDate = (s?: string) => Number(/\d+/.exec(s ?? '')?.[0] ?? 0);

/** Läs SR:s "just nu" för programmet och låten. Fel ger tomma fält. */
export async function fetchOnAir(id: number, fetcher: typeof fetch = (...a) => fetch(...a)): Promise<OnAir> {
  const get = async (path: string) => {
    try {
      const r = await fetcher(`https://api.sr.se/api/v2/${path}?channelid=${id}&format=json`);
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  };
  const [ep, pl] = await Promise.all([get('scheduledepisodes/rightnow'), get('playlists/rightnow')]);
  const cur = ep?.channel?.currentscheduledepisode;
  const song = pl?.playlist?.song;
  const now = Date.now();
  const songOn = song && (!srDate(song.stoptimeutc) || srDate(song.stoptimeutc) > now - 30_000);
  return {
    program: String(cur?.title ?? cur?.program?.name ?? '').trim(),
    song: songOn ? [song.title, song.artist].filter(Boolean).join(' – ') : '',
    image: String(cur?.socialimage ?? ''),
  };
}

export class RadioPlayer {
  private audio: HTMLAudioElement | null = null;
  state: RadioState = { station: null, playing: false, loading: false, error: '', volumeFixed: false, volume: 70, airplay: false, onAir: {} };

  constructor(private onChange: () => void) {}

  private el(): HTMLAudioElement {
    if (this.audio) return this.audio;
    const a = new Audio();
    a.preload = 'none';
    a.setAttribute('x-webkit-airplay', 'allow');
    // iPad: volym går inte att sätta från en webbsida och läses tillbaka som 1.
    a.volume = 0.5;
    this.state.volumeFixed = a.volume !== 0.5;
    a.volume = this.state.volumeFixed ? 1 : this.state.volume / 100;
    a.addEventListener('playing', () => this.set({ playing: true, loading: false, error: '' }));
    a.addEventListener('waiting', () => this.set({ loading: true }));
    a.addEventListener('pause', () => this.set({ playing: false, loading: false }));
    a.addEventListener('error', () => {
      if (!this.state.station) return;
      this.set({ playing: false, loading: false, error: 'Radion svarar inte just nu. Prova igen om en stund.' });
    });
    const w = window as unknown as { WebKitPlaybackTargetAvailabilityEvent?: unknown };
    if (w.WebKitPlaybackTargetAvailabilityEvent)
      a.addEventListener('webkitplaybacktargetavailabilitychanged', (e) => this.set({ airplay: (e as Event & { availability: string }).availability === 'available' }));
    this.audio = a;
    return a;
  }

  private set(p: Partial<RadioState>) {
    this.state = { ...this.state, ...p };
    this.onChange();
  }

  /** Måste anropas direkt i ett tryck (iPad kräver det för ljud). */
  play(st: Station) {
    const a = this.el();
    if (this.state.station?.id !== st.id || a.error) a.src = st.url;
    this.set({ station: st, loading: true, error: '' });
    a.play().catch(() => this.set({ loading: false, playing: false, error: 'Tryck en gång till för att starta ljudet.' }));
    this.session(st);
    void this.refreshOnAir(st.id);
  }

  resume() {
    if (this.state.station) this.play(this.state.station);
  }

  stop() {
    const a = this.audio;
    if (!a) return;
    a.pause();
    // Släpp strömmen helt, annars fortsätter paddan ladda ner den.
    a.removeAttribute('src');
    a.load();
    this.set({ playing: false, loading: false });
  }

  setVolume(pct: number) {
    const v = Math.max(0, Math.min(100, Math.round(pct)));
    this.el().volume = v / 100;
    this.set({ volume: v });
  }

  showAirplay() {
    const a = this.el() as HTMLAudioElement & { webkitShowPlaybackTargetPicker?: () => void };
    a.webkitShowPlaybackTargetPicker?.();
  }

  async refreshOnAir(id?: number) {
    const ids = id ? [id] : STATIONS.map((s) => s.id);
    const got = await Promise.all(ids.map(async (i) => [i, await fetchOnAir(i)] as const));
    this.set({ onAir: { ...this.state.onAir, ...Object.fromEntries(got) } });
  }

  private session(st: Station) {
    const ms = (navigator as Navigator & { mediaSession?: MediaSession }).mediaSession;
    if (!ms || typeof MediaMetadata === 'undefined') return;
    ms.metadata = new MediaMetadata({ title: st.name, artist: 'Sveriges Radio', artwork: [{ src: st.image, sizes: '512x512' }] });
    ms.setActionHandler('play', () => this.resume());
    ms.setActionHandler('pause', () => this.stop());
  }
}
