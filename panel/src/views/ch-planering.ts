import { css, html, nothing, type TemplateResult } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';
import '../components/ch-vem';
import {
  arHelgdag,
  block,
  heldagsband,
  dagNamn,
  helgdagar,
  klocka,
  krockar,
  punktensHandelser,
  rubrikFor,
  spann,
  timmar,
  type LedigTid,
  type PlanDag,
  type PlanEvent,
  type PlanPunkt,
  type NyHandelse,
  type PlanSvar,
  type PunktTyp,
} from '../data/planering';

const IKON: Record<PunktTyp, string> = { krock: '⚠︎', forbered: '✓', handla: '🛒', skjuts: '🚗', tips: '✳' };

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
const KORT = ['sön', 'mån', 'tis', 'ons', 'tor', 'fre', 'lör'];
const MAN = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];
const datum = (d: string) => new Date(d + 'T12:00');
const minuter = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Frågor att börja med, så att ingen behöver komma på en själv. */
const FORSLAG = ['Hitta tid för något tillsammans', 'Vem behöver skjuts i veckan?', 'Vad behöver vi handla inför helgen?'];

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
const ansikte = (namn: string, farg: string, storlek: 'liten' | '' | 'stor' | 'ny' = '') =>
  html`<span class="ansikte ${storlek}" style="--f:${farg}" aria-hidden="true">${namn.slice(0, 1).toUpperCase()}</span>`;

type Tid = { fran: number; till: number };

/** Det som fylls i när någon lägger in en händelse. */
interface Utkast {
  titel: string;
  slag: 'tid' | 'heldag' | 'flera';
  datum: string;
  tillDatum: string;
  tid: string;
  slut: string;
  vem: string[];
  /** Meningen till Claude, och om Claude fyller i just nu. */
  mening: string;
  tolkar: boolean;
  fel: string;
  /** Samma tid varje vecka från datum till tillDatum. */
  varjeVecka: boolean;
  /** Ändrar en befintlig händelse (dess id) i stället för att lägga in en ny. */
  redigera?: string;
}

const VECKODAG = ['söndag', 'måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag'];
const ymdAv = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const plus = (t: string, min: number) => {
  const m = Math.min(23 * 60 + 59, minuter(t) + min);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/**
 * Familjeplaneringen. Ett lugnt schema över hela bredden, och Claude inuti det:
 * en kort överblick överst, förslagen som knappar som visar vad de gäller i
 * schemat, och en rad längst ner där man kan fråga Claude om veckan. Claudes
 * förslag till nya händelser syns streckade i schemat tills någon lägger in dem.
 */
export class ChPlanering extends View {
  static properties = {
    ...View.properties,
    vecka: { state: true },
    filter: { state: true },
    dag: { state: true },
    vald: { state: true },
    lucka: { state: true },
    lista: { state: true },
    fokus: { state: true },
    oversikt: { state: true },
    fraga: { state: true },
    svar: { state: true },
    msg: { state: true },
    gjort: { state: true },
    skriver: { state: true },
    ny: { state: true },
    angra: { state: true },
    taBort: { state: true },
    nyaOppen: { state: true },
    komOppen: { state: true },
  };
  vecka: 0 | 1 = 0;
  /** Bara det som gäller en person (namn), eller alla. */
  filter = '';
  /** Dagsvyn för ett datum, eller veckan. */
  dag = '';
  vald: PlanEvent | null = null;
  lucka: LedigTid | null = null;
  lista: { date: string; ev: PlanEvent[] } | null = null;
  /** Claudes punkt som visas: händelserna den gäller lyser i schemat. */
  fokus: PlanPunkt | null = null;
  /** Claudes hela överblick och alla punkter, som blad. */
  oversikt = false;
  fraga = '';
  /** Senaste frågan till Claude och svaret (null medan Claude tänker). */
  svar: { fraga: string; svar: PlanSvar | null; laddar: boolean } | null = null;
  msg = '';
  /** Förslag (punktens text eller händelsens nyckel) som redan är gjorda. */
  gjort: string[] = [];
  /** Frågefältet är öppet (förslagen byts mot frågor att ställa). */
  skriver = false;
  /** Bladet för att lägga in en händelse, med det som är ifyllt. */
  ny: Utkast | null = null;
  /** Bladet med namn i kalendern som inte är tillagda i familjen. */
  nyaOppen = false;
  komOppen = false;
  /** Dagbokens poster för meddelandets Ångra-knapp. */
  angra: string[] = [];
  /** Detaljerna: valet mellan en dag, framåt och hela serien visas. */
  taBort = false;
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
      .yta { flex-grow: 1; min-height: 0; overflow: hidden; gap: 14px; padding: 22px 26px 18px; position: relative; }
      .flyt { position: absolute; left: 26px; bottom: 88px; width: min(620px, 56%); display: flex; flex-direction: column; gap: 10px; z-index: 8; }
      .flyt.hoger { left: auto; right: 26px; }
      .flyt > .punkt, .flyt > .svar { box-shadow: 0 0 0 1px var(--line), 0 20px 50px rgba(0, 0, 0, 0.5); }
      .msg .angra { margin-left: 12px; min-height: 48px; padding: 0 18px; border-radius: 20px; border: none; background: var(--surface); color: var(--text); font: inherit; font-size: 15px; cursor: pointer; }
      .flyt > .msg:has(.angra) { padding: 4px 4px 4px 18px; border-radius: 28px; }
      .flyt > .msg { display: flex; align-items: center; align-self: flex-start; background: var(--surface2); padding: 10px 16px; border-radius: 20px; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.4); animation: upp 0.3s cubic-bezier(0.2, 0.8, 0.2, 1); }
      .helgnamn .fler { color: var(--text3); }
      a.chip { text-decoration: none; color: var(--accent-text); }
      .chip.kom { background: color-mix(in srgb, #8a9bd6 16%, var(--surface2)); }
      .chip.kom .ik { color: #b7c3ee; font-size: 17px; }
      .ansikte.ny { background: transparent; color: var(--f); box-shadow: inset 0 0 0 2px var(--f); }
      .folk button .ansikte.ny { box-shadow: inset 0 0 0 2px var(--f); }
      .folk button[aria-pressed='true'] .ansikte.ny { box-shadow: inset 0 0 0 2px var(--f), 0 0 0 2px var(--surface), 0 0 0 4px var(--f); }
      .chip .ansikten .ansikte { width: 28px; height: 28px; font-size: 13px; background: var(--surface); }
      .kolhuvud .pers.ny { color: var(--text2); cursor: pointer; }
      .laggin { color: var(--text); gap: 6px; padding: 0 18px 0 14px; }
      .kol { cursor: copy; }
      .sheet.ny { width: 680px; gap: 14px; }
      .falt.stor input { font-size: 17px; }
      .seg2.tre { grid-template-columns: 1fr 1fr 1fr; align-self: flex-start; }
      .seg2.tre .glid { width: calc(33.333% - 2.667px); }
      .seg2.slag-heldag .glid { transform: translateX(100%); }
      .seg2.slag-flera .glid { transform: translateX(200%); }
      .dagval { display: flex; gap: 0; overflow-x: auto; scrollbar-width: none; padding: 18px 0 2px; scroll-behavior: smooth; mask-image: linear-gradient(90deg, #000 92%, transparent); }
      .dagval::-webkit-scrollbar { display: none; }
      .dagval button {
        flex-shrink: 0; width: 58px; min-height: 64px; border: none; background: transparent; color: var(--text2); font: inherit; cursor: pointer;
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; line-height: 1.15; position: relative;
      }
      .dagval button .d { font-size: 15px; color: var(--text3); }
      .dagval button .n { font-size: 20px; color: var(--text); width: 38px; height: 38px; border-radius: 19px; display: grid; place-items: center; transition: background 0.15s; }
      .dagval button .m { position: absolute; top: -18px; font-size: 13px; color: var(--accent-text); }
      .dagval button.manad { border-left: 1px solid var(--divider); }
      .dagval button.i { overflow: visible; background: color-mix(in srgb, var(--accent) 14%, transparent); }
      .dagval button.i:has(+ button:not(.i)), .dagval button.i:last-child { border-radius: 0 16px 16px 0; }
      .dagval button:not(.i) + button.i, .dagval button.i:first-child { border-radius: 16px 0 0 16px; }
      .dagval button:not(.i) + button.i:has(+ button:not(.i)) { border-radius: 16px; }
      .dagval button.kant .n { background: var(--accent); color: #1c1b19; font-weight: 600; }
      .dagval button.gang .n { background: color-mix(in srgb, var(--accent) 28%, transparent); }
      .dagval.vecko button.kant .n { background: var(--accent); }
      .pill.vecka { gap: 8px; color: var(--text2); }
      .pill.vecka[aria-pressed='true'] { color: var(--text); background: color-mix(in srgb, var(--accent) 18%, var(--surface2)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 60%, transparent); }
      .krockrad { display: flex; gap: 12px; align-items: baseline; color: var(--text2); font-size: 16px; }
      .krockrad b { color: var(--text); font-weight: 500; }
      .krockrad .prick { width: 8px; height: 8px; border-radius: 4px; background: var(--accent); flex-shrink: 0; transform: translateY(-2px); }
      .tider { display: flex; gap: 14px; }
      .andringar { display: flex; flex-direction: column; gap: 6px; }
      .andring { display: flex; gap: 12px; align-items: baseline; padding: 8px 0; border-top: 1px solid var(--divider); font-size: 16px; }
      .andring b { font-weight: 500; }
      .andring .typ { flex-shrink: 0; min-width: 64px; font-size: 15px; color: var(--accent-text); }
      .andring.gjord { opacity: 0.55; }
      .andring.gjord b { text-decoration: line-through; }
      .tabort { display: flex; flex-direction: column; gap: 8px; padding: 14px 16px; border-radius: 18px; background: var(--surface2); animation: upp 0.25s cubic-bezier(0.2, 0.8, 0.2, 1); }
      .btn2.fara { color: #f08a7a; }
      .tider label { display: flex; align-items: center; gap: 10px; color: var(--text3); font-size: 16px; }
      .tider input { min-height: 48px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface2); color: var(--text); font: inherit; font-size: 18px; padding: 0 12px; color-scheme: dark; font-variant-numeric: tabular-nums; }
      .vemrad { display: flex; flex-direction: column; gap: 8px; }
      h1 { font-size: 28px; margin: 0; font-weight: 400; line-height: 1.1; letter-spacing: -0.01em; }
      .topp { display: flex; align-items: center; gap: 12px; }
      .grow { flex-grow: 1; min-width: 0; }
      .rubrik { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .rubrik h1 { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .rubrik .under { font-size: 15px; color: var(--text3); margin-left: 14px; letter-spacing: 0; }
      .rubrik .under a { color: var(--accent-text); text-decoration: underline; text-underline-offset: 3px; }
      .pill {
        min-height: 48px; padding: 0 18px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text2);
        font: inherit; font-size: 16px; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; white-space: nowrap;
      }
      .pil { width: 48px; padding: 0; justify-content: center; font-size: 20px; }

      /* Veckoväljaren */
      .seg2 { display: inline-grid; grid-template-columns: 1fr 1fr; padding: 4px; border-radius: 28px; background: var(--surface2); position: relative; flex-shrink: 0; }
      .seg2 button { position: relative; z-index: 1; min-height: 44px; padding: 0 18px; border: none; border-radius: 22px; background: transparent; color: var(--text3); font: inherit; font-size: 16px; cursor: pointer; transition: color 0.2s; white-space: nowrap; }
      .seg2 button[aria-pressed='true'] { color: var(--text); }
      .seg2 .glid { position: absolute; top: 4px; bottom: 4px; left: 4px; width: calc(50% - 4px); border-radius: 22px; background: var(--surface); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35); transition: transform 0.3s cubic-bezier(0.2, 0.8, 0.2, 1); }
      .seg2.andra .glid { transform: translateX(100%); }

      /* Personer */
      .ansikte {
        --f: var(--text3);
        width: 32px; height: 32px; border-radius: 50%; flex-shrink: 0; display: inline-grid; place-items: center;
        background: var(--f); color: #1c1b19; font-size: 15px; font-weight: 600; line-height: 1;
      }
      .ansikte.liten { width: 20px; height: 20px; font-size: 12px; box-shadow: 0 0 0 2px var(--surface); }
      .ansikte.stor { width: 44px; height: 44px; font-size: 19px; }
      .ansikten { display: inline-flex; }
      .ansikten .ansikte + .ansikte { margin-left: -6px; }
      .folk { display: flex; gap: 2px; align-items: center; }
      .folk button { width: 48px; height: 48px; border: none; background: transparent; border-radius: 24px; display: grid; place-items: center; cursor: pointer; padding: 0; transition: opacity 0.2s; }
      .folk button .ansikte { width: 36px; height: 36px; font-size: 16px; transition: box-shadow 0.2s, transform 0.15s; }
      .folk button[aria-pressed='true'] .ansikte { box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px var(--f); }
      .folk.valt button[aria-pressed='false'] { opacity: 0.4; }
      .folk button:active .ansikte { transform: scale(0.92); }

      /* Claude överst */
      .overblick { display: flex; gap: 12px; align-items: flex-start; flex-shrink: 0; margin-top: -4px; }
      .overblick .text {
        flex: 1; min-width: 0; border: none; background: transparent; color: var(--text2); padding: 0; text-align: left; cursor: pointer;
        font-family: var(--serif); font-size: 18px; line-height: 1.45; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
      }
      .overblick .ikon { margin-top: 3px; flex-shrink: 0; }
      .tanker { color: var(--text3); background: linear-gradient(90deg, var(--text3) 0%, var(--text) 50%, var(--text3) 100%); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; animation: skimmer 1.6s linear infinite; }
      @keyframes skimmer { from { background-position: 100% 0; } to { background-position: -100% 0; } }
      .andas { animation: andas 1.6s ease-in-out infinite; display: inline-flex; }
      @keyframes andas { 50% { opacity: 0.35; transform: scale(0.88) rotate(20deg); } }
      .omigen { width: 44px; height: 44px; border-radius: 22px; border: none; background: transparent; color: var(--text3); font-size: 20px; cursor: pointer; flex-shrink: 0; margin: -6px -6px 0 0; }
      .rad { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; -webkit-overflow-scrolling: touch; padding: 2px; margin: -2px; }
      .rad::-webkit-scrollbar { display: none; }
      .chip {
        flex-shrink: 0; min-height: 48px; padding: 0 16px 0 8px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text);
        font: inherit; font-size: 16px; display: inline-flex; align-items: center; gap: 10px; cursor: pointer; white-space: nowrap;
        transition: background 0.2s, border-color 0.2s, opacity 0.2s, transform 0.12s; animation: in 0.4s cubic-bezier(0.2, 0.8, 0.2, 1) backwards; animation-delay: calc(var(--i, 0) * 60ms);
      }
      .chip:active { transform: scale(0.97); }
      .chip .ik { width: 32px; height: 32px; border-radius: 16px; display: grid; place-items: center; background: var(--surface2); font-size: 15px; }
      .chip.krock .ik { background: color-mix(in srgb, var(--accent) 24%, var(--surface2)); color: var(--accent-text); }
      .chip .nar { color: var(--text3); }
      .chip[aria-pressed='true'] { background: var(--surface2); border-color: var(--accent); }
      .chip.klar { opacity: 0.55; }
      .chip.klar .ik { background: var(--ok); color: #1c1b19; }

      /* Punkten som visas */
      .punkt {
        display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 4px 14px; align-items: start; flex-shrink: 0;
        padding: 14px 14px 14px 16px; border-radius: 18px; background: color-mix(in srgb, var(--accent) 9%, var(--surface2)); animation: ned 0.28s cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      .punkt .ik { width: 32px; height: 32px; border-radius: 16px; display: grid; place-items: center; background: var(--surface); font-size: 15px; }
      .punkt .titel { font-size: 17px; font-weight: 500; }
      .punkt .text { font-family: var(--serif); font-size: 17px; line-height: 1.45; color: var(--text); }
      .punkt .knappar { grid-column: 2 / -1; display: flex; gap: 8px; flex-wrap: wrap; margin-top: 6px; }
      .punkt .stang { display: flex; gap: 4px; }
      .rund { width: 44px; height: 44px; border-radius: 22px; border: none; background: transparent; color: var(--text3); font-size: 22px; cursor: pointer; display: grid; place-items: center; flex-shrink: 0; }
      @keyframes ned { from { opacity: 0; transform: translateY(-6px); } }

      /* Schemat */
      .schema { flex-grow: 1; min-height: 0; display: grid; grid-template-columns: 52px minmax(0, 1fr); grid-template-rows: auto auto minmax(0, 1fr); column-gap: 8px; }
      .kolhuvud, .heldag, .kropp { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: 6px; }
      .kolhuvud { grid-column: 2; }
      .kolhuvud button {
        min-width: 0; min-height: 48px; border: none; border-radius: 14px; background: transparent; color: var(--text3); font: inherit; cursor: pointer;
        display: grid; grid-template-columns: auto auto; justify-content: center; align-items: center; column-gap: 8px; line-height: 1.2; transition: background 0.15s; padding: 2px 4px;
      }
      .kolhuvud button .d { font-size: 15px; }
      .kolhuvud button .n { font-size: 20px; color: var(--text); min-width: 34px; height: 34px; border-radius: 17px; display: grid; place-items: center; }
      .kolhuvud button .helgnamn { grid-column: 1 / -1; text-align: center; }
      .kolhuvud button.idag .d { color: var(--accent-text); }
      .kolhuvud button.idag .n { background: var(--accent); color: #1c1b19; font-weight: 600; }
      .kolhuvud button:hover { background: var(--surface2); }
      .kolhuvud .pers { flex-direction: row; gap: 10px; font-size: 17px; color: var(--text); cursor: default; }
      .kolhuvud .pers:hover { background: transparent; }
      .helgnamn { font-size: 15px; line-height: 1.2; color: var(--accent-text); max-width: 100%; padding: 0 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      /* Heldagar: band över dagarna de gäller. */
      .heldag { grid-column: 2; row-gap: 4px; padding: 4px 0 8px; }
      .heldag.dagrad { display: flex; flex-wrap: wrap; gap: 6px; }
      .band {
        --ton: var(--text3);
        min-width: 0; height: 30px; border: none; border-radius: 8px; font: inherit; font-size: 15px; color: var(--text); cursor: pointer;
        background: color-mix(in srgb, var(--ton) 24%, var(--surface)); padding: 0 10px; display: flex; align-items: center; gap: 8px; text-align: left;
      }
      .band .bt { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
      .band .bv { color: var(--text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; flex-shrink: 1; }
      .band.fler { background: transparent; color: var(--text3); justify-content: center; }
      .dagrad .band { height: 34px; padding: 0 14px; }
      .axel { grid-column: 1; grid-row: 3; position: relative; }
      .axel span { position: absolute; right: 2px; transform: translateY(-50%); font-size: 13px; color: var(--text3); font-variant-numeric: tabular-nums; letter-spacing: 0.02em; }
      .axel .nutid { right: 0; background: var(--accent); color: #1c1b19; font-weight: 600; padding: 2px 5px; border-radius: 7px; z-index: 2; }
      .kropp { grid-column: 2; grid-row: 3; position: relative; }
      .linje { position: absolute; left: 0; right: 0; border-top: 1px solid var(--divider); pointer-events: none; opacity: 0.7; }
      .kol { position: relative; min-width: 0; border-radius: 10px; }
      .kol.helg { background: rgba(255, 255, 255, 0.015); }
      .kol.idag { background: color-mix(in srgb, var(--accent) 5%, transparent); }
      .ledig {
        position: absolute; left: 3px; right: 3px; border-radius: 10px; border: none;
        background: color-mix(in srgb, var(--ok) 8%, transparent); color: var(--ok); font-size: 15px; padding: 6px 9px; overflow: hidden; line-height: 1.25;
        display: flex; flex-direction: column; font-family: inherit; text-align: left; cursor: pointer; z-index: 0;
      }
      .ledig.hela { z-index: 1; padding: 8px 14px; gap: 2px; background: color-mix(in srgb, var(--ok) 8%, var(--surface)); }
      .ledig .varfor-l { color: var(--text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .blk {
        --ton: var(--text3);
        position: absolute; border-radius: 10px; border: none; color: var(--text); font: inherit; text-align: left;
        background: color-mix(in srgb, var(--ton) 26%, var(--surface)); box-shadow: 0 0 0 2px var(--surface);
        padding: 6px 9px; overflow: hidden; cursor: pointer; display: flex; flex-direction: column; gap: 2px; line-height: 1.25; box-sizing: border-box;
      }
      .blk > span { flex-shrink: 0; }
      .blk .t { font-size: 15px; color: var(--text2); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .blk .r { font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .blk .r.titel { font-weight: 500; white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow-wrap: break-word; hyphens: auto; }
      .blk.kort { padding-top: 3px; padding-bottom: 3px; justify-content: center; }
      .blk.kort .r.titel { -webkit-line-clamp: 1; }
      .blk.kort .t, .blk.kort .not { display: none; }
      .blk.krock .titel::before { content: ''; display: inline-block; width: 8px; height: 8px; border-radius: 4px; background: var(--accent); margin-right: 6px; vertical-align: 1px; }
      .blk.dim { opacity: 0.25; }
      .blk.familj { background: color-mix(in srgb, var(--ton) 14%, var(--surface)); }
      .blk .ansikten { position: absolute; right: 6px; bottom: 6px; }
      .blk.lyser { box-shadow: 0 0 0 2px var(--accent), 0 8px 22px color-mix(in srgb, var(--accent) 30%, transparent); z-index: 6 !important; }
      .schema.fokus .ledig, .schema.fokus .band { opacity: 0.3; }
      /* Claudes förslag till nya händelser: streckade tills någon lägger in dem. */
      .spok {
        position: absolute; left: 3px; right: 3px; border-radius: 10px; border: 1.5px dashed var(--accent); z-index: 5; box-sizing: border-box;
        background: color-mix(in srgb, var(--accent) 10%, var(--surface)); color: var(--accent-text); padding: 6px 9px; font-size: 15px; line-height: 1.25;
        display: flex; flex-direction: column; overflow: hidden; animation: in 0.4s cubic-bezier(0.2, 0.8, 0.2, 1) backwards;
      }
      .spok b { font-weight: 500; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .nu { position: absolute; left: -4px; right: 0; height: 2px; background: var(--accent); pointer-events: none; z-index: 4; border-radius: 1px; }
      .nu::before { content: ''; position: absolute; left: -4px; top: -4px; width: 10px; height: 10px; border-radius: 5px; background: var(--accent); }
      .kol + .kol .nu::before { display: none; }

      /* Liv i schemat */
      .blk, .band, .ledig { transition: opacity 0.25s, box-shadow 0.25s, transform 0.12s; animation: in 0.36s cubic-bezier(0.2, 0.8, 0.2, 1) backwards; animation-delay: calc(var(--i, 0) * 30ms); }
      @keyframes in { from { opacity: 0; transform: translateY(6px); } }
      .blk:active, .band:active, .ledig:active { transform: scale(0.97); }

      /* Raden längst ner: förslag och fråga */
      .nederst { display: flex; gap: 12px; align-items: center; flex-shrink: 0; margin: 0; padding-top: 12px; border-top: 1px solid var(--divider); }
      .nederst .rad { flex: 1; min-width: 0; -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 40px), transparent); mask-image: linear-gradient(90deg, #000 calc(100% - 40px), transparent); padding-right: 40px; }
      .nederst .falt { width: 300px; flex: none; transition: width 0.3s cubic-bezier(0.2, 0.8, 0.2, 1); }
      .nederst.oppen .falt { width: 52%; }
      .fraga-chip { padding: 0 18px; color: var(--text2); }
      .falt {
        min-width: 0; display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 0 6px 0 16px; border-radius: 26px;
        background: var(--surface2); box-shadow: inset 0 0 0 1px var(--line); transition: box-shadow 0.2s;
      }
      .falt:focus-within { box-shadow: inset 0 0 0 1px var(--accent); }
      .falt input { flex: 1; min-width: 0; border: none; background: transparent; color: var(--text); font: inherit; font-size: 17px; outline: none; height: 50px; }
      .falt input::placeholder { color: var(--text3); }
      .skicka { width: 40px; height: 40px; border-radius: 20px; border: none; background: var(--accent); color: #1c1b19; font-size: 20px; cursor: pointer; display: grid; place-items: center; transition: opacity 0.2s, transform 0.15s; flex-shrink: 0; }
      .skicka:disabled { opacity: 0.25; cursor: default; }

      /* Claudes svar */
      .svar { flex-shrink: 0; max-height: 46vh; overflow: auto; display: flex; flex-direction: column; gap: 10px; padding: 14px 16px 16px 18px; border-radius: 20px; background: var(--surface2); animation: upp 0.3s cubic-bezier(0.2, 0.8, 0.2, 1); }
      .svar .q { display: flex; align-items: center; gap: 10px; color: var(--text3); font-size: 15px; margin: -6px -6px -4px 0; }
      .svar .a { display: flex; gap: 12px; align-items: flex-start; }
      .svar .a .serif { font-size: 18px; line-height: 1.5; }
      .svar .knappar { display: flex; gap: 8px; flex-wrap: wrap; padding-left: 32px; }
      .msg { color: var(--ok); font-size: 15px; }

      /* Blad */
      .scrim { position: absolute; inset: 0; background: rgba(20, 19, 18, 0.7); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); display: flex; align-items: center; justify-content: center; z-index: 10; animation: tona 0.2s ease-out; }
      .sheet { width: 620px; max-height: 90%; overflow: auto; background: var(--surface); border-radius: 28px; padding: 28px 30px; display: flex; flex-direction: column; gap: 16px; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.5); animation: upp 0.28s cubic-bezier(0.2, 0.8, 0.2, 1); }
      @keyframes tona { from { opacity: 0; } }
      @keyframes upp { from { opacity: 0; transform: translateY(16px) scale(0.985); } }
      .huvud { display: flex; align-items: flex-start; gap: 14px; }
      .huvud .grow { display: flex; flex-direction: column; gap: 4px; }
      .huvud .titel { font-size: 26px; line-height: 1.2; }
      .huvud .nar { font-size: 17px; color: var(--text2); font-variant-numeric: tabular-nums; }
      .varfor { display: flex; align-items: center; gap: 8px; color: var(--text3); font-size: 15px; }
      .claudeord { display: flex; gap: 12px; align-items: flex-start; padding: 14px 16px; border-radius: 18px; background: var(--surface2); }
      .claudeord .serif { font-size: 17px; line-height: 1.5; }
      .lista { display: flex; flex-direction: column; }
      .lista .post { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 14px; padding: 12px 0; border-top: 1px solid var(--divider); }
      .lista .post:first-child { border-top: none; }
      .lista .post .ik { width: 32px; height: 32px; border-radius: 16px; display: grid; place-items: center; background: var(--surface2); font-size: 15px; grid-row: span 2; }

      @media (prefers-reduced-motion: reduce) {
        .scrim, .sheet, .blk, .band, .ledig, .chip, .punkt, .svar, .spok, .tanker, .andas, .falt { animation: none !important; transition: none !important; }
      }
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
      <section class="tile yta">
        ${dagIndex >= 0 ? this.dagVy(p.dagar, dagIndex) : this.veckoVy(p.dagar)}
        ${this.nederst()}
        ${this.fokus || this.svar || this.msg
          ? html`<div class="flyt ${this.flytHoger() ? 'hoger' : ''}">
              ${this.msg
                ? html`<span class="msg">${this.msg}${this.angra.length && this.actions.undo
                    ? html`<button class="angra" @click=${() => { for (const x of [...this.angra].reverse()) this.actions.undo(x); this.visa('Ångrat. Allt är som innan.'); }}>Ångra</button>`
                    : nothing}</span>`
                : nothing}
              ${this.fokus ? this.punktRuta(this.fokus) : nothing}
              ${this.svarRuta()}
            </div>`
          : nothing}
      </section>
    </div>
    ${this.vald ? this.detaljer(this.vald) : nothing}
    ${this.lucka ? this.luckDetalj(this.lucka) : nothing}
    ${this.lista ? this.heldagLista(this.lista) : nothing}
    ${this.oversikt ? this.oversiktBlad() : nothing}
    ${this.ny ? this.nyBlad(this.ny) : nothing}
    ${this.nyaOppen ? this.nyaBlad() : nothing}
    ${this.komOppen ? this.komBlad() : nothing}`;
  }

  // ---- veckan ---------------------------------------------------------------
  private veckoVy(alla: PlanDag[]) {
    const dagar = alla.slice(this.vecka * 7, this.vecka * 7 + 7);
    const t = this.tid(alla);
    const krock = this.krockSet(alla);
    const passar = (e: PlanEvent) => !this.filter || !e.vem.length || e.vem.includes(this.filter);
    const idag = alla[0].date;
    const luckor = this.luckor(this.filter);
    const fokus = this.fokusSet(alla);
    const hb = heldagsband(dagar, passar, 2);
    return html`
      <div class="topp">
        <div class="rubrik grow">
          <h1>Vecka ${veckonummer(datum(dagar[0].date))}<span class="under">${intervall(dagar[0].date, dagar[dagar.length - 1].date)}${this.filter ? ` · bara ${this.filter}` : ''}</span></h1>
        </div>
        ${this.folkValjare()}
        <button class="pill laggin" @click=${() => this.oppnaNy()}><span style="font-size:22px;line-height:0">+</span> Lägg in</button>
        <div class="seg2 ${this.vecka === 1 ? 'andra' : ''}" role="group" aria-label="Vecka">
          <span class="glid" aria-hidden="true"></span>
          <button aria-pressed=${this.vecka === 0 ? 'true' : 'false'} @click=${() => (this.vecka = 0)}>Den här veckan</button>
          <button aria-pressed=${this.vecka === 1 ? 'true' : 'false'} @click=${() => (this.vecka = 1)}>Nästa vecka</button>
        </div>
      </div>
      ${this.claudeOverst()}
      ${keyed(
        `v${this.vecka}`,
        html`<div class="schema ${fokus ? 'fokus' : ''}" style="--n:${dagar.length}">
          <div class="kolhuvud">
            ${dagar.map((d, i) => {
              const dt = datum(d.date);
              return html`<button class=${d.date === idag ? 'idag' : ''} aria-label="Visa ${dagNamn(d.date, this.state.now)}, vem som gör vad" @click=${() => (this.dag = d.date)}>
                <span class="d">${d.date === idag ? 'i dag' : KORT[dt.getDay()]}</span><span class="n">${dt.getDate()}</span>${this.helgRad(d, hb.dolda[i].length)}</button>`;
            })}
          </div>
          ${this.bandRad(dagar, passar, hb)}
          ${this.axel(t, dagar[0].date === idag)}
          <div class="kropp">
            ${this.linjer(t)}
            ${dagar.map((d, i) => {
              const wd = datum(d.date).getDay();
              return html`<div class="kol ${wd === 0 || wd === 6 ? 'helg' : ''} ${d.date === idag ? 'idag' : ''}" style="--i:${i}" @click=${(ev: MouseEvent) => this.tomPlats(ev, d.date, t)}>
                ${luckor.filter((l) => l.dag === d.date).map((l) => this.luckan(l, t))}
                ${block(d.events).map((b) => this.blocket(b.e, b.s, b.slut, b.kol, b.antal, t, krock.has(b.e), fokus ? !fokus.has(b.e) : !passar(b.e), false, !!fokus?.has(b.e)))}
                ${this.spoken(d.date, t)}
                ${d.date === idag ? this.nuLinje(t) : nothing}
              </div>`;
            })}
          </div>
        </div>`,
      )}`;
  }

  // ---- en dag, en kolumn per person ------------------------------------------
  private dagVy(alla: PlanDag[], i: number) {
    const d = alla[i];
    const people = this.state.people ?? [];
    const t = this.tid(alla);
    const krock = this.krockSet(alla);
    const nu = this.state.now;
    const nya = this.state.planering!.nya.filter((n) => d.events.some((e) => e.vem.includes(n.namn)));
    const banor: { namn: string; farg?: string; id?: string; ny?: boolean }[] = people.length || nya.length
      ? [...people.map((p) => ({ namn: p.name, farg: p.color, id: p.id })), ...nya.map((n) => ({ namn: n.namn, farg: n.farg, ny: true }))]
      : [{ namn: '' }];
    const familj = d.events.filter((e) => !e.vem.length);
    const fokus = this.fokusSet(alla);
    const heldag = d.events.filter((e) => !e.time && !arHelgdag(e));
    const hd = helgdagar(d);
    return html`
      <div class="topp">
        <button class="pill pil" aria-label="Föregående dag" ?disabled=${i === 0} @click=${() => (this.dag = alla[i - 1].date)}>‹</button>
        <div class="rubrik grow">
          <h1>${dagNamn(d.date, nu, true)}<span class="under">${datum(d.date).toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' })}${hd.length ? ` · ${hd[0]}` : ''}</span></h1>
        </div>
        <button class="pill pil" aria-label="Nästa dag" ?disabled=${i === alla.length - 1} @click=${() => (this.dag = alla[i + 1].date)}>›</button>
        <button class="pill laggin" @click=${() => this.oppnaNy({ datum: d.date })}><span style="font-size:22px;line-height:0">+</span> Lägg in</button>
        <button class="pill" @click=${() => { this.vecka = i >= 7 ? 1 : 0; this.dag = ''; }}>← Veckan</button>
      </div>
      ${this.claudeOverst()}
      ${keyed(
        `d${d.date}`,
        html`<div class="schema ${fokus ? 'fokus' : ''}" style="--n:${banor.length}">
          <div class="kolhuvud">
            ${banor.map((b) => html`<button class="pers ${b.ny ? 'ny' : ''}" tabindex=${b.ny ? '0' : '-1'} title=${b.ny ? `${b.namn} finns inte i familjen än` : ''} @click=${() => b.ny && (this.nyaOppen = true)}>${b.farg ? ansikte(b.namn, b.farg, b.ny ? 'ny' : '') : nothing}${b.namn || 'Alla'}</button>`)}
          </div>
          ${heldag.length
            ? html`<div class="heldag dagrad">
                ${heldag.map((e, j) => html`<button class="band" style="--i:${j};${this.tonStil(e)}" @click=${() => (this.vald = e)}>
                    <span class="bt">${e.title}</span>${e.vem.length ? html`<span class="bv">${e.vem.join(', ')}</span>` : nothing}</button>`)}
              </div>`
            : html`<div class="heldag" style="height:4px;padding:0"></div>`}
          ${this.axel(t, i === 0)}
          <div class="kropp">
            ${this.linjer(t)}
            ${banor.length > 1 ? this.luckor('').filter((l) => l.dag === d.date && !l.vem.length).map((l) => this.luckan(l, t, true)) : nothing}
            ${banor.map((b, j) => {
              const egna = d.events.filter((e) => e.time && (!b.namn || e.vem.includes(b.namn) || !e.vem.length));
              return html`<div class="kol" style="--i:${j}" @click=${(ev: MouseEvent) => this.tomPlats(ev, d.date, t, b.id)}>
                ${this.luckor(b.namn).filter((l) => l.dag === d.date && (banor.length < 2 || l.vem.length)).map((l) => this.luckan(l, t))}
                ${block(egna).map((x) => this.blocket(x.e, x.s, x.slut, x.kol, x.antal, t, krock.has(x.e), !!fokus && !fokus.has(x.e), b.namn !== '' && familj.includes(x.e), !!fokus?.has(x.e), b.namn !== ''))}
                ${this.spoken(d.date, t, b.namn)}
                ${i === 0 ? this.nuLinje(t) : nothing}
              </div>`;
            })}
          </div>
        </div>`,
      )}`;
  }

  /** Familjen som runda brickor: tryck för att se bara den personens dagar. */
  private folkValjare() {
    const folk = [...(this.state.people ?? []).map((x) => ({ namn: x.name, farg: x.color, ny: false })), ...this.state.planering!.nya.map((x) => ({ ...x, ny: true }))];
    if (!folk.length) return nothing;
    return html`<div class="folk ${this.filter ? 'valt' : ''}" role="group" aria-label="Visa för">
      ${folk.map(
        (x) => html`<button style="--f:${x.farg}" aria-label=${x.namn} title=${x.ny ? `${x.namn} (finns inte i familjen än)` : x.namn} aria-pressed=${this.filter === x.namn ? 'true' : 'false'}
          @click=${() => (this.filter = this.filter === x.namn ? '' : x.namn)}>${ansikte(x.namn, x.farg, x.ny ? 'ny' : '')}</button>`,
      )}
    </div>`;
  }

  /** Telefonerna: en knapp bland förslagen bara när en kalender saknas eller är gammal. */
  private telefonChip() {
    const t = this.state.planering?.telefoner ?? [];
    if (!t.length) return nothing;
    const nu = this.state.now.getTime();
    const synkade = t.filter((x) => x.at);
    const gamla = synkade.filter((x) => nu - x.at! > 2 * 86_400_000);
    if (synkade.length && !gamla.length) return nothing;
    const text = !synkade.length ? 'Koppla telefonernas kalendrar' : `${gamla.map((x) => (/[sxz]$/i.test(x.namn) ? x.namn : `${x.namn}s`)).join(' och ')} kalender är ${Math.round((nu - gamla[0].at!) / 86_400_000)} dagar gammal`;
    return html`<a class="chip" href="#/kopplingar" title="Kör Synka hemmet i telefonen"><span class="ik">📱</span>${text}</a>`;
  }

  /** När telefonerna synkade senast, för överblicken. */
  private synkText() {
    const t = (this.state.planering?.telefoner ?? []).filter((x) => x.at);
    if (!t.length) return 'Inga telefoner har skickat sin kalender än.';
    return `Kalendrar från ${t.map((x) => `${x.namn} (${new Date(x.at!).toDateString() === this.state.now.toDateString() ? `kl ${hhmm(x.at!)}` : new Date(x.at!).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' })})`).join(', ')}.`;
  }

  // ---- Claude överst -----------------------------------------------------------
  /** Claudes röst överst: en mening om veckan (tryck för allt). */
  private claudeOverst() {
    const p = this.state.planering!;
    const a = this.actions;
    const punkter = p.plan.punkter;
    const text = p.arbetar
      ? html`<span class="tanker">Claude läser kalendern …</span>`
      : p.plan.overblick || (punkter.length ? `${punkter.length} saker att ta tag i de närmaste två veckorna.` : 'Inget som behöver lösas just nu.');
    return html`<div class="overblick">
      <span class="ikon ${p.arbetar ? 'andas' : ''}">${spark(20)}</span>
      <button class="text" aria-label="Claudes överblick, tryck för allt" @click=${() => (this.oversikt = true)}>${text}</button>
      ${p.claude
        ? html`<button class="omigen" ?disabled=${p.arbetar} aria-label=${p.av === 'claude' ? 'Fråga Claude igen' : 'Låt Claude titta'} title=${this.status()} @click=${() => void a.planera?.(true)}>↻</button>`
        : nothing}
    </div>`;
  }

  /** Claudes förslag som knappar; ett tryck visar vad de gäller i schemat. */
  private chips() {
    const punkter = this.state.planering!.plan.punkter;
    if (!punkter.length) return html`${this.komChip()}${this.nyaChip()}${this.telefonChip()}<span class="muted" style="padding-left:6px;align-self:center">Inget att ta tag i just nu.</span>`;
    return html`${this.komChip()}${punkter.map((x, i) => {
      const klar = this.gjort.includes(x.text);
      return html`<button class="chip ${x.typ === 'krock' ? 'krock' : ''} ${klar ? 'klar' : ''}" style="--i:${i}" aria-pressed=${this.fokus?.text === x.text ? 'true' : 'false'} @click=${() => this.visaPunkt(x)}>
        <span class="ik">${klar ? '✓' : IKON[x.typ]}</span>${rubrikFor(x)}${x.dag ? html`<span class="nar">${dagNamn(x.dag, this.state.now)}</span>` : nothing}</button>`;
    })}${this.nyaChip()}${this.telefonChip()}`;
  }

  /** Kvällen före: Kom ihåg till i morgon, först bland knapparna. */
  private komChip() {
    const k = this.state.planering!.komIhag;
    if (!k) return nothing;
    return html`<button class="chip kom" @click=${() => (this.komOppen = true)}><span class="ik" aria-hidden="true">☾</span>Kom ihåg till i morgon<span class="nar">${k.rader.length}</span></button>`;
  }

  private komBlad() {
    const p = this.state.planering!;
    const k = p.komIhag;
    const stang = () => (this.komOppen = false);
    const people = this.state.people ?? [];
    const farg = (n: string) => people.find((x) => x.name === n)?.color ?? p.nya.find((x) => x.namn === n)?.farg ?? 'var(--text3)';
    const a = this.actions;
    return html`<div class="scrim" @click=${(ev: Event) => ev.target === ev.currentTarget && stang()}>
      <div class="sheet" role="dialog" aria-label="Kom ihåg till i morgon">
        <span class="label">I kväll</span>
        <span style="font-size:26px">Kom ihåg till ${k ? dagNamn(k.dag, this.state.now) : 'i morgon'}</span>
        <div class="lista">
          ${k
            ? k.rader.map(
                (r) => html`<div class="post" style="grid-template-columns:auto minmax(0,1fr);align-items:center">
                  ${r.vem.length ? html`<span class="ansikten">${r.vem.map((n) => ansikte(n, farg(n)))}</span>` : r.kalla === 'claude' ? html`<span style="display:inline-flex;width:36px;justify-content:center">${spark(18)}</span>` : html`<span style="width:36px;text-align:center;color:var(--text3)">☾</span>`}
                  <span class=${r.kalla === 'claude' ? 'serif' : ''} style="font-size:18px">${r.text}</span>
                </div>`,
              )
            : html`<span class="muted">Inget särskilt inför i morgon.</span>`}
        </div>
        <span class="muted">Från händelsernas Kom ihåg, Claudes förslag och morgondagens schema.</span>
        ${a.setKomIhagNotis
          ? html`<div class="topp" style="gap:14px">
              <span class="grow">Skicka till telefonerna kl 19.30 varje kväll det finns något${p.komIhagSkickad && p.komIhagNotis ? html`<br /><span class="muted">Skickat i kväll.</span>` : nothing}</span>
              <button class="pill vecka" aria-pressed=${p.komIhagNotis ? 'true' : 'false'} @click=${() => a.setKomIhagNotis!(!p.komIhagNotis)}>${p.komIhagNotis ? 'På' : 'Av'}</button>
            </div>`
          : nothing}
        <div class="topp" style="justify-content:flex-end"><button class="btn1" @click=${stang}>Klar</button></div>
      </div>
    </div>`;
  }

  /** Namn i kalendern som inte finns i familjen: en knapp som lägger till dem. */
  private nyaChip() {
    const nya = this.state.planering!.nya;
    if (!nya.length || !this.actions.addPerson) return nothing;
    const namn = nya.map((x) => x.namn);
    const lista = namn.length < 2 ? namn[0] : `${namn.slice(0, -1).join(', ')} och ${namn[namn.length - 1]}`;
    return html`<button class="chip" @click=${() => (this.nyaOppen = true)}><span class="ansikten">${nya.slice(0, 3).map((x) => ansikte(x.namn, x.farg, 'ny'))}</span>Lägg till ${lista} i familjen</button>`;
  }

  private status() {
    const p = this.state.planering!;
    return p.arbetar
      ? 'Claude tittar på kalendern …'
      : p.av === 'claude'
        ? `Claude tittade kl ${hhmm(p.at)}.${p.inaktuell ? ' Kalendern har ändrats sedan dess.' : ''}`
        : p.claude
          ? 'Panelens egna förslag. Låt Claude titta för fler.'
          : 'Panelens egna förslag (ingen Claude-nyckel).';
  }

  /**
   * Kortet med Claudes punkt eller svar svävar över schemat, på den sida där
   * det inte skymmer det som visas (händelserna som lyser, eller förslaget).
   */
  private flytHoger(): boolean {
    if (this.dag) return false;
    const dagar = this.state.planering!.dagar.slice(this.vecka * 7, this.vecka * 7 + 7);
    const datumet = this.fokus?.dag ?? this.svar?.svar?.handelser[0]?.datum ?? this.svar?.svar?.andringar[0]?.event?.date;
    const i = dagar.findIndex((d) => d.date === datumet);
    return i >= 0 && i < 4;
  }

  /** Den valda punkten: hela texten och vad man kan göra. Dess händelser lyser i schemat. */
  private punktRuta(x: PlanPunkt) {
    const p = this.state.planering!;
    const i = p.plan.punkter.findIndex((y) => y.text === x.text);
    if (i < 0) return nothing;
    const a = this.actions;
    return html`<div class="punkt" role="region" aria-label=${rubrikFor(x)}>
      <span class="ik">${IKON[x.typ]}</span>
      <div style="display:flex;flex-direction:column;gap:4px;min-width:0">
        <span class="titel">${rubrikFor(x)}${x.dag ? html`<span class="muted" style="font-weight:400"> · ${dagNamn(x.dag, this.state.now)}</span>` : nothing}</span>
        <span class="text">${x.text}</span>
      </div>
      <div class="stang">
        ${p.av === 'claude' && a.planBort
          ? html`<button class="rund" style="font-size:16px;width:auto;padding:0 12px" @click=${() => { a.planBort!(i); this.fokus = null; }}>Ta bort</button>`
          : nothing}
        <button class="rund" aria-label="Stäng" @click=${() => (this.fokus = null)}>×</button>
      </div>
      ${this.handlingKnapp(x)}
    </div>`;
  }

  private handlingKnapp(x: PlanPunkt) {
    const a = this.actions;
    const h = x.handling;
    const klar = this.gjort.includes(x.text);
    let knapp: TemplateResult | null = null;
    if (h?.typ === 'handla' && a.addShop)
      knapp = html`<button class="btn1" ?disabled=${klar} @click=${() => this.gor(x.text, () => h.saker.forEach((n) => a.addShop!(n)), `${h.saker.join(', ')} på inköpslistan.`)}>
        ${klar ? '✓ På inköpslistan' : `Lägg på inköpslistan: ${h.saker.join(', ')}`}</button>`;
    else if (h?.typ === 'handelse' && a.addEvent) {
      const ids = this.ids(h.vem);
      knapp = html`<button class="btn1" ?disabled=${klar} @click=${() => this.gor(x.text, () => a.addEvent!(h.datum, h.tid, h.titel, ids.length ? { vem: ids } : undefined), `”${h.titel}” ligger i kalendern.`)}>
        ${klar ? '✓ Inlagt' : `Lägg in: ${h.titel}, ${dagNamn(h.datum, this.state.now)}${h.tid ? ` ${h.tid}` : ''}`}</button>`;
    }
    const visaDag = x.dag && this.dag !== x.dag && this.state.planering!.dagar.some((d) => d.date === x.dag);
    if (!knapp && !visaDag) return nothing;
    return html`<div class="knappar">
      ${knapp}
      ${visaDag ? html`<button class="btn2" @click=${() => (this.dag = x.dag!)}>Visa ${dagNamn(x.dag!, this.state.now)}, vem som gör vad</button>` : nothing}
    </div>`;
  }

  private ids(namn: string[]) {
    return (this.state.people ?? []).filter((p) => namn.some((n) => n.toLowerCase() === p.name.toLowerCase())).map((p) => p.id);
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
    if (this.dag && x.dag && i >= 0) this.dag = x.dag;
    else if (i >= 0) this.vecka = i >= 7 ? 1 : 0;
  }

  /** Bara efter ett tryck: gör förslaget och visa att det är gjort. */
  private gor(nyckel: string, fn: () => void, text: string) {
    fn();
    this.gjort = [...this.gjort, nyckel];
    this.visa(text);
  }

  /** Ett kort besked över schemat, med Ångra när något gick att ångra. */
  private visa(text: string, angra: (string | void)[] = []) {
    this.msg = text;
    this.angra = angra.filter((x): x is string => !!x);
    const n = ++this.tick;
    setTimeout(() => n === this.tick && ((this.msg = ''), (this.angra = [])), this.angra.length ? 8000 : 5000);
  }

  private oversiktBlad() {
    const p = this.state.planering!;
    const stang = () => (this.oversikt = false);
    return html`<div class="scrim" @click=${(ev: Event) => ev.target === ev.currentTarget && stang()}>
      <div class="sheet" role="dialog" aria-label="Claude om de närmaste två veckorna">
        <span class="label">Claude om de närmaste två veckorna</span>
        ${p.plan.overblick ? html`<div class="claude-line">${spark(20)}<span class="serif" style="font-size:20px">${p.plan.overblick}</span></div>` : nothing}
        <div class="lista">
          ${p.plan.punkter.map(
            (x) => html`<div class="post">
              <span class="ik">${this.gjort.includes(x.text) ? '✓' : IKON[x.typ]}</span>
              <span style="font-weight:500">${rubrikFor(x)}${x.dag ? html`<span class="muted" style="font-weight:400"> · ${dagNamn(x.dag, this.state.now)}</span>` : nothing}</span>
              <span style="line-height:1.45">${x.text}</span>
            </div>`,
          )}
        </div>
        <span class="muted">${this.status()} ${this.synkText()}</span>
        <div class="topp" style="justify-content:flex-end"><button class="btn1" @click=${stang}>Klar</button></div>
      </div>
    </div>`;
  }

  // ---- fråga Claude --------------------------------------------------------------
  /**
   * Raden längst ner: Claudes förslag och ett frågefält. När någon börjar
   * skriva tar fältet hela raden och förslagen byts mot frågor att ställa.
   */
  private nederst() {
    const p = this.state.planering!;
    const kanFraga = p.claude && !!this.actions.fragaPlan;
    const skicka = (q: string) => {
      const f = q.trim();
      if (!f || this.svar?.laddar) return;
      this.fraga = '';
      this.skriver = false;
      (this.shadowRoot?.querySelector('.falt input') as HTMLInputElement | null)?.blur();
      void this.stall(f);
    };
    const oppen = kanFraga && (this.skriver || !!this.fraga);
    return html`<form class="nederst ${oppen ? 'oppen' : ''}" @submit=${(ev: Event) => { ev.preventDefault(); skicka(this.fraga); }}>
      <div class="rad" role="group" aria-label=${oppen ? 'Frågor att ställa' : 'Claudes förslag'}>
        ${oppen
          ? FORSLAG.map((f, i) => html`<button type="button" class="chip fraga-chip" style="--i:${i}" @pointerdown=${(ev: Event) => ev.preventDefault()} @click=${() => skicka(f)}>${f}</button>`)
          : this.chips()}
      </div>
      ${kanFraga
        ? html`<label class="falt">
            ${spark(18)}
            <input type="text" enterkeyhint="send" autocomplete="off" placeholder="Fråga eller ändra …" aria-label="Fråga Claude om veckan eller be om en ändring"
              .value=${this.fraga} @input=${(ev: Event) => (this.fraga = (ev.target as HTMLInputElement).value)}
              @focus=${() => (this.skriver = true)} @blur=${() => (this.skriver = false)} />
            <button class="skicka" type="submit" aria-label="Fråga" @pointerdown=${(ev: Event) => ev.preventDefault()} ?disabled=${!this.fraga.trim() || !!this.svar?.laddar}>↑</button>
          </label>`
        : nothing}
    </form>`;
  }

  private async stall(fraga: string) {
    this.fokus = null;
    this.svar = { fraga, svar: null, laddar: true };
    const svar = await this.actions.fragaPlan!(fraga);
    if (this.svar?.fraga !== fraga) return;
    this.svar = { fraga, svar, laddar: false };
    // Visa veckan (eller dagen) där Claudes första förslag ligger.
    const forsta = svar?.handelser[0];
    if (forsta) {
      const i = this.state.planering!.dagar.findIndex((d) => d.date === forsta.datum);
      if (i >= 0) {
        if (this.dag) this.dag = forsta.datum;
        else this.vecka = i >= 7 ? 1 : 0;
      }
    }
  }

  private svarRuta() {
    const s = this.svar;
    if (!s) return nothing;
    const a = this.actions;
    return html`<div class="svar" role="region" aria-live="polite" aria-label="Claudes svar">
      <div class="q"><span class="grow">”${s.fraga}”</span><button class="rund" aria-label="Stäng svaret" @click=${() => (this.svar = null)}>×</button></div>
      <div class="a">
        <span class=${s.laddar ? 'andas' : ''} style="margin-top:3px;display:inline-flex">${spark(20)}</span>
        ${s.laddar
          ? html`<span class="serif tanker" style="font-size:18px">Claude tittar i kalendern …</span>`
          : html`<span class="serif">${s.svar?.svar ?? 'Claude kunde inte svara just nu. Försök igen om en stund.'}</span>`}
      </div>
      ${this.andringarRuta()}
      ${s.svar?.handelser.length && a.addEvent
        ? html`<div class="knappar">
            ${s.svar.handelser.map((h) => {
              const nyckel = `svar:${h.datum}${h.tid}${h.titel}`;
              const klar = this.gjort.includes(nyckel);
              const ids = this.ids(h.vem);
              return html`<button class=${klar ? 'btn2' : 'btn1'} ?disabled=${klar}
                @click=${() => this.gor(nyckel, () => a.addEvent!(h.datum, h.tid, h.titel, { ...(h.slut ? { end: h.slut } : {}), ...(ids.length ? { vem: ids } : {}) }), `”${h.titel}” ligger i kalendern.`)}>
                ${klar ? '✓ Inlagt' : `Lägg in: ${h.titel}, ${dagNamn(h.datum, this.state.now)}${h.tid ? ` ${h.tid}${h.slut ? `–${h.slut}` : ''}` : ''}`}</button>`;
            })}
          </div>`
        : nothing}
    </div>`;
  }

  private andringNyckel() {
    return `andra:${this.svar?.fraga ?? ''}`;
  }

  /** Ändringar Claude föreslår (flytta, ta bort, dölj). Görs först när någon trycker, och kan ångras. */
  private andringarRuta() {
    const and = this.svar?.svar?.andringar ?? [];
    const a = this.actions;
    if (!and.length) return nothing;
    const nu = this.state.now;
    const klar = this.gjort.includes(this.andringNyckel());
    const rader = and.map((x) => {
      const e = x.event!;
      const nar = `${dagNamn(e.date, nu)}${e.time ? ` ${e.time}` : ''}`;
      if (x.gor === 'flytta') return { e, text: html`<b>${e.title}</b> <span class="muted">${nar}</span> → ${dagNamn(x.datum!, nu)}${x.tid ? ` ${x.tid}${x.slut ? `–${x.slut}` : ''}` : ''}`, typ: 'Flytta' };
      if (e.fran === 'telefon') return { e, text: html`<b>${e.title}</b> <span class="muted">${nar} · i telefonen, som frågar först</span>`, typ: 'Ta bort' };
      return { e, text: html`<b>${e.title}</b> <span class="muted">${nar}</span>`, typ: 'Ta bort' };
    });
    const gor = async () => {
      const lids: (string | void)[] = [];
      const fel: string[] = [];
      let telefon = false;
      for (const x of and) {
        const e = x.event!;
        if (x.gor === 'flytta' && e.id && a.updateEvent) {
          // Behåll längden om Claude inte sagt en sluttid.
          const langd = e.time && e.end ? minuter(e.end) - minuter(e.time) : 0;
          const end = x.slut ?? (x.tid && langd > 0 ? plus(x.tid, langd) : undefined);
          lids.push(a.updateEvent(e.id, { date: x.datum!, time: x.tid ?? e.time, title: e.title, ...(end ? { end } : {}), vem: e.vemKalla === 'vald' ? (e.vemIds ?? []) : [] }));
        } else if (x.gor === 'ta bort' && e.fran === 'panel' && e.id && a.removeEvent) lids.push(a.removeEvent(e.id, 'en'));
        else if (x.gor === 'ta bort' && e.fran === 'telefon' && a.taBortITelefon) {
          const r = await a.taBortITelefon({ date: e.date, time: e.time, title: e.title });
          if (typeof r === 'string') fel.push(`${e.title}: ${r}`);
          else (lids.push(r.lid), (telefon = true));
        } else if (x.gor === 'ta bort' && e.nyckel && a.doljHandelse) lids.push(a.doljHandelse(e.nyckel, e.title));
      }
      this.gjort = [...this.gjort, this.andringNyckel()];
      const klart = and.length === 1 ? 'Ändrat i kalendern.' : `${and.length} ändringar i kalendern.`;
      this.visa(fel.length ? `${klart} Det gick inte för ${fel.join('; ')}` : telefon ? `${klart} Telefonens händelser tas bort nästa gång Synka hemmet körs.` : klart, lids);
    };
    return html`<div class="andringar">
      ${rader.map((r) => html`<div class="andring ${klar ? 'gjord' : ''}"><span class="typ">${r.typ}</span><span class="grow">${r.text}</span></div>`)}
      <div class="topp" style="justify-content:flex-end">
        ${klar
          ? html`<span class="muted">✓ Gjort. Ångra finns i Dagboken.</span>`
          : html`<button class="btn1" @click=${() => void gor()}>${and.length === 1 ? rader[0].typ : `Gör ${and.length} ändringar`}</button>`}
      </div>
    </div>`;
  }

  /** Claudes föreslagna händelser, streckade i schemat tills de läggs in. */
  private spoken(date: string, t: Tid, person = '') {
    const h = this.svar?.svar?.handelser ?? [];
    return h
      .filter((x) => x.datum === date && x.tid && !this.gjort.includes(`svar:${x.datum}${x.tid}${x.titel}`) && (!person || !x.vem.length || x.vem.includes(person)))
      .map((x) => {
        const s = minuter(x.tid);
        const slut = x.slut ? minuter(x.slut) : s + 60;
        const top = this.pos(Math.max(s, t.fran * 60), t);
        return html`<div class="spok" style="top:${top}%;height:calc(${this.pos(Math.min(slut, t.till * 60), t) - top}% - 2px)" aria-label="Claudes förslag: ${x.titel} ${x.tid}">
          <span>Förslag</span><b>${x.titel}</b></div>`;
      });
  }

  // ---- delar av schemat --------------------------------------------------------
  /** Tidsaxeln: som vanligt, men också så att Claudes förslag syns. */
  private tid(alla: PlanDag[]): Tid {
    const t = timmar(alla);
    for (const h of this.svar?.svar?.handelser ?? []) {
      if (!h.tid) continue;
      t.fran = Math.min(t.fran, Math.floor(minuter(h.tid) / 60));
      t.till = Math.min(24, Math.max(t.till, Math.ceil((h.slut ? minuter(h.slut) : minuter(h.tid) + 60) / 60)));
    }
    return t;
  }

  private krockSet(alla: PlanDag[]) {
    return new Set<PlanEvent>(alla.flatMap((d) => krockar(d)).flatMap((k) => [k.a, k.b]));
  }

  private pos(min: number, t: Tid) {
    return ((min - t.fran * 60) / ((t.till - t.fran) * 60)) * 100;
  }

  private axel(t: Tid, medNu = false) {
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

  private linjer(t: Tid) {
    const h: TemplateResult[] = [];
    for (let x = t.fran + 1; x < t.till; x++) h.push(html`<div class="linje" style="top:${this.pos(x * 60, t)}%"></div>`);
    return h;
  }

  /** Händelserna Claudes valda punkt gäller, eller null. */
  private fokusSet(alla: PlanDag[]): Set<PlanEvent> | null {
    // Claudes föreslagna ändringar: händelserna det gäller lyser tills de är gjorda.
    const and = this.svar?.svar?.andringar ?? [];
    if (!this.fokus && and.length && !this.gjort.includes(this.andringNyckel())) {
      const traff = (x: PlanEvent) => and.some((a) => a.event && ((a.event.id && a.event.id === x.id) || (a.event.nyckel && a.event.nyckel === x.nyckel)));
      const e = alla.flatMap((d) => d.events.filter(traff));
      return e.length ? new Set(e) : null;
    }
    if (!this.fokus) return null;
    const e = punktensHandelser(this.fokus, alla);
    return e.length ? new Set(e) : null;
  }

  /** Claudes lediga tid, för alla eller en person. Panelen räknar inte ut någon själv. */
  private luckor(vem: string): LedigTid[] {
    const p = this.state.planering;
    if (p?.av !== 'claude') return [];
    return (p.plan.ledigt ?? []).filter((l) => !vem || !l.vem.length || l.vem.includes(vem));
  }

  private luckan(l: LedigTid, t: Tid, hela = false) {
    const s = Math.max(l.s, t.fran * 60);
    const slut = Math.min(l.slut, t.till * 60);
    if (slut <= s) return nothing;
    const top = this.pos(s, t);
    return html`<button class="ledig ${hela ? 'hela' : ''}" style="top:${top}%;height:${this.pos(slut, t) - top}%" aria-label="Ledigt ${spann(l)}${l.vem.length ? ` för ${l.vem.join(', ')}` : ''}: ${l.text}" @click=${() => (this.lucka = l)}>
      <span>${hela ? `Ledigt för alla · ${spann(l)}` : 'Ledigt'}</span>${hela ? html`<span class="varfor-l">${l.text}</span>` : html`<span>${spann(l)}</span>`}</button>`;
  }

  /** Helgdagen som en rad under datumet, och hur många heldagar som inte får plats. */
  private helgRad(d: PlanDag, fler = 0) {
    const h = helgdagar(d);
    if (!h.length && !fler) return nothing;
    return html`<span class="helgnamn" title=${h.join(', ')}>${h[0] ?? ''}${fler ? html`<span class="fler">${h.length ? ' · ' : ''}+${fler} heldag${fler > 1 ? 'ar' : ''}</span>` : nothing}</span>`;
  }

  /** Personens färg som en mjuk ton. */
  private tonStil(e: PlanEvent) {
    const c = e.colors?.[0];
    return c ? `--ton:${c}` : '';
  }

  /** Heldagarna som band över de dagar de gäller, högst två rader. Resten nämns under datumet och visas med ett tryck på dagen. */
  private bandRad(dagar: PlanDag[], passar: (e: PlanEvent) => boolean, hb: ReturnType<typeof heldagsband>) {
    const rader = Math.max(0, ...hb.band.map((b) => (b.rad ?? 0) + 1));
    if (!rader) return html`<div class="heldag" style="height:4px;padding:0"></div>`;
    return html`<div class="heldag" style="grid-template-rows:repeat(${rader}, 30px)">
      ${hb.band.map(
        (b, i) => html`<button class="band" style="--i:${i};grid-column:${b.start + 1} / span ${b.langd};grid-row:${(b.rad ?? 0) + 1};${this.tonStil(b.e)}"
          aria-label="${b.e.title}${b.e.vem.length ? `, ${b.e.vem.join(', ')}` : ''}, hela dagen" title=${b.e.title}
          @click=${() => (hb.dolda.slice(b.start, b.start + b.langd).some((x) => x.length) && b.langd === 1 ? (this.lista = { date: dagar[b.start].date, ev: dagar[b.start].events.filter((e) => !e.time && !arHelgdag(e) && passar(e)) }) : (this.vald = b.e))}>
          <span class="bt">${b.e.title}</span>${b.langd > 1 && b.e.vem.length ? html`<span class="bv">${b.e.vem.join(', ')}</span>` : nothing}</button>`,
      )}
    </div>`;
  }

  private nuLinje(t: Tid) {
    const n = this.state.now;
    const m = n.getHours() * 60 + n.getMinutes();
    if (m < t.fran * 60 || m > t.till * 60) return nothing;
    return html`<div class="nu" style="top:${this.pos(m, t)}%"></div>`;
  }

  private blocket(e: PlanEvent, s: number, slut: number, kol: number, antal: number, t: Tid, krock: boolean, dim: boolean, familj = false, lyser = false, utanAnsikten = false) {
    const top = this.pos(s, t);
    const h = this.pos(slut, t) - top;
    // Överlapp läggs i kaskad (som i en kalenderapp): det senare blocket förskjuts och hamnar överst.
    const steg = antal > 1 ? Math.min(35, 70 / (antal - 1)) : 0;
    const left = kol * steg;
    const w = 100 - left;
    // Korta block får bara färgen; ansiktena tar annars titelns plats.
    const folk = utanAnsikten || slut - s < 90 ? [] : this.folk(e);
    return html`<button class="blk ${slut - s < 75 ? 'kort' : ''} ${krock ? 'krock' : ''} ${dim ? 'dim' : ''} ${familj ? 'familj' : ''} ${lyser ? 'lyser' : ''}"
      style="top:${top}%;height:calc(${h}% - 2px);min-height:26px;left:calc(${left}% + 1px);width:calc(${w}% - 2px);z-index:${1 + kol};${this.tonStil(e)}"
      aria-label="${e.time}${e.end ? `–${e.end}` : ''} ${e.title}${e.vem.length ? `, ${e.vem.join(', ')}` : ''}${krock ? ', krockar' : ''}" @click=${() => (this.vald = e)}>
      ${folk.length ? html`<span class="ansikten">${folk.slice(0, 3).map((x) => ansikte(x.namn, x.farg, 'liten'))}</span>` : nothing}
      <span class="r titel">${e.title}</span>
      <span class="t">${klocka(s)}${e.end ? `–${e.end}` : ''}</span>
      ${e.notering ? html`<span class="r not" style="color:var(--accent-text)">${e.notering}</span>` : nothing}
    </button>`;
  }

  /** Personerna en händelse gäller, med färg. */
  private folk(e: PlanEvent): { namn: string; farg: string }[] {
    return e.vem.map((n, i) => ({ namn: n, farg: e.colors?.[i] ?? 'var(--text3)' }));
  }

  // ---- nya namn i kalendern -------------------------------------------------------
  /** I detaljerna: personer i händelsen som inte finns i familjen än. */
  private nyaI(e: PlanEvent) {
    const nya = (e.vemIds ?? []).map((id, i) => ({ id, namn: e.vem[i], farg: e.colors?.[i] ?? '' })).filter((x) => x.id.startsWith('ny:'));
    if (!nya.length || !this.actions.addPerson) return nothing;
    return html`<div class="claudeord" style="align-items:center">
      <span class="ansikten">${nya.map((x) => ansikte(x.namn, x.farg, 'ny'))}</span>
      <span class="grow">${nya.map((x) => x.namn).join(' och ')} finns inte i familjen än. Lägg till, så får ${nya.length > 1 ? 'de' : nya[0].namn} en egen kolumn och kan väljas här.</span>
      <button class="btn2" @click=${() => { this.vald = null; this.nyaOppen = true; }}>Lägg till</button>
    </div>`;
  }

  private nyaBlad() {
    const nya = this.state.planering!.nya;
    const stang = () => (this.nyaOppen = false);
    const a = this.actions;
    return html`<div class="scrim" @click=${(ev: Event) => ev.target === ev.currentTarget && stang()}>
      <div class="sheet" role="dialog" aria-label="Namn i kalendern">
        <span class="label">Familjen</span>
        <span style="font-size:26px">Namn i kalendern</span>
        <div class="claude-line">${spark(18)}<span class="serif" style="font-size:18px">De här namnen står i kalendern men finns inte i familjen. Lägg till dem som hör till hushållet, så kopplas deras händelser till dem.</span></div>
        <div class="lista">
          ${nya.length
            ? nya.map(
                (x) => html`<div class="post" style="grid-template-columns:auto minmax(0,1fr) auto;align-items:center">
                  ${ansikte(x.namn, x.farg, 'stor')}
                  <span style="font-size:18px">${x.namn}<br /><span class="muted">${this.antalFor(x.namn)}</span></span>
                  <button class="btn1" @click=${async () => {
                    const r = await a.addPerson!(x.namn, x.farg);
                    this.visa(typeof r === 'string' ? `Det gick inte: ${r}` : `${x.namn} är med i familjen.`);
                  }}>Lägg till</button>
                </div>`,
              )
            : html`<span class="muted">Alla namn i kalendern finns i familjen.</span>`}
        </div>
        <span class="muted">Positionen delas inte förrän personen själv slår på det i en egen telefon.</span>
        <div class="topp" style="justify-content:flex-end"><button class="btn1" @click=${stang}>Klar</button></div>
      </div>
    </div>`;
  }

  private antalFor(namn: string) {
    const n = this.state.planering!.dagar.reduce((x, d) => x + d.events.filter((e) => e.vem.includes(namn)).length, 0);
    return `${n} ${n === 1 ? 'händelse' : 'händelser'} de närmaste två veckorna`;
  }

  // ---- lägga in ---------------------------------------------------------------------
  private nySynlig = '';
  protected override updated() {
    // Håll den valda dagen synlig i dagraden när Claude eller ett tryck flyttar den.
    const nyckel = this.ny ? `${this.ny.datum}|${this.ny.tillDatum}` : '';
    if (nyckel === this.nySynlig) return;
    this.nySynlig = nyckel;
    const kant = this.renderRoot.querySelectorAll<HTMLElement>('.dagval .kant');
    const rad = this.renderRoot.querySelector<HTMLElement>('.dagval');
    if (!rad || !kant.length) return;
    const forsta = kant[0], sista = kant[kant.length - 1];
    const mitt = (forsta.offsetLeft + sista.offsetLeft + sista.offsetWidth) / 2 - rad.offsetLeft;
    rad.scrollTo({ left: Math.max(0, mitt - rad.clientWidth / 2) });
  }

  private oppnaNy(f: Partial<Utkast> = {}) {
    const idag = this.state.planering!.dagar[0].date;
    const datum = f.datum ?? (this.dag || this.state.planering!.dagar[this.vecka * 7]?.date || idag);
    // Nästa hela timme som förslag; tiden ändras med ett tryck.
    const h = Math.min(22, Math.max(8, this.state.now.getHours() + 1));
    const tid = f.tid ?? klocka(h * 60);
    this.ny = { titel: '', slag: 'tid', datum, tillDatum: datum, tid, slut: plus(tid, 60), vem: [], mening: '', tolkar: false, fel: '', varjeVecka: false, ...f };
  }

  /** Tryck på en tom plats i schemat: lägg in där, på den tiden (och för den personen i dagsvyn). */
  private tomPlats(ev: MouseEvent, datum: string, t: Tid, person?: string) {
    if (ev.target !== ev.currentTarget || !this.actions.addEvent) return;
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const min = t.fran * 60 + ((ev.clientY - r.top) / r.height) * (t.till - t.fran) * 60;
    const halv = Math.max(t.fran * 60, Math.min(t.till * 60 - 60, Math.floor(min / 30) * 30));
    this.oppnaNy({ datum, tillDatum: datum, slag: 'tid', tid: klocka(halv), slut: klocka(halv + 60), vem: person ? [person] : [] });
  }

  private async fyllMedClaude(u: Utkast) {
    const text = u.mening.trim();
    if (!text || !this.actions.tolkaHandelse) return;
    this.ny = { ...u, tolkar: true, fel: '' };
    const h: NyHandelse | null = await this.actions.tolkaHandelse(text);
    if (!this.ny) return;
    if (!h) {
      this.ny = { ...this.ny, tolkar: false, fel: 'Claude förstod inte riktigt. Fyll i nedan i stället.' };
      return;
    }
    const people = this.state.people ?? [];
    this.ny = {
      ...this.ny,
      tolkar: false,
      titel: h.titel,
      datum: h.datum,
      tillDatum: h.tillDatum ?? h.datum,
      slag: h.upprepa ? (h.tid ? 'tid' : 'heldag') : h.tillDatum ? 'flera' : h.tid ? 'tid' : 'heldag',
      varjeVecka: h.upprepa === 'vecka',
      tid: h.tid,
      slut: h.slut ?? (h.tid ? plus(h.tid, 60) : ''),
      vem: people.filter((p) => h.vem.some((n) => n.toLowerCase() === p.name.toLowerCase())).map((p) => p.id),
    };
  }

  /** Det som redan ligger på samma tid för samma personer (eller hela familjen), inom de två veckorna. */
  private krockarFor(u: Utkast): PlanEvent[] {
    if (u.slag !== 'tid' || !u.tid) return [];
    const p = this.state.planering!;
    const namn = (this.state.people ?? []).filter((x) => u.vem.includes(x.id)).map((x) => x.name);
    const s = minuter(u.tid);
    const e = u.slut && u.slut > u.tid ? minuter(u.slut) : s + 60;
    const vd = datum(u.datum).getDay();
    const dagar = u.varjeVecka ? p.dagar.filter((d) => d.date >= u.datum && d.date <= u.tillDatum && datum(d.date).getDay() === vd) : p.dagar.filter((d) => d.date === u.datum);
    const egen = u.redigera ? p.dagar.flatMap((d) => d.events).find((x) => x.id === u.redigera) : undefined;
    return dagar.flatMap((d) =>
      d.events.filter((x) => {
        if (!x.time || (egen && (x.id === egen.id || (egen.serie && x.serie === egen.serie)))) return false;
        const xs = minuter(x.time);
        const xe = x.end && x.end > x.time ? minuter(x.end) : xs + 60;
        return xs < e && s < xe && (!namn.length || !x.vem.length || x.vem.some((n) => namn.includes(n)));
      }),
    );
  }

  /** Öppna bladet för att ändra en av panelens händelser (en serie ändras som helhet). */
  private andra(e: PlanEvent) {
    const vem = e.vemKalla === 'vald' ? (e.vemIds ?? []).filter((x) => !x.startsWith('ny:')) : [];
    const fran = e.serieFran ?? e.date;
    const till = e.serieTill ?? e.date;
    this.vald = null;
    this.taBort = false;
    this.ny = {
      titel: e.title,
      slag: e.upprepa ? (e.time ? 'tid' : 'heldag') : e.serie ? 'flera' : e.time ? 'tid' : 'heldag',
      datum: fran,
      tillDatum: e.upprepa || e.serie ? till : fran,
      tid: e.time || '',
      slut: e.end ?? (e.time ? plus(e.time, 60) : ''),
      vem,
      mening: '',
      tolkar: false,
      fel: '',
      varjeVecka: e.upprepa === 'vecka',
      redigera: e.id,
    };
  }

  private nyBlad(u: Utkast) {
    const a = this.actions;
    const people = this.state.people ?? [];
    const stang = () => (this.ny = null);
    const satt = (f: Partial<Utkast>) => (this.ny = { ...u, ...f });
    const nu = this.state.now;
    // Fem veckor framåt att välja bland (när man ändrar: från seriens början om den ligger tidigare).
    const forst = u.datum < ymdAv(nu) ? datum(u.datum) : nu;
    const dagar: string[] = [];
    for (let i = 0; i < 35; i++) dagar.push(ymdAv(new Date(forst.getFullYear(), forst.getMonth(), forst.getDate() + i)));
    const intervall = u.slag === 'flera' || u.varjeVecka;
    const valjDag = (d: string) => {
      if (!intervall) return satt({ datum: d, tillDatum: d });
      // Första trycket är början, andra slutet (för varje vecka: sista gången).
      if (u.datum !== u.tillDatum || d <= u.datum) return satt({ datum: d, tillDatum: d });
      satt({ tillDatum: d });
    };
    const vd = datum(u.datum).getDay();
    const ganger = u.varjeVecka ? Math.floor((datum(u.tillDatum).getTime() - datum(u.datum).getTime()) / (7 * 86_400_000)) + 1 : 0;
    const antal = Math.round((datum(u.tillDatum).getTime() - datum(u.datum).getTime()) / 86_400_000) + 1;
    const kort = (d: string) => `${datum(d).getDate()} ${MAN[datum(d).getMonth()].slice(0, 3)}`;
    const klock = u.slag === 'tid' && u.tid ? ` ${u.tid}${u.slut ? `–${u.slut}` : ''}` : '';
    const nar = u.varjeVecka
      ? ganger > 1
        ? `Varje ${VECKODAG[vd]}${klock} · ${kort(u.datum)} – ${kort(u.tillDatum)} · ${ganger} gånger`
        : `Varje ${VECKODAG[vd]}${klock} från ${kort(u.datum)} – välj sista gången`
      : u.slag === 'flera'
        ? antal > 1 ? `${kort(u.datum)} – ${kort(u.tillDatum)} · ${antal} dagar` : `${kort(u.datum)} – välj sista dagen`
        : `${dagNamn(u.datum, nu, true)}${klock || ' · hela dagen'}`;
    const klart = !!u.titel.trim() && (u.slag !== 'tid' || !!u.tid) && (!u.varjeVecka || ganger > 1);
    const krockar = this.krockarFor(u);
    const lagg = () => {
      if (!klart) return;
      const serie = (u.slag === 'flera' || u.varjeVecka) && u.tillDatum > u.datum;
      const tid = u.slag === 'tid' ? u.tid : '';
      const end = u.slag === 'tid' && u.slut && u.slut > u.tid ? u.slut : undefined;
      const titel = u.titel.trim();
      const extra = { ...(end ? { end } : {}), vem: u.vem, ...(serie ? { tillDatum: u.tillDatum } : {}), ...(u.varjeVecka ? { varjeVecka: true } : {}) };
      const mer = u.varjeVecka ? `, ${ganger} gånger` : serie ? `, ${antal} dagar` : '';
      if (u.redigera && a.updateEvent) {
        const lid = a.updateEvent(u.redigera, { date: u.datum, time: tid, title: titel, ...extra });
        this.visa(`”${titel}” är ändrad${mer}.`, [lid]);
      } else if (a.addEvent) {
        a.addEvent(u.datum, tid, titel, extra);
        this.visa(`”${titel}” ligger i kalendern${mer}.`);
      } else return;
      // Visa veckan eller dagen där den hamnade.
      const i = this.state.planering!.dagar.findIndex((d) => d.date === u.datum);
      if (i >= 0 && this.dag) this.dag = u.datum;
      else if (i >= 0) this.vecka = i >= 7 ? 1 : 0;
      stang();
    };
    return html`<div class="scrim" @click=${(ev: Event) => ev.target === ev.currentTarget && stang()}>
      <div class="sheet ny" role="dialog" aria-label=${u.redigera ? 'Ändra i kalendern' : 'Lägg in i kalendern'}>
        <span style="font-size:26px">${u.redigera ? 'Ändra' : 'Lägg in'}</span>
        ${!u.redigera && a.tolkaHandelse && this.state.planering?.claude
          ? html`<form class="falt stor" @submit=${(ev: Event) => { ev.preventDefault(); void this.fyllMedClaude(u); }}>
              <span class=${u.tolkar ? 'andas' : ''} style="display:inline-flex">${spark(18)}</span>
              <input type="text" enterkeyhint="go" autocomplete="off" placeholder="Skriv som du säger det: ”Fotboll Alma varje måndag 17”" aria-label="Beskriv händelsen för Claude"
                .value=${u.mening} @input=${(ev: Event) => satt({ mening: (ev.target as HTMLInputElement).value })} />
              <button class="skicka" type="submit" aria-label="Fyll i med Claude" ?disabled=${!u.mening.trim() || u.tolkar}>↑</button>
            </form>
            ${u.tolkar ? html`<span class="muted tanker">Claude fyller i …</span>` : u.fel ? html`<span class="muted" style="color:var(--accent-text)">${u.fel}</span>` : html`<span class="muted">Claude fyller i fälten nedan, även semester och sådant som återkommer. Inget läggs in förrän du trycker Lägg in.</span>`}`
          : nothing}
        <label class="falt" style="padding-left:18px">
          <input type="text" autocomplete="off" placeholder="Vad?" aria-label="Vad" .value=${u.titel} @input=${(ev: Event) => satt({ titel: (ev.target as HTMLInputElement).value })} />
        </label>
        <div class="topp" style="gap:10px;flex-wrap:wrap">
          <div class="seg2 tre slag-${u.slag}" role="group" aria-label="Hur länge">
            <span class="glid" aria-hidden="true"></span>
            <button aria-pressed=${u.slag === 'tid' ? 'true' : 'false'} @click=${() => satt({ slag: 'tid', tillDatum: u.varjeVecka ? u.tillDatum : u.datum, tid: u.tid || '17:00', slut: u.slut || '18:00' })}>Med tid</button>
            <button aria-pressed=${u.slag === 'heldag' ? 'true' : 'false'} @click=${() => satt({ slag: 'heldag', tillDatum: u.varjeVecka ? u.tillDatum : u.datum })}>Hela dagen</button>
            <button aria-pressed=${u.slag === 'flera' ? 'true' : 'false'} @click=${() => satt({ slag: 'flera', varjeVecka: false, tillDatum: u.datum })}>Flera dagar</button>
          </div>
          ${u.slag !== 'flera'
            ? html`<button class="pill vecka" aria-pressed=${u.varjeVecka ? 'true' : 'false'}
                @click=${() => satt(u.varjeVecka ? { varjeVecka: false, tillDatum: u.datum } : { varjeVecka: true, tillDatum: ymdAv(new Date(datum(u.datum).getTime() + 9 * 7 * 86_400_000)) })}>
                <span aria-hidden="true" style="font-size:18px">↻</span> Varje vecka</button>`
            : nothing}
        </div>
        <div class="dagval ${u.varjeVecka ? 'vecko' : ''}" role="group" aria-label="Dag">
          ${dagar.map((d) => {
            const dt = datum(d);
            const inne = d >= u.datum && d <= u.tillDatum;
            const gang = u.varjeVecka && inne && dt.getDay() === vd;
            const kant = d === u.datum || d === u.tillDatum;
            return html`<button class="${inne && !u.varjeVecka ? 'i' : ''} ${gang ? 'gang' : ''} ${kant ? 'kant' : ''} ${dt.getDate() === 1 ? 'manad' : ''}" aria-pressed=${kant ? 'true' : 'false'} @click=${() => valjDag(d)}>
              <span class="d">${d === ymdAv(nu) ? 'i dag' : KORT[dt.getDay()]}</span><span class="n">${dt.getDate()}</span>${dt.getDate() === 1 ? html`<span class="m">${MAN[dt.getMonth()].slice(0, 3)}</span>` : nothing}</button>`;
          })}
        </div>
        ${u.slag === 'tid'
          ? html`<div class="tider">
              <label>Från <input type="time" step="300" .value=${u.tid} @input=${(ev: Event) => { const v = (ev.target as HTMLInputElement).value; satt({ tid: v, slut: !u.slut || u.slut <= v ? plus(v, 60) : u.slut }); }} /></label>
              <label>Till <input type="time" step="300" .value=${u.slut} @input=${(ev: Event) => satt({ slut: (ev.target as HTMLInputElement).value })} /></label>
            </div>`
          : nothing}
        ${people.length
          ? html`<div class="vemrad"><span class="label">Vem</span>
              <ch-vem .people=${people} .value=${u.vem} @change=${(ev: CustomEvent<string[]>) => satt({ vem: ev.detail })}></ch-vem></div>`
          : nothing}
        ${krockar.length
          ? html`<div class="krockrad" role="status">
              <span class="prick" aria-hidden="true"></span>
              <span>Krockar med ${krockar.slice(0, 2).map((x, i) => html`${i ? ' och ' : ''}<b>${x.title}</b> ${u.varjeVecka ? `${dagNamn(x.date, nu)} ` : ''}${x.time}${x.end ? `–${x.end}` : ''}${x.vem.length ? ` (${x.vem.join(', ')})` : ''}`)}${krockar.length > 2 ? ` och ${krockar.length - 2} till` : ''}. Det går att lägga in ändå.</span>
            </div>`
          : nothing}
        <div class="topp" style="flex-wrap:wrap">
          <span class="muted grow">${u.titel.trim() ? html`<b style="color:var(--text);font-weight:500">${u.titel.trim()}</b> · ` : nothing}${nar}${u.vem.length ? ` · ${people.filter((p) => u.vem.includes(p.id)).map((p) => p.name).join(', ')}` : ''}</span>
          <button class="btn2" @click=${stang}>Avbryt</button>
          <button class="btn1" ?disabled=${!klart} @click=${lagg}>${u.redigera ? 'Spara' : 'Lägg in'}</button>
        </div>
      </div>
    </div>`;
  }

  // ---- blad --------------------------------------------------------------------
  private heldagLista(l: { date: string; ev: PlanEvent[] }) {
    const stang = () => (this.lista = null);
    return html`<div class="scrim" @click=${(ev: Event) => ev.target === ev.currentTarget && stang()}>
      <div class="sheet" role="dialog" aria-label="Heldagar">
        <span class="label">${dagNamn(l.date, this.state.now, true)}</span>
        <span style="font-size:26px">Hela dagen</span>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${l.ev.map(
            (e) => html`<button class="btn2" style="justify-content:flex-start;text-align:left;height:auto;min-height:56px;padding:10px 16px;gap:12px;white-space:normal" @click=${() => { this.lista = null; this.vald = e; }}>
              ${this.folk(e).length ? html`<span class="ansikten">${this.folk(e).map((x) => ansikte(x.namn, x.farg))}</span>` : nothing}
              <span style="display:flex;flex-direction:column"><span>${e.title}</span>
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
    const kanFraga = !!this.actions.fragaPlan && !!this.state.planering?.claude;
    return html`<div class="scrim" @click=${(ev: Event) => ev.target === ev.currentTarget && stang()}>
      <div class="sheet" role="dialog" aria-label="Ledig tid">
        <span class="label">${dagNamn(l.dag, this.state.now, true)} · ${spann(l)}</span>
        <span style="font-size:26px">Ledigt${l.vem.length ? ` för ${l.vem.join(', ')}` : ' för hela familjen'}</span>
        <div class="claudeord">${spark(18)}<span class="serif">${l.text || 'Claude såg inget inbokat då.'}</span></div>
        <span class="muted">Claudes bedömning utifrån kalendern. Den kan ha fel om något inte står i kalendern.</span>
        <div class="topp" style="justify-content:flex-end;flex-wrap:wrap">
          ${this.dag !== l.dag ? html`<button class="btn2" @click=${() => { this.dag = l.dag; stang(); }}>Visa dagen</button>` : nothing}
          <span class="grow"></span>
          ${kanFraga
            ? html`<button class="btn2" @click=${() => { stang(); void this.stall(`Föreslå något vi kan göra ${dagNamn(l.dag, this.state.now)} ${spann(l)}${l.vem.length ? ` (${l.vem.join(', ')})` : ''}, med en tid.`); }}>${spark(16)} Föreslå något att göra</button>`
            : nothing}
          <button class="btn1" @click=${stang}>Klar</button>
        </div>
      </div>
    </div>`;
  }

  private detaljer(e: PlanEvent) {
    const a = this.actions;
    const people = this.state.people ?? [];
    const stang = () => ((this.vald = null), (this.taBort = false));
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
          ${folk.length ? html`<span class="ansikten">${folk.map((x) => ansikte(x.namn, x.farg, 'stor'))}</span>` : nothing}
        </div>
        ${e.notering ? html`<span style="color:var(--accent-text)">Kom ihåg: ${e.notering}</span>` : nothing}
        ${punkter.map((x) => html`<div class="claudeord">${spark(18)}<span class="serif">${x.text}</span></div>`)}
        <div class="varfor">${this.varfor(e)}</div>
        ${this.nyaI(e)}
        ${e.serie && e.serieFran && e.serieTill
          ? html`<span class="muted">${e.upprepa ? `Varje ${VECKODAG[datum(e.date).getDay()]}` : 'Flera dagar i rad'}, ${datum(e.serieFran).getDate()} ${MAN[datum(e.serieFran).getMonth()].slice(0, 3)} – ${datum(e.serieTill).getDate()} ${MAN[datum(e.serieTill).getMonth()].slice(0, 3)} · ${e.serieAntal} ${e.upprepa ? 'gånger' : 'dagar'}.</span>`
          : nothing}
        ${kanAndra && people.length
          ? html`<span class="label">Vem gäller det?</span>
              <ch-vem .people=${people} .value=${(e.vemIds ?? []).filter((x) => !x.startsWith('ny:'))} @change=${(ev: CustomEvent<string[]>) => valj(ev.detail)}></ch-vem>`
          : nothing}
        ${this.taBort && e.serie
          ? html`<div class="tabort" role="group" aria-label="Vad ska tas bort?">
              <span class="label">Ta bort</span>
              <div class="topp" style="flex-wrap:wrap;gap:10px">
                <button class="btn2" @click=${() => this.taBortNu(e, 'en')}>Bara ${dagNamn(e.date, this.state.now)}</button>
                ${e.serieFran && e.date > e.serieFran && e.date < (e.serieTill ?? '') ? html`<button class="btn2" @click=${() => this.taBortNu(e, 'framat')}>Den här och framåt</button>` : nothing}
                <button class="btn2 fara" @click=${() => this.taBortNu(e, 'alla')}>Alla ${e.serieAntal ?? ''} ${e.upprepa ? 'gånger' : 'dagar'}</button>
                <span class="grow"></span>
                <button class="btn2" @click=${() => (this.taBort = false)}>Avbryt</button>
              </div>
            </div>`
          : nothing}
        <div class="topp" style="justify-content:flex-end;flex-wrap:wrap">
          ${!this.dag ? html`<button class="btn2" @click=${() => { this.dag = e.date; stang(); }}>Visa dagen</button>` : nothing}
          ${kanAndra && e.vemKalla === 'vald' ? html`<button class="btn2" @click=${() => valj([])}>Automatiskt</button>` : nothing}
          <span class="grow"></span>
          ${e.fran === 'panel' && e.id && a.updateEvent ? html`<button class="btn2" @click=${() => this.andra(e)}>Ändra</button>` : nothing}
          ${e.fran === 'panel' && e.id && a.removeEvent && !this.taBort
            ? html`<button class="btn2" @click=${() => (e.serie ? (this.taBort = true) : this.taBortNu(e, 'en'))}>Ta bort</button>`
            : nothing}
          ${e.fran === 'telefon' && a.taBortITelefon
            ? html`<button class="btn2" title="Tas bort i telefonen nästa gång Synka hemmet körs" @click=${async () => {
                stang();
                const r = await a.taBortITelefon!({ date: e.date, time: e.time, title: e.title });
                this.visa(typeof r === 'string' ? `Det gick inte: ${r}` : r.text, typeof r === 'string' ? [] : [r.lid]);
              }}>Ta bort</button>`
            : nothing}
          ${e.fran === 'telefon' && e.nyckel && a.doljHandelse
            ? html`<button class="btn2" title="Finns kvar i telefonen" @click=${() => { const lid = a.doljHandelse!(e.nyckel!, e.title); stang(); this.visa(`”${e.title}” döljs på panelen. Den finns kvar i telefonen.`, [lid]); }}>Dölj här</button>`
            : nothing}          <button class="btn1" @click=${stang}>Klar</button>
        </div>
      </div>
    </div>`;
  }

  private taBortNu(e: PlanEvent, omfang: 'en' | 'framat' | 'alla') {
    const lid = this.actions.removeEvent!(e.id!, omfang);
    this.vald = null;
    this.taBort = false;
    const vad = !e.serie || omfang === 'en' ? (e.serie ? ` ${dagNamn(e.date, this.state.now)}` : '') : omfang === 'alla' ? `, alla ${e.upprepa ? 'gångerna' : 'dagarna'}` : ` från och med ${dagNamn(e.date, this.state.now)}`;
    this.visa(`”${e.title}” är borttagen${vad}.`, [lid]);
  }

  /** Varför händelsen gäller de personerna, i en mening. */
  private varfor(e: PlanEvent) {
    const vem = e.vem.join(' och ');
    const kalla = e.fran === 'telefon' ? ` Från kalendern ”${e.kalender ?? 'telefonen'}”.` : '';
    switch (e.vemKalla) {
      case 'namn':
        return html`<span>Kopplad till ${vem} eftersom namnet står i titeln.${kalla}</span>`;
      case 'claude':
        return html`${spark(15)}<span>Claude tror att det gäller ${vem}, utifrån resten av kalendern. Välj nedan om det inte stämmer.</span>`;
      case 'vald':
        return html`<span>${vem ? `Gäller ${vem}` : 'Gäller hela familjen'}, valt här på panelen.${kalla}</span>`;
      case 'kalender':
        return html`<span>Kopplad till ${vem} eftersom kalendern ”${e.kalender}” heter så.</span>`;
      default:
        return html`<span>Gäller hela familjen.${e.kalender ? ` Från kalendern ”${e.kalender}” i telefonen.` : ''} Står ett namn i titeln kopplas den till personen.</span>`;
    }
  }
}
customElements.define('ch-planering', ChPlanering);
