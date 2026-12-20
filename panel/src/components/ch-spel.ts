import { LitElement, css, html, nothing } from 'lit';
import { PsClient, psMin, psNext, type PsChild } from '../data/ps';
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
    sending: { state: true },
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
  /** Barn vars ändring är på väg till Sony. */
  sending: Record<string, boolean> = {};

  private api = new PsClient();
  private timer?: number;
  /** Tryck som inte skickats än (minuter per barn): flera snabba tryck blir en ändring. */
  private queued = new Map<string, number>();
  private flushTimers = new Map<string, number>();
  private inflight = new Set<string>();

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
      .sending { color: var(--text3); font-size: 14px; }
      .btns button:active:not(:disabled) { transform: scale(.96); background: var(--line); }
    `,
  ];

  connectedCallback(): void {
    super.connectedCallback();
    void this.load();
    this.timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && this.status === 'ok' && !this.busy && !this.inflight.size && !this.queued.size) void this.load();
    }, 60_000);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.timer);
    // Tryck som väntar skickas ändå.
    for (const id of [...this.queued.keys()]) void this.flush(id);
  }

  /** Visa det sparade läget direkt, och hämta färskt från Sony i bakgrunden. */
  private async load(fresh = false) {
    try {
      const st = await this.api.status();
      if (!st.configured || st.expired) {
        this.status = 'av';
        this.msg = st.expired ? 'PlayStation-inloggningen har gått ut. Logga in igen under Kopplingar › PlayStation.' : '';
        return;
      }
      const first = await this.api.children(fresh, !fresh && !this.kids.length);
      this.apply(first.barn);
      this.status = 'ok';
      if (!fresh && Date.now() - first.at > 30_000) {
        const next = await this.api.children(true);
        if (!this.inflight.size && !this.queued.size) this.apply(next.barn);
      }
    } catch (err) {
      this.status = this.kids.length ? 'ok' : 'fel';
      this.msg = (err as Error).message;
    }
  }

  private apply(list: PsChild[]) {
    this.kids = list;
  }

  /** Ett tryck: syns direkt, skickas efter en kort paus så att flera tryck blir en ändring. */
  private tap(c: PsChild, min: number) {
    this.msg = '';
    this.queued.set(c.memberId, (this.queued.get(c.memberId) ?? 0) + min);
    this.kids = this.kids.map((k) => {
      if (k.memberId !== c.memberId) return k;
      const gransMin = psNext(k.gransMin, min);
      return { ...k, gransMin, idag: true, kvarMin: Math.max(0, gransMin - k.anvMin) };
    });
    window.clearTimeout(this.flushTimers.get(c.memberId));
    this.flushTimers.set(c.memberId, window.setTimeout(() => void this.flush(c.memberId), 900));
  }

  private async flush(memberId: string) {
    if (this.inflight.has(memberId)) return;
    const min = this.queued.get(memberId) ?? 0;
    this.queued.delete(memberId);
    const c = this.kids.find((k) => k.memberId === memberId);
    if (!c || !min) return;
    this.inflight.add(memberId);
    this.sending = { ...this.sending, [memberId]: true };
    try {
      const r = await this.api.change(c, min, this.vem);
      this.last = { memberId: r.entry.memberId, accountId: r.entry.accountId, angra: r.entry.angra, text: r.entry.text };
      if (!r.ok) this.msg = r.entry.text;
      if (r.barn) this.mergeKid(r.barn);
      window.dispatchEvent(new CustomEvent('ch-ps'));
    } catch (err) {
      this.msg = (err as Error).message;
      void this.load(true);
    } finally {
      this.inflight.delete(memberId);
      this.sending = { ...this.sending, [memberId]: false };
      // Trycktes det mer medan ändringen var på väg: skicka det också.
      if (this.queued.has(memberId)) void this.flush(memberId);
    }
  }

  /** Läget från Sony efter en ändring (det som ännu väntar läggs ovanpå). */
  private mergeKid(b: PsChild) {
    const extra = this.queued.get(b.memberId) ?? 0;
    this.kids = this.kids.map((k) => {
      if (k.memberId !== b.memberId) return k;
      const gransMin = extra ? psNext(b.gransMin, extra) : b.gransMin;
      return { ...b, online: k.online, spelar: k.spelar, senast: k.senast, gransMin, kvarMin: gransMin === null ? null : Math.max(0, gransMin - b.anvMin) };
    });
  }

  private async undo() {
    const l = this.last;
    if (!l) return;
    this.busy = l.memberId;
    try {
      const r = await this.api.restore(l.memberId, l.accountId, l.angra, this.vem);
      this.last = null;
      if (r.barn) this.mergeKid(r.barn);
      if (!r.ok) this.msg = r.entry.text;
      window.dispatchEvent(new CustomEvent('ch-ps'));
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
    const skickar = this.sending[c.memberId] || this.queued.has(c.memberId);
    return html`<div class="kid">
      <div class="av" aria-hidden="true">${c.bild ? html`<img src=${c.bild} alt="" referrerpolicy="no-referrer" />` : c.namn.charAt(0).toUpperCase()}${c.online ? html`<i></i>` : nothing}</div>
      <div class="body">
        <div class="name"><b>${c.namn}</b><span class="left ${left !== null && left <= 15 ? 'low' : ''}">${state}${skickar ? html` <span class="sending">· skickas</span>` : nothing}</span></div>
        <div class="now ${c.spelar ? 'on' : ''}">${c.spelar ? `Spelar ${c.spelar.titel}` : c.online ? 'Online' : 'Inte online'}${lim ? ` · ${psMin(c.anvMin)} av ${psMin(lim)} i dag${c.idag ? ' (ändrat i dag)' : ''}` : c.anvMin ? ` · ${psMin(c.anvMin)} i dag` : ''}</div>
        ${lim ? html`<div class="bar" aria-hidden="true"><span style="width:${pct}%"></span></div>` : nothing}
        <div class="btns" role="group" aria-label=${`Speltid för ${c.namn}`}>
          <button ?disabled=${busy || !lim || lim <= 15} @click=${() => this.tap(c, -15)} aria-label="Ta bort en kvart">−15</button>
          <button class="plus" ?disabled=${busy} @click=${() => this.tap(c, 15)} aria-label="Ge en kvart till">+15</button>
          <button class="plus" ?disabled=${busy} @click=${() => this.tap(c, 30)} aria-label="Ge en halvtimme till">+30</button>
          ${this.compact ? nothing : html`<button class="plus" ?disabled=${busy} @click=${() => this.tap(c, 60)} aria-label="Ge en timme till">+60</button>`}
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
