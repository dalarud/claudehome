import { css, html } from 'lit';
import { deg } from '../data/format';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

const LEVELS: [number, string][] = [[0, 'Av'], [30, '30 %'], [70, '70 %'], [100, '100 %']];

/** 4 · Rum */
export class ChRum extends View {
  static properties = { ...View.properties, selected: { state: true } };
  selected = 'sovrum';

  static styles = [
    tokens,
    shared,
    css`
      .wrap { flex-grow: 1; display: flex; gap: 28px; min-height: 0; }
      .list { width: 300px; flex-shrink: 0; display: flex; flex-direction: column; gap: 4px; }
      .room {
        min-height: 64px; padding: 0 18px; border-radius: 16px; border: none; background: transparent;
        display: flex; justify-content: space-between; align-items: center; gap: 10px; text-align: left; color: var(--text); cursor: pointer;
      }
      .room[aria-current='true'] { background: var(--surface); }
      .room .n { font-size: 18px; }
      .room .s { font-size: 16px; color: var(--text2); }
      .room .s.warm { color: var(--accent-text); }
      main { flex-grow: 1; background: var(--surface); border-radius: 24px; padding: 26px 28px; display: flex; flex-direction: column; gap: 18px; min-width: 0; overflow: auto; }
      .card.machine { min-height: 76px; flex-shrink: 0; padding: 10px 20px; }
      .levels { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
      .levels .choice { min-height: 60px; border-radius: 14px; }
      .card { min-height: 84px; padding: 0 20px; border-radius: 18px; background: var(--surface2); display: flex; align-items: center; gap: 16px; }
      .card .info { flex-grow: 1; display: flex; flex-direction: column; gap: 4px; }
      .round { width: 52px; height: 52px; border-radius: 26px; border: 1px solid var(--line); background: transparent; color: var(--text); font-size: 24px; cursor: pointer; }
      .temp { min-width: 84px; text-align: center; display: flex; flex-direction: column; }
      .temp .v { font-size: 34px; font-weight: 300; }
      .machine { min-height: 76px; }
      .hint { display: flex; gap: 14px; align-items: center; border-top: 1px solid var(--divider); padding-top: 16px; }
      .hint .serif { flex-grow: 1; font-size: 20px; line-height: 1.4; }
    `,
  ];

  render() {
    const s = this.state;
    const room = s.rooms.find((r) => r.key === this.selected) ?? s.rooms[0];
    if (!room) return html`<div class="screen">${this.header('rum')}<p>Inga rum konfigurerade.</p></div>`;
    return html`<div class="screen">
      ${this.header('rum')}
      <div class="wrap">
        <div class="list">
          ${s.rooms.map(
            (r) => html`<button class="room" aria-current=${r.key === room.key ? 'true' : 'false'} @click=${() => (this.selected = r.key)}>
              <span class="n">${r.name}</span><span class="s ${r.warm ? 'warm' : ''}">${r.summary}</span>
            </button>`,
          )}
        </div>
        <main>
          <div style="display:flex;justify-content:space-between;align-items:baseline">
            <h1 style="font-size:32px">${room.name}</h1>
            <span style="font-size:16px" class="soft">${room.status}</span>
          </div>
          ${room.isMachines ? this.machines() : this.roomControls(room)}
          <div class="grow"></div>
          ${room.hint
            ? html`<div class="hint">${spark(20)}<span class="serif">${room.hint}</span><a class="btn2" href="#/dagboken">Varför?</a></div>`
            : null}
        </main>
      </div>
    </div>`;
  }

  private roomControls(room: (typeof this.state.rooms)[number]) {
    const a = this.actions;
    const target = room.target;
    return html`
      <div style="display:flex;flex-direction:column;gap:10px">
        <div style="display:flex;justify-content:space-between"><span class="label">Ljus</span><span class="muted">${room.lamps}</span></div>
        <div class="levels" role="group" aria-label="Ljusnivå">
          ${LEVELS.map(
            ([v, l]) => html`<button class="choice" aria-pressed=${room.level === v ? 'true' : 'false'}
              ?disabled=${room.lightIds.length === 0 && !this.state.demo} @click=${() => this.actions.setRoomLevel(room.key, v)}>${l}</button>`,
          )}
        </div>
      </div>
      <div class="card">
        <span class="info"><span class="label">Klimat</span><span style="font-size:17px">${room.climate}</span></span>
        ${target !== null
          ? html`
              <button class="round" aria-label="Sänk önskad temperatur" @click=${() => a.setRoomTarget(room.key, target - 1)}>−</button>
              <span class="temp"><span class="v ${room.warm ? 'warm' : ''}">${deg(room.temp)}</span><span class="muted">önskat ${target}°</span></span>
              <button class="round" aria-label="Höj önskad temperatur" @click=${() => a.setRoomTarget(room.key, target + 1)}>+</button>`
          : html`<span class="temp"><span class="v ${room.warm ? 'warm' : ''}">${deg(room.temp)}</span></span>`}
      </div>
      <div class="card">
        <span class="info"><span class="label">Musik och tv</span><span style="font-size:17px">${room.media}</span></span>
        ${room.hasMedia ? html`<button class="btn2" @click=${() => a.toggleMedia(room.key)}>${room.playing ? 'Pausa' : 'Spela'}</button>` : null}
      </div>`;
  }

  private machines() {
    const a = this.actions;
    return html`${this.state.machines.map(
      (m) => html`<div class="card machine">
        <span class="info"><span class="label">${m.name}</span><span style="font-size:18px" class=${m.warn ? 'warm' : ''}>${m.state}</span>
          ${m.controls?.length ? html`<span class="muted">${m.note}</span>` : null}</span>
        ${m.controls?.length && m.deviceId
          ? html`<span style="display:flex;gap:8px;flex-shrink:0">${m.controls.slice(0, 2).map((c) =>
              c.href
                ? html`<a class=${c.primary ? 'btn1' : 'btn2'} href=${c.href} @click=${() => void a.deviceControl?.(m.deviceId!, c.key)}>${c.label}</a>`
                : html`<button class=${c.primary ? 'btn1' : 'btn2'} @click=${() => void a.deviceControl?.(m.deviceId!, c.key)}>${c.label}</button>`)}</span>`
          : html`<span class="muted" style="text-align:right;max-width:260px">${m.note}</span>`}
      </div>`,
    )}
    ${this.state.devices ? html`<a class="btn2" href="#/maskiner" style="align-self:flex-start">Alla maskiner och föremål</a>` : null}`;
  }
}
customElements.define('ch-rum', ChRum);
