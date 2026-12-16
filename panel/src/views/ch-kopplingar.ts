import { css, html, nothing } from 'lit';
import type { SourceStatus } from '../data/model';
import { check, spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

const ST_MSG: Record<string, string> = {
  ok: 'SmartThings är kopplat och förnyas automatiskt.',
  avbrutet: '!Inloggningen avbröts. Försök igen.',
  'ingen-app': '!Ingen SmartThings-app är konfigurerad på servern.',
};

const PRIVACY = ['Inloggningar sparas på panelens server, aldrig i webbläsaren', 'Ljud sparas aldrig', 'Ingen kamera i hubben', 'Ingen reklam, ingen dataförsäljning'];

type Pick = 'SmartThings' | 'DEFA-laddaren' | 'Dreame och Nest' | 'Claude' | 'Panelen';

/** Kopplingar: allt panelen hämtar från eller styr, och husets hälsa. */
export class ChKopplingar extends View {
  static properties = {
    ...View.properties,
    pick: { state: true },
    busy: { state: true },
    stMsg: { state: true },
    defaMsg: { state: true },
    token: { state: true },
    manual: { state: true },
    clientId: { state: true },
    clientSecret: { state: true },
    phone: { state: true },
    code: { state: true },
  };
  pick: Pick | '' = '';
  busy = '';
  stMsg = '';
  defaMsg = '';
  token = '';
  manual = false;
  clientId = '';
  clientSecret = '';
  phone = '';
  code = '';

  static styles = [
    tokens,
    shared,
    css`
      .wrap { flex-grow: 1; display: flex; gap: 24px; min-height: 0; }
      main { flex-grow: 1; display: flex; flex-direction: column; gap: 14px; min-width: 0; overflow: auto; }
      .health { border: 1px solid #4a3a32; gap: 2px; }
      .cats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
      .cat {
        min-height: 70px; padding: 10px 16px; border-radius: 14px; background: var(--surface); display: flex; flex-direction: column;
        justify-content: center; gap: 2px; border: 1px solid transparent; color: var(--text); font: inherit; text-align: left;
      }
      button.cat { cursor: pointer; }
      .cat[aria-pressed='true'] { border-color: var(--text3); background: var(--surface2); }
      .dot { width: 8px; height: 8px; border-radius: 4px; background: var(--plain); flex-shrink: 0; }
      .dot.ok { background: var(--ok); }
      aside { width: 410px; flex-shrink: 0; display: flex; flex-direction: column; gap: 12px; overflow: auto; }
      aside .tile { gap: 10px; }
      h2 { font-size: 21px; font-weight: 400; margin: 0; }
      .txt { font-size: 15px; line-height: 1.45; color: var(--text2); }
      .ctl { display: flex; gap: 8px; flex-wrap: wrap; }
      .small { min-height: 48px; padding: 0 14px; font-size: 15px; }
      .err { color: var(--accent-text); font-size: 15px; }
      .ok { color: var(--ok); font-size: 15px; }
      .danger { border-color: #6a3b2c; color: var(--accent-text); }
      label { display: flex; flex-direction: column; gap: 5px; font-size: 15px; color: var(--text3); }
      input {
        min-height: 48px; border-radius: 12px; border: 1px solid var(--line); background: var(--surface2); color: var(--text);
        font: inherit; font-size: 16px; padding: 0 12px; outline: none; width: 100%; box-sizing: border-box;
      }
      input:focus { border-color: var(--accent); }
      .priv { min-height: 48px; display: flex; align-items: center; gap: 12px; border-top: 1px solid var(--divider); font-size: 15px; }
    `,
  ];

  connectedCallback(): void {
    super.connectedCallback();
    const m = location.hash.match(/[?&]st=([^&]+)/);
    if (m) {
      const k = decodeURIComponent(m[1]);
      this.pick = 'SmartThings';
      this.stMsg = ST_MSG[k] ?? `!SmartThings sa nej (${k}).`;
      history.replaceState(null, '', '#/kopplingar');
      this.actions?.refreshSmartThings?.();
    }
  }

  private issue(i: { id: string; text: string; action: string }) {
    const go = (href: string) => html`<div class="row"><span>${i.text}</span><a class="btn2" href=${href}>${i.action}</a></div>`;
    if (i.action === 'Hemmet' || i.action === 'Maskiner') return go('#/hemmet');
    if (i.action === 'Inställningar') return go('#/installningar');
    if (i.action === 'Kopplingar')
      return html`<div class="row"><span>${i.text}</span><button class="btn2" @click=${() => (this.pick = i.id === 'defa' ? 'DEFA-laddaren' : 'SmartThings')}>Visa</button></div>`;
    if (i.action === 'Försök igen' && this.actions.refresh) return html`<div class="row"><span>${i.text}</span><button class="btn2" @click=${() => this.actions.refresh?.()}>${i.action}</button></div>`;
    return html`<div class="row"><span>${i.text}</span><a class="btn2" href="#/samtal" @click=${() => this.actions.ask(i.text)}>${i.action}</a></div>`;
  }

  private card(c: SourceStatus) {
    const map: Record<string, Pick> = { SmartThings: 'SmartThings', 'DEFA-laddaren': 'DEFA-laddaren', 'Dreame och Nest': 'Dreame och Nest', Claude: 'Claude' };
    const p = map[c.name];
    const inner = html`<span style="font-size:17px;display:flex;align-items:center;gap:8px"><i class="dot ${c.ok ? 'ok' : ''}"></i>${c.name}</span><span class="muted">${c.state}</span>`;
    return p
      ? html`<button class="cat" aria-pressed=${this.current() === p ? 'true' : 'false'} @click=${() => (this.pick = p)}>${inner}</button>`
      : html`<div class="cat">${inner}</div>`;
  }

  private current(): Pick {
    if (this.pick) return this.pick;
    const s = this.state;
    if (s.smartthings && !s.smartthings.configured) return 'SmartThings';
    if (s.defa && !s.defa.configured) return 'DEFA-laddaren';
    return s.smartthings ? 'SmartThings' : 'Panelen';
  }

  private async connect() {
    if (!this.token.trim() || !this.actions.connectSmartThings) return;
    this.busy = 'connect';
    this.stMsg = await this.actions.connectSmartThings(this.token.trim());
    this.busy = '';
    if (!this.stMsg.startsWith('!')) {
      this.token = '';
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
              <button class="btn2 small" @click=${() => this.actions.refreshSmartThings?.()}>Hämta enheter nu</button>
              <button class="btn2 small danger" @click=${() => this.actions.disconnectSmartThings?.()}>Koppla från</button>
            </div>
            ${st.kind === 'pat' ? this.permanent() : nothing}`
        : html`<span class="txt">Tv:n, tvättmaskinen och torktumlaren finns i SmartThings. Allt där kommer in i Hemmet av sig självt. ${st.oauth ? 'Logga in med ditt Samsung-konto, eller' : ''} Skapa en personlig token på account.smartthings.com/tokens (kryssa i Devices: läsa och styra) och klistra in den här.</span>
            ${st.oauth ? html`<a class="btn1" href="/st/oauth/start">Logga in med SmartThings</a>` : nothing}
            <label>Personlig token<input type="password" autocomplete="off" .value=${this.token} @input=${(ev: Event) => (this.token = (ev.target as HTMLInputElement).value)} /></label>
            <button class="btn1" ?disabled=${!this.token.trim() || this.busy === 'connect'} @click=${this.connect}>${this.busy === 'connect' ? 'Kontrollerar …' : 'Koppla SmartThings'}</button>`}
      ${this.msgLine(this.stMsg)}
    </section>`;
  }

  // ---- DEFA ----------------------------------------------------------------------
  private async sendCode() {
    if (!this.actions.defaSendCode) return;
    this.busy = 'defa';
    this.defaMsg = await this.actions.defaSendCode(this.phone);
    this.busy = '';
  }

  private async defaLogin() {
    if (!this.actions.defaLogin) return;
    this.busy = 'defa';
    this.defaMsg = await this.actions.defaLogin(this.code);
    this.busy = '';
    if (!this.defaMsg.startsWith('!')) this.code = '';
  }

  private defaPanel() {
    const d = this.state.defa;
    if (!d) return nothing;
    if (!d.available)
      return html`<section class="tile"><h2>DEFA-laddaren</h2><span class="txt">DEFA går via panelens server och fungerar på den publicerade panelen, inte i utvecklingsläget.</span></section>`;
    return html`<section class="tile">
      <h2>DEFA-laddaren</h2>
      ${d.configured
        ? html`<span class="txt">Inloggat med ${d.phone ?? 'ditt nummer'}. ${d.connectors ? `${d.connectors === 1 ? 'Laddaren' : d.connectors + ' laddare'} finns i Hemmet med läge, effekt och knappar för start, stopp, laddström och eco.` : 'DEFA visar ingen laddare på kontot.'}</span>
            ${d.error ? html`<span class="err">${d.error}</span>` : nothing}
            <div class="ctl"><a class="btn1" href="#/hemmet">Till Hemmet</a><button class="btn2 small danger" @click=${() => this.actions.defaLogout?.()}>Logga ut</button></div>`
        : html`<span class="txt">Logga in med samma mobilnummer som i DEFA Power-appen. DEFA skickar en sms-kod. Inloggningen sparas på panelens server och behöver inte göras om.</span>
            <label>Mobilnummer<input type="tel" inputmode="tel" autocomplete="tel" placeholder="070-123 45 67" .value=${this.phone} @input=${(ev: Event) => (this.phone = (ev.target as HTMLInputElement).value)} /></label>
            <button class=${d.pending ? 'btn2' : 'btn1'} ?disabled=${this.phone.replace(/\D/g, '').length < 9 || this.busy === 'defa'} @click=${this.sendCode}>${d.pending ? 'Skicka ny kod' : 'Skicka sms-kod'}</button>
            ${d.pending
              ? html`<label>Koden från sms:et<input inputmode="numeric" autocomplete="one-time-code" .value=${this.code} @input=${(ev: Event) => (this.code = (ev.target as HTMLInputElement).value)} /></label>
                  <button class="btn1" ?disabled=${!this.code.trim() || this.busy === 'defa'} @click=${this.defaLogin}>${this.busy === 'defa' ? 'Loggar in …' : 'Logga in'}</button>`
              : nothing}`}
      ${this.msgLine(this.defaMsg)}
      <span class="txt" style="color:var(--text3)">DEFA har inget officiellt gränssnitt. Panelen använder samma väg som DEFA Power-appen; ändrar DEFA den kan kopplingen sluta fungera tills panelen uppdateras.</span>
    </section>`;
  }

  private shortcutsPanel() {
    return html`<section class="tile">
      <h2>Dreame och Google Nest</h2>
      <span class="txt">Dreame och Google har inget öppet gränssnitt som panelen kan nå. Knapparna för robotdammsugaren, gräsklipparen och Nest-högtalaren kör i stället kortkommandon i appen Genvägar på iPaden. Där lägger du Dreamehome-appens åtgärder (starta, skicka hem) och Google Home-appens (spela, volym) under exakt de namn som står under Ändra i Hemmet.</span>
      <span class="txt">Läget (städar, laddar, spelar) syns därför inte i panelen, bara i tillverkarens app.</span>
      <a class="btn2" href="#/hemmet">Till Hemmet</a>
    </section>`;
  }

  private claudePanel() {
    return html`<section class="tile">
      <h2>Claude</h2>
      <span class="txt">Claude skriver morgonbeskedet, svarar på frågor och kan trycka på knapparna i Hemmet efter ert ja. Värmen styrs av en fast algoritm, inte av Claude.</span>
      <a class="btn1" href="#/installningar">Inställningar</a>
    </section>`;
  }

  private panelPanel() {
    const s = this.state;
    return html`<section class="tile">
      <h2>Panelen</h2>
      <span class="txt">${s.source === 'local'
        ? 'Fristående läge: riktiga elpriser, väder och värmeplan. Enheter via SmartThings, DEFA och kortkommandon. Värmepumpen, lampor och sensorer kommer med Home Assistant.'
        : s.demo ? 'Demoläge: ingen koppling till huset.' : s.connected ? 'Ansluten till Home Assistant.' : 'Försöker nå Home Assistant…'}</span>
      <div class="ctl">
        <a class="btn1" href="#/installningar">Inställningar</a>
        <a class="btn2" href="#/vila">Vila</a>
        ${s.demo || s.source === 'local'
          ? html`<a class="btn2" href="#/larm" @click=${() => this.dispatchEvent(new CustomEvent('demo-alarm', { bubbles: true, composed: true }))}>${s.demo ? 'Prova larm' : 'Larmövning'}</a>`
          : nothing}
      </div>
      <span class="label" style="margin-top:6px">Integritet</span>
      ${PRIVACY.map((t) => html`<div class="priv">${check}${t}</div>`)}
    </section>`;
  }

  render() {
    const s = this.state;
    const cur = this.current();
    return html`<div class="screen">
      ${this.header('kopplingar')}
      <div class="wrap">
        <main>
          <section class="tile health" aria-label="Husets hälsa">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">${spark(20)}<span class="serif" style="font-size:21px">${s.health.title}</span></div>
            ${s.health.issues.map((i) => this.issue(i))}
          </section>
          <div class="cats">
            ${s.sources
              ? s.sources.map((c) => this.card(c))
              : s.categories.map((c) => html`<div class="cat"><span style="font-size:17px">${c.name}</span><span class="muted">${c.state}</span></div>`)}
            <a class="cat" href="#/anpassa">
              <span style="font-size:17px">Utseende och upplägg</span><span class="muted">Rutor på Hem, våningar, favoriter, färger</span>
            </a>
            <button class="cat" aria-pressed=${cur === 'Panelen' ? 'true' : 'false'} @click=${() => (this.pick = 'Panelen')}>
              <span style="font-size:17px">Panelen och integritet</span><span class="muted">Inställningar, vila, larmövning</span>
            </button>
          </div>
        </main>
        <aside>
          ${cur === 'SmartThings' ? this.stPanel() : cur === 'DEFA-laddaren' ? this.defaPanel() : cur === 'Dreame och Nest' ? this.shortcutsPanel() : cur === 'Claude' ? this.claudePanel() : this.panelPanel()}
        </aside>
      </div>
    </div>`;
  }
}
customElements.define('ch-kopplingar', ChKopplingar);
