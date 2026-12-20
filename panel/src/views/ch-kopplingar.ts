import { shortcutName } from '../data/devices';
import '../components/ch-par';
import { css, html, nothing } from 'lit';
import type { SourceStatus } from '../data/model';
import { check, spark } from '../icons';
import { ageText, PERSON_COLORS } from '../data/plats';
import { HemClient } from '../data/hem';
import { ResaClient } from '../data/resa';
import { PsClient } from '../data/ps';
import '../components/ch-spel';
import { shared, tokens } from '../styles';
import { View } from './base';

const ST_MSG: Record<string, string> = {
  ok: 'SmartThings är kopplat och förnyas automatiskt.',
  avbrutet: '!Inloggningen avbröts. Försök igen.',
  'ingen-app': '!Ingen SmartThings-app är konfigurerad på servern.',
};

const PRIVACY = ['Inloggningar sparas på panelens server, aldrig i webbläsaren', 'Ljud sparas aldrig', 'Kameran tittar bara när larmet är på; bilder raderas efter två dygn', 'Ingen reklam, ingen dataförsäljning'];

/** Kopplingsvarningar (halsa-<id>) och vilken koppling Visa öppnar. */
const HALSA_PICK: Record<string, Pick> = {
  'halsa-ps': 'PlayStation',
  'halsa-st': 'SmartThings',
  'halsa-defa': 'DEFA-laddaren',
  'halsa-kia': 'Bilen (Kia)',
  'halsa-spotify': 'Musik (Spotify)',
  'halsa-resa': 'Trafikverket',
};

type Pick = 'PlayStation' | 'Trafikverket' | 'Musik (Spotify)' | 'SmartThings' | 'DEFA-laddaren' | 'Bilen (Kia)' | 'Telefonerna' | 'Dreame och Nest' | 'Claude' | 'Panelen';

/** Kopplingar: allt panelen hämtar från eller styr, och husets hälsa. */
export class ChKopplingar extends View {
  static properties = {
    ...View.properties,
    pick: { state: true },
    busy: { state: true },
    stMsg: { state: true },
    defaMsg: { state: true },
    psMsg: { state: true },
    npsso: { state: true },
    psKey: { state: true },
    token: { state: true },
    manual: { state: true },
    clientId: { state: true },
    clientSecret: { state: true },
    phone: { state: true },
    code: { state: true },
    kiaEmail: { state: true },
    tvKey: { state: true },
    claudeMsg: { state: true },
    tvMsg: { state: true },
    kiaPass: { state: true },
    kiaPin: { state: true },
    kiaMsg: { state: true },
    newName: { state: true },
    newColor: { state: true },
    platsMsg: { state: true },
    showUrl: { state: true },
    confirmPerson: { state: true },
    spId: { state: true },
    spMsg: { state: true },
  };
  spId = '';
  spMsg = '';
  kiaEmail = '';
  tvKey = '';
  claudeMsg = '';
  tvMsg = '';
  kiaPass = '';
  kiaPin = '';
  kiaMsg = '';
  newName = '';
  newColor = PERSON_COLORS[0];
  platsMsg = '';
  /** Personen vars rapportadress och instruktioner visas. */
  showUrl: { id: string; name: string; url: string } | null = null;
  confirmPerson = '';
  pick: Pick | '' = '';
  busy = '';
  stMsg = '';
  defaMsg = '';
  psMsg = '';
  npsso = sessionStorage.getItem('ch-npsso') ?? '';
  psKey = 0;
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
      .note { font-size: 15px; line-height: 1.45; color: var(--text2); background: rgba(217, 119, 87, 0.1); border: 1px solid rgba(217, 119, 87, 0.35); border-radius: 12px; padding: 12px 14px; }
      .cats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
      .cat {
        min-height: 62px; padding: 8px 14px; border-radius: 14px; min-width: 0; background: var(--surface); display: flex; flex-direction: column;
        justify-content: center; gap: 2px; border: 1px solid transparent; color: var(--text); font: inherit; text-align: left;
      }
      .scrow { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-top: 1px solid var(--divider); }
      .scn { flex-grow: 1; min-width: 0; display: flex; flex-direction: column; font-size: 16px; }
      .scn .url { font-size: 15px; color: var(--text3); overflow-wrap: anywhere; }
      .cat .muted { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 14px; }
      button.cat { cursor: pointer; }
      .cat[aria-pressed='true'] { border-color: var(--text3); background: var(--surface2); }
      .dot { width: 8px; height: 8px; border-radius: 4px; background: var(--plain); flex-shrink: 0; }
      .dot.ok { background: var(--ok); }
      aside { width: 380px; flex-shrink: 0; display: flex; flex-direction: column; gap: 12px; overflow: auto; }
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
      .person { display: flex; align-items: center; gap: 12px; min-height: 56px; border-top: 1px solid var(--divider); }
      .av { width: 40px; height: 40px; border-radius: 20px; display: grid; place-items: center; color: #1a1714; font-size: 17px; font-weight: 600; flex-shrink: 0; }
      .grow { flex-grow: 1; display: flex; flex-direction: column; min-width: 0; }
      .swatches { display: flex; gap: 8px; }
      .sw { width: 48px; height: 48px; border-radius: 24px; border: 3px solid transparent; cursor: pointer; }
      .sw[aria-pressed='true'] { border-color: var(--text); }
      .url { font-family: ui-monospace, monospace; font-size: 13px; word-break: break-all; background: var(--surface2); border-radius: 10px; padding: 10px; color: var(--text); user-select: all; }
      ol { margin: 0; padding-left: 22px; display: flex; flex-direction: column; gap: 6px; font-size: 15px; line-height: 1.45; color: var(--text2); }
      select {
        min-height: 48px; border-radius: 12px; border: 1px solid var(--line); background: var(--surface2); color: var(--text);
        font: inherit; font-size: 15px; padding: 0 10px; max-width: 100%;
      }
      .toggle { display: flex; flex-direction: row; align-items: center; justify-content: space-between; gap: 12px; min-height: 56px; font-size: 15px; color: var(--text); }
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
    const v = location.hash.match(/[?&]valj=([^&]+)/);
    if (v) {
      const map: Record<string, Pick> = { spotify: 'Musik (Spotify)', smartthings: 'SmartThings', defa: 'DEFA-laddaren', kia: 'Bilen (Kia)', trafikverket: 'Trafikverket', platser: 'Telefonerna', dreame: 'Dreame och Nest', claude: 'Claude', panelen: 'Panelen' };
      const k = map[decodeURIComponent(v[1])];
      if (k) this.pick = k;
      history.replaceState(null, '', '#/kopplingar');
    }
    const sp = location.hash.match(/[?&]spotify=([^&]+)/);
    if (sp) {
      const k = decodeURIComponent(sp[1]);
      this.pick = 'Musik (Spotify)';
      this.spMsg = k === 'ok' ? 'Spotify är kopplat. Musiken finns under noten uppe till höger.' : '!' + k;
      history.replaceState(null, '', '#/kopplingar');
    }
  }

  // ---- Spotify -------------------------------------------------------------------
  private async saveSpotify() {
    this.busy = 'spotify';
    const err = (await this.actions.spotifySetup?.(this.spId.trim())) ?? 'Går inte här.';
    this.busy = '';
    if (err) {
      this.spMsg = '!' + err;
      return;
    }
    location.href = '/spotify/login';
  }

  private spotifyPanel() {
    const m = this.state.music;
    if (!m) return nothing;
    if (!m.available)
      return html`<section class="tile"><h2>Musik (Spotify)</h2><span class="txt">Spotify går via panelens server och fungerar på den publicerade panelen.</span></section>`;
    if (m.connected)
      return html`<section class="tile">
        <h2>Musik (Spotify)</h2>
        <span class="txt">Inloggat${m.user ? ' som ' + m.user : ''}. ${m.devices.length ? `Högtalare som syns nu: ${m.devices.map((d) => d.name).join(', ')}.` : 'Ingen högtalare syns just nu.'}</span>
        ${m.error ? html`<span class="err">${m.error}</span>` : nothing}
        ${this.msgLine(this.spMsg)}
        <div class="ctl"><a class="btn1" href="#/musik">Till musiken</a><button class="btn2 small danger" @click=${() => this.actions.spotifyLogout?.()}>Logga ut</button></div>
        <span class="txt" style="color:var(--text3)">Nest-högtalaren syns för Spotify en stund efter att den använts. Syns den inte: spela något på den från Spotify-appen en gång.</span>
      </section>`;
    return html`<section class="tile">
      <h2>Musik (Spotify)</h2>
      <ch-par what="spotify" @poll=${() => this.actions.recheck?.('spotify')}></ch-par>
      <span class="label">Eller här på paddan</span>
      ${m.configured
        ? html`<span class="txt">Appen är sparad. Logga in med ditt Spotify-konto.</span>
            <a class="btn1" href="/spotify/login">Logga in hos Spotify</a>
            <button class="btn2 small" @click=${() => this.actions.spotifySetup?.('')}>Byt app</button>`
        : html`<span class="txt">Spotify kräver en egen liten app (gratis, tar två minuter):</span>
            <ol class="txt" style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:4px">
              <li>Gå till <b>developer.spotify.com/dashboard</b> och logga in med ditt Spotify-konto.</li>
              <li>Create app. Namn: Claude Home. Kryssa i <b>Web API</b>.</li>
              <li>Redirect URI: <b>${m.redirect || location.origin + '/spotify/callback'}</b></li>
              <li>Spara, öppna Settings och kopiera <b>Client ID</b> hit.</li>
            </ol>
            <label>Client ID<input autocomplete="off" spellcheck="false" .value=${this.spId} @input=${(ev: Event) => (this.spId = (ev.target as HTMLInputElement).value)} /></label>
            <button class="btn1" ?disabled=${this.spId.trim().length < 32 || this.busy === 'spotify'} @click=${() => this.saveSpotify()}>${this.busy === 'spotify' ? 'Sparar …' : 'Spara och logga in'}</button>`}
      ${this.msgLine(this.spMsg)}
    </section>`;
  }

  private issue(i: { id: string; text: string; action: string }) {
    const go = (href: string) => html`<div class="row"><span>${i.text}</span><a class="btn2" href=${href}>${i.action}</a></div>`;
    if (i.action === 'Hemmet' || i.action === 'Maskiner') return go('#/hemmet');
    if (i.action === 'Inställningar') return go('#/installningar');
    if (i.action === 'Kopplingar')
      return html`<div class="row"><span>${i.text}</span><button class="btn2" @click=${() => (this.pick = HALSA_PICK[i.id] ?? (i.id === 'defa' ? 'DEFA-laddaren' : i.id.startsWith('kia') ? 'Bilen (Kia)' : i.id.startsWith('plats') ? 'Telefonerna' : 'SmartThings'))}>Visa</button></div>`;
    if (i.action === 'Försök igen' && this.actions.refresh) return html`<div class="row"><span>${i.text}</span><button class="btn2" @click=${() => this.actions.refresh?.()}>${i.action}</button></div>`;
    return html`<div class="row"><span>${i.text}</span><a class="btn2" href="#/samtal" @click=${() => this.actions.ask(i.text)}>${i.action}</a></div>`;
  }

  private card(c: SourceStatus) {
    const map: Record<string, Pick> = { PlayStation: 'PlayStation', 'Musik (Spotify)': 'Musik (Spotify)', SmartThings: 'SmartThings', 'DEFA-laddaren': 'DEFA-laddaren', 'Bilen (Kia)': 'Bilen (Kia)', Trafikverket: 'Trafikverket', Telefonerna: 'Telefonerna', 'Dreame och Nest': 'Dreame och Nest', Claude: 'Claude' };
    const p = map[c.name];
    const inner = html`<span style="font-size:16px;display:flex;align-items:center;gap:8px;min-width:0"><i class="dot ${c.ok ? 'ok' : ''}" style="flex-shrink:0"></i><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0">${c.name}</span></span><span class="muted">${c.state}</span>`;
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
      <div class="note"><b>Samsung tar betalt sedan 15 december 2026.</b> Allt som läser eller styr SmartThings utifrån, även den här panelen och Home Assistant, kräver nu Samsungs Developer Plan (4,99 USD i månaden). Planen säljs inte i Sverige än, men avstängningen gäller ändå. Utan plan svarar SmartThings inte panelen.
        <br />Gratisvägen är lokal: med Home Assistant hemma pratar tillägget LocalThings direkt med tvätten och torken, och tv:n styrs i hemnätet. Det är nästa steg i byggplanen. Under tiden fungerar SmartThings-appen som vanligt.</div>
      ${st.configured
        ? html`<span class="txt">${st.kind === 'oauth' ? 'Inloggat. Förnyas automatiskt.' : `Inloggat med personlig token${st.expires ? `, gäller till ungefär ${new Date(st.expires).toLocaleString('sv-SE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}. Samsung låter nya token gälla i 24 timmar.`}</span>
            ${st.error ? html`<span class="err">${st.error}</span>` : nothing}
            <div class="ctl">
              <button class="btn2 small" @click=${() => this.actions.refreshSmartThings?.()}>Hämta enheter nu</button>
              <button class="btn2 small danger" @click=${() => this.actions.disconnectSmartThings?.()}>Koppla från</button>
            </div>
            ${st.kind === 'pat' && !st.error ? this.permanent() : nothing}`
        : html`<ch-par what="smartthings" @poll=${() => this.actions.recheck?.('smartthings')}></ch-par><span class="txt">Tv:n, tvättmaskinen och torktumlaren finns i SmartThings. Allt där kommer in i Hemmet av sig självt. ${st.oauth ? 'Logga in med ditt Samsung-konto, eller' : ''} Skapa en personlig token på account.smartthings.com/tokens (kryssa i Devices: läsa och styra) och klistra in den här.</span>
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
        : html`<ch-par what="defa" @poll=${() => this.actions.recheck?.('defa')}></ch-par><span class="txt">Logga in med samma mobilnummer som i DEFA Power-appen. DEFA skickar en sms-kod. Inloggningen sparas på panelens server och behöver inte göras om.</span>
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

  // ---- Kia -----------------------------------------------------------------------
  private async kiaLogin() {
    if (!this.actions.kiaLogin) return;
    this.busy = 'kia';
    this.kiaMsg = await this.actions.kiaLogin(this.kiaEmail.trim(), this.kiaPass, this.kiaPin.trim());
    this.busy = '';
    if (!this.kiaMsg.startsWith('!')) {
      this.kiaPass = '';
      this.kiaPin = '';
    }
  }

  private kiaPanel() {
    const k = this.state.kia;
    if (!k?.available)
      return html`<section class="tile"><h2>Bilen (Kia)</h2><span class="txt">Kia Connect går via panelens server och fungerar på den publicerade panelen, inte i utvecklingsläget.</span></section>`;
    return html`<section class="tile">
      <h2>Bilen (Kia)</h2>
      ${k.configured
        ? html`<span class="txt">Inloggat som ${k.email ?? 'ditt Kia-konto'}. ${k.vehicles ? 'Bilen finns i Hemmet och på kartan med batteri, räckvidd, laddning, lås och plats.' : 'Kia visar ingen bil på kontot än.'}</span>
            ${k.error ? html`<span class="err">${k.error}</span>` : nothing}
            <div class="ctl"><a class="btn1" href="#/karta">Till kartan</a><a class="btn2" href="#/hemmet">Hemmet</a><button class="btn2 small danger" @click=${() => this.actions.kiaLogout?.()}>Logga ut</button></div>`
        : html`<ch-par what="kia" @poll=${() => this.actions.recheck?.('kia')}></ch-par><span class="txt">Logga in med samma e-post och lösenord som i Kia-appen. Pinkoden är appens fyrsiffriga kod; den behövs för att förvärma, ladda och låsa.</span>
            <label>E-post<input type="email" autocomplete="off" .value=${this.kiaEmail} @input=${(e: Event) => (this.kiaEmail = (e.target as HTMLInputElement).value)} /></label>
            <label>Lösenord<input type="password" autocomplete="off" .value=${this.kiaPass} @input=${(e: Event) => (this.kiaPass = (e.target as HTMLInputElement).value)} /></label>
            <label>Pinkod i Kia-appen<input type="password" inputmode="numeric" autocomplete="off" maxlength="8" .value=${this.kiaPin} @input=${(e: Event) => (this.kiaPin = (e.target as HTMLInputElement).value)} /></label>
            <button class="btn1" ?disabled=${!this.kiaEmail.includes('@') || !this.kiaPass || this.busy === 'kia'} @click=${this.kiaLogin}>${this.busy === 'kia' ? 'Loggar in …' : 'Logga in'}</button>`}
      ${this.msgLine(this.kiaMsg)}
      <span class="txt" style="color:var(--text3)">Panelen kan förvärma, starta och stoppa laddning och låsa bilen (låset kräver panelens kod). Den kan aldrig låsa upp, och varken Claude eller rutiner kan låsa. Kia har inget officiellt gränssnitt: panelen använder samma väg som Kia-appen och sparar lösenord och pinkod på panelens server. Kia begränsar antalet frågor per dygn, så läget hämtas högst var femte minut.</span>
    </section>`;
  }

  // ---- Trafikverket ---------------------------------------------------------------
  private async tvSave() {
    this.busy = 'tv';
    try {
      await new ResaClient().setKey(this.tvKey.trim());
      this.tvKey = '';
      this.tvMsg = 'Kopplat. Resor på kartan och i telefonen får nu väglag, olyckor och vägarbeten.';
    } catch (err) {
      this.tvMsg = '!' + (err as Error).message;
    }
    this.busy = '';
    this.actions.recheck?.('trafikverket');
  }

  private async tvRemove() {
    await new ResaClient().removeKey().catch(() => undefined);
    this.tvMsg = 'Nyckeln är borttagen.';
    this.actions.recheck?.('trafikverket');
  }

  private tvPanel() {
    const src = this.state.sources?.find((x) => x.name === 'Trafikverket');
    const on = !!src && !['Väglag och händelser för resor', 'Bara på den publicerade panelen'].includes(src.state);
    return html`<section class="tile">
      <h2>Trafikverket</h2>
      <span class="txt">När ni planerar en resa på kartan eller i telefonen tittar panelen längs hela vägen: väglag, vägytans temperatur från Trafikverkets väderstationer, olyckor, vägarbeten och köer. Det tillsammans med vädret och bilens batteri blir ett besked innan ni åker.</span>
      ${on
        ? html`<span class="txt">Kopplat.</span><div class="ctl"><a class="btn1" href="#/karta">Planera en resa</a><button class="btn2 small danger" @click=${() => this.tvRemove()}>Ta bort nyckeln</button></div>`
        : html`<span class="txt">Trafikverkets data är öppen men kräver en gratis nyckel. Skapa ett konto på data.trafikverket.se, välj ”Mina sidor › Nycklar”, skapa en nyckel och klistra in den här. Den sparas på panelens server.</span>
            <label>Nyckel<input autocomplete="off" spellcheck="false" .value=${this.tvKey} @input=${(e: Event) => (this.tvKey = (e.target as HTMLInputElement).value)} /></label>
            <button class="btn1" ?disabled=${this.tvKey.trim().length < 16 || this.busy === 'tv'} @click=${() => this.tvSave()}>${this.busy === 'tv' ? 'Provar nyckeln …' : 'Koppla'}</button>`}
      ${src?.ok === false && on && src.state ? html`<span class="err">${src.state}</span>` : nothing}
      ${this.msgLine(this.tvMsg)}
      <span class="txt" style="color:var(--text3)">Utan nyckel fungerar resor ändå, med väder längs vägen och bilens räckvidd. Själva körningen öppnas i Apple Kartor, Google Maps eller Waze.</span>
    </section>`;
  }

  // ---- Platser -------------------------------------------------------------------
  private async addPerson() {
    if (!this.actions.addPerson) return;
    const name = this.newName.trim();
    this.busy = 'plats';
    const r = await this.actions.addPerson(name, this.newColor);
    this.busy = '';
    if (typeof r === 'string') this.platsMsg = '!' + r;
    else {
      this.platsMsg = '';
      this.newName = '';
      this.showUrl = { id: r.id, name, url: r.url };
    }
  }

  private async openUrl(id: string, name: string) {
    const url = (await this.actions.personUrl?.(id)) ?? '';
    this.showUrl = { id, name, url };
  }

  private howTo(name: string, url: string, id = '') {
    return html`<div class="tile" style="background:var(--surface2);gap:10px">
      <span style="font-size:17px">Koppla ${name}s telefon</span>
      <span class="txt">Skanna koden med ${name}s iPhone. Där finns stegen: Genvägen som synkar kalender och inköpslistan, Siri, notiser och plats. Allt görs i telefonen, av ${name}.</span>
      ${id ? html`<ch-par what=${'platser-' + id} label=${'QR-kod till ' + name + 's telefon'}></ch-par>` : nothing}
      <span class="muted">Platsadressen, om den behövs här:</span>
      <div class="url">${url}</div>
      <div class="ctl"><button class="btn2 small" @click=${() => void navigator.clipboard?.writeText(url)}>Kopiera</button><button class="btn2 small" @click=${() => (this.showUrl = null)}>Klar</button></div>
    </div>`;
  }

  private hemClient = new HemClient();
  private filMsg = '';

  private async upload(namn: 'synka' | 'handla' | 'plats' | 'skicka' | 'dela', e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      await this.hemClient.uploadShortcut(namn, await f.arrayBuffer());
      this.filMsg = `${{ synka: 'Synka hemmet', handla: 'Handla', plats: 'Dela plats', skicka: 'Till hemmet', dela: 'Dela till hemmet' }[namn]} är uppladdad.`;
      this.actions.recheck?.('platser');
    } catch (err) {
      this.filMsg = '!' + (err as Error).message;
    }
    this.requestUpdate();
  }

  /** Genvägarna signeras en gång på en Mac; sedan räcker QR-koden för varje telefon. */
  private genvagar() {
    const g = this.state.genvagar;
    const done = !!g?.synka && !!g?.handla && !!g?.plats && !!g?.skicka && !!g?.dela;
    // Tål Safaris "-1"-tillägg vid omhämtning; ERROR-bruset från verktyget döljs, fel visas som en rad.
    const cmd = 'cd ~/Downloads && for n in synka handla plats skicka dela; do f=$(find . -maxdepth 1 -name "$n-osignerad*.shortcut" | tail -1); if [ -n "$f" ] && shortcuts sign --mode anyone --input "$f" --output "$n.shortcut" 2>/dev/null; then echo "Klar: $n.shortcut"; else echo "Hittar inte $n-osignerad.shortcut i Hämtade filer"; fi; done';
    return html`<span class="label" style="margin-top:6px">Genvägarna, en gång från en Mac</span>
      <span class="txt">${done
        ? 'Klart. Telefonerna hämtar Synka hemmet, Handla, Dela plats och Till hemmet direkt från QR-sidan.'
        : 'iPhone tar bara emot signerade genvägar, och bara en Mac kan signera. Gör detta en gång på Macen, så slipper alla bygga genvägar själva.'}</span>
      <div class="ctl">
        <span class="muted">Synka hemmet: ${g?.synka ? 'uppladdad' : 'inte än'} · Handla: ${g?.handla ? 'uppladdad' : 'inte än'} · Dela plats: ${g?.plats ? 'uppladdad' : 'inte än'} · Till hemmet: ${g?.skicka ? 'uppladdad' : 'inte än'} · Dela till hemmet: ${g?.dela ? 'uppladdad' : 'inte än'}</span>
      </div>
      ${done
        ? nothing
        : html`<ol>
            <li>Öppna panelen i Safari på Macen och gå hit (Kopplingar › Telefonerna).</li>
            <li>Hämta <a href="/hem/fil/synka-osignerad.shortcut" download>Synka hemmet</a>, <a href="/hem/fil/handla-osignerad.shortcut" download>Handla</a> <a href="/hem/fil/plats-osignerad.shortcut" download>Dela plats</a>, <a href="/hem/fil/skicka-osignerad.shortcut" download>Till hemmet</a> och <a href="/hem/fil/dela-osignerad.shortcut" download>Dela till hemmet</a> (bara de som inte är uppladdade behövs). De hamnar i Hämtade filer.</li>
            <li>Öppna Terminal och kör kommandot nedan. Det skriver en rad per fil som börjar med "Klar".</li>
          </ol>
          <div class="url">${cmd}</div>
          <div class="ctl"><button class="btn2 small" @click=${() => void navigator.clipboard?.writeText(cmd)}>Kopiera kommandot</button></div>
          <ol start="4"><li>Ladda upp de signerade filerna (synka.shortcut, handla.shortcut, plats.shortcut, skicka.shortcut, dela.shortcut) här:</li></ol>`}
      <div class="ctl">
        <label class="btn2 small" style="cursor:pointer">${g?.synka ? 'Byt' : 'Ladda upp'} Synka hemmet<input type="file" accept=".shortcut" style="display:none" @change=${(e: Event) => this.upload('synka', e)} /></label>
        <label class="btn2 small" style="cursor:pointer">${g?.handla ? 'Byt' : 'Ladda upp'} Handla<input type="file" accept=".shortcut" style="display:none" @change=${(e: Event) => this.upload('handla', e)} /></label>
        <label class="btn2 small" style="cursor:pointer">${g?.plats ? 'Byt' : 'Ladda upp'} Dela plats<input type="file" accept=".shortcut" style="display:none" @change=${(e: Event) => this.upload('plats', e)} /></label>
        <label class="btn2 small" style="cursor:pointer">${g?.skicka ? 'Byt' : 'Ladda upp'} Till hemmet<input type="file" accept=".shortcut" style="display:none" @change=${(e: Event) => this.upload('skicka', e)} /></label>
        <label class="btn2 small" style="cursor:pointer">${g?.dela ? 'Byt' : 'Ladda upp'} Dela till hemmet<input type="file" accept=".shortcut" style="display:none" @change=${(e: Event) => this.upload('dela', e)} /></label>
      </div>
      ${this.msgLine(this.filMsg)}`;
  }

  private platsPanel() {
    const pl = this.state.plats;
    if (!pl?.available)
      return html`<section class="tile"><h2>Telefonerna</h2><span class="txt">Telefonerna går via panelens server och fungerar på den publicerade panelen, inte i utvecklingsläget.</span></section>`;
    const people = this.state.people ?? [];
    const choices = this.actions.presenceChoices?.() ?? [];
    return html`<section class="tile">
      <h2>Telefonerna</h2>
      <span class="txt">Var och ens iPhone är bryggan till hemmet. En QR-kod och en Genväg per telefon ger panelen kalendrarna, inköpslistan i Påminnelser, var man är och möjligheten att få telefonen att låta. Ingen Apple-inloggning behövs; Apple släpper inte in andra appar, så telefonen skickar själv det ni väljer.</span>
      ${pl.error ? html`<span class="err">${pl.error}</span>` : nothing}
      ${people.map((p) => html`<div class="person">
          <span class="av" style="background:${p.color}">${p.initial}</span>
          <span class="grow"><span style="font-size:17px">${p.name}</span><span class="muted">${p.text}${p.age ? ` · ${p.age}` : ''}</span>
            <span class="muted">${[p.synkAt ? `kalender och inköp synkade ${ageText(p.synkAt, this.state.now.getTime())}` : 'kalender och inköp: inte inställt', p.phones ? 'notiser på' : 'inga notiser'].join(' · ')}</span></span>
          <button class="btn2 small" @click=${() => this.openUrl(p.id, p.name)}>Telefonen</button>
        </div>
        ${this.showUrl?.id === p.id ? this.howTo(p.name, this.showUrl.url, p.id) : nothing}
        <div class="ctl" style="padding-bottom:8px">
          ${choices.length
            ? html`<select aria-label="Närvaro i SmartThings" @change=${(e: Event) => void this.actions.linkPresence?.(p.id, (e.target as HTMLSelectElement).value || null)}>
                <option value="" ?selected=${!p.stId}>Ingen SmartThings-närvaro</option>
                ${choices.map((c) => html`<option value=${c.id} ?selected=${p.stId === c.id}>${c.label}</option>`)}
              </select>`
            : nothing}
          ${p.pos ? html`<button class="btn2 small" @click=${() => this.actions.forgetPosition?.(p.id)}>Glöm position</button>` : nothing}
          ${this.confirmPerson === p.id
            ? html`<button class="btn2 small danger" @click=${() => { this.confirmPerson = ''; void this.actions.removePerson?.(p.id); }}>Ja, ta bort ${p.name}</button>`
            : html`<button class="btn2 small danger" @click=${() => (this.confirmPerson = p.id)}>Ta bort</button>`}
        </div>`)}
      ${this.showUrl && !people.some((p) => p.id === this.showUrl?.id) ? this.howTo(this.showUrl.name, this.showUrl.url, this.showUrl.id) : nothing}
      ${this.genvagar()}
      <span class="label" style="margin-top:6px">Lägg till person</span>
      <span class="txt">Enklast: skanna koden med den nya personens telefon. Hen skriver sitt namn där och får allt inställt i samma telefon.</span>
      <ch-par what="platser" label="Lägg till med telefonen" @poll=${() => this.actions.recheck?.('platser')}></ch-par>
      <span class="label">Eller här på paddan</span>
      <label>Namn<input .value=${this.newName} maxlength="24" @input=${(e: Event) => (this.newName = (e.target as HTMLInputElement).value)} /></label>
      <div class="swatches" role="group" aria-label="Färg">
        ${PERSON_COLORS.map((c) => html`<button class="sw" style="background:${c}" aria-label="Färg" aria-pressed=${this.newColor === c ? 'true' : 'false'} @click=${() => (this.newColor = c)}></button>`)}
      </div>
      <button class="btn1" ?disabled=${!this.newName.trim() || this.busy === 'plats'} @click=${this.addPerson}>${this.busy === 'plats' ? 'Lägger till …' : 'Lägg till'}</button>
      ${this.msgLine(this.platsMsg)}
      <label class="toggle"><span>Claude får se avstånd<br /><span class="muted">Annars ser Claude bara hemma eller borta.</span></span>
        <input type="checkbox" style="width:28px;min-height:28px" .checked=${pl.claudeSees} @change=${(e: Event) => this.actions.setClaudeSeesPlaces?.((e.target as HTMLInputElement).checked)} /></label>
      <a class="btn2" href="#/karta">Till kartan</a>
      <span class="label" style="margin-top:6px">Integritet</span>
      ${['Var och en slår på delningen själv, i sin egen telefon', 'Bara senaste positionen sparas, ingen historik', 'Positionerna ligger bakom panelens kod', 'Claude ser bara hemma eller borta om ni inte väljer annat'].map((t) => html`<div class="priv">${check}${t}</div>`)}
    </section>`;
  }

  private shortcutsPanel() {
    return html`<section class="tile">
      <h2>Dreame och Google Nest</h2>
      <span class="txt">Dreame och Google har inget öppet gränssnitt som panelen kan nå. Knapparna för robotdammsugaren, gräsklipparen och Nest-högtalaren kör i stället kortkommandon i appen Genvägar på iPaden. Där lägger du Dreamehome-appens åtgärder (starta, skicka hem) och Google Home-appens (spela, volym) under exakt de namn som står under Ändra i Hemmet.</span>
      <span class="txt">Läget (städar, laddar, spelar) syns därför inte i panelen, bara i tillverkarens app.</span>
      ${(() => {
        const rows = (this.state.devices ?? []).filter((d) => d.via === 'genvag').flatMap((d) => d.controls.filter((c) => c.href).map((c) => ({ d, c, name: shortcutName(c.href!) })));
        return rows.length
          ? html`<span class="label">Genvägarna panelen kör</span>
              <span class="txt">Skapa var och en i appen Genvägar: lägg till tillverkarens åtgärd (Dreamehome › Starta städning, Google Home › …) och döp den till namnet nedan. Tryck <b>Kopiera</b> och klistra in, så blir tecknen rätt. <b>Prova</b> kör den och säger till om den saknas.</span>
              ${rows.map(({ d, c, name }) => html`<div class="scrow"><span class="scn"><b>${d.name}</b> · ${c.label}<span class="url">${name}</span></span>
                <button class="btn2 small" @click=${(ev: Event) => { void navigator.clipboard?.writeText(name); (ev.target as HTMLElement).textContent = 'Kopierat ✓'; }}>Kopiera</button>
                <a class="btn2 small" href=${c.href}>Prova</a></div>`)}
              <span class="muted">Fungerar inte Dreamehome-åtgärderna? Öppna Dreamehome-appen en gång efter en uppdatering, så dyker de upp i Genvägar igen. En fullständig koppling med läge och karta kommer med Home Assistant.</span>`
          : html`<span class="txt">Inga enheter använder kortkommandon än. Lägg till robotdammsugaren eller gräsklipparen i Hemmet och välj Kortkommandon.</span>`;
      })()}
      <a class="btn2" href="#/hemmet">Till Hemmet</a>
    </section>`;
  }

  private claudePanel() {
    return html`<section class="tile">
      <h2>Claude</h2>
      <span class="txt">Claude skriver morgonbeskedet, svarar på frågor och kan trycka på knapparna i Hemmet efter ert ja. Värmen styrs av en fast algoritm, inte av Claude.</span>
      <a class="btn1" href="#/installningar">Inställningar</a>
      <span class="label" style="margin-top:6px">Reseplanering i telefonen</span>
      ${this.state.claudeServer?.configured
        ? html`<span class="txt">På. Claude planerar resor på kartan och i telefonerna med nyckeln på panelens server. Planerna görs med Opus, den mest kapabla modellen, eftersom en resa kräver många steg.</span>
            <div class="ctl"><button class="btn2 small" @click=${async () => (this.claudeMsg = (await this.actions.claudeServer?.(true)) ?? '')}>Uppdatera nyckeln</button>
            <button class="btn2 small danger" @click=${async () => (this.claudeMsg = (await this.actions.claudeServer?.(false)) ?? '')}>Stäng av</button></div>`
        : html`<span class="txt">Telefonerna har ingen egen Claude-nyckel. Slår du på det här sparas panelens nyckel på panelens server, bakom koden, så att Claude kan planera resor (stopp för mat, bad och laddning) även från telefonen. Varje plan kostar några kronor i API-avgift.</span>
            <button class="btn1" ?disabled=${!this.state.claudeServer?.available} @click=${async () => (this.claudeMsg = (await this.actions.claudeServer?.(true)) ?? '')}>Slå på reseplanering</button>`}
      ${this.msgLine(this.claudeMsg)}
    </section>`;
  }

  // ---- PlayStation Family ---------------------------------------------------------
  private async psLogin() {
    this.busy = 'ps';
    this.psMsg = '';
    try {
      const r = await new PsClient().login(this.npsso.trim());
      this.npsso = '';
      sessionStorage.removeItem('ch-npsso');
      this.psMsg = r.barn.length ? `Kopplat. Barn i familjen: ${r.barn.join(', ')}.` : 'Kopplat, men inga barnkonton syns i PlayStation-familjen.';
      window.dispatchEvent(new CustomEvent('ch-ps'));
      this.psKey++;
    } catch (err) {
      this.psMsg = '!' + (err as Error).message;
    } finally {
      this.busy = '';
    }
  }

  private async psLogout() {
    await new PsClient().logout().catch(() => undefined);
    this.psMsg = 'Utloggat. Inget finns kvar på servern.';
    window.dispatchEvent(new CustomEvent('ch-ps'));
    this.psKey++;
  }

  private psPanel() {
    const src = this.state.sources?.find((x) => x.name === 'PlayStation');
    const on = !!src?.ok || /gått ut/.test(src?.state ?? '');
    return html`<section class="tile">
      <h2>PlayStation</h2>
      ${on
        ? html`${src?.ok ? html`<ch-spel .vem=${'Panelen'} data-k=${this.psKey}></ch-spel>` : html`<span class="err">${src?.state}</span>`}
            ${src?.ok && /går ut/.test(src.state)
              ? html`<span class="err">${src.state}. Förnya i tid med en ny npsso, så fortsätter speltiden att fungera.</span>
                  <ol class="txt" style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:4px">
                    <li>Logga in på <b>playstation.com</b> med kontot som är familjeansvarig.</li>
                    <li>Öppna <b>ca.account.sony.com/api/v1/ssocookie</b> och kopiera värdet för <b>npsso</b> hit.</li>
                  </ol>
                  <label>npsso<input autocomplete="off" autocapitalize="off" spellcheck="false" .value=${this.npsso} @input=${(ev: Event) => { this.npsso = (ev.target as HTMLInputElement).value; sessionStorage.setItem('ch-npsso', this.npsso); }} /></label>
                  <button class="btn1" ?disabled=${this.npsso.trim().length < 40 || this.busy === 'ps'} @click=${() => this.psLogin()}>${this.busy === 'ps' ? 'Förnyar …' : 'Förnya inloggningen'}</button>`
              : nothing}
            <div class="ctl"><button class="btn2 small danger" @click=${() => this.psLogout()}>Logga ut</button></div>`
        : html`<span class="txt">Se vad barnen spelar, hur mycket av dagens speltid som är kvar, och ge eller ta en kvart direkt från panelen och telefonerna. Varje ändring hamnar i Dagboken med Ångra.</span>
            <span class="txt" style="color:var(--accent-text)">Ärligt: Sony har inget öppet API för det här. Kopplingen pratar med Sony som PS Family-appen gör (enligt det öppna projektet psnfamily). Det är inofficiellt, kan sluta fungera när Sony ändrar något, och bryter troligen mot Sonys användarvillkor. Använd det på eget ansvar.</span>
            <ol class="txt" style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:4px">
              <li>Logga in på <b>playstation.com</b> med kontot som är familjeansvarig.</li>
              <li>Öppna <b>ca.account.sony.com/api/v1/ssocookie</b> i samma webbläsare.</li>
              <li>Kopiera värdet för <b>npsso</b> (64 tecken) hit.</li>
            </ol>
            <ch-par what="ps" @poll=${() => this.actions.recheck?.('ps')}></ch-par>
            <span class="label">Eller här på paddan</span>
            <label>npsso<input autocomplete="off" autocapitalize="off" spellcheck="false" .value=${this.npsso} @input=${(ev: Event) => { this.npsso = (ev.target as HTMLInputElement).value; sessionStorage.setItem('ch-npsso', this.npsso); }} /></label>
            <button class="btn1" ?disabled=${this.npsso.trim().length < 40 || this.busy === 'ps'} @click=${() => this.psLogin()}>${this.busy === 'ps' ? 'Loggar in …' : 'Koppla PlayStation'}</button>
            <span class="txt" style="color:var(--text3)">npsso används en gång för att få nycklar och sparas inte. Nycklarna ligger på panelens server bakom koden och räcker ungefär två månader. Logga ut här så raderas de.</span>`}
      ${this.msgLine(this.psMsg)}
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
          ${cur === 'Musik (Spotify)' ? this.spotifyPanel() : cur === 'SmartThings' ? this.stPanel() : cur === 'DEFA-laddaren' ? this.defaPanel() : cur === 'Bilen (Kia)' ? this.kiaPanel() : cur === 'Trafikverket' ? this.tvPanel() : cur === 'Telefonerna' ? this.platsPanel() : cur === 'Dreame och Nest' ? this.shortcutsPanel() : cur === 'Claude' ? this.claudePanel() : cur === 'PlayStation' ? this.psPanel() : this.panelPanel()}
        </aside>
      </div>
    </div>`;
  }
}
customElements.define('ch-kopplingar', ChKopplingar);
