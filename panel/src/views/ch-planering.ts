import { css, html, nothing, type TemplateResult } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';
import '../components/ch-vem';
import { arHelgdag, block, heldagsband, dagNamn, helgdagar, klocka, krockar, punktensHandelser, spann, timmar, type LedigTid, type PlanDag, type PlanEvent, type PlanPunkt, type PunktTyp } from '../data/planering';

const TYP: Record<PunktTyp, { ikon: string; namn: string }> = {
  krock: { ikon: '⚠︎', namn: 'Krock' },
  forbered: { ikon: '✓', namn: 'Förbered' },
  handla: { ikon: '🛒', namn: 'Handla' },
  skjuts: { ikon: '🚗', namn: 'Skjuts' },
  tips: { ikon: '✳', namn: 'Tips' },
};

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
const KORT = ['sön', 'mån', 'tis', 'ons', 'tor', 'fre', 'lör'];
const datum = (d: string) => new Date(d + 'T12:00');
const MAN = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];

/** ISO-veckans nummer. */
function veckonummer(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dag = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dag);
  const ar = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - ar.getTime()) / 86_400_000 + 1) / 7);
}

/** "21–27 december" eller "28 december – 3 januari". */
function intervall(a: string, b: string): string {
  const x = datum(a);
  const y = datum(b);
  return x.getMonth() === y.getMonth() ? `${x.getDate()}–${y.getDate()} ${MAN[y.getMonth()]}` : `${x.getDate()} ${MAN[x.getMonth()]} – ${y.getDate()} ${MAN[y.getMonth()]}`;
}

/** En persons initial i en rund bricka i personens färg. */
const ansikte = (namn: string, farg: string, liten = false) =>
  html`<span class="ansikte ${liten ? 'liten' : ''}" style="--f:${farg}" aria-hidden="true">${namn.slice(0, 1).toUpperCase()}</span>`;

/**
 * Familjeplaneringen som schema: veckan med en tidsaxel (block i rätt höjd, krockar
 * och gemensam ledig tid syns direkt) och en dag med en kolumn per familjemedlem.
 * Till höger Claudes överblick och förslag, som bara görs när någon trycker.
 */
export class ChPlanering extends View {
  static properties = { ...View.properties, fokus: { state: true }, dold: { state: true }, lista: { state: true }, mer: { state: true }, lucka: { state: true }, vecka: { state: true }, filter: { state: true }, dag: { state: true }, vald: { state: true }, msg: { state: true }, gjort: { state: true } };
  vecka: 0 | 1 = 0;
  /** Bara det som gäller en person (namn), eller alla. */
  filter = '';
  /** Dagsvyn för ett datum, eller veckan. */
  dag = '';
  vald: PlanEvent | null = null;
  /** Claudes lediga tid som någon tryckt på (visar varför). */
  lucka: LedigTid | null = null;
  /** Heldagarna en dag, som lista. */
  lista: { date: string; ev: PlanEvent[] } | null = null;
  /** Claudes hela överblick (annars högst tre rader). */
  mer = false;
  /** Claude-rutan hopfälld, så att schemat får hela bredden (sparas på enheten). */
  dold = localStorage.getItem('planering-claude-dold') === '1';
  msg = '';
  gjort: string[] = [];
  /** Claudes punkt som visas i schemat: händelserna den gäller lyser, resten tonas ner. */
  fokus: PlanPunkt | null = null;
  private tick = 0;

  connectedCallback(): void {
    super.connectedCallback();
    // Claude tittar när någon öppnar planeringen och kalendern har ändrats (panelen begränsar hur ofta).
    void this.actions?.planera?.(false);
  }

  static styles = [
    tokens,
    shared,
    css`
      :host { position: relative; display: block; }
      .cols { flex-grow: 1; display: grid; grid-template-columns: minmax(0, 1fr) 330px; grid-template-rows: minmax(0, 1fr); gap: 14px; min-height: 0; }
      @media (max-width: 1150px) { .cols { grid-template-columns: minmax(0, 1fr) 290px; } }
      .cols > .tile { min-height: 0; overflow: hidden; gap: 10px; }
      h1 { font-size: 26px; margin: 0; font-weight: 400; }
      .topp { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      .topp .grow { flex-grow: 1; }
      .seg { display: flex; gap: 6px; }
      .pill {
        min-height: 48px; padding: 0 16px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text2);
        font: inherit; font-size: 16px; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; white-space: nowrap;
      }
      .pill[aria-pressed='true'] { background: var(--surface2); color: var(--text); border-color: var(--accent); }
      .pil { width: 48px; padding: 0; justify-content: center; font-size: 20px; }
      .chips { display: flex; gap: 6px; flex-wrap: wrap; }
      .dot { width: 10px; height: 10px; border-radius: 5px; flex-shrink: 0; display: inline-block; }

      /* Schemat */
      .schema { flex-grow: 1; min-height: 0; display: grid; grid-template-columns: 48px minmax(0, 1fr); grid-template-rows: auto auto minmax(0, 1fr); column-gap: 6px; }
      .kolhuvud, .heldag, .kropp { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: 4px; }
      .kolhuvud { grid-column: 2; }
      .kolhuvud button {
        min-height: 52px; border: none; border-radius: 12px; background: transparent; color: var(--text2); font: inherit; cursor: pointer;
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0; line-height: 1.2;
      }
      .kolhuvud button .n { font-size: 20px; color: var(--text); }
      .kolhuvud button .d { font-size: 15px; }
      .kolhuvud button.idag .n, .kolhuvud button.idag .d { color: var(--accent-text); }
      .kolhuvud button:hover { background: var(--surface2); }
      .kolhuvud .pers { flex-direction: row; gap: 8px; font-size: 16px; color: var(--text); cursor: default; }
      /* Heldagar: band över dagarna de gäller. */
      .heldag { grid-column: 2; row-gap: 3px; padding: 2px 0 6px; }
      .heldag.dagrad { display: flex; flex-wrap: wrap; gap: 6px; grid-column: 1 / -1; padding-left: 54px; }
      .band {
        --ton: var(--text3);
        min-width: 0; height: 28px; border: none; border-radius: 6px; font: inherit; font-size: 15px; color: var(--text); cursor: pointer;
        background: color-mix(in srgb, var(--ton) 26%, var(--surface)); padding: 0 8px; display: flex; align-items: center; gap: 8px; text-align: left;
      }
      .band .bt { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
      .band .bv { color: var(--text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; flex-shrink: 1; }
      .band.fler { background: transparent; color: var(--text2); justify-content: center; }
      .dagrad .band { height: 32px; padding: 0 12px; }
      .helgnamn { font-size: 15px; line-height: 1.2; color: var(--accent-text); max-width: 100%; padding: 0 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .kolhuvud button { min-width: 0; }
      .axel { grid-column: 1; grid-row: 3; position: relative; }
      .axel span { position: absolute; right: 0; transform: translateY(-50%); font-size: 15px; color: var(--text3); font-variant-numeric: tabular-nums; }
      .kropp { grid-column: 2; grid-row: 3; position: relative; }
      .linje { position: absolute; left: 0; right: 0; border-top: 1px solid var(--divider); pointer-events: none; }
      .kol { position: relative; min-width: 0; }
      .kol + .kol::after { content: ''; position: absolute; left: -2px; top: 0; bottom: 0; border-left: 1px solid var(--divider); pointer-events: none; }
      .kol.helg { background: rgba(255, 255, 255, 0.018); }
      .kol.idag { background: color-mix(in srgb, var(--accent) 5%, transparent); }
      .ledig {
        position: absolute; left: 3px; right: 3px; border-radius: 6px; border: none;
        background: color-mix(in srgb, var(--ok) 9%, transparent); color: var(--ok); font-size: 15px; padding: 4px 7px; overflow: hidden; line-height: 1.2;
        display: flex; flex-direction: column; font-family: inherit; text-align: left; cursor: pointer; z-index: 0;
      }
      .ledig.hela { z-index: 1; padding: 6px 12px; gap: 2px; background: color-mix(in srgb, var(--ok) 9%, var(--surface)); }
      .ledig .varfor-l { color: var(--text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .blk {
        --ton: var(--text3);
        position: absolute; border-radius: 6px; border: none; color: var(--text); font: inherit; text-align: left;
        background: color-mix(in srgb, var(--ton) 30%, var(--surface)); box-shadow: 0 0 0 1.5px var(--surface);
        padding: 4px 7px; overflow: hidden; cursor: pointer; display: flex; flex-direction: column; gap: 1px; line-height: 1.2; box-sizing: border-box;
      }
      .blk.kort .ansikten { bottom: auto; top: 50%; transform: translateY(-50%); }
      .blk.kort.medfolk { padding-right: 28px; }
      .blk > span { flex-shrink: 0; }
      .blk .t { font-size: 15px; color: var(--text2); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .blk .r { font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .blk .r.titel { font-weight: 500; white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow-wrap: break-word; hyphens: auto; }
      .blk.kort .r.titel { -webkit-line-clamp: 1; }
      .blk.kort .t, .blk.kort .not { display: none; }
      .blk.krock .titel::before { content: ''; display: inline-block; width: 8px; height: 8px; border-radius: 4px; background: var(--accent); margin-right: 6px; vertical-align: 1px; }
      .blk.dim { opacity: 0.28; }
      .blk.familj { background: color-mix(in srgb, var(--ton) 16%, var(--surface)); }
      .nu { position: absolute; left: -3px; right: 0; height: 2px; background: var(--accent); pointer-events: none; z-index: 3; }
      .kol:not(:first-child) .nu::before { display: none; }
      .nu::before { content: ''; position: absolute; left: -4px; top: -4px; width: 10px; height: 10px; border-radius: 5px; background: var(--accent); }
      .forklaring { display: flex; gap: 18px; align-items: center; flex-wrap: wrap; color: var(--text3); font-size: 15px; }
      .forklaring i { display: inline-block; width: 22px; height: 14px; border-radius: 4px; vertical-align: -2px; margin-right: 6px; }

      /* Claude */
      .claude { display: flex; flex-direction: column; gap: 10px; min-height: 0; }
      .chuvud { display: flex; align-items: center; gap: 10px; }
      .chuvud .omigen { margin: -6px 0; flex-shrink: 0; }
      .cols.smal { grid-template-columns: minmax(0, 1fr) 72px; }
      .skena { border: none; color: var(--text); cursor: pointer; align-items: center; padding: 18px 0; gap: 12px; font: inherit; }
      .skena .antal { font-size: 18px; min-width: 32px; height: 32px; border-radius: 16px; background: var(--surface2); display: flex; align-items: center; justify-content: center; }
      .skena .lodrat { writing-mode: vertical-rl; font-size: 17px; color: var(--text2); }
      .omigen { width: 48px; height: 48px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text); font-size: 22px; cursor: pointer; margin: -6px -6px -6px 0; }
      .omigen:disabled { opacity: 0.5; }
      .snurr { display: inline-block; animation: snurr 1.2s linear infinite; }
      @keyframes snurr { to { transform: rotate(360deg); } }
      .overblick {
        border: none; background: transparent; color: var(--text); padding: 0; text-align: left; cursor: pointer; font-size: 17px; line-height: 1.4; flex-shrink: 0;
        display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden;
      }
      .overblick.mer { -webkit-line-clamp: unset; }
      .punkter { flex-grow: 1; }
      .punkter { display: flex; flex-direction: column; gap: 8px; overflow: auto; min-height: 0; -webkit-overflow-scrolling: touch; }
      .punkt { border-radius: 14px; background: var(--surface2); padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; flex-shrink: 0; }
      .punkt .hu { display: flex; align-items: center; gap: 8px; color: var(--text3); font-size: 15px; }
      .punkt .hu > span { white-space: nowrap; }
      .punkt .hu .grow { flex-grow: 1; }
      .punkt .hu .daglank { border: none; background: transparent; color: var(--text2); font: inherit; font-size: 15px; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; min-height: 32px; padding: 0 4px; white-space: nowrap; }
      .punkt p { margin: 0; font-size: 16px; line-height: 1.35; }
      .punkt .krock { color: var(--accent-text); }
      .punkt .knappar { display: flex; gap: 8px; flex-wrap: wrap; }
      .punkt .btn2 { min-height: 48px; height: auto; font-size: 16px; padding: 10px 16px; white-space: normal; text-align: left; max-width: 100%; line-height: 1.3; }
      .x { width: 48px; height: 48px; border: none; background: transparent; color: var(--text3); font-size: 22px; cursor: pointer; flex-shrink: 0; margin: -10px -8px -10px 0; }
      .msg { color: var(--ok); font-size: 15px; }
      .scrim { position: absolute; inset: 0; background: rgba(20, 19, 18, 0.72); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); display: flex; align-items: center; justify-content: center; z-index: 10; animation: tona 0.18s ease-out; }
      .sheet { width: 600px; max-height: 92%; overflow: auto; background: var(--surface); border-radius: 26px; padding: 26px 28px; display: flex; flex-direction: column; gap: 14px; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45); animation: upp 0.24s cubic-bezier(0.2, 0.8, 0.2, 1); }
      @keyframes tona { from { opacity: 0; } }
      @keyframes upp { from { opacity: 0; transform: translateY(18px) scale(0.98); } }
      @media (prefers-reduced-motion: reduce) { .scrim, .sheet, .blk, .band, .ledig, .punkt { animation: none !important; transition: none !important; } }

      /* Personer */
      .ansikte {
        --f: var(--text3);
        width: 28px; height: 28px; border-radius: 50%; flex-shrink: 0; display: inline-grid; place-items: center;
        background: var(--f); color: #1c1b19; font-size: 15px; font-weight: 600; line-height: 1;
      }
      .ansikte.liten { width: 20px; height: 20px; font-size: 12px; box-shadow: 0 0 0 2px var(--surface); }
      .ansikten { display: inline-flex; }
      .ansikten .ansikte + .ansikte { margin-left: -6px; }
      .pill.person { padding: 0 16px 0 8px; }
      .pill.person[aria-pressed='false'] .ansikte { opacity: 0.8; }
      .pill.person[aria-pressed='true'] { border-color: var(--f, var(--accent)); }

      /* Rubriken */
      .rubrik { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      .rubrik h1 { line-height: 1.1; }
      .rubrik .under { font-size: 15px; color: var(--text3); }
      .seg2 { display: inline-grid; grid-template-columns: 1fr 1fr; padding: 4px; border-radius: 28px; background: var(--surface2); position: relative; }
      .seg2 button { position: relative; z-index: 1; min-height: 44px; padding: 0 18px; border: none; border-radius: 22px; background: transparent; color: var(--text2); font: inherit; font-size: 16px; cursor: pointer; transition: color 0.2s; white-space: nowrap; }
      .seg2 button[aria-pressed='true'] { color: var(--text); }
      .seg2 .glid { position: absolute; top: 4px; bottom: 4px; left: 4px; width: calc(50% - 4px); border-radius: 22px; background: var(--surface); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35); transition: transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1); }
      .seg2.andra .glid { transform: translateX(100%); }
      .seg2 button { flex: 1; }

      /* Liv i schemat */
      .blk, .band, .ledig { transition: opacity 0.25s, box-shadow 0.25s, transform 0.12s; animation: in 0.32s cubic-bezier(0.2, 0.8, 0.2, 1) backwards; animation-delay: calc(var(--i, 0) * 28ms); }
      @keyframes in { from { opacity: 0; transform: translateY(6px); } }
      .blk:active, .band:active, .ledig:active { transform: scale(0.97); }
      .blk .ansikten { position: absolute; right: 5px; bottom: 5px; }
      .blk.lyser { box-shadow: 0 0 0 2px var(--accent), 0 6px 18px color-mix(in srgb, var(--accent) 35%, transparent); z-index: 6 !important; }
      .schema.fokus .ledig, .schema.fokus .band { opacity: 0.3; }
      .fokusrad { display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 14px; border-radius: 16px; background: color-mix(in srgb, var(--accent) 12%, var(--surface2)); font-size: 15px; }
      .fokusrad .grow { flex-grow: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nutid { position: absolute; right: 0; transform: translateY(-50%); background: var(--accent); color: #1c1b19; font-size: 13px; font-weight: 600; padding: 1px 4px; border-radius: 6px; font-variant-numeric: tabular-nums; z-index: 2; }
      .kolhuvud button.idag .n { background: var(--accent); color: #1c1b19; width: 34px; height: 34px; border-radius: 17px; display: grid; place-items: center; font-weight: 600; }

      /* Claudes punkter */
      .punkt { cursor: pointer; border: 1px solid transparent; transition: border-color 0.2s, background 0.2s, opacity 0.3s; animation: in 0.32s cubic-bezier(0.2, 0.8, 0.2, 1) backwards; animation-delay: calc(var(--i, 0) * 50ms); }
      .punkt.vald { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 8%, var(--surface2)); }
      .punkt.klar { opacity: 0.6; }
      .punkt .ikon { width: 28px; height: 28px; border-radius: 14px; display: grid; place-items: center; background: var(--surface); font-size: 15px; flex-shrink: 0; }
      .punkt .ikon.krock { background: color-mix(in srgb, var(--accent) 22%, var(--surface)); }
      .punkt .visa { color: var(--text3); font-size: 15px; }
      .bock { display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 11px; background: var(--ok); color: #1c1b19; font-size: 14px; animation: pop 0.35s cubic-bezier(0.3, 1.6, 0.5, 1); }
      @keyframes pop { from { transform: scale(0); } }

      /* Detaljerna */
      .huvud { display: flex; align-items: flex-start; gap: 14px; }
      .huvud .grow { flex-grow: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
      .huvud .titel { font-size: 26px; line-height: 1.2; }
      .huvud .nar { font-size: 17px; color: var(--text2); font-variant-numeric: tabular-nums; }
      .ansikte.stor { width: 44px; height: 44px; font-size: 19px; }
      .varfor { display: flex; align-items: center; gap: 8px; color: var(--text3); font-size: 15px; }
      .claudeord { display: flex; gap: 10px; align-items: flex-start; padding: 12px 14px; border-radius: 16px; background: var(--surface2); }
      .claudeord .serif { font-size: 17px; line-height: 1.45; }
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
    const dagIndex = this.dag ? p.dagar.findIndex((d) => d.date === this.dag) : -1;
    return html`<div class="screen">
      ${this.header('familjen')}
      <div class="cols ${this.dold ? 'smal' : ''}">
        <section class="tile">${dagIndex >= 0 ? this.dagVy(p.dagar, dagIndex) : this.veckoVy(p.dagar)}</section>
        ${this.claudeRuta()}
      </div>
    </div>
    ${this.vald ? this.detaljer(this.vald) : nothing}
    ${this.lucka ? this.luckDetalj(this.lucka) : nothing}
    ${this.lista ? this.heldagLista(this.lista) : nothing}`;
  }

  private heldagLista(l: { date: string; ev: PlanEvent[] }) {
    const stang = () => (this.lista = null);
    return html`<div class="scrim" @click=${(ev: Event) => ev.target === ev.currentTarget && stang()}>
      <div class="sheet" role="dialog" aria-label="Heldagar">
        <span class="label">${dagNamn(l.date, this.state.now, true)}</span>
        <span style="font-size:24px">Hela dagen</span>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${l.ev.map(
            (e) => html`<button class="btn2" style="justify-content:flex-start;text-align:left;height:auto;min-height:52px;padding:10px 16px;gap:10px;white-space:normal" @click=${() => { this.lista = null; this.vald = e; }}>
              <span class="dot" style="background:${e.colors?.[0] ?? 'var(--text3)'}"></span><span style="display:flex;flex-direction:column"><span>${e.title}</span>
              <span class="muted">${e.vem.length ? e.vem.join(', ') : 'Hela familjen'}${e.fran === 'telefon' ? ' · telefonens kalender' : ''}</span></span></button>`,
          )}
        </div>
        <div class="topp" style="justify-content:flex-end">
          ${this.dag !== l.date ? html`<button class="btn2" @click=${() => { this.dag = l.date; stang(); }}>Visa dagen</button>` : nothing}
          <button class="btn1" @click=${stang}>Klar</button>
        </div>
      </div>
    </div>`;
  }

  private luckDetalj(l: LedigTid) {
    const stang = () => (this.lucka = null);
    return html`<div class="scrim" @click=${(ev: Event) => ev.target === ev.currentTarget && stang()}>
      <div class="sheet" role="dialog" aria-label="Ledig tid">
        <span class="label">${dagNamn(l.dag, this.state.now, true)} · ${spann(l)}</span>
        <span style="font-size:24px">Ledigt${l.vem.length ? ` för ${l.vem.join(', ')}` : ' för hela familjen'}</span>
        <div class="claude-line">${spark(18)}<span class="serif" style="font-size:19px;line-height:1.45">${l.text || 'Claude såg inget inbokat då.'}</span></div>
        <span class="muted">Claudes bedömning utifrån kalendern. Den kan ha fel om något inte står i kalendern.</span>
        <div class="topp" style="justify-content:flex-end">
          <button class="btn2" @click=${() => { this.dag = l.dag; stang(); }}>Visa dagen</button>
          <button class="btn1" @click=${stang}>Klar</button>
        </div>
      </div>
    </div>`;
  }

  // ---- veckan ---------------------------------------------------------------
  private veckoVy(alla: PlanDag[]) {
    const people = this.state.people ?? [];
    const dagar = alla.slice(this.vecka * 7, this.vecka * 7 + 7);
    const t = timmar(alla);
    const krock = this.krockSet(alla);
    const passar = (e: PlanEvent) => !this.filter || !e.vem.length || e.vem.includes(this.filter);
    const idag = alla[0].date;
    const luckor = this.luckor(this.filter);
    const fokus = this.fokusSet(alla);
    return html`
      <div class="topp">
        <div class="rubrik">
          <h1>Vecka ${veckonummer(datum(dagar[0].date))}</h1>
          <span class="under">${intervall(dagar[0].date, dagar[dagar.length - 1].date)}${this.veckoRad(dagar)}</span>
        </div>
        <span class="grow"></span>
        <div class="seg2 ${this.vecka === 1 ? 'andra' : ''}" role="group" aria-label="Vecka">
          <span class="glid" aria-hidden="true"></span>
          <button aria-pressed=${this.vecka === 0 ? 'true' : 'false'} @click=${() => (this.vecka = 0)}>Den här veckan</button>
          <button aria-pressed=${this.vecka === 1 ? 'true' : 'false'} @click=${() => (this.vecka = 1)}>Nästa vecka</button>
        </div>
      </div>
      ${people.length
        ? html`<div class="chips" role="group" aria-label="Visa för">
            <button class="pill" aria-pressed=${!this.filter ? 'true' : 'false'} @click=${() => (this.filter = '')}>Alla</button>
            ${people.map(
              (x) => html`<button class="pill person" style="--f:${x.color}" aria-pressed=${this.filter === x.name ? 'true' : 'false'} @click=${() => (this.filter = this.filter === x.name ? '' : x.name)}>
                ${ansikte(x.name, x.color)}${x.name}</button>`,
            )}
          </div>`
        : nothing}
      ${this.fokusRad()}
      ${keyed(`v${this.vecka}`, html`<div class="schema ${fokus ? 'fokus' : ''}" style="--n:${dagar.length}">
        <div class="kolhuvud">
          ${dagar.map((d) => {
            const dt = datum(d.date);
            return html`<button class=${d.date === idag ? 'idag' : ''} aria-label="Visa ${dagNamn(d.date, this.state.now)}, vem som gör vad" title="Visa dagen" @click=${() => (this.dag = d.date)}>
              <span class="d">${d.date === idag ? 'i dag' : KORT[dt.getDay()]}</span><span class="n">${dt.getDate()}</span>${this.helgRad(d)}</button>`;
          })}
        </div>
        ${this.bandRad(dagar, passar)}
        ${this.axel(t, dagar[0].date === idag)}
        <div class="kropp">
          ${this.linjer(t)}
          ${dagar.map((d, i) => {
            const wd = datum(d.date).getDay();
            return html`<div class="kol ${wd === 0 || wd === 6 ? 'helg' : ''} ${d.date === idag ? 'idag' : ''}" style="--i:${i}">
              ${luckor.filter((l) => l.dag === d.date).map((l) => this.luckan(l, t))}
              ${block(d.events).map((b) => this.blocket(b.e, b.s, b.slut, b.kol, b.antal, t, krock.has(b.e), fokus ? !fokus.has(b.e) : !passar(b.e), false, !!fokus?.has(b.e)))}
              ${d.date === idag ? this.nuLinje(t) : nothing}
            </div>`;
          })}
        </div>
      </div>`)}
      <div class="forklaring">
        ${this.ledigForklaring()}
        <span><i style="width:8px;height:8px;border-radius:4px;background:var(--accent);vertical-align:1px"></i>Krockar</span>
        ${this.telefoner()}
      </div>`;
  }

  // ---- en dag, en kolumn per person ------------------------------------------
  private dagVy(alla: PlanDag[], i: number) {
    const d = alla[i];
    const people = this.state.people ?? [];
    const t = timmar(alla);
    const krock = this.krockSet(alla);
    const nu = this.state.now;
    // Personerna som kolumner; utan familj en enda kolumn.
    const banor: { namn: string; farg?: string }[] = people.length ? people.map((p) => ({ namn: p.name, farg: p.color })) : [{ namn: '' }];
    const familj = d.events.filter((e) => !e.vem.length);
    const fokus = this.fokusSet(alla);
    return html`
      <div class="topp">
        <button class="pill pil" aria-label="Föregående dag" ?disabled=${i === 0} @click=${() => (this.dag = alla[i - 1].date)}>‹</button>
        <h1>${dagNamn(d.date, nu, true)}${dagNamn(d.date, nu).startsWith('i ') ? html` <span class="muted" style="font-size:18px">${datum(d.date).toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' })}</span>` : nothing}${helgdagar(d).length ? html` <span style="font-size:18px;color:var(--accent-text)">${helgdagar(d)[0]}</span>` : nothing}</h1>
        <button class="pill pil" aria-label="Nästa dag" ?disabled=${i === alla.length - 1} @click=${() => (this.dag = alla[i + 1].date)}>›</button>
        <span class="grow"></span>
        <button class="pill" @click=${() => { this.vecka = i >= 7 ? 1 : 0; this.dag = ''; }}>← Veckan</button>
      </div>
      ${this.fokusRad()}
      ${keyed(`d${d.date}`, html`<div class="schema ${fokus ? 'fokus' : ''}" style="--n:${banor.length}">
        <div class="kolhuvud">
          ${banor.map((b) => html`<button class="pers" tabindex="-1">${b.farg ? ansikte(b.namn, b.farg) : nothing}${b.namn || 'Alla'}</button>`)}
        </div>
        <div class="heldag dagrad">
          ${d.events.filter((e) => !e.time && !arHelgdag(e)).map((e) => html`<button class="band" style=${this.tonStil(e)} @click=${() => (this.vald = e)}>
              <span class="bt">${e.title}</span>${e.vem.length ? html`<span class="bv">${e.vem.join(', ')}</span>` : nothing}</button>`)}
        </div>
        ${this.axel(t, i === 0)}
        <div class="kropp">
          ${this.linjer(t)}
          ${people.length ? this.luckor('').filter((l) => l.dag === d.date && !l.vem.length).map((l) => this.luckan(l, t, true)) : nothing}
          ${banor.map((b, j) => {
            const egna = d.events.filter((e) => e.time && (!b.namn || e.vem.includes(b.namn) || !e.vem.length));
            return html`<div class="kol" style="--i:${j}">
              ${this.luckor(b.namn).filter((l) => l.dag === d.date && (!people.length || l.vem.length)).map((l) => this.luckan(l, t))}
              ${block(egna).map((x) => this.blocket(x.e, x.s, x.slut, x.kol, x.antal, t, krock.has(x.e), !!fokus && !fokus.has(x.e), b.namn !== '' && familj.includes(x.e), !!fokus?.has(x.e), b.namn !== ''))}
              ${i === 0 ? this.nuLinje(t) : nothing}
            </div>`;
          })}
        </div>
      </div>`)}
      <div class="forklaring">
        ${this.ledigForklaring()}
        <span><i style="background:color-mix(in srgb,var(--text3) 16%,var(--surface))"></i>Hela familjen</span>
        <span><i style="width:8px;height:8px;border-radius:4px;background:var(--accent);vertical-align:1px"></i>Krockar</span>
      </div>`;
  }

  /** Vilka telefoners kalendrar som finns med, och vilka som saknas. */
  private telefoner() {
    const t = this.state.planering?.telefoner ?? [];
    if (!t.length) return nothing;
    const nu = this.state.now.getTime();
    const nar = (at: number) => {
      const min = Math.round((nu - at) / 60_000);
      return min < 60 ? `för ${Math.max(1, min)} min sedan` : min < 36 * 60 ? `kl ${hhmm(at)}` : `${Math.round(min / 1440)} dagar sedan`;
    };
    // Barn utan telefon synkar aldrig: visa bara de telefoner som skickat något, och en länk om ingen har det.
    const synkade = t.filter((x) => x.at);
    const lank = 'color:inherit;text-decoration:underline;text-underline-offset:3px;min-height:48px;display:inline-flex;align-items:center;gap:6px';
    if (!synkade.length) return html`<a href="#/kopplingar" style="${lank};color:var(--accent-text)">Inga telefonkalendrar än: koppla</a>`;
    return html`<span style="display:inline-flex;gap:12px;align-items:center;flex-wrap:wrap">📱
      ${synkade.map((x) => {
        const gammal = nu - x.at! > 2 * 86_400_000;
        const t = html`<span class="dot" style="background:${x.farg}"></span>${x.namn} ${nar(x.at!)}`;
        return gammal ? html`<a href="#/kopplingar" title="Har inte synkat på länge" style="${lank};color:var(--accent-text)">${t}</a>` : html`<span style="display:inline-flex;align-items:center;gap:6px" title="${x.antal} händelser">${t}</span>`;
      })}</span>`;
  }

  // ---- delar av schemat --------------------------------------------------------
  private krockSet(alla: PlanDag[]) {
    return new Set<PlanEvent>(alla.flatMap((d) => krockar(d)).flatMap((k) => [k.a, k.b]));
  }

  private pos(min: number, t: { fran: number; till: number }) {
    return ((min - t.fran * 60) / ((t.till - t.fran) * 60)) * 100;
  }

  private axel(t: { fran: number; till: number }, medNu = false) {
    const h: TemplateResult[] = [];
    const n = this.state.now;
    const m = n.getHours() * 60 + n.getMinutes();
    const nu = medNu && m >= t.fran * 60 && m <= t.till * 60;
    for (let x = t.fran + 1; x < t.till; x++) {
      // Timmen intill klockslaget göms, så att de inte krockar.
      if (nu && Math.abs(x * 60 - m) < 20) continue;
      h.push(html`<span style="top:${this.pos(x * 60, t)}%">${String(x).padStart(2, '0')}</span>`);
    }
    return html`<div class="axel" aria-hidden="true">${h}${nu ? html`<span class="nutid" style="top:${this.pos(m, t)}%">${klocka(m)}</span>` : nothing}</div>`;
  }

  /** Händelserna Claudes valda punkt gäller, eller null. */
  private fokusSet(alla: PlanDag[]): Set<PlanEvent> | null {
    if (!this.fokus) return null;
    const e = punktensHandelser(this.fokus, alla);
    return e.length ? new Set(e) : null;
  }

  /** Raden som visar vilken av Claudes punkter som lyser i schemat. */
  private fokusRad() {
    const f = this.fokus;
    if (!f) return nothing;
    return html`<div class="fokusrad">${spark(16)}<span class="grow">${f.text}</span>
      <button class="pill" style="min-height:40px" @click=${() => (this.fokus = null)}>Visa allt</button></div>`;
  }

  /** En kort rad om veckan: hur mycket som händer och vad Claude ser. */
  private veckoRad(dagar: PlanDag[]) {
    const n = dagar.reduce((x, d) => x + d.events.filter((e) => e.time).length, 0);
    const k = dagar.reduce((x, d) => x + krockar(d).length, 0);
    const delar = [n ? `${n} ${n === 1 ? 'händelse' : 'händelser'}` : 'inget inbokat'];
    if (k) delar.push(`${k} ${k === 1 ? 'krock' : 'krockar'}`);
    return ` · ${delar.join(' · ')}`;
  }

  private linjer(t: { fran: number; till: number }) {
    const h: TemplateResult[] = [];
    for (let x = t.fran + 1; x < t.till; x++) h.push(html`<div class="linje" style="top:${this.pos(x * 60, t)}%"></div>`);
    return h;
  }

  /** Claudes lediga tid, för alla eller en person. Panelen räknar inte ut någon själv. */
  private luckor(vem: string): LedigTid[] {
    const p = this.state.planering;
    if (p?.av !== 'claude') return [];
    return (p.plan.ledigt ?? []).filter((l) => !vem || !l.vem.length || l.vem.includes(vem));
  }

  private luckan(l: LedigTid, t: { fran: number; till: number }, hela = false) {
    const s = Math.max(l.s, t.fran * 60);
    const slut = Math.min(l.slut, t.till * 60);
    if (slut <= s) return nothing;
    const top = this.pos(s, t);
    return html`<button class="ledig ${hela ? 'hela' : ''}" style="top:${top}%;height:${this.pos(slut, t) - top}%" aria-label="Ledigt ${spann(l)}${l.vem.length ? ` för ${l.vem.join(', ')}` : ''}: ${l.text}" @click=${() => (this.lucka = l)}>
      <span>${hela ? `Ledigt för alla · ${spann(l)}` : 'Ledigt'}</span>${hela ? html`<span class="varfor-l">${l.text}</span>` : html`<span>${spann(l)}</span>`}</button>`;
  }

  private ledigForklaring() {
    const p = this.state.planering!;
    if (p.av === 'claude' && p.plan.ledigt?.length)
      return html`<span><i style="background:color-mix(in srgb,var(--ok) 18%,transparent)"></i>Ledigt enligt Claude</span>`;
    return html`<span>${p.claude ? (p.arbetar ? 'Claude letar efter ledig tid …' : p.av === 'claude' ? 'Claude såg ingen ledig tid att föreslå.' : 'Ledig tid visas när Claude har tittat.') : 'Ledig tid kräver Claude.'}</span>`;
  }

  /** Helgdagen som en rad under datumet, i stället för en heldag i schemat. */
  private helgRad(d: PlanDag) {
    const h = helgdagar(d);
    return h.length ? html`<span class="helgnamn" title=${h.join(', ')}>${h[0]}</span>` : nothing;
  }

  /** Heldagar: högst `max` lappar, resten som "+ 2 till" som öppnar dagen. */
  /** Personens färg som en mjuk ton (flera personer: den första, med prickar för resten). */
  private tonStil(e: PlanEvent) {
    const c = e.colors?.[0];
    return c ? `--ton:${c}` : '';
  }

  /** Heldagarna som band över de dagar de gäller, högst tre rader; resten som "+2" per dag. */
  private bandRad(dagar: PlanDag[], passar: (e: PlanEvent) => boolean) {
    const { band, dolda, rader } = heldagsband(dagar, passar, 3);
    if (!rader) return html`<div class="heldag" style="height:6px"></div>`;
    return html`<div class="heldag" style="grid-template-rows:repeat(${rader}, 30px)">
      ${band.map(
        (b) => html`<button class="band" style="grid-column:${b.start + 1} / span ${b.langd};grid-row:${b.rad + 1};${this.tonStil(b.e)}"
          aria-label="${b.e.title}${b.e.vem.length ? `, ${b.e.vem.join(', ')}` : ''}, hela dagen" title=${b.e.title} @click=${() => (this.vald = b.e)}>
          <span class="bt">${b.e.title}</span>${b.langd > 1 && b.e.vem.length ? html`<span class="bv">${b.e.vem.join(', ')}</span>` : nothing}</button>`,
      )}
      ${dolda.map((ev, i) =>
        ev.length
          ? html`<button class="band fler" style="grid-column:${i + 1};grid-row:${rader}" aria-label="${ev.length} heldagar till" @click=${() => (this.lista = { date: dagar[i].date, ev: dagar[i].events.filter((e) => !e.time && !arHelgdag(e) && passar(e)) })}>+${ev.length}</button>`
          : nothing,
      )}
    </div>`;
  }

  private nuLinje(t: { fran: number; till: number }) {
    const n = this.state.now;
    const m = n.getHours() * 60 + n.getMinutes();
    if (m < t.fran * 60 || m > t.till * 60) return nothing;
    return html`<div class="nu" style="top:${this.pos(m, t)}%"></div>`;
  }

  private blocket(e: PlanEvent, s: number, slut: number, kol: number, antal: number, t: { fran: number; till: number }, krock: boolean, dim: boolean, familj = false, lyser = false, utanAnsikten = false) {
    const top = this.pos(s, t);
    const h = this.pos(slut, t) - top;
    // Överlapp läggs i kaskad (som i en kalenderapp): det senare blocket förskjuts och hamnar överst.
    const steg = antal > 1 ? Math.min(35, 70 / (antal - 1)) : 0;
    const left = kol * steg;
    const w = 100 - left;
    // Korta block i smala kolumner får bara färgen; ansiktena tar annars titelns plats.
    const folk = utanAnsikten || (this.dag === '' && slut - s < 120) || slut - s < 45 ? [] : this.folk(e);
    return html`<button class="blk ${slut - s < 75 ? 'kort' : ''} ${krock ? 'krock' : ''} ${dim ? 'dim' : ''} ${familj ? 'familj' : ''} ${lyser ? 'lyser' : ''} ${folk.length ? 'medfolk' : ''}"
      style="top:${top}%;height:calc(${h}% - 2px);min-height:24px;left:calc(${left}% + 1px);width:calc(${w}% - 2px);z-index:${1 + kol};${this.tonStil(e)}"
      aria-label="${e.time}${e.end ? `–${e.end}` : ''} ${e.title}${e.vem.length ? `, ${e.vem.join(', ')}` : ''}${krock ? ', krockar' : ''}" @click=${() => (this.vald = e)}>
      ${folk.length ? html`<span class="ansikten">${folk.slice(0, 3).map((x) => ansikte(x.namn, x.farg, true))}</span>` : nothing}
      <span class="r titel">${e.title}</span>
      <span class="t">${klocka(s)}${e.end ? `–${e.end}` : ''}</span>
      ${e.notering ? html`<span class="r not" style="color:var(--accent-text)">${e.notering}</span>` : nothing}
    </button>`;
  }

  /** Personerna en händelse gäller, med färg. */
  private folk(e: PlanEvent): { namn: string; farg: string }[] {
    return e.vem.map((n, i) => ({ namn: n, farg: e.colors?.[i] ?? 'var(--text3)' }));
  }

  // ---- Claude ------------------------------------------------------------------
  private vaxlaClaude() {
    this.dold = !this.dold;
    localStorage.setItem('planering-claude-dold', this.dold ? '1' : '0');
  }

  private claudeRuta() {
    const p = this.state.planering!;
    const a = this.actions;
    if (this.dold)
      return html`<button class="tile skena" aria-label="Visa Claudes förslag (${p.plan.punkter.length})" @click=${() => this.vaxlaClaude()}>
        ${spark(22)}<span class="antal">${p.plan.punkter.length}</span><span class="lodrat">Claude planerar</span></button>`;
    const status = p.arbetar
      ? 'Claude tittar på kalendern …'
      : p.av === 'claude'
        ? `Claude tittade kl ${hhmm(p.at)}.${p.inaktuell ? ' Kalendern har ändrats sedan dess.' : ''}`
        : p.claude
          ? 'Panelens egna förslag. Låt Claude titta för fler.'
          : 'Panelens egna förslag (ingen Claude-nyckel).';
    return html`<section class="tile claude">
      <div class="chuvud">
        ${spark(20)}<span style="font-size:20px;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Claude planerar</span>
        <button class="omigen" aria-label="Fäll ihop" title="Ge schemat hela bredden" @click=${() => this.vaxlaClaude()}>›</button>
        ${p.claude
          ? html`<button class="omigen" ?disabled=${p.arbetar} aria-label=${p.av === 'claude' ? 'Fråga Claude igen' : 'Låt Claude titta'} title=${status} @click=${() => void a.planera?.(true)}>
              <span class=${p.arbetar ? 'snurr' : ''}>↻</span></button>`
          : nothing}
      </div>
      ${p.plan.overblick
        ? html`<button class="overblick serif ${this.mer ? 'mer' : ''}" aria-expanded=${this.mer ? 'true' : 'false'} @click=${() => (this.mer = !this.mer)}>${p.plan.overblick}</button>`
        : nothing}
      ${this.msg ? html`<span class="msg">${this.msg}</span>` : nothing}
      <div class="punkter">
        ${p.plan.punkter.length ? p.plan.punkter.map((x, i) => this.punkt(x, i, p.av === 'claude')) : html`<span class="muted">Inget som behöver göras just nu.</span>`}
      </div>
      <span class="muted" style="font-size:15px">${status}</span>
    </section>`;
  }

  private punkt(x: PlanPunkt, i: number, avClaude: boolean) {
    const a = this.actions;
    const t = TYP[x.typ];
    const klar = this.gjort.includes(x.text);
    const h = x.handling;
    const finns = !!x.dag && !!this.state.planering?.dagar.some((d) => d.date === x.dag);
    let knapp: TemplateResult | null = null;
    if (h?.typ === 'handla' && a.addShop)
      knapp = html`<button class="btn2" ?disabled=${klar} @click=${() => this.gor(x, () => h.saker.forEach((n) => a.addShop!(n)), `${h.saker.join(', ')} på inköpslistan.`)}>
        ${klar ? '✓ På inköpslistan' : `Lägg på inköpslistan: ${h.saker.join(', ')}`}</button>`;
    else if (h?.typ === 'handelse' && a.addEvent) {
      const ids = (this.state.people ?? []).filter((p) => h.vem.some((n) => n.toLowerCase() === p.name.toLowerCase())).map((p) => p.id);
      knapp = html`<button class="btn2" ?disabled=${klar} @click=${() => this.gor(x, () => a.addEvent!(h.datum, h.tid, h.titel, ids.length ? { vem: ids } : undefined), `”${h.titel}” ligger i kalendern.`)}>
        ${klar ? '✓ Inlagt' : `Lägg in: ${h.titel}, ${dagNamn(h.datum, this.state.now)}${h.tid ? ` ${h.tid}` : ''}`}</button>`;
    }
    const visas = this.fokus?.text === x.text;
    const kanVisa = finns && punktensHandelser(x, this.state.planering!.dagar).length > 0;
    return html`<div class="punkt ${visas ? 'vald' : ''} ${klar ? 'klar' : ''}" style="--i:${i}" role=${kanVisa ? 'button' : nothing}
      aria-pressed=${kanVisa ? (visas ? 'true' : 'false') : nothing} @click=${(ev: Event) => kanVisa && !(ev.target as HTMLElement).closest('button') && this.visaPunkt(x)}>
      <span class="hu"><span class="ikon ${x.typ === 'krock' ? 'krock' : ''}">${klar ? html`<span class="bock">✓</span>` : t.ikon}</span><span class=${x.typ === 'krock' ? 'krock' : ''}>${t.namn}</span>
        ${x.dag ? (finns ? html`<button class="daglank" @click=${() => (this.dag = x.dag!)}>${dagNamn(x.dag, this.state.now)}</button>` : html`<span>· ${dagNamn(x.dag, this.state.now)}</span>`) : nothing}
        <span class="grow"></span>
        ${avClaude && a.planBort ? html`<button class="x" aria-label="Ta bort förslaget" @click=${() => a.planBort!(i)}>×</button>` : nothing}</span>
      <p>${x.text}</p>
      ${knapp ? html`<div class="knappar">${knapp}</div>` : nothing}
      ${kanVisa && !visas ? html`<span class="visa">Tryck för att se det i schemat</span>` : nothing}
    </div>`;
  }

  /** Visa punktens händelser i schemat (rätt vecka eller dag), eller sluta visa. */
  private visaPunkt(x: PlanPunkt) {
    if (this.fokus?.text === x.text) {
      this.fokus = null;
      return;
    }
    this.fokus = x;
    const dagar = this.state.planering!.dagar;
    const i = dagar.findIndex((d) => d.date === x.dag);
    if (this.dag) this.dag = x.dag!;
    else if (i >= 0) this.vecka = i >= 7 ? 1 : 0;
  }

  /** Bara efter ett tryck: gör förslaget och visa att det är gjort. */
  private gor(x: PlanPunkt, fn: () => void, text: string) {
    fn();
    this.gjort = [...this.gjort, x.text];
    this.msg = text;
    const n = ++this.tick;
    setTimeout(() => n === this.tick && (this.msg = ''), 5000);
  }

  private detaljer(e: PlanEvent) {
    const a = this.actions;
    const people = this.state.people ?? [];
    const stang = () => (this.vald = null);
    const kanAndra = (e.fran === 'panel' && !!e.id && !!a.setEventVem) || (e.fran === 'telefon' && !!e.nyckel && !!a.setTelefonVem);
    const valj = (ids: string[]) => {
      if (e.fran === 'panel') a.setEventVem!(e.id!, ids);
      else a.setTelefonVem!(e.nyckel!, ids);
      const valda = people.filter((p) => ids.includes(p.id));
      this.vald = { ...e, vemIds: ids, vem: valda.map((p) => p.name), colors: valda.map((p) => p.color), vemKalla: ids.length ? 'vald' : undefined };
    };
    const folk = this.folk(e);
    const nar = e.time ? `${e.time}${e.end ? `–${e.end}` : ''}` : 'Hela dagen';
    const p = this.state.planering;
    const punkter = p ? p.plan.punkter.filter((x) => punktensHandelser(x, p.dagar).some((y) => y.title === e.title && y.date === e.date)) : [];
    return html`<div class="scrim" @click=${(ev: Event) => ev.target === ev.currentTarget && stang()}>
      <div class="sheet" role="dialog" aria-label=${e.title}>
        <div class="huvud">
          <div class="grow">
            <span class="label">${dagNamn(e.date, this.state.now, true)}</span>
            <span class="titel">${e.title}</span>
            <span class="nar">${nar}${e.plats ? html` · ${e.plats}` : nothing}</span>
          </div>
          ${folk.length ? html`<span class="ansikten">${folk.map((x) => html`<span class="ansikte stor" style="--f:${x.farg}" title=${x.namn}>${x.namn.slice(0, 1).toUpperCase()}</span>`)}</span>` : nothing}
        </div>
        ${e.notering ? html`<span style="color:var(--accent-text)">Kom ihåg: ${e.notering}</span>` : nothing}
        ${punkter.map((x) => html`<div class="claudeord">${spark(18)}<span class="serif">${x.text}</span></div>`)}
        <div class="varfor">${this.varfor(e)}</div>
        ${kanAndra && people.length
          ? html`<span class="label">Vem gäller det?</span>
              <ch-vem .people=${people} .value=${e.vemIds ?? []} @change=${(ev: CustomEvent<string[]>) => valj(ev.detail)}></ch-vem>`
          : nothing}
        <div class="topp" style="justify-content:flex-end">
          ${!this.dag ? html`<button class="btn2" @click=${() => { this.dag = e.date; stang(); }}>Visa dagen</button>` : nothing}
          ${kanAndra && e.vemKalla === 'vald' ? html`<button class="btn2" @click=${() => valj([])}>Automatiskt</button>` : nothing}
          <span class="grow"></span>
          ${e.fran === 'panel' && e.id && a.removeEvent ? html`<button class="btn2" @click=${() => { a.removeEvent!(e.id!); stang(); }}>Ta bort</button>` : nothing}
          <button class="btn1" @click=${stang}>Klar</button>
        </div>
      </div>
    </div>`;
  }

  /** Varför händelsen gäller de personerna, i en mening. */
  private varfor(e: PlanEvent) {
    const vem = e.vem.join(' och ');
    const kalla = e.fran === 'telefon' ? ' Kommer från telefonens kalender.' : '';
    switch (e.vemKalla) {
      case 'namn':
        return html`<span>Kopplad till ${vem} eftersom namnet står i titeln.${kalla}</span>`;
      case 'claude':
        return html`${spark(15)}<span>Claude tror att det gäller ${vem}, utifrån resten av kalendern. Välj nedan om det inte stämmer.</span>`;
      case 'vald':
        return html`<span>${vem ? `Gäller ${vem}` : 'Gäller hela familjen'}, valt här på panelen.${kalla}</span>`;
      case 'telefon':
        return html`<span>Från ${/[sxz]$/i.test(vem) ? vem : `${vem}s`} telefon. Välj nedan om det gäller någon annan.</span>`;
      default:
        return html`<span>Gäller hela familjen.${kalla} Står ett namn i titeln kopplas den till personen.</span>`;
    }
  }
}
customElements.define('ch-planering', ChPlanering);
