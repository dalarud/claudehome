import { css, html } from 'lit';
import type { DeviceView } from '../data/model';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

/** 3 · Hem */
export class ChHem extends View {
  static styles = [
    tokens,
    shared,
    css`
      .brief { background: var(--surface); border-radius: 24px; padding: 22px 24px; display: flex; align-items: center; gap: 20px; }
      .brief p { flex-grow: 1; font-size: 24px; line-height: 1.4; }
      .brief .actions { display: flex; gap: 8px; flex-shrink: 0; }
      .scenes { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
      .scenes .choice { min-height: 64px; }
      .grid { flex-grow: 1; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; min-height: 0; }
      .big { font-size: 56px; font-weight: 300; line-height: 1.15; }
      .light {
        min-height: 56px; padding: 0 16px; border-radius: 14px; border: none; background: var(--surface2); color: var(--text);
        display: flex; justify-content: space-between; align-items: center; font-size: 17px; cursor: pointer;
      }
      .light[aria-pressed='true'] { background: var(--text); color: var(--bg); }
      .light span:last-child { font-size: 15px; }
      .now { min-height: 58px; display: flex; flex-direction: column; justify-content: center; gap: 2px; border-top: 1px solid var(--divider); }
      .now .top { display: flex; justify-content: space-between; font-size: 17px; }
      .alarm { font-size: 28px; font-weight: 300; margin: 6px 0 4px; }
      .dev { min-height: 64px; display: flex; align-items: center; justify-content: space-between; gap: 8px; border-top: 1px solid var(--divider); }
      .dev .txt { display: flex; flex-direction: column; min-width: 0; }
      .dev .nm { font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .dev .st { font-size: 15px; color: var(--text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .dev .st.on { color: var(--ok); }
      .dev .btn2 { min-height: 48px; padding: 0 14px; font-size: 15px; flex-shrink: 0; }
    `,
  ];

  private busy = '';

  private async press(d: DeviceView, key: string) {
    this.busy = d.id + key;
    this.requestUpdate();
    await this.actions.deviceControl?.(d.id, key);
    this.busy = '';
    this.requestUpdate();
  }

  /** Det viktigaste i huset just nu: det som är igång först, sedan laddaren, tv:n och tvätten. */
  private homeTile(devices: DeviceView[]) {
    const rank = (d: DeviceView) => (d.running ? 0 : d.active ? 1 : 2) * 10 + Math.max(0, ['laddare', 'tv', 'tvatt', 'tork', 'disk', 'dammsugare'].indexOf(d.kind) + 1 || 9);
    const top = [...devices].filter((d) => d.kind !== 'foremal').sort((a, b) => rank(a) - rank(b)).slice(0, 5);
    const on = devices.filter((d) => d.active).length;
    return html`<div class="tile" style="gap:0">
      <div style="display:flex;justify-content:space-between;margin-bottom:8px">
        <a class="label" href="#/hemmet">Hemmet</a><span class="muted">${on ? `${on} igång` : 'Allt står still'}</span>
      </div>
      ${top.map((d) => {
        const c = d.controls.find((x) => x.primary) ?? d.controls[0];
        return html`<div class="dev">
          <a class="txt" href="#/hemmet"><span class="nm">${d.name}</span><span class="st ${d.active ? 'on' : ''}">${d.state || d.note || d.kindLabel}</span></a>
          ${c
            ? c.href
              ? html`<a class="btn2" href=${c.href} @click=${() => void this.actions.deviceControl?.(d.id, c.key)}>${c.label}</a>`
              : html`<button class="btn2" ?disabled=${this.busy === d.id + c.key} @click=${() => this.press(d, c.key)}>${this.busy === d.id + c.key ? '…' : c.label}</button>`
            : null}
        </div>`;
      })}
      <div class="grow"></div>
      <a class="btn2" href="#/hemmet" style="margin-top:8px">Allt i Hemmet</a>
    </div>`;
  }

  render() {
    const s = this.state;
    const a = this.actions;
    const lit = s.homeLights.filter((l) => l.on).length;
    const asking = !!s.brief.proposal && !s.brief.answered;
    // Står enheterna redan i Hemmet-rutan visas de inte två gånger.
    const shown = new Set(!s.homeLights.length && s.devices ? s.devices.map((d) => d.name) : []);
    const now = s.nowItems.filter((n) => !shown.has(n.name));
    return html`<div class="screen">
      ${this.header('hem')}
      <section class="brief" aria-label="Claude">
        ${spark(28)}
        <p class="serif">${s.brief.text}</p>
        ${asking
          ? html`<div class="actions">
              <button class="btn1" @click=${() => a.answerBrief(true)}>Ja, gör det</button>
              <a class="btn2" href="#/dagboken">Varför?</a>
            </div>`
          : null}
      </section>

      ${s.scenes.length
        ? html`<div class="scenes" role="group" aria-label="Lägen för hela huset">
            ${s.scenes.map(
              (name) => html`<button class="choice" aria-pressed=${s.scene === name ? 'true' : 'false'}
                @click=${() => a.pickScene(name)}>${name}</button>`,
            )}
          </div>`
        : null}

      <div class="grid">
        <a href="#/varme" class="tile" style="gap:4px">
          <span class="label">Värme · styrs efter elpriset</span>
          <span class="big">${s.homeHeat.main}</span>
          <span style="font-size:16px" class="soft">${s.homeHeat.mainLabel}</span>
          <div class="grow"></div>
          ${s.homeHeat.rows.map(
            (r) => html`<div class="row"><span>${r.name}</span><span class=${r.warm ? 'warm' : 'soft'}>${r.value}</span></div>`,
          )}
        </a>

        ${!s.homeLights.length && s.devices ? this.homeTile(s.devices) : html`<div class="tile" style="gap:8px">
          <div style="display:flex;justify-content:space-between">
            <span class="label">Ljus</span><span class="muted">${lit === 0 ? 'Allt släckt' : `${lit} tända`}</span>
          </div>
          ${s.homeLights.map(
            (l) => html`<button class="light" aria-pressed=${l.on ? 'true' : 'false'} @click=${() => a.toggleLight(l.id)}>
              <span>${l.name}</span><span>${l.on ? `${l.level} %` : 'Av'}</span>
            </button>`,
          )}
          <div class="grow"></div>
          <button class="btn2" @click=${() => a.allLightsOff()}>Släck allt</button>
        </div>`}

        <div class="tile" style="gap:2px">
          <span class="label" style="margin-bottom:8px">Pågår nu</span>
          ${now.length === 0 ? html`<span class="muted">Inget just nu</span>` : null}
          ${now.map(
            (n) => html`<div class="now">
              <span class="top"><span>${n.name}</span><span class="tabnum">${n.value}</span></span>
              <span class="muted">${n.note}</span>
            </div>`,
          )}
        </div>

        <a href="#/trygghet" class="tile" style="gap:4px">
          <span class="label">Trygghet</span>
          <span class="alarm">${alarmText(s.alarm)}</span>
          ${s.security.summaryRows.map(
            (r) => html`<div class="row"><span>${r.name}</span><span class=${r.warn ? 'warm' : 'soft'}>${r.value}</span></div>`,
          )}
          <div class="grow"></div>
          <span class="muted">${s.security.calm}</span>
        </a>
      </div>
    </div>`;
  }
}

function alarmText(a: string) {
  return a === 'armed_night' ? 'Nattlarm på' : a === 'armed_away' ? 'Bortalarm på' : a === 'disarmed' ? 'Larm av' : 'Larmet går';
}

customElements.define('ch-hem', ChHem);
