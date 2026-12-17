import { LitElement, css, html, nothing, svg, unsafeCSS } from 'lit';
import type { GeoJSONSource, Map as MlMap, Marker, StyleSpecification } from 'maplibre-gl';
import mlCss from 'maplibre-gl/dist/maplibre-gl.css?inline';
import mlWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
  OffRoute, arrowOf, cue, distShort, distText, instruction, lerpAngle, navRoute, nextStep, pointAt, project, remainingS,
  routeBearing, roadName, bearing, type NavRoute, type NavStep,
} from '../data/navi';
import { ResaClient, clock, distM, kmText, minText, type P, type TvSituation } from '../data/resa';
import { shared, tokens } from '../styles';

export interface NavTarget {
  lat: number;
  lon: number;
  name: string;
  /** Hur länge man stannar (minuter). */
  stay?: number;
  /** Varför Claude valde stoppet. */
  why?: string;
}

const STYLE = 'https://tiles.openfreemap.org/styles/dark';
const ACCENT = '#d97757';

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

const ll = (p: P): [number, number] => [p[1], p[0]];

/**
 * Navigering sväng för sväng i telefonen. Kartan är vriden i färdriktningen och
 * lutad, bilen ligger alltid mitt i bild och glider mjukt mellan GPS-positionerna.
 * Rösten läser svängarna på svenska, hastighetsgränsen och Trafikverkets händelser
 * längs vägen visas, och vägen räknas om om man kör fel.
 */
export class ChNavi extends LitElement {
  static properties = {
    route: { state: true },
    along: { state: true },
    k: { state: true },
    muted: { state: true },
    follow: { state: true },
    overview: { state: true },
    msg: { state: true },
    done: { state: true },
    kmh: { state: true },
    limit: { state: true },
    events: { state: true },
    arrived: { state: true },
    legDone: { state: true },
  };
  targets: NavTarget[] = [];
  sim = false;
  route: NavRoute | null = null;
  along = 0;
  k = 1;
  muted = false;
  follow = true;
  overview = false;
  msg = 'Väntar på telefonens position …';
  done = false;
  kmh = 0;
  limit: number | null = null;
  events: (TvSituation & { atM: number })[] = [];
  arrived: NavTarget | null = null;
  legDone = 0;

  private left: NavTarget[] = [];
  private watch?: number;
  private simTimer?: number;
  private lock?: { release(): Promise<void> } | null;
  private map?: MlMap;
  private ready = false;
  private markers: Marker[] = [];
  private hint = 0;
  private said = new Set<string>();
  private off = new OffRoute();
  private version = 0;
  private routing = false;
  private voice?: SpeechSynthesisVoice;
  private api = new ResaClient();
  // Senaste GPS-läget och det som visas (glider mellan lägena).
  private fix?: { p: P; t: number; along: number; onRoute: boolean; heading: number | null };
  private speed = 0;
  private show = { p: null as P | null, along: 0, bearing: 0, zoom: 16 };
  private raf = 0;
  private lastFrame = 0;
  private lastPaint = 0;
  private limitAt?: { p: P; t: number };
  private arrivedAt = 0;

  static styles = [
    tokens,
    shared,
    unsafeCSS(mlCss),
    css`
      :host { position: fixed; inset: 0; z-index: 9000; background: #141312; color: var(--text); overflow: hidden; }
      .map { position: absolute; inset: 0; }
      .maplibregl-ctrl-attrib { font-size: 10px; background: rgba(20,19,18,.6) !important; color: #8b857b; }
      .maplibregl-ctrl-attrib a { color: #8b857b; }
      .glass { background: rgba(32, 30, 28, 0.86); backdrop-filter: blur(18px) saturate(1.3); -webkit-backdrop-filter: blur(18px) saturate(1.3); border: 1px solid rgba(255,255,255,0.07); box-shadow: 0 10px 40px rgba(0,0,0,.45); }

      /* Nästa manöver */
      .banner { position: absolute; left: 10px; right: 10px; top: calc(env(safe-area-inset-top, 0px) + 10px); border-radius: 26px; overflow: hidden; z-index: 3; }
      .bmain { display: flex; gap: 14px; align-items: center; padding: 14px 16px 14px 14px; }
      .tile { flex: 0 0 76px; height: 76px; border-radius: 20px; background: ${unsafeCSS(ACCENT)}; display: grid; place-items: center; box-shadow: 0 6px 20px rgba(217,119,87,.35); }
      .tile svg { width: 54px; height: 54px; fill: none; stroke: #1a1714; stroke-width: 4.4; stroke-linecap: round; stroke-linejoin: round; }
      .btext { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .dist { font-size: 38px; line-height: 1; font-weight: 500; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
      .road { font-size: 20px; line-height: 1.2; color: var(--text); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
      .road .verb { color: var(--text2); }
      .bar { height: 4px; background: rgba(255,255,255,.07); }
      .bar i { display: block; height: 100%; background: ${unsafeCSS(ACCENT)}; transition: width .5s linear; }
      .then { display: flex; align-items: center; gap: 10px; padding: 9px 16px; font-size: 16px; color: var(--text2); background: rgba(0,0,0,.18); }
      .then svg { width: 22px; height: 22px; fill: none; stroke: var(--text2); stroke-width: 4; stroke-linecap: round; stroke-linejoin: round; }
      .wait { padding: 20px 18px; font-size: 19px; }

      /* Fart och gräns */
      .speed { position: absolute; left: 14px; z-index: 2; display: flex; flex-direction: column; gap: 10px; align-items: center; }
      .kmh { width: 66px; height: 66px; border-radius: 50%; display: grid; place-items: center; text-align: center; line-height: 1; }
      .kmh b { font-size: 26px; font-weight: 500; font-variant-numeric: tabular-nums; display: block; }
      .kmh small { font-size: 11px; color: var(--text2); letter-spacing: .05em; }
      .kmh.over { background: rgba(196, 64, 52, .92); }
      .kmh.over small { color: #fff; }
      .sign { width: 58px; height: 58px; border-radius: 50%; background: #fff; border: 7px solid #d32f2f; box-sizing: border-box; display: grid; place-items: center; color: #111; font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; box-shadow: 0 4px 14px rgba(0,0,0,.4); }

      /* Händelse framåt */
      .event { position: absolute; right: 12px; left: 92px; z-index: 2; border-radius: 18px; padding: 10px 14px; display: flex; gap: 10px; align-items: center; font-size: 15px; line-height: 1.3; }
      .event i { flex: 0 0 10px; height: 10px; border-radius: 5px; background: #e9c46a; }
      .event b { font-weight: 500; }

      /* Bilen */
      .puck { position: absolute; left: 0; top: 0; width: 48px; height: 48px; margin: -24px 0 0 -24px; z-index: 1; pointer-events: none; will-change: transform; }
      .puck svg { width: 48px; height: 48px; filter: drop-shadow(0 4px 10px rgba(0,0,0,.6)); }

      /* Följ igen */
      .recenter { position: absolute; left: 50%; transform: translateX(-50%); z-index: 3; min-height: 50px; padding: 0 22px; border-radius: 25px; border: 0; font: inherit; font-size: 17px; color: var(--text); cursor: pointer; }

      /* Framme vid ett stopp */
      .arrived { position: absolute; left: 12px; right: 12px; z-index: 4; border-radius: 24px; padding: 18px; display: flex; flex-direction: column; gap: 8px; }
      .arrived h3 { margin: 0; font-size: 22px; font-weight: 500; }
      .arrived p { margin: 0; font-family: var(--serif); font-size: 17px; line-height: 1.45; color: var(--text); }
      .arrived .muted { font-size: 15px; }

      /* Botten */
      .sheet { position: absolute; left: 0; right: 0; bottom: 0; z-index: 3; border-radius: 26px 26px 0 0; padding: 14px 16px calc(env(safe-area-inset-bottom, 0px) + 12px); display: flex; flex-direction: column; gap: 12px; }
      .row1 { display: flex; align-items: center; gap: 12px; }
      .eta { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
      .eta .t { font-size: 30px; font-weight: 500; font-variant-numeric: tabular-nums; letter-spacing: -0.01em; }
      .eta .l { font-size: 13px; color: var(--text3); text-transform: uppercase; letter-spacing: .06em; }
      .eta .r { font-size: 17px; color: var(--text2); }
      .ic { width: 52px; height: 52px; border-radius: 26px; border: 0; background: rgba(255,255,255,.08); color: var(--text); display: grid; place-items: center; cursor: pointer; }
      .ic svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
      .ic.end { background: #c44034; }
      .trip { position: relative; height: 22px; margin: 0 6px; }
      .trip .track { position: absolute; left: 0; right: 0; top: 9px; height: 4px; border-radius: 2px; background: rgba(255,255,255,.1); }
      .trip .fill { position: absolute; left: 0; top: 9px; height: 4px; border-radius: 2px; background: ${unsafeCSS(ACCENT)}; }
      .trip .dot { position: absolute; top: 4px; width: 14px; height: 14px; margin-left: -7px; border-radius: 50%; background: #3a3733; border: 2px solid #201e1c; }
      .trip .dot.done { background: ${unsafeCSS(ACCENT)}; }
      .trip .dot.end { background: #e8e4dc; }
      .trip .car { position: absolute; top: 1px; width: 20px; height: 20px; margin-left: -10px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 4px rgba(217,119,87,.5); }
      .next { font-size: 15px; color: var(--text2); display: flex; justify-content: space-between; gap: 10px; }
      .next span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .done { padding: 20px 18px; font-size: 24px; }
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
      (p) => this.onFix([p.coords.latitude, p.coords.longitude], p.coords.accuracy, p.coords.speed, p.coords.heading),
      (e) => (this.msg = e.code === 1 ? 'Tillåt platsen för den här sidan i Safari (aA › Webbplatsinställningar › Plats) för att navigera.' : 'Telefonen hittar ingen position just nu.'),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.watch !== undefined) navigator.geolocation.clearWatch(this.watch);
    window.clearInterval(this.simTimer);
    cancelAnimationFrame(this.raf);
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

  // ---- vägen ------------------------------------------------------------------------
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
      this.show.along = 0;
      this.drawRoute();
      void this.loadEvents(r);
      if (first) {
        const s = r.steps[1];
        this.say(`${minText(r.durationS / 60)}, ${kmText(r.distanceM)}.${s && s.type !== 'arrive' ? ` ${distText(s.at)}, ${lc(instruction(s, this.stopName(s)))}.` : ''}`);
      } else this.say('Ny väg.');
    } catch (err) {
      this.msg = `${(err as Error).message} Försöker igen …`;
    } finally {
      this.routing = false;
    }
  }

  /** Trafikverkets olyckor och vägarbeten längs vägen (om nyckeln finns på servern). */
  private async loadEvents(r: NavRoute) {
    try {
      const tv = await this.api.traffic(r.coords);
      this.events = tv.situations.map((s) => ({ ...s, atM: Number(s.at) * r.distanceM })).sort((a, b) => a.atM - b.atM);
    } catch {
      this.events = [];
    }
  }

  private stopName(s: NavStep): string | undefined {
    return s.type === 'arrive' ? this.left[s.leg]?.name : undefined;
  }

  private onFix(p: P, accuracy = 10, gpsSpeed: number | null = null, heading: number | null = null) {
    const now = Date.now();
    let speed = gpsSpeed;
    if (speed === null || Number.isNaN(speed)) speed = this.fix ? distM(this.fix.p, p) / Math.max(0.5, (now - this.fix.t) / 1000) : 0;
    this.speed = this.speed * 0.5 + speed * 0.5;
    this.kmh = Math.round(this.speed * 3.6);
    void this.checkLimit(p, heading ?? (this.fix ? bearing(this.fix.p, p) : null));
    const r = this.route;
    if (!r) {
      this.fix = { p, t: now, along: 0, onRoute: false, heading };
      void this.reroute(p);
      return;
    }
    if (this.done) return;
    const f = project(r, p, this.hint);
    this.hint = f.i;
    const onRoute = f.off < Math.max(35, Math.min(accuracy, 80));
    this.fix = { p, t: now, along: f.along, onRoute, heading: Number.isFinite(heading as number) ? heading : null };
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
      this.arrived = t;
      this.arrivedAt = f.along;
      this.say(`Du är framme vid ${t.name}.${t.stay ? ` Ni stannar ungefär ${t.stay} minuter.` : ''}${next ? ` Sedan vidare mot ${next.name}.` : ''}`);
    }
    if (this.arrived && f.along - this.arrivedAt > 400) this.arrived = null;
    if (f.along >= r.distanceM - 30) {
      this.done = true;
      this.arrived = null;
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
      const soon = phase === 'now' && after && after.at - s.at < 150 && after.type !== 'arrive' ? `, sedan ${lc(instruction(after))}` : '';
      this.say(phase === 'now' ? text + soon : `${distText(dist)}, ${lc(text)}`);
    } else {
      // Trafikverket: säg till en gång ungefär 3 km innan.
      const ev = this.events.find((e) => e.atM > f.along && e.atM - f.along < 3000);
      const ek = `ev:${ev?.id}`;
      if (ev && !this.said.has(ek)) {
        this.said.add(ek);
        this.say(`Obs, ${lc(ev.type || ev.header)} ${distText(ev.atM - f.along)}.`);
      }
    }
  }

  /** Hastighetsgränsen från OpenStreetMap, högst var 15:e sekund och efter 250 meter. */
  private async checkLimit(p: P, heading: number | null) {
    const now = Date.now();
    if (this.limitAt && (now - this.limitAt.t < 15_000 || distM(this.limitAt.p, p) < 250)) return;
    this.limitAt = { p, t: now };
    try {
      const res = await fetch('/resa/fartgrans', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lat: p[0], lon: p[1], heading }) });
      if (!res.ok) return;
      const d = (await res.json()) as { maxspeed: number | null };
      this.limit = d.maxspeed;
    } catch {
      /* visa ingen gräns hellre än fel gräns */
    }
  }

  private startSim(start: P) {
    let at = 0;
    const tick = () => {
      const r = this.route;
      if (!r) {
        this.onFix(start, 5, 0);
        return;
      }
      at = Math.min(r.distanceM, at + 25);
      this.onFix(pointAt(r, at), 5, 25, null);
      if (this.done) window.clearInterval(this.simTimer);
    };
    tick();
    this.simTimer = window.setInterval(tick, 1000);
  }

  // ---- kartan -----------------------------------------------------------------------
  protected async firstUpdated() {
    const ml = await import('maplibre-gl');
    ml.setWorkerUrl(mlWorker);
    this.markerCtor = ml.Marker;
    const el = this.renderRoot.querySelector('.map') as HTMLElement;
    const style = await this.mapStyle();
    const t = this.targets[this.targets.length - 1];
    const map = new ml.Map({
      container: el,
      style,
      center: t ? [t.lon, t.lat] : [14.1, 57.7],
      zoom: 11,
      pitch: 0,
      attributionControl: { compact: true },
      pitchWithRotate: true,
      fadeDuration: 0,
    });
    this.map = map;
    map.on('load', () => {
      this.ready = true;
      this.drawRoute();
      this.pad();
    });
    // Drar man i kartan slutar den följa bilen tills man trycker på Följ.
    for (const ev of ['dragstart', 'rotatestart', 'pitchstart'] as const) map.on(ev, (e: { originalEvent?: unknown }) => { if (e.originalEvent) this.follow = false; });
    map.on('zoomstart', (e: { originalEvent?: unknown }) => { if (e.originalEvent) this.follow = false; });
    window.addEventListener('resize', () => this.pad());
    this.raf = requestAnimationFrame(this.frame);
  }

  private async mapStyle(): Promise<StyleSpecification> {
    const s = (await (await fetch(STYLE)).json()) as StyleSpecification;
    type Layer = StyleSpecification['layers'][number];
    const layers = s.layers.flatMap((l): Layer[] => {
      if (l.id === 'background') return [{ id: 'background', type: 'background', paint: { 'background-color': '#171615' } }];
      if (l.id === 'water' && l.type === 'fill') return [{ ...l, paint: { ...l.paint, 'fill-color': '#1b2630' } }];
      // Husen i 3D när man är nära.
      if (l.id === 'building')
        return [{
          id: 'building-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14,
          paint: {
            'fill-extrusion-color': '#2b2926',
            'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
            'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
            'fill-extrusion-opacity': 0.85,
          },
        } as unknown as Layer];
      return [l];
    });
    return { ...s, layers };
  }

  /** Bilen ligger mitt i den del av kartan som syns mellan bannern och botten, lite nedanför mitten. */
  private pad() {
    const map = this.map;
    if (!map) return;
    const h = this.getBoundingClientRect().height || innerHeight;
    const top = (this.renderRoot.querySelector('.banner') as HTMLElement | null)?.getBoundingClientRect().bottom ?? 120;
    const sheet = this.renderRoot.querySelector('.sheet') as HTMLElement | null;
    const bottom = sheet ? h - sheet.getBoundingClientRect().top : 160;
    const free = Math.max(100, h - top - bottom);
    // Mer av vägen framför bilen än bakom.
    const pad = { top: Math.round(top + free * 0.35), bottom: Math.round(bottom), left: 0, right: 0 };
    const key = `${pad.top}:${pad.bottom}`;
    if (key === this.padKey || this.padKey === 'overview') return;
    this.padKey = key;
    map.setPadding(pad);
  }

  private drawRoute() {
    const map = this.map;
    const r = this.route;
    if (!map || !this.ready || !r) return;
    const data = { type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: r.coords.map(ll) } };
    const src = map.getSource('route') as GeoJSONSource | undefined;
    if (src) src.setData(data);
    else {
      map.addSource('route', { type: 'geojson', data, lineMetrics: true });
      const before = map.getLayer('highway_name_other') ? 'highway_name_other' : undefined;
      map.addLayer({ id: 'route-glow', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ACCENT, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 10, 16, 30], 'line-blur': 12, 'line-opacity': 0.35 } }, before);
      map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0f0e0d', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 6, 16, 18] } }, before);
      map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ACCENT, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 4, 16, 12] } }, before);
    }
    this.paintProgress(0);
    for (const m of this.markers) m.remove();
    this.markers = this.left.map((t, i) => {
      const end = i === this.left.length - 1;
      const el = document.createElement('div');
      el.innerHTML = end
        ? `<svg width="40" height="48" viewBox="0 0 40 48"><path d="M20 46s-16-15-16-27a16 16 0 0 1 32 0c0 12-16 27-16 27z" fill="${ACCENT}" stroke="#141312" stroke-width="3"/><circle cx="20" cy="19" r="6" fill="#141312"/></svg>`
        : `<div style="width:30px;height:30px;border-radius:50%;background:#e8e4dc;color:#141312;display:grid;place-items:center;font:600 15px Inter,system-ui;box-shadow:0 0 0 4px #141312,0 4px 12px rgba(0,0,0,.5)">${i + 1}</div>`;
      return new (this.markerCtor!)({ element: el, anchor: end ? 'bottom' : 'center', pitchAlignment: 'viewport', rotationAlignment: 'viewport' }).setLngLat([t.lon, t.lat]).addTo(map);
    });
  }

  private markerCtor?: typeof Marker;
  private padKey = '';
  protected updated() {
    // Bannerns höjd styr var farten och händelserna ligger, och var bilen hamnar i bild.
    const b = this.renderRoot.querySelector('.banner') as HTMLElement | null;
    if (b) this.style.setProperty('--bh', `${Math.round(b.getBoundingClientRect().height)}px`);
    this.pad();
  }

  /** Den körda delen av vägen tonas bort. */
  private paintProgress(along: number) {
    const map = this.map;
    const r = this.route;
    if (!map || !r || !map.getLayer('route-line')) return;
    const f = Math.min(0.9999, Math.max(0.0001, along / (r.distanceM || 1)));
    const grad = ['step', ['line-progress'], 'rgba(120,114,106,0.0)', f, ACCENT];
    map.setPaintProperty('route-line', 'line-gradient', grad as never);
    map.setPaintProperty('route-casing', 'line-gradient', ['step', ['line-progress'], 'rgba(0,0,0,0)', f, '#0f0e0d'] as never);
    map.setPaintProperty('route-glow', 'line-gradient', ['step', ['line-progress'], 'rgba(0,0,0,0)', f, ACCENT] as never);
  }

  /** Varje bildruta: gissa var bilen är nu (fart × tid sedan senaste GPS) och låt kameran följa mjukt. */
  private frame = (ts: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (ts - (this.lastFrame || ts)) / 1000);
    this.lastFrame = ts;
    const map = this.map;
    const fix = this.fix;
    if (!map || !fix) return;
    const r = this.route;
    const s = this.show;
    const ease = 1 - Math.exp(-dt * 6);
    let carBearing = s.bearing;
    if (r && fix.onRoute && !this.done) {
      const pred = fix.along + this.speed * Math.min(1.5, (Date.now() - fix.t) / 1000);
      s.along = Math.abs(pred - s.along) > 300 ? pred : s.along + (pred - s.along) * ease;
      s.p = pointAt(r, s.along);
      carBearing = routeBearing(r, s.along, this.speed > 20 ? 90 : 45);
    } else {
      s.p = s.p ? [s.p[0] + (fix.p[0] - s.p[0]) * ease, s.p[1] + (fix.p[1] - s.p[1]) * ease] : fix.p;
      if (fix.heading !== null && this.speed > 2) carBearing = fix.heading;
    }
    s.bearing = lerpAngle(s.bearing, carBearing, 1 - Math.exp(-dt * 3));
    const wantZoom = this.speed > 25 ? 15.2 : this.speed > 14 ? 16 : 16.8;
    s.zoom += (wantZoom - s.zoom) * (1 - Math.exp(-dt * 1.5));
    if (this.follow && !this.overview) map.jumpTo({ center: ll(s.p), bearing: s.bearing, zoom: s.zoom, pitch: 58 });
    // Bilen: alltid ovanpå, pilen pekar i färdriktningen relativt kartan.
    const puck = this.renderRoot.querySelector('.puck') as HTMLElement | null;
    if (puck) {
      const pt = map.project(ll(s.p));
      puck.style.transform = `translate(${pt.x}px, ${pt.y}px) rotate(${s.bearing - map.getBearing()}deg) rotateX(${map.getPitch() * 0.6}deg)`;
    }
    if (ts - this.lastPaint > 500) {
      this.lastPaint = ts;
      this.paintProgress(s.along);
    }
  };

  private recenter() {
    this.follow = true;
    this.overview = false;
    this.padKey = '';
    this.pad();
  }

  private toggleOverview() {
    const map = this.map;
    const r = this.route;
    if (this.overview || !map || !r) {
      this.recenter();
      return;
    }
    this.overview = true;
    this.follow = false;
    let [w, s, e, n] = [180, 90, -180, -90];
    for (const [lat, lon] of r.coords.slice(this.hint)) [w, s, e, n] = [Math.min(w, lon), Math.min(s, lat), Math.max(e, lon), Math.max(n, lat)];
    const h = this.getBoundingClientRect().height || innerHeight;
    const top = Math.max(...['.banner', '.event'].map((q) => (this.renderRoot.querySelector(q) as HTMLElement | null)?.getBoundingClientRect().bottom ?? 120));
    const sheetTop = (this.renderRoot.querySelector('.sheet') as HTMLElement | null)?.getBoundingClientRect().top ?? h - 160;
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    this.padKey = 'overview';
    map.fitBounds([[w, s], [e, n]], { bearing: 0, pitch: 0, padding: { top: top + 40, bottom: h - sheetTop + 30, left: 90, right: 40 }, duration: 900 });
  }

  // ---- vyn --------------------------------------------------------------------------
  private banner() {
    const r = this.route;
    if (this.done)
      return html`<div class="banner glass" role="status"><div class="bmain"><div class="tile"><svg viewBox="0 0 48 48">${ARROWS.arrive}</svg></div>
        <div class="btext"><span class="dist" style="font-size:28px">Framme</span><span class="road">${this.left[this.left.length - 1]?.name}</span></div></div></div>`;
    if (!r || this.msg) return html`<div class="banner glass" role="status"><div class="wait">${this.msg || 'Räknar fram vägen …'}</div></div>`;
    const s = r.steps[this.k];
    const dist = Math.max(0, s.at - this.along);
    const segLen = Math.max(1, s.at - (r.steps[this.k - 1]?.at ?? 0));
    const after = r.steps[this.k + 1];
    const text = instruction(s, this.stopName(s));
    const road = s.type === 'arrive' ? this.stopName(s) ?? '' : roadName(s) || (s.destinations ? s.destinations.split(',')[0] : '');
    // Vägnamnet stort, verbet litet: "Sväng höger" + "väg 40".
    const verb = road && text.endsWith(road) ? text.slice(0, -road.length).replace(/ (in på|mot|till|på)\s*$/, '') : text;
    return html`<div class="banner glass" role="status" aria-live="polite">
      <div class="bmain">
        <div class="tile"><svg viewBox="0 0 48 48" aria-hidden="true">${ARROWS[arrowOf(s)]}</svg></div>
        <div class="btext">
          <span class="dist">${distShort(dist)}</span>
          <span class="road">${road && verb !== text ? html`<span class="verb">${verb} ·</span> ${road}` : text}</span>
        </div>
      </div>
      <div class="bar"><i style="width:${Math.round(Math.min(1, Math.max(0, 1 - dist / Math.min(segLen, 2000))) * 100)}%"></i></div>
      ${after && after.at - s.at < 500 ? html`<div class="then"><svg viewBox="0 0 48 48">${ARROWS[arrowOf(after)]}</svg><span>Sedan ${lc(instruction(after, this.stopName(after)))}</span></div>` : nothing}
    </div>`;
  }

  private sheet() {
    const r = this.route;
    if (!r) return html`<div class="sheet glass"><div class="row1"><span class="eta"><span class="r">Navigering till ${this.targets[this.targets.length - 1]?.name}</span></span>${this.buttons()}</div></div>`;
    const rest = remainingS(r, this.along);
    const stays = this.left.slice(this.legDone, -1).reduce((m, t) => m + (t.stay ?? 0), 0);
    const nextStop = this.legDone < this.left.length - 1 ? this.left[this.legDone] : null;
    const arriveT = r.steps.filter((s) => s.leg === this.legDone && s.type === 'arrive').pop()?.t ?? 0;
    const toNext = nextStop ? Math.max(0, arriveT - (r.durationS - rest)) : 0;
    const frac = (m: number) => `${Math.min(100, Math.max(0, (m / (r.distanceM || 1)) * 100))}%`;
    return html`<div class="sheet glass">
      <div class="row1">
        <div class="eta"><span><span class="l">Framme</span><br /><span class="t">${clock(Date.now() + (rest + stays * 60) * 1000)}</span></span>
          <span class="r">${minText(rest / 60)} · ${kmText(Math.max(0, r.distanceM - this.along))}</span></div>
        ${this.buttons()}
      </div>
      <div class="trip" aria-hidden="true">
        <div class="track"></div><div class="fill" style="width:${frac(this.along)}"></div>
        ${r.legEnds.map((m, i) => html`<div class="dot ${i === r.legEnds.length - 1 ? 'end' : ''} ${i < this.legDone ? 'done' : ''}" style="left:${frac(m)}"></div>`)}
        <div class="car" style="left:${frac(this.along)}"></div>
      </div>
      ${nextStop ? html`<div class="next"><span>Nästa stopp: ${nextStop.name}</span><span>${clock(Date.now() + toNext * 1000)}</span></div>` : nothing}
    </div>`;
  }

  private buttons() {
    return html`
      <button class="ic" aria-label=${this.muted ? 'Slå på rösten' : 'Stäng av rösten'} aria-pressed=${this.muted ? 'true' : 'false'} @click=${() => { this.muted = !this.muted; if (this.muted) window.speechSynthesis?.cancel(); }}>
        <svg viewBox="0 0 24 24"><path d="M11 5L6 9H3v6h3l5 4z" />${this.muted ? svg`<path d="M22 9l-6 6M16 9l6 6" />` : svg`<path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />`}</svg></button>
      <button class="ic" aria-label=${this.overview ? 'Följ bilen' : 'Visa hela vägen'} @click=${() => this.toggleOverview()}>
        <svg viewBox="0 0 24 24">${this.overview ? svg`<path d="M12 2l7 19-7-4-7 4z" />` : svg`<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z" /><path d="M9 4v14M15 6v14" />`}</svg></button>
      <button class="ic end" aria-label="Avsluta navigeringen" @click=${() => this.remove()}>
        <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg></button>`;
  }

  render() {
    const top = 'calc(env(safe-area-inset-top, 0px) + 10px + var(--bh, 130px))';
    const ev = this.route ? this.events.find((e) => e.atM > this.along && e.atM - this.along < 20_000) : undefined;
    const over = this.limit !== null && this.kmh > this.limit + 4;
    return html`
      <div class="map" aria-label="Kartan"></div>
      <div class="puck" aria-hidden="true" style=${this.fix ? '' : 'display:none'}>
        <svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="rgba(217,119,87,.18)" /><path d="M24 8l12 30-12-7-12 7z" fill="#fff" stroke="#141312" stroke-width="2.5" stroke-linejoin="round" /></svg>
      </div>
      ${this.banner()}
      ${this.route && !this.done
        ? html`<div class="speed" style="top:calc(${top} + 12px)">
            <div class="kmh glass ${over ? 'over' : ''}"><span><b>${this.kmh}</b><small>KM/H</small></span></div>
            ${this.limit ? html`<div class="sign" aria-label=${`Hastighetsgräns ${this.limit}`}>${this.limit}</div>` : nothing}
          </div>`
        : nothing}
      ${ev ? html`<div class="event glass" style="top:calc(${top} + 12px)" role="status"><i></i><span><b>${ev.type || ev.header}</b>${ev.road ? ` · väg ${ev.road}` : ''} · ${distShort(ev.atM - this.along)}${ev.where ? html`<br /><span class="muted">${ev.where}</span>` : nothing}</span></div>` : nothing}
      ${this.arrived
        ? html`<div class="arrived glass" style="bottom:calc(env(safe-area-inset-bottom, 0px) + 170px)" role="status">
            <h3>Framme vid ${this.arrived.name}</h3>
            ${this.arrived.stay ? html`<span class="muted">Planen: stanna ca ${this.arrived.stay} min. Navigeringen fortsätter när ni kör.</span>` : nothing}
            ${this.arrived.why ? html`<p>${this.arrived.why}</p>` : nothing}
            <button class="btn2 small" @click=${() => (this.arrived = null)}>Stäng</button>
          </div>`
        : nothing}
      ${!this.follow && !this.overview ? html`<button class="recenter glass" style="bottom:calc(env(safe-area-inset-bottom, 0px) + 160px)" @click=${() => this.recenter()}>Följ bilen</button>` : nothing}
      ${this.sheet()}`;
  }

}

const lc = (s: string) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

customElements.define('ch-navi', ChNavi);
