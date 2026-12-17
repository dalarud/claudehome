import { LitElement, css, html, nothing } from 'lit';
import { unsafeSVG } from 'lit/directives/unsafe-svg.js';
import qrcode from 'qrcode-generator';
import { shared, tokens } from '../styles';

export type ParWhat = 'spotify' | 'smartthings' | 'defa' | 'kia' | 'ps' | 'platser' | `platser-${string}`;

/** QR-kod som en svg-sträng: mörka moduler på ljus botten (skannas bäst så). */
export function qrSvg(text: string): string {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  const pad = 3;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + pad} ${r + pad}h1v1h-1z`;
  const size = n + pad * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#f4f1ea"/><path d="${d}" fill="#1a1915"/></svg>`;
}

/**
 * "Koppla med telefonen": visar en QR-kod med en engångslänk (10 minuter).
 * Telefonen kommer in utan panelens kod och hamnar direkt på rätt inloggning.
 * Under tiden frågar rutan servern om kopplingen blivit klar (händelsen "poll").
 */
export class ChPar extends LitElement {
  static properties = {
    what: {},
    label: {},
    url: { state: true },
    exp: { state: true },
    msg: { state: true },
    busy: { state: true },
    left: { state: true },
  };

  what: ParWhat = 'spotify';
  label = 'Koppla med telefonen';
  url = '';
  exp = 0;
  msg = '';
  busy = false;
  left = 0;
  private timer?: number;
  private tick = 0;

  static styles = [
    tokens,
    shared,
    css`
      :host { display: block; }
      .box { display: flex; gap: 18px; align-items: center; background: var(--surface2); border-radius: 18px; padding: 14px; }
      .qr { width: 168px; height: 168px; flex-shrink: 0; border-radius: 12px; overflow: hidden; background: #f4f1ea; }
      .qr svg { width: 100%; height: 100%; display: block; }
      .t { display: flex; flex-direction: column; gap: 6px; font-size: 15px; color: var(--text2); line-height: 1.4; }
      .t b { color: var(--text); font-weight: 500; font-size: 17px; }
      .row2 { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
      .err { color: var(--danger-text, #e08a7a); font-size: 15px; }
      button.btn2 { min-height: 48px; }
      .phone { display: inline-flex; align-items: center; gap: 10px; }
    `,
  ];

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.timer);
  }

  private async create() {
    this.busy = true;
    this.msg = '';
    try {
      const res = await fetch('/__par/ny', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ what: this.what }) });
      const j = (await res.json().catch(() => ({}))) as { url?: string; exp?: number; error?: string };
      if (!res.ok || !j.url) throw new Error(j.error || 'QR-koden fungerar på den publicerade panelen.');
      this.url = j.url;
      this.exp = j.exp ?? Date.now() + 600_000;
      this.tick = 0;
      window.clearInterval(this.timer);
      this.timer = window.setInterval(() => this.onTick(), 1000);
      this.onTick();
    } catch (e) {
      this.msg = e instanceof Error && !/JSON|fetch/i.test(e.message) ? e.message : 'QR-koden fungerar på den publicerade panelen.';
    }
    this.busy = false;
  }

  private onTick() {
    this.left = Math.max(0, Math.round((this.exp - Date.now()) / 1000));
    if (this.left === 0) {
      window.clearInterval(this.timer);
      this.url = '';
      this.msg = 'Koden gick ut. Visa en ny när du har telefonen framme.';
      return;
    }
    if (this.tick++ % 4 === 0) this.dispatchEvent(new CustomEvent('poll', { bubbles: true, composed: true }));
  }

  close() {
    window.clearInterval(this.timer);
    this.url = '';
  }

  render() {
    if (!this.url)
      return html`<div class="row2">
        <button class="btn2 phone" ?disabled=${this.busy} @click=${this.create}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" /></svg>
          ${this.busy ? 'Skapar kod …' : this.label}
        </button>
        ${this.msg ? html`<span class="muted">${this.msg}</span>` : nothing}
      </div>`;
    const m = Math.floor(this.left / 60);
    const s = String(this.left % 60).padStart(2, '0');
    return html`<div class="box">
      <div class="qr">${unsafeSVG(qrSvg(this.url))}</div>
      <div class="t">
        <b>Skanna med telefonens kamera</b>
        <span>Inloggningen görs på telefonen. Du slipper skriva koder och lösenord här, och paddan märker själv när det är klart.</span>
        <span class="tabnum">Gäller ${m}:${s} till, en gång.</span>
        <div class="row2"><button class="btn2 small" @click=${() => this.close()}>Stäng</button></div>
      </div>
    </div>`;
  }
}
customElements.define('ch-par', ChPar);
