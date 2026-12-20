// Panelen som egen Spotify-högtalare med Spotifys Web Playback SDK.
//
// Spotify säger att SDK:t fungerar i Safari på iPad, men att ljudet måste startas med
// ett tryck. Därför laddas skriptet i förväg, och start() anropas direkt i trycket:
// activateElement() och connect() sker innan något väntas in.
// Kräver Premium och behörigheten streaming (ny inloggning, se /spotify/status relogin).

interface SdkPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  activateElement(): Promise<void>;
  pause(): Promise<void>;
  setVolume(v: number): Promise<void>;
  addListener(ev: string, cb: (d: Record<string, unknown>) => void): boolean;
}

interface SdkWindow {
  Spotify?: { Player: new (o: { name: string; getOAuthToken: (cb: (t: string) => void) => void; volume?: number }) => SdkPlayer };
  onSpotifyWebPlaybackSDKReady?: () => void;
}

export const PANEL_PLAYER_NAME = 'Claude Home-panelen';
const SDK = 'https://sdk.scdn.co/spotify-player.js';

export type PanelPlayerState = 'av' | 'laddar' | 'redo' | 'fel';

export class PanelSpotify {
  private player: SdkPlayer | null = null;
  private sdk: Promise<boolean> | null = null;
  deviceId = '';
  state: PanelPlayerState = 'av';
  error = '';

  constructor(private onChange: () => void, private fetcher: typeof fetch = (...a) => fetch(...a)) {}

  /** Ladda Spotifys skript i förväg (inget ljud, ingen inloggning). */
  preload(): Promise<boolean> {
    if (this.sdk) return this.sdk;
    const w = window as unknown as SdkWindow;
    if (w.Spotify) return (this.sdk = Promise.resolve(true));
    this.sdk = new Promise<boolean>((resolve) => {
      w.onSpotifyWebPlaybackSDKReady = () => resolve(true);
      const s = document.createElement('script');
      s.src = SDK;
      s.async = true;
      s.onerror = () => {
        this.sdk = null;
        resolve(false);
      };
      document.head.appendChild(s);
    });
    return this.sdk;
  }

  private async token(): Promise<string> {
    const r = await this.fetcher('/spotify/token', { cache: 'no-store' });
    const d = (await r.json().catch(() => ({}))) as { token?: string; error?: string };
    if (!r.ok || !d.token) throw new Error(d.error || 'Ingen Spotify-nyckel.');
    return d.token;
  }

  private set(state: PanelPlayerState, error = '') {
    this.state = state;
    this.error = error;
    this.onChange();
  }

  /**
   * Starta spelaren. Anropas direkt i ett tryck. Ger enhetens id när Spotify ser den,
   * annars ett fel på svenska.
   */
  start(volume = 0.7): Promise<{ id: string } | { error: string }> {
    const w = window as unknown as SdkWindow;
    if (!w.Spotify) {
      void this.preload();
      return Promise.resolve({ error: 'Spotifys spelare laddas fortfarande. Tryck igen om en sekund.' });
    }
    if (this.player && this.deviceId) {
      void this.player.activateElement().catch(() => undefined);
      return Promise.resolve({ id: this.deviceId });
    }
    if (!this.player) {
      this.player = new w.Spotify.Player({
        name: PANEL_PLAYER_NAME,
        volume,
        getOAuthToken: (cb) => {
          this.token().then(cb, (e: Error) => this.set('fel', e.message));
        },
      });
      const p = this.player;
      p.addListener('ready', (d) => {
        this.deviceId = String(d.device_id ?? '');
        this.set('redo');
      });
      p.addListener('not_ready', () => {
        this.deviceId = '';
        this.set('av');
      });
      p.addListener('initialization_error', (d) => this.set('fel', `Spotify kan inte spela i den här webbläsaren (${String(d.message ?? '')}).`));
      p.addListener('authentication_error', () => this.set('fel', 'Spotify behöver en ny inloggning för att panelen ska få spela. Tryck Logga in igen.'));
      p.addListener('account_error', () => this.set('fel', 'Att spela i panelen kräver Spotify Premium.'));
      p.addListener('playback_error', (d) => this.set('fel', `Spotify kunde inte spela: ${String(d.message ?? '')}`));
    }
    // I trycket: lås upp ljudet i Safari innan något väntas in.
    void this.player.activateElement().catch(() => undefined);
    this.set('laddar');
    const p = this.player;
    return new Promise((resolve) => {
      let done = false;
      const finish = (r: { id: string } | { error: string }) => {
        if (done) return;
        done = true;
        resolve(r);
      };
      p.addListener('ready', (d) => finish({ id: String(d.device_id ?? '') }));
      p.addListener('initialization_error', () => finish({ error: this.error }));
      p.addListener('authentication_error', () => finish({ error: this.error }));
      p.addListener('account_error', () => finish({ error: this.error }));
      p.connect().then((ok) => {
        if (!ok) finish({ error: 'Spotify vägrade starta spelaren i panelen.' });
      });
      setTimeout(() => finish({ error: this.error || 'Spotify svarade inte. Tryck igen.' }), 15_000);
    });
  }

  stop() {
    this.player?.disconnect();
    this.player = null;
    this.deviceId = '';
    this.set('av');
  }
}

/** iPad och iPhone: sidan kan inte styra ljudvolymen, paddans knappar gör det. */
export function isIos(): boolean {
  const n = typeof navigator === 'undefined' ? null : navigator;
  if (!n) return false;
  return /iPad|iPhone|iPod/.test(n.userAgent) || (n.userAgent.includes('Macintosh') && (n.maxTouchPoints ?? 0) > 1);
}
