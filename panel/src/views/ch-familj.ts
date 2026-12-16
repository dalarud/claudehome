import { css, html } from 'lit';
import { mmss } from '../data/format';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

const QUICK = [
  { label: 'Utrop', hint: 'Till alla rum eller ett' },
  { label: 'Röstlapp', hint: 'Till den som kommer hem' },
  { label: 'Ring', hint: 'Röstsamtal' },
  { label: 'Hitta mobilen', hint: 'Ringer även på ljudlöst' },
];

/** 5 · Familjen */
export class ChFamilj extends View {
  static styles = [
    tokens,
    shared,
    css`
      .cols { flex-grow: 1; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; min-height: 0; }
      h1 { font-size: 26px; margin: 0 0 10px; }
      .ev { justify-content: flex-start; gap: 16px; }
      .ev span:first-child { width: 56px; color: var(--text2); }
      .timer { min-height: 84px; padding: 0 18px; border-radius: 18px; background: var(--surface2); display: flex; align-items: center; justify-content: space-between; }
      .timer .v { font-size: 34px; font-weight: 300; font-variant-numeric: tabular-nums; }
      .cook { min-height: 84px; padding: 0 18px; border-radius: 18px; border: 1px solid var(--line); display: flex; align-items: center; gap: 14px; }
      .item {
        min-height: 54px; padding: 0 2px; border: none; border-top: 1px solid var(--divider); background: transparent;
        display: flex; gap: 14px; align-items: center; text-align: left; font-size: 17px; color: var(--text); cursor: pointer;
      }
      .item[aria-checked='true'] { color: var(--text3); text-decoration: line-through; }
      .box { width: 24px; height: 24px; border-radius: 7px; border: 2px solid var(--accent); flex-shrink: 0; }
      .item[aria-checked='true'] .box { background: var(--accent-deep); }
      .quick { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
      .quick button {
        min-height: 72px; padding: 0 20px; border-radius: 18px; border: 1px solid var(--line); background: transparent; color: var(--text);
        display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 3px; text-align: left; cursor: pointer;
      }
    `,
  ];

  render() {
    const s = this.state;
    const a = this.actions;
    const c = s.calendar;
    return html`<div class="screen">
      ${this.header('familjen')}
      <div class="cols">
        <section class="tile" style="gap:4px">
          <h1>Kalendern</h1>
          <span class="label" style="margin-top:4px">I dag</span>
          ${c.today.length ? c.today.map((e) => html`<div class="row ev"><span>${e.time}</span><span>${e.title}</span></div>`) : html`<div class="row ev"><span></span><span class="muted">Inget inbokat</span></div>`}
          <span class="label" style="margin-top:14px">I morgon</span>
          ${c.tomorrow.length ? c.tomorrow.map((e) => html`<div class="row ev"><span>${e.time}</span><span>${e.title}</span></div>`) : html`<div class="row ev"><span></span><span class="muted">Inget inbokat</span></div>`}
          <div class="grow"></div>
          ${c.note
            ? html`<div class="claude-line" style="border-top:1px solid var(--divider);padding-top:16px">${spark(18)}<span class="serif" style="font-size:19px">${c.note}</span></div>`
            : null}
        </section>

        <section class="tile" style="gap:12px">
          <h1 style="margin-bottom:2px">Köket</h1>
          ${s.timers.map(
            (t) => html`<div class="timer">
              <span style="display:flex;flex-direction:column;gap:2px"><span class="label">${t.name}</span><span class="v">${mmss(t.remaining)}</span></span>
              <button class="btn2" @click=${() => a.toggleTimer(t.id)}>${t.paused ? 'Fortsätt' : 'Pausa'}</button>
            </div>`,
          )}
          ${s.timers.length === 0 ? html`<span class="muted">Inga timers igång</span>` : null}
          <div class="grow"></div>
          <a class="cook" href="#/samtal">
            ${spark(22)}
            <span style="display:flex;flex-direction:column;gap:3px"><span style="font-size:18px">Laga mat med Claude</span><span class="muted">Ett steg i taget, timers startar själva</span></span>
          </a>
        </section>

        <section class="tile" style="gap:2px">
          <h1>Inköpslistan</h1>
          ${s.shopping.map(
            (i) => html`<button class="item" role="checkbox" aria-checked=${i.done ? 'true' : 'false'} @click=${() => a.toggleShop(i.id)}>
              <span class="box"></span>${i.name}
            </button>`,
          )}
          <div class="grow"></div>
          <span class="muted">Synkas till allas mobiler</span>
        </section>
      </div>

      <div class="quick">
        ${QUICK.map((q) => html`<button @click=${() => { a.ask(q.label); location.hash = '#/samtal'; }}><span style="font-size:18px">${q.label}</span><span class="muted">${q.hint}</span></button>`)}
      </div>
    </div>`;
  }
}
customElements.define('ch-familj', ChFamilj);
