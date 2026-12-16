import { css, html } from 'lit';
import '../components/ch-codepad';
import type { AlarmMode } from '../data/model';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

const MODES: [AlarmMode, string, string][] = [
  ['disarmed', 'Av', 'Vi är hemma'],
  ['armed_night', 'Natt', 'Dörrar och fönster'],
  ['armed_away', 'Borta', 'Hela huset'],
];

/** 6 · Trygghet */
export class ChTrygghet extends View {
  static properties = { ...View.properties, pending: { state: true }, codeError: { state: true } };
  pending: AlarmMode | null = null;
  codeError = '';

  static styles = [
    tokens,
    shared,
    css`
      :host { position: relative; display: block; }
      .wrap { flex-grow: 1; display: flex; gap: 28px; min-height: 0; }
      .left { flex-grow: 1; display: flex; flex-direction: column; gap: 16px; min-width: 0; }
      .modes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
      .modes .choice { min-height: 80px; border-radius: 18px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; }
      .modes .t { font-size: 20px; font-weight: 500; }
      .modes .sub { font-size: 15px; }
      .check { min-height: 60px; display: flex; align-items: center; gap: 14px; border-top: 1px solid var(--divider); }
      .dot { width: 12px; height: 12px; border-radius: 6px; flex-shrink: 0; }
      aside { width: 380px; flex-shrink: 0; display: flex; flex-direction: column; gap: 6px; }
      .grp { min-height: 66px; padding: 0 18px; border-radius: 16px; background: var(--surface); display: flex; flex-direction: column; justify-content: center; gap: 3px; }
      .more { min-height: 48px; padding: 0 8px; display: flex; align-items: center; justify-content: space-between; font-size: 16px; color: var(--text2); }
    `,
  ];

  private async onCode(e: CustomEvent<string>) {
    if (!this.pending) return;
    const ok = await this.actions.setAlarm(this.pending, e.detail);
    if (ok) {
      this.pending = null;
      this.codeError = '';
    } else {
      this.codeError = 'Fel kod. Försök igen.';
    }
  }

  render() {
    const s = this.state;
    const a = this.actions;
    const sec = s.security;
    const open = sec.checks.filter((c) => !c.ok).length;
    const title =
      open === 0 ? 'Allt är stängt och låst. Ni kan larma.' : open === 1 ? 'En sak att se över innan ni larmar.' : `${open === 2 ? 'Två' : open} saker att se över innan ni larmar.`;
    return html`<div class="screen">
      ${this.header('trygghet')}
      <div class="wrap">
        <div class="left">
          <div class="modes" role="group" aria-label="Larmläge">
            ${MODES.map(
              ([m, l, h]) => html`<button class="choice" aria-pressed=${s.alarm === m ? 'true' : 'false'}
                @click=${() => s.alarm !== m && (this.pending = m)}>
                <span class="t">${l}</span><span class="sub">${h}</span>
              </button>`,
            )}
          </div>
          <span class="muted">Avlarmning och upplåsning kräver kod eller telefon, aldrig bara rösten.</span>

          <section class="tile" aria-label="Claude kontrollerar huset" style="gap:4px">
            <div style="display:flex;align-items:center;gap:12px;margin-bottom:8px">${spark(22)}<span class="serif" style="font-size:22px">${title}</span></div>
            ${sec.checks.map(
              (c) => html`<div class="check">
                <span class="dot" style="background:${c.ok ? 'var(--ok)' : 'var(--accent-text)'}"></span>
                <span class="grow" style="font-size:18px">${c.text}</span>
                ${!c.ok && c.action ? html`<button class="btn2" @click=${() => a.fixCheck(c.id)}>${c.action}</button>` : null}
              </div>`,
            )}
          </section>

          ${sec.guestCode
            ? html`<section class="tile" style="flex-direction:row;align-items:center;gap:16px">
                <span class="grow" style="display:flex;flex-direction:column;gap:4px">
                  <span class="label">Gästkod</span>
                  <span style="font-size:18px">${sec.guestCode.title}</span>
                  <span class="muted">${sec.guestCode.note}</span>
                </span>
                <a class="btn2" href="#/samtal">Ändra</a>
              </section>`
            : null}
        </div>

        <aside>
          ${sec.groups.map(
            (g) => html`<div class="grp"><span class="label">${g.label}</span><span style="font-size:17px" class=${g.warn ? 'warm' : ''}>${g.value}</span></div>`,
          )}
          <div class="grow"></div>
          <a class="more" href="#/larm">Så hanterar Claude ett larm <span style="color:var(--accent)">→</span></a>
        </aside>
      </div>
    </div>
    ${this.pending
      ? html`<ch-codepad
          .heading=${this.pending === 'disarmed' ? 'Ange koden för att stänga av larmet' : 'Ange koden för att larma'}
          .error=${this.codeError}
          @code=${this.onCode}
          @cancel=${() => ((this.pending = null), (this.codeError = ''))}
        ></ch-codepad>`
      : null}`;
  }
}
customElements.define('ch-trygghet', ChTrygghet);
