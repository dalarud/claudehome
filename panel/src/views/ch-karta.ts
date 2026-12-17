import { css, html, nothing, unsafeCSS } from 'lit';
import L from 'leaflet';
import leafletCss from 'leaflet/dist/leaflet.css?inline';
import type { DeviceView, PersonView } from '../data/model';
import { climateKey, type KiaClimateOpts } from '../data/devices';
import { kindIcon, kindIconString } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';
import '../components/ch-resa';
import { drawTrip, routeCss, type TripView } from '../components/route-layer';
import type { ChResa } from '../components/ch-resa';

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

/** Kartan: var familjen och bilen är, och bilens viktigaste knappar. */
export class ChKarta extends View {
  static properties = {
    ...View.properties,
    busy: { state: true },
    error: { state: true },
    codeFor: { state: true },
    code: { state: true },
    placing: { state: true },
    heat: { state: true },
  };
  busy = '';
  error = '';
  codeFor: { id: string; key: string; label: string } | null = null;
  code = '';
  /** Väntar på ett tryck i kartan för att flytta hemmet. */
  placing = false;
  /** Förvärmningens val, öppna medan man väljer. Senaste valet sparas på plattan. */
  heat: KiaClimateOpts | null = null;

  private lastHeat(): KiaClimateOpts {
    try {
      const o = JSON.parse(localStorage.getItem('claude-home-forvarm') ?? '');
      if (o && typeof o.temp === 'number') return o;
    } catch {
      /* inget sparat */
    }
    return { temp: 21, minutes: 15, defrost: true, wheel: false };
  }

  private async startHeat(d: DeviceView) {
    const o = this.heat!;
    try {
      localStorage.setItem('claude-home-forvarm', JSON.stringify(o));
    } catch {
      /* fullt */
    }
    await this.press(d, climateKey(o));
    if (!this.error) this.heat = null;
  }

  private heatForm(d: DeviceView) {
    const o = this.heat!;
    const set = (p: Partial<KiaClimateOpts>) => (this.heat = { ...o, ...p });
    const busy = this.busy.startsWith('kia:climate');
    return html`<div class="heat" role="group" aria-label="Förvärm bilen">
      <div class="hrow"><span class="hl">Temperatur</span>
        <button class="ib" aria-label="Kallare" ?disabled=${o.temp <= 16} @click=${() => set({ temp: o.temp - 0.5 })}>−</button>
        <span class="hv">${String(o.temp).replace('.', ',')}°</span>
        <button class="ib" aria-label="Varmare" ?disabled=${o.temp >= 27} @click=${() => set({ temp: o.temp + 0.5 })}>+</button></div>
      <div class="hrow"><span class="hl">Hur länge</span>
        ${[10, 15, 20, 30].map((m) => html`<button class="choice" aria-pressed=${o.minutes === m ? 'true' : 'false'} @click=${() => set({ minutes: m })}>${m} min</button>`)}</div>
      <div class="hrow">
        <button class="choice" aria-pressed=${o.defrost ? 'true' : 'false'} @click=${() => set({ defrost: !o.defrost })}>Avfrosta rutor</button>
        <button class="choice" aria-pressed=${o.wheel ? 'true' : 'false'} @click=${() => set({ wheel: !o.wheel })}>Rattvärme</button></div>
      <div class="ctl">
        <button class="btn1 small" ?disabled=${busy} @click=${() => this.startHeat(d)}>${busy ? 'Skickar …' : 'Starta förvärmning'}</button>
        <button class="btn2 small" @click=${() => (this.heat = null)}>Avbryt</button>
      </div>
      <span class="muted">Bilen får kommandot via Kia och svarar oftast inom en minut. Rattvärme finns inte i alla bilar.</span>
    </div>`;
  }

  private map?: L.Map;
  private layer?: L.LayerGroup;
  private fitted = false;
  private sig = '';
  /** Resan som visas: vägalternativen, den valda och målet. */
  private trip: TripView | null = null;
  private tripLayer?: L.LayerGroup;

  static styles = [
    tokens,
    shared,
    unsafeCSS(leafletCss),
    unsafeCSS(routeCss),
    css`
      .wrap { flex-grow: 1; display: flex; gap: 18px; min-height: 0; }
      .mapbox { flex-grow: 1; position: relative; border-radius: 22px; overflow: hidden; background: #1d1c1a; }
      #map { position: absolute; inset: 0; }
      .leaflet-container { background: #1d1c1a; font: inherit; }
      .leaflet-tile-pane { filter: invert(1) hue-rotate(180deg) brightness(0.85) contrast(0.85) saturate(0.35); }
      .leaflet-control-attribution { background: rgba(28, 27, 25, 0.75) !important; color: #8a857c !important; font-size: 11px; }
      .leaflet-control-attribution a { color: #a9a398 !important; }
      .leaflet-bar a { background: #2a2825; color: #e8e4dc; border-color: #3a3733; width: 44px; height: 44px; line-height: 44px; font-size: 22px; }
      .over { position: absolute; top: 12px; right: 12px; z-index: 500; display: flex; gap: 8px; }
      .over .btn2 { background: rgba(42, 40, 37, 0.92); }
      .hint { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); z-index: 500; background: rgba(42, 40, 37, 0.95); padding: 12px 18px; border-radius: 14px; font-size: 15px; }
      aside { width: 360px; flex-shrink: 0; display: flex; flex-direction: column; gap: 12px; overflow: auto; }
      aside .tile { gap: 8px; }
      .who { display: flex; align-items: center; gap: 12px; min-height: 56px; }
      .av { width: 44px; height: 44px; border-radius: 22px; display: grid; place-items: center; color: #1a1714; font-size: 18px; font-weight: 600; flex-shrink: 0; }
      .grow { flex-grow: 1; display: flex; flex-direction: column; min-width: 0; }
      .name { font-size: 18px; }
      .ctl { display: flex; gap: 8px; flex-wrap: wrap; }
      .small { min-height: 48px; padding: 0 14px; font-size: 15px; }
      .err { color: var(--accent-text); font-size: 15px; }
      .txt { font-size: 15px; line-height: 1.45; color: var(--text2); }
      .meter { height: 8px; border-radius: 4px; background: var(--surface2); overflow: hidden; }
      .meter i { display: block; height: 100%; background: var(--ok); }
      .heat { display: flex; flex-direction: column; gap: 10px; padding-top: 4px; border-top: 1px solid var(--divider); }
      .hrow { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .hl { font-size: 15px; color: var(--text2); width: 100%; }
      .hv { font-size: 26px; min-width: 76px; text-align: center; font-variant-numeric: tabular-nums; }
      .heat .choice { min-height: 48px; padding: 0 16px; font-size: 16px; cursor: pointer; }
      .heat .ib { width: 48px; height: 48px; border-radius: 14px; border: 1px solid var(--line); background: transparent; color: var(--text); font-size: 22px; cursor: pointer; }
      .codeform { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .codeform input {
        width: 130px; min-height: 48px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg); color: var(--text);
        font: inherit; font-size: 22px; letter-spacing: 0.3em; text-align: center; outline: none;
      }
      /* Markörer */
      .mk { display: grid; place-items: center; border-radius: 50%; font: 600 16px Inter, system-ui, sans-serif; color: #1a1714; box-shadow: 0 0 0 3px #1c1b19, 0 2px 8px rgba(0, 0, 0, 0.5); }
      .mk.home { background: #e8e4dc; }
      .mk.car { background: #2a2825; color: #e8e4dc; border: 2px solid #e8e4dc; }
      .mk svg { stroke: currentColor; }
      .tag { position: absolute; top: 46px; left: 50%; transform: translateX(-50%); white-space: nowrap; background: rgba(28, 27, 25, 0.9); color: #e8e4dc; font: 13px Inter, system-ui, sans-serif; padding: 2px 8px; border-radius: 8px; }
      .empty { flex-grow: 1; display: grid; place-items: center; text-align: center; color: var(--text2); padding: 40px; }
    `,
  ];

  private car(): DeviceView | undefined {
    return this.state.devices?.find((d) => d.kind === 'bil');
  }

  private people(): PersonView[] {
    return this.state.people ?? [];
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.map?.remove();
    this.map = undefined;
    this.tripLayer = undefined;
    this.trip = null;
    this.fitted = false;
    this.sig = '';
  }

  protected updated(): void {
    const el = this.renderRoot.querySelector('#map') as HTMLElement | null;
    if (!el) return;
    const home = this.state.plats?.home;
    if (!this.map) {
      this.map = L.map(el, { zoomControl: true, attributionControl: true }).setView(home ? [home.lat, home.lon] : [57.71, 14.17], 13);
      // OpenStreetMaps egna kartbilder (ingen nyckel), mörkade i CSS så att de passar panelen.
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(this.map);
      this.layer = L.layerGroup().addTo(this.map);
      this.map.on('click', (e: L.LeafletMouseEvent) => {
        if (!this.placing) return;
        this.placing = false;
        this.actions.setHome?.(e.latlng.lat, e.latlng.lng);
      });
      // Kartan behöver veta sin storlek när vyn väl är lagd.
      requestAnimationFrame(() => this.map?.invalidateSize());
    }
    this.draw();
  }

  private points(): [number, number][] {
    const pts: [number, number][] = [];
    const home = this.state.plats?.home;
    if (home) pts.push([home.lat, home.lon]);
    for (const p of this.people()) if (p.pos) pts.push([p.pos.lat, p.pos.lon]);
    const g = this.car()?.geo;
    if (g) pts.push([g.lat, g.lon]);
    return pts;
  }

  private draw() {
    if (!this.map || !this.layer) return;
    const home = this.state.plats?.home;
    const car = this.car();
    const sig = JSON.stringify([home, this.people().map((p) => [p.id, p.color, p.pos, p.where]), car?.geo, car?.meter?.value, (this.state.resor ?? []).map((t) => [t.id, t.pos, t.eta])]);
    if (sig === this.sig) return;
    this.sig = sig;
    this.layer.clearLayers();
    if (home) {
      L.circle([home.lat, home.lon], { radius: 150, color: '#d97757', weight: 1, opacity: 0.6, fillOpacity: 0.08 }).addTo(this.layer);
      L.marker([home.lat, home.lon], {
        icon: L.divIcon({ className: '', iconSize: [40, 40], iconAnchor: [20, 20], html: `<div class="mk home" style="width:40px;height:40px">${kindIconString('hus', 22, '#1a1714')}</div>` }),
        title: 'Hemma',
        keyboard: false,
      }).addTo(this.layer);
    }
    const g = car?.geo;
    if (car && g) {
      const soc = car.meter?.value != null ? car.meter.value * 100 : null;
      L.marker([g.lat, g.lon], {
        icon: L.divIcon({
          className: '',
          iconSize: [42, 42],
          iconAnchor: [21, 21],
          html: `<div style="position:relative"><div class="mk car" style="width:42px;height:42px">${kindIconString('bil', 22, '#e8e4dc')}</div>${soc != null ? `<span class="tag">${Math.round(soc)} %</span>` : ''}</div>`,
        }),
        title: esc(car.name),
        zIndexOffset: 500,
      }).addTo(this.layer);
    }
    for (const p of this.people()) {
      if (!p.pos) continue;
      if (p.pos.acc && p.pos.acc > 60) L.circle([p.pos.lat, p.pos.lon], { radius: p.pos.acc, color: p.color, weight: 1, opacity: 0.5, fillOpacity: 0.08 }).addTo(this.layer);
      L.marker([p.pos.lat, p.pos.lon], {
        icon: L.divIcon({
          className: '',
          iconSize: [44, 44],
          iconAnchor: [22, 22],
          html: `<div style="position:relative"><div class="mk" style="width:44px;height:44px;background:${esc(p.color)}">${esc(p.initial)}</div><span class="tag">${esc(p.name)}${p.age ? ' · ' + esc(p.age) : ''}</span></div>`,
        }),
        title: esc(p.name),
        zIndexOffset: 1000,
      }).addTo(this.layer);
    }
    // Resor som pågår: bilen med namn och ankomsttid.
    for (const t of this.state.resor ?? []) {
      if (t.framme) continue;
      const eta = new Date(t.eta).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
      L.marker(t.pos, {
        icon: L.divIcon({
          className: '',
          iconSize: [44, 44],
          iconAnchor: [22, 22],
          html: `<div style="position:relative"><div class="mk" style="width:44px;height:44px;background:${esc(t.farg)}">${kindIconString('bil', 22, '#1a1714')}</div><span class="tag">${esc(t.namn)} · ${t.hem ? 'hem' : esc(t.mal)} ${eta}</span></div>`,
        }),
        title: esc(`${t.namn} på väg`),
        zIndexOffset: 1200,
      }).addTo(this.layer);
    }
    if (!this.fitted) {
      this.fitted = true;
      this.fit();
    }
  }

  private showTrip(t: TripView | null) {
    const first = !this.trip || !t || this.trip.dest !== t.dest || this.trip.routes.length !== t.routes.length;
    this.trip = t;
    if (!this.map) return;
    if (!this.tripLayer) this.tripLayer = L.layerGroup().addTo(this.map);
    if (!t) {
      this.tripLayer.clearLayers();
      return;
    }
    const resa = this.renderRoot.querySelector('ch-resa') as ChResa | null;
    const bounds = drawTrip(this.tripLayer, t, (i) => resa?.selectRoute(i));
    if (first && bounds) this.map.fitBounds(bounds, { padding: [60, 60] });
  }

  private fit() {
    if (this.trip?.routes.length) {
      this.map?.fitBounds(L.latLngBounds(this.trip.routes[this.trip.sel]), { padding: [50, 50] });
      return;
    }
    const pts = this.points();
    if (!this.map || !pts.length) return;
    if (pts.length === 1) this.map.setView(pts[0], 14);
    else this.map.fitBounds(L.latLngBounds(pts), { padding: [70, 70], maxZoom: 15 });
  }

  private goTo(lat: number, lon: number) {
    this.map?.setView([lat, lon], 15);
  }

  private async press(d: DeviceView, key: string) {
    this.busy = key;
    this.error = (await this.actions.deviceControl?.(d.id, key)) ?? '';
    this.busy = '';
  }

  private async sendCode(e: Event) {
    e.preventDefault();
    const f = this.codeFor;
    if (!f) return;
    this.busy = f.key;
    const err = await this.actions.deviceControlWithCode?.(f.id, f.key, this.code);
    this.busy = '';
    this.code = '';
    this.error = err ?? '';
    if (!err) this.codeFor = null;
  }

  private carCard(d: DeviceView) {
    const soc = d.meter?.value != null ? d.meter.value * 100 : null;
    return html`<section class="tile">
      <div class="who">
        <span class="av" style="background:var(--surface2);color:var(--text)">${kindIcon('bil', 26)}</span>
        <span class="grow"><span class="name">${d.name}</span><span class="muted">${d.state}</span></span>
        ${d.geo ? html`<button class="btn2 small" @click=${() => this.goTo(d.geo!.lat, d.geo!.lon)}>Visa</button>` : nothing}
      </div>
      ${soc != null ? html`<div class="meter" aria-label="Batteri ${Math.round(soc)} procent"><i style="width:${Math.max(2, Math.min(100, soc))}%"></i></div>` : nothing}
      ${d.note ? html`<span class="txt">${d.note}</span>` : nothing}
      ${d.geo ? nothing : html`<span class="txt">Bilen har inte skickat någon position än.</span>`}
      <div class="ctl">
        ${d.controls.map((c) =>
          c.code
            ? html`<button class="btn2 small" @click=${() => { this.code = ''; this.codeFor = { id: d.id, key: c.key, label: c.label }; }}>${c.label}</button>`
            : c.key === 'kia:climate:on'
              ? html`<button class=${c.primary ? 'btn1 small' : 'btn2 small'} aria-expanded=${this.heat ? 'true' : 'false'} @click=${() => (this.heat = this.heat ? null : this.lastHeat())}>${c.label} …</button>`
              : html`<button class=${c.primary ? 'btn1 small' : 'btn2 small'} ?disabled=${this.busy === c.key} @click=${() => this.press(d, c.key)}>${this.busy === c.key ? '…' : c.label}</button>`,
        )}
      </div>
      ${this.heat && d.controls.some((c) => c.key === 'kia:climate:on') ? this.heatForm(d) : nothing}
      ${this.codeFor?.id === d.id
        ? html`<form class="codeform" @submit=${(e: Event) => this.sendCode(e)}>
            <span class="txt" style="width:100%">${this.codeFor.label} kräver panelens kod.</span>
            <input type="password" inputmode="numeric" autocomplete="off" aria-label="Kod" .value=${this.code} @input=${(e: Event) => (this.code = (e.target as HTMLInputElement).value)} />
            <button class="btn1 small" type="submit" ?disabled=${!this.code || this.busy === this.codeFor.key}>${this.codeFor.label}</button>
            <button class="btn2 small" type="button" @click=${() => (this.codeFor = null)}>Avbryt</button>
          </form>`
        : nothing}
      ${this.error ? html`<span class="err">${this.error}</span>` : nothing}
    </section>`;
  }

  private personCard(p: PersonView) {
    return html`<div class="who">
      <span class="av" style="background:${p.color}">${p.initial}</span>
      <span class="grow"><span class="name">${p.name}</span><span class="muted">${p.text}${p.age ? ` · ${p.age}` : ''}${p.batt != null ? ` · ${Math.round(p.batt)} % batteri` : ''}</span></span>
      ${p.pos ? html`<button class="btn2 small" @click=${() => this.goTo(p.pos!.lat, p.pos!.lon)}>Visa</button>` : nothing}
    </div>`;
  }

  render() {
    const people = this.people();
    const car = this.car();
    const avail = this.state.plats?.available;
    return html`<div class="screen">
      ${this.header('karta')}
      <div class="wrap">
        <div class="mapbox">
          ${avail || car
            ? html`<div id="map"></div>
                <div class="over">
                  <button class="btn2 small" @click=${() => this.fit()}>Visa alla</button>
                  <button class="btn2 small" @click=${() => (this.placing = !this.placing)}>${this.placing ? 'Avbryt' : 'Flytta hemmet'}</button>
                </div>
                ${this.placing ? html`<div class="hint">Tryck där huset ligger.</div>` : nothing}`
            : html`<div class="empty">Kartan hämtar platser från panelens server och fungerar på den publicerade panelen.</div>`}
        </div>
        <aside>
          <ch-resa .advise=${(f: string) => this.actions.tripAdvice?.(f) ?? Promise.resolve(null)}
            @route=${(e: CustomEvent<TripView | null>) => this.showTrip(e.detail)}></ch-resa>
          <section class="tile">
            <span class="label">Familjen</span>
            ${people.length ? people.map((p) => this.personCard(p)) : html`<span class="txt">Ingen har lagts till än. Under Kopplingar › Telefonerna lägger ni till er själva; var och en slår sedan på delningen i sin egen telefon.</span>`}
          </section>
          ${car ? this.carCard(car) : html`<section class="tile"><span class="label">Bilen</span><span class="txt">Logga in med Kia-appens konto under Kopplingar så syns bilen här.</span></section>`}
          <a class="btn2" href="#/kopplingar?valj=platser">Telefonerna i Kopplingar</a>
          <span class="muted" style="font-size:15px">Bara senaste positionen sparas. Den som delar kan sluta när som helst i sin egen telefon.</span>
        </aside>
      </div>
    </div>`;
  }
}

customElements.define('ch-karta', ChKarta);
