import { LitElement, css, html, nothing } from 'lit';
import { PsClient, psMin, type PsChild } from '../data/ps';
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
    kids: { state: true },
    status: { state: true },
    busy: { state: true },
    msg: { state: true },
    last: { state: true },
  };
  /** Vem som trycker (syns i Dagboken). */
  vem = 'Panelen';
  compact = false;
  /** Visa ingenting när PlayStation inte är kopplat (telefonen). */
  hideoff = false;
  kids: PsChild[] = [];
  status: 'laddar' | 'av' | 'ok' | 'fel' = 'laddar';
  busy = '';
  msg = '';
  last: { memberId: string; accountId: string; angra: number | null; text: string } | null = null;

  private api = new PsClient();
  private timer?: number;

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
      .name { font-size: 18px; display: flex; justify-content: space-between; gap: 10px; }
      .name b { font-weight: 500; }
      .left { font-variant-numeric: tabular-nums; color: var(--text2); white-space: nowrap; }
      .left.low { color: var(--accent-text); }
      .now { font-size: 15px; color: var(--text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .now.on { color: var(--ok); }
      .bar { height: 6px; border-radius: 3px; background: var(--surface2); overflow: hidden; }
      .bar span { display: block; height: 100%; background: var(--accent); border-radius: 3px; }
      .btns { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 4px; }
      .btns button { min-width: 64px; min-height: 48px; padding: 0 12px; border-radius: 14px; border: 1px solid var(--line); background: transparent; color: var(--text); font: inherit; font-size: 16px; font-variant-numeric: tabular-nums; cursor: pointer; }
      .btns button.plus { background: var(--surface2); }
      .btns button:disabled { opacity: .4; cursor: default; }
      .muted { color: var(--text3); font-size: 15px; line-height: 1.45; }
      .done { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 15px; color: var(--text2); border-top: 1px solid var(--divider); padding-top: 12px; }
      .err { color: var(--accent-text); font-size: 15px; }
    `,
  ];

  connectedCallback(): void {
    super.connectedCallback();
    void this.load();
    this.timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && this.status === 'ok' && !this.busy) void this.load();
    }, 60_000);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.timer);
  }

  private async load(fresh = false) {
    try {
      const st = await this.api.status();
      if (!st.configured || st.expired) {
        this.status = 'av';
        this.msg = st.expired ? 'PlayStation-inloggningen har gått ut. Logga in igen under Kopplingar › PlayStation.' : '';
        return;
      }
      this.kids = (await this.api.children(fresh)).barn;
      this.status = 'ok';
    } catch (err) {
      this.status = this.kids.length ? 'ok' : 'fel';
      this.msg = (err as Error).message;
    }
  }

  private async change(c: PsChild, min: number) {
    this.busy = c.memberId;
    this.msg = '';
    try {
      const { entry } = await this.api.change(c, min, this.vem);
      this.last = { memberId: entry.memberId, accountId: entry.accountId, angra: entry.angra, text: entry.text };
      window.dispatchEvent(new CustomEvent('ch-ps'));
      await this.load(true);
    } catch (err) {
      this.msg = (err as Error).message;
    } finally {
      this.busy = '';
    }
  }

  private async undo() {
    const l = this.last;
    if (!l) return;
    this.busy = l.memberId;
    try {
      await this.api.restore(l.memberId, l.accountId, l.angra, this.vem);
      this.last = null;
      window.dispatchEvent(new CustomEvent('ch-ps'));
      await this.load(true);
    } catch (err) {
      this.msg = (err as Error).message;
    } finally {
      this.busy = '';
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
    const left = c.kvarMin;
    const pct = lim ? Math.min(100, (c.anvMin / lim) * 100) : 0;
    const state = lim === null ? 'Obegränsat' : lim === 0 ? 'Spärrad i dag' : `${psMin(left ?? 0)} kvar`;
    const busy = this.busy === c.memberId;
    return html`<div class="kid">
      <div class="av" aria-hidden="true">${c.bild ? html`<img src=${c.bild} alt="" referrerpolicy="no-referrer" />` : c.namn.charAt(0).toUpperCase()}${c.online ? html`<i></i>` : nothing}</div>
      <div class="body">
        <div class="name"><b>${c.namn}</b><span class="left ${left !== null && left <= 15 ? 'low' : ''}">${state}</span></div>
        <div class="now ${c.spelar ? 'on' : ''}">${c.spelar ? `Spelar ${c.spelar.titel}` : c.online ? 'Online' : 'Inte online'}${lim ? ` · ${psMin(c.anvMin)} av ${psMin(lim)} i dag${c.idag ? ' (ändrat i dag)' : ''}` : c.anvMin ? ` · ${psMin(c.anvMin)} i dag` : ''}</div>
        ${lim ? html`<div class="bar" aria-hidden="true"><span style="width:${pct}%"></span></div>` : nothing}
        <div class="btns" role="group" aria-label=${`Speltid för ${c.namn}`}>
          <button ?disabled=${busy || !lim || lim <= 15} @click=${() => this.change(c, -15)} aria-label="Ta bort en kvart">−15</button>
          <button class="plus" ?disabled=${busy} @click=${() => this.change(c, 15)} aria-label="Ge en kvart till">+15</button>
          <button class="plus" ?disabled=${busy} @click=${() => this.change(c, 30)} aria-label="Ge en halvtimme till">+30</button>
          ${this.compact ? nothing : html`<button class="plus" ?disabled=${busy} @click=${() => this.change(c, 60)} aria-label="Ge en timme till">+60</button>`}
        </div>
      </div>
    </div>`;
  }

  render() {
    if (this.status === 'laddar') return html`<span class="muted">Hämtar från PlayStation …</span>`;
    if (this.status === 'av' && this.hideoff) return nothing;
    if (this.status === 'av') return html`<span class="muted">${this.msg || 'Koppla PlayStation under Kopplingar för att se och ändra barnens speltid.'}</span>`;
    if (this.status === 'fel') return html`<span class="err">${this.msg}</span>`;
    return html`<div class="list">
      ${this.kids.length ? this.kids.map((c) => this.kid(c)) : html`<span class="muted">Inga barnkonton i PlayStation-familjen.</span>`}
      ${this.last ? html`<div class="done"><span>${this.last.text}</span><button class="btn2 small" ?disabled=${!!this.busy} @click=${() => this.undo()}>Ångra</button></div>` : nothing}
      ${this.msg ? html`<span class="err">${this.msg}</span>` : nothing}
      <span class="muted">Ändringen gäller bara i dag. Veckoschemat i PS Family är som förut.</span>
    </div>`;
  }
}

customElements.define('ch-spel', ChSpel);
