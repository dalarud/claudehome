import { css, html, nothing } from 'lit';
import { KINDS, suggestShortcuts, VIA_LABEL, type DeviceKind, type DeviceVia, type Shortcut } from '../data/devices';
import type { DeviceInput, DeviceView, StChoice } from '../data/model';
import { back, plus } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

const ST_MSG: Record<string, string> = {
  ok: 'SmartThings är kopplat och förnyas automatiskt.',
  avbrutet: '!Inloggningen avbröts. Försök igen.',
  'ingen-app': '!Ingen SmartThings-app är konfigurerad på servern.',
};

function blank(kind: DeviceKind = 'annat'): DeviceInput {
  return { name: '', kind, brand: '', room: '', via: 'manuell', shortcuts: [], notes: '', serviceDays: KINDS[kind].service?.[0] ?? 0, serviceText: KINDS[kind].service?.[1] ?? '', lastService: '' };
}

/** Maskiner och föremål: lista, styrning, lägg till och ändra, SmartThings-koppling. */
export class ChMaskiner extends View {
  static properties = {
    ...View.properties,
    edit: { state: true },
    errors: { state: true },
    busy: { state: true },
    choices: { state: true },
    stMsg: { state: true },
    token: { state: true },
    confirmRemove: { state: true },
    manual: { state: true },
    clientId: { state: true },
    clientSecret: { state: true },
  };
  manual = false;
  clientId = '';
  clientSecret = '';
  edit: DeviceInput | null = null;
  errors: Record<string, string> = {};
  busy = '';
  choices: StChoice[] | null = null;
  stMsg = '';
  token = '';
  confirmRemove = false;

  static styles = [
    tokens,
    shared,
    css`
      .screen { gap: 16px; }
      .top { display: flex; align-items: center; gap: 18px; }
      .back { min-height: 48px; display: flex; align-items: center; gap: 8px; font-size: 16px; color: var(--text2); }
      h1 { font-size: 26px; font-weight: 400; margin: 0; flex-grow: 1; }
      .wrap { flex-grow: 1; display: flex; gap: 18px; min-height: 0; }
      .list { flex-grow: 1; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; overflow: auto; align-content: start; padding-right: 4px; }
      .card { background: var(--surface); border-radius: 20px; padding: 16px 18px; display: flex; flex-direction: column; gap: 8px; }
      .card.warn { box-shadow: inset 0 0 0 1px #6a3b2c; }
      .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
      .name { font-size: 19px; }
      .state { font-size: 21px; }
      .state.on { color: var(--ok); }
      .ctl { display: flex; gap: 8px; flex-wrap: wrap; }
      .ctl .btn1, .ctl .btn2 { min-height: 48px; padding: 0 16px; }
      .svc { display: flex; align-items: center; justify-content: space-between; gap: 8px; border-top: 1px solid var(--divider); padding-top: 8px; font-size: 15px; }
      .svc.due { color: var(--accent-text); }
      .small { min-height: 48px; padding: 0 14px; font-size: 15px; }
      .err { color: var(--accent-text); font-size: 15px; }
      .ok { color: var(--ok); font-size: 15px; }
      aside { width: 400px; flex-shrink: 0; display: flex; flex-direction: column; gap: 12px; overflow: auto; }
      aside .tile { gap: 10px; }
      h2 { font-size: 19px; font-weight: 500; margin: 0; }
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
        min-height: 60px; border-radius: 16px; border: 1px dashed #5a5752; background: transparent; color: var(--text); font-size: 17px;
        display: flex; align-items: center; justify-content: center; gap: 10px; cursor: pointer;
      }
      .choice-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 52px; border-top: 1px solid var(--divider); font-size: 16px; }
      .danger { border-color: #6a3b2c; color: var(--accent-text); }
      .empty { color: var(--text3); font-size: 17px; padding: 20px; }
    `,
  ];

  connectedCallback(): void {
    super.connectedCallback();
    const m = location.hash.match(/[?&]st=([^&]+)/);
    if (m) {
      const k = decodeURIComponent(m[1]);
      this.stMsg = ST_MSG[k] ?? `!SmartThings sa nej (${k}).`;
      history.replaceState(null, '', '#/maskiner');
      this.actions?.refreshSmartThings?.();
    }
  }

  // ---- knappar -----------------------------------------------------------------
  private async press(d: DeviceView, key: string) {
    this.busy = d.id + key;
    const err = await this.actions.deviceControl?.(d.id, key);
    this.busy = '';
    this.errors = { ...this.errors, [d.id]: err ?? '' };
  }

  private controls(d: DeviceView) {
    if (!d.controls.length) return nothing;
    return html`<div class="ctl">
      ${d.controls.map((c) =>
        c.href
          ? html`<a class=${c.primary ? 'btn1' : 'btn2'} href=${c.href} @click=${() => void this.actions.deviceControl?.(d.id, c.key)}>${c.label}</a>`
          : html`<button class=${c.primary ? 'btn1' : 'btn2'} ?disabled=${this.busy === d.id + c.key} @click=${() => this.press(d, c.key)}>${this.busy === d.id + c.key ? '…' : c.label}</button>`,
      )}
    </div>`;
  }

  private card(d: DeviceView) {
    const err = this.errors[d.id];
    return html`<section class="card ${d.warn || d.serviceDue ? 'warn' : ''}" aria-label=${d.name}>
      <div class="head">
        <span style="display:flex;flex-direction:column;gap:2px">
          <span class="name">${d.name}</span>
          <span class="muted">${[d.kindLabel, d.room, d.brand].filter(Boolean).join(' · ')}</span>
        </span>
        <button class="btn2 small" @click=${() => this.startEdit(d)}>Ändra</button>
      </div>
      ${d.state ? html`<span class="state ${d.running ? 'on' : ''}">${d.state}</span>` : nothing}
      ${d.note ? html`<span class="muted">${d.note}</span>` : nothing}
      ${d.notes ? html`<span class="txt">${d.notes}</span>` : nothing}
      ${this.controls(d)}
      ${err ? html`<span class="err">${err}</span>` : nothing}
      ${d.service
        ? html`<div class="svc ${d.serviceDue ? 'due' : ''}"><span>${d.service}</span><button class="btn2 small" @click=${() => this.actions.markServiced?.(d.id)}>Gjort</button></div>`
        : nothing}
    </section>`;
  }

  // ---- redigering ----------------------------------------------------------------
  private startEdit(d?: DeviceView) {
    this.confirmRemove = false;
    if (!d) {
      this.edit = blank();
      return;
    }
    this.edit = {
      id: d.id, name: d.name, kind: d.kind, brand: d.brand, room: d.room, via: d.via, stId: d.stId,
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
      <h2>${e.id ? `Ändra ${e.name}` : 'Lägg till maskin eller föremål'}</h2>
      <label>Namn<input .value=${e.name} placeholder="t.ex. Diskmaskinen" @input=${(ev: Event) => this.set('name', val(ev))} required /></label>
      <div class="two">
        <label>Typ<select @change=${(ev: Event) => this.set('kind', val(ev) as DeviceKind)}>
          ${kinds.map(([k, v]) => html`<option value=${k} ?selected=${e.kind === k}>${v.label}</option>`)}
        </select></label>
        <label>Rum<input .value=${e.room} placeholder="t.ex. Köket" @input=${(ev: Event) => this.set('room', val(ev))} /></label>
      </div>
      <div class="two">
        <label>Märke<input .value=${e.brand} placeholder="t.ex. Samsung" @input=${(ev: Event) => this.set('brand', val(ev))} /></label>
        <label>Styrs via<select @change=${(ev: Event) => this.set('via', val(ev) as DeviceVia)}>
          ${(Object.keys(VIA_LABEL) as DeviceVia[]).map((v) => html`<option value=${v} ?selected=${e.via === v}>${VIA_LABEL[v]}</option>`)}
        </select></label>
      </div>
      ${e.via === 'smartthings' ? this.stPicker(e) : nothing}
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
    if (!st?.configured) return html`<span class="txt">Logga in på SmartThings nedan först, så kan du välja enheten här.</span>`;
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

  // ---- SmartThings ----------------------------------------------------------------
  private async loadChoices() {
    if (!this.actions.smartThingsDevices || !this.state.smartthings?.configured) return;
    this.busy = 'choices';
    try {
      this.choices = await this.actions.smartThingsDevices();
    } catch (err) {
      this.stMsg = '!' + ((err as Error).message || 'Kunde inte hämta enheterna.');
    } finally {
      this.busy = '';
    }
  }

  private async connect() {
    if (!this.token.trim() || !this.actions.connectSmartThings) return;
    this.busy = 'connect';
    this.stMsg = await this.actions.connectSmartThings(this.token.trim());
    this.busy = '';
    if (!this.stMsg.startsWith('!')) {
      this.token = '';
      this.choices = null;
      await this.loadChoices();
    }
  }

  private async makePermanent(manual = false) {
    const st = this.state.smartthings;
    if (st?.oauth && !manual) {
      location.href = '/st/oauth/start';
      return;
    }
    this.busy = 'oauth';
    const r = await this.actions.setupSmartThingsOAuth?.(manual ? { id: this.clientId, secret: this.clientSecret } : undefined);
    this.busy = '';
    if (r === 'ok') {
      location.href = '/st/oauth/start';
      return;
    }
    this.stMsg = r ?? '!Går inte här.';
    this.manual = true;
  }

  private permanent() {
    return html`<div style="display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--divider);padding-top:10px">
      <span class="txt"><b>Gör kopplingen permanent.</b> Panelen skapar en egen app i ditt SmartThings-konto, sedan loggar du in med ditt Samsung-konto en gång. Därefter förnyas inloggningen av sig själv så länge panelen används minst en gång i månaden.</span>
      <button class="btn1" ?disabled=${this.busy === 'oauth'} @click=${() => this.makePermanent()}>${this.busy === 'oauth' ? 'Skapar …' : 'Gör permanent'}</button>
      ${this.manual
        ? html`<span class="txt">Går det inte automatiskt: skapa ett projekt av typen API Access på developer.smartthings.com/workspace med redirect-adressen <b>${location.origin}/st/oauth/callback</b> och behörigheterna r:devices:*, x:devices:* och r:locations:*. Klistra in klient-id och hemlighet här.</span>
            <label>Klient-id<input autocomplete="off" .value=${this.clientId} @input=${(ev: Event) => (this.clientId = (ev.target as HTMLInputElement).value)} /></label>
            <label>Klienthemlighet<input type="password" autocomplete="off" .value=${this.clientSecret} @input=${(ev: Event) => (this.clientSecret = (ev.target as HTMLInputElement).value)} /></label>
            <button class="btn2" ?disabled=${!this.clientId.trim() || !this.clientSecret.trim() || this.busy === 'oauth'} @click=${() => this.makePermanent(true)}>Spara och logga in</button>`
        : nothing}
    </div>`;
  }

  private addFromSt(c: StChoice) {
    const d = blank(c.kind);
    this.actions.saveDevice?.({ ...d, name: c.label, via: 'smartthings', stId: c.id, brand: 'Samsung SmartThings' });
    this.choices = (this.choices ?? []).map((x) => (x.id === c.id ? { ...x, linkedTo: c.label } : x));
  }

  private msgLine(t: string) {
    if (!t) return nothing;
    return t.startsWith('!') ? html`<span class="err">${t.slice(1)}</span>` : html`<span class="ok">${t}</span>`;
  }

  private stPanel() {
    const st = this.state.smartthings;
    if (!st) return nothing;
    if (!st.available)
      return html`<section class="tile"><h2>SmartThings</h2><span class="txt">SmartThings går via panelens server och fungerar på den publicerade panelen, inte i utvecklingsläget.</span></section>`;
    return html`<section class="tile">
      <h2>SmartThings</h2>
      ${st.configured
        ? html`<span class="txt">${st.kind === 'oauth' ? 'Inloggat. Förnyas automatiskt.' : `Inloggat med personlig token${st.expires ? `, gäller till ungefär ${new Date(st.expires).toLocaleString('sv-SE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}. Samsung låter nya token gälla i 24 timmar.`}</span>
            ${st.error ? html`<span class="err">${st.error}</span>` : nothing}
            <div class="ctl">
              <button class="btn2 small" ?disabled=${this.busy === 'choices'} @click=${() => this.loadChoices()}>${this.busy === 'choices' ? 'Hämtar …' : 'Visa enheter'}</button>
              <button class="btn2 small danger" @click=${() => this.actions.disconnectSmartThings?.()}>Koppla från</button>
            </div>
            ${st.kind === 'pat' ? this.permanent() : nothing}`
        : html`<span class="txt">Tvättmaskinen och torktumlaren styrs via SmartThings. ${st.oauth ? 'Logga in med ditt Samsung-konto, eller' : ''} Skapa en personlig token på account.smartthings.com/tokens (kryssa i Devices: läsa och styra) och klistra in den här.</span>
            ${st.oauth ? html`<a class="btn1" href="/st/oauth/start">Logga in med SmartThings</a>` : nothing}
            <label>Personlig token<input type="password" autocomplete="off" .value=${this.token} @input=${(ev: Event) => (this.token = (ev.target as HTMLInputElement).value)} /></label>
            <button class="btn1" ?disabled=${!this.token.trim() || this.busy === 'connect'} @click=${this.connect}>${this.busy === 'connect' ? 'Kontrollerar …' : 'Koppla SmartThings'}</button>`}
      ${this.msgLine(this.stMsg)}
      ${st.configured && this.choices
        ? this.choices.length
          ? this.choices.map(
              (c) => html`<div class="choice-row"><span>${c.label}<br /><span class="muted">${c.kindLabel}${c.linkedTo ? ' · i panelen som ' + c.linkedTo : ''}</span></span>
                ${c.linkedTo ? nothing : html`<button class="btn2 small" @click=${() => this.addFromSt(c)}>Lägg till</button>`}</div>`,
            )
          : html`<span class="txt">Inga enheter i SmartThings.</span>`
        : nothing}
    </section>`;
  }

  render() {
    const list = this.state.devices ?? [];
    const machines = list.filter((d) => d.kind !== 'foremal');
    const things = list.filter((d) => d.kind === 'foremal');
    return html`<div class="screen">
      <div class="top">
        <a class="back" href="#/enheter">${back}Enheter</a>
        <h1>Maskiner och föremål</h1>
        <span class="muted">${list.length} st · sparas på den här enheten</span>
      </div>
      <div class="wrap">
        <div class="list">
          ${this.state.devices ? [...machines, ...things].map((d) => this.card(d)) : html`<span class="empty">Maskinlistan finns i det fristående läget.</span>`}
        </div>
        <aside>
          ${this.edit ? this.editor() : this.state.devices ? html`<button class="add" @click=${() => this.startEdit()}>${plus}Lägg till maskin eller föremål</button>` : nothing}
          ${this.stPanel()}
          <section class="tile">
            <h2>Dreame och Google Nest</h2>
            <span class="txt">Dreame och Google har inget öppet gränssnitt som panelen kan nå direkt. Knapparna kör i stället kortkommandon i appen Genvägar. Där kan du lägga Dreamehome-appens åtgärder (starta, skicka hem) och Google Home-appens (spela, volym). Namnen står under Ändra.</span>
          </section>
        </aside>
      </div>
    </div>`;
  }
}
customElements.define('ch-maskiner', ChMaskiner);
