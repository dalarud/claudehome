import { css, html, nothing } from 'lit';
import '../components/ch-codepad';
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
  if (cold.length === 0) return night ? 'Allt är lugnt i huset.' : 'Allt är lugnt.';
  const where = cold.length === 1 ? cold[0].toLowerCase() : `${cold.slice(0, -1).join(', ').toLowerCase()} och ${cold[cold.length - 1].toLowerCase()}`;
  return `Det har blivit kallt i ${where}. Jag berättar mer när ni vaknat.`;
}

const shield = html`<svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M12 3 5 6v5.5c0 4.3 3 8 7 9.5 4-1.5 7-5.2 7-9.5V6z"/><path d="m9 12 2 2 4-4"/></svg>`;

/**
 * 2 · Vila. Två ansikten:
 * - Klockan: tid, en rad från Claude. Ett tryck väcker. På natten dämpat.
 * - Larmcentralen: när det är larmat syns bara larmet. Bortalarmet kräver kod för att
 *   lämna vilan; nattlarmet går att väcka (familjen är hemma).
 */
export class ChVila extends View {
  static properties = { ...View.properties, coding: { state: true }, codeError: { state: true } };
  coding = false;
  codeError = '';

  static styles = [
    tokens,
    css`
      :host { display: block; }
      .wrap {
        width: 100%; height: 100%; box-sizing: border-box; position: relative; overflow: hidden; background: #121110;
        padding: 56px 72px; display: flex; flex-direction: column; justify-content: flex-end; gap: 24px; text-decoration: none; color: var(--text);
      }
      .date { font-size: 19px; }
      .clock { font-weight: 200; font-size: 168px; line-height: 0.9; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
      .say { display: flex; align-items: flex-start; gap: 14px; max-width: 760px; }
      .say span { font-family: var(--serif); font-size: 26px; line-height: 1.4; }
      /* Larmcentralen */
      .guard { justify-content: center; align-items: center; text-align: center; gap: 18px; cursor: pointer; }
      .guard .mode { font-size: 44px; font-weight: 300; }
      .guard .since { font-size: 18px; color: #8e897f; }
      .status { display: flex; gap: 28px; margin-top: 18px; font-size: 17px; color: #b7b2a6; }
      .status span { display: flex; align-items: center; gap: 8px; }
      .status i { width: 9px; height: 9px; border-radius: 5px; background: #6f6a62; display: inline-block; }
      .status i.on { background: #7fa98a; box-shadow: 0 0 0 4px rgba(127, 169, 138, 0.18); }
      .hint { position: absolute; bottom: 40px; left: 0; right: 0; font-size: 16px; color: #6f6a62; }
      .exit { font-size: 120px; font-weight: 200; font-variant-numeric: tabular-nums; line-height: 1; }
      .small { position: absolute; top: 36px; left: 72px; font-size: 22px; color: #8e897f; font-variant-numeric: tabular-nums; }
      .pad { width: 420px; }
      button.plain { background: none; border: none; color: #8e897f; font: inherit; font-size: 17px; min-height: 48px; cursor: pointer; }
    `,
  ];

  private async onCode(e: CustomEvent<string>) {
    const ok = await this.actions.setAlarm('disarmed', e.detail);
    if (ok) {
      this.coding = false;
      this.codeError = '';
      location.hash = '#/hem';
    } else this.codeError = 'Fel kod. Försök igen.';
  }

  private guard() {
    const s = this.state;
    const v = s.vakt;
    const away = s.alarm === 'armed_away' || s.alarm === 'arming';
    const since = v ? new Date(v.since) : s.now;
    if (this.coding)
      return html`<div class="wrap guard">
        <div class="pad"><ch-codepad inline .heading=${'Ange koden för att stänga av larmet.'} .error=${this.codeError}
          @code=${this.onCode} @cancel=${() => ((this.coding = false), (this.codeError = ''))}></ch-codepad></div>
      </div>`;
    if (s.alarm === 'arming' && v?.exitLeft !== null && v?.exitLeft !== undefined)
      return html`<div class="wrap guard" @click=${() => (this.coding = true)}>
        <div style="color:#b7b2a6">${shield}</div>
        <div class="mode">Bortalarmet slås på</div>
        <div class="exit">${v.exitLeft}</div>
        <div class="since">sekunder att gå ut. Kameran börjar vaka sedan.</div>
        <div class="hint">Tryck för att avbryta med koden</div>
      </div>`;
    const events = (v?.events ?? []).filter((e) => e.at >= (v?.since ?? 0));
    return html`<div class="wrap guard" @click=${() => (away ? (this.coding = true) : (location.hash = '#/hem'))}>
      <span class="small">${clock(s.now)}</span>
      <div style="color:#7fa98a">${shield}</div>
      <div class="mode">${away ? 'Bortalarmet är på' : 'Nattlarmet är på'}</div>
      <div class="since">sedan ${clock(since)}${since.toDateString() !== s.now.toDateString() ? ` ${longDate(since).toLowerCase()}` : ''}</div>
      <div class="status">
        ${v ? html`<span><i class=${v.camera && v.ok ? 'on' : ''}></i>${v.camera ? v.status : 'Kameran vakar inte'}</span>` : nothing}
        ${v?.available ? html`<span><i class=${v.phones.length ? 'on' : ''}></i>${v.phones.length ? `${v.phones.length === 1 ? 'En telefon' : v.phones.length + ' telefoner'} får notis` : 'Ingen telefon får notis'}</span>` : nothing}
        <span><i class=${events.length ? '' : 'on'}></i>${events.length ? `${events.length} ${events.length === 1 ? 'händelse' : 'händelser'}` : 'Inga händelser'}</span>
      </div>
      <div class="hint">${away ? 'Tryck för att stänga av med koden' : 'Tryck för att använda panelen'}</div>
    </div>`;
  }

  render() {
    const s = this.state;
    if (s.alarm !== 'disarmed' && s.alarm !== 'unknown' && s.alarm !== 'pending' && s.alarm !== 'triggered') return this.guard();
    const night = s.rest ? s.rest.night : isNight(s.now);
    const dim = night ? '#7d5e52' : '#a39e93';
    const clockColor = night ? '#9c6650' : '#f3efe6';
    const cold = s.rooms.filter((r) => r.warm && !r.isMachines).map((r) => r.name);
    return html`<a class="wrap" href="#/hem" aria-label="Väck skärmen" style=${night ? 'background:#0c0b0a' : ''}>
      <div class="date" style="color:${dim}">${longDate(s.now)}${s.outdoor !== null ? ` · ${deg(s.outdoor)} ute` : ''}</div>
      <div class="clock" style="color:${clockColor}">${clock(s.now)}</div>
      ${night
        ? nothing
        : html`<div class="say"><span style="margin-top:8px">${spark(22)}</span><span style="color:${dim}">${restLine(cold, night)}</span></div>`}
    </a>`;
  }
}
customElements.define('ch-vila', ChVila);
