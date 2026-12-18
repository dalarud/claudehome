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
  /** Volymen går inte att ställa från sidan (varken Web Audio eller elementets volym fungerar). */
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

type AudioCtx = AudioContext;

/** iPad låter inte webbsidor ändra <audio>.volume (den läses alltid som 1). Därför går
 *  ljudet genom Web Audio med en egen förstärkning. Det kräver att strömmen tillåter
 *  CORS, vilket Sveriges Radio gör. Går det inte faller spelaren tillbaka på elementet. */
export class RadioPlayer {
  private audio: HTMLAudioElement | null = null;
  private ctx: AudioCtx | null = null;
  private gain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private webAudio = true;
  private everPlayed = false;
  private watch = 0;
  state: RadioState = { station: null, playing: false, loading: false, error: '', volumeFixed: false, volume: 70, airplay: false, onAir: {} };

  constructor(private onChange: () => void) {
    try {
      const v = Number(localStorage.getItem('ch-radio-vol'));
      if (v > 0 && v <= 100) this.state.volume = v;
    } catch {
      /* ingen lagring */
    }
  }

  private el(): HTMLAudioElement {
    if (this.audio) return this.audio;
    const a = new Audio();
    a.preload = 'none';
    a.setAttribute('x-webkit-airplay', 'allow');
    if (this.webAudio) a.crossOrigin = 'anonymous';
    a.addEventListener('playing', () => {
      this.set({ playing: true, loading: false, error: '' });
      this.watchSilence();
    });
    a.addEventListener('waiting', () => this.set({ loading: true }));
    a.addEventListener('pause', () => this.set({ playing: false, loading: false }));
    a.addEventListener('error', () => {
      if (!this.state.station) return;
      if (this.webAudio && a.crossOrigin && !this.everPlayed) {
        // Strömmen nekade CORS: spela utan Web Audio i stället (då styr knapparna på paddan volymen).
        this.fallback();
        return;
      }
      this.set({ playing: false, loading: false, error: 'Radion svarar inte just nu. Prova igen om en stund.' });
    });
    const w = window as unknown as { WebKitPlaybackTargetAvailabilityEvent?: unknown };
    if (w.WebKitPlaybackTargetAvailabilityEvent)
      a.addEventListener('webkitplaybacktargetavailabilitychanged', (e) => this.set({ airplay: (e as Event & { availability: string }).availability === 'available' }));
    this.audio = a;
    this.connect(a);
    return a;
  }

  /** Koppla elementet genom en GainNode. Måste ske i ett tryck första gången (iPad). */
  private connect(a: HTMLAudioElement) {
    if (!this.webAudio) {
      a.volume = 0.5;
      const fixed = a.volume !== 0.5;
      a.volume = fixed ? 1 : this.state.volume / 100;
      this.state = { ...this.state, volumeFixed: fixed };
      return;
    }
    try {
      const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
      const C = W.AudioContext ?? W.webkitAudioContext;
      if (!C) throw new Error('ingen Web Audio');
      this.ctx ??= new C();
      const src = this.ctx.createMediaElementSource(a);
      this.gain = this.ctx.createGain();
      this.gain.gain.value = this.curve(this.state.volume);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      src.connect(this.analyser);
      src.connect(this.gain).connect(this.ctx.destination);
      a.volume = 1;
      this.state = { ...this.state, volumeFixed: false };
    } catch {
      this.webAudio = false;
      a.removeAttribute('crossorigin');
      this.connect(a);
    }
  }

  /** Örat hör volym ungefär logaritmiskt; en kvadratisk kurva känns jämnare på reglaget. */
  private curve(pct: number) {
    const v = Math.max(0, Math.min(100, pct)) / 100;
    return v * v;
  }

  /** Vakt: vissa webbläsare spelar strömmen men Web Audio ger tystnad. Hörs inget på 5 s,
   *  spela utan Web Audio i stället (då styr paddans knappar volymen). */
  private watchSilence() {
    if (!this.analyser || this.everPlayed) return;
    window.clearTimeout(this.watch);
    const buf = new Uint8Array(this.analyser.fftSize);
    let heard = false;
    const start = Date.now();
    const check = () => {
      if (!this.analyser || !this.state.playing) return;
      this.analyser.getByteTimeDomainData(buf);
      if (buf.some((v) => Math.abs(v - 128) > 2)) heard = true;
      if (heard) {
        this.everPlayed = true;
        return;
      }
      if (Date.now() - start > 5000) {
        this.fallback();
        return;
      }
      this.watch = window.setTimeout(check, 250);
    };
    this.watch = window.setTimeout(check, 250);
  }

  private fallback() {
    window.clearTimeout(this.watch);
    this.analyser = null;
    const st = this.state.station;
    this.webAudio = false;
    this.audio?.pause();
    this.audio = null;
    this.gain = null;
    if (st) this.play(st);
  }

  private set(p: Partial<RadioState>) {
    this.state = { ...this.state, ...p };
    this.onChange();
  }

  /** Måste anropas direkt i ett tryck (iPad kräver det för ljud). */
  play(st: Station) {
    const a = this.el();
    void this.ctx?.resume().catch(() => undefined);
    if (this.state.station?.id !== st.id || a.error || !a.getAttribute('src')) a.src = st.url;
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
    const a = this.el();
    if (this.gain && this.ctx) this.gain.gain.setTargetAtTime(this.curve(v), this.ctx.currentTime, 0.05);
    else if (!this.state.volumeFixed) a.volume = v / 100;
    try {
      localStorage.setItem('ch-radio-vol', String(v));
    } catch {
      /* privat läge */
    }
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
