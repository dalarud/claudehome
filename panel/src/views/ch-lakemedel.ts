import { css, html, nothing } from 'lit';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';
import { kokSaker } from '../data/kok';
import {
  FORVARNING, dagarMellan, genitiv, hkSlut, hkTak, kortDatum, lmStatus, matcha, medAvlasning, plusDagar, rackerDagar, skillnad,
  type Hogkostnad, type Lakemedel, type LmAvlast, type LmBild,
} from '../data/lakemedel';
import type { LakemedelVy } from '../data/model';

type Blad = '' | 'lm' | 'hk' | 'uttag' | 'bild' | 'valj';

/** Ett förslag från skärmbilden: en ändring av ett sparat läkemedel, eller ett nytt. */
interface Forslag {
  a: LmAvlast;
  person: string;
  fore?: Lakemedel;
  ny: Lakemedel;
  med: boolean;
}

const idag = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ios = () => /iPad|iPhone|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document;
/** 1177:s e-tjänster i riktiga Safari (där BankID och inloggningen fungerar). */
const E1177 = () => (ios() ? 'x-safari-https://e-tjanster.1177.se/' : 'https://e-tjanster.1177.se/');
/** 1 tablett, 2 tabletter. */
const enhetText = (n: number, e = 'st') => (n === 1 ? ({ tabletter: 'tablett', kapslar: 'kapsel', doser: 'dos', sprutor: 'spruta' } as Record<string, string>)[e] ?? e : e);
const kr = (n: number) => `${Math.round(n).toLocaleString('sv-SE')} kr`;
/** Så många dagar framåt som tidslinjen visar. */
const DAGAR = 70;
const MAN = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];
const lc = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const ansikte = (namn: string, farg: string, storlek: '' | 'liten' = '') =>
  html`<span class="ansikte ${storlek}" style="--f:${farg}" aria-hidden="true">${namn.trim().charAt(0).toUpperCase()}</span>`;

/** Familjen › Läkemedel: när det tar slut, hämta ut, förnya på 1177, högkostnadsskyddet. */
export class ChLakemedel extends View {
  static properties = {
    ...View.properties,
    blad: { state: true }, utkast: { state: true }, hk: { state: true }, uttagId: { state: true }, pris: { state: true },
    forslag: { state: true }, hkForslag: { state: true }, laser: { state: true }, msg: { state: true }, valda: { state: true },
    vy: { state: true }, filter: { state: true }, fokusId: { state: true },
  };
  blad: Blad = '';
  utkast: Lakemedel | null = null;
  hk: Hogkostnad | null = null;
  uttagId = '';
  pris = '';
  forslag: Forslag[] = [];
  hkForslag: { h: Hogkostnad; text: string; med: boolean } | null = null;
  laser = '';
  msg = '';
  /** Skärmbilder och sidor som ska läsas tillsammans. */
  valda: string[] = [];
  vy: 'racker' | 'skydd' = 'racker';
  /** Visa bara en person (id). */
  filter = '';
  /** Läkemedlet som visas längst ned till vänster. */
  fokusId = '';
  private lastBild = '';

  protected updated(): void {
    // #/lakemedel?bild=<id>: en skärmbild från flödet ska läsas av.
    const m = location.hash.match(/[?&]bild=([\w,-]+)/);
    if (m && m[1] !== this.lastBild) {
      this.lastBild = m[1];
      history.replaceState(null, '', '#/lakemedel');
      void this.las(m[1].split(','));
    }
  }

  private visa(text: string) {
    this.msg = text;
    window.clearTimeout(this.msgTimer);
    this.msgTimer = window.setTimeout(() => (this.msg = ''), 6000);
  }
  private msgTimer = 0;

  private nytt() {
    const v = this.state.lakemedel!;
    this.utkast = { id: '', person: this.filter || (v.personer[0]?.id ?? ''), namn: '', dos: 1, perUttag: 30, senastUttag: idag(this.state.now), uttagKvar: null, enhet: 'tabletter' };
    this.blad = 'lm';
  }

  private async las(ids: string[]) {
    const a = this.actions.lasLakemedel;
    if (!a) return;
    this.blad = 'bild';
    this.laser = ids.length > 1 ? `Claude läser ${ids.length} skärmbilder …` : 'Claude läser …';
    this.forslag = [];
    this.hkForslag = null;
    const r = await a(ids);
    if (typeof r === 'string') {
      this.laser = r;
      return;
    }
    this.laser = '';
    this.byggForslag(r);
  }

  private byggForslag(r: LmBild) {
    const v = this.state.lakemedel!;
    const lista = v.rader.map((x) => x.l);
    const personId = (namn: string) => v.personer.find((p) => p.name.toLowerCase() === namn.trim().toLowerCase())?.id ?? '';
    const d = idag(this.state.now);
    this.forslag = r.lakemedel.map((a) => {
      // Saknas namnet: den enda som har läkemedlet, annars den som valts först.
      const person = personId(a.person) || lista.find((l) => matcha([l], a, l.person))?.person || (v.personer.length === 1 ? v.personer[0].id : '');
      const fore = matcha(lista, a, person);
      const ny = fore
        ? medAvlasning(fore, a)
        : { id: '', person, namn: a.namn, styrka: a.styrka, dos: a.dos ?? 1, enhet: a.enhet ?? 'tabletter', perUttag: a.perUttag ?? 30, senastUttag: a.senastUttag ?? d, uttagKvar: a.uttagKvar ?? null, giltigtTill: a.giltigtTill };
      return { a, person, fore, ny, med: !fore || !!skillnad(fore, ny) };
    });
    if (r.hogkostnad) {
      const pid = personId(r.hogkostnad.person);
      const fanns = v.skydd.find((x) => pid && x.h.personer.includes(pid))?.h;
      const h: Hogkostnad = fanns
        ? { ...fanns, ...(r.hogkostnad.start ? { start: r.hogkostnad.start } : {}), ...(r.hogkostnad.betalt !== undefined ? { betalt: r.hogkostnad.betalt } : {}) }
        : { id: '', namn: v.personer.find((p) => p.id === pid)?.name ?? 'Högkostnadsskydd', personer: pid ? [pid] : [], start: r.hogkostnad.start ?? d, betalt: r.hogkostnad.betalt ?? 0 };
      this.hkForslag = { h, text: `${kr(h.betalt)} betalt sedan ${kortDatum(h.start)}`, med: true };
    }
    if (!this.forslag.length && !this.hkForslag) this.laser = 'Claude hittade inga läkemedel i bilden.';
  }

  /** Öppnat från det Claude läst av själv: släpps när det sparats eller avbrutits. */
  private franDelat = false;

  private antalForslag(b: LmBild): string {
    const n = b.lakemedel.length;
    return [n ? `${n} ${n === 1 ? 'läkemedel' : 'läkemedel'}` : '', b.hogkostnad ? 'högkostnadsskyddet' : ''].filter(Boolean).join(' och ');
  }

  private sparaForslag() {
    const lista = this.forslag.filter((f) => f.med && f.person).map((f) => ({ ...f.ny, person: f.person }));
    const skydd = this.hkForslag?.med ? [this.hkForslag.h] : [];
    if (!lista.length && !skydd.length) return;
    this.actions.sparaLakemedelFlera?.(lista, skydd);
    if (this.franDelat) this.actions.glomLmForslag?.();
    this.franDelat = false;
    this.blad = '';
    this.visa(`${lista.length + skydd.length} ${lista.length + skydd.length === 1 ? 'ändring sparades' : 'ändringar sparades'}. Ångra i Dagboken.`);
  }

  static styles = [
    tokens,
    shared,
    css`
      :host { position: relative; display: block; }
      .yta { flex-grow: 1; min-height: 0; overflow: hidden; gap: 14px; padding: 22px 26px 18px; position: relative; }
      h1 { font-size: 28px; margin: 0; font-weight: 400; line-height: 1.1; letter-spacing: -0.01em; }
      .topp { display: flex; align-items: center; gap: 12px; }
      .grow { flex-grow: 1; min-width: 0; }
      .rubrik { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .rubrik .under { font-size: 15px; color: var(--text3); margin-left: 14px; letter-spacing: 0; }
      .pill {
        min-height: 48px; padding: 0 18px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text2);
        font: inherit; font-size: 16px; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; text-decoration: none;
      }
      .seg2 { display: inline-grid; grid-template-columns: 1fr 1fr; padding: 4px; border-radius: 28px; background: var(--surface2); position: relative; flex-shrink: 0; }
      .seg2 button { position: relative; z-index: 1; min-height: 44px; padding: 0 18px; border: none; border-radius: 22px; background: transparent; color: var(--text3); font: inherit; font-size: 16px; cursor: pointer; transition: color 0.2s; white-space: nowrap; }
      .seg2 button[aria-pressed='true'] { color: var(--text); }
      .seg2 .glid { position: absolute; top: 4px; bottom: 4px; left: 4px; width: calc(50% - 4px); border-radius: 22px; background: var(--surface); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35); transition: transform 0.3s cubic-bezier(0.2, 0.8, 0.2, 1); }
      .seg2.andra .glid { transform: translateX(100%); }

      /* Personer */
      .ansikte { --f: var(--text3); width: 32px; height: 32px; border-radius: 50%; flex-shrink: 0; display: inline-grid; place-items: center; background: var(--f); color: #1c1b19; font-size: 15px; font-weight: 600; line-height: 1; }
      .ansikte.liten { width: 24px; height: 24px; font-size: 13px; }
      .folk { display: flex; gap: 2px; align-items: center; }
      .folk button { width: 48px; height: 48px; border: none; background: transparent; border-radius: 24px; display: grid; place-items: center; cursor: pointer; padding: 0; transition: opacity 0.2s; }
      .folk button .ansikte { width: 36px; height: 36px; font-size: 16px; transition: box-shadow 0.2s; }
      .folk button[aria-pressed='true'] .ansikte { box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px var(--f); }
      .folk.valt button[aria-pressed='false'] { opacity: 0.4; }

      /* Claude överst */
      .overblick { display: flex; gap: 12px; align-items: center; flex-shrink: 0; margin-top: -4px; min-height: 44px; }
      .overblick .text { flex: 1; min-width: 0; color: var(--text2); font-family: var(--serif); font-size: 18px; line-height: 1.45; }
      .overblick .text b { color: var(--text); font-weight: 500; }
      .tanker { color: var(--text3); background: linear-gradient(90deg, var(--text3) 0%, var(--text) 50%, var(--text3) 100%); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; animation: skimmer 1.6s linear infinite; }
      @keyframes skimmer { from { background-position: 100% 0; } to { background-position: -100% 0; } }

      /* Tidslinjen: hur länge varje läkemedel räcker */
      .linje { flex-grow: 1; min-height: 0; display: grid; grid-template-columns: 250px minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); column-gap: 18px; }
      .axel { grid-column: 2; position: relative; height: 34px; }
      .axel span { position: absolute; bottom: 6px; transform: translateX(-50%); font-size: 13px; color: var(--text3); white-space: nowrap; font-variant-numeric: tabular-nums; }
      .axel span.man { color: var(--text2); }
      .axel span.idag { transform: none; color: var(--accent-text); }
      .kropp { grid-column: 1 / -1; display: grid; grid-template-columns: subgrid; overflow: auto; -webkit-overflow-scrolling: touch; align-content: start; position: relative; }
      .grupp { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; padding: 14px 0 6px; font-size: 15px; color: var(--text2); border-top: 1px solid var(--divider); }
      .grupp:first-child { border-top: none; padding-top: 2px; }
      .rad { grid-column: 1 / -1; display: grid; grid-template-columns: subgrid; align-items: center; min-height: 64px; border: none; background: transparent; color: var(--text); font: inherit; text-align: left; padding: 4px 0; cursor: pointer; border-radius: 14px; transition: background 0.15s; }
      .rad:hover, .rad[aria-pressed='true'] { background: var(--surface2); }
      .rad .namn { display: flex; flex-direction: column; gap: 2px; padding-left: 10px; min-width: 0; }
      .rad .namn b { font-size: 18px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .rad .namn b small { font-size: 15px; color: var(--text3); font-weight: 400; margin-left: 6px; }
      .rad .namn span { font-size: 15px; color: var(--text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .rad.varna .namn span { color: var(--accent-text); }
      .spar { position: relative; height: 40px; margin-right: 10px; }
      .spar .vecka { position: absolute; top: 0; bottom: 0; border-left: 1px solid var(--divider); opacity: 0.6; }
      .spar .nu { position: absolute; top: -6px; bottom: -6px; left: 0; border-left: 2px solid var(--accent); }
      .bar { position: absolute; top: 9px; height: 22px; border-radius: 11px; background: color-mix(in srgb, var(--f) 70%, var(--surface2)); display: flex; align-items: center; justify-content: flex-end; padding: 0 10px; font-size: 13px; color: #1c1b19; font-weight: 600; white-space: nowrap; overflow: hidden; min-width: 8px; }
      .bar.slut { border-radius: 0 11px 11px 0; }
      .bar.pil { border-radius: 11px 0 0 11px; -webkit-mask-image: linear-gradient(90deg, #000 85%, transparent); mask-image: linear-gradient(90deg, #000 85%, transparent); }
      .nasta { position: absolute; top: 9px; height: 22px; border-radius: 11px; border: 1.5px dashed color-mix(in srgb, var(--f) 60%, transparent); box-sizing: border-box; }
      .nasta.fornya { border-color: color-mix(in srgb, var(--accent) 70%, transparent); background: repeating-linear-gradient(135deg, transparent 0 6px, color-mix(in srgb, var(--accent) 14%, transparent) 6px 12px); }
      .senast { position: absolute; top: 2px; bottom: 2px; width: 0; border-left: 2px solid var(--accent); }
      .senast::after { content: ''; position: absolute; top: -3px; left: -6px; width: 10px; height: 10px; border-radius: 5px; background: var(--accent); }
      .rx { position: absolute; top: 0; bottom: 0; border-left: 2px dotted var(--text3); }
      .rx span { position: absolute; top: -2px; left: 4px; font-size: 13px; color: var(--text3); white-space: nowrap; }
      .forklaring { display: flex; gap: 22px; align-items: center; font-size: 15px; color: var(--text3); padding-top: 8px; flex-wrap: wrap; }
      .forklaring i { display: inline-block; vertical-align: middle; margin-right: 8px; }
      .forklaring .b { width: 26px; height: 12px; border-radius: 6px; background: var(--text3); }
      .forklaring .n { width: 26px; height: 12px; border-radius: 6px; border: 1.5px dashed var(--text3); box-sizing: border-box; }
      .forklaring .s { width: 10px; height: 10px; border-radius: 5px; background: var(--accent); }
      .tom { flex-grow: 1; display: flex; flex-direction: column; gap: 14px; justify-content: center; align-items: flex-start; max-width: 560px; margin: 0 auto; font-size: 17px; color: var(--text2); line-height: 1.5; }
      .tom b { color: var(--text); font-weight: 500; }
      .tom .stor { font-size: 24px; color: var(--text); }

      /* Högkostnadsskyddet */
      .skydden { flex-grow: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 4px; }
      .skydd { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px 18px; padding: 18px 4px; border-top: 1px solid var(--divider); align-items: center; }
      .skydd:first-child { border-top: none; }
      .skydd .vem { display: flex; align-items: center; gap: 10px; font-size: 20px; }
      .skydd .ansikten { display: inline-flex; }
      .skydd .ansikten .ansikte + .ansikte { margin-left: -6px; box-shadow: 0 0 0 2px var(--surface); }
      .skydd .belopp { font-size: 30px; font-weight: 300; font-variant-numeric: tabular-nums; }
      .skydd .belopp small { font-size: 16px; color: var(--text3); margin-left: 6px; }
      .matare { grid-column: 1 / -1; position: relative; height: 14px; border-radius: 7px; background: var(--surface2); overflow: hidden; }
      .matare > span { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 7px; background: var(--ok); }
      .matare.frikort > span { background: var(--accent); }
      .skydd .t { grid-column: 1 / -1; font-size: 15px; color: var(--text2); }
      .period { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; font-size: 15px; color: var(--text3); font-variant-numeric: tabular-nums; }
      .period .spar2 { flex-grow: 1; position: relative; height: 4px; border-radius: 2px; background: var(--surface2); }
      .period .spar2 span { position: absolute; top: -5px; width: 14px; height: 14px; border-radius: 7px; background: var(--text2); transform: translateX(-50%); }
      .info { font-size: 15px; color: var(--text3); line-height: 1.45; }

      /* Raden längst ner */
      .nederst { display: flex; gap: 8px; align-items: center; flex-shrink: 0; padding-top: 12px; border-top: 1px solid var(--divider); overflow-x: auto; scrollbar-width: none; }
      .nederst::-webkit-scrollbar { display: none; }
      .chip {
        flex-shrink: 0; min-height: 48px; padding: 0 16px 0 8px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text);
        font: inherit; font-size: 16px; display: inline-flex; align-items: center; gap: 10px; cursor: pointer; white-space: nowrap; text-decoration: none;
      }
      .chip .ik { width: 32px; height: 32px; border-radius: 16px; display: grid; place-items: center; background: var(--surface2); font-size: 15px; }
      .chip.varna .ik { background: color-mix(in srgb, var(--accent) 24%, var(--surface2)); color: var(--accent-text); }
      .chip .nar { color: var(--text3); }
      .chip[aria-pressed='true'] { background: var(--surface2); border-color: var(--accent); }
      .chip.enkel { padding: 0 18px; color: var(--text2); }
      .chip.pa { color: var(--text); border-color: color-mix(in srgb, var(--accent) 60%, transparent); }
      .nederst .grow { flex: 1 0 8px; }

      /* Det som visas längst ned till vänster */
      .flyt { position: absolute; left: 26px; bottom: 88px; width: min(600px, 58%); display: flex; flex-direction: column; gap: 10px; z-index: 8; }
      .punkt { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 4px 14px; align-items: start; padding: 16px 14px 16px 16px; border-radius: 20px; background: color-mix(in srgb, var(--accent) 9%, var(--surface2)); box-shadow: 0 0 0 1px var(--line), 0 20px 50px rgba(0, 0, 0, 0.5); animation: ned 0.28s cubic-bezier(0.2, 0.8, 0.2, 1); }
      .punkt .titel { font-size: 19px; font-weight: 500; }
      .punkt .titel small { font-size: 15px; color: var(--text3); font-weight: 400; margin-left: 6px; }
      .punkt .text { font-size: 17px; color: var(--text); }
      .punkt.varna .text { color: var(--accent-text); }
      .punkt .fakta { font-size: 15px; color: var(--text3); }
      .punkt .knappar { grid-column: 2 / -1; display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
      .punkt .knappar > * { min-height: 48px; font-size: 16px; padding: 0 18px; }
      .rund { width: 44px; height: 44px; border-radius: 22px; border: none; background: transparent; color: var(--text3); font-size: 22px; cursor: pointer; display: grid; place-items: center; flex-shrink: 0; }
      .msg { align-self: flex-start; background: var(--surface2); padding: 12px 18px; border-radius: 20px; font-size: 16px; color: var(--ok); box-shadow: 0 10px 30px rgba(0, 0, 0, 0.4); animation: ned 0.28s cubic-bezier(0.2, 0.8, 0.2, 1); }
      @keyframes ned { from { opacity: 0; transform: translateY(6px); } }

      /* Blad */
      .scrim { position: absolute; inset: 0; background: rgba(20, 19, 18, 0.7); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); display: flex; align-items: center; justify-content: center; z-index: 10; animation: tona 0.2s ease-out; }
      .sheet { width: 640px; max-height: 92%; overflow: auto; background: var(--surface); border-radius: 28px; padding: 28px 30px; display: flex; flex-direction: column; gap: 14px; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.5); animation: upp 0.28s cubic-bezier(0.2, 0.8, 0.2, 1); }
      @keyframes tona { from { opacity: 0; } }
      @keyframes upp { from { opacity: 0; transform: translateY(16px) scale(0.985); } }
      .sheet h2 { margin: 0; font-size: 26px; font-weight: 400; }
      .falt { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 12px; }
      .falt label { display: flex; flex-direction: column; gap: 5px; font-size: 15px; color: var(--text2); }
      .falt label.hel { grid-column: 1 / -1; }
      .falt input { min-height: 50px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface2); color: var(--text); font: inherit; font-size: 17px; padding: 0 14px; outline: none; color-scheme: dark; }
      .falt input:focus { border-color: var(--accent); }
      .chips { display: flex; gap: 8px; flex-wrap: wrap; }
      .chips button { min-height: 48px; padding: 0 16px 0 8px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text); font: inherit; font-size: 16px; display: inline-flex; align-items: center; gap: 8px; cursor: pointer; }
      .chips button[aria-pressed='true'] { background: var(--surface2); border-color: var(--accent); }
      .rakna { font-size: 16px; color: var(--text2); }
      .seg { display: flex; gap: 8px; }
      .seg > * { flex: 1; }
      .forslag { display: flex; gap: 12px; align-items: flex-start; padding: 12px 0; border-top: 1px solid var(--divider); cursor: pointer; text-align: left; background: none; border-left: none; border-right: none; border-bottom: none; color: var(--text); font: inherit; width: 100%; }
      .forslag .box { width: 26px; height: 26px; border-radius: 8px; border: 2px solid var(--accent); flex-shrink: 0; margin-top: 2px; display: flex; align-items: center; justify-content: center; font-size: 16px; }
      .forslag[aria-checked='true'] .box { background: var(--accent-deep); }
      .forslag .t { display: flex; flex-direction: column; gap: 3px; font-size: 17px; }
      .forslag .t span { font-size: 15px; color: var(--text2); }
      .bilder { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
      .bilder button { aspect-ratio: 3 / 4; border-radius: 14px; overflow: hidden; border: 1px solid var(--line); padding: 0; background: #000; cursor: pointer; position: relative; }
      .bilder button[aria-pressed='true'] { outline: 3px solid var(--accent); outline-offset: -3px; }
      .bilder .nr { position: absolute; top: 8px; right: 8px; width: 30px; height: 30px; border-radius: 15px; background: var(--accent); color: var(--bg); font-size: 16px; font-weight: 600; display: flex; align-items: center; justify-content: center; }
      .bilder img { width: 100%; height: 100%; object-fit: cover; }
      .claude { display: flex; gap: 10px; align-items: center; color: var(--text2); font-size: 17px; }
      @media (prefers-reduced-motion: reduce) {
        .scrim, .sheet, .punkt, .msg, .tanker, .seg2 .glid { animation: none !important; transition: none !important; }
      }
    `,
  ];

  render() {
    const v = this.state.lakemedel;
    if (!v) return html`<div class="screen">${this.header('familjen')}<section class="tile"><span class="muted">Läkemedelskollen finns i fristående läge.</span></section></div>`;
    const rader = v.rader.filter((r) => !this.filter || r.l.person === this.filter);
    const fokus = v.rader.find((r) => r.l.id === this.fokusId);
    return html`<div class="screen">
      ${this.header('familjen')}
      <section class="tile yta">
        <div class="topp">
          <div class="rubrik grow">
            <h1>Läkemedel<span class="under">${v.rader.length ? `${v.rader.length} läkemedel${v.attGora ? ` · ${v.attGora} att göra` : ' · allt räcker'}` : 'Familjens recept och uttag'}</span></h1>
          </div>
          ${this.folk()}
          <button class="pill" ?disabled=${!v.personer.length} @click=${() => (this.vy === 'skydd' ? this.nyttSkydd() : this.nytt())}>+ Lägg in</button>
          <div class="seg2 ${this.vy === 'skydd' ? 'andra' : ''}" role="group" aria-label="Visa">
            <span class="glid"></span>
            <button aria-pressed=${this.vy === 'racker' ? 'true' : 'false'} @click=${() => (this.vy = 'racker')}>Hur länge det räcker</button>
            <button aria-pressed=${this.vy === 'skydd' ? 'true' : 'false'} @click=${() => { this.vy = 'skydd'; this.fokusId = ''; }}>Högkostnadsskydd</button>
          </div>
        </div>
        ${this.overblick()}
        ${this.vy === 'skydd' ? this.skyddVy() : v.rader.length ? this.tidslinje(rader) : this.tomVy()}
        ${this.nederst()}
        ${fokus || this.msg
          ? html`<div class="flyt">
              ${this.msg ? html`<span class="msg" role="status">${this.msg}</span>` : nothing}
              ${fokus ? this.punkt(fokus) : nothing}
            </div>`
          : nothing}
      </section>
    </div>
    ${this.blad ? this.bladVy() : nothing}`;
  }

  private folk() {
    const v = this.state.lakemedel!;
    // Bara de som har läkemedel eller ett högkostnadsskydd.
    const med = new Set([...v.rader.map((r) => r.l.person), ...v.skydd.flatMap((x) => x.h.personer)]);
    const folk = v.personer.filter((p) => med.has(p.id));
    if (folk.length < 2) return nothing;
    return html`<div class="folk ${this.filter ? 'valt' : ''}" role="group" aria-label="Visa för">
      ${folk.map((p) => html`<button style="--f:${p.color}" aria-label=${p.name} aria-pressed=${this.filter === p.id ? 'true' : 'false'}
        @click=${() => { this.filter = this.filter === p.id ? '' : p.id; this.fokusId = ''; }}>${ansikte(p.name, p.color)}</button>`)}
    </div>`;
  }

  /** Claudes rad: vad den läser av eller har läst av, annars läget i en mening. */
  private overblick() {
    const v = this.state.lakemedel!;
    let text;
    let knappar = html``;
    if (v.laser) text = html`<span class="tanker">Jag läser av ${v.laser} från telefonen …</span>`;
    else if (v.forslag) {
      text = html`Jag har läst av <b>${v.forslag.titel}</b>: ${this.antalForslag(v.forslag.bild)}. Inget ändras förrän ni sparar.`;
      knappar = html`<button class="btn1" style="min-height:48px" @click=${() => { this.franDelat = true; this.blad = 'bild'; this.laser = ''; this.byggForslag(v.forslag!.bild); }}>Granska</button>
        <button class="pill" @click=${() => this.actions.glomLmForslag?.()}>Släng</button>`;
    } else if (v.fel) {
      text = html`${v.fel}`;
      knappar = html`<button class="pill" @click=${() => this.actions.glomLmForslag?.()}>OK</button>`;
    } else if (!v.rader.length) text = html`Dela receptlistan från apoteket eller 1177 till hemmet, så läser jag av den åt er.`;
    else {
      const varna = v.rader.filter((r) => r.s.varna);
      const forst = v.rader.filter((r) => !r.s.varna).sort((a, b) => a.s.slut.localeCompare(b.s.slut))[0];
      const fore = (r: (typeof v.rader)[number]) => html`<b>${genitiv(r.namn)} ${r.l.namn}</b>`;
      if (varna.length === 1) text = html`${fore(varna[0])}: ${lc(varna[0].s.rad)}.${forst ? ` Allt annat räcker till ${kortDatum(forst.s.slut)} eller längre.` : ''}`;
      else if (varna.length > 1) text = html`${varna.length} läkemedel behöver tas om hand inom ${FORVARNING} dagar. Börja med ${fore(varna[0])}: ${lc(varna[0].s.rad)}.`;
      else text = html`Allt räcker en tid till. Först tar ${fore(forst!)} slut, ${kortDatum(forst!.s.slut)}, och jag säger till ${FORVARNING} dagar innan.`;
    }
    return html`<div class="overblick"><span class="ikon">${spark(18)}</span><span class="text">${text}</span>${knappar}</div>`;
  }

  private tomVy() {
    return html`<div class="tom">
      <span class="stor">Håll koll på familjens läkemedel</span>
      <span>Lägg in dos, förpackning och senaste uttag, så räknar panelen ut när det tar slut och säger till ${FORVARNING} dagar innan: när det är dags att <b>hämta ut</b>, och när receptet behöver <b>förnyas</b>.</span>
      <span>Snabbast är att öppna receptlistan hos apoteket eller på 1177 i Safari och dela sidan med <b>Dela till hemmet</b>. Claude läser av den, och ni granskar innan något sparas.</span>
    </div>`;
  }

  // ---- tidslinjen -----------------------------------------------------------
  private tidslinje(rader: LakemedelVy['rader']) {
    const d = idag(this.state.now);
    const x = (dagar: number) => `${(Math.max(0, Math.min(DAGAR, dagar)) / DAGAR) * 100}%`;
    // Måndagar som stödlinjer, och en etikett varannan vecka (månaden när den byts).
    const veckor: { dag: number; text: string; man: boolean }[] = [];
    const dow = (new Date(d + 'T12:00').getDay() + 6) % 7;
    let senasteMan = Number(d.slice(5, 7));
    for (let i = 7 - dow, n = 0; i < DAGAR; i += 7, n++) {
      const dt = plusDagar(d, i);
      const man = Number(dt.slice(5, 7));
      const ny = man !== senasteMan;
      senasteMan = man;
      veckor.push({ dag: i, text: ny ? MAN[man - 1] : n % 2 === 0 ? `${Number(dt.slice(8))}/${man}` : '', man: ny });
    }
    const grupper = this.state.lakemedel!.personer.map((p) => ({ p, r: rader.filter((r) => r.l.person === p.id) })).filter((g) => g.r.length);
    return html`<div class="linje">
      <div></div>
      <div class="axel" aria-hidden="true">
        <span class="idag" style="left:0">i dag</span>
        ${veckor.filter((w) => w.text && w.dag > 5).map((w) => html`<span class=${w.man ? 'man' : ''} style="left:${x(w.dag)}">${w.text}</span>`)}
      </div>
      <div class="kropp">
        ${grupper.map(({ p, r }) => html`
          ${grupper.length > 1 || this.filter ? html`<div class="grupp">${ansikte(p.name, p.color, 'liten')}${p.name}</div>` : nothing}
          ${r.map(({ l, s, farg }) => {
            const kvar = dagarMellan(d, s.slut) + 1;
            const racker = rackerDagar(l);
            const nastaFinns = l.uttagKvar === null || l.uttagKvar > 0;
            const rx = l.giltigtTill ? dagarMellan(d, l.giltigtTill) : null;
            const senast = dagarMellan(d, s.senast);
            return html`<button class="rad ${s.varna ? 'varna' : ''}" style="--f:${farg}" aria-pressed=${this.fokusId === l.id ? 'true' : 'false'}
              @click=${() => (this.fokusId = this.fokusId === l.id ? '' : l.id)}>
              <span class="namn"><b>${l.namn}${l.styrka ? html`<small>${l.styrka}</small>` : nothing}</b><span>${s.varna ? s.rad : `Räcker till ${kortDatum(s.slut)}`}</span></span>
              <span class="spar" aria-hidden="true">
                ${veckor.map((w) => html`<span class="vecka" style="left:${x(w.dag)}"></span>`)}
                ${kvar > 0
                  ? html`<span class="bar ${kvar > DAGAR ? 'pil' : 'slut'}" style="left:0;width:${x(kvar)}">${kvar >= 6 ? `${kvar} d` : ''}</span>`
                  : nothing}
                ${kvar < DAGAR
                  ? html`<span class="nasta ${nastaFinns ? '' : 'fornya'}" style="left:calc(${x(Math.max(0, kvar))} + 3px);width:calc(${x(Math.min(racker, DAGAR - Math.max(0, kvar)))} - 3px)"></span>`
                  : nothing}
                ${senast >= 0 && senast < DAGAR && s.atgard ? html`<span class="senast" style="left:${x(senast)}"></span>` : nothing}
                ${rx !== null && rx >= 0 && rx < DAGAR ? html`<span class="rx" style="left:${x(rx)}"><span>recept</span></span>` : nothing}
                <span class="nu"></span>
              </span>
            </button>`;
          })}`)}
      </div>
    </div>
    <div class="forklaring" aria-hidden="true">
      <span><i class="b"></i>Förpackningen som används</span>
      <span><i class="n"></i>Nästa uttag</span>
      <span><i class="s"></i>Hämta ut eller förnya senast</span>
    </div>`;
  }

  private punkt(r: LakemedelVy['rader'][number]) {
    const { l, s, namn } = r;
    const fakta = [`${l.dos} ${enhetText(l.dos, l.enhet)} om dagen`, `${rackerDagar(l)} dagar per förpackning`, l.uttagKvar === null ? 'uttag kvar okänt' : `${l.uttagKvar} uttag kvar`, l.giltigtTill ? `receptet gäller till ${kortDatum(l.giltigtTill)}` : ''].filter(Boolean).join(' · ');
    return html`<div class="punkt ${s.varna ? 'varna' : ''}" role="dialog" aria-label=${l.namn}>
      ${ansikte(namn, r.farg)}
      <div style="display:flex;flex-direction:column;gap:4px;min-width:0">
        <span class="titel">${genitiv(namn)} ${l.namn}${l.styrka ? html`<small>${l.styrka}</small>` : nothing}</span>
        <span class="text">${s.rad}.</span>
        <span class="fakta">${s.varfor ? `${s.varfor}. ` : ''}${fakta}</span>
      </div>
      <button class="rund" aria-label="Stäng" @click=${() => (this.fokusId = '')}>×</button>
      <div class="knappar">
        ${s.atgard === 'fornya' ? html`<a class="btn1" href=${E1177()} target="_blank" rel="noopener">Förnya på 1177</a>` : nothing}
        ${s.atgard !== 'fornya' || (l.uttagKvar ?? 1) > 0
          ? html`<button class=${s.atgard === 'fornya' ? 'btn2' : 'btn1'} @click=${() => { this.uttagId = l.id; this.pris = l.pris ? String(l.pris) : ''; this.blad = 'uttag'; }}>Hämtat ut</button>`
          : nothing}
        <button class="btn2" @click=${() => { this.utkast = { ...l }; this.blad = 'lm'; }}>Ändra</button>
      </div>
    </div>`;
  }

  // ---- högkostnadsskyddet ---------------------------------------------------
  private nyttSkydd() {
    this.hk = { id: '', namn: '', personer: [], start: idag(this.state.now), betalt: 0 };
    this.blad = 'hk';
  }

  private skyddVy() {
    const v = this.state.lakemedel!;
    const d = idag(this.state.now);
    const skydd = v.skydd.filter((x) => !this.filter || x.h.personer.includes(this.filter));
    return html`<div class="skydden">
      ${skydd.map(({ h, s }) => {
        const folk = h.personer.map((id) => v.personer.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
        const lang = dagarMellan(h.start, s.slut) || 365;
        const gatt = Math.max(0, Math.min(1, dagarMellan(h.start, d) / lang));
        return html`<button class="skydd" style="border-left:none;border-right:none;border-bottom:none;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer;width:100%"
          @click=${() => { this.hk = { ...h }; this.blad = 'hk'; }}>
          <span class="vem"><span class="ansikten">${folk.map((p) => ansikte(p.name, p.color, 'liten'))}</span>${h.namn}</span>
          <span class="belopp">${kr(h.betalt)}${!s.gammal ? html`<small>av ${kr(s.tak)}</small>` : nothing}</span>
          ${!s.gammal ? html`<span class="matare ${s.frikort ? 'frikort' : ''}"><span style="width:${Math.min(100, (h.betalt / s.tak) * 100)}%"></span></span>` : nothing}
          <span class="t">${s.rad}</span>
          ${!s.gammal
            ? html`<span class="period"><span>${kortDatum(h.start)}</span><span class="spar2"><span style="left:${gatt * 100}%"></span></span><span>${kortDatum(s.slut)}</span></span>`
            : nothing}
        </button>`;
      })}
      ${!skydd.length ? html`<div class="tom"><span class="stor">Inget högkostnadsskydd inlagt</span><span>Lägg in ett för varje vuxen och ett gemensamt för barnen. Beloppet står på kvittot och i apotekets app. Panelen lägger till det ni betalar när ni trycker <b>Hämtat ut</b>.</span></div>` : nothing}
      <span class="info" style="margin-top:auto;padding-top:12px">Barn i samma familj delar ett skydd. Taket är 3 800 kr för perioder som började 1 juli 2025 eller senare, annars 2 950 kr. Perioden gäller i tolv månader från första köpet.</span>
    </div>`;
  }

  // ---- raden längst ner -----------------------------------------------------
  private nederst() {
    const v = this.state.lakemedel!;
    const varna = v.rader.filter((r) => r.s.varna);
    return html`<div class="nederst" role="group" aria-label="Att göra">
      ${varna.map((r) => html`<button class="chip varna" aria-pressed=${this.fokusId === r.l.id ? 'true' : 'false'} @click=${() => { this.vy = 'racker'; this.fokusId = this.fokusId === r.l.id ? '' : r.l.id; }}>
        <span class="ik">${r.s.atgard === 'fornya' ? '↻' : '!'}</span>${r.s.atgard === 'fornya' ? 'Förnya' : 'Hämta ut'} ${r.l.namn}<span class="nar">${r.namn} · ${kortDatum(r.s.senast < idag(this.state.now) ? idag(this.state.now) : r.s.senast)}</span></button>`)}
      ${!varna.length && v.rader.length ? html`<span class="muted" style="padding-left:6px">Inget att göra just nu.</span>` : nothing}
      <span class="grow"></span>
      ${v.kanLasa ? html`<button class="chip" @click=${() => (this.blad = 'valj')}><span class="ik">${spark(16)}</span>Läs av det som delats</button>` : nothing}
      ${this.actions.setLmNotis
        ? html`<button class="chip enkel ${v.notis ? 'pa' : ''}" aria-pressed=${v.notis ? 'true' : 'false'} @click=${() => this.actions.setLmNotis!(!v.notis)}>Påminn telefonerna: ${v.notis ? 'på' : 'av'}</button>`
        : nothing}
      <a class="chip enkel" href=${E1177()} target="_blank" rel="noopener">Öppna 1177</a>
    </div>`;
  }

  private stang = () => {
    // Avbryt på det Claude läst av själv: förslaget ligger kvar tills någon slänger det.
    this.franDelat = false;
    this.blad = '';
    this.utkast = null;
    this.hk = null;
  };

  private bladVy() {
    const v = this.state.lakemedel!;
    let body;
    if (this.blad === 'lm' && this.utkast) body = this.lmBlad(this.utkast);
    else if (this.blad === 'hk' && this.hk) body = this.hkBlad(this.hk);
    else if (this.blad === 'uttag') {
      const r = v.rader.find((x) => x.l.id === this.uttagId);
      if (!r) return nothing;
      const ny = lmStatus({ ...r.l, senastUttag: idag(this.state.now) }, idag(this.state.now));
      body = html`<h2>${r.l.namn} hämtades ut i dag</h2>
        <span class="rakna">Den nya förpackningen räcker till ${kortDatum(ny.slut)}.${r.l.uttagKvar !== null ? ` ${Math.max(0, r.l.uttagKvar - 1)} uttag kvar efter det här.` : ''}</span>
        ${v.skydd.some((x) => x.h.personer.includes(r.l.person))
          ? html`<div class="falt"><label class="hel">Vad kostade det? (för högkostnadsskyddet, kan lämnas tomt)
              <input inputmode="decimal" placeholder="kr" .value=${this.pris} @input=${(e: Event) => (this.pris = (e.target as HTMLInputElement).value)} /></label></div>`
          : nothing}
        <div class="seg"><button class="btn1" @click=${() => {
          const pris = Number(this.pris.replace(',', '.').replace(/[^\d.]/g, ''));
          this.actions.hamtatUt?.(r.l.id, pris > 0 ? pris : undefined);
          this.stang();
          this.visa('Sparat. Ångra i Dagboken.');
        }}>Spara</button><button class="btn2" @click=${this.stang}>Avbryt</button></div>`;
    } else if (this.blad === 'valj') {
      const saker = kokSaker();
      const bilder = saker.filter((x) => x.typ === 'bild' && x.bild).slice(0, 12);
      const sidor = saker.filter((x) => (x.typ === 'sida' || x.typ === 'text') && (x.sida?.text || x.text)).sort((a, b) => Number(!!b.arLakemedel) - Number(!!a.arLakemedel)).slice(0, 5);
      const valj = (id: string) => (this.valda = this.valda.includes(id) ? this.valda.filter((x) => x !== id) : [...this.valda, id]);
      const n = this.valda.length;
      body = html`<h2>Vad ska Claude läsa?</h2>
        <span class="rakna">Välj alla skärmbilder av receptlistan, uppifrån och ned. De får gärna överlappa: Claude läser dem som en sida. Ta skärmbilderna i apotekets app eller på 1177 och dela dem med Dela till hemmet.</span>
        ${bilder.length
          ? html`<div class="bilder">${bilder.map((x) => {
              const i = this.valda.indexOf(x.id);
              return html`<button aria-label=${x.titel} aria-pressed=${i >= 0 ? 'true' : 'false'} @click=${() => valj(x.id)}><img src="/skicka/bild/${x.bild!.id}" alt="" />${i >= 0 ? html`<span class="nr">${i + 1}</span>` : nothing}</button>`;
            })}</div>`
          : html`<span class="muted">Inga bilder har delats än.</span>`}
        ${sidor.length
          ? html`<span class="rakna">Sidor och texter som delats</span>
              ${sidor.map((x) => html`<button class="forslag" role="checkbox" aria-checked=${this.valda.includes(x.id) ? 'true' : 'false'} @click=${() => valj(x.id)}>
                <span class="box">${this.valda.includes(x.id) ? '✓' : ''}</span><span class="t">${x.titel}<span>${new Date(x.at).toLocaleString('sv-SE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span></span></button>`)}`
          : nothing}
        <div class="seg"><button class="btn1" ?disabled=${!n} @click=${() => { const ids = this.valda; this.valda = []; void this.las(ids); }}>${n ? `Läs av ${n === 1 ? 'den' : `alla ${n}`}` : 'Välj en eller flera'}</button><button class="btn2" @click=${() => { this.valda = []; this.stang(); }}>Stäng</button></div>`;
    } else if (this.blad === 'bild') {
      const valda = this.forslag.filter((f) => f.med && f.person).length + (this.hkForslag?.med ? 1 : 0);
      body = html`<h2>Claude läste av</h2>
        ${this.laser ? html`<span class="claude">${spark(18)}${this.laser}</span>` : nothing}
        ${this.forslag.map((f, i) => {
          const namn = v.personer.find((p) => p.id === f.person)?.name ?? 'Välj person';
          const text = f.fore ? skillnad(f.fore, f.ny) || 'Inget nytt' : `Nytt: ${f.ny.dos} ${enhetText(f.ny.dos, f.ny.enhet)} om dagen, ${f.ny.perUttag} per uttag${f.a.dos && f.a.perUttag ? '' : ' (kontrollera, stod inte i bilden)'}`;
          return html`<button class="forslag" role="checkbox" aria-checked=${f.med ? 'true' : 'false'} @click=${() => (this.forslag = this.forslag.map((x, j) => (j === i ? { ...x, med: !x.med } : x)))}>
            <span class="box">${f.med ? '✓' : ''}</span>
            <span class="t">${namn}: ${f.ny.namn}${f.ny.styrka ? ` ${f.ny.styrka}` : ''}<span>${text}</span></span>
          </button>
          ${!f.fore && !f.person ? html`<span class="muted" style="margin-left:38px">Vems är det? Välj en person, annars sparas det inte.</span>` : nothing}
          ${!f.fore && v.personer.length > 1
            ? html`<div class="chips" style="margin-left:38px">${v.personer.map((p) => html`<button aria-pressed=${p.id === f.person ? 'true' : 'false'} @click=${() => (this.forslag = this.forslag.map((x, j) => (j === i ? { ...x, person: p.id } : x)))}><span class="dot" style="background:${p.color}"></span>${p.name}</button>`)}</div>`
            : nothing}`;
        })}
        ${this.hkForslag
          ? html`<button class="forslag" role="checkbox" aria-checked=${this.hkForslag.med ? 'true' : 'false'} @click=${() => (this.hkForslag = { ...this.hkForslag!, med: !this.hkForslag!.med })}>
              <span class="box">${this.hkForslag.med ? '✓' : ''}</span><span class="t">Högkostnadsskydd: ${this.hkForslag.h.namn}<span>${this.hkForslag.text}</span></span></button>`
          : nothing}
        <span class="info">Kontrollera mot bilden innan du sparar. Inget ändras förrän du trycker Spara, och allt kan ångras i Dagboken.</span>
        <div class="seg"><button class="btn1" ?disabled=${!valda} @click=${() => this.sparaForslag()}>${valda ? `Spara ${valda} ${valda === 1 ? 'ändring' : 'ändringar'}` : 'Spara'}</button><button class="btn2" @click=${this.stang}>Avbryt</button></div>`;
    }
    return html`<div class="scrim" @click=${(e: Event) => e.target === e.currentTarget && this.stang()}><div class="sheet">${body}</div></div>`;
  }

  private lmBlad(u: Lakemedel) {
    const v = this.state.lakemedel!;
    const set = (k: keyof Lakemedel, num = false) => (e: Event) => {
      const t = (e.target as HTMLInputElement).value;
      const n = Number(t.replace(',', '.'));
      this.utkast = { ...this.utkast!, [k]: num ? (t.trim() === '' ? (k === 'uttagKvar' ? null : 0) : Number.isFinite(n) ? n : 0) : t };
    };
    const ok = !!u.namn.trim() && !!u.person && u.dos > 0 && u.perUttag > 0 && !!u.senastUttag;
    const s = ok ? lmStatus(u, idag(this.state.now)) : null;
    return html`<h2>${u.id ? 'Ändra läkemedel' : 'Nytt läkemedel'}</h2>
      <div class="chips">${v.personer.map((p) => html`<button aria-pressed=${p.id === u.person ? 'true' : 'false'} @click=${() => (this.utkast = { ...u, person: p.id })}><span class="dot" style="background:${p.color}"></span>${p.name}</button>`)}</div>
      <div class="falt">
        <label>Läkemedel<input .value=${u.namn} placeholder="t.ex. Melatonin" @input=${set('namn')} /></label>
        <label>Styrka<input .value=${u.styrka ?? ''} placeholder="t.ex. 3 mg" @input=${set('styrka')} /></label>
        <label>Antal om dagen<input inputmode="decimal" .value=${String(u.dos)} @input=${set('dos', true)} /></label>
        <label>Enhet<input .value=${u.enhet ?? ''} placeholder="tabletter" @input=${set('enhet')} /></label>
        <label>Antal per uttag (förpackningen)<input inputmode="numeric" .value=${String(u.perUttag)} @input=${set('perUttag', true)} /></label>
        <label>Senaste uttag<input type="date" .value=${u.senastUttag} @input=${set('senastUttag')} /></label>
        <label>Uttag kvar på receptet<input inputmode="numeric" placeholder="vet inte" .value=${u.uttagKvar === null ? '' : String(u.uttagKvar)} @input=${set('uttagKvar', true)} /></label>
        <label>Receptet gäller till<input type="date" .value=${u.giltigtTill ?? ''} @input=${set('giltigtTill')} /></label>
        <label class="hel">Pris per uttag, kr (valfritt, för högkostnadsskyddet)<input inputmode="decimal" .value=${u.pris ? String(u.pris) : ''} @input=${set('pris', true)} /></label>
      </div>
      ${s ? html`<span class="rakna">${rackerDagar(u)} dagar per förpackning. ${s.rad}.</span>` : nothing}
      <div class="seg">
        <button class="btn1" ?disabled=${!ok} @click=${() => {
          this.actions.sparaLakemedel?.({ ...u, namn: u.namn.trim(), giltigtTill: u.giltigtTill || undefined, pris: u.pris || undefined });
          this.stang();
          this.visa('Sparat. Ångra i Dagboken.');
        }}>Spara</button>
        ${u.id ? html`<button class="btn2" @click=${() => { this.actions.taBortLakemedel?.(u.id); this.stang(); this.visa('Borttaget. Ångra i Dagboken.'); }}>Ta bort</button>` : nothing}
        <button class="btn2" @click=${this.stang}>Avbryt</button>
      </div>`;
  }

  private hkBlad(h: Hogkostnad) {
    const v = this.state.lakemedel!;
    const ok = !!h.namn.trim() && h.personer.length > 0 && !!h.start;
    return html`<h2>${h.id ? 'Ändra högkostnadsskydd' : 'Nytt högkostnadsskydd'}</h2>
      <span class="rakna">Vilka det gäller (barnen i familjen delar ett skydd)</span>
      <div class="chips">${v.personer.map((p) => {
        const pa = h.personer.includes(p.id);
        return html`<button aria-pressed=${pa ? 'true' : 'false'} @click=${() => {
          const personer = pa ? h.personer.filter((x) => x !== p.id) : [...h.personer, p.id];
          const auto = !h.namn || h.namn === this.autoNamn(h.personer);
          this.hk = { ...h, personer, namn: auto ? this.autoNamn(personer) : h.namn };
        }}><span class="dot" style="background:${p.color}"></span>${p.name}</button>`;
      })}</div>
      <div class="falt">
        <label class="hel">Namn<input .value=${h.namn} placeholder="t.ex. Barnen" @input=${(e: Event) => (this.hk = { ...h, namn: (e.target as HTMLInputElement).value })} /></label>
        <label>Perioden började (första köpet)<input type="date" .value=${h.start} @input=${(e: Event) => (this.hk = { ...h, start: (e.target as HTMLInputElement).value })} /></label>
        <label>Betalt hittills, kr<input inputmode="decimal" .value=${String(h.betalt)} @input=${(e: Event) => (this.hk = { ...h, betalt: Number((e.target as HTMLInputElement).value.replace(',', '.')) || 0 })} /></label>
      </div>
      ${h.start ? html`<span class="rakna">Frikort efter ${kr(hkTak(h.start))}. Perioden gäller till ${kortDatum(hkSlut(h.start))}. Beloppet står på kvittot och i apotekets app.</span>` : nothing}
      <div class="seg">
        <button class="btn1" ?disabled=${!ok} @click=${() => { this.actions.sparaHogkostnad?.({ ...h, namn: h.namn.trim() }); this.stang(); }}>Spara</button>
        ${h.id ? html`<button class="btn2" @click=${() => { this.actions.taBortHogkostnad?.(h.id); this.stang(); }}>Ta bort</button>` : nothing}
        <button class="btn2" @click=${this.stang}>Avbryt</button>
      </div>`;
  }

  private autoNamn(ids: string[]): string {
    const n = ids.map((id) => this.state.lakemedel!.personer.find((p) => p.id === id)?.name).filter(Boolean) as string[];
    return n.length > 1 ? 'Barnen' : (n[0] ?? '');
  }
}
customElements.define('ch-lakemedel', ChLakemedel);
