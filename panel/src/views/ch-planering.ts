import { css, html, nothing } from 'lit';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';
import '../components/ch-vem';
import { dagNamn, krockar, type Krock, type PlanEvent, type PlanPunkt, type PunktTyp } from '../data/planering';

const TYP: Record<PunktTyp, { ikon: string; namn: string }> = {
  krock: { ikon: '⚠︎', namn: 'Krock' },
  forbered: { ikon: '✓', namn: 'Förbered' },
  handla: { ikon: '🛒', namn: 'Handla' },
  skjuts: { ikon: '🚗', namn: 'Skjuts' },
  tips: { ikon: '✳', namn: 'Tips' },
};

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });

/** Familjeplaneringen: två veckor dag för dag, krockar och Claudes förslag med knappar. */
export class ChPlanering extends View {
  static properties = { ...View.properties, vecka: { state: true }, filter: { state: true }, vald: { state: true }, msg: { state: true }, gjort: { state: true } };
  vecka: 0 | 1 = 0;
  /** Bara det som gäller en person (namn), eller alla. */
  filter = '';
  vald: PlanEvent | null = null;
  msg = '';
  /** Punkter som just gjorts (texten), så att knappen visar att det är klart. */
  gjort: string[] = [];

  connectedCallback(): void {
    super.connectedCallback();
    // Claude tittar när någon öppnar planeringen och kalendern har ändrats (panelen begränsar hur ofta).
    void this.actions?.planera?.(false);
  }

  static styles = [
    tokens,
    shared,
    css`
      .cols { flex-grow: 1; display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: 14px; min-height: 0; }
      .cols > .tile { min-height: 0; overflow: hidden; gap: 12px; }
      h1 { font-size: 26px; margin: 0; }
      .topp { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      .seg { display: flex; gap: 6px; }
      .seg button, .chips button {
        min-height: 48px; padding: 0 16px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text2);
        font: inherit; font-size: 16px; cursor: pointer; display: inline-flex; align-items: center; gap: 8px;
      }
      .seg button[aria-pressed='true'], .chips button[aria-pressed='true'] { background: var(--surface2); color: var(--text); border-color: var(--accent); }
      .chips { display: flex; gap: 6px; flex-wrap: wrap; }
      .dot { width: 10px; height: 10px; border-radius: 5px; flex-shrink: 0; }
      .dots { display: inline-flex; gap: 3px; flex-shrink: 0; }
      .dagar { display: flex; flex-direction: column; gap: 6px; overflow: auto; min-height: 0; -webkit-overflow-scrolling: touch; padding-right: 4px; }
      .dag { display: grid; grid-template-columns: 132px minmax(0, 1fr); gap: 12px; padding: 10px 0; border-top: 1px solid var(--divider); }
      .dag:first-child { border-top: none; }
      .dagnamn { display: flex; flex-direction: column; gap: 2px; padding-top: 12px; }
      .dagnamn b { font-weight: 500; font-size: 17px; }
      .dag.idag .dagnamn b { color: var(--accent-text); }
      .lista { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
      .ledigt { color: var(--text3); font-size: 15px; padding-top: 13px; }
      .ev {
        min-height: 56px; border-radius: 14px; background: var(--surface2); border: 1px solid transparent; color: var(--text);
        display: grid; grid-template-columns: 62px minmax(0, 1fr); gap: 10px; align-items: center; padding: 8px 14px; text-align: left; font: inherit; font-size: 17px; cursor: pointer; width: 100%;
      }
      .ev.krock { border-color: var(--accent); }
      .ev .tid { color: var(--text2); font-variant-numeric: tabular-nums; font-size: 16px; }
      .ev .txt { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      .ev .rad { display: flex; align-items: center; gap: 8px; min-width: 0; }
      .ev .rad > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .ev .sma { font-size: 15px; color: var(--text3); }
      .ev .komihag { font-size: 15px; color: var(--accent-text); }
      .claude { display: flex; flex-direction: column; gap: 12px; min-height: 0; }
      .punkter { display: flex; flex-direction: column; gap: 8px; overflow: auto; min-height: 0; -webkit-overflow-scrolling: touch; }
      .punkt { border-radius: 16px; background: var(--surface2); padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; }
      .punkt .hu { display: flex; align-items: center; gap: 8px; color: var(--text3); font-size: 15px; }
      .punkt .hu .grow { flex-grow: 1; }
      .punkt p { margin: 0; font-size: 17px; line-height: 1.4; }
      .punkt .krock { color: var(--accent-text); }
      .punkt .knappar { display: flex; gap: 8px; flex-wrap: wrap; }
      .punkt .btn2, .punkt .btn1 { min-height: 48px; height: auto; font-size: 16px; padding: 10px 16px; white-space: normal; text-align: left; max-width: 100%; line-height: 1.3; }
      .punkt .hu > span { white-space: nowrap; }
      .x { width: 48px; height: 48px; border: none; background: transparent; color: var(--text3); font-size: 22px; cursor: pointer; flex-shrink: 0; margin: -10px -8px -10px 0; }
      .msg { color: var(--ok); font-size: 15px; }
      :host { position: relative; display: block; }
      .scrim { position: absolute; inset: 0; background: rgba(20, 19, 18, 0.8); display: flex; align-items: center; justify-content: center; z-index: 10; }
      .sheet { width: 600px; max-height: 92%; overflow: auto; background: var(--surface); border-radius: 26px; padding: 26px 28px; display: flex; flex-direction: column; gap: 14px; }
    `,
  ];

  render() {
    const s = this.state;
    const p = s.planering;
    if (!p)
      return html`<div class="screen">${this.header('familjen')}
        <section class="tile" style="flex-grow:1;gap:12px"><h1>Planeringen</h1>
          <span class="muted">Planeringen finns i fristående läge. Med Home Assistant syns kalendern under Familjen.</span>
          <a class="btn2" href="#/familjen" style="align-self:flex-start">Till Familjen</a></section></div>`;
    const people = s.people ?? [];
    const dagar = p.dagar.slice(this.vecka * 7, this.vecka * 7 + 7);
    const krockIds = new Set<PlanEvent>(p.dagar.flatMap((d) => krockar(d)).flatMap((k: Krock) => [k.a, k.b]));
    const passar = (e: PlanEvent) => !this.filter || !e.vem.length || e.vem.includes(this.filter);
    const nu = s.now;
    const antal = (v: 0 | 1) => p.dagar.slice(v * 7, v * 7 + 7).reduce((n, d) => n + d.events.length, 0);
    return html`<div class="screen">
      ${this.header('familjen')}
      <div class="cols">
        <section class="tile">
          <div class="topp">
            <h1>Planeringen</h1>
            <div class="seg" role="group" aria-label="Vecka">
              <button aria-pressed=${this.vecka === 0 ? 'true' : 'false'} @click=${() => (this.vecka = 0)}>Närmaste 7 dagarna <span class="muted">${antal(0)}</span></button>
              <button aria-pressed=${this.vecka === 1 ? 'true' : 'false'} @click=${() => (this.vecka = 1)}>Veckan efter <span class="muted">${antal(1)}</span></button>
            </div>
          </div>
          ${people.length
            ? html`<div class="chips" role="group" aria-label="Visa för">
                <button aria-pressed=${!this.filter ? 'true' : 'false'} @click=${() => (this.filter = '')}>Alla</button>
                ${people.map(
                  (x) => html`<button aria-pressed=${this.filter === x.name ? 'true' : 'false'} @click=${() => (this.filter = this.filter === x.name ? '' : x.name)}>
                    <span class="dot" style="background:${x.color}"></span>${x.name}</button>`,
                )}
              </div>`
            : nothing}
          <div class="dagar">
            ${dagar.map((d) => {
              const ev = d.events.filter(passar);
              return html`<div class="dag ${d.date === p.dagar[0].date ? 'idag' : ''}">
                <span class="dagnamn"><b>${dagNamn(d.date, nu, true)}</b>${dagNamn(d.date, nu).startsWith('i ') ? html`<span class="muted">${new Date(d.date + 'T12:00').toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'numeric' })}</span>` : nothing}</span>
                <div class="lista">
                  ${ev.length ? ev.map((e) => this.handelse(e, krockIds.has(e))) : html`<span class="ledigt">${d.events.length ? `Inget för ${this.filter}` : 'Ledigt'}</span>`}
                </div>
              </div>`;
            })}
          </div>
          <div class="topp">
            <a class="btn2" href="#/familjen">← Familjen</a>
            <span class="muted">Nytt läggs in under Familjen eller från ett delat brev.</span>
          </div>
        </section>
        ${this.claudeRuta()}
      </div>
    </div>
    ${this.vald ? this.detaljer(this.vald) : nothing}`;
  }

  private handelse(e: PlanEvent, krock: boolean) {
    const fargar = e.colors ?? [];
    const under = [e.vem.length ? e.vem.join(', ') : 'Hela familjen', e.plats, e.fran === 'telefon' ? 'telefonens kalender' : ''].filter(Boolean).join(' · ');
    return html`<button class="ev ${krock ? 'krock' : ''}" @click=${() => (this.vald = e)}>
      <span class="tid">${e.time ? e.time : 'Heldag'}</span>
      <span class="txt">
        <span class="rad">${fargar.length ? html`<span class="dots">${fargar.map((c) => html`<span class="dot" style="background:${c}"></span>`)}</span>` : nothing}<span>${e.title}</span></span>
        <span class="sma">${krock ? html`<span style="color:var(--accent-text)">Krockar · </span>` : nothing}${under}${e.end ? ` · till ${e.end}` : ''}</span>
        ${e.notering ? html`<span class="komihag">Kom ihåg: ${e.notering}</span>` : nothing}
      </span>
    </button>`;
  }

  private claudeRuta() {
    const p = this.state.planering!;
    const a = this.actions;
    const status = p.arbetar
      ? 'Claude tittar på kalendern …'
      : p.av === 'claude'
        ? `Claude tittade kl ${hhmm(p.at)}.${p.inaktuell ? ' Kalendern har ändrats sedan dess.' : ''}`
        : p.claude
          ? 'Panelens egna förslag. Tryck för att låta Claude titta.'
          : 'Panelens egna förslag (ingen Claude-nyckel).';
    return html`<section class="tile claude">
      <div class="claude-line">${spark(22)}<span style="font-size:22px">Claude planerar</span></div>
      ${p.plan.overblick ? html`<span class="serif" style="font-size:19px;line-height:1.45">${p.plan.overblick}</span>` : nothing}
      ${this.msg ? html`<span class="msg">${this.msg}</span>` : nothing}
      <div class="punkter">
        ${p.plan.punkter.length
          ? p.plan.punkter.map((x, i) => this.punkt(x, i, p.av === 'claude'))
          : html`<span class="muted">Inget som behöver göras just nu.</span>`}
      </div>
      <div class="grow"></div>
      <span class="muted">${status}</span>
      ${p.claude
        ? html`<button class="btn2" ?disabled=${p.arbetar} @click=${() => void a.planera?.(true)}>${p.arbetar ? 'Claude tänker …' : p.av === 'claude' ? 'Fråga Claude igen' : 'Låt Claude titta'}</button>`
        : nothing}
    </section>`;
  }

  private punkt(x: PlanPunkt, i: number, avClaude: boolean) {
    const a = this.actions;
    const t = TYP[x.typ];
    const klar = this.gjort.includes(x.text);
    const h = x.handling;
    let knapp = nothing as unknown;
    if (h?.typ === 'handla' && a.addShop)
      knapp = html`<button class="btn2" ?disabled=${klar} @click=${() => this.gor(x, () => h.saker.forEach((n) => a.addShop!(n)), `${h.saker.join(', ')} på inköpslistan.`)}>
        ${klar ? '✓ På inköpslistan' : `Lägg på inköpslistan: ${h.saker.join(', ')}`}</button>`;
    else if (h?.typ === 'handelse' && a.addEvent) {
      const ids = (this.state.people ?? []).filter((p) => h.vem.some((n) => n.toLowerCase() === p.name.toLowerCase())).map((p) => p.id);
      knapp = html`<button class="btn2" ?disabled=${klar} @click=${() => this.gor(x, () => a.addEvent!(h.datum, h.tid, h.titel, ids.length ? { vem: ids } : undefined), `”${h.titel}” ligger i kalendern.`)}>
        ${klar ? '✓ Inlagt' : `Lägg in: ${h.titel}, ${dagNamn(h.datum, this.state.now)}${h.tid ? ` ${h.tid}` : ''}`}</button>`;
    }
    return html`<div class="punkt">
      <span class="hu"><span>${t.ikon}</span><span class=${x.typ === 'krock' ? 'krock' : ''}>${t.namn}</span>${x.dag ? html`<span>· ${dagNamn(x.dag, this.state.now)}</span>` : nothing}<span class="grow"></span>
        ${avClaude && a.planBort ? html`<button class="x" aria-label="Ta bort förslaget" @click=${() => a.planBort!(i)}>×</button>` : nothing}</span>
      <p>${x.text}</p>
      ${knapp !== nothing ? html`<div class="knappar">${knapp}</div>` : nothing}
    </div>`;
  }

  /** Bara efter ett tryck: gör förslaget och visa att det är gjort. */
  private gor(x: PlanPunkt, fn: () => void, text: string) {
    fn();
    this.gjort = [...this.gjort, x.text];
    this.msg = text;
    setTimeout(() => (this.msg = ''), 5000);
  }

  private detaljer(e: PlanEvent) {
    const a = this.actions;
    const people = this.state.people ?? [];
    const kanAndra = e.fran === 'panel' && !!e.id;
    const stang = () => (this.vald = null);
    return html`<div class="scrim" @click=${(ev: Event) => ev.target === ev.currentTarget && stang()}>
      <div class="sheet" role="dialog" aria-label=${e.title}>
        <span class="label">${dagNamn(e.date, this.state.now, true)}${e.time ? ` · ${e.time}${e.end ? `–${e.end}` : ''}` : ' · heldag'}</span>
        <span style="font-size:24px">${e.title}</span>
        ${e.plats ? html`<span class="muted">${e.plats}</span>` : nothing}
        ${e.notering ? html`<span style="color:var(--accent-text)">Kom ihåg: ${e.notering}</span>` : nothing}
        ${kanAndra && a.setEventVem && people.length
          ? html`<span class="label">Vem gäller det?</span>
              <ch-vem .people=${people} .value=${e.vemIds ?? []} @change=${(ev: CustomEvent<string[]>) => {
                a.setEventVem!(e.id!, ev.detail);
                this.vald = { ...e, vemIds: ev.detail, vem: people.filter((p) => ev.detail.includes(p.id)).map((p) => p.name), colors: people.filter((p) => ev.detail.includes(p.id)).map((p) => p.color) };
              }}></ch-vem>`
          : html`<span class="muted">${e.vem.length ? `Gäller ${e.vem.join(', ')}. ` : ''}${e.fran === 'telefon' ? 'Från telefonens kalender; ändras i telefonen.' : ''}</span>`}
        <div class="topp" style="justify-content:flex-end">
          ${kanAndra && a.removeEvent
            ? html`<button class="btn2" @click=${() => { a.removeEvent!(e.id!); stang(); }}>Ta bort</button>`
            : nothing}
          <button class="btn1" @click=${stang}>Klar</button>
        </div>
      </div>
    </div>`;
  }
}
customElements.define('ch-planering', ChPlanering);
