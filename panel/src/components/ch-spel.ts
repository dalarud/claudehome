import { LitElement, css, html, nothing } from 'lit';
import { PsClient, kvarNu, kvarText, psMin, type PsChild } from '../data/ps';
import { PsKo } from '../data/ps-ko';
import { shared, tokens } from '../styles';

/**
 * Speltid på PlayStation för barnen i familjen: vad de spelar just nu, hur mycket
 * av dagens tid som är använd, och knappar för att ge eller ta tid i dag. Varje
 * ändring skrivs i panelens Dagbok med en Ångra-knapp. Ändringen gäller bara i
 * dag; veckoschemat i PS Family rörs inte.
 */
export class ChSpel extends LitElement {
  static properties = {
    vem: {},
    compact: { type: Boolean },
    hideoff: { type: Boolean },
    fokus: {},
    status: { state: true },
    tick: { state: true },
    varna: { state: true },
  };
  /** Vem som trycker (syns i Dagboken). */
  vem = 'Panelen';
  compact = false;
  /** Visa ingenting när PlayStation inte är kopplat (telefonen). */
  hideoff = false;
  /** Barnet som en push gällde: markeras och visas först. */
  fokus = '';
  status: 'laddar' | 'av' | 'ok' | 'fel' = 'laddar';
  /** Ändras varje sekund medan någon spelar, så att nedräkningen syns. */
  tick = 0;
  /** Push till telefonerna när fem minuter är kvar (null = vet inte än). */
  varna: boolean | null = null;
  private fel = '';

  private api = new PsClient();
  private ko = new PsKo(
    this.api,
    () => {
      if (this.ko?.failed) {
        this.ko.failed = false;
        void this.load(true);
      }
      this.requestUpdate();
    },
    () => this.vem,
  );
  private timer?: number;
  private clock?: number;

  static styles = [
    tokens,
    shared,
    css`
      :host { display: block; }
      .list { display: flex; flex-direction: column; gap: 14px; }
      .kid { display: grid; grid-template-columns: 52px 1fr; gap: 14px; align-items: start; }
      .av { width: 52px; height: 52px; border-radius: 50%; background: var(--surface2); display: grid; place-items: center; font-size: 20px; overflow: hidden; position: relative; }
      .av img { width: 100%; height: 100%; object-fit: cover; }
      .av i { position: absolute; right: 1px; bottom: 1px; width: 13px; height: 13px; border-radius: 50%; background: var(--ok); border: 2px solid var(--surface); }
      .body { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
      .name { font-size: 18px; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 10px; }
      .name b { font-weight: 500; }
      .left { font-variant-numeric: tabular-nums; color: var(--text2); white-space: nowrap; }
      .left.low { color: var(--accent-text); }
      .now { font-size: 15px; color: var(--text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .now.on { color: var(--ok); }
      .bar { height: 6px; border-radius: 3px; background: var(--surface2); overflow: hidden; }
      .bar span { display: block; height: 100%; background: var(--accent); border-radius: 3px; }
      .btns { display: flex; gap: 8px; margin-top: 4px; }
      .btns button { flex: 1 1 0; min-width: 48px; min-height: 48px; padding: 0 6px; border-radius: 14px; border: 1px solid var(--line); background: transparent; color: var(--text); font: inherit; font-size: 16px; font-variant-numeric: tabular-nums; cursor: pointer; }
      .btns button.plus { background: var(--surface2); }
      .btns button:disabled { opacity: .4; cursor: default; }
      .muted { color: var(--text3); font-size: 15px; line-height: 1.45; }
      .done { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 15px; color: var(--text2); border-top: 1px solid var(--divider); padding-top: 12px; }
      .err { color: var(--accent-text); font-size: 15px; }
      .sending { color: var(--text3); font-size: 14px; }
      .stora { display: flex; gap: 8px; margin-top: 6px; }
      .stora button { flex: 1 1 0; min-height: 56px; border-radius: 16px; border: 0; background: var(--accent); color: var(--on-accent, #1f1e1d); font: inherit; font-size: 18px; font-weight: 600; cursor: pointer; }
      .stora button:disabled { opacity: .4; cursor: default; }
      .stora button:active:not(:disabled) { transform: scale(.97); filter: brightness(.92); }
      .varna { display: flex; align-items: center; gap: 12px; min-height: 48px; font-size: 15px; color: var(--text2); cursor: pointer; }
      .varna input { flex: none; }
      .kid.fokus { outline: 2px solid var(--accent); outline-offset: 8px; border-radius: 14px; }
      .btns button:active:not(:disabled) { transform: scale(.96); background: var(--line); }
    `,
  ];

  connectedCallback(): void {
    super.connectedCallback();
    this.ko.onSent = () => window.dispatchEvent(new CustomEvent('ch-ps'));
    void this.load();
    this.timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && this.status === 'ok' && !this.ko.busy && !this.ko.pending()) void this.load();
    }, 60_000);
    this.clock = window.setInterval(() => {
      if (this.ko.kids.some((k) => k.spelar && k.gransMin)) this.tick++;
    }, 1000);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.timer);
    window.clearInterval(this.clock);
    // Tryck som väntar skickas ändå.
    void this.ko.flushAll();
  }

  /** Visa det sparade läget direkt, och hämta färskt från Sony i bakgrunden. */
  private async load(fresh = false) {
    try {
      const st = await this.api.status();
      if (!st.configured || st.expired) {
        this.status = 'av';
        this.fel = st.expired ? 'PlayStation-inloggningen har gått ut. Logga in igen under Kopplingar › PlayStation.' : '';
        return;
      }
      const first = await this.api.children(fresh, !fresh && !this.ko.kids.length);
      this.ko.apply(first.barn, first.at, first.steg);
      this.status = 'ok';
      if (this.varna === null) void this.api.varna().then((v) => (this.varna = v.pa)).catch(() => undefined);
      // Medan någon spelar hämtas färskt oftare, så att nedräkningen hålls rätt.
      const gammal = Date.now() - first.at > (first.barn.some((k) => k.spelar) ? 20_000 : 30_000);
      if (!fresh && gammal) {
        const next = await this.api.children(true);
        this.ko.apply(next.barn, next.at, next.steg);
      }
    } catch (err) {
      this.status = this.ko.kids.length ? 'ok' : 'fel';
      this.ko.msg = (err as Error).message;
      this.requestUpdate();
    }
  }

  private async setVarna(pa: boolean) {
    this.varna = pa;
    try {
      this.varna = (await this.api.varna(pa)).pa;
    } catch (err) {
      this.varna = !pa;
      this.ko.msg = (err as Error).message;
      this.requestUpdate();
    }
  }

  private kid(c: PsChild) {
    if (c.fel)
      return html`<div class="kid">
        <div class="av" aria-hidden="true">${c.bild ? html`<img src=${c.bild} alt="" referrerpolicy="no-referrer" />` : c.namn.charAt(0).toUpperCase()}${c.online ? html`<i></i>` : nothing}</div>
        <div class="body">
          <div class="name"><b>${c.namn}</b><span class="left">Okänt</span></div>
          <div class="now ${c.spelar ? 'on' : ''}">${c.spelar ? `Spelar ${c.spelar.titel}` : c.online ? 'Online' : 'Inte online'}</div>
          <span class="muted">${c.fel}</span>
        </div>
      </div>`;
    const lim = c.gransMin;
    const now = Date.now();
    const left = kvarNu(c, now, this.ko.hamtad(c.memberId) || now);
    const anv0 = c.anvSek ?? c.anvMin * 60;
    const anv = lim ? Math.max(anv0, lim * 60 - (left ?? 0)) : anv0;
    const pct = lim ? Math.min(100, Math.max(0, (anv / (lim * 60)) * 100)) : 0;
    const live = !!c.spelar && !!lim;
    const state = lim === null ? 'Obegränsat' : lim === 0 ? 'Spärrad i dag' : left === 0 ? 'Slut i dag' : `${kvarText(left ?? 0, (live && (left ?? 0) < 3600) || (left ?? 0) < 600)} kvar`;
    const busy = this.ko.busy === c.memberId;
    const skickar = this.ko.pending(c.memberId);
    const steg = this.ko.steg;
    const sma = steg > 1 ? 15 : 5;
    // +30 och +1 h är det familjen ger oftast: stora knappar. Finjustering under.
    const sm = [-sma, sma, ...(steg > 1 ? [] : [15])];
    const lbl = (m: number) => (m < 0 ? `Ta bort ${-m} minuter` : `Ge ${m} minuter till`);
    return html`<div class="kid ${this.fokus === c.memberId ? 'fokus' : ''}">
      <div class="av" aria-hidden="true">${c.bild ? html`<img src=${c.bild} alt="" referrerpolicy="no-referrer" />` : c.namn.charAt(0).toUpperCase()}${c.online ? html`<i></i>` : nothing}</div>
      <div class="body">
        <div class="name"><b>${c.namn}</b><span class="left ${left !== null && left <= 15 * 60 ? 'low' : ''}" aria-live=${live ? 'off' : 'polite'}>${state}${skickar ? html` <span class="sending">· skickas</span>` : nothing}</span></div>
        <div class="now ${c.spelar ? 'on' : ''}">${c.spelar ? `Spelar ${c.spelar.titel}` : c.online ? 'Online' : 'Inte online'}${lim ? ` · ${psMin(Math.round(anv / 60))} av ${psMin(lim)} i dag${c.idag ? ' (ändrat i dag)' : ''}` : c.anvMin ? ` · ${psMin(c.anvMin)} i dag` : ''}</div>
        ${lim ? html`<div class="bar" aria-hidden="true"><span style="width:${pct}%"></span></div>` : nothing}
        <div class="stora" role="group" aria-label=${`Ge ${c.namn} mer speltid`}>
          <button ?disabled=${busy} @click=${() => this.ko.tap(c.memberId, 30)} aria-label="Ge 30 minuter till">+30 min</button>
          <button ?disabled=${busy} @click=${() => this.ko.tap(c.memberId, 60)} aria-label="Ge en timme till">+1 h</button>
        </div>
        <div class="btns" role="group" aria-label=${`Finjustera speltiden för ${c.namn}`}>
          ${sm.map(
            (m) => html`<button class=${m > 0 ? 'plus' : ''} ?disabled=${busy || (m < 0 && (!lim || lim <= Math.max(5, steg)))} @click=${() => this.ko.tap(c.memberId, m)} aria-label=${lbl(m)}>${m < 0 ? `−${-m}` : `+${m}`}</button>`,
          )}
        </div>
      </div>
    </div>`;
  }

  render() {
    if (this.status === 'laddar') return html`<span class="muted">Hämtar från PlayStation …</span>`;
    if (this.status === 'av' && this.hideoff) return nothing;
    if (this.status === 'av') return html`<span class="muted">${this.fel || 'Koppla PlayStation under Kopplingar för att se och ändra barnens speltid.'}</span>`;
    if (this.status === 'fel') return html`<span class="err">${this.ko.msg}</span>`;
    const { kids, last, msg, busy } = this.ko;
    return html`<div class="list">
      ${kids.length ? [...kids].sort((a, b) => Number(b.memberId === this.fokus) - Number(a.memberId === this.fokus)).map((c) => this.kid(c)) : html`<span class="muted">Inga barnkonton i PlayStation-familjen.</span>`}
      ${last ? html`<div class="done"><span>${last.text}</span><button class="btn2 small" ?disabled=${!!busy || this.ko.pending(last.memberId)} @click=${() => void this.ko.undo()}>Ångra</button></div>` : nothing}
      ${msg && msg !== last?.text ? html`<span class="err">${msg}</span>` : nothing}
      <span class="muted">Ändringen gäller bara i dag. Veckoschemat i PS Family är som förut.</span>
      ${this.varna === null
        ? nothing
        : html`<label class="varna"><input type="checkbox" .checked=${this.varna} @change=${(e: Event) => this.setVarna((e.target as HTMLInputElement).checked)} /><span>Push till telefonerna när fem minuter är kvar, med +30 min och +1 h</span></label>`}
    </div>`;
  }
}

customElements.define('ch-spel', ChSpel);
