import { LitElement, css, html, nothing, svg } from 'lit';
import { deg } from '../data/format';
import type { HouseFloor, HouseRoom } from '../data/house';
import { kindIcon } from '../icons';
import { shared, tokens } from '../styles';

/**
 * Huset ritat som våningar och rum. Varje rum visar temperatur och små symboler
 * för det som står där; det som är igång lyser. Tryck på ett rum → "pick".
 */
export class ChHouse extends LitElement {
  static properties = {
    floors: { attribute: false },
    selected: {},
    small: { type: Boolean },
  };
  floors: HouseFloor[] = [];
  selected = '';
  small = false;

  static styles = [
    tokens,
    shared,
    css`
      :host { display: flex; flex-direction: column; min-height: 0; flex-grow: 1; }
      .roof { height: 34px; flex-shrink: 0; color: var(--line); }
      .roof svg { width: 100%; height: 100%; display: block; }
      .walls {
        flex-grow: 1; display: flex; flex-direction: column; gap: 6px; min-height: 0;
        border: 1.5px solid var(--line); border-top: none; border-radius: 0 0 14px 14px; padding: 6px;
      }
      .floor { flex: 1 1 0; display: flex; gap: 6px; min-height: 0; position: relative; }
      .floor.has { flex-grow: 1.7; }
      .floor + .floor { border-top: 1px dashed var(--divider); padding-top: 6px; }
      .ute { flex-shrink: 0; display: flex; gap: 6px; margin-top: 8px; padding-top: 8px; border-top: 2px solid var(--line); }
      .room {
        flex: 1 1 0; min-width: 0; border-radius: 12px; background: var(--surface2); border: 1px solid transparent;
        padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; cursor: pointer; text-align: left;
        color: var(--text); font: inherit; overflow: hidden;
      }
      .room.on { border-color: rgba(143, 209, 168, 0.45); }
      .room[aria-pressed='true'] { border-color: var(--text2); }
      .ute .room { background: transparent; border: 1px dashed var(--line); }
      .ute .room.on { border-color: rgba(143, 209, 168, 0.6); }
      .top { display: flex; flex-direction: column; gap: 0; min-width: 0; }
      .name { font-size: 15px; line-height: 1.2; color: var(--text2); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: break-word; -webkit-hyphens: auto; hyphens: auto; }
      .temp { font-size: 20px; font-weight: 300; font-variant-numeric: tabular-nums; white-space: nowrap; }
      .temp small { font-size: 12px; color: var(--text3); margin-left: 2px; }
      .icons { display: flex; gap: 5px; flex-wrap: wrap; margin-top: auto; }
      .i {
        width: 30px; height: 30px; border-radius: 15px; display: inline-flex; align-items: center; justify-content: center;
        background: var(--surface); color: var(--text3);
      }
      .ute .i { background: var(--surface2); }
      .i.on { background: rgba(143, 209, 168, 0.18); color: var(--ok); box-shadow: 0 0 10px rgba(143, 209, 168, 0.25); }
      .i.warn { color: var(--accent-text); }
      .lbl { writing-mode: vertical-rl; transform: rotate(180deg); font-size: 12px; color: var(--text3); text-align: center; flex-shrink: 0; width: 16px; white-space: nowrap; overflow: hidden; }
      :host([small]) .temp { font-size: 17px; }
    `,
  ];

  private pick(r: HouseRoom) {
    this.dispatchEvent(new CustomEvent('pick', { detail: r.name, bubbles: true, composed: true }));
  }

  private room(r: HouseRoom) {
    const shown = r.devices.slice(0, this.small ? 4 : 6);
    return html`<button class="room ${r.active ? 'on' : ''}" aria-pressed=${this.selected === r.name ? 'true' : 'false'}
      aria-label=${`${r.name}${r.temp !== null ? ', ' + deg(r.temp) : ''}${r.active ? `, ${r.active} igång` : ''}`}
      style="flex-grow:${Math.max(1, Math.min(3, r.devices.length))}" @click=${() => this.pick(r)}>
      <span class="top"><span class="name">${r.name}</span>${r.temp !== null ? html`<span class="temp">${deg(r.temp)}${r.estimated ? html`<small>ber.</small>` : nothing}</span>` : nothing}</span>
      ${shown.length
        ? html`<span class="icons">${shown.map((d) => html`<span class="i ${d.active ? 'on' : d.warn ? 'warn' : ''}" title=${`${d.name}: ${d.state}`}>${kindIcon(d.kind, 18)}</span>`)}${r.devices.length > shown.length ? html`<span class="i">+${r.devices.length - shown.length}</span>` : nothing}</span>`
        : nothing}
    </button>`;
  }

  render() {
    const inside = this.floors.filter((f) => f.floor !== 'ute');
    const out = this.floors.find((f) => f.floor === 'ute');
    return html`
      <div class="roof">${svg`<svg viewBox="0 0 400 34" preserveAspectRatio="none"><path d="M1 33 L200 2 L399 33" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`}</div>
      <div class="walls">
        ${inside.map((f) => html`<div class="floor ${f.rooms.some((r) => r.devices.length) ? 'has' : ''}" aria-label=${f.name}>${inside.length > 1 ? html`<span class="lbl" aria-hidden="true">${f.name}</span>` : nothing}${f.rooms.map((r) => this.room(r))}</div>`)}
      </div>
      ${out ? html`<div class="ute" aria-label="Ute">${inside.length > 1 ? html`<span class="lbl" aria-hidden="true">Ute</span>` : nothing}${out.rooms.map((r) => this.room(r))}</div>` : nothing}
    `;
  }
}
customElements.define('ch-house', ChHouse);
