import { css, html, nothing } from 'lit';
import { shared, tokens } from '../styles';
import { View } from './base';
import { kokAktuell, kokAndra, kokKurerar, kokLage, kokLyssna, kokOppna, kokSaker, kokStang, kokTaBort, kokVisaOriginal, kokVisarOriginal, liknarRecept, receptVy, type ReceptVy, type Skickat } from '../data/kok';
import { inkopsnamn, tidText, timerNamn, type Timer } from '../data/recept';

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
  static properties = { ...View.properties, msg: { state: true }, lista: { state: true } };
  msg = '';
  /** Visa listan över det som skickats, även när något är öppet. */
  lista = false;
  private av?: () => void;

  connectedCallback(): void {
    super.connectedCallback();
    this.av = kokLyssna(() => this.requestUpdate());
    window.addEventListener('keydown', this.tangent);
  }
  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.av?.();
    window.removeEventListener('keydown', this.tangent);
  }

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
      .saker { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; align-content: start; overflow: auto; flex-grow: 1; }
      .sak { background: var(--surface); border-radius: 20px; overflow: hidden; display: flex; flex-direction: column; border: none; color: var(--text); text-align: left; cursor: pointer; padding: 0; font: inherit; }
      .sak img, .sak .tom { width: 100%; height: 150px; object-fit: cover; background: var(--surface2); display: grid; place-items: center; font-size: 42px; }
      .sak .t { padding: 14px 16px 16px; display: flex; flex-direction: column; gap: 4px; }
      .sak .n { font-size: 19px; line-height: 1.25; }
      .text { font-size: 21px; line-height: 1.5; overflow: auto; white-space: pre-wrap; color: var(--text2); }
      .tomt { flex-grow: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; text-align: center; color: var(--text2); font-size: 19px; }
    `,
  ];

  render() {
    const s = kokAktuell();
    const l = kokLage();
    let inner;
    if (!s || !l || this.lista) inner = this.listan();
    else if (!s.recept) inner = this.sida(s);
    else if (l.vy === 'steg') inner = this.stegVy(s, receptVy(s.recept, l.portioner), l.steg);
    else inner = this.oversikt(s, receptVy(s.recept, l.portioner));
    return html`<div class="screen">${this.header('familjen')}${inner}</div>`;
  }

  private listan() {
    const saker = kokSaker();
    const nu = this.state.now.getTime();
    return html`<div class="ctl" style="justify-content:space-between">
        <h1>Från telefonen</h1>
        <span class="ctl">${kokAktuell() ? html`<button class="btn2" @click=${() => (this.lista = false)}>Tillbaka till receptet</button>` : nothing}
          <a class="btn2" href="#/familjen">Familjen</a></span>
      </div>
      ${saker.length
        ? html`<div class="saker">
            ${saker.map(
              (x) => html`<div style="position:relative">
                <button class="sak" style="width:100%" @click=${() => { kokOppna(x.id); this.lista = false; }}>
                  ${this.bild(x)}
                  <span class="t"><span class="n">${x.titel}</span>
                    <span class="muted">${[x.typ === 'recept' ? `Recept${x.recept?.minuter ? ` · ${tidText(x.recept.minuter * 60)}` : ''}` : vard(x.url) || 'Text', x.fran, nar(x.at, nu)].filter(Boolean).join(' · ')}</span></span>
                </button>
                <button class="x" style="position:absolute;top:6px;right:6px;background:rgba(28,27,25,0.7);border-radius:24px" aria-label="Ta bort ${x.titel}" @click=${() => void kokTaBort(x.id)}>×</button>
              </div>`,
            )}
          </div>`
        : html`<div class="tomt">
            <span style="font-size:48px">📱 → 🏠</span>
            <span>Inget har skickats hit än.</span>
            <span class="muted" style="max-width:560px">Läser du ett recept på telefonen: tryck <b>Dela › Till hemmet</b> (eller bokmärket Till hemmet i Safari). Då visas det här, steg för steg med timrar. Ställ in det under Kopplingar › Telefonerna › Telefonen.</span>
          </div>`}`;
  }

  /** Claude gör receptet enklare, eller har gjort det (då kan man se originalet). */
  private claudeRad(x: Skickat) {
    if (kokKurerar() === x.id) return html`<span class="muted" style="color:var(--accent-text)">✳ Claude gör receptet enklare, ett moment per steg …</span>`;
    if (!x.original) return x.kurerad ? html`<span class="muted">✳ Claude har läst ut receptet ur sidan.</span>` : nothing;
    const orig = kokVisarOriginal(x.id);
    return html`<span class="ctl" style="gap:8px"><span class="muted">${orig ? 'Originalet från sidan.' : '✳ Förenklat av Claude.'}</span>
      <button class="btn2" style="min-height:44px;padding:0 14px;font-size:15px" @click=${() => kokVisaOriginal(x.id, !orig)}>${orig ? 'Visa Claudes version' : 'Visa originalet'}</button></span>`;
  }

  private bild(x: Skickat) {
    const b = x.recept?.bild ?? x.sida?.bild;
    return b ? html`<img src=${b} alt="" loading="lazy" referrerpolicy="no-referrer" />` : html`<span class="tom">${x.typ === 'recept' ? '🍲' : x.typ === 'text' ? '📝' : '🔗'}</span>`;
  }

  private sida(x: Skickat) {
    const text = [x.text, x.sida?.text].filter(Boolean).join('\n\n');
    return html`<div class="body">
      <section class="tile vanster">
        ${x.sida?.bild ? html`<img class="bild" src=${x.sida.bild} alt="" referrerpolicy="no-referrer" />` : nothing}
        <h1>${x.titel}</h1>
        <span class="muted">${[vard(x.url), x.fran ? `från ${x.fran}` : '', nar(x.at, this.state.now.getTime())].filter(Boolean).join(' · ')}</span>
        <div class="grow"></div>
        <button class="btn2" @click=${() => (this.lista = true)}>Allt som skickats</button>
        <button class="btn2" @click=${() => { kokStang(); this.lista = true; }}>Stäng</button>
      </section>
      <section class="tile hoger">
        ${kokKurerar() === x.id
          ? html`<span style="font-size:20px;color:var(--accent-text)">✳ Claude läser ut receptet ur sidan och gör det enkelt att följa …</span>`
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
        <button class="btn1 stor" ?disabled=${!v.steg.length} @click=${() => this.steg(l.steg || 0)}>${l.steg ? `Fortsätt på steg ${l.steg + 1}` : 'Börja laga →'}</button>
        <div class="ctl">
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
          <button class="btn2 stor" @click=${() => this.steg(n - 1)}>${n ? '← Föregående' : '← Ingredienserna'}</button>
          ${sista
            ? html`<button class="btn1 stor" @click=${() => { kokStang(); this.lista = true; }}>Klart. Smaklig måltid!</button>`
            : html`<button class="btn1 stor" @click=${() => this.steg(n + 1)}>Nästa steg →</button>`}
        </div>
      </section>
      <section class="tile vanster" style="width:330px;gap:12px">
        <span style="font-size:20px">${v.r.namn}</span>
        ${st.ingr.length
          ? html`<span class="label">I det här steget</span>
              <div class="anv">${st.ingr.map((i) => html`<span>${v.rader[i]}</span>`)}</div>`
          : html`<span class="muted">Inga nya ingredienser i det här steget.</span>`}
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
