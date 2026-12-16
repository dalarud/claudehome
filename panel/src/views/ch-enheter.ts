import { css, html } from 'lit';
import { check, plus, spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

const PRIVACY = ['Huset fungerar utan internet', 'Ljud sparas aldrig', 'Ingen kamera i hubben', 'Ingen reklam, ingen dataförsäljning'];

/** 10 · Enheter och husets hälsa */
export class ChEnheter extends View {
  static styles = [
    tokens,
    shared,
    css`
      .wrap { flex-grow: 1; display: flex; gap: 28px; min-height: 0; }
      main { flex-grow: 1; display: flex; flex-direction: column; gap: 14px; min-width: 0; }
      .health { border: 1px solid #4a3a32; gap: 2px; }
      .cats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
      .cat { min-height: 64px; padding: 0 16px; border-radius: 14px; background: var(--surface); display: flex; flex-direction: column; justify-content: center; gap: 2px; }
      .add {
        min-height: 60px; border-radius: 16px; border: 1px dashed #5a5752; background: transparent; color: var(--text); font-size: 17px;
        display: flex; align-items: center; justify-content: center; gap: 10px; cursor: pointer;
      }
      aside { width: 360px; flex-shrink: 0; display: flex; flex-direction: column; gap: 22px; }
      .priv { min-height: 52px; display: flex; align-items: center; gap: 12px; border-top: 1px solid var(--divider); font-size: 16px; }
      .txt { font-size: 16px; line-height: 1.5; }
      .tools { display: flex; gap: 8px; flex-wrap: wrap; }
    `,
  ];

  render() {
    const s = this.state;
    return html`<div class="screen">
      ${this.header('enheter')}
      <div class="wrap">
        <main>
          <section class="tile health" aria-label="Husets hälsa">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">${spark(20)}<span class="serif" style="font-size:21px">${s.health.title}</span></div>
            ${s.health.issues.map((i) => html`<div class="row"><span>${i.text}</span><a class="btn2" href="#/samtal" @click=${() => this.actions.ask(i.text)}>${i.action}</a></div>`)}
          </section>
          <div class="cats">
            ${s.categories.map((c) => html`<div class="cat"><span style="font-size:17px">${c.name}</span><span class="muted">${c.state}</span></div>`)}
          </div>
          <a class="add" href="#/samtal" @click=${() => this.actions.ask('Jag vill lägga till en ny enhet.')}>${plus}Lägg till enhet – säg vad det är</a>
        </main>
        <aside>
          <section style="display:flex;flex-direction:column">
            <span class="label" style="margin-bottom:8px">Integritet</span>
            ${PRIVACY.map((t) => html`<div class="priv">${check}${t}</div>`)}
          </section>
          <section style="display:flex;flex-direction:column;gap:8px">
            <span class="label">Familjen</span>
            <span class="txt">Vuxna och barn har egna profiler. Barn får enklare svar och kan inte låsa upp, larma av eller ändra värmen.</span>
          </section>
          <section style="display:flex;flex-direction:column;gap:8px">
            <span class="label">Panelen</span>
            <span class="txt">${s.demo ? 'Demoläge: ingen koppling till huset.' : s.connected ? 'Ansluten till Home Assistant.' : 'Försöker nå Home Assistant…'}</span>
            <div class="tools">
              <a class="btn2" href="#/vila">Vila</a>
              ${s.demo ? html`<a class="btn2" href="#/larm" @click=${() => this.dispatchEvent(new CustomEvent('demo-alarm', { bubbles: true, composed: true }))}>Prova larm</a>` : null}
              <button class="btn2" @click=${() => this.dispatchEvent(new CustomEvent('switch-mode', { bubbles: true, composed: true }))}>${s.demo ? 'Anslut till huset' : 'Visa demo'}</button>
            </div>
          </section>
        </aside>
      </div>
    </div>`;
  }
}
customElements.define('ch-enheter', ChEnheter);
