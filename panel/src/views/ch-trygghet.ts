import { css, html, nothing } from 'lit';
import '../components/ch-codepad';
import type { AlarmMode } from '../data/model';
import { spark } from '../icons';
import { loadSettings, saveSettings, type LocalSettings } from '../data/settings';
import { clock } from '../data/format';
import { shared, tokens } from '../styles';
import { View } from './base';

const SHIELD = html`<svg width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg>`;

const MODES: [AlarmMode, string, string][] = [
  ['disarmed', 'Av', 'Vi är hemma'],
  ['armed_night', 'Natt', 'Vi sover'],
  ['armed_away', 'Borta', 'Ingen hemma'],
];
const SENS: [LocalSettings['cameraSens'], string][] = [['lag', 'Låg'], ['normal', 'Normal'], ['hog', 'Hög']];

/** 6 · Trygghet */
export class ChTrygghet extends View {
  static properties = { ...View.properties, pending: { state: true }, codeError: { state: true }, testing: { state: true }, camMsg: { state: true } };
  testing: MediaStream | null = null;
  camMsg = '';
  pending: AlarmMode | null = null;
  codeError = '';
  cfg: LocalSettings = loadSettings();

  private set(patch: Partial<LocalSettings>) {
    this.cfg = saveSettings(patch);
  }

  private async testCamera() {
    if (this.testing) {
      this.stopTest();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      this.camMsg = '!Webbläsaren ger inte panelen tillgång till kameran. Öppna panelen i Safari.';
      return;
    }
    try {
      this.testing = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      this.camMsg = 'Kameran fungerar. Så här ser den rummet.';
      window.setTimeout(() => this.stopTest(), 20_000);
    } catch (err) {
      const n = (err as DOMException).name;
      this.camMsg =
        n === 'NotAllowedError'
          ? '!Kameran nekades. Tillåt den i iPadens Inställningar → Safari → Kamera (eller för panelens hemskärmsapp), och försök igen.'
          : '!Kameran kunde inte startas (' + n + ').';
    }
  }

  private stopTest() {
    this.testing?.getTracks().forEach((t) => t.stop());
    this.testing = null;
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopTest();
  }

  private local() {
    const s = this.state;
    const v = s.vakt!;
    const c = this.cfg;
    const img = (id: string) => this.actions.larmImage?.(id) ?? '';
    return html`<aside>
      <section class="tile" style="gap:10px">
        <span class="label">Kameran på panelen</span>
        <label class="sw"><span>Vaka när bortalarmet är på</span><input type="checkbox" .checked=${c.camera} @change=${(e: Event) => this.set({ camera: (e.target as HTMLInputElement).checked })} /></label>
        <label class="sw"><span>Även med nattlarm</span><input type="checkbox" .checked=${c.nightCamera} ?disabled=${!c.camera} @change=${(e: Event) => this.set({ nightCamera: (e.target as HTMLInputElement).checked })} /></label>
        <div class="seg" role="group" aria-label="Känslighet">
          ${SENS.map(([k, l]) => html`<button class="choice" aria-pressed=${c.cameraSens === k ? 'true' : 'false'} @click=${() => this.set({ cameraSens: k })}>${l}</button>`)}
        </div>
        ${this.testing ? html`<video class="test" autoplay muted playsinline .srcObject=${this.testing}></video>` : nothing}
        ${this.camMsg ? html`<span class=${this.camMsg.startsWith('!') ? 'warm' : 'muted'} style="font-size:15px">${this.camMsg.replace(/^!/, '')}</span>` : nothing}
        <button class="btn2" @click=${() => this.testCamera()}>${this.testing ? 'Stäng kameran' : 'Testa kameran'}</button>
      </section>
      <section class="tile" style="gap:6px">
        <span class="label">Telefoner som får notis</span>
        ${!v.available
          ? html`<span class="muted">Fungerar på den publicerade panelen.</span>`
          : v.phones.length
            ? html`<span style="font-size:17px">${v.phones.join(', ')}</span>`
            : html`<span class="muted">Ingen än. Öppna panelens adress på telefonen, lägg den på hemskärmen och tryck på Slå på notiser.</span>`}
      </section>
      ${html`<section class="tile evs">
            <span class="label">Händelser</span>
            ${v.events.length ? nothing : html`<span class="muted">Inget har hänt. Rörelser som kameran ser hamnar här med en bild.</span>`}
            ${v.events.slice(0, 8).map(
              (e) => html`<div class="ev">${e.image ? html`<img src=${img(e.id)} alt="" @error=${(ev: Event) => ((ev.target as HTMLElement).style.visibility = 'hidden')} />` : html`<i></i>`}
                <span><span class="muted">${clock(new Date(e.at))}</span> ${e.text}</span></div>`,
            )}
          </section>`}
    </aside>`;
  }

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
      .sw { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 48px; font-size: 17px; }
      .sw input { width: 26px; height: 26px; }
      .seg { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
      .seg .choice { min-height: 48px; border-radius: 12px; }
      .ev { display: flex; gap: 10px; align-items: center; min-height: 52px; border-top: 1px solid var(--divider); font-size: 15px; }
      .ev img, .ev i { width: 56px; height: 42px; border-radius: 8px; object-fit: cover; flex-shrink: 0; background: var(--surface2); }
      .big { font-size: 34px; font-weight: 300; }
      .hero { flex-grow: 1; align-items: center; justify-content: center; text-align: center; gap: 10px; }
      .hero .big { font-size: 40px; }
      .hero .shield { color: var(--text3); }
      .hero.armed .shield { color: var(--ok); }
      .pills { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin-top: 8px; }
      .pill { min-height: 44px; padding: 0 16px; border-radius: 22px; background: var(--surface2); display: inline-flex; align-items: center; gap: 8px; font-size: 16px; color: var(--text2); }
      .pill .dot { width: 10px; height: 10px; }
      video.test { width: 100%; aspect-ratio: 4 / 3; border-radius: 14px; object-fit: cover; transform: scaleX(-1); background: #000; }
      .evs { flex-grow: 1; min-height: 0; overflow: auto; gap: 4px; }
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
          ${s.vakt
            ? html`<section class="tile hero ${s.alarm === 'disarmed' ? '' : 'armed'}">
                <span class="shield">${SHIELD}</span>
                <span class="big">${s.alarm === 'arming' ? `Bortalarmet slås på om ${s.vakt.exitLeft ?? 0} s` : s.alarm === 'armed_away' ? 'Bortalarmet är på' : s.alarm === 'armed_night' ? 'Nattlarmet är på' : 'Larmet är av'}</span>
                <span class="muted" style="font-size:17px">${s.vakt.status}</span>
                <div class="pills">
                  <span class="pill"><i class="dot" style="background:${s.vakt.camera ? 'var(--ok)' : 'var(--text3)'}"></i>${s.vakt.camera ? 'Kameran redo' : 'Kameran av'}</span>
                  <span class="pill"><i class="dot" style="background:${s.vakt.phones.length ? 'var(--ok)' : 'var(--accent-text)'}"></i>${s.vakt.phones.length ? (s.vakt.phones.length === 1 ? 'En telefon får notis' : s.vakt.phones.length + ' telefoner får notis') : 'Ingen telefon får notis'}</span>
                  <span class="pill"><i class="dot" style="background:${s.vakt.events.length ? 'var(--accent-text)' : 'var(--ok)'}"></i>${s.vakt.events.length ? s.vakt.events.length + ' händelser' : 'Inga händelser'}</span>
                </div>
                ${s.vakt.error ? html`<span class="warm" style="font-size:15px">${s.vakt.error}</span>` : null}
              </section>`
            : html`<span class="muted">Avlarmning och upplåsning kräver kod eller telefon, aldrig bara rösten.</span>`}

          ${sec.checks.some((c) => !c.ok) || !s.vakt ? html`<section class="tile" aria-label="Claude kontrollerar huset" style="gap:4px">
            <div style="display:flex;align-items:center;gap:12px;margin-bottom:8px">${spark(22)}<span class="serif" style="font-size:22px">${title}</span></div>
            ${sec.checks.map(
              (c) => html`<div class="check">
                <span class="dot" style="background:${c.ok ? 'var(--ok)' : 'var(--accent-text)'}"></span>
                <span class="grow" style="font-size:18px">${c.text}</span>
                ${!c.ok && c.action ? html`<button class="btn2" @click=${() => a.fixCheck(c.id)}>${c.action}</button>` : null}
              </div>`,
            )}
          </section>` : null}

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

        ${s.vakt ? this.local() : html`<aside>
          ${sec.groups.map(
            (g) => html`<div class="grp"><span class="label">${g.label}</span><span style="font-size:17px" class=${g.warn ? 'warm' : ''}>${g.value}</span></div>`,
          )}
          <div class="grow"></div>
          <a class="more" href="#/larm">Så hanterar Claude ett larm <span style="color:var(--accent)">→</span></a>
        </aside>`}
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
