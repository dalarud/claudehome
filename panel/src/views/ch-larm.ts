import { css, html } from 'lit';
import '../components/ch-codepad';
import { mmss } from '../data/format';
import type { AlarmEvent } from '../data/model';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

/** Visas från Trygghet ("Så hanterar Claude ett larm") när inget larm pågår. */
export const EXAMPLE: AlarmEvent = {
  title: 'Altandörren öppnades 02:14.',
  explanation:
    'Ingen har låst upp med kod eller telefon. Dörren var olåst när ni gick och la er, och rörelsesensorn i vardagsrummet har inte reagerat. Jag kan inte avgöra om det är någon i familjen. Därför har jag inte startat sirenen än.',
  facts: [
    { t: '22:41', text: 'Nattläge på. Altandörren stängd men olåst.', warn: false },
    { t: '02:14', text: 'Altandörren öppnades inifrån eller utifrån.', warn: true },
    { t: '02:14', text: 'Dörrklockan och entrén: ingen rörelse.', warn: false },
    { t: '02:15', text: 'Vardagsrummet: ingen rörelse än.', warn: false },
  ],
  countdown: 45,
};

/** 7 · När larmet går */
export class ChLarm extends View {
  static properties = { ...View.properties, coding: { state: true }, codeError: { state: true } };
  coding = false;
  codeError = '';

  static styles = [
    tokens,
    shared,
    css`
      .frame {
        width: 1280px; height: 800px; background: var(--bg); border: 3px solid var(--accent); border-radius: 28px;
        padding: 32px 56px 36px 72px; display: flex; flex-direction: column; gap: 26px;
      }
      header { display: flex; justify-content: space-between; align-items: center; }
      .tag { display: flex; align-items: center; gap: 12px; font-size: 15px; font-weight: 500; color: var(--accent-text); letter-spacing: 0.06em; }
      .tag i { width: 12px; height: 12px; border-radius: 6px; background: var(--accent); display: inline-block; }
      .wrap { flex-grow: 1; display: flex; gap: 56px; min-height: 0; }
      .left { flex-grow: 1; display: flex; flex-direction: column; gap: 22px; min-width: 0; }
      h1 { font-size: 44px; line-height: 1.15; }
      .why { font-size: 23px; line-height: 1.5; }
      .fact { min-height: 46px; display: flex; align-items: center; gap: 20px; border-top: 1px solid var(--divider); font-size: 16px; }
      .fact span:first-child { width: 64px; color: #8e897f; font-variant-numeric: tabular-nums; }
      aside { width: 400px; flex-shrink: 0; display: flex; flex-direction: column; gap: 10px; }
      .big {
        min-height: 72px; padding: 0 22px; border-radius: 16px; border: none; background: var(--text); color: var(--bg);
        display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 2px; cursor: pointer;
      }
      .opt { min-height: 64px; padding: 0 22px; border-radius: 16px; border: 1px solid var(--line); background: transparent; color: var(--text); font-size: 17px; text-align: left; cursor: pointer; }
      button:disabled { opacity: 0.45; cursor: default; }
      .sos { border-color: var(--accent); color: var(--accent-text); font-weight: 500; display: flex; align-items: center; }
    `,
  ];

  private async onCode(e: CustomEvent<string>) {
    const ok = await this.actions.setAlarm('disarmed', e.detail);
    if (ok) {
      this.coding = false;
      this.codeError = '';
      location.hash = '#/trygghet';
    } else this.codeError = 'Fel kod. Försök igen.';
  }

  render() {
    const s = this.state;
    const live = s.alarm === 'pending' || s.alarm === 'triggered';
    const ev = s.alarmEvent ?? EXAMPLE;
    const mode = s.alarm === 'armed_away' ? 'BORTALÄGE' : 'NATTLÄGE';
    return html`<div class="frame">
      <header>
        <div class="tag"><i></i>${live ? `LARM · ${mode}` : 'EXEMPEL · SÅ HANTERAR CLAUDE ETT LARM'}</div>
        <span style="font-size:15px;color:#B7B2A6">${this.coding ? 'Väntar på kod' : live ? (s.source === 'local' ? 'Övning · bara den här panelen' : 'Mobilerna har fått en notis') : html`<a href="#/trygghet" style="color:#B7B2A6">Tillbaka till Trygghet</a>`}</span>
      </header>
      <div class="wrap">
        <div class="left">
          <h1>${ev.title}</h1>
          <div class="claude-line">${spark(22)}<p class="serif why">${ev.explanation}</p></div>
          <div style="display:flex;flex-direction:column;margin-top:6px">
            ${ev.facts.map((f) => html`<div class="fact"><span>${f.t}</span><span style="color:${f.warn ? 'var(--accent-text)' : '#B7B2A6'}">${f.text}</span></div>`)}
          </div>
        </div>
        <aside>
          ${this.coding
            ? html`<ch-codepad inline .heading=${'Ange koden, eller godkänn i din telefon.'} .error=${this.codeError}
                @code=${this.onCode} @cancel=${() => ((this.coding = false), (this.codeError = ''))}></ch-codepad>`
            : html`
                ${ev.countdown !== null
                  ? html`<div class="serif" style="font-size:22px;margin-bottom:6px">${ev.countdown > 0 ? `Sirenen startar om ${mmss(ev.countdown).replace(/^0/, '')} om ingen svarar.` : 'Sirenen är igång.'}</div>`
                  : null}
                ${!live ? html`<div class="muted" style="margin-bottom:6px">Exempel. Knapparna fungerar bara när ett larm pågår.</div>` : null}
                <button class="big" ?disabled=${!live} @click=${() => (this.coding = true)}>
                  <span style="font-size:18px;font-weight:500">Det är vi, stäng av</span>
                  <span style="font-size:15px;color:#4A4743">Kräver kod eller telefon</span>
                </button>
                <button class="opt" ?disabled=${!live} @click=${() => this.actions.alarmAction('adults')}>Väck bara de vuxna</button>
                <button class="opt" ?disabled=${!live} @click=${() => this.actions.alarmAction('siren')}>Starta sirenen nu</button>
                <a class="opt sos" href="tel:112">Ring 112</a>
                <div class="grow"></div>
                <a href="#/dagboken" style="font-size:16px;color:var(--text3)">Larmet kan inte stängas av med rösten. Allt sparas i dagboken.</a>
              `}
        </aside>
      </div>
    </div>`;
  }
}
customElements.define('ch-larm', ChLarm);
