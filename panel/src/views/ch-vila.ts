import { css, html, nothing } from 'lit';
import { unsafeSVG } from 'lit/directives/unsafe-svg.js';
import '../components/ch-codepad';
import { clock, deg, longDate } from '../data/format';
import { kindIcon, spark } from '../icons';
import { tokens } from '../styles';
import { View } from './base';
import { kokOppna, kokRamBilder } from '../data/kok';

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
      /* Modulär urtavla (som HomeView/StandBy): klocka med väder till vänster, en Smart Stack och små rutor till höger. */
      .wrap.mod { grid-template-columns: minmax(0, 1fr) 410px; gap: 40px; padding: 40px 44px 40px 56px; }
      .mod .clock { font-size: 156px; }
      .hours { display: flex; gap: 26px; margin-top: 26px; }
      .hr { display: flex; flex-direction: column; align-items: center; gap: 6px; color: #cfc9bd; font-size: 19px; font-variant-numeric: tabular-nums; }
      .hr .h { color: #8e897f; font-size: 15px; }
      .hr svg { width: 26px; height: 26px; }
      .mod .say { margin-top: 28px; }
      .mod .right { gap: 14px; padding-top: 0; height: 100%; }
      .card { background: rgba(255, 255, 255, 0.045); border-radius: 26px; padding: 20px 22px; position: relative; overflow: hidden; }
      .stack { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 12px; }
      .stack .lbl { display: flex; align-items: center; gap: 8px; }
      .dots { position: absolute; right: 18px; top: 22px; display: flex; gap: 6px; }
      .dots i { width: 6px; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.16); }
      .dots i.on { background: rgba(255, 255, 255, 0.6); }
      .foto { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
      .fotolbl { position: absolute; left: 0; right: 0; bottom: 0; padding: 40px 22px 18px; background: linear-gradient(transparent, rgba(0, 0, 0, 0.6)); color: #e7e2d7; }
      .music { display: flex; gap: 16px; align-items: center; }
      .music img, .music .art { width: 150px; height: 150px; border-radius: 16px; object-fit: cover; background: rgba(255, 255, 255, 0.06); flex-shrink: 0; display: flex; align-items: center; justify-content: center; color: #8e897f; }
      .music .t { font-size: 24px; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
      .music .a { font-size: 17px; color: #a39e93; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .bar { height: 4px; border-radius: 2px; background: rgba(255, 255, 255, 0.1); overflow: hidden; margin-top: auto; }
      .bar i { display: block; height: 100%; background: #f3efe6; border-radius: 2px; }
      .dev { font-size: 15px; color: #8e897f; display: flex; align-items: center; gap: 8px; }
      .dev .d { width: 7px; height: 7px; border-radius: 4px; background: #7fa98a; }
      .ev { display: flex; gap: 14px; align-items: baseline; font-size: 20px; min-width: 0; }
      .ev .k { color: #d97757; font-variant-numeric: tabular-nums; width: 56px; flex-shrink: 0; font-size: 18px; }
      .ev .v { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .big { font-size: 46px; font-weight: 300; line-height: 1; font-variant-numeric: tabular-nums; }
      .big small { font-size: 18px; color: #a39e93; margin-left: 6px; }
      .spark { display: flex; align-items: flex-end; gap: 3px; height: 70px; margin-top: auto; }
      .spark i { flex: 1; border-radius: 2px; background: rgba(255, 255, 255, 0.16); min-height: 3px; }
      .spark i.cheap { background: rgba(127, 169, 138, 0.55); }
      .spark i.dear { background: rgba(217, 119, 87, 0.55); }
      .spark i.now { background: #f3efe6; }
      .tick { display: flex; justify-content: space-between; font-size: 13px; color: #6f6a62; font-variant-numeric: tabular-nums; }
      .mini { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
      .mini .card { height: 136px; padding: 16px 18px; display: flex; flex-direction: column; gap: 4px; }
      .mini .lbl { font-size: 12px; }
      .mini .v { font-size: 30px; font-weight: 300; line-height: 1.1; font-variant-numeric: tabular-nums; margin-top: auto; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .mini .n { font-size: 15px; color: #8e897f; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .mini .ok { color: #9cc2a5; }
      .mini .warn { color: #e5a08f; }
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

  /** Nästa väckning inom ett dygn, som på en sängklocka. */
  private nextAlarm(): string {
    const now = this.state.now.getTime();
    const next = (this.state.vack?.list ?? []).map((v) => v.next).filter((t): t is number => !!t && t - now < 24 * 3600_000).sort((a, b) => a - b)[0];
    return next ? ` · väckning ${new Date(next).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}` : '';
  }

  private left(night: boolean, line: string, mod = false) {
    const s = this.state;
    const w = s.weather;
    const clockColor = night ? '#9c6650' : '#f3efe6';
    return html`<div class="left">
      <div class="date" style=${night ? 'color:#6b5248' : ''}>${longDate(s.now)}${this.nextAlarm()}</div>
      <div class="grow"></div>
      <div class="clock" style="color:${clockColor}">${clock(s.now)}</div>
      ${s.outdoor !== null
        ? html`<div class="wx" style=${night ? 'color:#7d5e52' : ''}>${sky(w?.code ?? null)}<span>${deg(s.outdoor)}${w?.word ? ` · ${w.word}` : ''}</span>
            ${!night && w && w.min !== null && w.max !== null && w.min !== w.max ? html`<span class="span">${deg(w.min)} till ${deg(w.max)} resten av dagen</span>` : nothing}</div>`
        : nothing}
      ${mod && !night ? this.hours() : nothing}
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

  /** Små rutor (komplikationer): det man annars går fram för att kolla. */
  private minis() {
    const s = this.state;
    const temps = s.rooms.filter((r) => !r.isMachines && r.key !== 'ute' && typeof r.temp === 'number').map((r) => r.temp as number);
    const inne = temps.length ? temps.reduce((a, b) => a + b, 0) / temps.length : null;
    const cold = s.rooms.filter((r) => r.warm && !r.isMachines);
    const out: { lbl: string; v: string; n: string; cls?: string }[] = [];
    if (inne !== null) out.push({ lbl: 'Inne', v: deg(inne), n: cold.length ? `Kallt i ${cold[0].name.toLowerCase()}` : 'Jämnt i huset', cls: cold.length ? 'warn' : '' });
    const p = s.heat.prices;
    const cur = p[s.heat.nowHour];
    if (typeof cur === 'number') {
      const day = p.filter((x): x is number => typeof x === 'number');
      const avg = day.reduce((a, b) => a + b, 0) / day.length;
      const word = cur < avg * 0.85 ? 'billigt nu' : cur > avg * 1.2 ? 'dyrt nu' : 'normalt';
      out.push({ lbl: 'Elpris', v: `${(cur / 100).toFixed(2).replace('.', ',')} kr`, n: word, cls: word === 'billigt nu' ? 'ok' : word === 'dyrt nu' ? 'warn' : '' });
    }
    const alarm = s.alarm === 'disarmed' || s.alarm === 'unknown' ? null : s.alarm;
    const home = (s.people ?? []).filter((x) => x.where === 'hemma').length;
    out.push({ lbl: 'Larmet', v: alarm ? 'På' : 'Av', n: alarm === 'armed_night' ? 'Nattlarm' : alarm ? 'Bortalarm' : home ? `${home} hemma` : 'Slå på i Trygghet', cls: alarm ? 'ok' : '' });
    for (const it of s.nowItems) {
      if (out.length >= 4) break;
      if (/^(Ute|Musik|Elpris)/i.test(it.name)) continue;
      const parts = it.value.split(' · ');
      out.push({ lbl: it.name, v: parts.find((x) => /%|\d/.test(x)) ?? parts[0], n: parts.filter((x) => x !== (parts.find((y) => /%|\d/.test(y)) ?? parts[0])).join(' · ') || it.note });
    }
    if (out.length < 4 && s.outdoor !== null) out.push({ lbl: 'Ute', v: deg(s.outdoor), n: s.weather?.word ?? '' });
    return html`<div class="mini">${out.slice(0, 4).map((c) => html`<div class="card"><span class="lbl">${c.lbl}</span><span class="v ${c.cls ?? ''}">${c.v}</span><span class="n">${c.n}</span></div>`)}</div>`;
  }

  private stackPick = 0;

  /** Smart Stack: ett kort i taget som byter av sig självt (tryck för nästa). Musiken först när den spelar. */
  private stack() {
    const s = this.state;
    const cards: { key: string; body: unknown }[] = [];
    const m = s.music?.now;
    if (m && m.track && m.playing) {
      const pct = m.durationMs ? Math.min(100, (m.progressMs / m.durationMs) * 100) : 0;
      cards.push({
        key: 'musik',
        body: html`<span class="lbl">Spelas nu</span>
          <div class="music">${m.image ? html`<img src=${m.image} alt="" />` : html`<span class="art">${kindIcon('hogtalare', 40)}</span>`}
            <div style="min-width:0;display:flex;flex-direction:column;gap:6px"><span class="t">${m.track}</span><span class="a">${m.artist}</span>
              ${m.device ? html`<span class="dev"><i class="d"></i>${m.device.name}</span>` : nothing}</div></div>
          <div class="bar"><i style="width:${pct}%"></i></div>`,
      });
    }
    // Bildramen: foton som skickats från telefonerna (de senaste dagarna, och de som lagts i ramen).
    const foton = kokRamBilder(s.now.getTime());
    if (foton.length) {
      const f = foton[Math.floor(s.now.getTime() / 36_000) % foton.length];
      cards.push({
        key: `foto:${f.id}`,
        body: html`<img class="foto" src=${f.src} alt=${f.titel} /><span class="lbl fotolbl">${f.titel}</span>`,
      });
    }
    const nowHm = clock(s.now);
    const today = s.calendar.today.filter((e) => !/^\d\d:\d\d$/.test(e.time) || e.time >= nowHm);
    const evs = today.length ? today : s.calendar.tomorrow;
    if (evs.length) cards.push({
      key: 'kalender',
      body: html`<span class="lbl">${today.length ? 'I dag' : 'I morgon'}</span>
        ${evs.slice(0, 4).map((e) => html`<div class="ev"><span class="k">${e.time}</span><span class="v">${e.title}</span></div>`)}`,
    });
    const p = s.heat.prices;
    if (p.some((x) => typeof x === 'number')) {
      const nums = p.map((x) => (typeof x === 'number' ? x : 0));
      const max = Math.max(...nums, 1);
      const sorted = [...nums].filter((x) => x > 0).sort((a, b) => a - b);
      const lo = sorted[Math.floor(sorted.length * 0.25)] ?? 0;
      const hi = sorted[Math.floor(sorted.length * 0.8)] ?? max;
      const cur = p[s.heat.nowHour];
      const mn = Math.min(...nums.filter((x) => x > 0));
      const hgt = (x: number) => (x ? 12 + ((x - mn) / Math.max(1, max - mn)) * 88 : 4);
      // Billigaste tre timmarna i följd som är kvar i dag.
      let best = -1;
      let bestSum = Infinity;
      for (let h = s.heat.nowHour; h + 3 <= 24; h++) {
        const w = p.slice(h, h + 3);
        if (w.some((x) => typeof x !== 'number')) continue;
        const sum = (w as number[]).reduce((a, b) => a + b, 0);
        if (sum < bestSum) (bestSum = sum), (best = h);
      }
      const two = (h: number) => String(h % 24).padStart(2, '0');
      const cheapLine = best < 0 ? '' : best === s.heat.nowHour ? 'Billigast just nu och de närmaste timmarna.' : `Billigast resten av dagen kl ${two(best)}–${two(best + 3)}.`;
      cards.push({
        key: 'el',
        body: html`<span class="lbl">Elpriset i dag</span>
          <span class="big">${typeof cur === 'number' ? (cur / 100).toFixed(2).replace('.', ',') : '–'}<small>kr/kWh nu</small></span>
          ${cheapLine ? html`<span class="soft">${cheapLine}</span>` : nothing}
          <div class="spark">${nums.map((x, h) => html`<i class=${h === s.heat.nowHour ? 'now' : x && x <= lo ? 'cheap' : x >= hi ? 'dear' : ''} style="height:${hgt(x)}%"></i>`)}</div>
          <div class="tick"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>`,
      });
    }
    const people = s.people ?? [];
    if (people.length)
      cards.push({
        key: 'familj',
        body: html`<span class="lbl">Familjen</span><div class="people">
          ${people.slice(0, 4).map((x) => html`<div class="p ${x.where === 'hemma' ? '' : 'away'}"><i style="background:${x.color}">${x.initial}</i>${x.name}<span class="w">${x.where === 'hemma' ? 'hemma' : x.where === 'borta' ? x.text.replace(/^Borta · /, '').replace(/ bort$/, '') : '–'}</span></div>`)}</div>`,
      });
    if (!cards.length) cards.push({ key: 'lugnt', body: html`<span class="lbl">Huset</span><span class="big" style="font-size:34px">Allt är lugnt.</span><span class="soft">Inget i kalendern, ingen musik och inget som pågår.</span>` });
    const i = (Math.floor(s.now.getTime() / 12_000) + this.stackPick) % cards.length;
    const card = cards[i];
    const tap = (e: Event) => {
      e.stopPropagation();
      if (card.key === 'musik') location.hash = '#/musik';
      else if (card.key.startsWith('foto:')) {
        kokOppna(card.key.slice(5));
        location.hash = '#/kok';
      }
      else this.stackPick++;
      this.requestUpdate();
    };
    return html`<div class="card stack" role="button" aria-label="Nästa kort" @click=${tap}>
      ${cards.length > 1 ? html`<span class="dots">${cards.map((_, j) => html`<i class=${j === i ? 'on' : ''}></i>`)}</span>` : nothing}
      ${card.body}
    </div>`;
  }

  private hours() {
    const hs = this.state.weather?.hours ?? [];
    if (!hs.length) return nothing;
    return html`<div class="hours">${hs.map((x) => html`<div class="hr"><span class="h">${String(x.h).padStart(2, '0')}</span>${sky(x.code)}<span>${Math.round(x.t)}°</span></div>`)}</div>`;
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
    const mod = !armed && !night && (s.rest?.face ?? 'modular') === 'modular';
    return html`<div class="wrap ${night ? 'night' : ''} ${armed ? 'armed' : ''} ${mod ? 'mod' : ''}" role="button" aria-label=${armed && away ? 'Stäng av larmet med koden' : 'Väck skärmen'} @click=${tap}>
      ${this.left(night, armed ? '' : line, mod)}
      ${armed ? this.guardCol() : night ? this.nightCol() : mod ? html`<div class="right">${this.stack()}${this.minis()}</div>` : this.glance()}
      ${armed ? html`<div class="hint">${away ? 'Tryck för att stänga av med koden' : 'Tryck för att använda panelen'}</div>` : nothing}
    </div>`;
  }
}
customElements.define('ch-vila', ChVila);
