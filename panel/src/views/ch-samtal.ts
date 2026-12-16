import { css, html } from 'lit';
import { back, spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

const SUGGESTIONS = ['Vi ska se film här nu, gör det mysigt.', 'Varför är det kallt i källaren?', 'Vad händer i kväll?', 'Hur mycket har värmen kostat i dag?'];

/** 8 · Samtal */
export class ChSamtal extends View {
  static properties = { ...View.properties, draft: { state: true } };
  draft = '';

  static styles = [
    tokens,
    shared,
    css`
      .screen { padding: 36px 96px 40px; gap: 0; }
      header { display: flex; justify-content: space-between; align-items: center; }
      .back { min-height: 44px; display: flex; align-items: center; gap: 8px; font-size: 15px; color: #b7b2a6; }
      .mid { flex-grow: 1; display: flex; align-items: center; gap: 80px; }
      .orb { width: 260px; height: 260px; flex-shrink: 0; position: relative; display: flex; align-items: center; justify-content: center; }
      .orb i { position: absolute; border-radius: 50%; }
      .orb .a { inset: 0; border: 1px solid #3a2e28; }
      .orb .b { inset: 40px; border: 1px solid #5a3d30; }
      .orb .c { inset: 80px; background: #2a2926; }
      :host([thinking]) .orb .b { animation: pulse 1.4s ease-in-out infinite; }
      @keyframes pulse { 50% { transform: scale(1.08); border-color: #d97757; } }
      .talk { flex-grow: 1; display: flex; flex-direction: column; gap: 26px; min-width: 0; }
      .q { font-size: 24px; line-height: 1.4; color: var(--text2); }
      .steps { display: flex; flex-direction: column; gap: 14px; font-family: var(--serif); font-size: 26px; line-height: 1.4; }
      .steps div { display: flex; gap: 16px; align-items: baseline; }
      .steps .m { width: 20px; flex-shrink: 0; color: var(--accent); font-family: var(--sans); font-size: 20px; }
      .reply { font-family: var(--serif); font-size: 26px; line-height: 1.4; }
      form { display: flex; gap: 12px; }
      input {
        flex-grow: 1; min-height: 56px; border-radius: 16px; border: 1px solid var(--line); background: var(--surface);
        color: var(--text); font: inherit; font-size: 18px; padding: 0 20px; outline: none;
      }
      input:focus { border-color: var(--accent); }
      .sugg { display: flex; flex-wrap: wrap; gap: 10px; }
      .sugg button { min-height: 48px; padding: 0 18px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text2); font-size: 16px; cursor: pointer; }
      .foot { font-size: 16px; color: var(--text3); }
      .foot a { color: #b7b2a6; text-decoration: underline; }
    `,
  ];

  updated() {
    this.toggleAttribute('thinking', this.state.conversation.status === 'thinking');
  }

  private send(e?: Event) {
    e?.preventDefault();
    const t = this.draft.trim();
    if (!t) return;
    this.actions.ask(t);
    this.draft = '';
  }

  render() {
    const c = this.state.conversation;
    const a = this.actions;
    const idle = c.status === 'idle';
    return html`<div class="screen">
      <header>
        <a class="back" href="#/hem" @click=${() => a.resetConversation()}>${back}Tillbaka hem</a>
        <span style="font-size:15px;color:#B7B2A6">${c.where}</span>
      </header>
      <div class="mid">
        <div class="orb"><i class="a"></i><i class="b"></i><i class="c"></i><span style="position:relative">${spark(44)}</span></div>
        <div class="talk">
          ${idle
            ? html`<p class="reply">Vad kan jag hjälpa till med?</p>
                <div class="sugg">${SUGGESTIONS.map((t) => html`<button @click=${() => a.ask(t)}>${t}</button>`)}</div>`
            : html`<p class="q">”${c.question}”</p>`}
          ${c.status === 'thinking' ? html`<p class="reply" style="color:var(--text3)">Ett ögonblick…</p>` : null}
          ${c.steps.length
            ? html`<div class="steps">${c.steps.map((t) => html`<div><span class="m">${c.status === 'done' ? '✓' : '·'}</span><span>${t}</span></div>`)}</div>`
            : null}
          ${c.reply && !(c.status === 'done' && c.steps.length) ? html`<p class="reply" style=${c.status === 'error' ? 'color:var(--accent-text)' : ''}>${c.reply}</p>` : null}
          ${c.status === 'asking'
            ? html`<div style="display:flex;gap:12px;align-items:center">
                <button class="btn1" style="min-height:56px;padding:0 32px;border-radius:16px;font-size:18px" @click=${() => a.confirmConversation(true)}>Ja, gör det</button>
                <button class="btn2" style="min-height:56px;border-radius:16px;font-size:18px" @click=${() => a.confirmConversation(false)}>Ändra</button>
              </div>`
            : null}
          ${c.status === 'done' && c.steps.length
            ? html`<div style="display:flex;gap:16px;align-items:center">
                <span class="serif" style="font-size:22px">${c.reply || 'Klart. Säg ”ångra” om något blev fel.'}</span>
                <button class="btn2" style="min-height:48px" @click=${() => a.undoConversation()}>Ångra</button>
              </div>`
            : null}
          ${c.status !== 'asking'
            ? html`<form @submit=${this.send}>
                <input .value=${this.draft} @input=${(e: InputEvent) => (this.draft = (e.target as HTMLInputElement).value)}
                  placeholder="Skriv till Claude …" aria-label="Skriv till Claude" enterkeyhint="send" />
                <button class="btn1" style="min-height:56px;border-radius:16px" type="submit">Skicka</button>
              </form>`
            : null}
        </div>
      </div>
      <div class="foot">Inget händer förrän du säger ja. Allt som görs hamnar i <a href="#/dagboken">dagboken</a>.</div>
    </div>`;
  }
}
customElements.define('ch-samtal', ChSamtal);
