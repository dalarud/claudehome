import { css, html, nothing } from 'lit';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';
import { kokSaker } from '../data/kok';
import {
  FORVARNING, hkSlut, hkTak, kortDatum, lmStatus, matcha, medAvlasning, rackerDagar, skillnad,
  type Hogkostnad, type Lakemedel, type LmAvlast, type LmBild,
} from '../data/lakemedel';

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

/** Familjen › Läkemedel: när det tar slut, hämta ut, förnya på 1177, högkostnadsskyddet. */
export class ChLakemedel extends View {
  static properties = {
    ...View.properties,
    blad: { state: true }, utkast: { state: true }, hk: { state: true }, uttagId: { state: true }, pris: { state: true },
    forslag: { state: true }, hkForslag: { state: true }, laser: { state: true }, msg: { state: true }, valda: { state: true },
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
    this.utkast = { id: '', person: v.personer[0]?.id ?? '', namn: '', dos: 1, perUttag: 30, senastUttag: idag(this.state.now), uttagKvar: null, enhet: 'tabletter' };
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
      .top { display: flex; align-items: center; gap: 12px; }
      h1 { font-size: 30px; margin: 0; font-weight: 500; }
      .top .grow { flex-grow: 1; }
      .top a.tillbaka { color: var(--text2); text-decoration: none; font-size: 17px; min-height: 48px; display: inline-flex; align-items: center; padding: 0 6px; }
      .cols { flex-grow: 1; display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr); gap: 14px; min-height: 0; }
      .cols > .tile { min-height: 0; overflow: auto; -webkit-overflow-scrolling: touch; }
      .kort { display: flex; flex-direction: column; gap: 10px; padding: 18px 20px; border-radius: 20px; background: var(--surface2); border: 1px solid transparent; }
      .kort.varna { border-color: color-mix(in srgb, var(--accent) 55%, transparent); background: color-mix(in srgb, var(--accent) 8%, var(--surface2)); }
      .kort .vem { display: flex; align-items: center; gap: 8px; font-size: 15px; color: var(--text2); }
      .dot { width: 10px; height: 10px; border-radius: 5px; flex-shrink: 0; }
      .kort .namn { font-size: 22px; font-weight: 500; }
      .kort .namn small { font-size: 16px; color: var(--text2); font-weight: 400; margin-left: 6px; }
      .kort .rad { font-size: 19px; }
      .kort.varna .rad { color: var(--accent-text); }
      .kort .varfor { font-size: 15px; color: var(--text3); }
      .mat { height: 6px; border-radius: 3px; background: var(--surface); overflow: hidden; }
      .mat > span { display: block; height: 100%; border-radius: 3px; background: var(--ok); }
      .kort.varna .mat > span { background: var(--accent); }
      .knappar { display: flex; gap: 8px; flex-wrap: wrap; }
      .knappar .btn1, .knappar .btn2 { min-height: 48px; font-size: 16px; padding: 0 16px; }
      .lista { display: flex; flex-direction: column; gap: 10px; }
      .tom { display: flex; flex-direction: column; gap: 14px; font-size: 17px; color: var(--text2); max-width: 520px; }
      .skydd { display: flex; flex-direction: column; gap: 6px; padding: 14px 0; border-top: 1px solid var(--divider); }
      .skydd:first-of-type { border-top: none; }
      .skydd .h { display: flex; justify-content: space-between; align-items: center; font-size: 18px; }
      .skydd .t { font-size: 15px; color: var(--text2); }
      .info { font-size: 15px; color: var(--text3); line-height: 1.45; }
      .vaxla { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 56px; border-top: 1px solid var(--divider); font-size: 17px; }
      .vaxla button { min-width: 64px; min-height: 40px; border-radius: 20px; border: 1px solid var(--line); background: transparent; color: var(--text2); font: inherit; font-size: 15px; cursor: pointer; }
      .vaxla button[aria-pressed='true'] { background: var(--accent-deep); color: var(--text); border-color: transparent; }
      .msg { position: absolute; left: 50%; bottom: 26px; transform: translateX(-50%); background: var(--surface2); border: 1px solid var(--line); border-radius: 16px; padding: 14px 20px; font-size: 17px; z-index: 5; box-shadow: 0 16px 40px rgba(0,0,0,.4); }
      .scrim { position: absolute; inset: 0; background: rgba(20, 19, 18, 0.7); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); display: flex; align-items: center; justify-content: center; z-index: 10; }
      .sheet { width: 640px; max-height: 92%; overflow: auto; background: var(--surface); border-radius: 28px; padding: 26px 30px; display: flex; flex-direction: column; gap: 14px; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.5); }
      .sheet h2 { margin: 0; font-size: 26px; font-weight: 500; }
      .falt { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 12px; }
      .falt label { display: flex; flex-direction: column; gap: 5px; font-size: 15px; color: var(--text2); }
      .falt label.hel { grid-column: 1 / -1; }
      .falt input { min-height: 50px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface2); color: var(--text); font: inherit; font-size: 17px; padding: 0 14px; outline: none; }
      .falt input:focus { border-color: var(--accent); }
      .chips { display: flex; gap: 8px; flex-wrap: wrap; }
      .chips button { min-height: 48px; padding: 0 16px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text); font: inherit; font-size: 16px; display: inline-flex; align-items: center; gap: 8px; cursor: pointer; }
      .chips button[aria-pressed='true'] { background: var(--surface2); border-color: var(--text2); }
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
      .claude { display: flex; align-items: center; gap: 14px; padding: 12px 14px 12px 20px; border-radius: 20px; background: color-mix(in srgb, var(--accent) 10%, var(--surface)); border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent); font-size: 17px; }
      .claude > span { flex-grow: 1; }
      .bilder button[aria-pressed='true'] { outline: 3px solid var(--accent); outline-offset: -3px; }
      .bilder .nr { position: absolute; top: 8px; right: 8px; width: 30px; height: 30px; border-radius: 15px; background: var(--accent); color: var(--bg); font-size: 16px; font-weight: 600; display: flex; align-items: center; justify-content: center; }
      .bilder img { width: 100%; height: 100%; object-fit: cover; }
      .claude { display: flex; gap: 10px; align-items: center; color: var(--text2); font-size: 17px; }
    `,
  ];

  render() {
    const v = this.state.lakemedel;
    if (!v) return html`<div class="screen">${this.header('familjen')}<section class="tile"><span class="muted">Läkemedelskollen finns i fristående läge.</span></section></div>`;
    const d = idag(this.state.now);
    return html`<div class="screen">
      ${this.header('familjen')}
      <div class="top">
        <a class="tillbaka" href="#/familjen">← Familjen</a>
        <h1>Läkemedel</h1>
        <span class="grow"></span>
        ${v.kanLasa ? html`<button class="btn2" @click=${() => (this.blad = 'valj')}>${spark(18)} Läs av det som delats</button>` : nothing}
        <button class="btn1" ?disabled=${!v.personer.length} @click=${() => this.nytt()}>+ Lägg till</button>
      </div>
      ${v.laser
        ? html`<div class="claude" role="status">${spark(20)}<span>Claude läser av ${v.laser} från telefonen …</span></div>`
        : v.forslag
          ? html`<div class="claude">${spark(20)}<span>Claude har läst av <b>${v.forslag.titel}</b>: ${this.antalForslag(v.forslag.bild)}. Inget ändras förrän ni sparar.</span>
              <button class="btn1" @click=${() => { this.franDelat = true; this.blad = 'bild'; this.laser = ''; this.byggForslag(v.forslag!.bild); }}>Granska</button>
              <button class="btn2" @click=${() => this.actions.glomLmForslag?.()}>Släng</button></div>`
          : v.fel
            ? html`<div class="claude">${spark(20)}<span>${v.fel}</span><button class="btn2" @click=${() => this.actions.glomLmForslag?.()}>OK</button></div>`
            : nothing}
      <div class="cols">
        <section class="tile" style="gap:10px">
          ${v.rader.length
            ? html`<div class="lista">${v.rader.map(({ l, s, namn, farg }) => {
                const racker = rackerDagar(l);
                const andel = racker ? Math.max(0, Math.min(1, (s.dagarKvar + 1) / racker)) : 0;
                return html`<div class="kort ${s.varna ? 'varna' : ''}">
                  <span class="vem"><span class="dot" style="background:${farg}"></span>${namn}</span>
                  <span class="namn">${l.namn}${l.styrka ? html`<small>${l.styrka}</small>` : nothing}</span>
                  <div class="mat" role="img" aria-label="${Math.max(0, s.dagarKvar + 1)} av ${racker} dagar kvar"><span style="width:${andel * 100}%"></span></div>
                  <span class="rad">${s.rad}</span>
                  <span class="varfor">${[s.varfor, `${l.dos} ${enhetText(l.dos, l.enhet)} om dagen`, l.uttagKvar === null ? 'uttag kvar okänt' : `${l.uttagKvar} uttag kvar`, l.giltigtTill ? `gäller till ${kortDatum(l.giltigtTill)}` : ''].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ')}</span>
                  <div class="knappar">
                    ${s.atgard !== 'fornya' || (l.uttagKvar ?? 1) > 0 ? html`<button class=${s.varna && s.atgard === 'hamta' ? 'btn1' : 'btn2'} @click=${() => { this.uttagId = l.id; this.pris = l.pris ? String(l.pris) : ''; this.blad = 'uttag'; }}>Hämtat ut</button>` : nothing}
                    ${s.atgard === 'fornya' ? html`<a class=${s.varna ? 'btn1' : 'btn2'} href=${E1177()} target="_blank" rel="noopener">Förnya på 1177</a>` : nothing}
                    <button class="btn2" @click=${() => { this.utkast = { ...l }; this.blad = 'lm'; }}>Ändra</button>
                  </div>
                </div>`;
              })}</div>`
            : html`<div class="tom">
                <span style="font-size:22px;color:var(--text)">Håll koll på familjens läkemedel</span>
                <span>Lägg in dos, förpackning och senaste uttag. Panelen räknar ut när det tar slut och säger till ${FORVARNING} dagar innan, både när det är dags att hämta ut och när receptet behöver förnyas.</span>
                <span>Snabbast: öppna receptlistan hos apoteket eller på 1177 i Safari och dela sidan med <b>Dela till hemmet</b>. Claude läser av den själv, och ni granskar här innan något sparas.</span>
              </div>`}
        </section>
        <section class="tile" style="gap:4px">
          <span class="label">Högkostnadsskyddet</span>
          ${v.skydd.map(({ h, s }) => html`<div class="skydd">
            <span class="h"><span>${h.namn}</span><button class="btn2" style="min-height:44px;font-size:15px" @click=${() => { this.hk = { ...h }; this.blad = 'hk'; }}>Ändra</button></span>
            ${!s.gammal ? html`<div class="mat"><span style="width:${Math.min(100, (h.betalt / s.tak) * 100)}%"></span></div>` : nothing}
            <span class="t">${s.rad}</span>
          </div>`)}
          <button class="btn2" style="margin-top:6px" ?disabled=${!v.personer.length} @click=${() => { this.hk = { id: '', namn: '', personer: [], start: d, betalt: 0 }; this.blad = 'hk'; }}>+ Högkostnadsskydd</button>
          <span class="info" style="margin-top:6px">Barn i samma familj delar ett skydd; en vuxen har ett eget. Panelen lägger till det ni betalar när ni trycker Hämtat ut.</span>
          <div class="grow"></div>
          ${this.actions.setLmNotis
            ? html`<div class="vaxla"><span>Påminn i telefonerna<br /><span class="info">${FORVARNING} dagar innan, kl 8</span></span>
                <button aria-pressed=${v.notis ? 'true' : 'false'} @click=${() => this.actions.setLmNotis!(!v.notis)}>${v.notis ? 'På' : 'Av'}</button></div>`
            : nothing}
          <span class="info">Recept förnyas på 1177 med BankID, av er själva. Panelen loggar aldrig in någonstans och ändrar bara det ni godkänner.</span>
          <a class="btn2" href=${E1177()} target="_blank" rel="noopener">Öppna 1177</a>
        </section>
      </div>
      ${this.msg ? html`<div class="msg" role="status">${this.msg}</div>` : nothing}
    </div>
    ${this.blad ? this.bladVy() : nothing}`;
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
