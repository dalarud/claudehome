import { css, html, nothing } from 'lit';
import { shared, tokens } from '../styles';
import { View } from './base';
import { KATEGORIER, kokArOlast, kokIReceptboken, kokReceptbok, kokSpara, kokKategori, type Kategori, kokAktuell, kokAndra, kokBildram, kokHittaDatum, kokIBildram, kokKanTolka, kokKurerar, kokLage, kokLyssna, kokOppna, kokPaminn, kokPaminnelse, kokPlatsKoordinater, kokSaker, kokStang, kokTaBort, kokTillagda, kokVisaOriginal, kokVisarOriginal, liknarRecept, receptVy, type ReceptVy, type Skickat } from '../data/kok';
import { inkopsnamn, tidText, timerNamn, type Timer } from '../data/recept';
import { narUrText } from '../../netlify/lib/dela';
import { climateKey, type KiaClimateOpts } from '../data/devices';
import { clock, minText, routes, searchPlaces, type P } from '../data/resa';
import '../components/ch-vem';

const VECKODAG = (d: string) => new Date(`${d}T12:00`).toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });
const SLAG: Record<string, string> = { track: 'Låt', album: 'Album', playlist: 'Spellista', artist: 'Artist', episode: 'Poddavsnitt', show: 'Podd' };
const IKON: Record<string, string> = { recept: '🍲', text: '📝', sida: '🔗', bild: '🖼', spotify: '🎵', plats: '📍', kalender: '📅', instruktion: '🧰' };
/** "ÅÅÅÅ-MM-DDTHH:MM" (lokal tid) → millisekunder. */
const tidpunkt = (s: string) => new Date(s).getTime();
const dagOchTid = (t: number, nu: number) => {
  const d = new Date(t);
  const idag = new Date(nu);
  const imorgon = new Date(nu + 86_400_000);
  const dag = d.toDateString() === idag.toDateString() ? 'i dag' : d.toDateString() === imorgon.toDateString() ? 'i morgon' : d.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'short' });
  return `${dag} kl ${clock(t)}`;
};

type Rutt = { id: string; status: 'raknar' | 'klar' | 'fel'; minuter?: number; km?: number; via?: string; fel?: string };

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const nar = (t: number, nu: number) => {
  const m = Math.round((nu - t) / 60_000);
  if (m < 1) return 'nyss';
  if (m < 60) return `${m} min sedan`;
  const d = new Date(t);
  return d.toDateString() === new Date(nu).toDateString() ? `i dag ${d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}` : d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' });
};
const vard = (u?: string) => {
  try {
    return u ? new URL(u).hostname.replace(/^www\./, '') : '';
  } catch {
    return '';
  }
};

/**
 * Köket: recept som skickats från telefonen, pedagogiskt. Först vad som behövs
 * (bocka av det som är framme, resten kan läggas på inköpslistan), sedan ett steg i
 * taget i stor text med timrar där receptet anger tider.
 */
export class ChKok extends View {
  static properties = { ...View.properties, msg: { state: true }, lista: { state: true }, avval: { state: true }, helskarm: { state: true }, hogtalare: { state: true }, rutt: { state: true }, ankomst: { state: true }, upptagen: { state: true }, andrat: { state: true }, redigerar: { state: true }, kategori: { state: true } };
  /** Förslag i kalendern som inte ska läggas in (index), för det som visas. */
  avval: { id: string; index: number[] } = { id: '', index: [] };
  helskarm = false;
  hogtalare = '';
  rutt: Rutt | null = null;
  /** Vald ankomsttid för platsen (ändrad på panelen). */
  ankomst: { id: string; at: number | null } | null = null;
  upptagen = '';
  /** Ändringar av Claudes förslag innan de läggs in, per "id:index". */
  andrat: Record<string, Partial<{ titel: string; datum: string; tid: string; vem: string[] }>> = {};
  /** Förslaget som redigeras just nu ("id:index"). */
  redigerar = '';
  msg = '';
  /** Visa listan över det som skickats, även när något är öppet. */
  lista = false;
  /** Vald grupp i listan ('' = allt). */
  kategori: Kategori | '' | 'bok' = '';
  private av?: () => void;

  connectedCallback(): void {
    super.connectedCallback();
    this.av = kokLyssna(() => this.requestUpdate());
    window.addEventListener('keydown', this.tangent);
    window.addEventListener('hashchange', this.listaUrAdress);
    this.listaUrAdress();
  }
  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.av?.();
    window.removeEventListener('keydown', this.tangent);
    window.removeEventListener('hashchange', this.listaUrAdress);
  }

  /** #/kok?lista (menyn och Familjen) visar flödet, även när något är öppet. */
  private listaUrAdress = () => {
    if (!/^#\/kok\?lista/.test(location.hash)) return;
    this.lista = true;
    history.replaceState(null, '', '#/kok');
  };

  private tangent = (e: KeyboardEvent) => {
    const l = kokLage();
    if (!l || l.vy !== 'steg') return;
    if (e.key === 'ArrowRight') this.steg(l.steg + 1);
    if (e.key === 'ArrowLeft') this.steg(l.steg - 1);
  };

  private steg(n: number) {
    const s = kokAktuell();
    if (!s?.recept) return;
    if (n < 0) return kokAndra((l) => (l.vy = 'oversikt'));
    if (n >= s.recept.steg.length) return;
    kokAndra((l) => {
      l.steg = n;
      l.vy = 'steg';
    });
  }

  private startaTimer(t: Timer, stegText: string, n: number) {
    if (!this.actions.addTimer) return;
    this.actions.addTimer(timerNamn(stegText, n), t.sek);
    this.visa(`Timern på ${tidText(t.sek)} går.${t.till ? ` Receptet säger ${t.text}: titta till det efter ${tidText(t.sek)}.` : ''}`);
  }

  private visa(t: string) {
    this.msg = t;
    window.setTimeout(() => this.msg === t && (this.msg = ''), 6000);
  }

  private handla(v: ReceptVy, plockat: number[]) {
    if (!this.actions.addShop) return;
    const saknas = v.ingr.filter((_, i) => !plockat.includes(i) && !v.rubrik[i]);
    const finns = new Set(this.state.shopping.filter((x) => !x.done).map((x) => x.name.toLowerCase()));
    let n = 0;
    for (const i of saknas) {
      const namn = inkopsnamn(i);
      if (finns.has(namn.toLowerCase())) continue;
      finns.add(namn.toLowerCase());
      this.actions.addShop(namn);
      n++;
    }
    this.visa(n ? `${n} ${n === 1 ? 'sak' : 'saker'} ligger nu på inköpslistan.` : 'Allt fanns redan på listan.');
  }

  static styles = [
    tokens,
    shared,
    css`
      .body { display: flex; gap: 16px; min-height: 0; }
      h1 { font-size: 28px; line-height: 1.2; }
      .vanster { width: 380px; flex-shrink: 0; gap: 12px; overflow: auto; }
      .bild { width: 100%; height: 140px; flex-shrink: 0; border-radius: 16px; object-fit: cover; background: var(--surface2); }
      .fakta { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 16px; color: var(--text2); }
      .port { display: flex; align-items: center; gap: 10px; }
      .rund { width: 52px; height: 52px; border-radius: 26px; border: 1px solid var(--line); background: transparent; color: var(--text); font-size: 24px; cursor: pointer; }
      .rund:disabled { opacity: 0.4; }
      .pv { font-size: 22px; min-width: 120px; text-align: center; font-variant-numeric: tabular-nums; }
      .stor { min-height: 68px; font-size: 20px; border-radius: 18px; flex-shrink: 0; }
      .hoger { flex-grow: 1; min-width: 0; }
      .ingr { overflow: auto; min-height: 0; flex-grow: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 0 22px; align-content: start; }
      .rad {
        min-height: 56px; border: none; border-top: 1px solid var(--divider); background: transparent; color: var(--text);
        display: flex; gap: 14px; align-items: center; text-align: left; font-size: 18px; cursor: pointer; padding: 6px 2px;
      }
      .rad[aria-checked='true'] { color: var(--text3); }
      .box { width: 26px; height: 26px; border-radius: 8px; border: 2px solid var(--accent); flex-shrink: 0; display: grid; place-items: center; font-size: 16px; color: var(--bg); }
      .rad[aria-checked='true'] .box { background: var(--ok); border-color: var(--ok); }
      .mangd { color: var(--accent-text); font-variant-numeric: tabular-nums; }
      .rubrik { font-size: 15px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text3); }
      .ctl { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
      .msg { color: var(--ok); font-size: 17px; }

      /* Ett steg i taget */
      .prick { display: flex; gap: 6px; flex-wrap: wrap; }
      .prick button { width: 30px; height: 30px; border-radius: 15px; border: none; background: var(--surface2); color: var(--text3); font-size: 13px; cursor: pointer; padding: 0; }
      .prick button.gjort { background: rgba(143, 209, 168, 0.25); color: var(--ok); }
      .prick button.nu { background: var(--text); color: var(--bg); font-weight: 600; }
      .stegtext { font-size: 34px; line-height: 1.38; flex-grow: 1; overflow: auto; min-height: 0; text-wrap: pretty; }
      .tid {
        display: inline-flex; align-items: center; gap: 8px; vertical-align: baseline; border: none; cursor: pointer;
        background: rgba(217, 119, 87, 0.18); color: var(--accent-text); font: inherit; font-size: 0.92em; border-radius: 14px; padding: 0 14px; margin: 2px 0;
        box-shadow: inset 0 0 0 1px rgba(217, 119, 87, 0.45);
      }
      .tid svg { width: 0.8em; height: 0.8em; }
      .nav { display: flex; gap: 12px; }
      .nav button { flex: 1; }
      .anv { display: flex; flex-direction: column; gap: 2px; overflow: auto; min-height: 0; }
      .anv span { font-size: 19px; padding: 9px 0; border-top: 1px solid var(--divider); }
      .timer { min-height: 76px; padding: 0 16px; border-radius: 18px; background: var(--surface2); display: flex; align-items: center; justify-content: space-between; gap: 10px; }
      .timer.klar { background: rgba(217, 119, 87, 0.25); box-shadow: inset 0 0 0 2px var(--accent); }
      .timer .v { font-size: 32px; font-weight: 300; font-variant-numeric: tabular-nums; }
      .x { width: 48px; height: 48px; border: none; background: transparent; color: var(--text3); font-size: 24px; cursor: pointer; flex-shrink: 0; }

      /* Listan över det som skickats */
      .flikar { display: flex; gap: 8px; flex-wrap: wrap; }
      .flikar button { min-height: 48px; padding: 0 18px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text2); font: inherit; font-size: 16px; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; }
      .flikar button[aria-selected='true'] { background: var(--surface2); color: var(--text); border-color: var(--accent); }
      .flikar .antal { color: var(--text3); font-size: 15px; }
      .sak .ny { position: absolute; top: 10px; left: 10px; background: var(--accent); color: var(--bg); font-size: 15px; font-weight: 500; padding: 3px 10px; border-radius: 12px; }
      .saker { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; align-content: start; overflow: auto; flex-grow: 1; }
      .sak { background: var(--surface); border-radius: 20px; overflow: hidden; display: flex; flex-direction: column; border: none; color: var(--text); text-align: left; cursor: pointer; padding: 0; font: inherit; }
      .sak img, .sak .tom { width: 100%; height: 150px; object-fit: cover; background: var(--surface2); display: grid; place-items: center; font-size: 42px; }
      .sak .t { padding: 14px 16px 16px; display: flex; flex-direction: column; gap: 4px; }
      .sak .n { font-size: 19px; line-height: 1.25; }
      .text { font-size: 21px; line-height: 1.5; overflow: auto; white-space: pre-wrap; color: var(--text2); }
      .allavem { display: flex; flex-direction: column; gap: 8px; }
      .vemrad { display: flex; flex-wrap: wrap; gap: 10px; }
      .vemchip { display: inline-flex; align-items: center; gap: 6px; font-size: 15px; color: var(--text2); }
      .vemchip .dot { width: 10px; height: 10px; border-radius: 5px; }
      .kallista { display: flex; flex-direction: column; overflow: auto; min-height: 0; }
      .kallista .t { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
      .kalrad { display: flex; align-items: center; gap: 10px; border-top: 1px solid var(--divider); }
      .kalrad .andra { min-height: 48px; padding: 0 16px; font-size: 16px; flex-shrink: 0; }
      .redigera { display: flex; flex-direction: column; gap: 10px; padding: 4px 0 16px 40px; }
      .redigera label { display: flex; flex-direction: column; gap: 6px; font-size: 15px; color: var(--text3); }
      .redigera input {
        min-height: 52px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface2); color: var(--text);
        font: inherit; font-size: 19px; padding: 0 14px; outline: none; color-scheme: dark;
      }
      .redigera input:focus { border-color: var(--accent); }
      .kal.rad[aria-checked='true'] { color: var(--text); }
      .kal.rad[aria-checked='false'] { opacity: 0.55; }
      .kal.rad:disabled { opacity: 0.7; cursor: default; }
      .helskarm { position: fixed; inset: 0; z-index: 50; background: #000; display: grid; place-items: center; cursor: zoom-out; }
      .helskarm img { max-width: 100%; max-height: 100%; object-fit: contain; }
      .label { font-size: 15px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text3); }
      .tomt { flex-grow: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; text-align: center; color: var(--text2); font-size: 19px; }
    `,
  ];

  render() {
    const s = kokAktuell();
    const l = kokLage();
    let inner;
    if (!s || !l || this.lista) inner = this.listan();
    else if (s.kalender) inner = this.kalenderVy(s);
    else if (s.typ === 'bild') inner = this.bildVy(s);
    else if (s.typ === 'spotify' && s.spotify) inner = this.spotifyVy(s);
    else if (s.typ === 'plats' && s.plats) inner = this.platsVy(s);
    else if (!s.recept) inner = this.sida(s);
    else if (l.vy === 'steg') inner = this.stegVy(s, receptVy(s.recept, l.portioner), l.steg);
    else inner = this.oversikt(s, receptVy(s.recept, l.portioner));
    return html`<div class="screen">${this.header('kok')}${inner}</div>
      ${this.helskarm && s?.bild ? html`<div class="helskarm" role="button" aria-label="Stäng helskärm" @click=${() => (this.helskarm = false)}><img src="/skicka/bild/${s.bild.id}" alt=${s.titel} /></div>` : nothing}`;
  }

  private listan() {
    const alla = kokSaker();
    const nu = this.state.now.getTime();
    const antal = (k: Kategori) => alla.filter((x) => kokKategori(x) === k).length;
    const grupper = KATEGORIER.filter(([k]) => antal(k) > 0);
    const bok = kokReceptbok();
    const iBok = this.kategori === 'bok' && bok.length > 0;
    const kat = grupper.some(([k]) => k === this.kategori) ? (this.kategori as Kategori) : '';
    const saker = iBok ? bok : kat ? alla.filter((x) => kokKategori(x) === kat) : alla;
    return html`<div class="ctl" style="justify-content:space-between">
        <h1>Från telefonen</h1>
        <span class="ctl">${kokAktuell() ? html`<button class="btn2" @click=${() => (this.lista = false)}>Tillbaka till ${kokAktuell()!.titel.length > 22 ? kokAktuell()!.titel.slice(0, 20) + '…' : kokAktuell()!.titel}</button>` : nothing}
          <a class="btn2" href="#/familjen">Familjen</a></span>
      </div>
      ${grupper.length > 1 || bok.length
        ? html`<div class="flikar" role="tablist" aria-label="Grupper">
            <button role="tab" aria-selected=${!iBok && kat === '' ? 'true' : 'false'} @click=${() => (this.kategori = '')}>Allt <span class="antal">${alla.length}</span></button>
            ${grupper.length > 1 ? grupper.map(([k, namn]) => html`<button role="tab" aria-selected=${!iBok && kat === k ? 'true' : 'false'} @click=${() => (this.kategori = k)}>${namn} <span class="antal">${antal(k)}</span></button>`) : nothing}
            ${bok.length ? html`<button role="tab" aria-selected=${iBok ? 'true' : 'false'} @click=${() => (this.kategori = 'bok')}>📖 Receptboken <span class="antal">${bok.length}</span></button>` : nothing}
          </div>`
        : nothing}
      ${this.msg ? html`<span class="msg">${this.msg}</span>` : nothing}
      ${iBok ? html`<span class="muted">Sparat för gott. Det här rensas aldrig bort, även när flödet gör det.</span>` : nothing}
      ${saker.length
        ? html`<div class="saker">
            ${saker.map(
              (x) => html`<div style="position:relative">
                <button class="sak" style="width:100%" @click=${() => { kokOppna(x.id); this.lista = false; }}>
                  ${this.bild(x)}
                  <span class="t"><span class="n">${x.titel}</span>
                    <span class="muted">${[this.slag(x), x.fran, nar(x.at, nu)].filter(Boolean).join(' · ')}</span></span>
                  ${!iBok && kokArOlast(x.id) ? html`<span class="ny">Nytt</span>` : nothing}
                  ${!iBok && kokIReceptboken(x.id) ? html`<span class="muted" title="I receptboken">📖</span>` : nothing}
                </button>
                ${iBok
                  ? html`<button class="x" style="position:absolute;top:6px;right:6px;background:rgba(28,27,25,0.7);border-radius:24px" aria-label="Ta bort ${x.titel} ur receptboken" @click=${() => void this.spara(x.id, false)}>×</button>`
                  : html`<button class="x" style="position:absolute;top:6px;right:6px;background:rgba(28,27,25,0.7);border-radius:24px" aria-label="Ta bort ${x.titel}" @click=${() => void kokTaBort(x.id)}>×</button>`}
              </div>`,
            )}
          </div>`
        : html`<div class="tomt">
            <span style="font-size:48px">📱 → 🏠</span>
            <span>Inget har skickats hit än.</span>
            <span class="muted" style="max-width:560px">Läser du ett recept på telefonen: tryck <b>Dela › Till hemmet</b> (eller bokmärket Till hemmet i Safari). Då visas det här, steg för steg med timrar. Ställ in det under Kopplingar › Telefonerna › Telefonen.</span>
          </div>`}`;
  }

  private async spara(id: string, pa: boolean) {
    const fel = await kokSpara(id, pa);
    this.msg = fel ?? (pa ? 'Sparat i receptboken.' : 'Borttaget ur receptboken.');
    setTimeout(() => (this.msg = ''), 4000);
    this.requestUpdate();
  }

  /** Spara-knappen för recept och Gör så här. */
  private sparaKnapp(x: Skickat) {
    if (!x.recept) return nothing;
    const i = kokIReceptboken(x.id);
    return html`<button class="btn2" aria-pressed=${i ? 'true' : 'false'} @click=${() => void this.spara(x.id, !i)}>${i ? '✓ I receptboken' : 'Spara i receptboken'}</button>`;
  }

  /** Claude gör receptet enklare, eller har gjort det (då kan man se originalet). */
  private claudeRad(x: Skickat) {
    if (x.typ === 'instruktion') return html`<span class="muted">✳ Claude har gjort det till steg, med det som behövs först.</span>`;
    if (kokKurerar() === x.id) return html`<span class="muted" style="color:var(--accent-text)">✳ Claude gör receptet enklare, ett moment per steg …</span>`;
    if (!x.original) return x.kurerad ? html`<span class="muted">✳ Claude har läst ut receptet ur sidan.</span>` : nothing;
    const orig = kokVisarOriginal(x.id);
    return html`<span class="ctl" style="gap:8px"><span class="muted">${orig ? 'Originalet från sidan.' : '✳ Förenklat av Claude.'}</span>
      <button class="btn2" style="min-height:44px;padding:0 14px;font-size:15px" @click=${() => kokVisaOriginal(x.id, !orig)}>${orig ? 'Visa Claudes version' : 'Visa originalet'}</button></span>`;
  }

  private bild(x: Skickat) {
    const b = x.bild ? `/skicka/bild/${x.bild.id}` : (x.recept?.bild ?? x.sida?.bild ?? x.spotify?.bild);
    return b ? html`<img src=${b} alt="" loading="lazy" referrerpolicy="no-referrer" />` : html`<span class="tom">${IKON[x.typ] ?? '🔗'}</span>`;
  }

  private slag(x: Skickat): string {
    if (x.typ === 'recept') return `Recept${x.recept?.minuter ? ` · ${tidText(x.recept.minuter * 60)}` : ''}`;
    if (x.typ === 'instruktion') return 'Gör så här';
    if (x.kalender) return `${x.kalender.handelser.length} ${x.kalender.handelser.length === 1 ? 'datum' : 'datum'} att godkänna`;
    if (x.typ === 'bild') return x.avsikt === 'kalender' ? 'Brev att läsa' : 'Foto';
    if (x.typ === 'spotify') return SLAG[x.spotify?.slag ?? ''] ?? 'Spotify';
    if (x.typ === 'plats') return x.plats?.nar ? `Plats · ${dagOchTid(tidpunkt(x.plats.nar), Date.now())}` : 'Plats';
    return vard(x.url) || 'Text';
  }

  private fot(x: Skickat) {
    return html`<span class="muted">${[x.fran ? `från ${x.fran}` : '', nar(x.at, this.state.now.getTime())].filter(Boolean).join(' · ')}</span>
      <div class="grow"></div>
      <div class="ctl">
        <button class="btn2" style="flex:1" @click=${() => (this.lista = true)}>Allt som skickats</button>
        <button class="btn2" @click=${() => { kokStang(); this.lista = true; }}>Stäng</button>
      </div>`;
  }

  // ---- Kalender ur brev och inbjudningar: förslag som godkänns -----------------

  /** Ett förslag med familjens ändringar (titel, datum, tid). */
  private handelse(x: Skickat, i: number) {
    const h = x.kalender!.handelser[i];
    const a = this.andrat[`${x.id}:${i}`] ?? {};
    // Vem det gäller: familjemedlemmar som Claude nämner väljs från början. Annat (t.ex. "Klass 2B")
    // hamnar i namnet, om det inte redan står där.
    const people = this.state.people ?? [];
    const namn = (h.vem ?? '').split(/,| och |\//).map((n) => n.trim().toLowerCase()).filter(Boolean);
    const traff = people.filter((p) => namn.includes(p.name.toLowerCase())).map((p) => p.id);
    const titel = h.titel + (h.vem && !traff.length && !h.titel.toLowerCase().includes(h.vem.toLowerCase()) ? ` (${h.vem})` : '');
    return { ...h, titel, ...a, vem: a.vem ?? traff, tid: a.tid !== undefined ? a.tid || undefined : h.tid, slut: a.tid !== undefined && a.tid !== h.tid ? undefined : h.slut };
  }

  private andra(key: string, f: Partial<{ titel: string; datum: string; tid: string; vem: string[] }>) {
    this.andrat = { ...this.andrat, [key]: { ...this.andrat[key], ...f } };
  }

  private kalenderVy(x: Skickat) {
    const k = x.kalender!;
    // Datum som redan har varit visas men är avbockade från början.
    const n = this.state.now;
    const idag = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
    const forbi = (i: number) => /^\d{4}-\d{2}-\d{2}$/.test(k.handelser[i].datum) && k.handelser[i].datum < idag;
    const av = this.avval.id === x.id ? this.avval.index : k.handelser.map((_, i) => i).filter(forbi);
    const tillagda = k.tillagda ?? [];
    const valda = k.handelser.map((_, i) => i).filter((i) => !av.includes(i) && !tillagda.includes(i));
    const people = this.state.people ?? [];
    // Samma val på alla valda händelser visas som brevets gemensamma val.
    const valdasVem = valda.map((i) => this.handelse(x, i).vem.join(','));
    const gemensam = valdasVem.length && valdasVem.every((v) => v === valdasVem[0]) ? this.handelse(x, valda[0]).vem : [];
    const vaxla = (i: number) => (this.avval = { id: x.id, index: av.includes(i) ? av.filter((n) => n !== i) : [...av, i] });
    const laggIn = async () => {
      if (!this.actions.addEvent || !valda.length) return;
      this.redigerar = '';
      for (const i of valda) {
        const h = this.handelse(x, i);
        const titel = h.titel.trim();
        if (!titel || !/^\d{4}-\d{2}-\d{2}$/.test(h.datum)) continue;
        this.actions.addEvent(h.datum, h.tid ?? '', titel, { end: h.slut, plats: h.plats, vem: h.vem, notering: h.notering });
      }
      await kokTillagda(x.id, valda);
      this.visa(`${valda.length} ${valda.length === 1 ? 'händelse' : 'händelser'} ligger nu i hemmets kalender (Familjen). Telefoner som prenumererar på Hemmet får dem inom en kvart.`);
    };
    return html`<div class="body">
      <section class="tile vanster">
        ${x.bild ? html`<img class="bild" style="height:200px;object-fit:contain;cursor:zoom-in" src="/skicka/bild/${x.bild.id}" alt="Brevet" @click=${() => (this.helskarm = true)} />` : nothing}
        <h1>${x.titel}</h1>
        ${k.sammanfattning ? html`<div class="claude-line"><span class="serif" style="font-size:18px;line-height:1.45;color:var(--text2)">${k.sammanfattning}</span></div>` : nothing}
        <span class="muted">✳ Claude har läst ${x.bild ? 'bilden' : 'texten'} och hittat ${k.handelser.length} datum. Inget läggs in förrän du trycker. Kontrollera mot brevet.</span>
        ${kokKanTolka() && !(k.tillagda ?? []).length
          ? html`<button class="btn2" ?disabled=${kokKurerar() === x.id} @click=${() => kokHittaDatum(x.id) && this.visa('Claude läser igen. De nya förslagen ersätter de här.')}>${kokKurerar() === x.id ? 'Läser …' : 'Saknas något? Läs igen'}</button>`
          : nothing}
        ${this.fot(x)}
      </section>
      <section class="tile hoger" style="gap:12px">
        <div class="ctl" style="justify-content:space-between">
          <span style="display:flex;flex-direction:column;gap:2px"><span style="font-size:24px">Lägga in i kalendern?</span>
            <span class="muted">Bocka bort det ni inte behöver. Tryck Ändra för att byta namn eller tid.</span></span>
          <button class="btn1" ?disabled=${!valda.length || !this.actions.addEvent} @click=${laggIn}>${valda.length ? `Lägg in ${valda.length}` : tillagda.length === k.handelser.length ? 'Allt är inlagt' : tillagda.length ? 'Inget mer valt' : 'Inget valt'}</button>
        </div>
        ${this.msg ? html`<span class="msg">${this.msg}</span>` : nothing}
        ${people.length && valda.length
          ? html`<div class="allavem"><span class="muted">Gäller allt i brevet:</span>
              <ch-vem .people=${people} .value=${gemensam} @change=${(e: CustomEvent<string[]>) => { for (const i of valda) this.andra(`${x.id}:${i}`, { vem: e.detail }); }}></ch-vem></div>`
          : nothing}
        <div class="kallista">
          ${k.handelser.map((_, i) => {
            const h = this.handelse(x, i);
            const key = `${x.id}:${i}`;
            const klar = tillagda.includes(i);
            const pa = klar || !av.includes(i);
            const red = this.redigerar === key && !klar;
            return html`<div class="kalrad">
              <button class="rad kal" role="checkbox" aria-checked=${pa ? 'true' : 'false'} ?disabled=${klar} style="align-items:flex-start;padding:12px 2px;flex-grow:1;border:none"
                  @click=${() => vaxla(i)}>
                <span class="box" style="margin-top:2px">${pa ? '✓' : ''}</span>
                <span class="t">
                  <span style="font-size:19px;color:var(--text)">${h.titel}${klar ? html` <span class="muted" style="color:var(--ok)">· inlagd</span>` : nothing}</span>
                  <span class="mangd" style="font-size:17px">${/^\d{4}-\d{2}-\d{2}$/.test(h.datum) ? VECKODAG(h.datum) : 'Datum saknas'}${h.tid ? ` kl ${h.tid}${h.slut ? `–${h.slut}` : ''}` : ' · hela dagen'}${forbi(i) ? html` <span class="muted">· har redan varit</span>` : nothing}</span>
                  ${h.plats || h.notering ? html`<span class="muted">${[h.plats, h.notering].filter(Boolean).join(' · ')}</span>` : nothing}
                  ${h.vem.length
                    ? html`<span class="vemrad">${h.vem.map((id) => people.find((p) => p.id === id)).filter(Boolean).map((p) => html`<span class="vemchip"><span class="dot" style="background:${p!.color}"></span>${p!.name}</span>`)}</span>`
                    : nothing}
                </span>
              </button>
              ${klar ? nothing : html`<button class="btn2 andra" aria-expanded=${red ? 'true' : 'false'} @click=${() => (this.redigerar = red ? '' : key)}>${red ? 'Klar' : 'Ändra'}</button>`}
            </div>
            ${red
              ? html`<div class="redigera">
                  <label>Namn i kalendern<input type="text" .value=${h.titel} @input=${(e: Event) => this.andra(key, { titel: (e.target as HTMLInputElement).value })}
                    @keydown=${(e: KeyboardEvent) => e.key === 'Enter' && (this.redigerar = '')} /></label>
                  <div style="display:flex;gap:10px">
                    <label style="flex:1">Datum<input type="date" lang="sv-SE" .value=${h.datum} @input=${(e: Event) => this.andra(key, { datum: (e.target as HTMLInputElement).value })} /></label>
                    <label style="flex:1">Tid (tom = hela dagen)<input type="time" lang="sv-SE" .value=${h.tid ?? ''} @input=${(e: Event) => this.andra(key, { tid: (e.target as HTMLInputElement).value })} /></label>
                  </div>
                  ${people.length
                    ? html`<label>Vem gäller det?</label><ch-vem .people=${people} .value=${h.vem} @change=${(e: CustomEvent<string[]>) => this.andra(key, { vem: e.detail })}></ch-vem>`
                    : nothing}
                </div>`
              : nothing}`;
          })}
        </div>
      </section>
    </div>`;
  }

  // ---- Foto ------------------------------------------------------------------

  private bildVy(x: Skickat) {
    const iRam = kokIBildram(x.id);
    const lasare = kokKurerar() === x.id;
    return html`<div class="body">
      <section class="tile hoger" style="padding:0;overflow:hidden;background:#0f0e0c;cursor:zoom-in" @click=${() => (this.helskarm = true)}>
        <img src="/skicka/bild/${x.bild!.id}" alt=${x.titel} style="width:100%;height:100%;object-fit:contain" />
      </section>
      <section class="tile vanster" style="width:320px">
        <h1>${x.titel}</h1>
        ${x.text && x.text !== x.titel ? html`<span style="font-size:18px;color:var(--text2)">${x.text}</span>` : nothing}
        ${lasare ? html`<span class="muted" style="color:var(--accent-text)">✳ Claude letar efter datum och tider …</span>` : nothing}
        ${x.avsikt === 'kalender' && x.tolkad && !x.kalender ? html`<span class="muted">Claude hittade inga datum i bilden.</span>` : nothing}
        <button class="btn1 stor" @click=${() => (this.helskarm = true)}>Visa i helskärm</button>
        ${this.state.lakemedel?.kanLasa ? html`<a class=${x.arLakemedel ? 'btn1 stor' : 'btn2'} href="#/lakemedel?bild=${x.id}">Läs av läkemedel</a>` : nothing}
        <button class="btn2" aria-pressed=${iRam ? 'true' : 'false'} @click=${() => { kokBildram(x.id, !iRam); this.visa(iRam ? 'Fotot är borttaget ur bildramen.' : 'Fotot visas nu i vilans bildram.'); }}>${iRam ? '✓ I vilans bildram' : 'Visa i vilans bildram'}</button>
        ${kokKanTolka() && !lasare && x.avsikt !== 'kalender'
          ? html`<button class="btn2" @click=${() => kokHittaDatum(x.id) && this.visa('Claude läser bilden. Förslagen visas här.')}>Hitta datum i bilden</button>`
          : nothing}
        ${this.msg ? html`<span class="msg">${this.msg}</span>` : nothing}
        ${this.fot(x)}
      </section>
    </div>`;
  }

  // ---- Spotify: spela hemma ------------------------------------------------------

  private spotifyVy(x: Skickat) {
    const sp = x.spotify!;
    const m = this.state.music;
    const enheter = m?.devices ?? [];
    const vald = this.hogtalare && enheter.some((d) => d.id === this.hogtalare) ? this.hogtalare : (m?.now?.device?.id ?? enheter.find((d) => d.active)?.id ?? enheter[0]?.id ?? '');
    const spela = async (ko = false) => {
      if (!this.actions.musicPlay) return;
      this.upptagen = 'spela';
      const fel = ko && this.actions.musicQueue
        ? await this.actions.musicQueue(sp.uri, vald || undefined)
        : await this.actions.musicPlay(sp.slag === 'track' || sp.slag === 'episode' ? { uris: [sp.uri] } : { context: sp.uri }, vald || undefined);
      this.upptagen = '';
      this.visa(fel ? fel : ko ? `”${sp.titel}” ligger nu i kön.` : `Spelar ”${sp.titel}”${enheter.find((d) => d.id === vald) ? ` på ${enheter.find((d) => d.id === vald)!.name}` : ''}.`);
    };
    return html`<div class="body">
      <section class="tile vanster" style="width:400px;align-items:center;text-align:center">
        ${sp.bild ? html`<img src=${sp.bild} alt="" referrerpolicy="no-referrer" style="width:300px;height:300px;border-radius:20px;object-fit:cover;flex-shrink:0" />` : html`<span style="font-size:120px">🎵</span>`}
        <h1>${sp.titel}</h1>
        <span class="muted">${SLAG[sp.slag] ?? 'Spotify'}${x.fran ? ` · delad av ${x.fran}` : ''}</span>
        <div class="grow"></div>
        <div class="ctl" style="width:100%">
          <button class="btn2" style="flex:1" @click=${() => (this.lista = true)}>Allt som skickats</button>
          <button class="btn2" @click=${() => { kokStang(); this.lista = true; }}>Stäng</button>
        </div>
      </section>
      <section class="tile hoger" style="gap:14px">
        <span style="font-size:24px">Spela hemma</span>
        ${!m?.connected
          ? html`<span class="muted">Spotify är inte kopplat till panelen. Koppla det under Kopplingar › Spotify, så kan delade låtar spelas här.</span>`
          : html`<span class="label">Högtalare</span>
              ${enheter.length
                ? html`<div class="ctl">${enheter.map((d) => html`<button class="btn2" aria-pressed=${d.id === vald ? 'true' : 'false'} style=${d.id === vald ? 'box-shadow:inset 0 0 0 2px var(--accent)' : ''} @click=${() => (this.hogtalare = d.id)}>${d.name}</button>`)}</div>`
                : html`<span class="muted">Ingen högtalare svarar just nu. Öppna Musik och väck en högtalare, eller starta panelens egen spelare där.</span>`}
              <div class="grow"></div>
              ${this.msg ? html`<span class="msg">${this.msg}</span>` : nothing}
              <button class="btn1 stor" ?disabled=${!enheter.length || !!this.upptagen} @click=${() => spela()}>${this.upptagen ? 'Startar …' : `▶ Spela ${sp.slag === 'track' ? 'låten' : sp.slag === 'playlist' ? 'listan' : sp.slag === 'album' ? 'albumet' : ''} nu`}</button>
              ${sp.slag === 'track' && this.actions.musicQueue ? html`<button class="btn2" ?disabled=${!enheter.length || !!this.upptagen} @click=${() => spela(true)}>Lägg i kön</button>` : nothing}
              <a class="btn2" href="#/musik" style="text-align:center">Öppna Musik</a>`}
      </section>
    </div>`;
  }

  // ---- Plats: restid, när ni bör åka och förvärma bilen ----------------------------

  private hem(): P | null {
    const h = this.state.plats?.home;
    return h && (h.lat || h.lon) ? [h.lat, h.lon] : null;
  }

  private async raknaRutt(x: Skickat) {
    const pl = x.plats!;
    this.rutt = { id: x.id, status: 'raknar' };
    const hem = this.hem();
    try {
      let mal: P | null = pl.lat != null && pl.lon != null ? [pl.lat, pl.lon] : null;
      if (!mal) {
        const hit = (await searchPlaces(pl.adress || pl.namn, hem))[0];
        if (!hit) throw new Error('Hittar inte adressen på kartan.');
        mal = [hit.lat, hit.lon];
        kokPlatsKoordinater(x.id, hit.lat, hit.lon);
      }
      if (!hem) throw new Error('Hemmets plats är inte satt (Kartan › Flytta hemmet).');
      const r = (await routes(hem, mal))[0];
      if (!r) throw new Error('Ingen väg hittades.');
      if (this.rutt?.id === x.id) this.rutt = { id: x.id, status: 'klar', minuter: Math.round(r.durationS / 60), km: Math.round(r.distanceM / 100) / 10, via: r.summary };
    } catch (e) {
      if (this.rutt?.id === x.id) this.rutt = { id: x.id, status: 'fel', fel: (e as Error).message || 'Restiden gick inte att räkna ut.' };
    }
  }

  private bil() {
    return (this.state.devices ?? []).find((d) => d.controls?.some((c) => c.key === 'kia:climate:on')) ?? null;
  }

  private forvarmVal(): KiaClimateOpts {
    try {
      const o = JSON.parse(localStorage.getItem('claude-home-forvarm') ?? '');
      if (o && typeof o.temp === 'number') return o;
    } catch {
      /* inget sparat */
    }
    return { temp: 21, minutes: 15, defrost: true, wheel: false };
  }

  private async forvarm() {
    const b = this.bil();
    if (!b || !this.actions.deviceControl) return;
    const o = this.forvarmVal();
    this.upptagen = 'forvarm';
    const fel = await this.actions.deviceControl(b.id, climateKey(o));
    this.upptagen = '';
    this.visa(fel || `Bilen förvärms till ${String(o.temp).replace('.', ',')}° i ${o.minutes} minuter.`);
  }

  private platsVy(x: Skickat) {
    const pl = x.plats!;
    const nu = this.state.now.getTime();
    if (!this.rutt || this.rutt.id !== x.id) queueMicrotask(() => void this.raknaRutt(x));
    const r = this.rutt?.id === x.id ? this.rutt : null;
    const fran = pl.nar ?? (x.text ? narUrText(x.text, new Date(x.at)) : null);
    const ankomst = this.ankomst?.id === x.id ? this.ankomst.at : fran ? tidpunkt(fran) : null;
    const flytta = (min: number) => {
      const bas = ankomst ?? Math.ceil((nu + 3_600_000) / 900_000) * 900_000;
      this.ankomst = { id: x.id, at: bas + min * 60_000 };
    };
    const MARGINAL = 10;
    const aka = ankomst && r?.minuter != null ? ankomst - (r.minuter + MARGINAL) * 60_000 : null;
    const kvar = aka ? Math.round((aka - nu) / 60_000) : null;
    const bil = this.bil();
    const kallt = this.state.outdoor != null && this.state.outdoor < 5;
    const paminn = kokPaminnelse(x.id);
    const paminnVid = aka ? aka - 20 * 60_000 : null;
    return html`<div class="body">
      <section class="tile vanster">
        <span style="font-size:64px;line-height:1">📍</span>
        <h1>${pl.namn}</h1>
        ${pl.adress ? html`<span style="font-size:18px;color:var(--text2)">${pl.adress}</span>` : nothing}
        ${x.text && x.text.replace(/https?:\/\/\S+/g, '').trim() ? html`<span class="serif" style="font-size:18px;color:var(--text2)">”${x.text.replace(/https?:\/\/\S+/g, '').trim().slice(0, 200)}”</span>` : nothing}
        ${this.fot(x)}
      </section>
      <section class="tile hoger" style="gap:16px">
        <span class="label">Resan hemifrån</span>
        ${!r || r.status === 'raknar'
          ? html`<span style="font-size:22px;color:var(--text2)">Räknar ut restiden …</span>`
          : r.status === 'fel'
            ? html`<span style="font-size:20px;color:var(--text2)">${r.fel}</span>`
            : html`<span style="font-size:34px;font-weight:300">${minText(r.minuter!)} med bil</span>
                <span class="muted">${String(r.km).replace('.', ',')} km${r.via ? ` via ${r.via}` : ''}. Utan köer och väglag.</span>`}
        <hr style="border:0;border-top:1px solid var(--divider);width:100%;margin:4px 0" />
        <div class="ctl" style="justify-content:space-between">
          <span style="display:flex;flex-direction:column;gap:2px">
            <span class="label">Framme</span>
            <span style="font-size:26px">${ankomst ? dagOchTid(ankomst, nu) : 'Ingen tid angiven'}</span>
          </span>
          <span class="ctl">
            <button class="rund" aria-label="15 minuter tidigare" @click=${() => flytta(-15)}>−</button>
            <button class="rund" aria-label="15 minuter senare" @click=${() => flytta(15)}>+</button>
          </span>
        </div>
        ${aka
          ? html`<div style="background:var(--surface2);border-radius:18px;padding:16px 18px;display:flex;flex-direction:column;gap:4px">
              <span style="font-size:30px">Åk senast ${clock(aka)}</span>
              <span class="muted">${kvar! > 0 ? `Om ${minText(kvar!)}. ` : kvar! > -30 ? 'Det är dags att åka nu. ' : ''}Restiden plus ${MARGINAL} minuters marginal.</span>
            </div>`
          : nothing}
        ${this.msg ? html`<span class="msg">${this.msg}</span>` : nothing}
        <div class="grow"></div>
        ${bil && aka && kvar! > -30
          ? html`<span class="muted">${kallt ? `Det är ${Math.round(this.state.outdoor!)}° ute. ` : ''}Förvärm bilen en kvart innan ni åker${kallt ? ', så slipper ni skrapa' : ''}.</span>
              <div class="ctl">
                <button class="btn1" style="flex:1" ?disabled=${this.upptagen === 'forvarm'} @click=${() => this.forvarm()}>${this.upptagen === 'forvarm' ? 'Skickar …' : 'Förvärm bilen nu'}</button>
                ${paminnVid && paminnVid > nu
                  ? html`<button class="btn2" style="flex:1" @click=${() => { kokPaminn(x.id, paminn ? null : paminnVid); this.visa(paminn ? 'Påminnelsen är borttagen.' : `Panelen påminner kl ${clock(paminnVid)} och frågar om bilen ska förvärmas.`); }}>
                      ${paminn ? `✓ Påminner kl ${clock(paminn)}` : `Påminn mig kl ${clock(paminnVid)}`}</button>`
                  : nothing}
              </div>`
          : !bil && aka && paminnVid && paminnVid > nu
            ? html`<button class="btn2" @click=${() => { kokPaminn(x.id, paminn ? null : paminnVid); this.visa(paminn ? 'Påminnelsen är borttagen.' : `Panelen påminner kl ${clock(paminnVid)}.`); }}>${paminn ? `✓ Påminner kl ${clock(paminn)}` : `Påminn mig kl ${clock(paminnVid)}`}</button>`
            : nothing}
        ${ankomst && this.ankomst?.id === x.id ? html`<span class="muted">Ändrad tid sparas bara på panelen. <button class="btn2" style="min-height:40px;padding:0 12px;font-size:15px" @click=${() => (this.ankomst = { id: x.id, at: null })}>Ingen tid</button></span>` : nothing}
      </section>
    </div>`;
  }

  private sida(x: Skickat) {
    const text = [x.text, x.sida?.text].filter(Boolean).join('\n\n');
    return html`<div class="body">
      <section class="tile vanster">
        ${x.sida?.bild ? html`<img class="bild" src=${x.sida.bild} alt="" referrerpolicy="no-referrer" />` : nothing}
        <h1>${x.titel}</h1>
        <span class="muted">${[vard(x.url), x.fran ? `från ${x.fran}` : '', nar(x.at, this.state.now.getTime())].filter(Boolean).join(' · ')}</span>
        <div class="grow"></div>
        ${this.state.lakemedel?.kanLasa ? html`<a class=${x.arLakemedel ? 'btn1 stor' : 'btn2'} href="#/lakemedel?bild=${x.id}">Läs av läkemedel</a>` : nothing}
        <button class="btn2" @click=${() => (this.lista = true)}>Allt som skickats</button>
        <button class="btn2" @click=${() => { kokStang(); this.lista = true; }}>Stäng</button>
      </section>
      <section class="tile hoger">
        ${x.arLakemedel ? html`<span style="font-size:18px;color:var(--accent-text)">✳ Det här ser ut att komma från apoteket eller 1177. Claude läser av det åt Läkemedelskollen, och ni granskar innan något sparas.</span>` : nothing}
        ${kokKurerar() === x.id
          ? html`<span style="font-size:20px;color:var(--accent-text)">${liknarRecept(x.sida?.text ?? '') ? '✳ Claude läser ut receptet ur sidan och gör det enkelt att följa …' : '✳ Claude läser det och letar efter datum, instruktioner eller en plats …'}</span>`
          : liknarRecept(x.sida?.text ?? '') && !x.kurerad
            ? html`<span class="muted">Det här ser ut som ett recept. Med Claude påslaget i panelen (Inställningar) görs det om till steg med timrar.</span>`
            : nothing}
        ${text ? html`<div class="text">${text}</div>` : html`<span class="muted">Sidan gick inte att läsa härifrån. ${x.url ? html`Adressen: ${x.url}` : nothing}</span>`}
      </section>
    </div>`;
  }

  private oversikt(x: Skickat, v: ReceptVy) {
    const l = kokLage()!;
    const r = v.r;
    const varor = v.rubrik.filter((r) => !r).length;
    const framme = l.plockat.filter((i) => i < v.ingr.length && !v.rubrik[i]).length;
    const timrar = v.steg.reduce((n, s) => n + s.timrar.length, 0);
    const p = l.portioner;
    const satt = (n: number) => kokAndra((x) => (x.portioner = Math.max(1, Math.min(40, n))));
    return html`<div class="body">
      <section class="tile vanster">
        ${r.bild ? html`<img class="bild" src=${r.bild} alt="" referrerpolicy="no-referrer" />` : nothing}
        <h1>${r.namn}</h1>
        <div class="fakta">
          ${r.minuter ? html`<span>⏱ ${tidText(r.minuter * 60)}</span>` : nothing}
          <span>${v.steg.length} steg</span>
          ${timrar ? html`<span>${timrar} ${timrar === 1 ? 'timer' : 'timrar'}</span>` : nothing}
        </div>
        ${r.portioner
          ? html`<div class="port">
              <button class="rund" aria-label="Färre portioner" ?disabled=${p <= 1} @click=${() => satt(p - 1)}>−</button>
              <span class="pv">${p} portioner</span>
              <button class="rund" aria-label="Fler portioner" @click=${() => satt(p + 1)}>+</button>
            </div>
            ${p !== r.portioner ? html`<span class="muted">Mängderna är omräknade från ${r.portioner}. Tider och ugnstemperatur är som i receptet.</span>` : nothing}`
          : html`<span class="muted">${r.portionText ?? ''}</span>`}
        <span class="muted">${[vard(r.kalla), x.fran ? `skickat av ${x.fran}` : ''].filter(Boolean).join(' · ')}</span>
        ${this.claudeRad(x)}
        ${r.tips ? html`<div class="claude-line"><span class="serif" style="font-size:17px;line-height:1.4;color:var(--text2)">${r.tips}</span></div>` : nothing}
        <div class="grow"></div>
        <button class="btn1 stor" ?disabled=${!v.steg.length} @click=${() => this.steg(l.steg || 0)}>${l.steg ? `Fortsätt på steg ${l.steg + 1}` : x.typ === 'instruktion' ? 'Börja →' : 'Börja laga →'}</button>
        <div class="ctl">
          ${this.sparaKnapp(x)}
          <button class="btn2" style="flex:1" @click=${() => (this.lista = true)}>Allt som skickats</button>
          <button class="btn2" @click=${() => { kokStang(); this.lista = true; }}>Stäng</button>
        </div>
      </section>
      <section class="tile hoger" style="gap:12px">
        <div class="ctl" style="justify-content:space-between">
          <span style="display:flex;flex-direction:column;gap:2px"><span style="font-size:24px">Det här behöver du</span>
            <span class="muted">Tryck på det du har plockat fram. ${framme} av ${varor} framme.</span></span>
          ${this.actions.addShop && framme < varor
            ? html`<button class="btn2" @click=${() => this.handla(v, l.plockat)}>Lägg resten på inköpslistan</button>`
            : nothing}
        </div>
        ${this.msg ? html`<span class="msg">${this.msg}</span>` : nothing}
        <div class="ingr">
          ${v.ingr.map((_, i) => {
            const d = v.delar[i];
            if (v.rubrik[i]) return html`<span class="rubrik" style="grid-column:1/-1;padding:16px 2px 6px">${d.namn}</span>`;
            const pa = l.plockat.includes(i);
            return html`<button class="rad" role="checkbox" aria-checked=${pa ? 'true' : 'false'}
                @click=${() => kokAndra((x) => (x.plockat = pa ? x.plockat.filter((n) => n !== i) : [...x.plockat, i]))}>
              <span class="box">${pa ? '✓' : ''}</span>
              <span>${d.mangd ? html`<span class="mangd">${d.mangd}</span> ` : nothing}${d.namn}</span>
            </button>`;
          })}
        </div>
      </section>
    </div>`;
  }

  /** Stegets text med tiderna som knappar som startar en timer. */
  private stegText(text: string, timrar: Timer[], n: number) {
    if (!timrar.length) return text;
    const delar: unknown[] = [];
    let rest = text;
    for (const t of timrar) {
      const i = rest.indexOf(t.text);
      if (i < 0) continue;
      delar.push(rest.slice(0, i));
      delar.push(html`<button class="tid" @click=${() => this.startaTimer(t, text, n)} aria-label="Starta timer ${tidText(t.sek)}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2.5M9 2h6" /></svg>${t.text}</button>`);
      rest = rest.slice(i + t.text.length);
    }
    delar.push(rest);
    return delar;
  }

  private stegVy(x: Skickat, v: ReceptVy, n: number) {
    const st = v.steg[n];
    if (!st) return this.oversikt(x, v);
    const sista = n === v.steg.length - 1;
    const rubrik = [...v.steg.slice(0, n + 1)].reverse().find((s) => s.rubrik)?.rubrik;
    const timers = this.state.timers;
    return html`<div class="body">
      <section class="tile hoger" style="gap:18px">
        <div class="ctl" style="justify-content:space-between">
          <span style="display:flex;flex-direction:column;gap:4px">
            ${rubrik ? html`<span class="rubrik">${rubrik.replace(/[:.]\s*$/, '')}</span>` : nothing}
            <span style="font-size:22px">Steg ${n + 1} av ${v.steg.length}</span>
          </span>
          <div class="prick" role="tablist" aria-label="Stegen">
            ${v.steg.map((_, i) => html`<button class="${i === n ? 'nu' : i < n ? 'gjort' : ''}" aria-label="Steg ${i + 1}" @click=${() => this.steg(i)}>${i + 1}</button>`)}
          </div>
        </div>
        <div class="stegtext">${this.stegText(st.text, st.timrar, n)}</div>
        ${this.msg ? html`<span class="msg">${this.msg}</span>` : nothing}
        <div class="nav">
          <button class="btn2 stor" @click=${() => this.steg(n - 1)}>${n ? '← Föregående' : x.typ === 'instruktion' ? '← Vad som behövs' : '← Ingredienserna'}</button>
          ${sista
            ? html`<button class="btn1 stor" @click=${() => { kokStang(); this.lista = true; }}>${x.typ === 'instruktion' ? 'Klart!' : 'Klart. Smaklig måltid!'}</button>`
            : html`<button class="btn1 stor" @click=${() => this.steg(n + 1)}>Nästa steg →</button>`}
        </div>
      </section>
      <section class="tile vanster" style="width:330px;gap:12px">
        <span style="font-size:20px">${v.r.namn}</span>
        ${st.ingr.length
          ? html`<span class="label">I det här steget</span>
              <div class="anv">${st.ingr.map((i) => html`<span>${v.rader[i]}</span>`)}</div>`
          : html`<span class="muted">${x.typ === 'instruktion' ? 'Inget nytt behövs i det här steget.' : 'Inga nya ingredienser i det här steget.'}</span>`}
        <div class="grow"></div>
        ${timers.length ? html`<span class="label">Timrar</span>` : nothing}
        ${timers.map(
          (t) => html`<div class="timer ${t.remaining <= 0 ? 'klar' : ''}">
            <span style="display:flex;flex-direction:column;gap:2px"><span class="label">${t.name}</span><span class="v">${t.remaining <= 0 ? 'Klar!' : mmss(t.remaining)}</span></span>
            <span style="display:flex;gap:4px">
              ${t.remaining > 0 ? html`<button class="btn2" style="min-height:48px;padding:0 14px" @click=${() => this.actions.toggleTimer(t.id)}>${t.paused ? 'Fortsätt' : 'Paus'}</button>` : nothing}
              ${this.actions.removeTimer ? html`<button class="x" aria-label="Ta bort ${t.name}" @click=${() => this.actions.removeTimer!(t.id)}>×</button>` : nothing}
            </span>
          </div>`,
        )}
        ${!timers.length && st.timrar.length ? html`<span class="muted">Tryck på tiden i texten för att starta en timer.</span>` : nothing}
        <span class="muted">Säg ”Hej Claude, nästa steg” eller ”starta timern”.</span>
      </section>
    </div>`;
  }
}
customElements.define('ch-kok', ChKok);
