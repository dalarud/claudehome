// Panelen som egen högtalare: Sveriges Radio direkt i paddan (vanlig <audio>, ingen
// inloggning). Med AirPlay kan radion skickas vidare till tv:n.
//
// Volymen: iPad låter inte sidan ändra <audio>.volume, så ljudet går genom Web Audio.
// Det kräver CORS hela vägen, och SR:s mellansteg (live1.sr.se) saknar det. Därför
// hämtar panelens server slutadresserna (/radio/adresser) och spelaren går direkt dit.

export interface Station {
  id: number;
  name: string;
  tagline: string;
  color: string;
  image: string;
  url: string;
}

import { diag } from './diag';

/** Panelen spelar ljud (radion): rösten och videon som håller skärmen tänd håller sig undan. */
export const LJUD_EVENT = 'ch-ljud';
/** Någon tryckte på mikrofonen: radion tystnar. */
export const LJUD_TYST_EVENT = 'ch-ljud-tyst';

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
  /** Elementet går genom Web Audio (true) eller spelar som vanligt (false). */
  private mode: boolean | null = null;
  private everPlayed = false;
  private watch = 0;
  private edges: Record<string, string> = {};
  private edgesAt = 0;
  /** Stoppad av familjen (inte av iPaden). */
  private avsiktligPaus = false;
  private omstarter: number[] = [];
  private ljudPa = false;
  state: RadioState = { station: null, playing: false, loading: false, error: '', volumeFixed: false, volume: 70, airplay: false, onAir: {} };

  constructor(private onChange: () => void, private fetcher: typeof fetch = (...a) => fetch(...a)) {
    try {
      const v = Number(localStorage.getItem('ch-radio-vol'));
      if (v > 0 && v <= 100) this.state.volume = v;
    } catch {
      /* ingen lagring */
    }
    void this.loadEdges();
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener(LJUD_TYST_EVENT, () => this.stop());
  }

  /** Slutadresserna (med CORS) från panelens server. Saknas de spelar radion utan Web Audio. */
  async loadEdges(): Promise<void> {
    if (Date.now() - this.edgesAt < 10 * 60_000) return;
    this.edgesAt = Date.now();
    try {
      const r = await this.fetcher('/radio/adresser', { cache: 'no-store' });
      if (r.ok) this.edges = (await r.json()) as Record<string, string>;
    } catch {
      /* ingen server (t.ex. i demo): vanlig uppspelning */
    }
  }

  /** Adressen och sättet att spela för en kanal just nu. */
  private source(st: Station): { url: string; wa: boolean } {
    const edge = this.edges[String(st.id)];
    return this.webAudio && edge ? { url: edge, wa: true } : { url: st.url, wa: false };
  }

  private el(wa = this.mode ?? false): HTMLAudioElement {
    if (this.audio && this.mode === wa) return this.audio;
    if (this.audio) {
      // Ett element som en gång gått genom Web Audio kan inte spela annat: byt element.
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
      this.audio = null;
      this.gain = null;
      this.analyser = null;
    }
    this.mode = wa;
    const a = new Audio();
    a.preload = 'none';
    a.setAttribute('x-webkit-airplay', 'allow');
    if (wa) a.crossOrigin = 'anonymous';
    a.addEventListener('playing', () => {
      if (!this.state.playing) diag('radio spelar', `${this.state.station?.name ?? '?'} · ${wa ? 'Web Audio' : 'vanlig'}`);
      this.set({ playing: true, loading: false, error: '' });
      this.watchSilence();
    });
    a.addEventListener('waiting', () => this.set({ loading: true }));
    a.addEventListener('pause', () => {
      this.set({ playing: false, loading: false });
      if (this.avsiktligPaus || !this.state.station || a !== this.audio) return;
      // Något annat tog ljudet (mikrofonen, en annan app, ett samtal): starta igen, högst tre gånger per minut.
      const nu = Date.now();
      this.omstarter = this.omstarter.filter((t) => nu - t < 60_000);
      diag('radio pausad utifrån', `${this.state.station.name} · omstart ${this.omstarter.length < 3 ? 'ja' : 'nej'}`);
      if (this.omstarter.length >= 3) {
        this.set({ error: 'Något på paddan stoppade radion. Tryck på play för att fortsätta.' });
        return;
      }
      this.omstarter.push(nu);
      window.setTimeout(() => {
        if (this.avsiktligPaus || a !== this.audio || !a.paused) return;
        this.set({ loading: true });
        a.play().catch((e) => {
          diag('radio omstart nekad', String(e).slice(0, 100));
          this.set({ loading: false, error: 'Tryck på play för att fortsätta radion.' });
        });
      }, 800);
    });
    a.addEventListener('error', () => {
      if (!this.state.station) return;
      diag('radio fel', `${this.state.station.name} · kod ${a.error?.code ?? '?'} · ${wa ? 'Web Audio' : 'vanlig'} · ${(a.currentSrc || a.src).replace(/^https:\/\//, '').slice(0, 60)}`);
      if (this.mode && !this.everPlayed) {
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
    this.connect(a, wa);
    return a;
  }

  /** Koppla elementet genom en GainNode. Måste ske i ett tryck första gången (iPad). */
  private connect(a: HTMLAudioElement, wa: boolean) {
    if (!wa) {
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
      this.mode = false;
      a.removeAttribute('crossorigin');
      this.connect(a, false);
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
        diag('radio tyst', 'Web Audio gav inget ljud: spelar vanligt');
        this.fallback();
        return;
      }
      this.watch = window.setTimeout(check, 250);
    };
    this.watch = window.setTimeout(check, 250);
  }

  /** Web Audio gick inte: spela som vanligt. Utan tryck kan iPad neka, då ber vi om ett. */
  private fallback() {
    window.clearTimeout(this.watch);
    const st = this.state.station;
    this.webAudio = false;
    if (!st) return;
    const a = this.el(false);
    a.src = st.url;
    this.set({ loading: true, error: '' });
    a.play().catch(() =>
      this.set({ loading: false, playing: false, error: 'Tryck på play igen. Radion använder nu paddans egna volymknappar.' }),
    );
  }

  private set(p: Partial<RadioState>) {
    this.state = { ...this.state, ...p };
    const pa = this.state.playing || this.state.loading;
    if (pa !== this.ljudPa && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      this.ljudPa = pa;
      window.dispatchEvent(new CustomEvent(LJUD_EVENT, { detail: pa }));
    }
    this.onChange();
  }

  /** Måste anropas direkt i ett tryck (iPad kräver det för ljud). */
  play(st: Station) {
    this.avsiktligPaus = false;
    const src = this.source(st);
    diag('radio spela', `${st.name} · ${src.wa ? 'Web Audio' : 'vanlig'} · ${src.url.replace(/^https:\/\//, '').slice(0, 60)}`);
    const a = this.el(src.wa);
    void this.ctx?.resume().catch(() => undefined);
    if (this.state.station?.id !== st.id || a.error || !a.getAttribute('src')) a.src = src.url;
    void this.loadEdges();
    this.set({ station: st, loading: true, error: '' });
    a.play().catch((e) => {
      diag('radio nekad', String(e).slice(0, 100));
      this.set({ loading: false, playing: false, error: 'Tryck en gång till för att starta ljudet.' });
    });
    this.session(st);
    void this.refreshOnAir(st.id);
  }

  resume() {
    if (this.state.station) this.play(this.state.station);
  }

  stop() {
    const a = this.audio;
    this.avsiktligPaus = true;
    if (!a) return;
    a.pause();
    // Släpp strömmen helt, annars fortsätter paddan ladda ner den.
    a.removeAttribute('src');
    a.load();
    this.set({ playing: false, loading: false });
  }

  setVolume(pct: number) {
    const v = Math.max(0, Math.min(100, Math.round(pct)));
    const a = this.audio;
    if (this.gain && this.ctx) this.gain.gain.setTargetAtTime(this.curve(v), this.ctx.currentTime, 0.05);
    else if (a && !this.state.volumeFixed) a.volume = v / 100;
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
