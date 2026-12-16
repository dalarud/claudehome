import { css, html } from 'lit';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

/** 9 · Dagboken */
export class ChDagbok extends View {
  static styles = [
    tokens,
    shared,
    css`
      .wrap { flex-grow: 1; display: flex; gap: 48px; min-height: 0; }
      main { flex-grow: 1; display: flex; flex-direction: column; gap: 4px; min-width: 0; min-height: 0; }
      .list { overflow-y: auto; min-height: 0; display: flex; flex-direction: column; scrollbar-width: none; }
      .e { min-height: 64px; display: flex; gap: 22px; align-items: center; border-top: 1px solid var(--divider); padding: 8px 0; flex-shrink: 0; }
      .e .t { width: 56px; flex-shrink: 0; font-size: 16px; color: var(--text3); font-variant-numeric: tabular-nums; }
      .e .txt { flex-grow: 1; display: flex; flex-direction: column; gap: 3px; }
      aside { width: 380px; flex-shrink: 0; display: flex; flex-direction: column; gap: 24px; }
      .perm {
        min-height: 58px; padding: 0; border: none; border-top: 1px solid var(--divider); background: transparent;
        display: flex; justify-content: space-between; align-items: center; gap: 12px; text-align: left; font-size: 17px; color: var(--text); cursor: pointer;
      }
      .sw { width: 50px; height: 30px; flex-shrink: 0; border-radius: 15px; background: var(--line); display: flex; align-items: center; padding: 3px; justify-content: flex-start; }
      .sw i { width: 24px; height: 24px; border-radius: 12px; background: var(--text); }
      .perm[aria-checked='true'] .sw { background: var(--accent-deep); justify-content: flex-end; }
    `,
  ];

  updated() {
    // Senaste posten längst ner ska synas.
    const l = this.renderRoot.querySelector('.list');
    if (l) l.scrollTop = l.scrollHeight;
  }

  render() {
    const s = this.state;
    const a = this.actions;
    return html`<div class="screen">
      ${this.header('dagboken')}
      <div class="wrap">
        <main>
          <h1 style="font-size:32px;margin:0 0 12px">I dag</h1>
          <div class="list">
            ${s.journal.length === 0 ? html`<p class="muted">Inget har hänt än i dag.</p>` : null}
            ${s.journal.map(
              (e) => html`<div class="e">
                <span class="t">${e.t}</span>
                <span class="txt"><span style="font-size:18px;line-height:1.4">${e.text}</span><span class="muted">${e.who}</span></span>
                ${e.canUndo ? html`<button class="btn2" @click=${() => a.undo(e.id)}>Ångra</button>` : null}
              </div>`,
            )}
          </div>
        </main>
        <aside>
          ${s.lesson
            ? html`<section class="tile" style="gap:14px">
                <div style="display:flex;align-items:center;gap:10px">${spark(20)}<span class="label">Claude har märkt</span></div>
                <p class="serif" style="font-size:21px;line-height:1.45">${s.lesson.text}</p>
                <div style="display:flex;gap:10px">
                  <button class="btn1" @click=${() => a.answerLesson(true)}>${s.lesson.yes}</button>
                  <button class="btn2" @click=${() => a.answerLesson(false)}>Nej tack</button>
                </div>
              </section>`
            : null}
          <section style="display:flex;flex-direction:column">
            <span class="label" style="margin-bottom:8px">Claude gör själv</span>
            ${s.permissions.map(
              (p) => html`<button class="perm" role="switch" aria-checked=${p.on ? 'true' : 'false'} @click=${() => a.togglePermission(p.id)}>
                <span>${p.name}</span><span class="sw"><i></i></span>
              </button>`,
            )}
            <span class="muted" style="margin-top:10px">Allt annat frågar Claude om först.</span>
          </section>
        </aside>
      </div>
    </div>`;
  }
}
customElements.define('ch-dagbok', ChDagbok);
