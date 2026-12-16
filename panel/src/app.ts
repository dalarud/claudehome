import { LitElement, css, html } from 'lit';
import type { Backend } from './data/store';
import { DemoBackend } from './data/demo';
import type { HomeState } from './data/model';
import './views/ch-hem';
import './views/ch-rum';
import './views/ch-varme';
import './views/ch-familj';
import './views/ch-trygghet';
import './views/ch-larm';
import './views/ch-samtal';
import './views/ch-claude';
import './views/ch-dagbok';
import './views/ch-kopplingar';
import './views/ch-vila';
import './views/ch-installningar';
import './views/ch-hemmet';
import './views/ch-anpassa';
import './views/ch-karta';
import { getMode, setMode } from './data/settings';
import { unlockAudio } from './data/sound';
import { keepAwake } from './pwa';

export const ROUTES = ['hem', 'hemmet', 'varme', 'familjen', 'trygghet', 'dagboken', 'kopplingar', 'samtal', 'larm', 'vila', 'installningar', 'anpassa', 'claude', 'karta'] as const;
export type Route = (typeof ROUTES)[number];

/** Gamla adresser som fortfarande ska fungera (bokmärken, Samsungs inloggning). */
const ALIASES: Record<string, Route> = { rum: 'hemmet', maskiner: 'hemmet', enheter: 'kopplingar' };

export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '').split('?')[0];
  const r = (ALIASES[raw] ?? raw) as Route;
  return (ROUTES as readonly string[]).includes(r) ? r : 'hem';
}

const IDLE_MS = 3 * 60 * 1000;

/** Serveras panelen från Home Assistant (under /local eller via HACS)? */
export function servedByHa(path = location.pathname): boolean {
  return /^\/(local|hacsfiles|api\/)/.test(path);
}

/**
 * Appens skal: väljer backend (demo eller Home Assistant), routar, skalar
 * 1280×800-ytan till skärmen och går till Vila när ingen rört skärmen.
 */
export class ChApp extends LitElement {
  static properties = {
    route: { state: true },
    hs: { state: true },
    scale: { state: true },
  };
  route: Route = parseRoute(location.hash);
  hs: HomeState | null = null;
  scale = 1;

  private backend: Backend | null = null;
  private unsub?: () => void;
  private idleTimer?: number;

  static styles = css`
    :host { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; background: #1c1b19; overflow: hidden; }
    .stage { width: 1280px; height: 800px; flex-shrink: 0; transform-origin: center center; position: relative; }
    .stage > * { position: absolute; inset: 0; }
    .loading { color: #a39e93; font: 18px Inter, system-ui, sans-serif; display: flex; align-items: center; justify-content: center; }
  `;

  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener('hashchange', this.onHash);
    window.addEventListener('resize', this.fit);
    for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, this.poke, { passive: true });
    this.addEventListener('switch-mode', this.switchMode);
    this.addEventListener('demo-alarm', () => {
      const b = this.backend as (Backend & { triggerDemoAlarm?: () => void; triggerDrill?: () => void }) | null;
      (b?.triggerDemoAlarm ?? b?.triggerDrill)?.call(b);
    });
    keepAwake();
    this.fit();
    this.poke();
    void this.boot();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener('hashchange', this.onHash);
    window.removeEventListener('resize', this.fit);
    this.unsub?.();
  }

  private async boot() {
    const params = new URLSearchParams(location.search);
    let wanted: string =
      params.get('demo') !== null ? 'demo' : params.get('ha') !== null ? 'ha' : params.get('lokal') !== null || params.get('local') !== null ? 'local' : getMode();
    // Utan sparat val: Home Assistant om panelen serveras därifrån, annars fristående.
    if (wanted === 'auto') wanted = servedByHa() ? 'auto' : 'local';
    let backend: Backend;
    if (wanted === 'demo') {
      backend = new DemoBackend();
    } else if (wanted === 'local') {
      const { LocalBackend } = await import('./data/local');
      const local = new LocalBackend();
      this.backend = local;
      this.unsub = this.watch(local);
      await local.start();
      return;
    } else {
      const { HaBackend } = await import('./data/ha');
      const ha = new HaBackend();
      try {
        await ha.start();
        backend = ha;
      } catch (err) {
        console.warn('Kunde inte ansluta till Home Assistant, visar demo', err);
        if (wanted === 'ha') {
          backend = ha; // visa felet i stället för demo
        } else {
          backend = new DemoBackend();
        }
      }
    }
    if (backend instanceof DemoBackend) await backend.start();
    this.backend = backend;
    this.unsub = this.watch(backend);
  }

  private watch(backend: Backend) {
    return backend.subscribe((s) => {
      const wasAlarm = this.hs && (this.hs.alarm === 'pending' || this.hs.alarm === 'triggered');
      this.hs = s;
      const alarm = s.alarm === 'pending' || s.alarm === 'triggered';
      if (alarm && this.route !== 'larm') location.hash = '#/larm';
      if (!alarm && wasAlarm && this.route === 'larm') location.hash = '#/trygghet';
    });
  }

  private switchMode = () => {
    setMode(this.hs?.demo ? 'ha' : 'demo');
    location.search = '';
    location.reload();
  };

  private onHash = () => {
    this.route = parseRoute(location.hash);
  };

  private fit = () => {
    this.scale = Math.min(window.innerWidth / 1280, window.innerHeight / 800);
  };

  private poke = () => {
    unlockAudio();
    window.clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => {
      const alarm = this.hs && (this.hs.alarm === 'pending' || this.hs.alarm === 'triggered');
      if (!alarm && this.route !== 'samtal' && this.route !== 'installningar' && this.route !== 'kopplingar' && this.route !== 'anpassa' && this.route !== 'claude' && this.route !== 'karta') location.hash = '#/vila';
    }, IDLE_MS);
  };

  render() {
    const s = this.hs;
    const a = this.backend?.actions;
    let view;
    if (!s || !a) view = html`<div class="loading">Ansluter till huset …</div>`;
    else {
      switch (this.route) {
        case 'hemmet':
          // Fristående: enheterna i huset. Med Home Assistant: rummen med ljus och klimat.
          view = s.devices ? html`<ch-hemmet .state=${s} .actions=${a}></ch-hemmet>` : html`<ch-rum .state=${s} .actions=${a}></ch-rum>`;
          break;
        case 'varme': view = html`<ch-varme .state=${s} .actions=${a}></ch-varme>`; break;
        case 'familjen': view = html`<ch-familj .state=${s} .actions=${a}></ch-familj>`; break;
        case 'trygghet': view = html`<ch-trygghet .state=${s} .actions=${a}></ch-trygghet>`; break;
        case 'larm': view = html`<ch-larm .state=${s} .actions=${a}></ch-larm>`; break;
        case 'samtal': view = html`<ch-samtal .state=${s} .actions=${a}></ch-samtal>`; break;
        case 'karta': view = html`<ch-karta .state=${s} .actions=${a}></ch-karta>`; break;
        case 'claude': view = html`<ch-claude .state=${s} .actions=${a}></ch-claude>`; break;
        case 'dagboken': view = html`<ch-dagbok .state=${s} .actions=${a}></ch-dagbok>`; break;
        case 'anpassa': view = html`<ch-anpassa .state=${s} .actions=${a}></ch-anpassa>`; break;
        case 'kopplingar': view = html`<ch-kopplingar .state=${s} .actions=${a}></ch-kopplingar>`; break;
        case 'installningar': view = html`<ch-installningar .state=${s} .actions=${a}></ch-installningar>`; break;
        case 'vila': view = html`<ch-vila .state=${s} .actions=${a}></ch-vila>`; break;
        default: view = html`<ch-hem .state=${s} .actions=${a}></ch-hem>`;
      }
    }
    return html`<div class="stage" style="transform: scale(${this.scale})">${view}</div>`;
  }
}
customElements.define('ch-app', ChApp);
