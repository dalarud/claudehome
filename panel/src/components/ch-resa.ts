import { LitElement, css, html, nothing, unsafeCSS } from 'lit';
import L from 'leaflet';
import leafletCss from 'leaflet/dist/leaflet.css?inline';
import { drawTrip, routeCss, type TripView } from './route-layer';
import {
  ResaClient, assess, clock, kmText, minText, navUrl, routes, searchPlaces, tripFacts, weatherAlong,
  viaText, type Assessment, type CarInfo, type Dest, type P, type Place, type Route, type TvReport,
} from '../data/resa';
import { shared, tokens } from '../styles';

const DEPART = [0, 30, 60, 120];
const toneLabel = { ok: 'Bra', obs: 'Obs', warn: 'Varning' } as const;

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
    `,
  ];

  connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  private async load() {
    const [h, d, c, s] = await Promise.allSettled([this.api.home(), this.api.dests(), this.api.car(), this.api.status()]);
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
    const key = JSON.stringify([t.routes.length, t.routes[0]?.[0], t.dest.lat, t.dest.lon]);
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

  private close() {
    this.run++;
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
            <a class="btn1" href=${navUrl('apple', d)} target="_blank" rel="noopener">Kör med Apple Kartor</a>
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
          <span class="fine">Vägen: OpenStreetMap. Väder: Open-Meteo.${this.tvOn ? ' Väglag och händelser: Trafikverket.' : ' Koppla Trafikverket under Kopplingar så kommer olyckor, vägarbeten och väglag med.'}${this.phone ? '' : ' Själva körningen sker i kartappen i telefonen.'}</span>`}
      ${this.error ? html`<span class="err">${this.error}</span>` : nothing}
    </section>`;
  }

  render() {
    return html`${this.picker()}${this.dest ? this.result() : this.error ? html`<span class="err">${this.error}</span>` : nothing}`;
  }
}

customElements.define('ch-resa', ChResa);
