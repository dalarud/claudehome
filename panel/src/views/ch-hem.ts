import { css, html, nothing } from 'lit';
import '../components/ch-house';
import { houseRooms } from '../data/house';
import type { HomeTile } from '../data/layout';
import type { DeviceView } from '../data/model';
import { kindIcon, spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

const pad = (n: number) => String(n).padStart(2, '0');

/** 3 · Hem – det viktigaste nu, i den ordning familjen valt (Anpassa). */
/** "ca 17:40" eller "17:35–17:50" när det är osäkert. */
const etaText = (lo: number, hi: number) => {
  const c = (t: number) => new Date(t).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
  return hi - lo >= 5 * 60_000 ? `${c(lo)}–${c(hi)}` : `ca ${c(hi)}`;
};

export class ChHem extends View {
  static styles = [
    tokens,
    shared,
    css`
      .brief { background: var(--surface); border-radius: 24px; padding: 18px 22px; display: flex; align-items: center; gap: 18px; }
      .brief p { flex-grow: 1; font-size: 22px; line-height: 1.4; }
      .brief .actions { display: flex; gap: 8px; flex-shrink: 0; }
      .edit {
        width: 48px; height: 48px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text2);
        display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
      }
      .bar-row { display: flex; justify-content: flex-end; margin-bottom: -12px; }
      .scenes { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
      .scenes .choice { min-height: 60px; }
      .grid {
        flex-grow: 1; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-auto-rows: minmax(250px, 1fr);
        grid-auto-flow: dense; gap: 14px; min-height: 0; overflow: auto;
      }
      .tile { min-height: 0; overflow: hidden; }
      .huset { grid-column: span 2; grid-row: span 2; gap: 8px; }
      .span2 { grid-column: span 2; display: flex; min-height: 0; }
      .span2 > * { flex-grow: 1; }
      .head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 8px; }
      .big { font-size: 52px; font-weight: 300; line-height: 1.1; }
      .light {
        min-height: 52px; padding: 0 16px; border-radius: 14px; border: none; background: var(--surface2); color: var(--text);
        display: flex; justify-content: space-between; align-items: center; font-size: 17px; cursor: pointer;
      }
      .light[aria-pressed='true'] { background: var(--text); color: var(--bg); }
      .alarm { font-size: 28px; font-weight: 300; margin: 4px 0; }
      .dev { display: flex; align-items: center; gap: 12px; padding: 8px 0; border-top: 1px solid var(--divider); }
      .dev:first-of-type { border-top: none; }
      .dev .txt { flex-grow: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
      .dev .nm { font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .dev .st { font-size: 15px; color: var(--text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .dev .st.on { color: var(--ok); }
      .dev .btn2 { min-height: 48px; padding: 0 12px; font-size: 15px; flex-shrink: 0; }
      .dev .ico { width: 40px; height: 40px; }
      .prices { flex-grow: 1; display: flex; align-items: flex-end; gap: 2px; min-height: 60px; margin-top: 6px; }
      .prices i { flex: 1 1 0; border-radius: 3px 3px 0 0; background: var(--normal); min-height: 3px; }
      .prices i.cheap { background: var(--cheap); }
      .prices i.dear { background: var(--accent-text); }
      .prices i.now { outline: 2px solid var(--text); outline-offset: 1px; }
      .prices i.past { opacity: 0.35; }
      .ticks { display: flex; justify-content: space-between; font-size: 13px; color: var(--text3); margin-top: 4px; }
      .event { display: flex; gap: 12px; padding: 8px 0; border-top: 1px solid var(--divider); font-size: 16px; }
      .event:first-of-type { border-top: none; }
      .event .t { color: var(--text3); width: 48px; flex-shrink: 0; font-variant-numeric: tabular-nums; }
      .empty { color: var(--text3); font-size: 16px; line-height: 1.45; }
      .cl { display: inline-flex; align-items: center; gap: 8px; }
      .say { font-family: var(--serif); font-size: 21px; line-height: 1.4; }
      .say.small { font-size: 17px; }
      .say.clamp { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 7; overflow: hidden; }
      .nm2 { font-size: 17px; margin-bottom: 4px; }
      .saw { font-size: 15px; color: var(--text3); line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; margin-bottom: 6px; flex-shrink: 0; }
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

  private control(d: DeviceView) {
    const c = d.controls.find((x) => x.primary) ?? d.controls[0];
    if (!c) return nothing;
    if (c.href) return html`<a class="btn2" href=${c.href} @click=${() => void this.actions.deviceControl?.(d.id, c.key)}>${c.label}</a>`;
    if (c.code) return html`<a class="btn2" href=${`#/hemmet?enhet=${d.id}`}>${c.label}</a>`;
    const busy = this.busy === d.id + c.key;
    return html`<button class="btn2" ?disabled=${busy} @click=${() => this.press(d, c.key)}>${busy ? '…' : c.label}</button>`;
  }

  private devRow(d: DeviceView, withButton = true) {
    return html`<div class="dev">
      <a class="ico ${d.active ? 'on' : d.warn ? 'warn' : ''}" href=${`#/hemmet?enhet=${encodeURIComponent(d.id)}`} aria-label=${d.name}>${kindIcon(d.kind, 22)}</a>
      <a class="txt" href=${`#/hemmet?enhet=${encodeURIComponent(d.id)}`}>
        <span class="nm">${d.name}</span>
        ${d.meter && d.running
          ? html`<span class="meter">${d.meter.value !== null ? html`<span class="bar"><i style="width:${Math.round(d.meter.value * 100)}%"></i></span>` : nothing}<span class="st on">${d.meter.label}</span></span>`
          : html`<span class="st ${d.active ? 'on' : ''}">${d.state || d.note || d.kindLabel}</span>`}
      </a>
      ${withButton ? this.control(d) : nothing}
    </div>`;
  }

  // ---- rutorna ------------------------------------------------------------------
  private huset() {
    const s = this.state;
    const floors = houseRooms(s, this.layout);
    const on = (s.devices ?? []).filter((d) => d.active).length;
    return html`<section class="tile huset" aria-label="Huset">
      <div class="head"><a class="label" href="#/hemmet">Huset</a><span class="muted">${on ? `${on} igång` : 'Allt står still'}</span></div>
      ${floors.length
        ? html`<ch-house .floors=${floors} @pick=${(e: CustomEvent<string>) => (location.hash = `#/hemmet?rum=${encodeURIComponent(e.detail)}`)}></ch-house>`
        : html`<span class="empty">Inga rum än. Rummen kommer från värmen och från enheterna i Hemmet.</span>`}
    </section>`;
  }

  private claudeBusy = '';

  private claude() {
    const c = this.state.claude;
    const head = (right: unknown) => html`<div class="head"><a class="label cl" href="#/claude">${spark(16)} Claude märker</a>${right}</div>`;
    if (!c)
      return html`<a href="#/samtal" class="tile">${head(nothing)}<span class="say">Fråga mig om huset, elen eller dagen.</span></a>`;
    const n = c.notice;
    if (n)
      return html`<section class="tile" aria-label="Claude märker">
        ${head(html`<span class="muted">${n.t}</span>`)}
        <span class="say clamp ${n.text.length > 70 ? 'small' : ''}">${n.text}</span>
        <span class="muted">${n.who}</span>
        <div class="grow"></div>
        <button class="btn2" @click=${() => this.actions.dismissNotice?.()}>Okej</button>
      </section>`;
    const f = c.forslag[0];
    const on = c.rutiner.filter((r) => r.pa).length;
    if (!f)
      return html`<a href="#/claude" class="tile" aria-label="Claude märker">
        ${head(nothing)}
        <span class="say">Allt ser lugnt ut.</span>
        <span class="empty">${on ? `${on} ${on === 1 ? 'rutin är' : 'rutiner är'} på.` : 'Inga rutiner än – tryck här för färdiga förslag.'}</span>
      </a>`;
    const busy = this.claudeBusy === f.id;
    const answer = async (svar: 'ja' | 'senare') => {
      this.claudeBusy = f.id;
      this.requestUpdate();
      await this.actions.answerForslag?.(f.id, svar);
      this.claudeBusy = '';
      this.requestUpdate();
    };
    return html`<section class="tile" aria-label="Claude märker">
      ${head(c.forslag.length > 1 ? html`<a class="muted" href="#/claude">${c.forslag.length} förslag</a>` : nothing)}
      <span class="say small">${f.forslag}</span>
      <div class="grow"></div>
      <div style="display:flex;gap:8px">
        <button class="btn1" style="flex:1;padding:0 10px;font-size:15px" ?disabled=${busy} @click=${() => answer('ja')}>${busy ? '…' : f.ja}</button>
        <button class="btn2" style="padding:0 12px;font-size:15px" ?disabled=${busy} @click=${() => answer('senare')}>Inte nu</button>
      </div>
    </section>`;
  }

  private varme() {
    const s = this.state;
    return html`<a href="#/varme" class="tile" style="gap:4px">
      <span class="label">Värme · styrs efter elpriset</span>
      <span class="big">${s.homeHeat.main}</span>
      <span style="font-size:15px" class="soft">${s.homeHeat.mainLabel}</span>
      <div class="grow"></div>
      ${s.homeHeat.rows.map((r) => html`<div class="row"><span>${r.name}</span><span class=${r.warm ? 'warm' : 'soft'}>${r.value}</span></div>`)}
    </a>`;
  }

  private elpris() {
    const p = this.state.heat.prices;
    const now = this.state.heat.nowHour;
    const vals = p.filter((x): x is number => x !== null);
    if (!vals.length) return html`<a href="#/varme" class="tile"><span class="label">Elpriset i dag</span><span class="empty" style="margin-top:8px">Väntar på dagens priser.</span></a>`;
    const max = Math.max(...vals, 1);
    const sorted = [...vals].sort((a, b) => a - b);
    const cheapLimit = sorted[Math.min(5, sorted.length - 1)];
    const dearLimit = Math.max(200, sorted[Math.max(0, sorted.length - 4)]);
    let best = -1;
    p.forEach((v, i) => {
      if (v !== null && i >= now && (best < 0 || v < (p[best] ?? Infinity))) best = i;
    });
    const nowV = p[now];
    return html`<a href="#/varme" class="tile" aria-label="Elpriset i dag">
      <div class="head" style="margin-bottom:0"><span class="label">Elpriset i dag</span><span class="muted">öre/kWh</span></div>
      <span style="display:flex;align-items:baseline;gap:10px"><span class="big" style="font-size:40px">${nowV === null || nowV === undefined ? '–' : Math.round(nowV)}</span><span class="soft" style="font-size:15px">nu</span></span>
      <div class="prices" aria-hidden="true">
        ${p.map((v, i) => html`<i class="${v === null ? '' : v <= cheapLimit ? 'cheap' : v >= dearLimit ? 'dear' : ''} ${i === now ? 'now' : ''} ${i < now ? 'past' : ''}"
          style="height:${v === null ? 3 : Math.max(4, Math.round((Math.max(0, v) / max) * 100))}%"></i>`)}
      </div>
      <div class="ticks"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
      <span class="muted" style="margin-top:6px">${best >= 0 ? `Billigast härnäst ${pad(best)}:00 · ${Math.round(p[best]!)} öre` : ''}</span>
    </a>`;
  }

  private pagar() {
    const s = this.state;
    const devices = (s.devices ?? []).filter((d) => d.active).sort((a, b) => Number(b.running) - Number(a.running)).slice(0, 3);
    const names = new Set((s.devices ?? []).map((d) => d.name));
    const showPrice = this.layout.tiles.some((t) => t.key === 'elpris' && t.on);
    const other = s.nowItems.filter((n) => !names.has(n.name) && !(showPrice && n.name === 'Elpriset')).slice(0, Math.max(0, 3 - devices.length));
    // Läkemedel som ska hämtas ut eller förnyas syns först.
    const lm = s.lakemedel?.rader.find((r) => r.s.varna);
    return html`<section class="tile" aria-label="Pågår nu">
      <div class="head"><span class="label">Pågår nu</span><a class="muted" href="#/hemmet">Hemmet</a></div>
      ${lm
        ? html`<a class="dev" href="#/lakemedel" style="text-decoration:none;color:inherit"><span class="txt"><span class="nm">${lm.l.namn} · ${lm.namn}</span><span class="st" style="color:var(--accent-text)">${lm.s.rad}</span></span>${(s.lakemedel?.attGora ?? 0) > 1 ? html`<span class="tabnum" style="font-size:17px">+${s.lakemedel!.attGora - 1}</span>` : nothing}</a>`
        : nothing}
      ${devices.map((d) => this.devRow(d, false))}
      ${other.map((n) => html`<div class="dev"><span class="txt"><span class="nm">${n.name}</span><span class="st">${n.note}</span></span><span class="tabnum" style="font-size:17px">${n.value}</span></div>`)}
      ${!devices.length && !other.length && !lm ? html`<span class="empty">Inget är igång just nu.</span>` : nothing}
    </section>`;
  }

  private favoriter() {
    const s = this.state;
    const fav = this.layout.favorites.map((id) => s.devices?.find((d) => d.id === id)).filter((d): d is DeviceView => !!d).slice(0, 4);
    return html`<section class="tile" aria-label="Favoriter">
      <div class="head"><span class="label">Favoriter</span><a class="muted" href="#/hemmet">Alla</a></div>
      ${fav.length ? fav.map((d) => this.devRow(d)) : html`<span class="empty">Tryck på stjärnan på en enhet i Hemmet så hamnar den här.</span>`}
    </section>`;
  }

  private trygghet() {
    const s = this.state;
    return html`<a href="#/trygghet" class="tile" style="gap:4px">
      <span class="label">Trygghet</span>
      <span class="alarm">${alarmText(s.alarm)}</span>
      ${s.security.summaryRows.map((r) => html`<div class="row"><span>${r.name}</span><span class=${r.warn ? 'warm' : 'soft'}>${r.value}</span></div>`)}
      <div class="grow"></div>
      <span class="muted">${s.security.calm}</span>
    </a>`;
  }

  private folk() {
    const s = this.state;
    const people = s.people ?? [];
    const car = s.devices?.find((d) => d.kind === 'bil');
    const home = people.filter((p) => p.where === 'hemma').length;
    const right = people.length ? html`<span class="muted">${home === people.length ? 'Alla hemma' : home ? `${home} hemma` : 'Ingen hemma'}</span>` : nothing;
    return html`<a href="#/karta" class="tile" aria-label="Var är alla">
      <div class="head"><span class="label">Var är alla ›</span>${right}</div>
      ${(s.resor ?? []).map(
        (t) => html`<div class="dev">
          <span class="ico" style="border-radius:20px;background:${t.farg};color:#1a1714;display:grid;place-items:center">${kindIcon('bil', 22)}</span>
          <span class="txt"><span class="nm">${t.namn} ${t.framme ? 'är framme' : `är på väg ${t.hem ? 'hem' : `till ${t.mal}`}`}</span>
            <span class="st on">${t.framme ? (t.hem ? 'Välkommen hem' : '') : `Framme ${etaText(t.etaLo, t.etaHi)}`}${!t.framme && t.hem && t.hemkomst.length ? ` · ${t.hemkomst.length === 1 ? t.hemkomst[0].label.toLowerCase() : `${t.hemkomst.length} saker`} vid hemkomst` : ''}</span></span>
        </div>`,
      )}
      ${people.slice(0, 4).map(
        (p) => html`<div class="dev">
          <span class="ico" style="border-radius:20px;background:${p.color};color:#1a1714;display:grid;place-items:center;font-weight:600;font-size:17px">${p.initial}</span>
          <span class="txt"><span class="nm">${p.name}</span><span class="st ${p.where === 'hemma' ? 'on' : ''}">${p.text}${p.age && p.where !== 'hemma' ? ` · ${p.age}` : ''}</span></span>
        </div>`,
      )}
      ${car
        ? html`<div class="dev">
            <span class="ico" style="display:grid;place-items:center">${kindIcon('bil', 26)}</span>
            <span class="txt"><span class="nm">${car.name}</span><span class="st ${car.active ? 'on' : ''}">${car.state}${car.geo ? ` · ${car.geo.text}` : ''}</span></span>
          </div>`
        : nothing}
      ${!people.length && !car ? html`<span class="empty">Lägg till familjen och bilen under Kopplingar, så syns här vem som är hemma och var bilen står.</span>` : nothing}
    </a>`;
  }

  private familjen() {
    const s = this.state;
    const left = s.shopping.filter((x) => !x.done).length;
    return html`<a href="#/familjen" class="tile" aria-label="Familjen i dag">
      <div class="head"><span class="label">Familjen i dag</span><span class="muted">${left ? `${left} att köpa` : ''}</span></div>
      ${s.calendar.today.slice(0, 4).map((e) => html`<div class="event"><span class="t">${e.time || 'Hela'}</span><span>${e.title}</span></div>`)}
      ${!s.calendar.today.length ? html`<span class="empty">Inget i kalendern i dag.</span>` : nothing}
    </a>`;
  }

  private ljus() {
    const s = this.state;
    const a = this.actions;
    const lit = s.homeLights.filter((l) => l.on).length;
    return html`<div class="tile" style="gap:8px">
      <div style="display:flex;justify-content:space-between"><span class="label">Ljus</span><span class="muted">${lit === 0 ? 'Allt släckt' : `${lit} tända`}</span></div>
      ${s.homeLights.map((l) => html`<button class="light" aria-pressed=${l.on ? 'true' : 'false'} @click=${() => a.toggleLight(l.id)}><span>${l.name}</span><span>${l.on ? `${l.level} %` : 'Av'}</span></button>`)}
      <div class="grow"></div>
      <button class="btn2" @click=${() => a.allLightsOff()}>Släck allt</button>
    </div>`;
  }

  private tile(k: HomeTile | 'ljus') {
    switch (k) {
      case 'huset': return this.huset();
      case 'claude': return this.claude();
      case 'folk': return this.folk();
      case 'varme': return this.varme();
      case 'elpris': return this.elpris();
      case 'pagar': return this.pagar();
      case 'favoriter': return this.favoriter();
      case 'trygghet': return this.trygghet();
      case 'familjen': return this.familjen();
      case 'ljus': return this.ljus();
    }
  }

  /** Udda antal små rutor: den sista blir dubbelt så bred, så att inget hål blir kvar. */
  private wide(tiles: string[], i: number): boolean {
    const small = tiles.filter((t) => t !== 'huset');
    return tiles[i] !== 'huset' && small.length % 2 === 1 && small.length > 1 && small[small.length - 1] === tiles[i] && tiles.includes('huset');
  }

  render() {
    const s = this.state;
    const a = this.actions;
    const asking = !!s.brief.proposal && !s.brief.answered;
    const tiles: (HomeTile | 'ljus')[] = this.layout.tiles.filter((t) => t.on).map((t) => t.key);
    // Med Home Assistant finns riktiga lampor: då kommer ljusrutan efter huset.
    if (s.homeLights.length) tiles.splice(Math.min(1, tiles.length), 0, 'ljus');
    const edit = html`<a class="edit" href="#/anpassa" aria-label="Anpassa Hem" title="Anpassa">${kindIcon('penna', 20)}</a>`;
    return html`<div class="screen">
      ${this.header('hem')}
      ${this.layout.showBrief || asking
        ? html`<section class="brief" aria-label="Claude">
            ${spark(26)}
            <p class="serif">${s.brief.text}</p>
            ${asking
              ? html`<div class="actions">
                  <button class="btn1" @click=${() => a.answerBrief(true)}>Ja, gör det</button>
                  <button class="btn2" @click=${() => a.answerBrief(false)}>Nej tack</button>
                </div>`
              : nothing}
            ${edit}
          </section>`
        : html`<div class="bar-row">${edit}</div>`}
      ${s.scenes.length
        ? html`<div class="scenes" role="group" aria-label="Lägen för hela huset">
            ${s.scenes.map((name) => html`<button class="choice" aria-pressed=${s.scene === name ? 'true' : 'false'} @click=${() => a.pickScene(name)}>${name}</button>`)}
          </div>`
        : nothing}
      <div class="grid">
        ${tiles.length ? tiles.map((k, i) => this.wide(tiles, i) ? html`<div class="span2">${this.tile(k)}</div>` : this.tile(k)) : html`<a class="tile" href="#/anpassa"><span class="empty">Inga rutor valda. Tryck här för att välja vad Hem ska visa.</span></a>`}
      </div>
    </div>`;
  }
}

function alarmText(a: string) {
  return a === 'armed_night' ? 'Nattlarm på' : a === 'armed_away' ? 'Bortalarm på' : a === 'disarmed' ? 'Larm av' : 'Larmet går';
}

customElements.define('ch-hem', ChHem);
