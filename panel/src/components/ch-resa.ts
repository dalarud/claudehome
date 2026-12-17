import { LitElement, css, html, nothing, unsafeCSS } from 'lit';
import L from 'leaflet';
import leafletCss from 'leaflet/dist/leaflet.css?inline';
import { drawTrip, routeCss, type TripView } from './route-layer';
import {
  ResaClient, assess, clock, googleVia, hhmm, kmText, minText, navUrl, routes, searchPlaces, tripFacts, weatherAlong,
  viaText, type Assessment, type CarInfo, type Dest, type P, type Place, type Route, type SavedPlan, type StopKind,
  type TripPlan, type TvReport,
} from '../data/resa';
import { navRoute, type NavRoute } from '../data/navi';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import type { ChNavi, NavTarget } from './ch-navi';
import './ch-navi';

const DEPART = [0, 30, 60, 120];
const toneLabel = { ok: 'Bra', obs: 'Obs', warn: 'Varning' } as const;
const kindLabel: Record<StopKind, string> = { mat: 'Mat', bad: 'Bad', laddning: 'Laddning', sevardhet: 'Sevärdhet', paus: 'Paus', mal: 'Framme' };
const EXAMPLE = 'T.ex. I morgon till Falun, vi åker 08.30. Vi vill äta runt 11–12, barnen gillar hamburgare eller pizza. Och bada någonstans på vägen.';

type Rec = { lang: string; interimResults: boolean; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void; start(): void; stop(): void };

/**
 * Resa: sök fritt eller välj ett sparat mål. Panelen räknar fram vägen och
 * bedömer den längs hela sträckan (väder, väglag, Trafikverket, bilens batteri).
 * Själva körningen öppnas i Apple Kartor, Google Maps eller Waze.
 */
export class ChResa extends LitElement {
  static properties = {
    phone: { type: Boolean },
    advise: { attribute: false },
    q: { state: true },
    results: { state: true },
    dests: { state: true },
    home: { state: true },
    car: { state: true },
    tvOn: { state: true },
    dest: { state: true },
    list: { state: true },
    sel: { state: true },
    depart: { state: true },
    a: { state: true },
    advice: { state: true },
    busy: { state: true },
    error: { state: true },
    editing: { state: true },
    naming: { state: true },
    fromGps: { state: true },
    asking: { state: true },
    ask: { state: true },
    steps: { state: true },
    plan: { state: true },
    planRoute: { state: true },
    claudeOn: { state: true },
    latest: { state: true },
    listening: { state: true },
  };
  phone = false;
  advise?: (facts: string) => Promise<string | null>;
  q = '';
  results: Place[] = [];
  dests: Dest[] = [];
  home: P | null = null;
  car: CarInfo | null = null;
  tvOn = false;
  dest: Place | null = null;
  list: Route[] = [];
  sel = 0;
  depart = 0;
  a: Assessment | null = null;
  advice = '';
  busy = '';
  error = '';
  editing = false;
  naming: string | null = null;
  fromGps: P | null = null;
  asking = false;
  ask = '';
  steps: string[] = [];
  plan: TripPlan | null = null;
  planRoute: NavRoute | null = null;
  claudeOn: boolean | null = null;
  latest: SavedPlan | null = null;
  listening = false;
  private rec?: Rec;

  private api = new ResaClient();
  private timer?: number;
  private run = 0;
  private map?: L.Map;
  private mapEl?: HTMLElement;
  private layer?: L.LayerGroup;
  private drawn = '';

  static styles = [
    tokens,
    shared,
    unsafeCSS(leafletCss),
    unsafeCSS(routeCss),
    css`
      :host { display: flex; flex-direction: column; gap: 14px; }
      .box { background: var(--surface); border-radius: 22px; padding: 18px; display: flex; flex-direction: column; gap: 12px; }
      .search { display: flex; align-items: center; gap: 8px; background: var(--surface2); border-radius: 16px; padding: 0 6px 0 16px; border: 1px solid var(--line); }
      .search:focus-within { border-color: var(--accent); }
      .search input { flex: 1; min-width: 0; min-height: 54px; border: 0; background: transparent; color: var(--text); font: inherit; font-size: 19px; outline: none; }
      .x { width: 44px; height: 44px; border-radius: 12px; border: 0; background: transparent; color: var(--text2); font-size: 22px; cursor: pointer; }
      .hits { display: flex; flex-direction: column; }
      .hit { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; text-align: left; min-height: 56px; justify-content: center; padding: 6px 8px; border: 0; border-bottom: 1px solid var(--divider); background: transparent; color: var(--text); font: inherit; font-size: 17px; cursor: pointer; }
      .hit:last-child { border-bottom: 0; }
      .hit .muted { font-size: 15px; }
      .chips { display: flex; flex-wrap: wrap; gap: 8px; }
      .chip { min-height: 48px; padding: 0 16px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text); font: inherit; font-size: 16px; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; max-width: 100%; }
      .chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .chip[aria-pressed='true'] { background: var(--text); color: var(--bg); border-color: var(--text); }
      .chip.edit { border-style: dashed; color: var(--text2); }
      .chip .del { color: var(--accent-text); font-size: 18px; }
      .top { display: flex; align-items: center; gap: 8px; }
      .dn { flex: 1; min-width: 0; font-size: 17px; color: var(--text2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .big { font-size: 44px; line-height: 1; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
      .big small { font-size: 18px; color: var(--text2); letter-spacing: 0; margin-left: 8px; }
      .sub { font-size: 15px; color: var(--text2); line-height: 1.45; }
      .seg { display: flex; gap: 6px; flex-wrap: wrap; }
      .seg .chip { min-height: 44px; padding: 0 14px; font-size: 15px; }
      .verdict { display: flex; align-items: center; gap: 10px; font-size: 18px; }
      .pill { font-size: 13px; letter-spacing: 0.04em; text-transform: uppercase; padding: 4px 10px; border-radius: 10px; background: var(--surface2); color: var(--text2); }
      .t-warn .pill { background: color-mix(in srgb, var(--accent) 25%, transparent); color: var(--accent-text); }
      .t-obs .pill { background: color-mix(in srgb, #e3b341 22%, transparent); color: #e9c46a; }
      .t-ok .pill { background: color-mix(in srgb, var(--ok) 22%, transparent); color: var(--ok); }
      ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
      li { display: flex; gap: 10px; font-size: 16px; line-height: 1.4; }
      li i { flex: 0 0 10px; height: 10px; border-radius: 5px; margin-top: 7px; background: var(--ok); }
      li.obs i { background: #e9c46a; }
      li.warn i { background: var(--accent); }
      .claude { font-family: var(--serif); font-size: 19px; line-height: 1.45; color: var(--text); border-left: 3px solid var(--accent); padding-left: 12px; }
      .nav { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
      .nav a { min-height: 52px; display: grid; place-items: center; border-radius: 14px; text-decoration: none; font-size: 16px; text-align: center; padding: 0 6px; }
      .nav a.btn1 { grid-column: 1 / -1; }
      .err { color: var(--accent-text); font-size: 15px; }
      .fine { font-size: 14px; color: var(--text3); line-height: 1.45; }
      .row { display: flex; gap: 8px; align-items: center; }
      .row input { flex: 1; min-width: 0; min-height: 48px; border-radius: 12px; border: 1px solid var(--line); background: var(--surface2); color: var(--text); font: inherit; font-size: 17px; padding: 0 12px; outline: none; }
      .small { min-height: 48px; padding: 0 14px; font-size: 15px; }
      :host([phone]) .big { font-size: 40px; }
      .rmap { height: 280px; border-radius: 16px; overflow: hidden; background: #1d1c1a; margin: 0 -4px; }
      .rmap .leaflet-tile-pane { filter: invert(1) hue-rotate(180deg) brightness(0.85) contrast(0.85) saturate(0.35); }
      .leaflet-container { background: #1d1c1a; font: inherit; }
      .hint { font-size: 14px; color: var(--text3); }
      .leaflet-control-attribution { font-size: 10px !important; line-height: 1.4; }
      .ask { display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 0 16px; border-radius: 16px; border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--line)); background: color-mix(in srgb, var(--accent) 8%, transparent); color: var(--text); font: inherit; font-size: 17px; cursor: pointer; text-align: left; }
      textarea { min-height: 120px; resize: vertical; border-radius: 14px; border: 1px solid var(--line); background: var(--surface2); color: var(--text); font: inherit; font-size: 17px; line-height: 1.45; padding: 12px 14px; outline: none; }
      textarea:focus { border-color: var(--accent); }
      .steps { display: flex; flex-direction: column; gap: 6px; font-size: 15px; color: var(--text2); }
      .steps span::before { content: '✓ '; color: var(--ok); }
      .steps span:last-child::before { content: '… '; color: var(--accent-text); }
      .tl { display: flex; flex-direction: column; }
      .tl .st { display: grid; grid-template-columns: 58px 28px 1fr; gap: 0 10px; padding: 8px 0; border-bottom: 1px solid var(--divider); }
      .tl .st:last-child { border-bottom: 0; }
      .tl time { font-size: 17px; font-variant-numeric: tabular-nums; color: var(--text); padding-top: 2px; }
      .tl b { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; font-size: 13px; font-weight: 600; background: var(--surface2); color: var(--text2); }
      .tl .st.mal b { background: var(--accent); color: #1a1714; }
      .tl .nm { font-size: 17px; line-height: 1.35; }
      .tl .why { grid-column: 3; font-size: 15px; color: var(--text2); line-height: 1.4; margin-top: 2px; }
      .tl .kind { font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text3); margin-right: 6px; }
      .idea { font-family: var(--serif); font-size: 17px; line-height: 1.45; }
      .idea::before { content: 'Idé: '; font-family: var(--sans, inherit); color: var(--accent-text); font-size: 14px; text-transform: uppercase; letter-spacing: 0.04em; }
      .mic[aria-pressed='true'] { background: var(--accent); color: #1a1714; border-color: var(--accent); }
    `,
  ];

  connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  private async load() {
    const [h, d, c, s, cs, lp] = await Promise.allSettled([this.api.home(), this.api.dests(), this.api.car(), this.api.status(), this.api.claudeStatus(), this.api.latestPlan()]);
    this.claudeOn = cs.status === 'fulfilled' ? cs.value.configured : null;
    // Senaste planen visas i ett dygn efter beräknad ankomst.
    if (lp.status === 'fulfilled' && lp.value.senaste && Date.now() - lp.value.senaste.at < 3 * 86_400_000) this.latest = lp.value.senaste;
    if (h.status === 'fulfilled' && h.value.home) this.home = [h.value.home.lat, h.value.home.lon];
    if (d.status === 'fulfilled') this.dests = d.value.mal.map((m) => ({ ...m, sub: m.sub ?? (m as unknown as { addr?: string }).addr ?? '' }));
    if (c.status === 'fulfilled') this.car = c.value;
    if (s.status === 'fulfilled') this.tvOn = s.value.configured;
    if (this.phone && 'geolocation' in navigator)
      navigator.geolocation.getCurrentPosition((p) => (this.fromGps = [p.coords.latitude, p.coords.longitude]), () => undefined, { timeout: 8000, maximumAge: 120_000 });
  }

  private from(): P | null {
    return this.phone && this.fromGps ? this.fromGps : this.home;
  }

  private onInput(v: string) {
    this.q = v;
    window.clearTimeout(this.timer);
    if (v.trim().length < 2) {
      this.results = [];
      return;
    }
    this.timer = window.setTimeout(async () => {
      try {
        this.results = await searchPlaces(v, this.from());
        this.error = this.results.length ? '' : 'Hittade inget med det namnet.';
      } catch (err) {
        this.error = (err as Error).message;
      }
    }, 350);
  }

  private async pick(p: Place) {
    const from = this.from();
    this.results = [];
    this.q = '';
    this.dest = p;
    this.list = [];
    this.a = null;
    this.advice = '';
    this.error = '';
    this.naming = null;
    (this.renderRoot.querySelector('input') as HTMLInputElement | null)?.blur();
    if (!from) {
      this.error = 'Panelen vet inte var hemmet ligger. Lägg ut huset på kartan först.';
      return;
    }
    this.busy = 'väg';
    try {
      this.list = await routes(from, [p.lat, p.lon]);
      this.sel = 0;
      await this.evaluate();
    } catch (err) {
      this.error = (err as Error).message;
    } finally {
      this.busy = '';
    }
  }

  /** Väder, Trafikverket och bedömning för vald väg och avresa. */
  private async evaluate() {
    const r = this.list[this.sel];
    const dest = this.dest;
    if (!r || !dest) return;
    const run = ++this.run;
    this.emitRoute();
    this.busy = 'läge';
    this.advice = '';
    const depart = Date.now() + this.depart * 60_000;
    const [wx, tv] = await Promise.allSettled([weatherAlong(r, depart), this.tvOn ? this.api.traffic(r.coords) : Promise.resolve(null as TvReport | null)]);
    if (run !== this.run) return;
    this.a = assess(r, wx.status === 'fulfilled' ? wx.value : [], tv.status === 'fulfilled' ? tv.value : null, this.car);
    if (wx.status === 'rejected') this.a.lines.push({ text: 'Vädret längs vägen gick inte att hämta.', tone: 'obs' });
    if (tv.status === 'rejected') this.a.lines.push({ text: `Trafikverket: ${(tv.reason as Error).message}`, tone: 'obs' });
    this.busy = '';
    if (this.advise) {
      this.busy = 'claude';
      const text = await this.advise(tripFacts(dest, r, this.a, depart)).catch(() => null);
      if (run !== this.run) return;
      this.advice = text ?? '';
      this.busy = '';
    }
  }

  /** Vägarna för kartan: restid på den snabbaste, skillnaden på de andra. */
  private tripView(): TripView | null {
    if (this.plan && this.planRoute) {
      const st = this.plan.stopp;
      const last = st[st.length - 1];
      return {
        routes: [this.planRoute.coords],
        labels: [''],
        sel: 0,
        dest: { name: last.namn, sub: '', lat: last.lat, lon: last.lon },
        from: this.planFrom(),
        stops: st.slice(0, -1).map((x) => ({ lat: x.lat, lon: x.lon, name: x.namn })),
      };
    }
    if (!this.dest || !this.list.length) return null;
    const best = this.list[0].durationS;
    return {
      routes: this.list.map((r) => r.coords),
      labels: this.list.map((r, i) => (i === 0 ? minText(r.durationS / 60) : `+${Math.max(1, Math.round((r.durationS - best) / 60))} min`)),
      sel: this.sel,
      dest: this.dest,
      from: this.from(),
    };
  }

  /** Välj en annan väg (från listan eller genom att trycka på kartan). */
  selectRoute(i: number) {
    if (i === this.sel || !this.list[i]) return;
    this.sel = i;
    void this.evaluate();
  }

  private emitRoute() {
    this.dispatchEvent(new CustomEvent('route', { detail: this.tripView(), bubbles: true, composed: true }));
  }

  protected updated(): void {
    if (!this.phone) return;
    const el = this.renderRoot.querySelector('.rmap') as HTMLElement | null;
    if (!el) {
      this.map?.remove();
      this.map = undefined;
      this.mapEl = undefined;
      this.drawn = '';
      return;
    }
    if (el !== this.mapEl) {
      this.map?.remove();
      this.mapEl = el;
      this.map = L.map(el, { zoomControl: false, attributionControl: true });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(this.map);
      this.layer = L.layerGroup().addTo(this.map);
      this.drawn = '';
    }
    const t = this.tripView();
    if (!t || !this.map || !this.layer) return;
    const key = JSON.stringify([t.routes.length, t.routes[0]?.[0], t.routes[0]?.length, t.dest.lat, t.dest.lon]);
    const bounds = drawTrip(this.layer, t, (i) => this.selectRoute(i));
    if (key !== this.drawn && bounds) {
      this.drawn = key;
      // Kartan får sin storlek först när kortet är utlagt; passa in vägen igen strax efter.
      const fit = () => {
        this.map?.invalidateSize();
        this.map?.fitBounds(bounds, { padding: [24, 24] });
      };
      requestAnimationFrame(fit);
      window.setTimeout(fit, 350);
    }
  }

  // ---- Claude planerar ---------------------------------------------------------------
  private planFrom(): P | null {
    return this.plan && this.planOrigin ? this.planOrigin : this.from();
  }
  private planOrigin: P | null = null;

  private async askClaude() {
    const text = this.ask.trim();
    const from = this.from();
    if (!text) return;
    if (!from) {
      this.error = 'Panelen vet inte var ni startar. Lägg ut huset på kartan eller tillåt platsen.';
      return;
    }
    this.rec?.stop();
    this.close();
    this.asking = false;
    this.steps = ['Läser önskemålen'];
    this.busy = 'plan';
    this.error = '';
    const run = ++this.run;
    try {
      const fromInfo = { lat: from[0], lon: from[1], name: this.phone && this.fromGps ? 'telefonens position' : 'hemma' };
      const plan = await this.api.plan(text, fromInfo, (s) => {
        if (run === this.run) this.steps = [...this.steps, s];
      });
      if (run !== this.run) return;
      this.latest = { at: Date.now(), request: text, from: fromInfo, plan };
      await this.showPlan(plan, from);
      this.ask = '';
    } catch (err) {
      if (run === this.run) this.error = (err as Error).message;
    } finally {
      if (run === this.run) {
        this.busy = '';
        this.steps = [];
      }
    }
  }

  private async showPlan(plan: TripPlan, from: P) {
    this.close();
    const run = this.run;
    this.plan = plan;
    this.planOrigin = from;
    this.planRoute = null;
    try {
      const r = await navRoute([from, ...plan.stopp.map((x) => [x.lat, x.lon] as P)]);
      if (run !== this.run) return;
      this.planRoute = r;
      this.emitRoute();
    } catch (err) {
      if (run === this.run) this.error = `Vägen genom stoppen: ${(err as Error).message}`;
    }
  }

  private listen() {
    const W = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Ctor) return;
    if (this.listening) {
      this.rec?.stop();
      return;
    }
    const rec = new Ctor();
    rec.lang = 'sv-SE';
    rec.interimResults = true;
    const before = this.ask ? this.ask.trim() + ' ' : '';
    rec.onresult = (e) => {
      this.ask = before + Array.from(e.results).map((r) => r[0].transcript).join(' ');
    };
    rec.onend = rec.onerror = () => (this.listening = false);
    this.rec = rec;
    this.listening = true;
    rec.start();
  }

  /** Navigering sväng för sväng i telefonen. */
  private navigate(targets: NavTarget[]) {
    const el = document.createElement('ch-navi') as ChNavi;
    el.targets = targets;
    el.home = this.home;
    el.sim = new URLSearchParams(location.search).has('navsim');
    document.body.append(el);
  }

  private close() {
    this.run++;
    this.plan = null;
    this.planRoute = null;
    this.dest = null;
    this.list = [];
    this.a = null;
    this.advice = '';
    this.busy = '';
    this.error = '';
    this.emitRoute();
  }

  private async saveDest(name: string) {
    const d = this.dest;
    if (!d || !name.trim()) return;
    const next = [...this.dests, { id: Math.random().toString(36).slice(2, 8), name: name.trim(), sub: d.sub || d.name, lat: d.lat, lon: d.lon }];
    try {
      this.dests = (await this.api.saveDests(next)).mal.map((m) => ({ ...m, sub: (m as unknown as { addr?: string }).addr ?? '' }));
      this.naming = null;
    } catch (err) {
      this.error = (err as Error).message;
    }
  }

  private async removeDest(id: string) {
    const next = this.dests.filter((d) => d.id !== id);
    this.dests = next;
    await this.api.saveDests(next).catch((err) => (this.error = (err as Error).message));
  }

  private saved(p: Place) {
    return this.dests.some((d) => Math.abs(d.lat - p.lat) < 0.0005 && Math.abs(d.lon - p.lon) < 0.0005);
  }

  private picker() {
    const home = this.home;
    const atHome = !!(this.phone && this.fromGps && home && Math.abs(this.fromGps[0] - home[0]) + Math.abs(this.fromGps[1] - home[1]) < 0.003);
    return html`<section class="box" aria-label="Vart ska du?">
      <label class="search">
        <input type="search" placeholder="Vart ska du?" aria-label="Sök resmål" enterkeyhint="search" autocomplete="off" .value=${this.q}
          @input=${(e: Event) => this.onInput((e.target as HTMLInputElement).value)}
          @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter' && this.results[0]) void this.pick(this.results[0]); }} />
        ${this.q ? html`<button class="x" aria-label="Rensa" @click=${() => { this.q = ''; this.results = []; this.error = ''; }}>×</button>` : nothing}
      </label>
      ${this.results.length
        ? html`<div class="hits">${this.results.map((p) => html`<button class="hit" @click=${() => this.pick(p)}><span>${p.name}</span>${p.sub ? html`<span class="muted">${p.sub}</span>` : nothing}</button>`)}</div>`
        : html`<div class="chips" role="group" aria-label="Sparade resmål">
            ${this.phone && home && !atHome ? html`<button class="chip" @click=${() => this.pick({ name: 'Hem', sub: '', lat: home[0], lon: home[1] })}><span>Hem</span></button>` : nothing}
            ${this.dests.map((d) => this.editing
              ? html`<button class="chip" aria-label=${`Ta bort ${d.name}`} @click=${() => this.removeDest(d.id)}><span>${d.name}</span><b class="del">×</b></button>`
              : html`<button class="chip" aria-pressed=${this.dest && this.dest.lat === d.lat && this.dest.lon === d.lon ? 'true' : 'false'} @click=${() => this.pick(d)}><span>${d.name}</span></button>`)}
            ${this.dests.length ? html`<button class="chip edit" @click=${() => (this.editing = !this.editing)}>${this.editing ? 'Klar' : 'Ändra'}</button>` : nothing}
          </div>
          ${!this.dests.length ? html`<span class="fine">Sök fritt på adress, plats eller företag. Mål ni åker till ofta kan sparas som knappar här, på panelen och i telefonen.</span>` : nothing}`}
      ${this.phone ? html`<span class="fine">Från ${this.fromGps ? 'din position' : 'hemmet'}.</span>` : nothing}
      ${this.asker()}
    </section>`;
  }

  private asker() {
    if (this.busy === 'plan') return nothing;
    const canMic = 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window;
    if (!this.asking)
      return html`<button class="ask" @click=${() => { this.asking = true; this.updateComplete.then(() => (this.renderRoot.querySelector('textarea') as HTMLTextAreaElement | null)?.focus()); }}>
          ${spark(22)}<span>Planera en längre resa med Claude</span></button>
        ${this.latest && !this.plan
          ? html`<button class="chip" @click=${() => this.showPlan(this.latest!.plan, [this.latest!.from.lat, this.latest!.from.lon])}><span>Senaste planen: ${this.latest.plan.titel}</span></button>`
          : nothing}`;
    if (this.claudeOn === false)
      return html`<span class="sub">Claude är inte påslaget för resor än. Slå på det på panelen under Kopplingar › Claude, så kan Claude planera här och i telefonerna.</span>
        <button class="btn2 small" @click=${() => (this.asking = false)}>Stäng</button>`;
    return html`<form style="display:flex;flex-direction:column;gap:10px" @submit=${(e: Event) => { e.preventDefault(); void this.askClaude(); }}>
      <textarea aria-label="Berätta om resan för Claude" placeholder=${EXAMPLE} .value=${this.ask} @input=${(e: Event) => (this.ask = (e.target as HTMLTextAreaElement).value)}></textarea>
      <div class="row">
        <button class="btn1" type="submit" style="flex:1" ?disabled=${!this.ask.trim()}>Planera</button>
        ${canMic ? html`<button class="btn2 small mic" type="button" aria-pressed=${this.listening ? 'true' : 'false'} @click=${() => this.listen()}>${this.listening ? 'Lyssnar …' : 'Tala'}</button>` : nothing}
        <button class="btn2 small" type="button" @click=${() => { this.asking = false; this.rec?.stop(); }}>Avbryt</button>
      </div>
      <span class="fine">Säg vart, när ni åker och vad ni vill hinna med. Claude räknar vägen, letar stopp längs den, kollar väder, väglag och bilens batteri, och lämnar en plan. Det tar ungefär en minut.</span>
    </form>`;
  }

  private planning() {
    return html`<section class="box" aria-label="Claude planerar" aria-busy="true">
      <div class="top"><span class="dn">${spark(18)} <span style="margin-left:6px">Claude planerar resan</span></span>
        <button class="x" aria-label="Avbryt" @click=${() => this.close()}>×</button></div>
      <div class="steps" aria-live="polite">${this.steps.map((x) => html`<span>${x}</span>`)}</div>
    </section>`;
  }

  private planView() {
    const p = this.plan!;
    const r = this.planRoute;
    const last = p.stopp[p.stopp.length - 1];
    const stopMin = p.stopp.reduce((m, x) => m + (x.typ === 'mal' ? 0 : x.minuter), 0);
    const targets: NavTarget[] = p.stopp.map((x) => ({ lat: x.lat, lon: x.lon, name: x.namn, stay: x.typ === 'mal' ? 0 : x.minuter, why: x.varfor }));
    return html`<section class="box" aria-label=${p.titel}>
      <div class="top"><span class="dn" style="color:var(--text);font-size:19px">${p.titel}</span>
        <button class="x" aria-label="Stäng planen" @click=${() => this.close()}>×</button></div>
      <p class="claude" style="margin:0">${p.sammanfattning}</p>
      <span class="sub">${hhmm(p.avresa)}–${hhmm(p.framme)}${r ? ` · ${kmText(r.distanceM)} · ${minText(r.durationS / 60)} körning` : ''}${stopMin ? ` · ${minText(stopMin)} stopp` : ''}</span>
      ${this.phone ? html`<div class="rmap" aria-label="Kartan med vägen och stoppen"></div>` : nothing}
      <div class="tl">
        <div class="st"><time>${hhmm(p.avresa)}</time><b>•</b><span class="nm">Avresa</span></div>
        ${p.stopp.map((x, i) => html`<div class="st ${x.typ}"><time>${hhmm(x.ankomst)}</time><b>${x.typ === 'mal' ? '★' : i + 1}</b>
          <span class="nm"><span class="kind">${kindLabel[x.typ]}</span>${x.namn}${x.minuter && x.typ !== 'mal' ? html` <span class="muted">· ${x.minuter} min</span>` : nothing}</span>
          <span class="why">${x.varfor}</span></div>`)}
      </div>
      ${p.varningar.length ? html`<ul>${p.varningar.map((w) => html`<li class="obs"><i></i><span>${w}</span></li>`)}</ul>` : nothing}
      ${p.tips.map((t) => html`<p class="idea" style="margin:0">${t}</p>`)}
      <div class="nav">
        ${this.phone ? html`<button class="btn1" style="grid-column:1/-1;min-height:56px;font-size:18px" @click=${() => this.navigate(targets)}>Starta navigering</button>` : nothing}
        <a class="btn2" style="grid-column:1/-1" href=${googleVia(p.stopp)} target="_blank" rel="noopener">Google Maps med stoppen</a>
        <a class="btn2" href=${navUrl('apple', { name: last.namn, sub: '', lat: last.lat, lon: last.lon })} target="_blank" rel="noopener">Apple Kartor (mål)</a>
        <a class="btn2" href=${navUrl('waze', { name: last.namn, sub: '', lat: last.lat, lon: last.lon })} target="_blank" rel="noopener">Waze (mål)</a>
      </div>
      <span class="fine">Planen bygger på OpenStreetMap, Open-Meteo${this.tvOn ? ' och Trafikverket' : ''}. Öppettider kan vara fel eller saknas; ring gärna om ni ska långt för ett ställe.${this.phone ? '' : ' Planen finns också i telefonen under Resa.'}</span>
      ${this.error ? html`<span class="err">${this.error}</span>` : nothing}
    </section>`;
  }

  private result() {
    const d = this.dest!;
    const r = this.list[this.sel];
    const a = this.a;
    const departAt = Date.now() + this.depart * 60_000;
    return html`<section class="box ${a ? 't-' + a.tone : ''}" aria-label=${`Resan till ${d.name}`} aria-busy=${this.busy ? 'true' : 'false'}>
      <div class="top"><span class="dn">Till <b style="color:var(--text);font-weight:500">${d.name}</b>${d.sub ? ` · ${d.sub}` : ''}</span>
        <button class="x" aria-label="Stäng resan" @click=${() => this.close()}>×</button></div>
      ${!r
        ? html`<span class="sub">${this.busy ? 'Räknar fram vägen …' : ''}</span>`
        : html`
          <div class="big">${minText(a ? a.minutes : r.durationS / 60)}${a && a.extraMin >= 2 ? html`<small>+${a.extraMin} min för väglaget</small>` : nothing}</div>
          <span class="sub">${kmText(r.distanceM)}${r.summary ? ` via ${r.summary}` : ''} · framme ca ${clock(departAt + (a ? a.minutes : r.durationS / 60) * 60_000)}</span>
          ${this.phone ? html`<div class="rmap" aria-label="Kartan med vägen"></div>${this.list.length > 1 ? html`<span class="hint">Tryck på en grå väg för att välja den.</span>` : nothing}` : nothing}
          <div class="seg" role="group" aria-label="När åker du? Väglaget räknas för den tiden.">
            ${DEPART.map((m) => html`<button class="chip" aria-pressed=${this.depart === m ? 'true' : 'false'} @click=${() => { this.depart = m; void this.evaluate(); }}>${m === 0 ? 'Åk nu' : m < 60 ? `+${m} min` : `+${m / 60} h`}</button>`)}
          </div>
          ${this.list.length > 1
            ? html`<div class="seg" role="group" aria-label="Vägval">${this.list.map((x, i) => html`<button class="chip" aria-pressed=${this.sel === i ? 'true' : 'false'} @click=${() => this.selectRoute(i)}>${i === 0 ? 'Snabbast' : `+${Math.max(1, Math.round((x.durationS - this.list[0].durationS) / 60))} min`} · ${i === 0 ? x.summary || 'väg 1' : viaText(x, this.list[0])}</button>`)}</div>`
            : nothing}
          ${a
            ? html`<div class="verdict"><span class="pill">${toneLabel[a.tone]}</span>${a.headline}</div>
                <ul>${a.lines.map((l) => html`<li class=${l.tone}><i></i><span>${l.text}</span></li>`)}</ul>`
            : html`<span class="sub">Kollar väder och väglag längs vägen …</span>`}
          ${this.advice ? html`<p class="claude" style="margin:0">${this.advice}</p>` : this.busy === 'claude' ? html`<span class="fine">Claude tittar på resan …</span>` : nothing}
          <div class="nav">
            ${this.phone ? html`<button class="btn1" style="grid-column:1/-1;min-height:56px;font-size:18px" @click=${() => this.navigate([{ lat: d.lat, lon: d.lon, name: d.name }])}>Starta navigering</button>` : nothing}
            <a class=${this.phone ? 'btn2' : 'btn1'} href=${navUrl('apple', d)} target="_blank" rel="noopener">${this.phone ? 'Apple Kartor' : 'Kör med Apple Kartor'}</a>
            <a class="btn2" href=${navUrl('google', d)} target="_blank" rel="noopener">Google Maps</a>
            <a class="btn2" href=${navUrl('waze', d)} target="_blank" rel="noopener">Waze</a>
          </div>
          ${this.saved(d)
            ? nothing
            : this.naming !== null
              ? html`<form class="row" @submit=${(e: Event) => { e.preventDefault(); void this.saveDest(this.naming ?? ''); }}>
                  <input aria-label="Namn på resmålet" placeholder="T.ex. Jobbet" .value=${this.naming} @input=${(e: Event) => (this.naming = (e.target as HTMLInputElement).value)} />
                  <button class="btn1 small" type="submit" ?disabled=${!this.naming.trim()}>Spara</button>
                  <button class="btn2 small" type="button" @click=${() => (this.naming = null)}>Avbryt</button></form>`
              : html`<button class="btn2 small" @click=${() => (this.naming = d.name)}>Spara som resmål</button>`}
          <span class="fine">Vägen: OpenStreetMap. Väder: Open-Meteo.${this.tvOn ? ' Väglag och händelser: Trafikverket.' : ' Koppla Trafikverket under Kopplingar så kommer olyckor, vägarbeten och väglag med.'}${this.phone ? '' : ' Navigeringen sväng för sväng finns i telefonen.'}</span>`}
      ${this.error ? html`<span class="err">${this.error}</span>` : nothing}
    </section>`;
  }

  render() {
    const main = this.busy === 'plan' ? this.planning() : this.plan ? this.planView() : this.dest ? this.result() : this.error ? html`<span class="err">${this.error}</span>` : nothing;
    return html`${this.picker()}${main}`;
  }
}

customElements.define('ch-resa', ChResa);
