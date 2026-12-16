import { css, html, nothing } from 'lit';
import { unsafeSVG } from 'lit/directives/unsafe-svg.js';
import '../components/ch-codepad';
import { clock, deg, longDate } from '../data/format';
import { spark } from '../icons';
import { tokens } from '../styles';
import { View } from './base';

export function isNight(d: Date): boolean {
  const h = d.getHours();
  return h >= 22 || h < 6;
}

/** Kort rad från Claude i viloläget. Lugn, ingen detalj. */
export function restLine(cold: string[], night: boolean): string {
  if (cold.length === 0) return night ? 'Allt är lugnt i huset.' : 'Allt är lugnt.';
  const where = cold.length === 1 ? cold[0].toLowerCase() : `${cold.slice(0, -1).join(', ').toLowerCase()} och ${cold[cold.length - 1].toLowerCase()}`;
  return `Det har blivit kallt i ${where}. Jag berättar mer när ni vaknat.`;
}

const shield = (size = 56) => html`<svg width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M12 3 5 6v5.5c0 4.3 3 8 7 9.5 4-1.5 7-5.2 7-9.5V6z"/><path d="m9 12 2 2 4-4"/></svg>`;

/** Enkel vädersymbol i samma tunna stil som resten. */
function sky(code: number | null) {
  const p =
    code === null ? '' :
    code === 0 ? '<circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>' :
    code <= 2 ? '<circle cx="9" cy="9" r="3.5"/><path d="M9 2.5v1.5M2.5 9H4M4.4 4.4l1 1"/><path d="M8 19h9a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.5A2.8 2.8 0 0 0 8 19z"/>' :
    code <= 48 ? '<path d="M6 17h12a4 4 0 0 0 0-8 6 6 0 0 0-11.5 2A3 3 0 0 0 6 17z"/>' :
    code <= 67 || (code >= 80 && code <= 82) ? '<path d="M6 14h12a4 4 0 0 0 0-8 6 6 0 0 0-11.5 2A3 3 0 0 0 6 14z"/><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3"/>' :
    code <= 86 ? '<path d="M6 14h12a4 4 0 0 0 0-8 6 6 0 0 0-11.5 2A3 3 0 0 0 6 14z"/><path d="M8 18h.01M12 20h.01M16 18h.01M10 21.5h.01M14 21.5h.01"/>' :
    '<path d="M6 14h12a4 4 0 0 0 0-8 6 6 0 0 0-11.5 2A3 3 0 0 0 6 14z"/><path d="M12 14l-2 4h3l-2 4"/>';
  if (!p) return nothing;
  return html`<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${unsafeSVG(p)}</svg>`;
}

const firstSentence = (t: string) => {
  const m = t.match(/^(.+?[.!?])(\s|$)/);
  return (m ? m[1] : t).trim();
};

/**
 * Vila. Ett lugnt helskärmsläge som ändå säger det som är bra att veta:
 * klockan och vädret, en rad från Claude, dagens kalender, vem som är hemma
 * och det som pågår. På natten bara klockan, dämpat.
 * När det är larmat byts högerspalten mot larmet (samma utseende, ett annat innehåll):
 * bortalarmet kräver kod för att lämna vilan; nattlarmet går att väcka.
 */
export class ChVila extends View {
  static properties = { ...View.properties, coding: { state: true }, codeError: { state: true } };
  coding = false;
  codeError = '';

  static styles = [
    tokens,
    css`
      :host { display: block; }
      .wrap {
        width: 100%; height: 100%; box-sizing: border-box; position: relative; overflow: hidden;
        padding: 48px 60px 44px; display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 48px;
        color: #f3efe6; text-decoration: none; cursor: pointer;
        background: radial-gradient(1100px 700px at 12% 0%, rgba(217, 119, 87, 0.10), transparent 60%), linear-gradient(180deg, #171513 0%, #0f0e0c 100%);
      }
      .wrap.night { background: #0a0908; grid-template-columns: minmax(0, 1fr) 260px; }
      .wrap.armed { background: radial-gradient(1000px 700px at 85% 10%, rgba(127, 169, 138, 0.12), transparent 60%), linear-gradient(180deg, #131513 0%, #0c0d0c 100%); }
      .left { display: flex; flex-direction: column; min-width: 0; }
      .date { font-size: 20px; color: #a39e93; }
      .grow { flex-grow: 1; }
      .clock { font-weight: 200; font-size: 176px; line-height: 0.92; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
      .wx { display: flex; align-items: center; gap: 12px; font-size: 22px; color: #cfc9bd; margin-top: 18px; }
      .wx .span { color: #8e897f; }
      .say { display: flex; align-items: flex-start; gap: 14px; margin-top: 34px; max-width: 640px; }
      .say span.t { font-family: var(--serif); font-size: 25px; line-height: 1.4; color: #cfc9bd; }
      .right { display: flex; flex-direction: column; gap: 22px; min-width: 0; padding-top: 6px; }
      .sec { display: flex; flex-direction: column; gap: 10px; }
      .lbl { font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; color: #8e897f; }
      .row { display: flex; align-items: baseline; gap: 12px; font-size: 19px; color: #e7e2d7; min-width: 0; }
      .row .k { color: #8e897f; font-variant-numeric: tabular-nums; width: 52px; flex-shrink: 0; font-size: 17px; }
      .row .v { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .row .r { margin-left: auto; color: #a39e93; font-size: 17px; white-space: nowrap; }
      .soft { color: #8e897f; font-size: 17px; }
      .people { display: flex; flex-direction: column; gap: 10px; }
      .p { display: flex; align-items: center; gap: 12px; font-size: 19px; }
      .p i { width: 34px; height: 34px; border-radius: 17px; display: inline-flex; align-items: center; justify-content: center; font-style: normal; font-size: 15px; color: #1c1b19; flex-shrink: 0; }
      .p .w { color: #8e897f; font-size: 16px; margin-left: auto; }
      .p.away i { opacity: 0.45; }
      hr { border: 0; border-top: 1px solid rgba(255, 255, 255, 0.07); margin: 0; width: 100%; }
      .pills { position: absolute; top: 42px; right: 60px; display: flex; gap: 8px; }
      .pill { min-height: 36px; padding: 0 14px; border-radius: 18px; background: rgba(255, 255, 255, 0.05); color: #b7b2a6; font-size: 15px; display: inline-flex; align-items: center; gap: 8px; }
      .pill .d { width: 8px; height: 8px; border-radius: 4px; background: #7fa98a; }
      /* Larmet i högerspalten */
      .guard { align-items: flex-start; gap: 14px; }
      .guard .shield { color: #7fa98a; }
      .guard .mode { font-size: 32px; font-weight: 300; line-height: 1.15; }
      .guard .since { font-size: 17px; color: #8e897f; margin-top: -6px; }
      .st { display: flex; flex-direction: column; gap: 12px; margin-top: 10px; width: 100%; }
      .st span { display: flex; align-items: center; gap: 10px; font-size: 17px; color: #cfc9bd; }
      .st i { width: 9px; height: 9px; border-radius: 5px; background: #6f6a62; flex-shrink: 0; }
      .st i.on { background: #7fa98a; box-shadow: 0 0 0 4px rgba(127, 169, 138, 0.18); }
      .st i.warn { background: #e5897a; }
      .exit { font-size: 112px; font-weight: 200; font-variant-numeric: tabular-nums; line-height: 1; color: #f3efe6; }
      .hint { position: absolute; bottom: 26px; left: 60px; font-size: 15px; color: #6f6a62; }
      .padwrap { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: #0f0e0c; }
      .pad { width: 420px; }
    `,
  ];

  private async onCode(e: CustomEvent<string>) {
    const ok = await this.actions.setAlarm('disarmed', e.detail);
    if (ok) {
      this.coding = false;
      this.codeError = '';
      location.hash = '#/hem';
    } else this.codeError = 'Fel kod. Försök igen.';
  }

  private left(night: boolean, line: string) {
    const s = this.state;
    const w = s.weather;
    const clockColor = night ? '#9c6650' : '#f3efe6';
    return html`<div class="left">
      <div class="date" style=${night ? 'color:#6b5248' : ''}>${longDate(s.now)}</div>
      <div class="grow"></div>
      <div class="clock" style="color:${clockColor}">${clock(s.now)}</div>
      ${s.outdoor !== null
        ? html`<div class="wx" style=${night ? 'color:#7d5e52' : ''}>${sky(w?.code ?? null)}<span>${deg(s.outdoor)}${w?.word ? ` · ${w.word}` : ''}</span>
            ${!night && w && w.min !== null && w.max !== null && w.min !== w.max ? html`<span class="span">${deg(w.min)} till ${deg(w.max)} resten av dagen</span>` : nothing}</div>`
        : nothing}
      ${night || !line ? nothing : html`<div class="say"><span style="margin-top:8px">${spark(22)}</span><span class="t">${line}</span></div>`}
    </div>`;
  }

  private glance() {
    const s = this.state;
    const nowHm = clock(s.now);
    const upcoming = s.calendar.today.filter((e) => !/^\d\d:\d\d$/.test(e.time) || e.time >= nowHm).slice(0, 3);
    const people = (s.people ?? []).slice(0, 4);
    const going = s.nowItems.filter((n) => n.name !== 'Ute').slice(0, 3);
    return html`<div class="right">
      <div class="sec">
        <span class="lbl">I dag</span>
        ${upcoming.length
          ? upcoming.map((e) => html`<div class="row"><span class="k">${e.time}</span><span class="v">${e.title}</span></div>`)
          : html`<span class="soft">${s.calendar.tomorrow.length ? `Inget mer i dag. I morgon ${s.calendar.tomorrow[0].time} ${s.calendar.tomorrow[0].title.toLowerCase()}.` : 'Inget i kalendern.'}</span>`}
      </div>
      ${people.length
        ? html`<hr /><div class="sec"><span class="lbl">Familjen</span><div class="people">
            ${people.map((p) => html`<div class="p ${p.where === 'hemma' ? '' : 'away'}"><i style="background:${p.color}">${p.initial}</i>${p.name}<span class="w">${p.where === 'hemma' ? 'hemma' : p.where === 'borta' ? p.text.replace(/^Borta · /, '').replace(/ bort$/, '') : '–'}</span></div>`)}
          </div></div>`
        : nothing}
      ${going.length
        ? html`<hr /><div class="sec"><span class="lbl">Just nu</span>
            ${going.map((n) => html`<div class="row"><span class="v">${n.name}</span><span class="r">${n.value}</span></div>`)}</div>`
        : nothing}
    </div>`;
  }

  /** Natten: bara det som rör morgondagen, dämpat. */
  private nightCol() {
    const s = this.state;
    const t = s.calendar.tomorrow.slice(0, 3);
    return html`<div class="right" style="justify-content:flex-end;opacity:.55">
      <div class="sec">
        <span class="lbl">I morgon</span>
        ${t.length ? t.map((e) => html`<div class="row"><span class="k">${e.time}</span><span class="v">${e.title}</span></div>`) : html`<span class="soft">Inget inbokat.</span>`}
      </div>
      <hr />
      <div class="sec"><span class="lbl">Larmet</span><span class="soft">Av · tryck och välj Natt i Trygghet</span></div>
    </div>`;
  }

  private guardCol() {
    const s = this.state;
    const v = s.vakt;
    const away = s.alarm === 'armed_away' || s.alarm === 'arming';
    const since = v ? new Date(v.since) : s.now;
    if (s.alarm === 'arming' && v?.exitLeft !== null && v?.exitLeft !== undefined)
      return html`<div class="right guard">
        <span class="shield" style="color:#b7b2a6">${shield()}</span>
        <span class="mode">Bortalarmet slås på om</span>
        <span class="exit">${v.exitLeft}</span>
        <span class="since">sekunder. Gå ut i lugn och ro; kameran börjar vaka sedan.</span>
      </div>`;
    const events = (v?.events ?? []).filter((e) => e.at >= (v?.since ?? 0));
    return html`<div class="right guard">
      <span class="shield">${shield()}</span>
      <span class="mode">${away ? 'Bortalarmet är på' : 'Nattlarmet är på'}</span>
      <span class="since">sedan ${clock(since)}${since.toDateString() !== s.now.toDateString() ? ` ${longDate(since).toLowerCase()}` : ''}</span>
      <div class="st">
        ${v ? html`<span><i class=${v.camera && v.ok ? 'on' : v.camera ? 'warn' : ''}></i>${v.camera ? v.status : 'Kameran vakar inte'}</span>` : nothing}
        ${v?.available ? html`<span><i class=${v.phones.length ? 'on' : 'warn'}></i>${v.phones.length ? `${v.phones.length === 1 ? 'En telefon' : v.phones.length + ' telefoner'} får notis` : 'Ingen telefon får notis'}</span>` : nothing}
        <span><i class=${events.length ? 'warn' : 'on'}></i>${events.length ? `${events.length} ${events.length === 1 ? 'händelse' : 'händelser'}` : 'Inga händelser'}</span>
      </div>
    </div>`;
  }

  render() {
    const s = this.state;
    const armed = s.alarm === 'armed_away' || s.alarm === 'armed_night' || s.alarm === 'arming';
    const away = s.alarm === 'armed_away' || s.alarm === 'arming';
    if (this.coding)
      return html`<div class="padwrap"><div class="pad"><ch-codepad inline .heading=${'Ange koden för att stänga av larmet.'} .error=${this.codeError}
          @code=${this.onCode} @cancel=${() => ((this.coding = false), (this.codeError = ''))}></ch-codepad></div></div>`;
    const night = (s.rest ? s.rest.night : isNight(s.now)) && !armed;
    const cold = s.rooms.filter((r) => r.warm && !r.isMachines).map((r) => r.name);
    const line = s.brief.text ? firstSentence(s.brief.text) : restLine(cold, night);
    const tap = () => (armed && away ? (this.coding = true) : (location.hash = '#/hem'));
    return html`<div class="wrap ${night ? 'night' : ''} ${armed ? 'armed' : ''}" role="button" aria-label=${armed && away ? 'Stäng av larmet med koden' : 'Väck skärmen'} @click=${tap}>
      ${this.left(night, armed ? '' : line)}
      ${armed ? this.guardCol() : night ? this.nightCol() : this.glance()}
      ${armed ? html`<div class="hint">${away ? 'Tryck för att stänga av med koden' : 'Tryck för att använda panelen'}</div>` : nothing}
    </div>`;
  }
}
customElements.define('ch-vila', ChVila);
