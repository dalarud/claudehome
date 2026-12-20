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
      .e .why { font-size: 17px; line-height: 1.45; margin-top: 6px; color: var(--text); }
      .e .btns { display: flex; gap: 8px; flex-shrink: 0; }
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

  /** Svar på "Varför?" per post. */
  private why = new Map<string, string>();
  private seen = -1;

  updated() {
    // Senaste posten längst ner ska synas – men bara när en ny post har kommit.
    const n = this.state?.journal.length ?? 0;
    if (n === this.seen) return;
    this.seen = n;
    const l = this.renderRoot.querySelector('.list');
    if (l) l.scrollTop = l.scrollHeight;
  }

  private async explain(id: string) {
    const f = this.actions.explainEntry;
    if (!f) return;
    if (this.why.has(id)) {
      this.why.delete(id);
      this.requestUpdate();
      return;
    }
    this.why.set(id, '…');
    this.requestUpdate();
    let text: string;
    try {
      text = await f(id);
    } catch {
      text = 'Det gick inte att ta fram en förklaring just nu.';
    }
    if (this.why.has(id)) this.why.set(id, text);
    this.requestUpdate();
  }

  render() {
    const s = this.state;
    const a = this.actions;
    return html`<div class="screen">
      ${this.header('dagboken')}
      <div class="wrap">
        <main>
          <h1 style="font-size:32px;margin:0 0 12px">Senaste</h1>
          <div class="list">
            ${s.journal.length === 0 ? html`<p class="muted">Inget har hänt än i dag.</p>` : null}
            ${s.journal.map(
              (e) => html`<div class="e">
                <span class="t">${e.t}</span>
                <span class="txt"
                  ><span style="font-size:18px;line-height:1.4">${e.text}</span><span class="muted">${e.who}</span>
                  ${this.why.has(e.id) ? html`<span class="why serif">${this.why.get(e.id)}</span>` : null}</span
                >
                <span class="btns">
                  ${a.explainEntry
                    ? html`<button class="btn2" aria-expanded=${this.why.has(e.id) ? 'true' : 'false'} @click=${() => this.explain(e.id)}>
                        ${this.why.has(e.id) ? 'Dölj' : 'Varför?'}
                      </button>`
                    : null}
                  ${e.canUndo ? html`<button class="btn2" @click=${() => a.undo(e.id)}>Ångra</button>` : null}
                </span>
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
