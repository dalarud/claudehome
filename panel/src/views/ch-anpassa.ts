import { css, html, nothing } from 'lit';
import { houseRooms } from '../data/house';
import {
  floorList, moveTile, resetLayout, saveLayout, setFloor, setTile, SURFACES, THEMES, TILE_HINT, TILE_LABEL, toggleFavorite,
  type Surface, type Theme,
} from '../data/layout';
import { kindIcon } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

const short = (name: string) => name.replace(/våning(en)?|plan(et)?/i, '').trim() || name;

/** Anpassa: familjen väljer vad Hem visar, var rummen ligger, favoriter och färger. Allt syns direkt. */
export class ChAnpassa extends View {
  static properties = { ...View.properties, confirmReset: { state: true } };
  confirmReset = false;

  static styles = [
    tokens,
    shared,
    css`
      .screen { gap: 18px; }
      .wrap { flex-grow: 1; display: grid; grid-template-columns: 1.05fr 1.15fr 0.9fr; gap: 16px; min-height: 0; }
      .col { background: var(--surface); border-radius: 22px; padding: 18px 20px; display: flex; flex-direction: column; gap: 4px; overflow: auto; min-height: 0; }
      .col > * { flex-shrink: 0; } /* rader får aldrig tryckas ihop; spalten rullar i stället */
      h2 { font-size: 21px; font-weight: 400; margin: 0 0 4px; }
      .sub { font-size: 15px; color: var(--text3); margin-bottom: 8px; line-height: 1.4; }
      .item { min-height: 60px; display: flex; align-items: center; gap: 10px; border-top: 1px solid var(--divider); }
      .item .t { flex-grow: 1; min-width: 0; display: flex; flex-direction: column; }
      .item .n { font-size: 17px; }
      .item .h { font-size: 14px; color: var(--text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .item.off .n { color: var(--text3); }
      .sw {
        width: 60px; height: 34px; border-radius: 17px; border: none; background: var(--surface2); position: relative; cursor: pointer; flex-shrink: 0;
        box-shadow: inset 0 0 0 1px var(--line);
      }
      .sw::after { content: ''; position: absolute; top: 4px; left: 4px; width: 26px; height: 26px; border-radius: 13px; background: var(--text3); transition: left 0.15s; }
      .sw[aria-checked='true'] { background: var(--accent); box-shadow: none; }
      .sw[aria-checked='true']::after { left: 30px; background: var(--bg); }
      .arrow {
        width: 48px; height: 48px; border-radius: 12px; border: 1px solid var(--line); background: transparent; color: var(--text2);
        font-size: 18px; cursor: pointer; flex-shrink: 0;
      }
      .arrow:disabled { opacity: 0.3; }
      .floors { display: flex; gap: 4px; flex-shrink: 0; }
      .floors button {
        min-height: 48px; padding: 0 10px; border-radius: 12px; border: 1px solid var(--line); background: transparent; color: var(--text2);
        font-size: 14px; cursor: pointer;
      }
      .floors button[aria-pressed='true'] { background: var(--text); color: var(--bg); border-color: var(--text); }
      .devs { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 0 10px 0; }
      .chip {
        min-height: 48px; padding: 0 12px 0 8px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text2);
        display: inline-flex; align-items: center; gap: 8px; font-size: 15px; cursor: pointer;
      }
      .chip[aria-pressed='true'] { border-color: var(--accent); color: var(--text); }
      .chip .star { color: var(--text3); font-size: 17px; }
      .chip[aria-pressed='true'] .star { color: var(--accent); }
      .swatches { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 14px; }
      .swatch {
        min-height: 64px; border-radius: 14px; border: 1px solid var(--line); background: transparent; color: var(--text);
        display: flex; align-items: center; gap: 10px; padding: 0 12px; font-size: 16px; cursor: pointer;
      }
      .swatch[aria-pressed='true'] { border: 2px solid var(--text); }
      .dot { width: 26px; height: 26px; border-radius: 13px; flex-shrink: 0; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.15); }
      .label { margin-top: 6px; margin-bottom: 6px; }
      .room-name { font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      /* Smal spalt: namnet på en rad, våningarna under, så att inget krockar. */
      .item.room { flex-wrap: wrap; padding: 10px 0 8px; row-gap: 8px; }
      .item.room .t { flex-basis: 100%; }
      .item.room .floors { flex-basis: 100%; }
      .item.room .floors button { flex: 1; }
    `,
  ];

  private hemCol() {
    const l = this.layout;
    return html`<section class="col" aria-label="Hem">
      <h2>Hem</h2>
      <span class="sub">Välj vilka rutor startsidan visar och i vilken ordning. Huset tar en stor plats; övriga en ruta var.</span>
      <div class="item ${l.showBrief ? '' : 'off'}">
        <span class="t"><span class="n">Claudes besked</span><span class="h">Raden överst med dagens besked</span></span>
        <button class="sw" role="switch" aria-checked=${l.showBrief ? 'true' : 'false'} aria-label="Visa Claudes besked" @click=${() => saveLayout({ showBrief: !l.showBrief })}></button>
      </div>
      ${l.tiles.map(
        (t, i) => html`<div class="item ${t.on ? '' : 'off'}">
          <span class="t"><span class="n">${TILE_LABEL[t.key]}</span><span class="h">${TILE_HINT[t.key]}</span></span>
          <button class="arrow" aria-label=${`Flytta ${TILE_LABEL[t.key]} upp`} ?disabled=${i === 0} @click=${() => moveTile(t.key, -1)}>↑</button>
          <button class="arrow" aria-label=${`Flytta ${TILE_LABEL[t.key]} ned`} ?disabled=${i === l.tiles.length - 1} @click=${() => moveTile(t.key, 1)}>↓</button>
          <button class="sw" role="switch" aria-checked=${t.on ? 'true' : 'false'} aria-label=${`Visa ${TILE_LABEL[t.key]}`} @click=${() => setTile(t.key, !t.on)}></button>
        </div>`,
      )}
    </section>`;
  }

  private roomsCol() {
    const floors = houseRooms(this.state, this.layout);
    const rooms = floors.flatMap((f) => f.rooms);
    const fav = new Set(this.layout.favorites);
    return html`<section class="col" aria-label="Rummen">
      <h2>Rummen och favoriter</h2>
      <span class="sub">Våning per rum och stjärna för Favoriter. Nya våningar och rum lägger du till i Hemmet.</span>
      ${rooms.length ? nothing : html`<span class="sub">Inga rum än.</span>`}
      ${rooms.map(
        (r) => html`<div class="item room">
            <span class="t"><span class="room-name">${r.name}</span></span>
            <span class="floors" role="group" aria-label=${`Våning för ${r.name}`}>
              ${floorList(this.layout).map((f) => html`<button aria-pressed=${r.floor === f.id ? 'true' : 'false'} @click=${() => setFloor(r.name, f.id)}>${short(f.name)}</button>`)}
            </span>
          </div>
          ${r.devices.length
            ? html`<div class="devs">${r.devices.map(
                (d) => html`<button class="chip" aria-pressed=${fav.has(d.id) ? 'true' : 'false'} aria-label=${`Favorit: ${d.name}`} @click=${() => toggleFavorite(d.id)}>
                  ${kindIcon(d.kind, 18)}${d.name}<span class="star">${fav.has(d.id) ? '★' : '☆'}</span></button>`,
              )}</div>`
            : nothing}`,
      )}
    </section>`;
  }

  private lookCol() {
    const l = this.layout;
    return html`<section class="col" aria-label="Utseende">
      <h2>Utseende</h2>
      <span class="label">Färgton</span>
      <div class="swatches">
        ${(Object.keys(THEMES) as Theme[]).map(
          (k) => html`<button class="swatch" aria-pressed=${l.theme === k ? 'true' : 'false'} @click=${() => saveLayout({ theme: k })}>
            <span class="dot" style="background:${THEMES[k].accent}"></span>${THEMES[k].label}</button>`,
        )}
      </div>
      <span class="label">Bakgrund</span>
      <div class="swatches" style="grid-template-columns:1fr">
        ${(Object.keys(SURFACES) as Surface[]).map(
          (k) => html`<button class="swatch" aria-pressed=${l.surface === k ? 'true' : 'false'} @click=${() => saveLayout({ surface: k })}>
            <span class="dot" style="background:${SURFACES[k].surface};box-shadow:inset 0 0 0 6px ${SURFACES[k].bg}"></span>${SURFACES[k].label}</button>`,
        )}
      </div>
      <span class="sub">Claudes knapp behåller sin färg. Ändringarna sparas på den här plattan.</span>
      <div class="grow"></div>
      ${this.confirmReset
        ? html`<button class="btn2" style="border-color:#6a3b2c;color:var(--accent-text)" @click=${() => { resetLayout(); this.confirmReset = false; }}>Ja, återställ allt</button>`
        : html`<button class="btn2" @click=${() => (this.confirmReset = true)}>Återställ upplägget</button>`}
      <a class="btn1" href="#/hem" style="margin-top:8px">Klar</a>
    </section>`;
  }

  render() {
    return html`<div class="screen">
      ${this.header('hem')}
      <div class="wrap">${this.hemCol()}${this.roomsCol()}${this.lookCol()}</div>
    </div>`;
  }
}
customElements.define('ch-anpassa', ChAnpassa);
