import { css, html } from 'lit';
import { clock, deg, longDate } from '../data/format';
import { spark } from '../icons';
import { tokens } from '../styles';
import { View } from './base';

export function isNight(d: Date): boolean {
  const h = d.getHours();
  return h >= 22 || h < 6;
}

/** Kort rad från Claude i viloläget. Lugn, ingen detalj. */
export function restLine(cold: string[], night: boolean): string {
  if (cold.length === 0) return night ? 'Allt är lugnt i huset.' : 'Allt är lugnt. Tryck för att väcka skärmen.';
  const where = cold.length === 1 ? cold[0].toLowerCase() : `${cold.slice(0, -1).join(', ').toLowerCase()} och ${cold[cold.length - 1].toLowerCase()}`;
  return `Det har blivit kallt i ${where}. Jag berättar mer när ni vaknat.`;
}

/** 2 · Vila – skärmsläckaren. Ett tryck var som helst väcker. */
export class ChVila extends View {
  static styles = [
    tokens,
    css`
      a {
        width: 1280px; height: 800px; box-sizing: border-box; position: relative; overflow: hidden; background: #141312;
        padding: 64px 96px; display: flex; flex-direction: column; justify-content: flex-end; gap: 28px; text-decoration: none;
      }
      .date { font-size: 18px; }
      .clock { font-weight: 200; font-size: 180px; line-height: 0.9; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
      .say { display: flex; align-items: flex-start; gap: 16px; max-width: 760px; }
      .say span { font-family: var(--serif); font-size: 28px; line-height: 1.4; }
      .mic { position: absolute; top: 40px; right: 96px; display: flex; align-items: center; gap: 8px; font-size: 16px; color: var(--text3); }
      .mic i { width: 8px; height: 8px; border-radius: 4px; background: #8e897f; }
    `,
  ];

  render() {
    const s = this.state;
    const night = isNight(s.now);
    const dim = night ? '#8E6A5C' : '#B7B2A6';
    const clockColor = night ? '#B5745C' : '#F3EFE6';
    const cold = s.rooms.filter((r) => r.warm && !r.isMachines).map((r) => r.name);
    return html`<a href="#/hem" aria-label="Väck skärmen">
      <div class="date" style="color:${dim}">${longDate(s.now)} · ${deg(s.outdoor)} ute</div>
      <div class="clock" style="color:${clockColor}">${clock(s.now)}</div>
      <div class="say">
        <span style="margin-top:8px">${spark(22)}</span>
        <span style="color:${dim}">${restLine(cold, night)}</span>
      </div>
      <div class="mic"><i></i>Mikrofonen lyssnar bara efter ”Hej Claude”</div>
    </a>`;
  }
}
customElements.define('ch-vila', ChVila);
