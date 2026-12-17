import { LitElement, css, html, nothing } from 'lit';
import type { Actions, HomeState } from '../data/model';
import { tokens } from '../styles';

/**
 * Väckarklockan ringer: stor klocka, Stäng av och Snooza. Efteråt en kort
 * god morgon med dagens första saker, som kan läsas upp.
 */
export class ChVackning extends LitElement {
  static properties = { state: { attribute: false }, actions: { attribute: false }, stoppedAt: { state: true } };
  state!: HomeState;
  actions!: Actions;
  /** Visas en stund efter Stäng av. */
  stoppedAt = 0;
  private timer = 0;

  static styles = [
    tokens,
    css`
      :host { position: absolute; inset: 0; z-index: 50; display: block; }
      .wrap {
        position: absolute; inset: 0; background: radial-gradient(120% 90% at 50% 0%, #3a2a20 0%, var(--bg) 62%); color: var(--text);
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px; padding: 40px; box-sizing: border-box; text-align: center;
      }
      .t { font-size: 168px; font-weight: 200; line-height: 1; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
      .l { font-size: 26px; color: var(--text2); }
      .s { font-size: 17px; color: var(--text3); }
      .btns { display: flex; gap: 18px; margin-top: 18px; }
      button {
        min-height: 96px; min-width: 260px; border-radius: 48px; border: 1px solid var(--line); background: transparent; color: var(--text);
        font: inherit; font-size: 26px; cursor: pointer;
      }
      .stop { background: var(--accent); color: #1a1918; border: none; font-weight: 500; }
      .serif { font-family: var(--serif); font-size: 30px; line-height: 1.4; max-width: 760px; }
      .rows { display: flex; flex-direction: column; gap: 8px; font-size: 20px; color: var(--text2); }
      .small { min-height: 64px; min-width: 200px; font-size: 20px; }
    `,
  ];

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearTimeout(this.timer);
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  private async stop(snooze: boolean) {
    const v = this.state.vack?.ringing;
    if (!v) return;
    if (!snooze) {
      this.stoppedAt = Date.now();
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.close(), 90_000);
    }
    await this.actions.stopVack?.(v.id, snooze);
  }

  private close() {
    this.stoppedAt = 0;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    this.dispatchEvent(new Event('done'));
  }

  private morning(): string[] {
    const s = this.state;
    const out: string[] = [];
    if (s.outdoor !== null) out.push(`${Math.round(s.outdoor)}° ute${s.weather?.word ? ', ' + s.weather.word.toLowerCase() : ''}${s.weather?.max != null ? `, upp mot ${Math.round(s.weather.max)}°` : ''}.`);
    const ev = s.calendar.today.slice(0, 3);
    if (ev.length) out.push(`I dag: ${ev.map((e) => (e.time === 'Heldag' ? e.title : `${e.title} ${e.time}`)).join(', ')}.`);
    const car = (s.nowItems ?? []).find((n) => /bil/i.test(n.name));
    if (car) out.push(`${car.name}: ${car.value}.`);
    return out;
  }

  private speak() {
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const b = this.state.brief.text;
    const text = [/^god morgon/i.test(b) ? '' : 'God morgon.', ...this.morning(), b].filter(Boolean).join(' ');
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'sv-SE';
    speechSynthesis.speak(u);
  }

  render() {
    const s = this.state;
    const v = s.vack?.ringing;
    const time = s.now.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
    if (v && !this.stoppedAt)
      return html`<div class="wrap">
        <span class="t">${time}</span>
        <span class="l">${v.label || 'God morgon'}</span>
        <span class="s">${v.ring?.ok ? `${v.sound.kind === 'spotify' ? v.sound.name : 'Musik'} spelar i ${v.speaker?.name}` : v.ring?.err ? `${v.ring.err} Panelen ringer i stället.` : 'Panelen ringer'}</span>
        <div class="btns">
          <button @click=${() => this.stop(true)}>Snooza 9 min</button>
          <button class="stop" @click=${() => this.stop(false)}>Stäng av</button>
        </div>
      </div>`;
    if (this.stoppedAt)
      return html`<div class="wrap" @click=${(e: Event) => e.target === e.currentTarget && this.close()}>
        <span class="t" style="font-size:96px">${time}</span>
        ${/^god morgon/i.test(s.brief.text) ? nothing : html`<span class="serif">God morgon.</span>`}
        <div class="rows">${this.morning().map((r) => html`<span>${r}</span>`)}</div>
        ${s.brief.text ? html`<span class="serif" style="font-size:22px;color:var(--text2)">${s.brief.text}</span>` : nothing}
        <div class="btns"><button class="small" @click=${() => this.speak()}>Läs upp</button><button class="small" @click=${() => this.close()}>Klar</button></div>
      </div>`;
    return nothing;
  }
}
customElements.define('ch-vackning', ChVackning);
