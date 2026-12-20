import { css, html, nothing, svg } from 'lit';
import type { ForslagView, RutinView } from '../data/model';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

const LOCK = svg`<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>`;

const EXEMPEL = ['Säg till när tvätten är klar', 'Ladda bilen när elen är billigast i natt', 'Stäng av tv:n kl 01 om den är på'];

/**
 * Claude: det som skiljer en Claude-hubb från andra. Claude märker saker och
 * visar vad den såg, familjen säger ja, och det som sedan körs är rutiner som
 * går att läsa. Husets regler och vad Claude ser står öppet här.
 */
export class ChClaude extends View {
  static properties = {
    ...View.properties,
    draft: { state: true },
    wish: { state: true },
    seeing: { state: true },
    msg: { state: true },
    busy: { state: true },
    confirmDel: { state: true },
  };
  draft = '';
  wish = '';
  seeing = '';
  msg: Record<string, string> = {};
  busy = '';
  confirmDel = '';

  static styles = [
    tokens,
    shared,
    css`
      .screen { gap: 16px; }
      .wrap { flex-grow: 1; display: grid; grid-template-columns: 1.15fr 1.1fr 0.85fr; gap: 16px; min-height: 0; }
      .col { background: var(--surface); border-radius: 22px; padding: 18px 20px; display: flex; flex-direction: column; gap: 10px; overflow: auto; min-height: 0; }
      h2 { font-size: 21px; font-weight: 400; margin: 0; display: flex; align-items: center; gap: 10px; }
      h3 { font-size: 15px; font-weight: 500; color: var(--text3); margin: 10px 0 0; text-transform: none; }
      .sub { font-size: 15px; color: var(--text3); line-height: 1.4; }
      form { display: flex; gap: 8px; }
      input {
        flex-grow: 1; min-width: 0; min-height: 52px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface2);
        color: var(--text); font: inherit; font-size: 16px; padding: 0 16px; outline: none;
      }
      input:focus { border-color: var(--accent); }
      .chips { display: flex; flex-wrap: wrap; gap: 6px; }
      .chips button {
        min-height: 48px; padding: 0 14px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text2);
        font-size: 15px; cursor: pointer;
      }
      .card { background: var(--surface2); border-radius: 16px; padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; }
      .card .t { font-size: 17px; }
      .saw { font-size: 15px; color: var(--text2); line-height: 1.45; }
      .saw b { font-weight: 500; color: var(--text3); margin-right: 4px; }
      .say { font-family: var(--serif); font-size: 19px; line-height: 1.4; }
      .becomes { font-size: 14px; color: var(--text3); line-height: 1.4; }
      .btns { display: flex; gap: 8px; flex-wrap: wrap; }
      .btns .btn1, .btns .btn2 { min-height: 48px; padding: 0 16px; font-size: 15px; }
      .note { font-size: 14px; color: var(--ok); }
      .note.err { color: var(--accent-text); }
      .rutin.off { opacity: 0.6; }
      .rhead { display: flex; align-items: center; gap: 10px; }
      .rhead .t { flex-grow: 1; }
      .parts { display: grid; grid-template-columns: 44px 1fr; gap: 4px 10px; font-size: 15px; line-height: 1.4; }
      .parts span:nth-child(odd) { color: var(--text3); }
      .meta { font-size: 13px; color: var(--text3); }
      .own { font-size: 14px; color: var(--text3); font-style: italic; }
      .sw {
        width: 60px; height: 34px; border-radius: 17px; border: none; background: var(--bg); position: relative; cursor: pointer; flex-shrink: 0;
        box-shadow: inset 0 0 0 1px var(--line);
      }
      .sw::after { content: ''; position: absolute; top: 4px; left: 4px; width: 26px; height: 26px; border-radius: 13px; background: var(--text3); transition: left 0.15s; }
      .sw[aria-checked='true'] { background: var(--accent); box-shadow: none; }
      .sw[aria-checked='true']::after { left: 30px; background: var(--bg); }
      .mall { display: flex; align-items: center; gap: 10px; border-top: 1px solid var(--divider); padding: 8px 0; }
      .mall .txt { flex-grow: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .mall .n { font-size: 16px; }
      .mall .d { font-size: 14px; color: var(--text3); line-height: 1.35; }
      .rule { display: flex; gap: 10px; font-size: 15px; line-height: 1.4; padding: 6px 0; border-top: 1px solid var(--divider); }
      .rule:first-of-type { border-top: none; }
      .lock { color: var(--text3); flex-shrink: 0; width: 16px; margin-top: 3px; }
      .dash { color: var(--text3); flex-shrink: 0; width: 16px; text-align: center; }
      .toggle { display: flex; align-items: center; gap: 10px; min-height: 56px; border-top: 1px solid var(--divider); font-size: 16px; }
      .toggle span { flex-grow: 1; }
      .wish { display: flex; align-items: center; gap: 8px; font-size: 15px; line-height: 1.4; padding: 4px 0; }
      .wish span { flex-grow: 1; }
      .x { width: 48px; height: 48px; border-radius: 12px; border: none; background: transparent; color: var(--text3); font-size: 20px; cursor: pointer; flex-shrink: 0; }
      .empty { color: var(--text3); font-size: 16px; line-height: 1.45; }
      .vecka { font-family: var(--serif); font-size: 19px; line-height: 1.5; margin: 0; color: var(--text); }
      .overlay {
        position: absolute; inset: 0; background: rgba(0, 0, 0, 0.6); display: flex; align-items: center; justify-content: center; z-index: 5;
      }
      .sheet { width: 920px; max-height: 680px; background: var(--surface); border-radius: 22px; padding: 22px 24px; display: flex; flex-direction: column; gap: 12px; }
      .sheet pre {
        flex-grow: 1; overflow: auto; margin: 0; white-space: pre-wrap; font: 14px/1.5 ui-monospace, Menlo, monospace; color: var(--text2);
        background: var(--bg); border-radius: 12px; padding: 14px 16px;
      }
      :host { position: relative; }
    `,
  ];

  private send(e?: Event, text?: string) {
    e?.preventDefault();
    const t = (text ?? this.draft).trim();
    if (!t) return;
    this.actions.ask(t);
    this.draft = '';
    location.hash = '#/samtal';
  }

  private async answer(f: ForslagView, svar: 'ja' | 'senare' | 'aldrig') {
    this.busy = f.id;
    const res = await this.actions.answerForslag?.(f.id, svar);
    this.busy = '';
    if (res) this.msg = { ...this.msg, last: res };
  }

  private async prova(r: RutinView) {
    this.busy = r.id;
    const res = (await this.actions.runRutin?.(r.id)) ?? '';
    this.busy = '';
    this.msg = { ...this.msg, [r.id]: res || 'Klart.' };
  }

  private forslagCard(f: ForslagView) {
    const busy = this.busy === f.id;
    return html`<div class="card">
      <span class="t">${f.rubrik}</span>
      <span class="say">${f.forslag}</span>
      <details><summary class="becomes" style="cursor:pointer;min-height:32px">Varför?</summary>
        <span class="saw"><b>Jag såg</b>${f.sag}</span>
        ${f.rutin ? html`<span class="becomes">Blir rutinen: ${f.rutin}</span>` : nothing}
      </details>
      <div class="btns">
        <button class="btn1" ?disabled=${busy} @click=${() => this.answer(f, 'ja')}>${busy ? '…' : f.ja}</button>
        <button class="btn2" ?disabled=${busy} @click=${() => this.answer(f, 'senare')}>Inte nu</button>
        <button class="btn2" ?disabled=${busy} @click=${() => this.answer(f, 'aldrig')}>Aldrig</button>
      </div>
    </div>`;
  }

  private rutinCard(r: RutinView) {
    const a = this.actions;
    const busy = this.busy === r.id;
    return html`<div class="card rutin ${r.pa ? '' : 'off'}">
      <div class="rhead">
        <span class="t">${r.namn}</span>
        <button class="sw" role="switch" aria-checked=${r.pa ? 'true' : 'false'} aria-label=${`${r.namn} på`} @click=${() => a.toggleRutin?.(r.id)}></button>
      </div>
      ${r.egnaOrd ? html`<span class="own">”${r.egnaOrd}”</span>` : nothing}
      <div class="parts">
        <span>När</span><span>${r.nar}</span>
        ${r.om ? html`<span>Om</span><span>${r.om}</span>` : nothing}
        <span>Gör</span><span>${r.gor}</span>
      </div>
      <span class="meta">${r.av} · ${r.antal ? `körd ${r.antal} ${r.antal === 1 ? 'gång' : 'gånger'}, senast ${r.senast}` : 'inte körd än'}</span>
      ${this.msg[r.id] ? html`<span class="note">${this.msg[r.id]}</span>` : nothing}
      <div class="btns">
        <button class="btn2" ?disabled=${busy} @click=${() => this.prova(r)}>${busy ? '…' : 'Prova nu'}</button>
        ${this.confirmDel === r.id
          ? html`<button class="btn1" @click=${() => { a.removeRutin?.(r.id); this.confirmDel = ''; }}>Ja, ta bort</button>
              <button class="btn2" @click=${() => (this.confirmDel = '')}>Behåll</button>`
          : html`<button class="btn2" @click=${() => (this.confirmDel = r.id)}>Ta bort</button>`}
      </div>
    </div>`;
  }

  private addWish(e: Event) {
    e.preventDefault();
    if (!this.wish.trim()) return;
    this.actions.addOnskemal?.(this.wish);
    this.wish = '';
  }

  veckaBusy = false;
  private async veckan() {
    this.veckaBusy = true;
    this.requestUpdate();
    try {
      await this.actions.veckan?.();
    } finally {
      this.veckaBusy = false;
      this.requestUpdate();
    }
  }

  render() {
    const c = this.state.claude;
    const a = this.actions;
    if (!c)
      return html`<div class="screen">
        ${this.header('claude')}
        <div class="col" style="flex-grow:1">
          <h2>${spark(22)} Claude</h2>
          <p class="empty">Rutiner, förslag och husets regler finns i det fristående läget. Med Home Assistant blir rutinerna automationer i Home Assistant – det byggs när HA Green är på plats.</p>
          <a class="btn1" style="align-self:flex-start" href="#/samtal">Fråga Claude</a>
        </div>
      </div>`;
    return html`<div class="screen">
      ${this.header('claude')}
      <div class="wrap">
        <section class="col" aria-label="Claude har märkt">
          <h2>${spark(22)} Be Claude om något</h2>
          <form @submit=${(e: Event) => this.send(e)}>
            <input .value=${this.draft} @input=${(e: Event) => (this.draft = (e.target as HTMLInputElement).value)}
              placeholder=${c.hasKey ? 'Till exempel: påminn mig om soporna på onsdagar' : 'Fråga något enkelt (rutiner med egna ord kräver nyckel)'} aria-label="Be Claude om något" />
            <button class="btn1" type="submit">Skicka</button>
          </form>
          ${c.hasKey
            ? html`<div class="chips">${EXEMPEL.map((t) => html`<button @click=${() => this.send(undefined, t)}>${t}</button>`)}</div>`
            : html`<a class="sub" href="#/installningar" style="text-decoration:underline">Lägg in en API-nyckel för att prata med Claude</a>`}
          <h3>Claude har märkt</h3>
          ${this.msg.last ? html`<span class="note">${this.msg.last}</span>` : nothing}
          ${c.forslag.length
            ? c.forslag.map((f) => this.forslagCard(f))
            : html`<span class="empty">Inget att föreslå just nu.</span>`}
        </section>

        <section class="col" aria-label="Rutiner">
          <h2>Veckan</h2>
          ${c.vecka
            ? html`<p class="vecka">${c.vecka.text}</p><span class="sub">Skriven ${c.vecka.nar}. Nästa kommer på söndag kväll, på Hem och i telefonerna.</span>`
            : html`<span class="empty">På söndagskvällen sammanfattar Claude veckan: rutiner, speltid, maskiner och vad värmeplanen sparat. Den hamnar på Hem, i Dagboken och i telefonerna.</span>`}
          <button class="btn2" style="align-self:flex-start" ?disabled=${this.veckaBusy} @click=${() => this.veckan()}>${this.veckaBusy ? 'Skriver …' : 'Sammanfatta veckan nu'}</button>
          <h2 style="margin-top:12px">Rutiner</h2>
          ${c.rutiner.length ? c.rutiner.map((r) => this.rutinCard(r)) : html`<span class="empty">Inga rutiner än. Säg ja till ett förslag, välj en färdig nedan eller be Claude.</span>`}
          ${c.mallar.length
            ? html`<h3>Färdiga rutiner för ert hus</h3>
                ${c.mallar.map(
                  (m) => html`<div class="mall">
                    <span class="txt"><span class="n">${m.namn}</span></span>
                    <button class="btn2" @click=${() => a.addMall?.(m.id)}>Lägg till</button>
                  </div>`,
                )}`
            : nothing}
        </section>

        <section class="col" aria-label="Husets regler">
          <h2>Husets regler</h2>
          <div>
            ${c.fasta.map((t) => html`<div class="rule"><svg class="lock" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${LOCK}</svg><span>${t}</span></div>`)}
          </div>
          <div class="toggle">
            <span>Rutiner får styra maskiner</span>
            <button class="sw" role="switch" aria-checked=${c.regler.maskiner ? 'true' : 'false'} aria-label="Rutiner får styra maskiner" @click=${() => a.setRegel?.('maskiner', !c.regler.maskiner)}></button>
          </div>
          <div class="toggle">
            <span>Tyst 22–07 (inget ljud)</span>
            <button class="sw" role="switch" aria-checked=${c.regler.tyst ? 'true' : 'false'} aria-label="Tysta timmar" @click=${() => a.setRegel?.('tyst', !c.regler.tyst)}></button>
          </div>
          <h3>Era önskemål till Claude</h3>
          ${c.regler.onskemal.map((w, i) => html`<div class="wish"><span>${w}</span><button class="x" aria-label=${`Ta bort ${w}`} @click=${() => a.removeOnskemal?.(i)}>×</button></div>`)}
          <form @submit=${(e: Event) => this.addWish(e)}>
            <input .value=${this.wish} @input=${(e: Event) => (this.wish = (e.target as HTMLInputElement).value)} placeholder="Till exempel: väck inte barnen före 7" aria-label="Nytt önskemål" />
            <button class="btn2" type="submit">Lägg till</button>
          </form>
          <h3>Insyn</h3>
          <button class="btn2" @click=${() => (this.seeing = a.claudeContext?.() ?? '')}>Visa exakt vad Claude ser</button>
          <a class="btn2" href="#/dagboken" style="text-align:center">Allt Claude har gjort</a>
          ${c.gorInte.map((t) => html`<div class="rule"><span class="dash" aria-hidden="true">–</span><span>${t}</span></div>`)}
        </section>
      </div>
      ${this.seeing
        ? html`<div class="overlay" @click=${(e: Event) => e.target === e.currentTarget && (this.seeing = '')}>
            <div class="sheet" role="dialog" aria-label="Det Claude ser">
              <h2>Det här skickas till Claude när någon frågar</h2>
              <span class="sub">Inget annat skickas: inga ljud, inga bilder, ingen plats utöver orten. Det skickas bara när någon frågar eller när morgonbeskedet skrivs.</span>
              <pre>${this.seeing}</pre>
              <button class="btn1" style="align-self:flex-end" @click=${() => (this.seeing = '')}>Stäng</button>
            </div>
          </div>`
        : nothing}
    </div>`;
  }
}

customElements.define('ch-claude', ChClaude);
