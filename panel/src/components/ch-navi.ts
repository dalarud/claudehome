import { LitElement, css, html, nothing, svg, unsafeCSS } from 'lit';
import L from 'leaflet';
import leafletCss from 'leaflet/dist/leaflet.css?inline';
import {
  OffRoute, arrowOf, cue, distShort, distText, instruction, navRoute, nextStep, project, remainingS,
  type NavRoute, type NavStep,
} from '../data/navi';
import { clock, distM, kmText, minText, type P } from '../data/resa';
import { shared, tokens } from '../styles';

export interface NavTarget {
  lat: number;
  lon: number;
  name: string;
  /** Hur länge man stannar (minuter), för ankomsttiden till målet. */
  stay?: number;
}

const ARROWS = {
  left: svg`<path d="M30 40V22a4 4 0 0 0-4-4H12" /><path d="M18 10l-8 8 8 8" />`,
  right: svg`<path d="M18 40V22a4 4 0 0 1 4-4h14" /><path d="M30 10l8 8-8 8" />`,
  'slight-left': svg`<path d="M28 40V26L16 14" /><path d="M14 24V12h12" />`,
  'slight-right': svg`<path d="M20 40V26l12-12" /><path d="M22 12h12v12" />`,
  uturn: svg`<path d="M16 40V18a8 8 0 0 1 16 0v14" /><path d="M24 26l8 8 8-8" />`,
  straight: svg`<path d="M24 42V8" /><path d="M14 18l10-10 10 10" />`,
  round: svg`<circle cx="24" cy="28" r="8" /><path d="M24 20V6" /><path d="M17 12l7-7 7 7" /><path d="M24 36v6" />`,
  arrive: svg`<path d="M24 44s-12-12-12-22a12 12 0 0 1 24 0c0 10-12 22-12 22z" /><circle cx="24" cy="22" r="4" />`,
} as const;

/**
 * Navigering sväng för sväng, i helskärm i telefonen. Följer telefonens GPS,
 * säger instruktionerna med svensk röst och räknar om vägen om man kör fel.
 * Webbsidan måste vara öppen och skärmen på (skärmen hålls vaken under resan).
 */
export class ChNavi extends LitElement {
  static properties = {
    route: { state: true },
    pos: { state: true },
    along: { state: true },
    k: { state: true },
    muted: { state: true },
    overview: { state: true },
    msg: { state: true },
    done: { state: true },
    speed: { state: true },
  };
  targets: NavTarget[] = [];
  sim = false;
  route: NavRoute | null = null;
  pos: P | null = null;
  along = 0;
  k = 1;
  muted = false;
  overview = false;
  msg = 'Väntar på telefonens position …';
  done = false;
  speed = 0;

  private left: NavTarget[] = [];
  private watch?: number;
  private simTimer?: number;
  private lock?: { release(): Promise<void> } | null;
  private map?: L.Map;
  private layer?: L.LayerGroup;
  private me?: L.Marker;
  private hint = 0;
  private said = new Set<string>();
  private off = new OffRoute();
  private version = 0;
  private routing = false;
  private lastFix?: { p: P; t: number };
  private legDone = 0;
  private voice?: SpeechSynthesisVoice;

  static styles = [
    tokens,
    shared,
    unsafeCSS(leafletCss),
    css`
      :host { position: fixed; inset: 0; z-index: 9000; display: flex; flex-direction: column; background: var(--bg); color: var(--text); }
      .map { flex: 1; min-height: 0; background: #1d1c1a; }
      .map .leaflet-tile-pane { filter: invert(1) hue-rotate(180deg) brightness(0.85) contrast(0.85) saturate(0.35); }
      .leaflet-container { background: #1d1c1a; font: inherit; }
      .leaflet-control-attribution { font-size: 10px !important; }
      .banner { position: absolute; top: 0; left: 0; right: 0; z-index: 500; padding: calc(env(safe-area-inset-top, 0px) + 12px) 14px 14px; background: #24221f; box-shadow: 0 4px 20px rgba(0,0,0,.45); display: grid; grid-template-columns: 72px 1fr; gap: 4px 14px; align-items: center; }
      .banner svg { width: 72px; height: 72px; fill: none; stroke: var(--text); stroke-width: 4; stroke-linecap: round; stroke-linejoin: round; grid-row: span 2; }
      .dist { font-size: 40px; line-height: 1; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
      .ins { font-size: 21px; line-height: 1.25; }
      .then { grid-column: 1 / -1; font-size: 16px; color: var(--text2); border-top: 1px solid #3a3733; padding-top: 8px; margin-top: 6px; }
      .wait { font-size: 20px; grid-column: 1 / -1; }
      .bottom { padding: 12px 14px calc(env(safe-area-inset-bottom, 0px) + 12px); background: #24221f; display: flex; flex-direction: column; gap: 10px; box-shadow: 0 -4px 20px rgba(0,0,0,.4); z-index: 500; }
      .eta { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
      .eta .t { font-size: 28px; font-variant-numeric: tabular-nums; }
      .eta .r { font-size: 17px; color: var(--text2); }
      .next { font-size: 16px; color: var(--text2); }
      .btns { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
      .btns button { min-height: 52px; font-size: 16px; }
      .me { width: 22px; height: 22px; border-radius: 50%; background: #d97757; box-shadow: 0 0 0 4px rgba(217,119,87,.35), 0 0 0 7px #1c1b19; }
      .stop { width: 24px; height: 24px; border-radius: 50%; background: #e8e4dc; color: #1a1714; display: grid; place-items: center; font: 600 13px Inter, system-ui, sans-serif; box-shadow: 0 0 0 3px #1c1b19; }
      .stop.end { background: #d97757; }
      .done { font-size: 26px; grid-column: 1 / -1; }
    `,
  ];

  connectedCallback(): void {
    super.connectedCallback();
    this.left = [...this.targets];
    document.documentElement.style.overflow = 'hidden';
    // Rösten måste starta i samma tryck som öppnade navigeringen (iOS).
    this.pickVoice();
    this.say(`Navigering till ${this.targets[this.targets.length - 1]?.name ?? 'målet'}.`, true);
    void this.keepAwake();
    document.addEventListener('visibilitychange', this.onVisible);
    if (!('geolocation' in navigator)) {
      this.msg = 'Telefonen ger ingen position i den här webbläsaren.';
      return;
    }
    if (this.sim) {
      navigator.geolocation.getCurrentPosition((p) => this.startSim([p.coords.latitude, p.coords.longitude]), () => (this.msg = 'Ingen position för simuleringen.'));
      return;
    }
    this.watch = navigator.geolocation.watchPosition(
      (p) => this.onFix([p.coords.latitude, p.coords.longitude], p.coords.accuracy, p.coords.speed),
      (e) => (this.msg = e.code === 1 ? 'Tillåt platsen för den här sidan i Safari (aA › Webbplatsinställningar › Plats) för att navigera.' : 'Telefonen hittar ingen position just nu.'),
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20_000 },
    );
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.watch !== undefined) navigator.geolocation.clearWatch(this.watch);
    window.clearInterval(this.simTimer);
    void this.lock?.release().catch(() => undefined);
    document.removeEventListener('visibilitychange', this.onVisible);
    window.speechSynthesis?.cancel();
    this.map?.remove();
    document.documentElement.style.overflow = '';
  }

  private onVisible = () => {
    if (document.visibilityState === 'visible') void this.keepAwake();
  };

  private async keepAwake() {
    try {
      const wl = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
      this.lock = (await wl?.request('screen')) ?? null;
    } catch {
      /* skärmen kan somna; navigeringen fortsätter när den tänds */
    }
  }

  private pickVoice() {
    const s = window.speechSynthesis;
    if (!s) return;
    const pick = () => {
      const v = s.getVoices();
      this.voice = v.find((x) => x.lang === 'sv-SE' && /Alva|Klara|Oskar/.test(x.name)) ?? v.find((x) => x.lang?.startsWith('sv')) ?? undefined;
    };
    pick();
    s.addEventListener?.('voiceschanged', pick);
  }

  private say(text: string, force = false) {
    const s = window.speechSynthesis;
    if (!s || (this.muted && !force)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'sv-SE';
    if (this.voice) u.voice = this.voice;
    u.rate = 1.02;
    s.cancel();
    s.speak(u);
  }

  // ---- position och väg -------------------------------------------------------------
  private async reroute(from: P) {
    if (this.routing || !this.left.length) return;
    this.routing = true;
    const first = !this.route;
    if (!first) this.msg = 'Räknar om vägen …';
    try {
      const r = await navRoute([from, ...this.left.map((t) => [t.lat, t.lon] as P)]);
      this.route = r;
      this.version++;
      this.legDone = 0;
      this.hint = 0;
      this.said.clear();
      this.msg = '';
      this.drawRoute();
      if (first) {
        const s = r.steps[1];
        if (s) this.say(`${minText(r.durationS / 60)}, ${kmText(r.distanceM)}. ${s.type === 'arrive' ? '' : `${distText(s.at)}, ${instruction(s, this.stopName(s))}.`}`);
      } else this.say('Ny väg.');
    } catch (err) {
      this.msg = `${(err as Error).message} Försöker igen …`;
    } finally {
      this.routing = false;
    }
  }

  private stopName(s: NavStep): string | undefined {
    return s.type === 'arrive' ? this.left[s.leg]?.name : undefined;
  }

  private onFix(p: P, accuracy = 10, speed: number | null = null) {
    const now = Date.now();
    if (speed === null || Number.isNaN(speed)) speed = this.lastFix ? distM(this.lastFix.p, p) / Math.max(0.5, (now - this.lastFix.t) / 1000) : 0;
    this.lastFix = { p, t: now };
    this.speed = this.speed * 0.6 + (speed ?? 0) * 0.4;
    this.pos = p;
    this.moveMe(p);
    const r = this.route;
    if (!r) {
      void this.reroute(p);
      return;
    }
    if (this.done) return;
    const f = project(r, p, this.hint);
    this.hint = f.i;
    if (this.off.check(f.off, accuracy, now)) {
      void this.reroute(p);
      return;
    }
    this.along = f.along;
    // Framme vid ett stopp på vägen?
    while (this.legDone < r.legEnds.length - 1 && f.along >= r.legEnds[this.legDone] - 40) {
      const t = this.left[this.legDone];
      const next = this.left[this.legDone + 1];
      this.legDone++;
      this.say(`Du är framme vid ${t.name}.${next ? ` Sedan vidare mot ${next.name}.` : ''}`);
    }
    if (f.along >= r.distanceM - 30) {
      this.done = true;
      this.say(`Du är framme vid ${this.left[this.left.length - 1]?.name ?? 'målet'}.`);
      void this.lock?.release().catch(() => undefined);
      return;
    }
    this.k = nextStep(r, f.along);
    const s = r.steps[this.k];
    const dist = s.at - f.along;
    const prevAt = r.steps[this.k - 1]?.at ?? 0;
    const phase = cue(dist, this.speed, s.at - prevAt);
    const key = `${this.version}:${this.k}:`;
    if (phase && !this.said.has(key + phase) && !this.said.has(key + 'now')) {
      this.said.add(key + phase);
      const text = instruction(s, this.stopName(s));
      const after = r.steps[this.k + 1];
      const soon = phase === 'now' && after && after.at - s.at < 150 && after.type !== 'arrive' ? `, sedan ${instruction(after).toLowerCase()}` : '';
      this.say(phase === 'now' ? text + soon : `${distText(dist)}, ${text.charAt(0).toLowerCase()}${text.slice(1)}`);
    }
    if (!this.overview) this.follow(p);
  }

  private startSim(start: P) {
    let at = 0;
    const tick = () => {
      const r = this.route;
      if (!r) {
        this.onFix(start, 5, 0);
        return;
      }
      at = Math.min(r.distanceM, at + 120);
      let i = 0;
      while (i < r.cum.length - 2 && r.cum[i + 1] < at) i++;
      const a = r.coords[i];
      const b = r.coords[i + 1] ?? a;
      const k = (at - r.cum[i]) / Math.max(1, r.cum[i + 1] - r.cum[i]);
      this.onFix([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], 5, 25);
      if (this.done) window.clearInterval(this.simTimer);
    };
    tick();
    this.simTimer = window.setInterval(tick, 400);
  }

  // ---- kartan -----------------------------------------------------------------------
  protected firstUpdated(): void {
    const el = this.renderRoot.querySelector('.map') as HTMLElement;
    this.map = L.map(el, { zoomControl: false, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(this.map);
    this.layer = L.layerGroup().addTo(this.map);
    const t = this.targets[this.targets.length - 1];
    this.map.setView(t ? [t.lat, t.lon] : [57.7, 14.1], 12);
    this.map.on('dragstart', () => (this.overview = true));
  }

  private drawRoute() {
    const r = this.route;
    if (!r || !this.layer || !this.map) return;
    this.layer.clearLayers();
    L.polyline(r.coords, { color: '#1c1b19', weight: 12, opacity: 0.85, interactive: false }).addTo(this.layer);
    L.polyline(r.coords, { color: '#d97757', weight: 7, interactive: false }).addTo(this.layer);
    this.left.forEach((t, i) =>
      L.marker([t.lat, t.lon], {
        icon: L.divIcon({ className: '', iconSize: [24, 24], iconAnchor: [12, 12], html: `<div class="stop${i === this.left.length - 1 ? ' end' : ''}">${i === this.left.length - 1 ? '' : i + 1}</div>` }),
        interactive: false,
      }).addTo(this.layer!),
    );
    if (this.overview) this.fitAll();
  }

  private moveMe(p: P) {
    if (!this.map) return;
    if (!this.me) this.me = L.marker(p, { icon: L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: '<div class="me"></div>' }), interactive: false, zIndexOffset: 1000 }).addTo(this.map);
    else this.me.setLatLng(p);
  }

  private follow(p: P) {
    // Längre fram syns i högre fart.
    const z = this.speed > 22 ? 14 : this.speed > 12 ? 15 : 16;
    this.map?.setView(p, z, { animate: true, duration: 0.6 } as L.ZoomPanOptions);
  }

  private fitAll() {
    const r = this.route;
    if (!r || !this.map) return;
    this.map.fitBounds(L.latLngBounds(r.coords.slice(this.hint)), { paddingTopLeft: [24, 170], paddingBottomRight: [24, 24] });
  }

  private toggleOverview() {
    this.overview = !this.overview;
    if (this.overview) this.fitAll();
    else if (this.pos) this.follow(this.pos);
  }

  private stop() {
    this.remove();
  }

  // ---- vyn --------------------------------------------------------------------------
  private banner() {
    const r = this.route;
    if (this.done) return html`<div class="banner" role="status"><svg viewBox="0 0 48 48" aria-hidden="true">${ARROWS.arrive}</svg><div class="done">Framme vid ${this.left[this.left.length - 1]?.name}</div></div>`;
    if (!r || this.msg) return html`<div class="banner" role="status"><div class="wait">${this.msg || 'Räknar fram vägen …'}</div></div>`;
    const s = r.steps[this.k];
    const dist = s.at - this.along;
    const after = r.steps[this.k + 1];
    return html`<div class="banner" role="status" aria-live="polite">
      <svg viewBox="0 0 48 48" aria-hidden="true">${ARROWS[arrowOf(s)]}</svg>
      <div class="dist">${distShort(dist)}</div>
      <div class="ins">${instruction(s, this.stopName(s))}</div>
      ${after && after.at - s.at < 400 ? html`<div class="then">Sedan: ${instruction(after, this.stopName(after))}</div>` : nothing}
    </div>`;
  }

  render() {
    const r = this.route;
    const rest = r ? remainingS(r, this.along) : 0;
    const stays = this.left.slice(this.legDone, -1).reduce((m, t) => m + (t.stay ?? 0), 0);
    const nextStop = r && this.legDone < this.left.length - 1 ? this.left[this.legDone] : null;
    const arriveT = r?.steps.filter((s) => s.leg === this.legDone && s.type === 'arrive').pop()?.t ?? 0;
    const toNext = nextStop && r ? arriveT - (r.durationS - rest) : 0;
    return html`
      ${this.banner()}
      <div class="map" aria-label="Kartan"></div>
      <div class="bottom">
        ${r
          ? html`<div class="eta"><span class="t">Framme ${clock(Date.now() + (rest + stays * 60) * 1000)}</span>
              <span class="r">${minText(rest / 60)} · ${kmText(Math.max(0, r.distanceM - this.along))}</span></div>
              ${nextStop ? html`<span class="next">Nästa stopp: ${nextStop.name}, ca ${clock(Date.now() + Math.max(0, toNext) * 1000)}</span>` : nothing}`
          : nothing}
        <div class="btns">
          <button class="btn2" aria-pressed=${this.muted ? 'true' : 'false'} @click=${() => { this.muted = !this.muted; if (this.muted) window.speechSynthesis?.cancel(); }}>${this.muted ? 'Ljud på' : 'Ljud av'}</button>
          <button class="btn2" @click=${() => this.toggleOverview()}>${this.overview ? 'Följ' : 'Översikt'}</button>
          <button class="btn1" @click=${() => this.stop()}>Avsluta</button>
        </div>
      </div>`;
  }
}

customElements.define('ch-navi', ChNavi);
