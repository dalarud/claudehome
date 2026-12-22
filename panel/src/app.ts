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
import './views/ch-musik';
import './views/ch-mobil';
import './views/ch-kok';
import './views/ch-planering';
import './views/ch-lakemedel';
import { parseKoppla } from './data/koppla';
import './views/ch-koppla';
import './components/ch-vakt';
import './components/ch-vackning';
import './components/ch-rost';
import { getMode, setMode } from './data/settings';
import { unlockAudio } from './data/sound';
import { diag } from './data/diag';

/** Är en textruta, lista eller ett val i fokus, även inne i vyernas shadow DOM? */
function typing(): boolean {
  let el: Element | null = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || (el as HTMLElement).isContentEditable);
}
import { keepAwake } from './pwa';

export const ROUTES = ['hem', 'hemmet', 'varme', 'familjen', 'trygghet', 'dagboken', 'kopplingar', 'samtal', 'larm', 'vila', 'installningar', 'anpassa', 'claude', 'karta', 'mobil', 'musik', 'kok', 'planering', 'lakemedel'] as const;
export type Route = (typeof ROUTES)[number];

/** Gamla adresser som fortfarande ska fungera (bokmärken, Samsungs inloggning). */
const ALIASES: Record<string, Route> = { rum: 'hemmet', maskiner: 'hemmet', enheter: 'kopplingar', koket: 'kok', recept: 'kok', planera: 'planering', medicin: 'lakemedel' };

export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '').split('?')[0];
  const r = (ALIASES[raw] ?? raw) as Route;
  return (ROUTES as readonly string[]).includes(r) ? r : 'hem';
}

const IDLE_MS = 10 * 60 * 1000;

/** En telefon (smal skärm): då visas telefonvyn för larm och notiser, inte väggpanelen. */
export function isPhone(): boolean {
  // Skärmens storlek, inte fönstrets: när iPadens tangentbord fälls upp krymper fönstret
  // under 600 punkter, och då bytte panelen till telefonvyn mitt i skrivandet.
  const s = typeof screen !== 'undefined' && screen.width ? Math.min(screen.width, screen.height) : Infinity;
  return Math.min(s, window.innerWidth) < 600;
}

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
    morning: { state: true },
  };
  /** Väckarklockans god morgon visas en stund efter att den stängts av. */
  morning = false;
  route: Route = parseRoute(location.hash);
  hs: HomeState | null = null;
  scale = 1;

  private backend: Backend | null = null;
  private unsub?: () => void;
  private idleTimer?: number;
  private shownAt = Date.now();
  private restKey = '';

  static styles = css`
    :host {
      position: fixed; inset: 0; top: env(safe-area-inset-top, 0px); display: flex; align-items: center; justify-content: center;
      background: #1c1b19; overflow: hidden;
    }
    .stage { flex-shrink: 0; transform-origin: center center; position: relative; }
    .stage > * { position: absolute; inset: 0; }
    .loading { color: #a39e93; font: 18px Inter, system-ui, sans-serif; display: flex; align-items: center; justify-content: center; }
  `;

  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener('hashchange', this.onHash);
    window.addEventListener('pointerdown', this.noteraTryck, { capture: true, passive: true });
    window.addEventListener('resize', this.fit);
    for (const ev of ['pointerdown', 'keydown', 'input', 'focusin', 'paste']) window.addEventListener(ev, this.poke, { passive: true });
    // Rösten och den stora knappen väcker panelen (utan tryck).
    window.addEventListener('ch-poke', () => this.rearm());
    // Byter man app (t.ex. för att kopiera en kod) räknas inte den tiden: nedräkningen börjar om när man kommer tillbaka.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.shownAt = Date.now();
      this.rearm();
    });
    window.addEventListener('pageshow', () => { this.shownAt = Date.now(); this.rearm(); });
    // iPadens tangentbord skjuter upp sidan. När det fälls ned ska scenen tillbaka, annars hamnar nästa tryck fel.
    window.addEventListener('focusout', () => window.setTimeout(() => { if (!typing() && (window.scrollY || document.documentElement.scrollTop)) window.scrollTo(0, 0); }, 120));
    this.addEventListener('switch-mode', this.switchMode);
    this.addEventListener('demo-alarm', () => {
      const b = this.backend as (Backend & { triggerDemoAlarm?: () => void; triggerDrill?: () => void }) | null;
      (b?.triggerDemoAlarm ?? b?.triggerDrill)?.call(b);
    });
    keepAwake();
    this.fit();
    requestAnimationFrame(this.fit);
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
    if (isPhone()) return; // telefonvyn hämtar själv från servern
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
      // "Skicka till hemmet": recept och länkar från telefonerna.
      void import('./data/kok').then((k) => k.kokStarta());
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
      const before = this.hs?.alarm;
      const restKey = `${s.rest?.afterMin}|${s.alarm}`;
      if (restKey !== this.restKey) {
        // Första läget, nytt val under Inställningar eller larmet ändrat: räkna om tiden till vila.
        this.restKey = restKey;
        this.hs = s;
        this.rearm();
      }
      this.hs = s;
      if (isPhone() || parseKoppla(location.hash)) return; // telefonen och kopplingssidan styrs inte av larmet
      // Pålarmning: panelen går direkt till larmcentralen.
      if ((before === 'disarmed' || before === undefined) && (s.alarm === 'arming' || s.alarm === 'armed_away' || s.alarm === 'armed_night') && before !== undefined)
        location.hash = '#/vila';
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

  /** Senaste trycket: vad det träffade, för felsökningsloggen när vyn byts. */
  private trycktPa = { t: 0, vad: '' };
  private noteraTryck = (ev: Event) => {
    const el = ev.composedPath()[0] as HTMLElement | undefined;
    const text = (el?.closest?.('button,a')?.textContent ?? el?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30);
    this.trycktPa = { t: Date.now(), vad: `${el?.tagName?.toLowerCase() ?? '?'}${el?.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''} ”${text}”` };
  };

  private onHash = () => {
    const fran = this.route;
    this.route = parseRoute(location.hash);
    // Felsökning: varför panelen bytte vy (tryck, vila, larm …).
    const sedan = Date.now() - this.trycktPa.t;
    if (fran !== this.route) diag('vy', `${fran} → ${this.route}${sedan < 2000 ? ` · tryck på ${this.trycktPa.vad}` : ' · utan tryck'}${typing() ? ' · skriver' : ''}`);
    this.requestUpdate();
  };

  /**
   * Scenen följer skärmens format: på iPaden (1080×810 eller 1024×768) ritas allt i verklig
   * storlek utan svarta kanter. Bredare skärmar skalas upp från högst 1366 punkter.
   */
  stageW = 1280;
  stageH = 800;
  private senastW = 0;
  private senastH = 0;
  private fit = () => {
    const w = this.clientWidth || window.innerWidth;
    const h = this.clientHeight || window.innerHeight;
    // Tangentbordet på iPaden gör fönstret lägre: behåll scenen som den är medan någon skriver.
    if (typing() && h < this.senastH && w === this.senastW) return;
    this.senastW = w;
    this.senastH = h;
    const W = Math.min(1366, Math.max(1024, w));
    this.stageW = W;
    this.stageH = Math.max(680, Math.round((W * h) / w));
    this.scale = Math.min(w / this.stageW, h / this.stageH);
    this.requestUpdate();
  };

  private poke = () => {
    unlockAudio();
    this.rearm();
  };

  /** Starta om nedräkningen till vila. Familjens val gäller dygnet runt (natten dimmar bara vilan); larmat efter en minut. */
  private rearm() {
    window.clearTimeout(this.idleTimer);
    const r = this.hs?.rest;
    const armed = this.hs && this.hs.alarm !== 'disarmed' && this.hs.alarm !== 'unknown';
    const ms = armed ? 60_000 : r ? r.afterMin * 60_000 : IDLE_MS;
    if (!ms) return;
    this.idleTimer = window.setTimeout(() => {
      const alarm = this.hs && (this.hs.alarm === 'pending' || this.hs.alarm === 'triggered');
      const busy = ['samtal', 'installningar', 'anpassa', 'mobil', 'kopplingar', 'kok', 'planering', 'lakemedel'].includes(this.route);
      // Skriver någon (tangentbordet uppe på paddan) går panelen aldrig till vila mitt i.
      if (!alarm && typing()) return this.rearm();
      // I bakgrunden, eller nyss tillbaka från en annan app: vänta en hel period till.
      if (!alarm && (document.hidden || Date.now() - this.shownAt < Math.min(ms, 60_000))) return this.rearm();
      if (!alarm && (!busy || armed) && !parseKoppla(location.hash)) location.hash = '#/vila';
    }, ms);
  }

  render() {
    const kp = parseKoppla(location.hash);
    if (kp && (isPhone() || !kp.back)) return html`<ch-koppla .hash=${location.hash}></ch-koppla>`;
    if (isPhone()) return html`<ch-mobil></ch-mobil>`;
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
        case 'musik': view = html`<ch-musik .state=${s} .actions=${a}></ch-musik>`; break;
        case 'kok': view = html`<ch-kok .state=${s} .actions=${a}></ch-kok>`; break;
        case 'planering': view = html`<ch-planering .state=${s} .actions=${a}></ch-planering>`; break;
        case 'lakemedel': view = html`<ch-lakemedel .state=${s} .actions=${a}></ch-lakemedel>`; break;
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
    const ringing = !!s?.vack?.ringing;
    if (ringing && !this.morning) this.morning = true;
    return html`<div class="stage" style="width:${this.stageW}px;height:${this.stageH}px;transform: scale(${this.scale})">${view}
        ${s && a && (ringing || this.morning) ? html`<ch-vackning .state=${s} .actions=${a} @done=${() => (this.morning = false)}></ch-vackning>` : null}
        ${s && a ? html`<ch-rost .state=${s} .actions=${a}></ch-rost>` : null}</div>
      ${s?.vakt && a
        ? html`<ch-vakt .active=${s.vakt.camera} .watching=${!!s.vakt.watching} .sensitivity=${s.vakt.sens}
            @motion=${(e: CustomEvent<string>) => a.motion?.(e.detail)}
            @vakt-status=${(e: CustomEvent<{ text: string; ok: boolean }>) => a.vaktStatus?.(e.detail.text, e.detail.ok)}></ch-vakt>`
        : null}`;
  }
}
customElements.define('ch-app', ChApp);
