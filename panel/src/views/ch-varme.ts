import { css, html } from 'lit';
import { monthName, num } from '../data/format';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

const CODE_COLOR: Record<string, string> = { n: '#4A4743', p: '#D97757', s: '#7E9CC4', v: '#E8D9B0' };

export function barColor(p: number): string {
  return p >= 200 ? '#E8946A' : p < 80 ? '#7FA08A' : '#6E6A62';
}

/** Dyraste sammanhängande timmen, t.ex. "dyrast 18–19". */
export function priciest(prices: (number | null)[]): string {
  let best = -1;
  let bi = -1;
  prices.forEach((p, i) => {
    if (p !== null && p > best) {
      best = p;
      bi = i;
    }
  });
  return bi < 0 ? '' : `dyrast ${bi}–${bi + 1}`;
}

/** 11 · Värme och elpris */
export class ChVarme extends View {
  static styles = [
    tokens,
    shared,
    css`
      .wrap { flex-grow: 1; display: flex; gap: 28px; min-height: 0; }
      main { flex-grow: 1; display: flex; flex-direction: column; gap: 14px; min-width: 0; }
      aside { width: 380px; flex-shrink: 0; display: flex; flex-direction: column; gap: 18px; }
      .plan p { font-size: 22px; line-height: 1.42; }
      .bars { height: 130px; display: grid; grid-template-columns: repeat(24, minmax(0, 1fr)); gap: 4px; align-items: end; margin-top: 6px; }
      .bars div { border-radius: 4px 4px 0 0; outline-offset: 2px; }
      .axis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); font-size: 14px; color: var(--text3); }
      .cells { display: grid; grid-template-columns: repeat(24, minmax(0, 1fr)); gap: 4px; margin-top: 4px; }
      .cells div { height: 22px; border-radius: 4px; }
      .legend { display: flex; gap: 20px; flex-wrap: wrap; font-size: 15px; color: var(--text2); margin-top: 4px; }
      .legend span { display: flex; align-items: center; gap: 8px; }
      .legend i { width: 14px; height: 14px; border-radius: 3px; display: inline-block; }
      .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
      .stats .tile { padding: 16px 20px; gap: 2px; }
      .stats .v { font-size: 28px; font-weight: 300; }
      .mode { min-height: 64px; padding: 0 18px; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 2px; text-align: left; }
      .mode .t { font-size: 18px; font-weight: 500; }
      .mode .sub { font-size: 15px; }
      .rr { min-height: 60px; display: flex; align-items: center; justify-content: space-between; gap: 12px; border-top: 1px solid var(--divider); }
      .rr .v { font-size: 22px; font-weight: 300; }
      .status { font-size: 15px; color: var(--text3); margin-left: auto; align-self: center; }
    `,
  ];

  render() {
    const s = this.state;
    const a = this.actions;
    const h = s.heat;
    const prices = h.prices.slice(0, 24);
    const max = Math.max(1, ...prices.map((p) => p ?? 0));
    const nowPrice = prices[h.nowHour];
    const codes = h.codes.padEnd(24, 'n').slice(0, 24);
    const approveLabel = h.approved || h.status === 'aktiv' ? 'Planen gäller i dag' : 'Kör den här planen';
    return html`<div class="screen">
      ${this.header('varme')}
      <div class="wrap">
        <main>
          <section class="tile plan" aria-label="Claudes plan för i dag" style="gap:14px">
            <div class="claude-line">${spark(24)}<p class="serif">${h.text}</p></div>
            <div style="display:flex;gap:10px;padding-left:38px">
              <button class="btn1" ?disabled=${h.approved || h.status === 'aktiv' || h.status === 'av'} @click=${() => a.approvePlan()}>${approveLabel}</button>
              <a class="btn2" href="#/dagboken">Hur räknar du?</a>
              <span class="status">${statusText(h.status, h.shadow)}</span>
            </div>
          </section>

          <section class="tile" aria-label="Elpris och värmeplan i dag" style="gap:8px">
            <div style="display:flex;justify-content:space-between;align-items:baseline">
              <span class="label">Elpris i dag, öre/kWh</span>
              <span style="font-size:15px" class="soft">Nu ${nowPrice ?? '–'} öre · ${priciest(prices)}</span>
            </div>
            <div class="bars">
              ${prices.map(
                (p, i) => html`<div style="height:${Math.max(4, Math.round(((p ?? 0) / max) * 130))}px;background:${p === null ? '#34322F' : barColor(p)};outline:${i === h.nowHour ? '2px solid #F3EFE6' : 'none'}"></div>`,
              )}
            </div>
            <div class="axis"><span>00</span><span>06</span><span>12</span><span>18</span></div>
            <div class="cells" role="img" aria-label=${h.aria}>
              ${[...codes].map((c) => html`<div style="background:${CODE_COLOR[c] ?? CODE_COLOR.n}"></div>`)}
            </div>
            <div class="legend">
              <span><i style="background:#D97757"></i>Förvärmer</span>
              <span><i style="background:#7E9CC4"></i>Sparar</span>
              <span><i style="background:#E8D9B0"></i>Varmvatten</span>
              <span><i style="background:#4A4743"></i>Vanlig drift</span>
              <span style="margin-left:auto">Vardagsrum lägst ${h.low}</span>
            </div>
          </section>

          <div class="stats">
            <div class="tile"><span class="label">Kostnad i dag</span><span class="v">${kr(h.cost)}</span></div>
            <div class="tile"><span class="label">Utan smart styrning</span><span class="v soft">${kr(h.baseline)}</span></div>
            <div class="tile"><span class="label">Sparat i ${monthName(s.now)}</span><span class="v" style="color:var(--ok)">${kr(h.savedMonth)}</span></div>
          </div>
        </main>

        <aside>
          <section style="display:flex;flex-direction:column;gap:8px">
            <span class="label" style="margin-bottom:2px">Hur mycket får det svalna?</span>
            ${h.modes.map(
              (m) => html`<button class="choice mode" aria-pressed=${m.key === h.mode ? 'true' : 'false'} @click=${() => a.setHeatMode(m.key)}>
                <span class="t">${m.label}</span><span class="sub">${m.hint}</span>
              </button>`,
            )}
          </section>
          <section style="display:flex;flex-direction:column">
            <span class="label" style="margin-bottom:8px">Rum och gränser</span>
            ${h.rooms.map(
              (r) => html`<div class="rr">
                <span style="display:flex;flex-direction:column;gap:2px"><span style="font-size:17px">${r.name}</span><span class="muted">${r.rule}</span></span>
                <span class="v ${r.warm ? 'warm' : ''}">${r.now}</span>
              </div>`,
            )}
          </section>
          <div class="grow"></div>
          ${h.note
            ? html`<div class="claude-line" style="border-top:1px solid var(--divider);padding-top:14px">${spark(18)}<span class="serif" style="font-size:18px">${h.note}</span></div>`
            : null}
        </aside>
      </div>
    </div>`;
  }
}

function kr(v: number | null) {
  return v === null ? '–' : `${num(v, 0)} kr`;
}

function statusText(status: string, shadow: boolean) {
  if (status === 'av') return 'Styrningen är av';
  if (status === 'ångrad') return 'Ångrad, vanlig drift en stund';
  if (status === 'väntar') return 'Väntar på ert ja';
  if (shadow) return 'Skuggläge: pumpen ändras inte';
  return '';
}

customElements.define('ch-varme', ChVarme);
