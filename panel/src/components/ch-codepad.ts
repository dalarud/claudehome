import { LitElement, css, html } from 'lit';
import { shared, tokens } from '../styles';

/**
 * Knappsats för larm- och låskod. Koden lämnar aldrig komponenten förutom i
 * händelsen `code` och sparas inte. Rösten kan aldrig ersätta den.
 */
export class ChCodepad extends LitElement {
  static properties = {
    heading: {},
    error: {},
    inline: { type: Boolean },
    value: { state: true },
  };
  heading = 'Ange koden';
  error = '';
  inline = false;
  value = '';

  static styles = [
    tokens,
    shared,
    css`
      :host { display: block; }
      .scrim { position: absolute; inset: 0; background: rgba(20, 19, 18, 0.82); display: flex; align-items: center; justify-content: center; z-index: 10; }
      .pad { background: var(--surface); border-radius: 28px; padding: 28px 32px; display: flex; flex-direction: column; gap: 18px; width: 420px; }
      :host([inline]) .pad { background: transparent; padding: 0; width: 100%; }
      .t { font-family: var(--serif); font-size: 22px; line-height: 1.4; }
      .dots { display: flex; gap: 14px; height: 22px; align-items: center; }
      .dots span { width: 18px; height: 18px; border-radius: 9px; border: 2px solid var(--text); }
      .dots span.f { background: var(--text); }
      .err { color: var(--accent-text); font-size: 15px; min-height: 20px; }
      .keys { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
      .keys button {
        min-height: 64px; border-radius: 16px; border: 1px solid var(--line); background: transparent; color: var(--text);
        font-size: 26px; font-weight: 300; cursor: pointer;
      }
      .keys button.ok { background: var(--text); color: var(--bg); font-size: 18px; font-weight: 500; border: none; }
      .keys button.sm { font-size: 16px; }
      .foot { display: flex; justify-content: space-between; align-items: center; }
    `,
  ];

  private press(d: string) {
    if (this.value.length < 8) this.value += d;
    this.error = '';
  }

  private submit() {
    if (!this.value) return;
    this.dispatchEvent(new CustomEvent('code', { detail: this.value, bubbles: true, composed: true }));
    this.value = '';
  }

  private cancel() {
    this.value = '';
    this.dispatchEvent(new CustomEvent('cancel', { bubbles: true, composed: true }));
  }

  render() {
    const pad = html`<div class="pad" role="dialog" aria-label=${this.heading}>
      <div class="t">${this.heading}</div>
      <div class="dots" aria-label="${this.value.length} siffror">
        ${Array.from({ length: Math.max(4, this.value.length) }, (_, i) => html`<span class=${i < this.value.length ? 'f' : ''}></span>`)}
      </div>
      <div class="err" role="alert">${this.error}</div>
      <div class="keys">
        ${['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => html`<button @click=${() => this.press(d)}>${d}</button>`)}
        <button class="sm" aria-label="Sudda" @click=${() => (this.value = this.value.slice(0, -1))}>Sudda</button>
        <button @click=${() => this.press('0')}>0</button>
        <button class="ok" @click=${this.submit}>OK</button>
      </div>
      <div class="foot">
        <span class="muted">Går även att godkänna i telefonen</span>
        <button class="btn2" @click=${this.cancel}>Tillbaka</button>
      </div>
    </div>`;
    return this.inline ? pad : html`<div class="scrim" @click=${(e: Event) => e.target === e.currentTarget && this.cancel()}>${pad}</div>`;
  }
}
customElements.define('ch-codepad', ChCodepad);
