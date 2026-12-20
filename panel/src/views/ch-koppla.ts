import { LitElement, css, html, nothing } from 'lit';
import { DefaClient, type DefaServerStatus } from '../data/defa';
import { KiaClient, type KiaServerStatus } from '../data/kia';
import { PERSON_COLORS, PlatsClient, type PlatsPerson } from '../data/plats';
import { SmartThingsClient, type StServerStatus } from '../data/smartthings';
import { SpotifyClient, type SpotifyStatus } from '../data/spotify';
import { parseKoppla, type What } from '../data/koppla';
import { HemClient } from '../data/hem';
import { PsClient } from '../data/ps';
type PsStatus = { configured: boolean; expired: boolean; refreshExp: number | null };
import { shared, tokens } from '../styles';

/** Ett Safari-bokmärke som skickar sidans receptdata till personens adress. */
export function bokmarke(adress: string): string {
  return (
    "javascript:(function(){var f=document.createElement('form');f.method='POST';f.acceptCharset='utf-8';f.action=" +
    JSON.stringify(adress).replace(/"/g, "'") +
    ";var i=document.createElement('input');i.type='hidden';i.name='data';var l=[].slice.call(document.querySelectorAll('script[type=\"application/ld+json\"]')).map(function(s){return s.textContent});" +
    "var r=l.some(function(x){return /Recipe/.test(x)});var e=document.querySelector('article')||document.querySelector('main')||document.body;" +
    "i.value=JSON.stringify({url:location.href,titel:document.title,ldjson:l,sidtext:r?'':e.innerText.slice(0,40000)});f.appendChild(i);document.body.appendChild(f);f.submit()})()"
  );
}

const TITLE: Record<What, string> = { spotify: 'Spotify', smartthings: 'SmartThings', defa: 'DEFA-laddaren', kia: 'Bilen (Kia)', platser: 'Din telefon', ps: 'PlayStation' };

/**
 * Koppla på telefonen. Hit kommer man genom att skanna QR-koden på paddan.
 * Inloggningar görs här, där lösenord, sms-koder och appar redan finns,
 * och sparas på panelens server. Paddan ser själv när det är klart.
 */
export class ChKoppla extends LitElement {
  static properties = {
    hash: {},
    st: { state: true },
    msg: { state: true },
    done: { state: true },
    busy: { state: true },
    f: { state: true },
    person: { state: true },
    urls: { state: true },
    filer: { state: true },
    open: { state: true },
  };
  urls: { synk: string; handla: string; plats: string; skicka?: string; dela?: string; kalender?: string } | null = null;
  /** Finns signerade genvägar att hämta? */
  filer: { synka: boolean; handla: boolean; plats?: boolean; skicka?: boolean; dela?: boolean } | null = null;
  /** Vilket steg som är utfällt. */
  open = 'synk';
  hash = location.hash;
  st: SpotifyStatus | StServerStatus | DefaServerStatus | KiaServerStatus | PsStatus | null = null;
  msg = '';
  done = '';
  busy = false;
  /** Formulärets fält. */
  f: Record<string, string> = { color: PERSON_COLORS[1] };
  person: PlatsPerson | null = null;

  private spotify = new SpotifyClient();
  private smart = new SmartThingsClient();
  private defa = new DefaClient();
  private kia = new KiaClient();
  private plats = new PlatsClient();
  private hem = new HemClient();

  static styles = [
    tokens,
    shared,
    css`
      :host { display: block; position: absolute; inset: 0; overflow: auto; background: var(--bg); color: var(--text); -webkit-overflow-scrolling: touch; }
      main { max-width: 520px; margin: 0 auto; padding: 22px 18px 60px; display: flex; flex-direction: column; gap: 16px; font-size: 17px; }
      header { display: flex; align-items: center; gap: 10px; color: var(--text3); font-size: 15px; }
      h1 { font-size: 28px; font-weight: 300; margin: 0; }
      .card { background: var(--surface); border-radius: 20px; padding: 18px; display: flex; flex-direction: column; gap: 12px; }
      .txt { color: var(--text2); font-size: 16px; line-height: 1.45; }
      .muted { color: var(--text3); font-size: 15px; line-height: 1.4; }
      label { display: flex; flex-direction: column; gap: 6px; font-size: 15px; color: var(--text3); }
      input, textarea {
        min-height: 52px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface2); color: var(--text);
        font: inherit; font-size: 19px; padding: 0 14px; width: 100%; box-sizing: border-box; outline: none;
      }
      input.code { letter-spacing: 0.3em; text-align: center; font-size: 24px; }
      button, a.btn {
        min-height: 52px; border-radius: 14px; border: 1px solid var(--line); background: transparent; color: var(--text);
        font: inherit; font-size: 17px; cursor: pointer; display: flex; align-items: center; justify-content: center; text-align: center; padding: 0 14px;
      }
      .primary { background: var(--text) !important; color: var(--bg) !important; border: none !important; font-weight: 500; }
      button:disabled { opacity: 0.45; }
      .err { color: var(--accent-text); font-size: 15px; }
      .ok { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
      .ok .big { font-size: 22px; }
      .check { width: 56px; height: 56px; border-radius: 28px; background: rgba(127, 169, 138, 0.16); color: var(--ok); display: flex; align-items: center; justify-content: center; }
      ol { margin: 0; padding-left: 22px; display: flex; flex-direction: column; gap: 8px; color: var(--text2); font-size: 16px; line-height: 1.45; }
      ol b { color: var(--text); font-weight: 500; }
      .url { font-family: ui-monospace, Menlo, monospace; font-size: 13px; color: var(--text2); word-break: break-all; background: var(--surface2); border-radius: 12px; padding: 10px 12px; }
      .sw { display: flex; gap: 10px; }
      .sw button { width: 44px; min-height: 44px; height: 44px; border-radius: 22px; padding: 0; border: 2px solid transparent; }
      .sw button[aria-pressed='true'] { border-color: var(--text); }
      .stephead { justify-content: space-between !important; border: none !important; padding: 0 !important; min-height: 48px; text-align: left !important; font-size: 22px; color: var(--text2); }
      .stephead > span:first-child { display: flex; flex-direction: column; gap: 2px; font-size: 17px; }
      .stephead b { font-weight: 500; color: var(--text); }
    `,
  ];

  private get k() {
    return parseKoppla(this.hash);
  }

  connectedCallback(): void {
    super.connectedCallback();
    const k = this.k;
    if (k?.back) {
      if (k.back === 'ok') this.done = k.what === 'spotify' ? 'Spotify är kopplat.' : 'SmartThings är kopplat och förnyas automatiskt.';
      else this.msg = k.back === 'avbrutet' ? 'Inloggningen avbröts. Försök igen.' : `Det gick inte: ${k.back}`;
      history.replaceState(null, '', `#/koppla/${k.what}`);
      this.hash = location.hash;
    }
    void this.load();
  }

  updated(ch: Map<string, unknown>): void {
    const old = ch.get('hash') as string | undefined;
    if (old !== undefined && parseKoppla(old)?.what !== this.k?.what) {
      this.st = null;
      this.person = null;
      this.done = '';
      this.msg = '';
      void this.load();
    }
  }

  private async load() {
    const k = this.k;
    if (!k) return;
    try {
      if (k.what === 'spotify') this.st = await this.spotify.status();
      else if (k.what === 'smartthings') this.st = await this.smart.status();
      else if (k.what === 'defa') this.st = await this.defa.status();
      else if (k.what === 'kia') this.st = await this.kia.status();
      else if (k.what === 'ps') this.st = await new PsClient().status();
      else if (k.id) await this.me(await this.plats.get(k.id));
    } catch (e) {
      this.msg = (e as Error).message;
    }
  }

  /** Den här telefonen hör till personen: kom ihåg det (notiser) och hämta Genvägens adresser. */
  private async me(p: PlatsPerson) {
    this.person = p;
    try {
      localStorage.setItem('ch-jag', p.id);
      localStorage.setItem('claude-home-phone-name', p.name);
      localStorage.setItem('ch-jag-farg', p.color);
    } catch {
      /* privat läge */
    }
    this.urls = await this.hem.shortcut(p.id).catch(() => (p.url ? { synk: '', handla: '', plats: p.url } : null));
    this.filer = (await this.hem.get().catch(() => null))?.filer ?? null;
    if (this.filer?.synka) this.open = 'auto';
  }

  /** Kopiera personens adress (behövs i genvägens fråga) och öppna den signerade genvägen. */
  /** Kopiera och visa att det gick (på iPhone kan urklipp nekas; då kan man markera texten). */
  private async copyUrl(t: string, e: Event) {
    const b = e.currentTarget as HTMLButtonElement;
    try {
      await navigator.clipboard.writeText(t);
      b.textContent = 'Kopierad ✓';
    } catch {
      b.textContent = 'Håll fingret på adressen och välj Kopiera';
    }
    setTimeout(() => (b.textContent = 'Kopiera adressen'), 3000);
  }

  private async fetchShortcut(namn: 'synka' | 'handla' | 'plats' | 'skicka' | 'dela') {
    const url = (namn === 'plats' ? this.urls?.plats || this.person?.url : namn === 'skicka' ? this.urls?.skicka : namn === 'dela' ? this.urls?.dela : this.urls?.synk) ?? '';
    try {
      await navigator.clipboard?.writeText(url);
    } catch {
      /* visas nedan också */
    }
    location.href = `/hem/fil/${namn}.shortcut`;
  }

  private async run(fn: () => Promise<unknown>) {
    this.busy = true;
    this.msg = '';
    try {
      await fn();
    } catch (e) {
      this.msg = (e as Error).message;
    }
    this.busy = false;
  }

  private field(key: string, label: string, opts: { type?: string; ac?: string; mode?: string; cls?: string; ph?: string } = {}) {
    return html`<label>${label}<input class=${opts.cls ?? ''} type=${opts.type ?? 'text'} autocomplete=${opts.ac ?? 'off'} inputmode=${opts.mode ?? 'text'} placeholder=${opts.ph ?? ''} spellcheck="false" autocapitalize="off"
      .value=${this.f[key] ?? ''} @input=${(e: Event) => (this.f = { ...this.f, [key]: (e.target as HTMLInputElement).value })} /></label>`;
  }

  private ok(text: string) {
    return html`<div class="card ok">
      <span class="check"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></span>
      <span class="big">${text}</span>
      <span class="txt">Paddan märker det själv inom några sekunder. Du kan stänga den här sidan.</span>
    </div>`;
  }

  // ---- Spotify ----
  private spotifyView(s: SpotifyStatus) {
    if (s.connected || this.done) return this.ok(this.done || `Spotify är kopplat${s.user ? ' som ' + s.user : ''}.`);
    if (s.configured)
      return html`<div class="card"><span class="txt">Appen är redan sparad. Logga in med familjens Spotify-konto.</span><a class="btn primary" href="/spotify/login">Logga in hos Spotify</a></div>`;
    const id = (this.f.cid ?? '').trim();
    return html`<div class="card">
      <span class="txt">Spotify kräver en egen liten app. Den är gratis och tar två minuter:</span>
      <ol>
        <li>Öppna <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener"><b>developer.spotify.com/dashboard</b></a> och logga in.</li>
        <li><b>Create app</b>. Namn: Claude Home. Kryssa i <b>Web API</b>.</li>
        <li>Redirect URI:</li>
      </ol>
      <div class="url">${s.redirect}</div>
      <button @click=${() => void navigator.clipboard?.writeText(s.redirect)}>Kopiera Redirect URI</button>
      <ol start="4"><li>Spara, öppna <b>Settings</b>, kopiera <b>Client ID</b> och klistra in här.</li></ol>
      ${this.field('cid', 'Client ID')}
      <button class="primary" ?disabled=${id.length < 32 || this.busy} @click=${() => this.run(async () => { await this.spotify.setClientId(id); location.href = '/spotify/login'; })}>${this.busy ? 'Sparar …' : 'Spara och logga in'}</button>
    </div>`;
  }

  // ---- SmartThings ----
  private stView(s: StServerStatus) {
    if (this.done) return this.ok(this.done);
    if (s.configured && (s.kind === 'oauth' || !s.oauth))
      return html`${this.ok(s.kind === 'oauth' ? 'SmartThings är kopplat och förnyas automatiskt.' : 'SmartThings är kopplat.')}
        ${s.kind === 'pat'
          ? html`<div class="card"><span class="txt">Samsung låter en personlig token gälla i 24 timmar. Gör kopplingen permanent så slipper du göra om det.</span>
              <button class="primary" ?disabled=${this.busy} @click=${() => this.run(async () => { await this.smart.setupOAuth(); location.href = '/st/oauth/start'; })}>Gör kopplingen permanent</button></div>`
          : nothing}`;
    if (s.configured) return html`<div class="card"><span class="txt">Nästan klart. Logga in med Samsung-kontot så förnyas kopplingen av sig själv.</span><a class="btn primary" href="/st/oauth/start">Logga in med SmartThings</a></div>`;
    const t = (this.f.token ?? '').trim();
    return html`<div class="card">
      ${s.oauth ? html`<a class="btn primary" href="/st/oauth/start">Logga in med SmartThings</a><span class="muted">Eller med en personlig token:</span>` : nothing}
      <ol>
        <li>Öppna <a href="https://account.smartthings.com/tokens" target="_blank" rel="noopener"><b>account.smartthings.com/tokens</b></a> och logga in med Samsung-kontot.</li>
        <li><b>Generate new token</b>. Kryssa i <b>Devices</b> (alla) och <b>Apps</b>, och gärna <b>Locations</b>.</li>
        <li>Kopiera token och klistra in här.</li>
      </ol>
      ${this.field('token', 'Personlig token', { type: 'password' })}
      <button class="primary" ?disabled=${t.length < 20 || this.busy} @click=${() => this.run(async () => { const r = await this.smart.saveToken(t); this.f = { ...this.f, token: '' }; this.st = await this.smart.status(); if (!(this.st as StServerStatus).oauth) this.done = `SmartThings är kopplat. ${r.devices} enheter hittades.`; })}>${this.busy ? 'Kontrollerar …' : 'Koppla SmartThings'}</button>
    </div>`;
  }

  // ---- DEFA ----
  private defaView(s: DefaServerStatus) {
    if (s.configured) return this.ok(`DEFA-laddaren är kopplad${s.phone ? ' med ' + s.phone : ''}.`);
    const phone = this.f.phone ?? '';
    return html`<div class="card">
      <span class="txt">Logga in med samma mobilnummer som i DEFA Power-appen. Koden kommer som sms till den här telefonen.</span>
      ${this.field('phone', 'Mobilnummer', { type: 'tel', ac: 'tel', mode: 'tel', ph: '070-123 45 67' })}
      <button class=${s.pending ? '' : 'primary'} ?disabled=${phone.replace(/\D/g, '').length < 9 || this.busy} @click=${() => this.run(async () => { await this.defa.sendCode(phone); this.st = await this.defa.status(); })}>${s.pending ? 'Skicka ny kod' : 'Skicka sms-kod'}</button>
      ${s.pending
        ? html`${this.field('code', 'Koden från sms:et', { ac: 'one-time-code', mode: 'numeric', cls: 'code' })}
            <button class="primary" ?disabled=${!(this.f.code ?? '').trim() || this.busy} @click=${() => this.run(async () => { await this.defa.login((this.f.code ?? '').trim()); this.st = await this.defa.status(); })}>${this.busy ? 'Loggar in …' : 'Logga in'}</button>`
        : nothing}
    </div>`;
  }

  // ---- PlayStation ----
  private psView(s: PsStatus) {
    if (s.configured && !s.expired) return this.ok('PlayStation är kopplat. Speltiden syns under Familjen › Speltid.');
    const v = (this.f.npsso ?? '').trim();
    return html`<div class="card">
      <span class="txt">Inofficiellt: kopplingen pratar med Sony som PS Family-appen gör. Den kan sluta fungera, och bryter troligen mot Sonys villkor.</span>
      <ol>
        <li>Tryck på knappen nedan och logga in med kontot som är <b>familjeansvarig</b>.</li>
        <li>Kom tillbaka hit och tryck <b>Hämta koden</b>. En sida med text öppnas.</li>
        <li>Kopiera allt på den sidan och klistra in här. Panelen plockar ut koden själv.</li>
      </ol>
      <a class="btn" href="https://www.playstation.com/" target="_blank" rel="noopener">1. Logga in på playstation.com</a>
      <a class="btn" href="https://ca.account.sony.com/api/v1/ssocookie" target="_blank" rel="noopener">2. Hämta koden</a>
      <label>Klistra in här<textarea rows="3" autocomplete="off" spellcheck="false" autocapitalize="off" .value=${this.f.npsso ?? ''} @input=${(e: Event) => (this.f = { ...this.f, npsso: (e.target as HTMLTextAreaElement).value })}></textarea></label>
      <button class="primary" ?disabled=${v.length < 40 || this.busy} @click=${() => this.run(async () => { await new PsClient().login(v); this.st = await new PsClient().status(); })}>${this.busy ? 'Loggar in …' : 'Koppla PlayStation'}</button>
      <span class="muted">Koden används en gång och sparas inte. Inloggningen räcker ungefär två månader.</span>
    </div>`;
  }

  // ---- Kia ----
  private kiaView(s: KiaServerStatus) {
    if (s.configured) return this.ok(`Bilen är kopplad${s.email ? ' via ' + s.email : ''}.`);
    const { email = '', pass = '', pin = '' } = this.f;
    return html`<div class="card">
      <span class="txt">Samma e-post och lösenord som i Kia-appen. Pinkoden är appens fyrsiffriga kod; den behövs för att förvärma, ladda och låsa.</span>
      ${this.field('email', 'E-post', { type: 'email', ac: 'username', mode: 'email' })}
      ${this.field('pass', 'Lösenord', { type: 'password', ac: 'current-password' })}
      ${this.field('pin', 'Pinkod i Kia-appen', { type: 'password', mode: 'numeric' })}
      <button class="primary" ?disabled=${!email.includes('@') || !pass || this.busy} @click=${() => this.run(async () => { await this.kia.login(email, pass, pin); this.st = await this.kia.status(); })}>${this.busy ? 'Loggar in …' : 'Logga in'}</button>
      <span class="muted">Lösenordet och pinkoden sparas på panelens server, inte i telefonen. Panelen kan aldrig låsa upp bilen.</span>
    </div>`;
  }

  // ---- Platser ----
  private platsView() {
    const p = this.person;
    if (!p) {
      const name = (this.f.name ?? '').trim();
      return html`<div class="card">
        <span class="txt">Lägg till dig själv på familjens karta. Sedan ställer du in delningen i den här telefonen; du bestämmer själv och kan stänga av den när som helst.</span>
        ${this.field('name', 'Ditt namn', { ac: 'given-name' })}
        <div class="sw" role="group" aria-label="Färg">${PERSON_COLORS.map((c) => html`<button style="background:${c}" aria-label="Färg" aria-pressed=${this.f.color === c ? 'true' : 'false'} @click=${() => (this.f = { ...this.f, color: c })}></button>`)}</div>
        <button class="primary" ?disabled=${!name || this.busy} @click=${() => this.run(async () => { const n = await this.plats.add(name, this.f.color); await this.me(n.url ? n : await this.plats.get(n.id)); })}>${this.busy ? 'Lägger till …' : 'Lägg till mig'}</button>
      </div>`;
    }
    const u = this.urls;
    const copy = (t: string) => html`<div class="url" style="user-select:all;-webkit-user-select:all">${t}</div><button @click=${(e: Event) => this.copyUrl(t, e)}>Kopiera adressen</button>`;
    const step = (key: string, title: string, sub: string, body: unknown) => html`<div class="card">
      <button class="stephead" aria-expanded=${this.open === key ? 'true' : 'false'} @click=${() => (this.open = this.open === key ? '' : key)}>
        <span><b>${title}</b><span class="muted">${sub}</span></span><span aria-hidden="true">${this.open === key ? '–' : '+'}</span></button>
      ${this.open === key ? body : nothing}
    </div>`;
    return html`<div class="card"><span class="txt">${p.name}, den här telefonen blir nu en del av hemmet. Ingen Apple-inloggning lämnar telefonen: en Genväg skickar det som behövs till panelen, och du bestämmer vad.</span>
        <span class="muted">Adresserna nedan är personliga. Dela dem inte vidare.</span></div>
      ${this.filer?.synka
        ? html`${step('auto', 'Genvägarna, med ett tryck', this.filer?.plats ? 'Synka hemmet, Handla och Dela plats' : 'Synka hemmet och Handla', html`
            <span class="txt">När du lägger till en genväg frågar den efter en adress. Tryck <b>Kopiera adressen</b> nedan, sedan på knappen för genvägen, <b>Lägg till genväg</b>, och håll fingret i rutan › <b>Klistra in</b>.</span>
            <span class="muted">Adress för Synka hemmet och Handla:</span>
            ${u?.synk ? copy(u.synk) : html`<span class="muted">Hämtar adressen …</span>`}
            <button class="primary" ?disabled=${!u?.synk} @click=${() => this.fetchShortcut('synka')}>1. Hämta Synka hemmet</button>
            <span class="muted">Kör den en gång i Genvägar och tryck <b>Tillåt</b> för kalendern. Sedan syns dina händelser på panelen med din färg.</span>
            ${this.filer?.handla
              ? html`<button ?disabled=${!u?.synk} @click=${() => this.fetchShortcut('handla')}>2. Hämta Handla</button>
                  <span class="muted">Säg <b>”Hej Siri, Handla”</b> och sedan vad som ska köpas, till exempel ”mjölk och ägg”. Säger du inget läser Siri upp listan.</span>`
              : nothing}
            ${this.filer?.plats
              ? html`<span class="muted">Dela plats har en egen adress:</span>
                  ${copy(u?.plats || p.url || '')}
                  <button ?disabled=${!(u?.plats || p.url)} @click=${() => this.fetchShortcut('plats')}>3. Hämta Dela plats</button>
                  <span class="muted">Kör den en gång och tryck <b>Tillåt</b> för platsen. Då syns du på kartan.</span>`
              : nothing}
            <span class="txt"><b>Låt dem köra av sig själva</b> (det enda Apple inte låter oss göra åt dig). I Genvägar › <b>Automatisering</b> › <b>+</b>, välj <b>Kör omedelbart</b> i varje:</span>
            <ul>
              <li><b>Laddare</b> › <b>Är ansluten</b> › <b>Synka hemmet</b>. Synkar när telefonen laddas.</li>
              ${this.filer?.plats ? html`<li><b>Lämna</b> › välj hemmet › <b>Dela plats</b>.</li><li><b>Anländer</b> › välj hemmet › <b>Dela plats</b>.</li>` : nothing}
            </ul>
            <a class="btn" href="shortcuts://">Öppna Genvägar</a>`)}`
        : nothing}
      ${step('skicka', 'Skicka till hemmet', 'Recept och länkar från telefonen till panelen', html`
        <span class="txt">Läser du ett recept eller något annat i Safari kan du skicka det till panelen. Recept visas steg för steg med ingredienserna och timrar där receptet anger tider.</span>
        ${this.filer?.skicka
          ? html`<span class="muted">Adress för Till hemmet:</span>
              ${u?.skicka ? copy(u.skicka) : html`<span class="muted">Hämtar adressen …</span>`}
              <button class="primary" ?disabled=${!u?.skicka} @click=${() => this.fetchShortcut('skicka')}>Hämta Till hemmet</button>
              <span class="muted">Sedan: i Safari, tryck <b>Dela</b> › <b>Till hemmet</b>. Första gången frågar telefonen om genvägen får läsa sidan; svara <b>Tillåt alltid</b>.</span>`
          : nothing}
        <span class="txt"><b>${this.filer?.skicka ? 'Eller med ett bokmärke' : 'Med ett bokmärke i Safari'}</b> (fungerar på alla sajter, också de som stoppar panelen):</span>
        <ol>
          <li>Tryck <b>Kopiera adressen</b> nedan.</li>
          <li>Lägg till ett bokmärke för vilken sida som helst (Dela › <b>Lägg till bokmärke</b>) och döp det till <b>Till hemmet</b>.</li>
          <li>Öppna Bokmärken › <b>Redigera</b> › Till hemmet, ta bort adressen och klistra in den kopierade.</li>
        </ol>
        ${u?.skicka ? copy(bokmarke(u.skicka)) : html`<span class="muted">Hämtar adressen …</span>`}
        <span class="muted">Använd: på receptsidan, öppna Bokmärken › <b>Till hemmet</b>. Du kan också öppna panelen på telefonen och klistra in en länk eller skicka ett foto.</span>`)}
      ${step('kalender', 'Hemmets kalender', 'Det som läggs in på panelen, i telefonens Kalender', html`
        <span class="txt">Händelser som läggs in på panelen (från skolbrev, inbjudningar eller för hand) samlas i en kalender som heter <b>Hemmet</b>. Telefonen kan prenumerera på den, så dyker de upp i Kalender-appen inom en kvart. Ingen genväg och ingen Mac behövs.</span>
        ${u?.kalender
          ? html`<a class="btn primary" href=${u.kalender}>Prenumerera i Kalender</a>
              <span class="muted">Telefonen frågar om du vill prenumerera; svara <b>Prenumerera</b> och sedan <b>Lägg till</b>. Kalendern kan bara läsas, så ändringar görs på panelen.</span>`
          : html`<span class="muted">Hämtar adressen …</span>`}`)}
      ${this.filer?.dela
        ? step('dela', 'Dela till hemmet', 'Foton, Spotify, Kartor och skolbrev', html`
            <span class="txt">En genväg i delningsmenyn för allt annat: ett foto visas stort på panelen, en låt från Spotify kan spelas hemma, en plats från Kartor ger restid och när ni bör åka. Välj <b>Hitta datum</b> för ett skolbrev eller en inbjudan, så föreslår Claude händelser som du godkänner på panelen.</span>
            <span class="muted">Adress för Dela till hemmet:</span>
            ${u?.dela ? copy(u.dela) : html`<span class="muted">Hämtar adressen …</span>`}
            <button class="primary" ?disabled=${!u?.dela} @click=${() => this.fetchShortcut('dela')}>Hämta Dela till hemmet</button>
            <span class="muted">Sedan: tryck <b>Dela</b> i Bilder, Spotify, Kartor eller Mail › <b>Dela till hemmet</b>.</span>`)
        : nothing}
      ${step('synk', this.filer?.synka ? 'Extra: Påminnelser och mer' : '1. Kalender och inköpslista', this.filer?.synka ? 'Bygg själv om du vill synka listan Inköp' : 'Synkar med Kalender och Påminnelser', html`
        <span class="txt">Skapa en Genväg som heter <b>Synka hemmet</b>. Den skickar de kommande två veckorna i dina kalendrar och listan <b>Inköp</b> i Påminnelser, och lägger in det som lagts till på panelen.</span>
        ${u?.synk ? copy(u.synk) : html`<span class="muted">Hämtar adressen …</span>`}
        <ol>
          <li><b>Hitta kalenderhändelser</b> där <b>Startdatum</b> är inom <b>de närmaste 14 dagarna</b>.</li>
          <li><b>Upprepa med varje</b> och i den en <b>Text</b>: <b>Startdatum | Slutdatum | Titel | Kalender</b>. Tryck på Startdatum och Slutdatum och välj datumformat <b>ISO 8601</b>.</li>
          <li><b>Hitta påminnelser</b> där <b>Lista</b> är <b>Inköp</b> och <b>Är slutförd</b> är av. (Skapa listan Inköp i Påminnelser om den saknas; dela den gärna med familjen.)</li>
          <li><b>Hämta innehåll från URL</b> med adressen ovan. Metod <b>POST</b>, brödtext <b>JSON</b>: <b>kalender</b> = Upprepa-resultat, <b>inkop</b> = Påminnelser.</li>
          <li><b>Hämta ordboksvärde</b> <b>lagg_till</b> → <b>Upprepa med varje</b> → <b>Lägg till ny påminnelse</b> (Upprepa-objekt) i listan Inköp.</li>
          <li>Valfritt: <b>Hämta ordboksvärde</b> <b>klara</b> → <b>Upprepa med varje</b> → <b>Hitta påminnelser</b> med den titeln i Inköp → <b>Ändra påminnelse</b>, markera som slutförd. Då bockas det av här också när någon bockar av på panelen.</li>
        </ol>
        <span class="txt">Sedan under <b>Automatisering</b>: kör <b>Synka hemmet</b> när appen <b>Påminnelser</b> eller <b>Kalender</b> stängs, och på morgonen och eftermiddagen (<b>Tid på dagen</b>). Välj ”Kör omedelbart”.</span>
        <a class="btn" href="shortcuts://">Öppna Genvägar</a>
        <span class="muted">Vill du bara visa vissa kalendrar: lägg till ett filter på Kalender i steg 1. Panelen sparar två veckor framåt och inget annat.</span>`)}
      ${step('siri', '2. Siri och inköpslistan', '”Lägg till mjölk på Inköp”', html`
        <span class="txt">Säg till Siri: <b>”Lägg till mjölk på Inköp”</b>. Den hamnar i Påminnelser och kommer till panelen nästa gång Genvägen körs.</span>
        <span class="txt">Direkt till panelen, utan Påminnelser: en Genväg <b>Handla</b> med <b>Fråga efter text</b> → <b>Hämta innehåll från URL</b> med adressen nedan, metod <b>POST</b>, JSON <b>vara</b> = Angiven indata. Utan POST (vanlig hämtning) svarar samma adress med listan, för ”Vad ska vi handla?”.</span>
        ${u?.handla ? copy(u.handla) : nothing}
        <span class="txt">Den som lämnar hemmet får inköpslistan som notis, om något står på den.</span>`)}
      ${step('notis', '3. Notiser och Hitta mobilen', 'Så att panelen kan nå just den här telefonen', html`
        <ol>
          <li>Tryck på <b>Dela</b> i Safari → <b>Lägg till på hemskärmen</b>.</li>
          <li>Öppna Claude Home från hemskärmen, ange panelens kod och tryck <b>Slå på notiser</b>.</li>
        </ol>
        <span class="txt">Då kan panelen få den här telefonen att låta (Hitta mobilen), skicka utrop, larm, inköpslistan när du går och säga till om väckarklockans högtalare inte svarar.</span>
        <a class="btn" href="/#/mobil">Öppna telefonvyn</a>`)}
      ${step('plats', '4. Var du är', 'Hemma, borta och på kartan', this.filer?.plats
        ? html`
        <span class="txt">Panelen sparar bara senaste positionen, ingen historik. Den räknar själv ut om du kommer hem eller går.</span>
        ${copy(u?.plats || p.url || '')}
        <button class="primary" ?disabled=${!(u?.plats || p.url)} @click=${() => this.fetchShortcut('plats')}>Hämta Dela plats</button>
        <span class="muted">Tryck <b>Lägg till genväg</b> och klistra in adressen. Kör den en gång och tryck <b>Tillåt</b> för platsen. Då syns du på kartan direkt.</span>
        <span class="txt"><b>Låt den köra av sig själv:</b> Genvägar › <b>Automatisering</b> › <b>+</b> › <b>Lämna</b> › välj hemmet › <b>Kör omedelbart</b> › välj <b>Dela plats</b>. Gör likadant med <b>Anländer</b>.</span>
        <a class="btn" href="shortcuts://">Öppna Genvägar</a>`
        : html`
        <span class="txt">Görs med automationer i Genvägar. Panelen sparar bara senaste positionen, ingen historik.</span>
        ${u?.plats || p.url ? copy(u?.plats || p.url || '') : nothing}
        <ol>
          <li><b>Automatisering</b> → <b>+</b> → <b>Lämna</b>. Välj hemadressen och ”Kör omedelbart”.</li>
          <li><b>Hämta aktuell plats</b>.</li>
          <li><b>Hämta innehåll från URL</b> med adressen. Metod <b>POST</b>, JSON: <b>lat</b> = Aktuell plats › Latitud, <b>lon</b> = Aktuell plats › Longitud, <b>event</b> = lämnar.</li>
          <li>Likadant med <b>Anländer</b> (event = kommer). Lägg gärna till <b>Kör genväg › Synka hemmet</b> i båda.</li>
        </ol>`)}`;
  }

  render() {
    const k = this.k;
    if (!k) return nothing;
    const s = this.st;
    let body: unknown = html`<div class="card"><span class="muted">Hämtar …</span></div>`;
    if (k.what === 'platser') body = this.platsView();
    else if (s && k.what === 'spotify') body = this.spotifyView(s as SpotifyStatus);
    else if (s && k.what === 'smartthings') body = this.stView(s as StServerStatus);
    else if (s && k.what === 'defa') body = this.defaView(s as DefaServerStatus);
    else if (s && k.what === 'kia') body = this.kiaView(s as KiaServerStatus);
    else if (s && k.what === 'ps') body = this.psView(s as PsStatus);
    return html`<main>
      <header><svg width="18" height="18" viewBox="0 0 24 24" fill="#d97757" aria-hidden="true"><path d="M12 2l1.6 6.9L20 6l-4.1 5.4L22 13l-6.6 1.2L18 21l-6-4.4L6 21l2.6-6.8L2 13l6.1-1.6L4 6l6.4 2.9z" /></svg>Claude Home · koppla från telefonen</header>
      <h1>${TITLE[k.what]}</h1>
      ${body}
      ${this.msg ? html`<span class="err">${this.msg}</span>` : nothing}
    </main>`;
  }
}
customElements.define('ch-koppla', ChKoppla);
