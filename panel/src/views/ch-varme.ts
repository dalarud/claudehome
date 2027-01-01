import { css, html, nothing } from 'lit';
import { buildPoolPlan } from '../heat/poolplan';
import { monthName, num } from '../data/format';
import { spark } from '../icons';
import type { Usage, UsageSuggestion } from '../data/model';
import { shared, tokens } from '../styles';
import { View } from './base';

const CODE_COLOR: Record<string, string> = { n: '#4A4743', p: '#D97757', s: '#7E9CC4', v: '#E8D9B0' };

export function barColor(p: number): string {
  return p >= 200 ? '#E8946A' : p < 80 ? '#7FA08A' : '#6E6A62';
}

/** Dyraste sammanhängande timmen, t.ex. "dyrast 18–19". */
export function priciest(prices: (number | null)[]): string {
  let best = -1;
  let bi = -1;
  prices.forEach((p, i) => {
    if (p !== null && p > best) {
      best = p;
      bi = i;
    }
  });
  return bi < 0 ? '' : `dyrast ${bi}–${bi + 1}`;
}

/** 11 · Värme och elpris */
export class ChVarme extends View {
  static properties = { ...View.properties, sheet: { state: true } };
  sheet = false;
  static styles = [
    tokens,
    shared,
    css`
      .wrap { flex-grow: 1; display: flex; gap: 28px; min-height: 0; }
      main { flex-grow: 1; display: flex; flex-direction: column; gap: 14px; min-width: 0; }
      aside { width: 380px; flex-shrink: 0; display: flex; flex-direction: column; gap: 14px; min-height: 0; }
      .plan p { font-size: 22px; line-height: 1.42; }
      .bars { height: 130px; display: grid; grid-template-columns: repeat(24, minmax(0, 1fr)); gap: 4px; align-items: end; margin-top: 6px; }
      .bars div { border-radius: 4px 4px 0 0; outline-offset: 2px; }
      .axis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); font-size: 14px; color: var(--text3); }
      .cells { display: grid; grid-template-columns: repeat(24, minmax(0, 1fr)); gap: 4px; margin-top: 4px; }
      .cells div { height: 22px; border-radius: 4px; }
      .legend { display: flex; gap: 20px; flex-wrap: wrap; font-size: 15px; color: var(--text2); margin-top: 4px; }
      .legend span { display: flex; align-items: center; gap: 8px; }
      .legend i { width: 14px; height: 14px; border-radius: 3px; display: inline-block; }
      .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
      .stats .tile { padding: 16px 20px; gap: 2px; }
      .stats .v { font-size: 28px; font-weight: 300; }
      .mode { min-height: 58px; padding: 0 18px; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 2px; text-align: left; }
      .mode .t { font-size: 18px; font-weight: 500; }
      .mode .sub { font-size: 15px; }
      .rr { min-height: 52px; display: flex; align-items: center; justify-content: space-between; gap: 12px; border-top: 1px solid var(--divider); }
      .rr .v { font-size: 22px; font-weight: 300; }
      .status { font-size: 15px; color: var(--text3); margin-left: auto; align-self: center; }
      .use { flex-shrink: 0; min-height: 72px; padding: 10px 18px; border-radius: 18px; border: 1px solid var(--line); background: transparent; color: var(--text);
        display: flex; flex-direction: column; align-items: flex-start; gap: 3px; text-align: left; cursor: pointer; font: inherit; }
      .use .t { font-size: 18px; font-weight: 500; }
      .note { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
      .use .sub { font-size: 15px; color: var(--text2); }
      :host { position: relative; display: block; }
      .scrim { position: absolute; inset: 0; background: rgba(20, 19, 18, 0.8); display: flex; align-items: center; justify-content: center; z-index: 10; }
      .sheet { width: 820px; max-height: 92%; overflow: auto; background: var(--surface); border-radius: 26px; padding: 26px 28px; display: flex; flex-direction: column; gap: 14px; }
      .sheet h1 { font-size: 28px; font-weight: 400; margin: 0; }
      .sug { border-top: 1px solid var(--divider); padding-top: 14px; display: flex; flex-direction: column; gap: 6px; }
      .sug .t { font-size: 19px; font-weight: 500; display: flex; align-items: center; gap: 10px; }
      .sug p { margin: 0; font-size: 16px; line-height: 1.45; color: var(--text2); }
      .sug .meta { font-size: 15px; color: var(--text3); }
      .chip { font-size: 13px; font-weight: 500; padding: 3px 9px; border-radius: 9px; background: var(--surface2); color: var(--text2); }
      .chip.varning { background: #5A3A2C; color: #F3D3C0; }
      .pool { height: 12px; display: grid; grid-template-columns: repeat(24, minmax(0, 1fr)); gap: 2px; }
      .pool div { border-radius: 3px; }
      .hw { height: 56px; display: grid; grid-template-columns: repeat(24, minmax(0, 1fr)); gap: 3px; align-items: end; }
      .hw div { background: #E8D9B0; border-radius: 3px 3px 0 0; }
    `,
  ];

  render() {
    const s = this.state;
    const a = this.actions;
    const h = s.heat;
    const prices = h.prices.slice(0, 24);
    const max = Math.max(1, ...prices.map((p) => p ?? 0));
    const nowPrice = prices[h.nowHour];
    const codes = h.codes.padEnd(24, 'n').slice(0, 24);
    const approveLabel = h.approved || h.status === 'aktiv' ? 'Planen gäller i dag' : 'Kör den här planen';
    return html`<div class="screen">
      ${this.header('varme')}
      <div class="wrap">
        <main>
          <section class="tile plan" aria-label="Claudes plan för i dag" style="gap:14px">
            <div class="claude-line">${spark(24)}<p class="serif">${h.text}</p></div>
            <div style="display:flex;gap:10px;padding-left:38px">
              <button class="btn1" ?disabled=${h.approved || h.status === 'aktiv' || h.status === 'av'} @click=${() => a.approvePlan()}>${approveLabel}</button>
              <a class="btn2" href="#/dagboken">Hur räknar du?</a>
              <span class="status">${statusText(h.status, h.shadow)}</span>
            </div>
          </section>

          <section class="tile" aria-label="Elpris och värmeplan i dag" style="gap:8px">
            <div style="display:flex;justify-content:space-between;align-items:baseline">
              <span class="label">Elpris i dag, öre/kWh</span>
              <span style="font-size:15px" class="soft">Nu ${nowPrice ?? '–'} öre · ${priciest(prices)}</span>
            </div>
            <div class="bars">
              ${prices.map(
                (p, i) => html`<div style="height:${Math.max(4, Math.round(((p ?? 0) / max) * 130))}px;background:${p === null ? '#34322F' : barColor(p)};outline:${i === h.nowHour ? '2px solid #F3EFE6' : 'none'}"></div>`,
              )}
            </div>
            <div class="axis"><span>00</span><span>06</span><span>12</span><span>18</span></div>
            <div class="cells" role="img" aria-label=${h.aria}>
              ${[...codes].map((c) => html`<div style="background:${CODE_COLOR[c] ?? CODE_COLOR.n}"></div>`)}
            </div>
            <div class="legend">
              <span><i style="background:#D97757"></i>Förvärmer</span>
              <span><i style="background:#7E9CC4"></i>Sparar</span>
              <span><i style="background:#E8D9B0"></i>Varmvatten</span>
              <span><i style="background:#4A4743"></i>Vanlig drift</span>
              <span style="margin-left:auto">Vardagsrum lägst ${h.low}</span>
            </div>
          </section>

          <div class="stats">
            <div class="tile"><span class="label">Kostnad i dag</span><span class="v">${kr(h.cost)}</span></div>
            <div class="tile"><span class="label">Utan smart styrning</span><span class="v soft">${kr(h.baseline)}</span></div>
            <div class="tile"><span class="label">Sparat i ${monthName(s.now)}</span><span class="v" style="color:var(--ok)">${kr(h.savedMonth)}</span></div>
          </div>
        </main>

        <aside>
          <section style="display:flex;flex-direction:column;gap:8px">
            <span class="label" style="margin-bottom:2px">Hur mycket får det svalna?</span>
            ${h.modes.map(
              (m) => html`<button class="choice mode" aria-pressed=${m.key === h.mode ? 'true' : 'false'} @click=${() => a.setHeatMode(m.key)}>
                <span class="t">${m.label}</span><span class="sub">${m.hint}</span>
              </button>`,
            )}
          </section>
          <section style="display:flex;flex-direction:column">
            <span class="label" style="margin-bottom:8px">Rum och gränser</span>
            ${h.rooms.map(
              (r) => html`<div class="rr">
                <span style="display:flex;flex-direction:column;gap:2px"><span style="font-size:17px">${r.name}</span><span class="muted">${r.rule}</span></span>
                <span class="v ${r.warm ? 'warm' : ''}" style=${/^\d|^-/.test(r.now) ? '' : 'font-size:16px;color:var(--text3)'}>${r.now}</span>
              </div>`,
            )}
          </section>
          ${this.poolRow()}
          <div class="grow"></div>
          ${h.usage ? this.useTile(h.usage) : nothing}
          ${h.note
            ? html`<div class="claude-line" style="border-top:1px solid var(--divider);padding-top:14px">${spark(18)}<span class="serif note" style="font-size:17px">${h.note}</span></div>`
            : null}
        </aside>
      </div>
      ${this.sheet && h.usage ? this.useSheet(h.usage) : nothing}
    </div>`;
  }

  /**
   * Poolen (docs/09-pool.md): planen räknas här med samma algoritm som i Home Assistant.
   * Ingen brytare är kopplad än, så panelen visar bara vad styrningen skulle göra.
   */
  private poolRow() {
    const s = this.state;
    const h = s.heat;
    const now = s.now;
    const mmdd = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const start = now.getHours();
    const rest = h.prices.slice(start, 24);
    if (rest.some((p) => p === null) || !rest.length) return nothing;
    // Utan givare vet panelen inte om poolen är vinterstängd: räkna som att den är det (inget frostlarm).
    const p = buildPoolPlan({ prices: rest as number[], startHour: start, mmdd, winterized: true });
    const sasong = p.kind !== 'vila';
    const koder = p.hours.map((x) => x.on);
    return html`<section style="display:flex;flex-direction:column;gap:6px;border-top:1px solid var(--divider);padding-top:12px">
      <div class="rr" style="border:0;padding:0">
        <span style="display:flex;flex-direction:column;gap:2px"><span style="font-size:17px">Poolen</span><span class="muted">${p.text} Förberett: ingen brytare är kopplad än.</span></span>
        <span class="v" style="font-size:16px;color:var(--text3)">${!sasong ? 'Vilar' : p.hours[0]?.on ? 'Skulle gå' : 'Står'}</span>
      </div>
      ${sasong
        ? html`<div class="pool" role="img" aria-label=${p.text}>
            ${Array.from({ length: 24 }, (_, i) => html`<div style="background:${i < start ? 'transparent' : koder[i - start] ? '#5FA8C9' : '#34322F'}"></div>`)}
          </div>`
        : nothing}
    </section>`;
  }

  private useTile(u: Usage) {
    const top = u.suggestions[0];
    let t: string;
    let sub: string;
    if (u.learning) {
      t = 'Lär sig er förbrukning';
      sub = u.days ? `${u.days} av 7 dygn mätta` : 'Börjar när pumpen är inkopplad';
    } else if (top) {
      t = top.title;
      const n = u.suggestions.length;
      sub = [top.krYear ? `ca ${num(top.krYear, 0)} kr per år` : '', n > 1 ? `${n} förslag` : ''].filter(Boolean).join(' · ') || 'Ett förslag';
    } else {
      t = 'Inget att föreslå just nu';
      sub = u.weekKwh !== null ? `${num(u.weekKwh, 0)} kWh senaste veckan` : 'Förbrukningen ser bra ut';
    }
    return html`<button class="use" @click=${() => (this.sheet = true)} aria-label="Förbrukning och förslag">
      <span class="label">Spara el</span><span class="t">${t}</span><span class="sub">${sub}</span>
    </button>`;
  }

  private useSheet(u: Usage) {
    const max = Math.max(0.1, ...u.hwProfile);
    const answer = this.actions.answerInsight;
    const close = () => (this.sheet = false);
    return html`<div class="scrim" @click=${(e: Event) => e.target === e.currentTarget && close()}>
      <div class="sheet" role="dialog" aria-label="Förbrukning och förslag">
        <h1>Förbrukning och förslag</h1>
        <span style="font-size:18px;line-height:1.45">${u.text}</span>
        ${u.hwProfile.some((v) => v > 0)
          ? html`<span class="label">Varmvatten över dygnet</span>
              <div class="hw" role="img" aria-label="Tappvatten per timme">
                ${u.hwProfile.map((v) => html`<div style="height:${Math.max(2, Math.round((v / max) * 56))}px"></div>`)}
              </div>
              <div class="axis"><span>00</span><span>06</span><span>12</span><span>18</span></div>`
          : nothing}
        ${u.suggestions.map(
          (x) => html`<div class="sug">
            <span class="t">${x.title}<span class="chip ${x.kind}">${KIND[x.kind]}</span></span>
            <p>${x.text}</p>
            <span class="meta">${meta(x)}</span>
            ${answer
              ? html`<div style="display:flex;gap:10px;margin-top:4px">
                  <button class="btn1" @click=${() => answer(x.id, 'gjort', x.title)}>Gjort</button>
                  <button class="btn2" @click=${() => answer(x.id, 'inte_nu', x.title)}>Inte nu</button>
                </div>`
              : nothing}
          </div>`,
        )}
        ${u.done.length
          ? html`<div class="sug"><span class="label">Gjort</span>
              ${u.done.map(
                (d) => html`<span style="font-size:16px">${d.title} <span class="muted">· ${d.at}${d.pct !== null ? ` · värmen ${d.pct > 0 ? '+' : '−'}${Math.abs(d.pct)} % per graddag efteråt` : ' · mäter effekten'}</span></span>`,
              )}</div>`
          : nothing}
        <span class="muted" style="font-size:15px">Siffrorna är uppskattningar från era mätvärden. Förslagen ändrar ingenting själva. Det som görs på pumpen gör ni i dess meny tills styrningen får skriva dit. ”Inte nu” döljer ett förslag i 30 dygn.</span>
        <div><button class="btn2" @click=${close}>Stäng</button></div>
      </div>
    </div>`;
  }
}

const KIND: Record<UsageSuggestion['kind'], string> = { sanka: 'Sänker', flytta: 'Flyttar', varning: 'Varning', mata: 'Mät mer' };

function meta(x: UsageSuggestion): string {
  const parts: string[] = [];
  if (x.kwhYear) parts.push(`ca ${num(x.kwhYear, 0)} kWh`);
  if (x.krYear) parts.push(`${num(x.krYear, 0)} kr`);
  let s = parts.length ? `${parts.join(' och ')} per år` : '';
  if (x.where === 'pumpen') s += (s ? ' · ' : '') + 'görs på pumpen';
  return s;
}

function kr(v: number | null) {
  return v === null ? '–' : `${num(v, 0)} kr`;
}

function statusText(status: string, shadow: boolean) {
  if (status === 'av') return 'Styrningen är av';
  if (status === 'ångrad') return 'Ångrad, vanlig drift en stund';
  if (status === 'väntar') return 'Väntar på ert ja';
  if (shadow) return 'Skuggläge: pumpen ändras inte';
  return '';
}

customElements.define('ch-varme', ChVarme);
