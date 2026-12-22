import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import type { Actions, HomeState } from '../data/model';
import { loadSettings, onSettings, type LocalSettings } from '../data/settings';
import { tokens } from '../styles';
import { Rost, type RostStatus } from '../voice/rost';
import { diag } from '../data/diag';
import { sattMicLage } from '../voice/lage';

/**
 * "Hej Claude": rutan som kommer upp när någon pratar med panelen, och den stora
 * knappen för sådant som bara kan köras med ett tryck (kortkommandon).
 *
 * Allt som ändrar något visas som steg med Ja och Nej. Ja och nej går att säga.
 */
export class ChRost extends LitElement {
  static properties = {
    state: { attribute: false },
    actions: { attribute: false },
    status: { state: true },
    open: { state: true },
  };
  state!: HomeState;
  actions!: Actions;
  status: RostStatus = { lage: 'av', hort: '', info: '', laddat: 0 };
  /** Rutan är öppen (efter "Hej Claude" eller ett tryck på mikrofonen). */
  open = false;

  private cfg: LocalSettings = loadSettings();
  private rost: Rost | null = null;
  private unsubs: (() => void)[] = [];
  private closeTimer = 0;
  private sagtTryck = '';

  static styles = [
    tokens,
    css`
      :host { position: absolute; inset: 0; z-index: 60; pointer-events: none; display: block; }
      @keyframes puls { 50% { opacity: 0.3; } }

      .back {
        position: absolute; inset: 0; pointer-events: auto; background: rgba(15, 14, 13, 0.72);
        display: flex; align-items: center; justify-content: center; padding: 40px; box-sizing: border-box;
      }
      .card {
        width: 780px; max-height: 100%; overflow: auto; background: var(--surface); border-radius: 28px; padding: 32px 36px 30px;
        box-sizing: border-box; display: flex; flex-direction: column; gap: 18px; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.45);
      }
      .lbl { display: flex; align-items: center; gap: 10px; font-size: 16px; color: var(--text3); letter-spacing: 0.02em; }
      .lbl .dot { width: 10px; height: 10px; border-radius: 5px; background: var(--accent); }
      .lbl .dot.puls { animation: puls 1s ease-in-out infinite; }
      .q { font-size: 26px; line-height: 1.35; color: var(--text); }
      .q.tom { color: var(--text3); }
      .svar { font-family: var(--serif); font-size: 26px; line-height: 1.45; color: var(--text); }
      .svar.fel { font-family: inherit; font-size: 20px; color: var(--warn-text, #e8b070); }
      ul { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 10px; }
      li { background: var(--surface2); border-radius: 16px; padding: 14px 18px; font-size: 20px; line-height: 1.4; display: flex; gap: 12px; }
      li .n { color: var(--accent-text); font-variant-numeric: tabular-nums; min-width: 18px; }
      .btns { display: flex; gap: 14px; margin-top: 4px; }
      button, a.btn {
        min-height: 72px; flex: 1; border-radius: 36px; border: 1px solid var(--line); background: transparent; color: var(--text);
        font: inherit; font-size: 22px; cursor: pointer; display: grid; place-items: center; text-decoration: none; padding: 0 24px;
      }
      .ja, a.btn.ja { background: var(--accent); color: #1a1918; border: none; font-weight: 500; }
      .liten { flex: 0 0 auto; min-width: 160px; }
      .hint { font-size: 16px; color: var(--text3); }
      .tryck .stor { min-height: 110px; font-size: 30px; }
      .tryck .text { font-size: 28px; line-height: 1.35; }
      .bar { height: 6px; border-radius: 3px; background: var(--surface2); overflow: hidden; }
      .bar i { display: block; height: 100%; background: var(--accent); }
      .tanker { display: flex; gap: 8px; }
      .tanker i { width: 10px; height: 10px; border-radius: 5px; background: var(--text3); animation: puls 1.2s ease-in-out infinite; }
      .tanker i:nth-child(2) { animation-delay: 0.2s; }
      .tanker i:nth-child(3) { animation-delay: 0.4s; }
    `,
  ];

  private onMicTryck = () => this.micTryck();

  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener('ch-mic-tryck', this.onMicTryck);
    this.unsubs.push(onSettings((c) => this.settings(c)));
    this.settings(this.cfg, true);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const u of this.unsubs) u();
    this.unsubs = [];
    this.rost?.stop();
    this.rost = null;
    for (const t of ['touchend', 'click']) window.removeEventListener(t, this.forstaTryck);
    window.removeEventListener('ch-mic-tryck', this.onMicTryck);
    window.clearTimeout(this.closeTimer);
  }

  /** Ändrade inställningar. Mikrofonen kan bara startas i ett tryck: oftast är det trycket på reglaget. */
  private settings(c: LocalSettings, first = false): void {
    const fore = this.cfg;
    this.cfg = c;
    if (first) diag('röst vid start', c.rost ? `på (${c.rostModell})` : 'av i inställningarna');
    if (!c.rost) {
      this.rost?.stop();
      this.rost = null;
      for (const t of ['touchend', 'click']) window.removeEventListener(t, this.forstaTryck);
      this.status = { lage: 'av', hort: '', info: '', laddat: 0 };
      sattMicLage({ lage: 'ingen', info: '', laddat: 0 });
      return;
    }
    if (this.rost && fore.rostModell !== c.rostModell) {
      this.rost.stop();
      this.rost = null;
    }
    if (this.rost) return;
    if (first) {
      // Efter omladdning: vänta på första trycket någonstans.
      this.status = { lage: 'av', hort: '', info: 'Tryck någonstans för att starta mikrofonen.', laddat: 0 };
      sattMicLage({ lage: 'vantar-tryck', info: this.status.info, laddat: 0 });
      for (const t of ['touchend', 'click']) window.addEventListener(t, this.forstaTryck);
    } else this.starta(true);
  }

  private forstaTryck = () => {
    for (const t of ['touchend', 'click']) window.removeEventListener(t, this.forstaTryck);
    if (this.cfg.rost && !this.rost) this.starta();
  };

  private starta(nyStart = false): void {
    const r = new Rost({
      kommando: (text) => this.kommando(text),
      svar: (s) => {
        this.visa();
        this.actions.confirmConversation(s === 'ja');
      },
      fragar: () => this.open && this.state?.conversation.status === 'asking',
    });
    this.rost = r;
    this.unsubs.push(
      r.onStatus((s) => {
        const fore = this.status.lage;
        this.status = s;
        sattMicLage({ lage: s.lage, info: s.info, laddat: s.laddat });
        if (s.lage === 'vantar' && fore !== 'vantar') this.visa();
        if (fore === 'vantar' && s.lage === 'lyssnar' && !s.hort && this.state.conversation.status === 'idle') this.stang();
      }),
    );
    void r.start(this.cfg.rostModell, nyStart);
    (window as unknown as { __rost?: Rost }).__rost = r;
  }

  private kommando(text: string): void {
    this.visa();
    this.rost?.tyst();
    this.actions.ask(text, { rost: true });
  }

  private visa(): void {
    if (!this.open) diag('röstruta', `${this.status.lage}${this.status.hort ? ' · ' + this.status.hort.slice(0, 40) : ''}`);
    this.open = true;
    window.clearTimeout(this.closeTimer);
    // Väck panelen om den vilar.
    window.dispatchEvent(new Event('ch-poke'));
  }

  private stang(): void {
    this.open = false;
    window.clearTimeout(this.closeTimer);
    this.rost?.tyst();
    const c = this.state.conversation.status;
    if (c === 'asking') this.actions.confirmConversation(false);
    else if (c !== 'idle' && c !== 'thinking') this.actions.resetConversation();
  }

  private micTryck(): void {
    if (!this.cfg.rost) {
      location.hash = '#/installningar';
      return;
    }
    if (!this.rost) return this.forstaTryck();
    if (this.status.lage === 'fel') {
      this.rost.stop();
      this.rost = null;
      return this.starta(true);
    }
    this.visa();
    this.rost.lyssnaNu();
  }

  protected updated(ch: PropertyValues<this>): void {
    const fore = ch.get('state') as HomeState | undefined;
    if (!this.state) return;
    const c = this.state.conversation;
    const f = fore?.conversation;
    if (this.open && f && (f.status !== c.status || f.reply !== c.reply)) {
      if (c.status === 'asking' && f.status !== 'asking') {
        const steg = c.steps.map((x) => x.replace(/^Spara rutinen ”[^”]*”: /, '').replace(/\.$/, '')).slice(0, 3);
        this.saga(`${c.reply ? c.reply + ' ' : ''}${c.reply ? '' : steg.join('. ') + '. '}Ska jag göra det?`);
        this.rost?.fragaStalld();
      } else if ((c.status === 'done' || c.status === 'error') && c.reply && (f.status === 'thinking' || f.reply !== c.reply)) {
        this.saga(c.reply);
        this.stangSnart();
      } else if (c.status === 'idle' && f.status !== 'idle') this.stangSnart(4000);
    }
    const t = this.state.tryck;
    if (t && t.id !== this.sagtTryck) {
      this.sagtTryck = t.id;
      if (this.cfg.rost) this.saga(`${t.text}. Tryck på knappen på panelen.`);
      window.dispatchEvent(new Event('ch-poke'));
    }
  }

  private stangSnart(ms = 14_000): void {
    window.clearTimeout(this.closeTimer);
    this.closeTimer = window.setTimeout(() => {
      if (this.state.conversation.status === 'asking' || this.status.lage === 'hor' || this.status.lage === 'tolkar') return this.stangSnart(6000);
      this.open = false;
      if (this.state.conversation.status !== 'thinking') this.actions.resetConversation();
    }, ms);
  }

  private saga(text: string): void {
    if (!this.cfg.rostSvar) return;
    if (this.rost) this.rost.prata(text);
  }

  private svara(ja: boolean): void {
    this.rost?.tyst();
    this.actions.confirmConversation(ja);
  }

  render() {
    const s = this.state;
    if (!s) return nothing;
    const t = s.tryck;
    return html`${t ? this.tryckKort(t) : this.open ? this.ruta() : nothing}`;
  }

  private tryckKort(t: NonNullable<HomeState['tryck']>) {
    return html`<div class="back"><div class="card tryck">
      <div class="lbl"><span class="dot"></span>Behöver ett tryck · ${t.t}</div>
      <div class="text">${t.text}.</div>
      <div class="hint">Det här styrs med ett kortkommando på iPaden, så det kan bara startas med ett tryck här.</div>
      <div class="btns">
        <a class="btn ja stor" href=${t.href} @click=${() => this.actions.tryckKlar?.(t.id, true)}>${t.label}</a>
        <button class="liten" @click=${() => this.actions.tryckKlar?.(t.id, false)}>Inte nu</button>
      </div>
    </div></div>`;
  }

  private ruta() {
    const c = this.state.conversation;
    const l = this.status.lage;
    const lyssnar = l === 'vantar' || l === 'hor' || l === 'tolkar';
    const fraga = c.question || this.status.hort;
    let lbl = 'Claude';
    if (l === 'laddar') lbl = 'Taligenkänningen laddas';
    else if (c.status === 'thinking') lbl = 'Claude tänker';
    else if (c.status === 'asking') lbl = 'Claude vill göra det här';
    else if (lyssnar && !c.question) lbl = l === 'tolkar' ? 'Jag tolkar' : 'Jag lyssnar';
    return html`<div class="back" @click=${(e: Event) => e.target === e.currentTarget && this.stang()}><div class="card">
      <div class="lbl"><span class="dot ${lyssnar || c.status === 'thinking' ? 'puls' : ''}"></span>${lbl}</div>
      ${l === 'laddar'
        ? html`<div class="q tom">${this.status.info}</div><div class="bar"><i style="width:${Math.round(this.status.laddat * 100)}%"></i></div>`
        : html`<div class="q ${fraga ? '' : 'tom'}">${fraga ? `”${fraga}”` : 'Säg vad du vill, till exempel ”ge barnen en halvtimme till”.'}</div>`}
      ${c.status === 'thinking' ? html`<div class="tanker"><i></i><i></i><i></i></div>` : nothing}
      ${c.reply && c.status !== 'thinking' ? html`<div class="svar ${c.status === 'error' ? 'fel' : ''}">${c.reply}</div>` : nothing}
      ${c.steps.length && (c.status === 'asking' || c.status === 'done')
        ? html`<ul>${c.steps.map((x, i) => html`<li><span class="n">${c.status === 'done' ? '✓' : i + 1}</span><span>${x}</span></li>`)}</ul>`
        : nothing}
      ${c.status === 'asking'
        ? html`<div class="btns"><button class="ja" @click=${() => this.svara(true)}>Ja, gör det</button><button @click=${() => this.svara(false)}>Nej</button></div>
            <div class="hint">Du kan också säga ”ja” eller ”nej”.</div>`
        : c.status === 'done' && c.steps.length
          ? html`<div class="btns"><button @click=${() => this.actions.undoConversation()}>Ångra</button><button @click=${() => this.stang()}>Stäng</button></div>`
          : html`<div class="btns"><button @click=${() => this.stang()}>Stäng</button></div>`}
    </div></div>`;
  }
}
customElements.define('ch-rost', ChRost);
