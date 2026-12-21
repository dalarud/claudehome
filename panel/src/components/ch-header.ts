import { LitElement, css, html } from 'lit';
import { clock, shortDate, deg } from '../data/format';
import type { AlarmState } from '../data/model';
import { mapPin, moon, note, sliders, spark } from '../icons';
import { shared, tokens } from '../styles';
import { micLage, micTryck } from '../voice/lage';
import { kokLyssna, kokOlasta } from '../data/kok';

const inkorg = html`<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13.5V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4.5"/><path d="M4 13.5l2.2-7.1A2 2 0 0 1 8.1 5h7.8a2 2 0 0 1 1.9 1.4l2.2 7.1"/><path d="M4 13.5h4.5l1.2 2h4.6l1.2-2H20"/></svg>`;

export const TABS: [string, string][] = [
  ['hem', 'Hem'],
  ['hemmet', 'Hemmet'],
  ['varme', 'Värme'],
  ['familjen', 'Familjen'],
  ['trygghet', 'Trygghet'],
  ['dagboken', 'Dagboken'],
];

export const ALARM_LABEL: Record<AlarmState, string> = {
  disarmed: 'Larm av',
  armed_night: 'Nattlarm',
  armed_away: 'Bortalarm',
  arming: 'Larmar…',
  pending: 'Larmet går',
  triggered: 'Larmet går',
  unknown: 'Larm okänt',
};

/** Samma lugna header på varje vy. */
export class ChHeader extends LitElement {
  static properties = {
    active: {},
    now: { attribute: false },
    outdoor: { attribute: false },
    alarm: {},
    demo: { type: Boolean },
    badge: {},
    connected: { type: Boolean },
    playing: { type: Boolean },
  };
  playing = false;
  mic = micLage();
  private onMic = (e: Event) => {
    this.mic = (e as CustomEvent<ReturnType<typeof micLage>>).detail;
    this.requestUpdate();
  };
  connectedCallback(): void {
    super.connectedCallback();
    this.mic = micLage();
    window.addEventListener('ch-mic', this.onMic);
    this.avKok = kokLyssna(() => this.requestUpdate());
  }
  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener('ch-mic', this.onMic);
    this.avKok?.();
  }
  private avKok?: () => void;
  active = 'hem';
  now = new Date();
  outdoor: number | null = null;
  alarm: AlarmState = 'disarmed';
  demo = false;
  badge = '';
  connected = true;

  static styles = [
    tokens,
    shared,
    css`
      header { display: flex; justify-content: space-between; align-items: center; }
      .left { display: flex; align-items: center; gap: 12px; }
      .time { font-size: 24px; font-weight: 500; font-variant-numeric: tabular-nums; }
      .date { font-size: 16px; color: var(--text2); white-space: nowrap; }
      .time { white-space: nowrap; }
      .chip { padding: 5px 12px; border-radius: 10px; background: var(--surface); font-size: 15px; color: var(--text2); }
      .chip.on { color: var(--text); }
      .chip.alert { color: var(--accent-text); }
      .chip.demo { color: var(--text3); border: 1px dashed var(--line); background: transparent; }
      .right { display: flex; align-items: center; gap: 2px; }
      nav { display: flex; }
      nav a, .icon {
        min-height: 48px; padding: 0 7px; display: flex; align-items: center; font-size: 17px; color: var(--text2);
        border-bottom: 2px solid transparent;
      }
      nav a[aria-current='page'], .icon[aria-current='page'] { color: var(--text); border-bottom-color: var(--accent); }
      .icon.playing { color: var(--ok); }
      .icon { width: 48px; height: 48px; justify-content: center; padding: 0; flex: none; }
      .inkorg { position: relative; }
      .inkorg .nytt { position: absolute; top: 2px; right: 0; min-width: 22px; height: 22px; border-radius: 11px; background: var(--accent); color: var(--bg); font-size: 15px; font-weight: 600; display: flex; align-items: center; justify-content: center; padding: 0 5px; box-sizing: border-box; }
      .claude {
        width: 48px; height: 48px; margin-left: 6px; border-radius: 24px; background: #d97757; /* Claudes färg, oavsett tema */
        display: flex; align-items: center; justify-content: center;
      }
      .claude[aria-current='page'] { box-shadow: 0 0 0 3px var(--bg), 0 0 0 5px #d97757; }
      .mic { position: relative; background: none; border: none; cursor: pointer; font: inherit; }
      .mic svg { width: 22px; height: 22px; }
      .mic .dot { position: absolute; top: 11px; right: 10px; width: 7px; height: 7px; border-radius: 4px; background: var(--text3); }
      .mic.on .dot { background: var(--ok); }
      .mic.hor { color: var(--accent-text); }
      .mic.hor .dot { background: var(--accent); animation: puls 1s ease-in-out infinite; }
      .mic.fel .dot { background: var(--accent-text); }
      .mic .ring { position: absolute; inset: 6px; border-radius: 50%; }
      @keyframes puls { 50% { opacity: 0.3; } }
    `,
  ];

  /** Mikrofonen syns bara när rösten är på (Inställningar → Claude). */
  private micKnapp() {
    const m = this.mic;
    if (m.lage === 'ingen') return null;
    const l = m.lage;
    const cls = ['icon', 'mic', l === 'lyssnar' || l === 'pratar' ? 'on' : '', l === 'hor' || l === 'tolkar' || l === 'vantar' ? 'hor' : '', l === 'fel' ? 'fel' : ''].join(' ');
    const titel =
      l === 'vantar-tryck' ? 'Tryck för att starta mikrofonen' : l === 'laddar' || l === 'fel' ? m.info : l === 'av' ? 'Mikrofonen är av' : 'Säg ”Hej Claude”, eller tryck här och prata';
    const ring =
      l === 'laddar' && m.laddat > 0
        ? `background: conic-gradient(var(--accent) ${Math.round(m.laddat * 360)}deg, var(--surface2) 0); -webkit-mask: radial-gradient(circle, transparent 16px, #000 17px); mask: radial-gradient(circle, transparent 16px, #000 17px);`
        : '';
    return html`<button class=${cls} aria-label=${titel} title=${titel} @click=${() => micTryck()}>
      <span class="ring" style=${ring}></span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>
      <span class="dot"></span>
    </button>`;
  }

  render() {
    const alarmClass = this.alarm === 'disarmed' ? '' : this.alarm === 'triggered' || this.alarm === 'pending' ? 'alert' : 'on';
    return html`<header>
      <div class="left">
        <span class="time">${clock(this.now)}</span>
        <span class="date">${this.outdoor === null ? shortDate(this.now) : `${deg(this.outdoor)} ute`}</span>
        ${this.alarm !== 'disarmed' ? html`<a class="chip ${alarmClass}" href="#/trygghet">${ALARM_LABEL[this.alarm]}</a>` : null}
        ${this.demo ? html`<a class="chip demo" href="#/kopplingar">Demo</a>` : null}
        ${!this.connected ? html`<span class="chip alert">Ingen kontakt med huset</span>` : null}
      </div>
      <div class="right">
        <nav aria-label="Huvudmeny">
          ${TABS.map(
            ([k, l]) => html`<a href="#/${k}" aria-current=${this.active === k ? 'page' : 'false'}>${l}</a>`,
          )}
        </nav>
        ${this.micKnapp()}
        <a class="icon ${this.playing ? 'playing' : ''}" href="#/musik" aria-label="Musik" aria-current=${this.active === 'musik' ? 'page' : 'false'}>${note}</a>
        <a class="icon inkorg" href="#/kok?lista" aria-label=${`Från telefonen${kokOlasta() ? `: ${kokOlasta()} nytt` : ''}`} aria-current=${this.active === 'kok' ? 'page' : 'false'}>${inkorg}${kokOlasta() ? html`<span class="nytt">${kokOlasta()}</span>` : null}</a>
        <a class="icon" href="#/karta" aria-label="Kartan: var familjen och bilen är" aria-current=${this.active === 'karta' ? 'page' : 'false'}>${mapPin}</a>
        <a class="icon" href="#/vila" aria-label="Vila nu">${moon}</a>
        <a class="icon" href="#/kopplingar" aria-label="Kopplingar och inställningar" aria-current=${this.active === 'kopplingar' ? 'page' : 'false'}>${sliders}</a>
        <a class="claude" href="#/claude" aria-label="Claude: förslag, rutiner och samtal" aria-current=${this.active === 'claude' ? 'page' : 'false'}>${spark(20, '#1C1B19')}</a>
      </div>
    </header>`;
  }
}

customElements.define('ch-header', ChHeader);
