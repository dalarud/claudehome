import { LitElement, css, html, nothing } from 'lit';
import { tokens } from '../styles';

export type VemPerson = { id: string; name: string; color: string };

/**
 * Vilka i familjen något gäller: en knapp per familjemedlem, flera kan väljas.
 * Inget valt betyder hela familjen. Skickar "change" med detail = valda id.
 */
export class ChVem extends LitElement {
  static properties = { people: { attribute: false }, value: { attribute: false }, ny: { type: Boolean } };
  people: VemPerson[] = [];
  value: string[] = [];
  /** Visa "+ Familjemedlem", som skickar "ny". */
  ny = false;

  static styles = [
    tokens,
    css`
      :host { display: flex; flex-wrap: wrap; gap: 8px; }
      button {
        min-height: 48px; padding: 0 16px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text2);
        font: inherit; font-size: 16px; display: inline-flex; align-items: center; gap: 8px; cursor: pointer;
      }
      button[aria-pressed='true'] { color: var(--text); background: var(--surface2); border-color: var(--accent); }
      .dot { width: 12px; height: 12px; border-radius: 6px; flex-shrink: 0; }
      button[aria-pressed='false'] .dot { opacity: 0.55; }
      .alla { color: var(--text3); }
    `,
  ];

  private toggle(id: string) {
    const v = this.value.includes(id) ? this.value.filter((x) => x !== id) : [...this.value, id];
    this.dispatchEvent(new CustomEvent('change', { detail: v }));
  }

  render() {
    return html`${this.people.map(
      (p) => html`<button type="button" aria-pressed=${this.value.includes(p.id) ? 'true' : 'false'} @click=${() => this.toggle(p.id)}><span class="dot" style="background:${p.color}"></span>${p.name}</button>`,
    )}
    ${this.people.length && this.value.length
      ? html`<button type="button" class="alla" aria-pressed="false" @click=${() => this.dispatchEvent(new CustomEvent('change', { detail: [] }))}>Hela familjen</button>`
      : nothing}
    ${this.ny ? html`<button type="button" class="alla" aria-pressed="false" @click=${() => this.dispatchEvent(new CustomEvent('ny'))}>+ Familjemedlem</button>` : nothing}`;
  }
}
customElements.define('ch-vem', ChVem);
