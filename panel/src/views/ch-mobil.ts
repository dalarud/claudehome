import { LitElement, css, html, nothing } from 'lit';
import { LarmClient, type LarmEvent, type LarmServer } from '../data/larm';
import type { AlarmMode } from '../data/model';
import { b64ToBytes } from '../data/push';
import { PlatsClient, type PlatsPerson } from '../data/plats';
import { shared, tokens } from '../styles';
import '../components/ch-resa';
import '../components/ch-spel';
import { PsClient } from '../data/ps';
import { HemClient } from '../data/hem';

const NAME_KEY = 'claude-home-phone-name';
/** Vems telefon det här är (personens id i Platser), så att panelen kan nå just den. */
const ME_KEY = 'ch-jag';
const LABEL: Record<AlarmMode, string> = { disarmed: 'Larmet är av', armed_night: 'Nattlarmet är på', armed_away: 'Bortalarmet är på' };
const time = (t: number) => new Date(t).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
const day = (t: number) => {
  const d = new Date(t);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return 'i dag';
  today.setDate(today.getDate() - 1);
  return d.toDateString() === today.toDateString() ? 'i går' : d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' });
};

/**
 * Telefonen: larmet på distans. Visas när panelen öppnas på en telefon.
 * Notisen om rörelse leder hit, med bilden från iPadens kamera och tre val.
 */
export class ChMobil extends LitElement {
  static properties = {
    psOn: { state: true },
    data: { state: true },
    error: { state: true },
    asking: { state: true },
    code: { state: true },
    msg: { state: true },
    busy: { state: true },
    name: { state: true },
    pushOn: { state: true },
    open: { state: true },
    people: { state: true },
    me: { state: true },
    skicka: { state: true },
    skickaMsg: { state: true },
    kalVem: { state: true },
    kalUrl: { state: true },
    kalMsg: { state: true },
  };
  /** Vems kalenderadress som visas (personens id). */
  kalVem = localStorage.getItem(ME_KEY) ?? '';
  /** webcal-adressen till Hemmets kalender för den personen. */
  kalUrl = '';
  kalMsg = '';
  private hem = new HemClient();
  /** "Till hemmet": länk eller text att visa på panelen. */
  skicka = '';
  skickaMsg = '';
  people: PlatsPerson[] = [];
  me = localStorage.getItem(ME_KEY) ?? '';
  psOn = false;
  /** Barnet en speltidsnotis gällde. */
  psFokus = '';
  data: LarmServer | null = null;
  error = '';
  /** Vad koden ska användas till. */
  asking: { kind: 'mode'; mode: AlarmMode } | { kind: 'ok'; id: string } | null = null;
  code = '';
  msg = '';
  busy = false;
  name = localStorage.getItem(NAME_KEY) ?? '';
  pushOn: boolean | null = null;
  open = '';

  private client = new LarmClient();
  private plats = new PlatsClient();
  private timer?: number;

  static styles = [
    tokens,
    shared,
    css`
      :host { display: block; position: absolute; inset: 0; overflow: auto; background: var(--bg); color: var(--text); -webkit-overflow-scrolling: touch; }
      main { max-width: 520px; margin: 0 auto; padding: 22px 18px 60px; display: flex; flex-direction: column; gap: 16px; font-size: 17px; }
      h1 { font-size: 20px; font-weight: 500; display: flex; justify-content: space-between; align-items: center; }
      h2.sec { font-size: 15px; font-weight: 500; color: var(--text3); letter-spacing: 0.04em; text-transform: uppercase; margin: 8px 0 -4px; }
      .card { background: var(--surface); border-radius: 20px; padding: 18px; display: flex; flex-direction: column; gap: 12px; }
      .state { font-size: 28px; font-weight: 300; }
      .muted { color: var(--text3); font-size: 15px; }
      .who { display: flex; flex-wrap: wrap; gap: 8px; }
      .who button { padding: 0 16px; gap: 8px; }
      .who button[aria-pressed='true'] { border-color: var(--text); background: var(--surface2); }
      .dot { width: 12px; height: 12px; border-radius: 6px; display: inline-block; }
      .row3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
      button, a.btn, label.fil {
        min-height: 52px; border-radius: 14px; border: 1px solid var(--line); background: transparent; color: var(--text);
        font: inherit; font-size: 16px; cursor: pointer; display: flex; align-items: center; justify-content: center; text-align: center; padding: 0 10px;
      }
      button.primary { background: var(--text); color: var(--bg); border: none; font-weight: 500; }
      label.fil input { display: none; }
      label.fil[aria-disabled="true"] { opacity: 0.5; pointer-events: none; }
      button.on { border-color: var(--text); }
      .sos { border-color: var(--accent); color: var(--accent-text); }
      img { width: 100%; border-radius: 14px; display: block; background: #000; }
      .alert { border: 2px solid var(--accent); }
      input {
        min-height: 52px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface2); color: var(--text);
        font: inherit; font-size: 22px; padding: 0 14px; width: 100%; box-sizing: border-box; outline: none;
      }
      input.code { letter-spacing: 0.4em; text-align: center; }
      .ev { display: flex; gap: 12px; align-items: center; min-height: 56px; border-top: 1px solid var(--divider); }
      .ev:first-of-type { border-top: none; }
      .ev .t { width: 64px; color: var(--text3); font-size: 15px; flex-shrink: 0; }
      .thumb { width: 64px; height: 48px; border-radius: 8px; object-fit: cover; flex-shrink: 0; }
      .err { color: var(--accent-text); font-size: 15px; }
      .ok { color: var(--ok); font-size: 15px; }
      ol { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 6px; color: var(--text2); font-size: 15px; line-height: 1.45; }
    `,
  ];

  connectedCallback(): void {
    super.connectedCallback();
    const m = location.hash.match(/[?&]h=([0-9a-f]+)/);
    if (m) this.open = m[1];
    // Från en speltidsnotis: visa det barnet först och scrolla dit.
    const ps = location.hash.match(/[?&]ps=([^&]+)/);
    if (ps) {
      this.psFokus = decodeURIComponent(ps[1]);
      let n = 0;
      const go = () => {
        const el = this.renderRoot?.querySelector('#speltid');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        else if (n++ < 10) window.setTimeout(go, 400);
      };
      window.setTimeout(go, 300);
    }
    void this.load();
    this.timer = window.setInterval(() => void this.load(), 5000);
    void this.checkPush();
    void new PsClient().status().then((s) => (this.psOn = s.configured)).catch(() => undefined);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.timer);
  }

  private async load() {
    try {
      this.data = await this.client.get();
      this.error = '';
      this.people = await this.plats.people().catch(() => this.people);
      if (!this.kalVem && this.people.length === 1) this.kalVem = this.people[0].id;
      if (this.kalVem && !this.kalUrl) void this.hamtaKalender(this.kalVem);
    } catch (err) {
      this.error = (err as Error).message;
    }
  }

  private async hamtaKalender(pid: string) {
    this.kalVem = pid;
    this.kalUrl = '';
    this.kalMsg = '';
    try {
      this.kalUrl = (await this.hem.shortcut(pid)).kalender ?? '';
      if (!this.kalUrl) this.kalMsg = '!Kalendern finns bara på den publicerade panelen.';
    } catch (err) {
      this.kalMsg = '!' + (err as Error).message;
    }
  }

  private async kopieraKalender() {
    const https = this.kalUrl.replace(/^webcal:/, 'https:');
    try {
      await navigator.clipboard.writeText(https);
      this.kalMsg = 'Adressen är kopierad. Öppna Inställningar › Appar › Kalender › Kalenderkonton › Lägg till konto › Annat › Lägg till prenumererad kalender och klistra in den.';
    } catch {
      this.kalMsg = `Kopiera den här adressen: ${https}`;
    }
  }

  private kalenderKort() {
    const p = this.people.find((x) => x.id === this.kalVem);
    return html`<h2 class="sec">Hemmets kalender</h2>
      <section class="card">
        <span class="muted">Det som läggs in på panelen (för hand, av Claude eller från skolbrev) visas i telefonens Kalender som kalendern <b>Hemmet</b>. Vem en händelse gäller står inom parentes efter namnet. Ändringar syns inom en kvart.</span>
        ${!this.people.length
          ? html`<span class="muted">Lägg till familjen på panelen först: Familjen › + Ny händelse › + Familjemedlem.</span>`
          : !p
            ? html`<span class="muted">Vem är du?</span>
                <div class="who">${this.people.map((x) => html`<button @click=${() => this.hamtaKalender(x.id)}><span class="dot" style="background:${x.color}"></span>${x.name}</button>`)}</div>`
            : this.kalUrl
              ? html`<a class="btn primary" style="background:var(--text);color:var(--bg);border:none;font-weight:500;text-decoration:none" href=${this.kalUrl}>Prenumerera på hela familjens</a>
                  <a class="btn" style="text-decoration:none" href=${this.kalUrl + '?bara=mina'}>Bara det som gäller ${p.name} (och alla)</a>
                  <span class="muted">Telefonen frågar om du vill prenumerera: svara <b>Prenumerera</b> och sedan <b>Lägg till</b>. Händer inget?</span>
                  <button @click=${() => this.kopieraKalender()}>Kopiera adressen i stället</button>
                  ${this.people.length > 1 ? html`<button style="min-height:48px;border:none;color:var(--text3)" @click=${() => ((this.kalVem = ''), (this.kalUrl = ''))}>Inte ${p.name}? Byt person</button>` : nothing}`
              : this.kalMsg
                ? nothing
                : html`<span class="muted">Hämtar adressen …</span>`}
        ${this.kalMsg ? html`<span class=${this.kalMsg.startsWith('!') ? 'err' : 'ok'} style="word-break:break-all">${this.kalMsg.replace(/^!/, '')}</span>` : nothing}
      </section>`;
  }

  private async checkPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      this.pushOn = false;
      return;
    }
    const reg = await navigator.serviceWorker.getRegistration();
    this.pushOn = !!(await reg?.pushManager.getSubscription());
  }

  private standalone(): boolean {
    return (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
  }

  private async enablePush() {
    this.msg = '';
    if (!this.name.trim()) {
      this.msg = this.people.length ? '!Välj vem du är först.' : '!Skriv ditt namn först, så syns det vem som tar ställning.';
      return;
    }
    localStorage.setItem(ME_KEY, this.me);
    localStorage.setItem(NAME_KEY, this.name.trim());
    const col = this.people.find((p) => p.id === this.me)?.color;
    if (col) localStorage.setItem('ch-jag-farg', col);
    if (!('PushManager' in window)) {
      this.msg = this.standalone()
        ? '!Telefonen stöder inte notiser från webbappar. Uppdatera iOS till 16.4 eller senare.'
        : '!Lägg först till panelen på hemskärmen (se stegen nedan) och öppna den därifrån.';
      return;
    }
    this.busy = true;
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Notiser är inte tillåtna. Ändra under Inställningar › Notiser › Claude Home.');
      const reg = await navigator.serviceWorker.ready;
      const key = this.data?.vapidKey ?? (await this.client.get()).vapidKey;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) as BufferSource }));
      await this.client.subscribe(sub.toJSON(), this.name.trim(), this.me || undefined);
      this.pushOn = true;
      this.msg = 'Klart. En provnotis är på väg.';
      void this.load();
    } catch (err) {
      this.msg = '!' + (err as Error).message;
    } finally {
      this.busy = false;
    }
  }

  private async disablePush() {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await this.client.unsubscribe(sub.endpoint).catch(() => undefined);
      await sub.unsubscribe();
    }
    this.pushOn = false;
    void this.load();
  }

  /** Klistra in det som kopierats (en receptlänk) och skicka direkt. */
  private async klistra() {
    try {
      const t = (await navigator.clipboard.readText()).trim();
      if (!t) return void (this.skickaMsg = '!Urklippet är tomt. Kopiera länken i Safari först (Dela › Kopiera).');
      this.skicka = t;
      await this.skickaNu();
    } catch {
      this.skickaMsg = '!Telefonen lät inte panelen läsa urklippet. Håll fingret i rutan och välj Klistra in.';
    }
  }

  /** Ett foto från kamerarullen, förminskat på telefonen (högst 2000 px, jpeg) så att det går fort. */
  private async skickaBild(e: Event, avsikt: 'visa' | 'kalender') {
    const input = e.target as HTMLInputElement;
    const fil = input.files?.[0];
    input.value = '';
    if (!fil) return;
    this.busy = true;
    this.skickaMsg = '';
    const url = URL.createObjectURL(fil);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      const bild = c.toDataURL('image/jpeg', 0.85);
      await this.posta({ bild, avsikt, ...(this.skicka.trim() ? { text: this.skicka.trim() } : {}) });
    } catch (err) {
      this.skickaMsg = '!' + ((err as Error).message || 'Bilden gick inte att läsa.');
    } finally {
      URL.revokeObjectURL(url);
      this.busy = false;
    }
  }

  private async posta(b: Record<string, unknown>) {
    const res = await fetch('/skicka', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...b, fran: this.name || undefined }) });
    const j = (await res.json().catch(() => ({}))) as { sak?: { titel: string; typ: string; avsikt?: string }; error?: string };
    if (!res.ok || !j.sak) throw new Error(j.error ?? 'Det gick inte att skicka.');
    const s = j.sak;
    this.skickaMsg =
      s.avsikt === 'kalender' ? 'Skickat. Claude letar efter datum, och ni godkänner förslagen på panelen.'
      : s.typ === 'recept' ? `”${s.titel}” visas nu på panelen, steg för steg.`
      : s.typ === 'spotify' ? `”${s.titel}” väntar på panelen. Tryck Spela där.`
      : s.typ === 'plats' ? `${s.titel}: panelen räknar ut när ni bör åka.`
      : s.typ === 'bild' ? 'Fotot visas nu på panelen.'
      : `”${s.titel}” visas nu på panelen.`;
    this.skicka = '';
  }

  private async skickaNu() {
    const t = this.skicka.trim();
    if (!t) return;
    this.busy = true;
    this.skickaMsg = '';
    try {
      await this.posta({ text: t });
    } catch (err) {
      this.skickaMsg = '!' + (err as Error).message;
    } finally {
      this.busy = false;
    }
  }

  private who(): string {
    return this.name.trim() || 'telefonen';
  }

  private async sendCode(e: Event) {
    e.preventDefault();
    const a = this.asking;
    if (!a || !this.code) return;
    this.busy = true;
    this.msg = '';
    try {
      if (a.kind === 'mode') await this.client.setMode(a.mode, this.code, this.who());
      else await this.client.decide(a.id, 'ok', this.who(), this.code);
      this.asking = null;
      this.msg = a.kind === 'mode' ? `${LABEL[a.mode]}.` : 'Larmet stängdes av.';
      await this.load();
    } catch (err) {
      this.msg = '!' + (err as Error).message;
    } finally {
      this.code = '';
      this.busy = false;
    }
  }

  private async siren(id: string) {
    this.busy = true;
    try {
      await this.client.decide(id, 'siren', this.who());
      this.msg = 'Sirenen startar på panelen.';
      await this.load();
    } catch (err) {
      this.msg = '!' + (err as Error).message;
    } finally {
      this.busy = false;
    }
  }

  private codeForm(label: string) {
    return html`<form @submit=${(e: Event) => this.sendCode(e)} style="display:flex;flex-direction:column;gap:10px">
      <span class="muted">${label}</span>
      <input class="code" type="password" inputmode="numeric" autocomplete="off" .value=${this.code} @input=${(e: Event) => (this.code = (e.target as HTMLInputElement).value)} aria-label="Larmkod" />
      <div class="row3" style="grid-template-columns:1fr 1fr">
        <button class="primary" type="submit" ?disabled=${this.busy || !this.code}>${this.busy ? '…' : 'OK'}</button>
        <button type="button" @click=${() => ((this.asking = null), (this.code = ''))}>Avbryt</button>
      </div>
    </form>`;
  }

  private focusEvent(ev: LarmEvent) {
    const live = (ev.kind === 'rorelse' || ev.kind === 'larm') && !ev.decided && this.data?.mode !== 'disarmed';
    return html`<section class="card ${live ? 'alert' : ''}">
      <span style="font-size:20px">${ev.kind === 'larm' ? 'Larmet går' : ev.kind === 'rorelse' ? 'Rörelse hemma' : ev.kind === 'vecka' ? 'Veckan' : 'Händelse'} · ${time(ev.at)} ${day(ev.at)}</span>
      ${ev.image ? html`<img src=${this.client.imageUrl(ev.id)} alt="Bild från panelens kamera" />` : nothing}
      <span>${ev.text}</span>
      ${ev.decided ? html`<span class="ok">${ev.decided}.</span>` : nothing}
      ${live
        ? this.asking?.kind === 'ok' && this.asking.id === ev.id
          ? this.codeForm('Larmkoden, samma som på panelen:')
          : html`<button class="primary" @click=${() => ((this.asking = { kind: 'ok', id: ev.id }), (this.code = ''))}>Det är vi – stäng av</button>
              <div class="row3" style="grid-template-columns:1fr 1fr">
                <button @click=${() => this.siren(ev.id)} ?disabled=${this.busy}>Starta sirenen</button>
                <a class="btn sos" href="tel:112">Ring 112</a>
              </div>`
        : nothing}
      <button @click=${() => (this.open = '')}>Stäng</button>
    </section>`;
  }

  render() {
    const d = this.data;
    const focus = d?.events.find((e) => e.id === this.open);
    return html`<main>
      <h1><span>Claude Home</span><span class="muted">${d ? 'Uppdateras själv' : ''}</span></h1>
      ${this.error ? html`<span class="err">${this.error}</span>` : nothing}
      ${focus ? this.focusEvent(focus) : nothing}
      ${d
        ? html`<section class="card">
            <span class="state">${LABEL[d.mode]}</span>
            <span class="muted">${d.mode === 'disarmed' ? '' : `Sedan ${time(d.since)} ${day(d.since)}${d.by ? `, av ${d.by}` : ''}.`}</span>
            ${this.asking?.kind === 'mode'
              ? this.codeForm(`${this.asking.mode === 'disarmed' ? 'Stäng av' : 'Slå på'} med larmkoden:`)
              : html`<div class="row3">
                  ${(['armed_away', 'armed_night', 'disarmed'] as AlarmMode[]).map(
                    (m) => html`<button class=${d.mode === m ? 'on' : ''} ?disabled=${d.mode === m}
                      @click=${() => ((this.asking = { kind: 'mode', mode: m }), (this.code = ''))}>${m === 'armed_away' ? 'Borta' : m === 'armed_night' ? 'Natt' : 'Av'}</button>`,
                  )}
                </div>`}
            ${!d.codeSet ? html`<span class="muted">Välj en larmkod på panelen först (Inställningar).</span>` : nothing}
          </section>`
        : html`<section class="card"><span class="muted">Hämtar larmet …</span></section>`}
      ${this.msg ? html`<span class=${this.msg.startsWith('!') ? 'err' : 'ok'}>${this.msg.replace(/^!/, '')}</span>` : nothing}

      <h2 class="sec">Till hemmet</h2>
      <section class="card">
        <span class="muted">Ett recept, en låt från Spotify, en plats från Kartor, ett foto eller en lapp. Skriv till exempel ”avkalka kaffebryggaren” så gör Claude en instruktion, eller ”vi ska hit i morgon kl 10” med en kartlänk.</span>
        <button class="primary" ?disabled=${this.busy} @click=${() => this.klistra()}>Klistra in länken och skicka</button>
        <div style="display:flex;gap:10px">
          <label class="fil" style="flex:1" aria-disabled=${this.busy ? 'true' : 'false'}>Skicka ett foto<input type="file" accept="image/*" ?disabled=${this.busy} @change=${(e: Event) => this.skickaBild(e, 'visa')} /></label>
          <label class="fil" style="flex:1" aria-disabled=${this.busy ? 'true' : 'false'}>Skolbrev eller inbjudan<input type="file" accept="image/*" ?disabled=${this.busy} @change=${(e: Event) => this.skickaBild(e, 'kalender')} /></label>
        </div>
        <textarea rows="2" placeholder="… eller skriv eller klistra in här" .value=${this.skicka} @input=${(e: Event) => (this.skicka = (e.target as HTMLTextAreaElement).value)}
          style="min-height:52px;border-radius:14px;border:1px solid var(--line);background:var(--surface2);color:var(--text);font:inherit;font-size:17px;padding:12px 14px;outline:none;resize:vertical"></textarea>
        ${this.skicka.trim() ? html`<button ?disabled=${this.busy} @click=${() => this.skickaNu()}>${this.busy ? 'Skickar …' : 'Skicka till panelen'}</button>` : nothing}
        ${this.skickaMsg ? html`<span class=${this.skickaMsg.startsWith('!') ? 'err' : 'ok'}>${this.skickaMsg.replace(/^!/, '')}</span>` : nothing}
        <span class="muted">Skolbrev, veckobrev och inbjudningar: ta en bild eller skärmdump. Claude föreslår datum, och inget läggs in i kalendern förrän någon trycker ja på panelen. Mejl: kopiera texten och klistra in den ovan.</span>
        <span class="muted">Snabbast från Safari: Dela › <b>Till hemmet</b>. Från Bilder, Spotify och Kartor: Dela › <b>Dela till hemmet</b>. Ställs in under Kopplingar › Telefonerna på panelen.</span>
      </section>

      ${this.kalenderKort()}

      <h2 class="sec">Resa</h2>
      <ch-resa phone></ch-resa>

      ${this.psOn ? html`<h2 class="sec" id="speltid">Speltid</h2><section class="card"><ch-spel compact hideoff .fokus=${this.psFokus} .vem=${this.name || 'Telefonen'}></ch-spel></section>` : nothing}

      ${d?.events.length
        ? html`<section class="card">
            <span class="muted">Senaste händelser (sparas i två dygn)</span>
            ${d.events.slice(0, 10).map(
              (e) => html`<div class="ev" @click=${() => (this.open = e.id)}>
                <span class="t">${time(e.at)}<br />${day(e.at)}</span>
                <span style="flex-grow:1;font-size:15px">${e.text}${e.decided ? html`<br /><span class="ok">${e.decided}</span>` : nothing}</span>
                ${e.image ? html`<img class="thumb" src=${this.client.imageUrl(e.id)} alt="" loading="lazy" />` : nothing}
              </div>`,
            )}
          </section>`
        : nothing}

      <section class="card">
        <span style="font-size:18px">Notiser till den här telefonen</span>
        ${this.pushOn
          ? html`<span class="ok">Notiser är på${this.name ? ` för ${this.name}` : ''}.</span>
              ${this.people.length && !this.me ? html`<span class="muted">Slå av och på notiserna och välj vem du är, så kan panelen hitta just den här telefonen.</span>` : nothing}
              <button @click=${() => this.disablePush()}>Stäng av notiser</button>`
          : html`<span class="muted">Du får en notis med bild när kameran ser rörelse medan det är larmat, och när någon gör ett utrop från panelen.</span>
              ${this.people.length
                ? html`<span class="muted">Vem är du?</span>
                    <div class="who">${this.people.map((p) => html`<button aria-pressed=${this.me === p.id ? 'true' : 'false'} @click=${() => { this.me = p.id; this.name = p.name; }}><span class="dot" style="background:${p.color}"></span>${p.name}</button>`)}</div>`
                : html`<input placeholder="Ditt namn" .value=${this.name} @input=${(e: Event) => (this.name = (e.target as HTMLInputElement).value)} />`}
              <button class="primary" ?disabled=${this.busy} @click=${() => this.enablePush()}>Slå på notiser</button>
              ${this.standalone()
                ? nothing
                : html`<ol>
                    <li>Tryck på <b>Dela</b> i Safari och välj <b>Lägg till på hemskärmen</b>.</li>
                    <li>Öppna <b>Claude Home</b> från hemskärmen och skriv panelens kod.</li>
                    <li>Tryck på <b>Slå på notiser</b> här och tillåt dem.</li>
                  </ol>`}`}
        ${d?.phones.length ? html`<span class="muted">Får notiser: ${d.phones.join(', ')}</span>` : nothing}
      </section>
    </main>`;
  }
}
customElements.define('ch-mobil', ChMobil);
