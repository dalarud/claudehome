import { css, html } from 'lit';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

/** 3 · Hem */
export class ChHem extends View {
  static styles = [
    tokens,
    shared,
    css`
      .brief { background: var(--surface); border-radius: 24px; padding: 22px 24px; display: flex; align-items: center; gap: 20px; }
      .brief p { flex-grow: 1; font-size: 24px; line-height: 1.4; }
      .brief .actions { display: flex; gap: 8px; flex-shrink: 0; }
      .scenes { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
      .scenes .choice { min-height: 64px; }
      .grid { flex-grow: 1; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; min-height: 0; }
      .big { font-size: 56px; font-weight: 300; line-height: 1.15; }
      .light {
        min-height: 56px; padding: 0 16px; border-radius: 14px; border: none; background: var(--surface2); color: var(--text);
        display: flex; justify-content: space-between; align-items: center; font-size: 17px; cursor: pointer;
      }
      .light[aria-pressed='true'] { background: var(--text); color: var(--bg); }
      .light span:last-child { font-size: 15px; }
      .now { min-height: 58px; display: flex; flex-direction: column; justify-content: center; gap: 2px; border-top: 1px solid var(--divider); }
      .now .top { display: flex; justify-content: space-between; font-size: 17px; }
      .alarm { font-size: 28px; font-weight: 300; margin: 6px 0 4px; }
    `,
  ];

  render() {
    const s = this.state;
    const a = this.actions;
    const lit = s.homeLights.filter((l) => l.on).length;
    const asking = !!s.brief.proposal && !s.brief.answered;
    return html`<div class="screen">
      ${this.header('hem')}
      <section class="brief" aria-label="Claude">
        ${spark(28)}
        <p class="serif">${s.brief.text}</p>
        ${asking
          ? html`<div class="actions">
              <button class="btn1" @click=${() => a.answerBrief(true)}>Ja, gör det</button>
              <a class="btn2" href="#/dagboken">Varför?</a>
            </div>`
          : null}
      </section>

      <div class="scenes" role="group" aria-label="Lägen för hela huset">
        ${s.scenes.map(
          (name) => html`<button class="choice" aria-pressed=${s.scene === name ? 'true' : 'false'}
            @click=${() => a.pickScene(name)}>${name}</button>`,
        )}
      </div>

      <div class="grid">
        <a href="#/varme" class="tile" style="gap:4px">
          <span class="label">Värme · styrs efter elpriset</span>
          <span class="big">${s.homeHeat.main}</span>
          <span style="font-size:16px" class="soft">${s.homeHeat.mainLabel}</span>
          <div class="grow"></div>
          ${s.homeHeat.rows.map(
            (r) => html`<div class="row"><span>${r.name}</span><span class=${r.warm ? 'warm' : 'soft'}>${r.value}</span></div>`,
          )}
        </a>

        <div class="tile" style="gap:8px">
          <div style="display:flex;justify-content:space-between">
            <span class="label">Ljus</span><span class="muted">${lit === 0 ? 'Allt släckt' : `${lit} tända`}</span>
          </div>
          ${s.homeLights.map(
            (l) => html`<button class="light" aria-pressed=${l.on ? 'true' : 'false'} @click=${() => a.toggleLight(l.id)}>
              <span>${l.name}</span><span>${l.on ? `${l.level} %` : 'Av'}</span>
            </button>`,
          )}
          <div class="grow"></div>
          <button class="btn2" @click=${() => a.allLightsOff()}>Släck allt</button>
        </div>

        <div class="tile" style="gap:2px">
          <span class="label" style="margin-bottom:8px">Pågår nu</span>
          ${s.nowItems.length === 0 ? html`<span class="muted">Inget just nu</span>` : null}
          ${s.nowItems.map(
            (n) => html`<div class="now">
              <span class="top"><span>${n.name}</span><span class="tabnum">${n.value}</span></span>
              <span class="muted">${n.note}</span>
            </div>`,
          )}
        </div>

        <a href="#/trygghet" class="tile" style="gap:4px">
          <span class="label">Trygghet</span>
          <span class="alarm">${alarmText(s.alarm)}</span>
          ${s.security.summaryRows.map(
            (r) => html`<div class="row"><span>${r.name}</span><span class=${r.warn ? 'warm' : 'soft'}>${r.value}</span></div>`,
          )}
          <div class="grow"></div>
          <span class="muted">${s.security.calm}</span>
        </a>
      </div>
    </div>`;
  }
}

function alarmText(a: string) {
  return a === 'armed_night' ? 'Nattlarm på' : a === 'armed_away' ? 'Bortalarm på' : a === 'disarmed' ? 'Larm av' : 'Larmet går';
}

customElements.define('ch-hem', ChHem);
