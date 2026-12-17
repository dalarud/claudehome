import { LitElement, css, html } from 'lit';
import { clock, shortDate, deg } from '../data/format';
import type { AlarmState } from '../data/model';
import { mapPin, moon, note, sliders, spark } from '../icons';
import { shared, tokens } from '../styles';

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
      .left { display: flex; align-items: center; gap: 16px; }
      .time { font-size: 24px; font-weight: 500; font-variant-numeric: tabular-nums; }
      .date { font-size: 16px; color: var(--text2); }
      .chip { padding: 5px 12px; border-radius: 10px; background: var(--surface); font-size: 15px; color: var(--text2); }
      .chip.on { color: var(--text); }
      .chip.alert { color: var(--accent-text); }
      .chip.demo { color: var(--text3); border: 1px dashed var(--line); background: transparent; }
      .right { display: flex; align-items: center; gap: 6px; }
      nav { display: flex; }
      nav a, .icon {
        min-height: 48px; padding: 0 11px; display: flex; align-items: center; font-size: 17px; color: var(--text2);
        border-bottom: 2px solid transparent;
      }
      nav a[aria-current='page'], .icon[aria-current='page'] { color: var(--text); border-bottom-color: var(--accent); }
      .icon.playing { color: var(--ok); }
      .icon { width: 48px; height: 48px; justify-content: center; padding: 0; }
      .claude {
        width: 48px; height: 48px; margin-left: 6px; border-radius: 24px; background: #d97757; /* Claudes färg, oavsett tema */
        display: flex; align-items: center; justify-content: center;
      }
      .claude[aria-current='page'] { box-shadow: 0 0 0 3px var(--bg), 0 0 0 5px #d97757; }
    `,
  ];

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
        <a class="icon ${this.playing ? 'playing' : ''}" href="#/musik" aria-label="Musik" aria-current=${this.active === 'musik' ? 'page' : 'false'}>${note}</a>
        <a class="icon" href="#/karta" aria-label="Kartan: var familjen och bilen är" aria-current=${this.active === 'karta' ? 'page' : 'false'}>${mapPin}</a>
        <a class="icon" href="#/vila" aria-label="Vila nu">${moon}</a>
        <a class="icon" href="#/kopplingar" aria-label="Kopplingar och inställningar" aria-current=${this.active === 'kopplingar' ? 'page' : 'false'}>${sliders}</a>
        <a class="claude" href="#/claude" aria-label="Claude: förslag, rutiner och samtal" aria-current=${this.active === 'claude' ? 'page' : 'false'}>${spark(20, '#1C1B19')}</a>
      </div>
    </header>`;
  }
}
customElements.define('ch-header', ChHeader);
