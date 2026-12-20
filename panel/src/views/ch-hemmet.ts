import { css, html, nothing } from 'lit';
import { KINDS, suggestShortcuts, VIA_LABEL, type DeviceKind, type DeviceVia, type Shortcut } from '../data/devices';
import type { DeviceInput, DeviceView, StChoice } from '../data/model';
import { houseRooms } from '../data/house';
import { addFloor, addRoom, floorList, hideRoom, moveFloor, removeFloor, renameFloor, toggleFavorite } from '../data/layout';
import { describePlan, parseHome, type HomePlan } from '../data/beskriv';
import { kindIcon, plus } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';
import '../components/ch-spel';

function blank(kind: DeviceKind = 'annat'): DeviceInput {
  return { name: '', kind, brand: '', room: '', via: 'manuell', shortcuts: [], notes: '', serviceDays: KINDS[kind].service?.[0] ?? 0, serviceText: KINDS[kind].service?.[1] ?? '', lastService: '' };
}

/**
 * Hemmet: allt i huset som går att se eller styra, ordnat efter rum. Tryck på en
 * enhet för alla knappar, vad panelen kan och inte kan se, underhåll och ändringar.
 */
export class ChHemmet extends View {
  static properties = {
    ...View.properties,
    shortcutError: { state: true },
    selected: { state: true },
    edit: { state: true },
    errors: { state: true },
    busy: { state: true },
    choices: { state: true },
    confirmRemove: { state: true },
    room: { state: true },
    codeFor: { state: true },
    code: { state: true },
    shape: { state: true },
    describe: { state: true },
    plan: { state: true },
    newRoomFor: { state: true },
    dlg: { state: true },
    dlgText: { state: true },
    renaming: { state: true },
  };
  /** "Ändra hemmet": våningar, rum och beskrivning. */
  shape = false;
  describe = '';
  plan: HomePlan | null = null;
  /** Våningen som just får ett nytt rum (inmatning öppen). */
  newRoomFor = '';
  /** Fönstret för nytt rum, ny våning eller nytt namn. Ligger högt upp så att tangentbordet inte täcker det. */
  dlg: null | { kind: 'room'; floor: string } | { kind: 'floor' } | { kind: 'renRoom'; name: string } | { kind: 'renFloor'; id: string } = null;
  dlgText = '';
  /** Rummet eller våningen vars namn ändras just nu. */
  renaming = '';
  /** Knappen som väntar på panelens kod (bilens lås). */
  codeFor: { id: string; key: string; label: string } | null = null;
  code = '';
  /** Visa bara ett rum (från huset på Hem), annars allt. */
  room = '';
  selected = '';
  edit: DeviceInput | null = null;
  errors: Record<string, string> = {};
  busy = '';
  choices: StChoice[] | null = null;
  confirmRemove = false;

  static styles = [
    tokens,
    shared,
    css`
      .codeform { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; background: var(--surface2); border-radius: 14px; padding: 12px; }
      .codeform .txt { width: 100%; }
      .codeform input {
        width: 140px; min-height: 48px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg); color: var(--text);
        font: inherit; font-size: 22px; letter-spacing: 0.3em; text-align: center; outline: none;
      }
      .screen { gap: 18px; }
      .wrap { flex-grow: 1; display: flex; gap: 20px; min-height: 0; }
      main { flex-grow: 1; overflow: auto; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-auto-flow: row; gap: 16px 10px; align-content: start; padding-right: 4px; min-width: 0; }
      .room { display: flex; flex-direction: column; gap: 8px; }
      .room h2 { font-size: 15px; font-weight: 500; color: var(--text3); margin: 0; display: flex; justify-content: space-between; }
      .grid { display: grid; gap: 10px; }
      .dev {
        background: var(--surface); border-radius: 18px; padding: 14px 16px; min-height: 112px; border: 1px solid transparent;
        display: flex; flex-direction: column; gap: 4px; cursor: pointer; text-align: left; color: var(--text); font: inherit;
      }
      .dev[aria-pressed='true'] { border-color: var(--text3); background: var(--surface2); }
      .dev.warn { box-shadow: inset 0 0 0 1px #6a3b2c; }
      .dev .name { font-size: 17px; line-height: 1.25; }
      .name.lang { font-size: 15px; -webkit-hyphens: auto; hyphens: auto; }
      .clamp2 { display: block; overflow: hidden; line-height: 1.3; max-height: 2.6em; overflow-wrap: break-word; word-break: break-word; }
      .dev .hd .name { flex: 1 1 auto; min-width: 0; }
      .dev { width: 100%; align-items: stretch; }
      .dev > * { width: 100%; box-sizing: border-box; }
      .grid > * { min-width: 0; }
      .dev .hd { display: flex; align-items: center; gap: 10px; min-width: 0; }
      .dev .ico { width: 40px; height: 40px; }
      .dev .meter { margin-top: 4px; }
      .filters { grid-column: 1 / -1; display: flex; gap: 6px; flex-wrap: wrap; }
      .fchip {
        min-height: 48px; padding: 0 16px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text2);
        font-size: 16px; cursor: pointer; display: inline-flex; align-items: center; gap: 8px;
      }
      .fchip[aria-pressed='true'] { background: var(--text); color: var(--bg); border-color: var(--text); }
      .fchip .d { width: 8px; height: 8px; border-radius: 4px; background: var(--ok); }
      .floorlbl { grid-column: 1 / -1; font-size: 14px; color: var(--text3); letter-spacing: 0.04em; text-transform: uppercase; margin-top: 4px; border-bottom: 1px solid var(--divider); padding-bottom: 4px; }
      .dhead { display: flex; align-items: center; gap: 14px; }
      .dhead .ico { width: 56px; height: 56px; border-radius: 28px; }
      .star { width: 48px; height: 48px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text3); font-size: 22px; cursor: pointer; flex-shrink: 0; margin-left: auto; }
      .star[aria-pressed='true'] { color: var(--accent); border-color: var(--accent); }
      .bigmeter .bar { height: 12px; border-radius: 6px; }
      .bigmeter .bar i { border-radius: 6px; }
      .dev .st { font-size: 19px; }
      .on { color: var(--ok); }
      .one { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .dev .foot { margin-top: auto; display: flex; justify-content: space-between; align-items: flex-end; gap: 6px; }
      .dev .btn1, .dev .btn2 { min-height: 48px; padding: 0 14px; font-size: 15px; }
      aside { width: 410px; flex-shrink: 0; display: flex; flex-direction: column; gap: 12px; overflow: auto; }
      aside .tile { gap: 10px; }
      h3 { font-size: 24px; font-weight: 400; margin: 0; }
      .big { font-size: 30px; font-weight: 300; }
      .ctl { display: flex; gap: 8px; flex-wrap: wrap; }
      .ctl .btn1, .ctl .btn2 { min-height: 52px; padding: 0 18px; }
      .limits { font-size: 15px; line-height: 1.45; color: var(--text2); background: var(--surface2); border-radius: 14px; padding: 12px 14px; }
      .svc { display: flex; align-items: center; justify-content: space-between; gap: 8px; border-top: 1px solid var(--divider); padding-top: 10px; font-size: 15px; }
      .svc.due { color: var(--accent-text); }
      .small { min-height: 48px; padding: 0 14px; font-size: 15px; }
      .err { color: var(--accent-text); font-size: 15px; }
      h2.ed { font-size: 19px; font-weight: 500; margin: 0; }
      label { display: flex; flex-direction: column; gap: 5px; font-size: 15px; color: var(--text3); }
      input, select, textarea {
        min-height: 48px; border-radius: 12px; border: 1px solid var(--line); background: var(--surface2); color: var(--text);
        font: inherit; font-size: 16px; padding: 0 12px; outline: none; width: 100%; box-sizing: border-box;
      }
      textarea { padding: 10px 12px; min-height: 70px; resize: vertical; }
      input:focus, select:focus, textarea:focus { border-color: var(--accent); }
      .two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
      .sc { display: grid; grid-template-columns: 110px 1fr 48px; gap: 6px; }
      .x { min-height: 48px; border-radius: 12px; border: 1px solid var(--line); background: transparent; color: var(--text3); font-size: 18px; cursor: pointer; }
      .txt { font-size: 15px; line-height: 1.45; color: var(--text2); }
      .add {
        min-height: 56px; border-radius: 16px; border: 1px dashed #5a5752; background: transparent; color: var(--text); font-size: 17px;
        display: flex; align-items: center; justify-content: center; gap: 10px; cursor: pointer;
      }
      .danger { border-color: #6a3b2c; color: var(--accent-text); }
      .fl { display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--divider); padding-top: 10px; }
      .flh { display: flex; align-items: center; gap: 6px; }
      .flh h4 { margin: 0; font-size: 18px; font-weight: 500; flex-grow: 1; }
      .ib { min-width: 48px; min-height: 48px; border-radius: 12px; border: 1px solid var(--line); background: transparent; color: var(--text2); font-size: 17px; cursor: pointer; }
      .rooms { display: flex; flex-wrap: wrap; gap: 6px; }
      .rchip { min-height: 48px; display: inline-flex; align-items: center; gap: 2px; border-radius: 24px; background: var(--surface2); padding-left: 16px; font-size: 16px; }
      .rchip button { min-width: 44px; min-height: 48px; border: 0; background: transparent; color: var(--text3); font-size: 17px; cursor: pointer; }
      .flname { background: transparent; border: 0; color: var(--text); font: inherit; font-size: 18px; font-weight: 500; padding: 0; min-height: 48px; text-align: left; cursor: pointer; overflow-wrap: anywhere; }
      .flname::after { content: ' ✎'; color: var(--text3); font-size: 15px; }
      .rchip .rn { background: transparent; border: 0; color: var(--text); font: inherit; padding: 0; min-width: 0; cursor: pointer; }
      .inline { display: flex; gap: 6px; }
      .inline input { flex-grow: 1; }
      .plan { background: var(--surface2); border-radius: 14px; padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; font-size: 16px; }
      .moveto { display: flex; align-items: center; gap: 10px; }
      .moveto select { flex-grow: 1; }
      .wrap.full main { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      @media (max-width: 1200px) {
        aside { width: 340px; }
        main { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .wrap.full main { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      }
      .fchip.act { border-style: dashed; color: var(--text); }
      .empty { grid-column: 1 / -1; }
      .empty { color: var(--text3); font-size: 17px; padding: 20px 0; line-height: 1.5; }
      :host { position: relative; display: block; }
      /* Fönstret ligger högt upp: iPadens tangentbord täcker nedre halvan. */
      .dlgscrim { position: absolute; inset: 0; background: rgba(20, 19, 18, 0.8); display: flex; align-items: flex-start; justify-content: center; padding-top: 96px; z-index: 20; }
      .dlg { width: 560px; background: var(--surface); border-radius: 26px; padding: 26px 28px; display: flex; flex-direction: column; gap: 14px; }
      .dlg input { min-height: 56px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface2); color: var(--text); font: inherit; font-size: 20px; padding: 12px 16px; outline: none; }
      .dlg input:focus { border-color: var(--accent); }
      .dlg .seg { display: flex; flex-wrap: wrap; gap: 8px; }
      .dlg .seg .choice { min-height: 48px; padding: 0 18px; font-size: 16px; cursor: pointer; }
    `,
  ];

  connectedCallback(): void {
    super.connectedCallback();
    this.readHash();
    window.addEventListener('hashchange', this.readHash);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener('hashchange', this.readHash);
  }

  shortcutError: { name: string; msg: string } | null = null;

  private shortcutBanner() {
    const e = this.shortcutError;
    if (!e) return nothing;
    return html`<section class="tile" style="grid-column:1/-1;border:1px solid var(--accent-deep)" role="alert">
      <h3>Genvägen ”${e.name}” gick inte att köra</h3>
      <span class="txt">${e.msg ? `Genvägar svarade: ${e.msg}. ` : ''}Oftast saknas den, eller heter något annat. Namnet måste vara exakt detsamma, med samma tecken. Kopiera namnet, öppna appen Genvägar, skapa en genväg med tillverkarens åtgärd (till exempel Dreamehome › Starta städning) och klistra in namnet.</span>
      <div class="ctl">
        <button class="btn1" @click=${(ev: Event) => { void navigator.clipboard?.writeText(e.name); (ev.target as HTMLElement).textContent = 'Kopierat ✓'; }}>Kopiera namnet</button>
        <a class="btn2" href="shortcuts://">Öppna Genvägar</a>
        <button class="btn2" @click=${() => (this.shortcutError = null)}>Stäng</button>
      </div>
    </section>`;
  }

  private readHash = () => {
    const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
    const rum = q.get('rum');
    const enhet = q.get('enhet');
    if (rum !== null) {
      this.room = rum;
      this.selected = '';
      this.edit = null;
    }
    if (enhet) {
      this.selected = enhet;
      this.edit = null;
    }
    // Tillbaka från Genvägar med fel: genvägen saknas eller heter något annat.
    const fel = q.get('genvagfel');
    if (fel) {
      this.shortcutError = { name: fel, msg: q.get('errorMessage') ?? '' };
      history.replaceState(null, '', '#/hemmet');
    }
  };

  private pickRoom(r: string) {
    this.room = r;
    history.replaceState(null, '', r ? `#/hemmet?rum=${encodeURIComponent(r)}` : '#/hemmet');
  }

  // ---- knappar -----------------------------------------------------------------
  private async press(d: DeviceView, key: string) {
    this.busy = d.id + key;
    const err = await this.actions.deviceControl?.(d.id, key);
    this.busy = '';
    this.errors = { ...this.errors, [d.id]: err ?? '' };
  }

  private button(d: DeviceView, c: DeviceView['controls'][number], cls?: string) {
    const k = cls ?? (c.primary ? 'btn1' : 'btn2');
    if (c.href) return html`<a class=${k} href=${c.href} @click=${(e: Event) => { e.stopPropagation(); void this.actions.deviceControl?.(d.id, c.key); }}>${c.label}</a>`;
    const busy = this.busy === d.id + c.key;
    if (c.code)
      return html`<button class=${k} @click=${(e: Event) => { e.stopPropagation(); this.selected = d.id; this.edit = null; this.code = ''; this.codeFor = { id: d.id, key: c.key, label: c.label }; }}>${c.label}</button>`;
    return html`<button class=${k} ?disabled=${busy} @click=${(e: Event) => { e.stopPropagation(); void this.press(d, c.key); }}>${busy ? '…' : c.label}</button>`;
  }

  private async sendCode(e: Event) {
    e.preventDefault();
    const f = this.codeFor;
    if (!f) return;
    this.busy = f.id + f.key;
    const err = await this.actions.deviceControlWithCode?.(f.id, f.key, this.code);
    this.busy = '';
    this.code = '';
    if (!err) this.codeFor = null;
    this.errors = { ...this.errors, [f.id]: err ?? '' };
  }

  private codeForm(d: DeviceView) {
    const f = this.codeFor;
    if (!f || f.id !== d.id) return nothing;
    return html`<form class="codeform" @submit=${(e: Event) => this.sendCode(e)}>
      <span class="txt">${f.label} kräver panelens kod.</span>
      <input type="password" inputmode="numeric" autocomplete="off" .value=${this.code} @input=${(e: Event) => (this.code = (e.target as HTMLInputElement).value)} aria-label="Kod" />
      <button class="btn1" type="submit" ?disabled=${this.busy === f.id + f.key || !this.code}>${this.busy === f.id + f.key ? '…' : f.label}</button>
      <button class="btn2" type="button" @click=${() => (this.codeFor = null)}>Avbryt</button>
    </form>`;
  }

  private tile(d: DeviceView) {
    const main = d.controls.find((c) => c.primary) ?? d.controls[0];
    const [head, ...rest] = d.state.split(' · ');
    const sub = [rest.join(' · '), d.note].filter(Boolean).join(' · ');
    return html`<button class="dev ${d.warn || d.serviceDue ? 'warn' : ''}" aria-pressed=${this.selected === d.id ? 'true' : 'false'}
      @click=${() => { this.selected = d.id; this.edit = null; this.shape = false; }}>
      <span class="hd"><span class="ico ${d.active ? 'on' : d.warn ? 'warn' : ''}">${kindIcon(d.kind, 22)}</span><span class="name clamp2 ${d.name.split(' ').some((w) => w.length > 13) ? 'lang' : ''}">${d.name}</span></span>
      <span class="st one ${d.active ? 'on' : head ? '' : 'soft'}">${head || (d.via === 'genvag' ? 'Kortkommandon' : d.kindLabel)}</span>
      ${d.meter && (d.running || !sub)
        ? html`<span class="meter">${d.meter.value !== null ? html`<span class="bar"><i style="width:${Math.round(d.meter.value * 100)}%"></i></span>` : nothing}<span class="lbl one">${d.meter.label}</span></span>`
        : html`<span class="muted clamp2">${sub || (d.service && d.serviceDue ? d.service : d.viaLabel)}</span>`}
      ${main ? html`<span class="foot"><span></span>${this.button(d, main, 'btn2')}</span>` : nothing}
    </button>`;
  }

  private detail(d: DeviceView) {
    const err = this.errors[d.id];
    return html`<section class="tile" aria-label=${d.name}>
      <div class="dhead">
        <span class="ico ${d.active ? 'on' : d.warn ? 'warn' : ''}">${kindIcon(d.kind, 28)}</span>
        <span style="display:flex;flex-direction:column;min-width:0"><h3>${d.name}</h3>
          <span class="muted">${[d.kindLabel, d.brand, d.viaLabel].filter(Boolean).join(' · ')}</span></span>
        <button class="star" aria-pressed=${this.layout.favorites.includes(d.id) ? 'true' : 'false'}
          aria-label=${this.layout.favorites.includes(d.id) ? 'Ta bort från favoriter på Hem' : 'Visa bland favoriter på Hem'}
          @click=${() => toggleFavorite(d.id)}>${this.layout.favorites.includes(d.id) ? '★' : '☆'}</button>
      </div>
      ${d.state ? html`<span class="big ${d.active ? 'on' : ''}">${d.state}</span>` : nothing}
      ${d.meter ? html`<span class="meter bigmeter">${d.meter.value !== null ? html`<span class="bar"><i style="width:${Math.round(d.meter.value * 100)}%"></i></span>` : nothing}<span class="lbl">${d.meter.label}</span></span>` : nothing}
      ${d.via === 'ps' ? html`<ch-spel .vem=${'Panelen'}></ch-spel>` : d.note ? html`<span class="soft" style="font-size:16px">${d.note}</span>` : nothing}
      ${d.controls.length ? html`<div class="ctl">${d.controls.map((c) => this.button(d, c))}</div>` : nothing}
      ${(d.kind === 'hogtalare' || d.kind === 'tv') && this.state.music?.connected ? html`<a class="btn1" style="align-self:flex-start" href="#/musik">Musik</a>` : nothing}
      ${this.codeForm(d)}
      ${err ? html`<span class="err">${err}</span>` : nothing}
      ${d.geo ? html`<a class="btn2 small" style="align-self:flex-start" href="#/karta">Visa på kartan</a>` : d.kind === 'foremal' ? nothing : this.moveTo(d)}
      ${d.limits ? html`<span class="limits">${d.limits}</span>` : nothing}
      ${d.notes ? html`<span class="txt">${d.notes}</span>` : nothing}
      ${d.service
        ? html`<div class="svc ${d.serviceDue ? 'due' : ''}"><span>${d.service}</span><button class="btn2 small" @click=${() => this.actions.markServiced?.(d.id)}>Gjort</button></div>`
        : nothing}
      <div class="ctl" style="border-top:1px solid var(--divider);padding-top:10px">
        <button class="btn2 small" @click=${() => this.startEdit(d)}>Ändra</button>
        <a class="btn2 small" href="#/samtal" @click=${() => this.actions.ask(`Hur är det med ${d.name.toLowerCase()}?`)}>Fråga Claude</a>
      </div>
    </section>`;
  }

  private overview(list: DeviceView[]) {
    const active = list.filter((d) => d.active);
    const st = this.state.smartthings;
    const df = this.state.defa;
    return html`<section class="tile">
        <h3>${active.length ? `${active.length} ${active.length === 1 ? 'sak är igång' : 'saker är igång'}` : 'Allt står still'}</h3>
        ${active.length ? html`<span class="txt">${active.map((d) => d.name).join(', ')}</span>` : nothing}
      </section>
      <button class="add" @click=${() => this.startEdit()}>${plus}Lägg till maskin eller föremål</button>
      <button class="add" @click=${() => this.openShape()}>Våningar och rum</button>
      ${!st?.configured || !df?.configured
        ? html`<a class="btn2" href="#/kopplingar">Logga in ${[!st?.configured ? 'SmartThings' : '', !df?.configured ? 'DEFA' : ''].filter(Boolean).join(' och ')}</a>`
        : nothing}`;
  }

  // ---- husets upplägg ------------------------------------------------------------
  private openShape() {
    this.shape = true;
    this.edit = null;
    this.selected = '';
    this.plan = null;
  }

  private allRooms(): string[] {
    const names = houseRooms(this.state, this.layout, true).flatMap((f) => f.rooms.map((r) => r.name));
    for (const d of this.state.devices ?? []) if (d.room && !names.includes(d.room)) names.push(d.room);
    return names;
  }

  private focusedDlg = false;

  updated(): void {
    // autofocus fungerar inte på rutor som ritas efter sidladdningen.
    if (this.dlg && !this.focusedDlg) {
      const i = this.renderRoot.querySelector<HTMLInputElement>('.dlg input');
      if (i) { i.focus(); this.focusedDlg = true; }
    }
    if (!this.dlg) this.focusedDlg = false;
  }

  private openDlg(d: NonNullable<ChHemmet['dlg']>, text = '') {
    this.dlg = d;
    this.dlgText = text;
    this.focusedDlg = false;
  }

  private closeDlg() {
    this.dlg = null;
    this.dlgText = '';
    // iPadens tangentbord kan ha skjutit upp sidan; lägg tillbaka den.
    window.scrollTo(0, 0);
  }

  private saveDlg() {
    const d = this.dlg;
    const v = this.dlgText.trim();
    if (!d || !v) return;
    if (d.kind === 'room') addRoom(v, d.floor);
    else if (d.kind === 'floor') addFloor(v);
    else if (d.kind === 'renRoom') { if (v !== d.name) this.actions.renameRoom?.(d.name, v); }
    else renameFloor(d.id, v);
    this.closeDlg();
  }

  private dialog() {
    const d = this.dlg;
    if (!d) return nothing;
    const list = floorList(this.layout);
    const title = d.kind === 'room' ? 'Nytt rum' : d.kind === 'floor' ? 'Ny våning' : 'Byt namn';
    const ph = d.kind === 'room' ? 'Till exempel Gästrummet' : d.kind === 'floor' ? 'Till exempel Vinden' : '';
    return html`<div class="scrim dlgscrim" @click=${(e: Event) => e.target === e.currentTarget && this.closeDlg()}>
      <div class="sheet dlg" role="dialog" aria-label=${title}>
        <h3 style="margin:0">${title}</h3>
        <input .value=${this.dlgText} placeholder=${ph} aria-label=${title} enterkeyhint="done" autocomplete="off"
          @input=${(ev: Event) => (this.dlgText = (ev.target as HTMLInputElement).value)}
          @keydown=${(ev: KeyboardEvent) => { if (ev.key === 'Enter') { ev.preventDefault(); this.saveDlg(); } if (ev.key === 'Escape') this.closeDlg(); }} />
        ${d.kind === 'room'
          ? html`<span class="muted">Våning</span><div class="seg" role="group" aria-label="Våning">
              ${list.map((f) => html`<button class="choice" aria-pressed=${d.floor === f.id ? 'true' : 'false'} @click=${() => { this.dlg = { kind: 'room', floor: f.id }; this.renderRoot.querySelector<HTMLInputElement>('.dlg input')?.focus(); }}>${f.name}</button>`)}
            </div>`
          : nothing}
        <div class="ctl">
          <button class="btn1" ?disabled=${!this.dlgText.trim()} @click=${() => this.saveDlg()}>${d.kind === 'room' || d.kind === 'floor' ? 'Lägg till' : 'Spara'}</button>
          <button class="btn2" @click=${() => this.closeDlg()}>Avbryt</button>
        </div>
      </div>
    </div>`;
  }

  private shapeEditor() {
    const floors = houseRooms(this.state, this.layout, true);
    const list = floorList(this.layout);
    const val = (ev: Event) => (ev.target as HTMLInputElement).value;
    return html`<section class="tile" aria-label="Våningar och rum">
      <div class="flh"><h3 style="flex-grow:1">Våningar och rum</h3><button class="btn2 small" @click=${() => (this.shape = false)}>Klar</button></div>
      <label>Beskriv ditt hem
        <textarea .value=${this.describe} placeholder="Till exempel: På övervåningen har vi tre sovrum och badrummet. I källaren finns tvättstugan och allrummet. Tvättmaskinen står i tvättstugan."
          @input=${(ev: Event) => { this.describe = val(ev); this.plan = null; }}></textarea></label>
      ${this.plan
        ? this.plan.floors.length || this.plan.moves.length
          ? html`<div class="plan">${describePlan(this.plan).map((l) => html`<span>${l}</span>`)}</div>
              <div class="ctl"><button class="btn1" @click=${() => { this.actions.applyHomePlan?.(this.plan!); this.plan = null; this.describe = ''; }}>Använd</button>
              <button class="btn2" @click=${() => (this.plan = null)}>Ändra texten</button></div>`
          : html`<span class="txt">Jag hittade inga rum i texten. Skriv till exempel ”I källaren finns tvättstugan och gymmet”.</span>`
        : html`<button class="btn2" ?disabled=${!this.describe.trim()} @click=${() => (this.plan = parseHome(this.describe, this.state.devices ?? []))}>Visa vad som ändras</button>`}
      ${list.map((f, i) => {
        const rooms = floors.find((x) => x.floor === f.id)?.rooms ?? [];
        return html`<div class="fl">
          <div class="flh">
            <h4 style="flex-grow:1;min-width:0;margin:0"><button class="rn flname" aria-label=${`Byt namn på ${f.name}`} @click=${() => this.openDlg({ kind: 'renFloor', id: f.id }, f.name)}>${f.name}</button></h4>
            <button class="ib" aria-label=${`Flytta ${f.name} upp`} ?disabled=${i === 0} @click=${() => moveFloor(f.id, -1)}>↑</button>
            <button class="ib" aria-label=${`Flytta ${f.name} ner`} ?disabled=${i === list.length - 1} @click=${() => moveFloor(f.id, 1)}>↓</button>
            <button class="ib" aria-label=${`Ta bort ${f.name}`} ?disabled=${list.length <= 1} @click=${() => removeFloor(f.id)}>×</button>
          </div>
          <div class="rooms">
            ${rooms.map((r) => html`<span class="rchip"><button class="rn" aria-label=${`Byt namn på ${r.name}`} @click=${() => this.openDlg({ kind: 'renRoom', name: r.name }, r.name)}>${r.name}</button>
                  ${r.devices.length ? html`<span class="muted" style="padding-left:6px">${r.devices.length}</span>` : nothing}
                  <button aria-label=${`Ta bort ${r.name}`} title=${r.devices.length ? 'Flytta enheterna först' : ''} ?disabled=${r.devices.length > 0} @click=${() => hideRoom(r.name)}>×</button></span>`)}
            <button class="ib" style="padding:0 14px" aria-label=${`Nytt rum på ${f.name}`} @click=${() => this.openDlg({ kind: 'room', floor: f.id })}>＋ Rum</button>
          </div>
        </div>`;
      })}
      <div class="fl"><button class="btn2" @click=${() => this.openDlg({ kind: 'floor' })}>＋ Våning</button></div>
    </section>`;
  }

  private moveTo(d: DeviceView) {
    const rooms = this.allRooms();
    return html`<label class="moveto"><span>Rum</span>
      <select aria-label=${`Rum för ${d.name}`} @change=${(ev: Event) => {
        const sel = ev.target as HTMLSelectElement;
        let room = sel.value;
        if (room === '__ny') {
          room = (prompt('Vad heter rummet?') ?? '').trim();
          if (!room) { sel.value = d.room; return; }
        }
        this.actions.moveDevice?.(d.id, room);
      }}>
        <option value="" ?selected=${!d.room}>Inget rum</option>
        ${rooms.map((r) => html`<option value=${r} ?selected=${d.room === r}>${r}</option>`)}
        <option value="__ny">Nytt rum …</option>
      </select></label>`;
  }

  // ---- redigering ----------------------------------------------------------------
  private startEdit(d?: DeviceView) {
    this.confirmRemove = false;
    if (!d) {
      this.edit = blank();
      return;
    }
    this.edit = {
      id: d.id, name: d.name, kind: d.kind, brand: d.brand, room: d.room, via: d.via, stId: d.stId, defaId: d.defaId, kiaId: d.kiaId,
      shortcuts: d.shortcuts.map((x) => ({ ...x })), notes: d.notes, serviceDays: d.serviceDays, serviceText: d.serviceText, lastService: d.lastService,
    };
    if (d.via === 'smartthings' && !this.choices) void this.loadChoices();
  }

  private set<K extends keyof DeviceInput>(k: K, v: DeviceInput[K]) {
    if (!this.edit) return;
    const next = { ...this.edit, [k]: v };
    if (k === 'kind') {
      const kind = v as DeviceKind;
      if (!this.edit.id) {
        next.serviceDays = KINDS[kind].service?.[0] ?? 0;
        next.serviceText = KINDS[kind].service?.[1] ?? '';
      }
      if (next.via === 'genvag' && !this.edit.shortcuts.some((s) => s.name.trim())) next.shortcuts = suggestShortcuts(next.name, kind);
    }
    if (k === 'via' && v === 'genvag' && !next.shortcuts.length) next.shortcuts = suggestShortcuts(next.name, next.kind);
    if (k === 'via' && v === 'smartthings' && !this.choices) void this.loadChoices();
    this.edit = next;
  }

  private setShortcut(i: number, patch: Partial<Shortcut>) {
    if (!this.edit) return;
    this.edit = { ...this.edit, shortcuts: this.edit.shortcuts.map((s, j) => (j === i ? { ...s, ...patch } : s)) };
  }

  private saveEdit(e?: Event) {
    e?.preventDefault();
    if (!this.edit) return;
    this.actions.saveDevice?.(this.edit);
    this.edit = null;
  }

  private editor() {
    const e = this.edit!;
    const kinds = Object.entries(KINDS) as [DeviceKind, (typeof KINDS)[DeviceKind]][];
    const val = (ev: Event) => (ev.target as HTMLInputElement).value;
    return html`<form class="tile" @submit=${this.saveEdit}>
      <h2 class="ed">${e.id ? `Ändra ${e.name}` : 'Lägg till maskin eller föremål'}</h2>
      <label>Namn<input .value=${e.name} placeholder="t.ex. Diskmaskinen" @input=${(ev: Event) => this.set('name', val(ev))} required /></label>
      <div class="two">
        <label>Typ<select @change=${(ev: Event) => this.set('kind', val(ev) as DeviceKind)}>
          ${kinds.map(([k, v]) => html`<option value=${k} ?selected=${e.kind === k}>${v.label}</option>`)}
        </select></label>
        <label>Rum<input .value=${e.room} list="rumlista" placeholder="t.ex. Köket" @input=${(ev: Event) => this.set('room', val(ev))} />
          <datalist id="rumlista">${this.allRooms().map((r) => html`<option value=${r}></option>`)}</datalist></label>
      </div>
      <div class="two">
        <label>Märke<input .value=${e.brand} placeholder="t.ex. Samsung" @input=${(ev: Event) => this.set('brand', val(ev))} /></label>
        <label>Styrs via<select @change=${(ev: Event) => this.set('via', val(ev) as DeviceVia)}>
          ${(Object.keys(VIA_LABEL) as DeviceVia[]).filter((v) => !['defa', 'kia', 'ps'].includes(v) || e.via === v).map((v) => html`<option value=${v} ?selected=${e.via === v}>${VIA_LABEL[v]}</option>`)}
        </select></label>
      </div>
      ${e.via === 'smartthings' ? this.stPicker(e) : nothing}
      ${this.errors.choices ? html`<span class="err">${this.errors.choices}</span>` : nothing}
      ${e.via === 'genvag' ? this.shortcutEditor(e) : nothing}
      <div class="two">
        <label>Påminn var (dagar, 0 = aldrig)<input type="number" inputmode="numeric" min="0" .value=${String(e.serviceDays)} @input=${(ev: Event) => this.set('serviceDays', Number(val(ev)) || 0)} /></label>
        <label>Senast gjort<input type="date" .value=${e.lastService} @input=${(ev: Event) => this.set('lastService', val(ev))} /></label>
      </div>
      ${e.serviceDays ? html`<label>Vad ska göras<input .value=${e.serviceText} placeholder="t.ex. Byt filter" @input=${(ev: Event) => this.set('serviceText', val(ev))} /></label>` : nothing}
      <label>Anteckningar<textarea .value=${e.notes} placeholder="Modell, garanti, var manualen finns …" @input=${(ev: Event) => this.set('notes', val(ev))}></textarea></label>
      <div class="ctl">
        <button class="btn1" type="submit" ?disabled=${!e.name.trim()}>Spara</button>
        <button class="btn2" type="button" @click=${() => (this.edit = null)}>Avbryt</button>
        ${e.id
          ? this.confirmRemove
            ? html`<button class="btn2 danger" type="button" @click=${() => { this.actions.removeDevice?.(e.id!); this.edit = null; }}>Ja, ta bort</button>`
            : html`<button class="btn2 danger" type="button" @click=${() => (this.confirmRemove = true)}>Ta bort</button>`
          : nothing}
      </div>
    </form>`;
  }

  private stPicker(e: DeviceInput) {
    const st = this.state.smartthings;
    if (!st?.configured) return html`<span class="txt">Logga in på SmartThings under Kopplingar först, så kan du välja enheten här.</span>`;
    if (!this.choices) return html`<span class="txt">${this.busy === 'choices' ? 'Hämtar enheter från SmartThings …' : html`<button class="btn2" type="button" @click=${() => this.loadChoices()}>Hämta enheter från SmartThings</button>`}</span>`;
    return html`<label>Enhet i SmartThings<select @change=${(ev: Event) => this.set('stId', (ev.target as HTMLSelectElement).value || undefined)}>
      <option value="" ?selected=${!e.stId}>Välj …</option>
      ${this.choices.map((c) => html`<option value=${c.id} ?selected=${e.stId === c.id}>${c.label} (${c.kindLabel})${c.linkedTo && c.linkedTo !== e.name ? ' · ' + c.linkedTo : ''}</option>`)}
    </select></label>`;
  }

  private shortcutEditor(e: DeviceInput) {
    return html`<span class="label">Knappar och kortkommandon</span>
      ${e.shortcuts.map(
        (s, i) => html`<div class="sc">
          <input aria-label="Knapptext" .value=${s.label} @input=${(ev: Event) => this.setShortcut(i, { label: (ev.target as HTMLInputElement).value })} />
          <input aria-label="Kortkommandots namn" .value=${s.name} @input=${(ev: Event) => this.setShortcut(i, { name: (ev.target as HTMLInputElement).value })} />
          <button class="x" type="button" aria-label="Ta bort knappen" @click=${() => this.set('shortcuts', e.shortcuts.filter((_, j) => j !== i))}>×</button>
        </div>`,
      )}
      <div class="ctl">
        <button class="btn2 small" type="button" @click=${() => this.set('shortcuts', [...e.shortcuts, { label: '', name: '' }])}>Ny knapp</button>
        <button class="btn2 small" type="button" @click=${() => this.set('shortcuts', suggestShortcuts(e.name, e.kind))}>Föreslå namn</button>
      </div>
      <span class="txt">Skapa ett kortkommando med exakt samma namn i appen Genvägar på iPaden, med åtgärden från ${e.brand === 'Dreame' ? 'Dreamehome' : e.brand === 'Google' ? 'Google Home' : 'tillverkarens app'}. Knappen kör det.</span>`;
  }

  private async loadChoices() {
    if (!this.actions.smartThingsDevices || !this.state.smartthings?.configured) return;
    this.busy = 'choices';
    try {
      this.choices = await this.actions.smartThingsDevices();
    } catch (err) {
      this.errors = { ...this.errors, choices: (err as Error).message || 'Kunde inte hämta enheterna.' };
    } finally {
      this.busy = '';
    }
  }

  render() {
    const list = this.state.devices ?? [];
    const floors = houseRooms(this.state, this.layout);
    const sel = list.find((d) => d.id === this.selected);
    const all = floors.flatMap((f) => f.rooms).filter((r) => r.devices.length);
    const others = list.filter((d) => d.kind === 'foremal' || !d.room);
    const shown = this.room ? floors.map((f) => ({ ...f, rooms: f.rooms.filter((r) => r.name === this.room) })).filter((f) => f.rooms.length) : floors;
    const open = !!(this.shape || this.edit || sel);
    const cols = open ? (window.innerWidth <= 1200 ? 2 : 3) : 4;
    const roomSection = (name: string, devs: DeviceView[]) => {
      const n = Math.min(cols, Math.max(1, devs.length));
      const on = devs.filter((d) => d.active).length;
      return html`<section class="room" aria-label=${name} style="grid-column: span ${n}">
        <h2><span>${name}</span><span>${on ? `${on} igång` : ''}</span></h2>
        <div class="grid" style="grid-template-columns: repeat(${n}, minmax(0, 1fr))">${[...devs].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'sv')).map((d) => this.tile(d))}</div>
      </section>`;
    };
    return html`<div class="screen">
      ${this.header('hemmet')}
      <div class="wrap ${open ? '' : 'full'}">
        <main>
          ${this.shortcutBanner()}
          ${list.length
            ? html`<div class="filters" role="group" aria-label="Rum">
                  <button class="fchip" aria-pressed=${this.room ? 'false' : 'true'} @click=${() => this.pickRoom('')}>Allt</button>
                  ${all.map((r) => html`<button class="fchip" aria-pressed=${this.room === r.name ? 'true' : 'false'} @click=${() => this.pickRoom(r.name)}>${r.active ? html`<i class="d"></i>` : nothing}${r.name}</button>`)}
                  ${open ? nothing : html`<span style="flex-grow:1"></span>
                    <button class="fchip act" @click=${() => this.startEdit()}>${plus}Lägg till</button>
                    <button class="fchip act" @click=${() => this.openShape()}>Våningar och rum</button>`}
                </div>
                ${shown.map((f) => {
                  const rooms = f.rooms.filter((r) => r.devices.length);
                  if (!rooms.length) return nothing;
                  return html`${shown.length > 1 ? html`<span class="floorlbl">${f.name}</span>` : nothing}${rooms.map((r) => roomSection(r.name, r.devices))}`;
                })}
                ${!this.room && others.length ? html`<span class="floorlbl">Föremål och övrigt</span>${roomSection('Utan rum', others)}` : nothing}`
            : html`<span class="empty">Inget i Hemmet än. Logga in på SmartThings och DEFA under Kopplingar, så kommer allt in av sig självt, eller lägg till en maskin för hand.</span>`}
        </main>
        ${open || !list.length
          ? html`<aside>
              ${this.shape ? this.shapeEditor() : this.edit ? this.editor() : sel ? html`<button class="btn2 small" style="align-self:flex-end" @click=${() => (this.selected = '')}>Stäng</button>${this.detail(sel)}` : this.overview(list)}
            </aside>`
          : nothing}
      </div>
      ${this.dialog()}
    </div>`;
  }
}
customElements.define('ch-hemmet', ChHemmet);
