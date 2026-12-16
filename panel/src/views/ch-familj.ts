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
  static properties = { ...View.properties, shopDraft: { state: true }, evOpen: { state: true }, evDay: { state: true }, evTime: { state: true }, evTitle: { state: true } };
  shopDraft = '';
  evOpen = false;
  evDay: 'today' | 'tomorrow' = 'today';
  evTime = '';
  evTitle = '';

  private addShop(e: Event) {
    e.preventDefault();
    if (!this.shopDraft.trim()) return;
    this.actions.addShop?.(this.shopDraft);
    this.shopDraft = '';
  }

  private addEvent(e: Event) {
    e.preventDefault();
    if (!this.evTitle.trim()) return;
    const d = new Date(this.state.now);
    if (this.evDay === 'tomorrow') d.setDate(d.getDate() + 1);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    this.actions.addEvent?.(date, this.evTime, this.evTitle);
    this.evTitle = '';
    this.evTime = '';
    this.evOpen = false;
  }

  private events(list: { time: string; title: string; id?: string }[]) {
    if (!list.length) return html`<div class="row ev"><span></span><span class="muted">Inget inbokat</span></div>`;
    const rm = this.actions.removeEvent;
    return list.map(
      (e) => html`<div class="row ev"><span>${e.time}</span><span style="flex-grow:1">${e.title}</span>
        ${rm && e.id ? html`<button class="x" aria-label="Ta bort ${e.title}" @click=${() => rm(e.id!)}>×</button>` : null}</div>`,
    );
  }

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
      .x { width: 44px; height: 44px; border: none; background: transparent; color: var(--text3); font-size: 22px; cursor: pointer; flex-shrink: 0; }
      .list { display: flex; flex-direction: column; overflow: auto; min-height: 0; flex-shrink: 1; }
      form.add { display: flex; gap: 8px; }
      form.add input {
        flex-grow: 1; min-width: 0; min-height: 52px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface2);
        color: var(--text); font: inherit; font-size: 17px; padding: 0 14px; outline: none;
      }
      form.add input:focus { border-color: var(--accent); }
      form.add input[type='time'] { flex-grow: 0; width: 120px; }
      .presets { display: flex; gap: 6px; }
      .presets button { flex: 1; min-height: 48px; border-radius: 14px; border: 1px solid var(--line); background: transparent; color: var(--text); font-size: 16px; cursor: pointer; }
      .seg { display: flex; gap: 6px; }
      .seg .choice { flex: 1; min-height: 48px; font-size: 16px; cursor: pointer; }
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
          ${this.events(c.today)}
          <span class="label" style="margin-top:14px">I morgon</span>
          ${this.events(c.tomorrow)}
          <div class="grow"></div>
          ${a.addEvent
            ? this.evOpen
              ? html`<div class="seg">
                    <button class="choice" aria-pressed=${this.evDay === 'today' ? 'true' : 'false'} @click=${() => (this.evDay = 'today')}>I dag</button>
                    <button class="choice" aria-pressed=${this.evDay === 'tomorrow' ? 'true' : 'false'} @click=${() => (this.evDay = 'tomorrow')}>I morgon</button>
                  </div>
                  <form class="add" @submit=${this.addEvent}>
                    <input type="time" aria-label="Tid" .value=${this.evTime} @input=${(e: InputEvent) => (this.evTime = (e.target as HTMLInputElement).value)} />
                    <input placeholder="Vad händer?" aria-label="Händelse" .value=${this.evTitle} @input=${(e: InputEvent) => (this.evTitle = (e.target as HTMLInputElement).value)} />
                    <button class="btn1" type="submit">Lägg in</button>
                  </form>`
              : html`<button class="btn2" @click=${() => (this.evOpen = true)}>+ Ny händelse</button>`
            : null}
          ${c.note
            ? html`<div class="claude-line" style="border-top:1px solid var(--divider);padding-top:16px">${spark(18)}<span class="serif" style="font-size:19px">${c.note}</span></div>`
            : null}
        </section>

        <section class="tile" style="gap:12px">
          <h1 style="margin-bottom:2px">Köket</h1>
          ${s.timers.map(
            (t) => html`<div class="timer">
              <span style="display:flex;flex-direction:column;gap:2px"><span class="label">${t.name}</span><span class="v">${mmss(t.remaining)}</span></span>
              ${t.remaining <= 0 && a.removeTimer
                ? html`<button class="btn2" @click=${() => a.removeTimer!(t.id)}>Klar</button>`
                : html`<span style="display:flex;gap:6px">
                    <button class="btn2" @click=${() => a.toggleTimer(t.id)}>${t.paused ? 'Fortsätt' : 'Pausa'}</button>
                    ${a.removeTimer ? html`<button class="x" aria-label="Ta bort ${t.name}" @click=${() => a.removeTimer!(t.id)}>×</button>` : null}
                  </span>`}
            </div>`,
          )}
          ${a.addTimer
            ? html`<span class="label" style="margin-top:4px">Ny timer, minuter</span>
                <div class="presets">${[3, 5, 10, 15, 30].map((m) => html`<button aria-label="${m} minuter" @click=${() => a.addTimer!(`${m} min`, m * 60)}>${m}</button>`)}</div>`
            : null}
          ${s.timers.length === 0 ? html`<span class="muted">Inga timers igång</span>` : null}
          <div class="grow"></div>
          <a class="cook" href="#/samtal">
            ${spark(22)}
            <span style="display:flex;flex-direction:column;gap:3px"><span style="font-size:18px">Laga mat med Claude</span><span class="muted">Ett steg i taget, timers startar själva</span></span>
          </a>
        </section>

        <section class="tile" style="gap:2px">
          <h1>Inköpslistan</h1>
          <div class="list">
            ${s.shopping.map(
              (i) => html`<button class="item" role="checkbox" aria-checked=${i.done ? 'true' : 'false'} @click=${() => a.toggleShop(i.id)}>
                <span class="box"></span>${i.name}
              </button>`,
            )}
            ${!s.shopping.length ? html`<span class="muted" style="padding:12px 2px">Listan är tom</span>` : null}
          </div>
          <div class="grow"></div>
          ${a.addShop
            ? html`<form class="add" @submit=${this.addShop}>
                  <input placeholder="Lägg till …" aria-label="Lägg till på inköpslistan" enterkeyhint="done" .value=${this.shopDraft}
                    @input=${(e: InputEvent) => (this.shopDraft = (e.target as HTMLInputElement).value)} />
                  <button class="btn1" type="submit">Lägg till</button>
                </form>
                ${s.shopping.some((i) => i.done) && a.clearDoneShop
                  ? html`<button class="btn2" style="margin-top:8px" @click=${() => a.clearDoneShop!()}>Rensa avbockade</button>`
                  : html`<span class="muted" style="margin-top:8px">Sparas på den här enheten</span>`}`
            : html`<span class="muted">Synkas till allas mobiler</span>`}
        </section>
      </div>

      <div class="quick">
        ${QUICK.map((q) => html`<button @click=${() => { a.ask(q.label); location.hash = '#/samtal'; }}><span style="font-size:18px">${q.label}</span><span class="muted">${q.hint}</span></button>`)}
      </div>
    </div>`;
  }
}
customElements.define('ch-familj', ChFamilj);
