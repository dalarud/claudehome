import { css, html, nothing } from 'lit';
import { facetimeTarget, getContacts, getLapp, playLapp, setContact, setLapp, type Rostlapp } from '../data/rostlapp';
import { mmss } from '../data/format';
import { spark } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';
import '../components/ch-vackark';
import { whenText } from '../data/hem';
import '../components/ch-spel';
import '../components/ch-vem';
import { PERSON_COLORS } from '../data/plats';
import { kokSammanfattning } from '../data/kok';
import type { CalEvent } from '../data/model';

type Sheet = '' | 'utrop' | 'rost' | 'ring' | 'hitta' | 'vack' | 'spel' | 'familj' | 'vem';
const QUICK: { key: Sheet; label: string; hint: string }[] = [
  { key: 'utrop', label: 'Utrop', hint: 'Till allas telefoner' },
  { key: 'vack', label: 'Väckarklocka', hint: 'Musik i högtalaren' },
  { key: 'hitta', label: 'Hitta mobilen', hint: 'Få den att låta' },
  { key: 'rost', label: 'Röstlapp', hint: 'När någon kommer hem' },
  { key: 'ring', label: 'Ring', hint: 'FaceTime från panelen' },
  { key: 'spel', label: 'Speltid', hint: 'PlayStation i dag' },
];

/** 5 · Familjen */
export class ChFamilj extends View {
  static properties = {
    ...View.properties, shopDraft: { state: true }, evOpen: { state: true }, evDay: { state: true }, evTime: { state: true }, evTitle: { state: true },
    sheet: { state: true }, text: { state: true }, say: { state: true }, msg: { state: true }, busy: { state: true },
    recording: { state: true }, draft: { state: true }, evVem: { state: true }, evEdit: { state: true }, nyFarg: { state: true }, lappTo: { state: true }, contacts: { state: true }, newName: { state: true }, newNum: { state: true },
  };
  sheet: Sheet = '';
  text = '';
  say = true;
  msg = '';
  busy = false;
  recording = false;
  draft: Rostlapp | null = null;
  lappTo = '';
  contacts: Record<string, string> = {};
  newName = '';
  newNum = '';
  private rec: MediaRecorder | null = null;
  private recStart = 0;

  private openSheet(k: Sheet) {
    this.sheet = k;
    this.msg = '';
    this.text = '';
    this.contacts = getContacts();
    this.draft = null;
  }

  private names(): string[] {
    const ps = (this.state.people ?? []).map((p) => p.name);
    return [...new Set([...ps, ...Object.keys(this.contacts)])];
  }

  private async sendUtrop() {
    const t = this.text.trim();
    if (!t) return;
    this.busy = true;
    if (this.say && 'speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(t);
      u.lang = 'sv-SE';
      speechSynthesis.speak(u);
    }
    const r = await this.actions.notifyPhones?.('Utrop från panelen', t);
    this.busy = false;
    this.msg = r === undefined ? 'Sagt i panelen.' : typeof r === 'string' ? '!' + r : r ? `Skickat till ${r === 1 ? 'en telefon' : r + ' telefoner'}.` : '!Ingen telefon har slagit på notiser än. Öppna panelen på telefonen och tryck Slå på notiser.';
    if (!this.msg.startsWith('!')) this.text = '';
  }

  private async find(id: string) {
    this.busy = true;
    this.msg = (await this.actions.findPhone?.(id)) ?? '';
    this.busy = false;
  }

  private async record() {
    if (this.recording) {
      this.rec?.stop();
      return;
    }
    this.msg = '';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        this.recording = false;
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/mp4' });
        const fr = new FileReader();
        fr.onload = () => (this.draft = { to: this.lappTo, at: Date.now(), data: String(fr.result), secs: Math.round((Date.now() - this.recStart) / 1000) });
        fr.readAsDataURL(blob);
      };
      this.rec = rec;
      this.recStart = Date.now();
      rec.start();
      this.recording = true;
      window.setTimeout(() => rec.state === 'recording' && rec.stop(), 30_000);
    } catch {
      this.msg = '!Mikrofonen är inte tillåten. Tillåt den för panelen i iPadens inställningar.';
    }
  }

  /** Familjemedlemmarna: samma personer som under Kopplingar › Telefonerna, men en telefon behövs inte. */
  private async laggTillMedlem(e: Event) {
    e.preventDefault();
    const namn = this.newName.trim();
    if (!namn || !this.actions.addPerson) return;
    this.busy = true;
    const r = await this.actions.addPerson(namn, this.nyFarg);
    this.busy = false;
    if (typeof r === 'string') this.msg = '!' + r;
    else {
      this.msg = `${namn} är med i familjen.`;
      this.newName = '';
      const anvanda = new Set([...(this.state.people ?? []).map((p) => p.color), this.nyFarg]);
      this.nyFarg = PERSON_COLORS.find((c) => !anvanda.has(c)) ?? PERSON_COLORS[0];
    }
  }

  private sheetView() {
    const close = html`<button class="btn2" @click=${() => (this.sheet = '')}>Stäng</button>`;
    const msg = this.msg ? html`<span class=${this.msg.startsWith('!') ? 'err' : 'okmsg'}>${this.msg.replace(/^!/, '')}</span>` : nothing;
    let body;
    if (this.sheet === 'vem') {
      const c = this.state.calendar;
      const e = [...c.today, ...c.tomorrow, ...(c.later ?? [])].find((x) => x.id === this.evEdit);
      const people = this.state.people ?? [];
      body = e
        ? html`<h1>${e.title}</h1>
            <span class="muted">${'date' in e ? new Date(`${(e as CalEvent & { date: string }).date}T12:00`).toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' }) + ' · ' : ''}${e.time}</span>
            <span style="font-size:18px">Vem gäller det?</span>
            <ch-vem .people=${people} .value=${e.vem ?? []} @change=${(ev: CustomEvent<string[]>) => this.actions.setEventVem?.(e.id!, ev.detail)}></ch-vem>
            <span class="muted" style="font-size:15px">${e.vem?.length ? `Står som ”${e.title} (${people.filter((p) => e.vem!.includes(p.id)).map((p) => p.name).join(', ')})” i telefonernas kalender.` : 'Inget valt: gäller hela familjen.'}</span>
            <div class="seg"><button class="btn1" @click=${() => (this.sheet = '')}>Klar</button><button class="btn2" @click=${() => this.openSheet('familj')}>+ Familjemedlem</button></div>`
        : html`<span class="muted">Händelsen finns inte längre.</span>${close}`;
    } else if (this.sheet === 'familj') {
      const people = this.state.people ?? [];
      body = html`<h1>Familjen</h1>
        <span class="muted">Händelser kan gälla en eller flera av er. Det syns med färgen här och med namnet i telefonernas kalender.</span>
        ${people.map((p) => html`<div class="lapp"><span class="dot big" style="background:${p.color}"></span><span style="flex-grow:1">${p.name}</span><span class="muted" style="font-size:15px">${p.pos || p.phones ? 'Har telefonen kopplad' : 'Ingen telefon kopplad'}</span></div>`)}
        ${this.actions.addPerson
          ? html`<form class="add" @submit=${this.laggTillMedlem}>
                <input placeholder="Namn, t.ex. Alma" maxlength="24" .value=${this.newName} @input=${(e: Event) => (this.newName = (e.target as HTMLInputElement).value)} />
                <button class="btn1" type="submit" ?disabled=${!this.newName.trim() || this.busy}>Lägg till</button>
              </form>
              <div class="swatches" role="group" aria-label="Färg">
                ${PERSON_COLORS.map((c) => html`<button class="sw" style="background:${c}" aria-label="Färg" aria-pressed=${this.nyFarg === c ? 'true' : 'false'} @click=${() => (this.nyFarg = c)}></button>`)}
              </div>
              <span class="muted" style="font-size:15px">Barn utan telefon går bra. Byta namn, ta bort eller koppla en telefon gör du under Kopplingar › Telefonerna.</span>`
          : html`<span class="muted">Familjen läggs till under Kopplingar › Telefonerna.</span>`}
        ${close}`;
    } else if (this.sheet === 'spel')
      body = html`<h1>Speltid i dag</h1>
        <ch-spel .vem=${'Panelen'}></ch-spel>
        ${close}`;
    else if (this.sheet === 'utrop')
      body = html`<h1>Utrop</h1>
        <span class="muted">Går ut som en notis till alla telefoner som slagit på notiser i panelen.</span>
        <textarea rows="3" placeholder="Maten är klar!" .value=${this.text} @input=${(e: Event) => (this.text = (e.target as HTMLTextAreaElement).value)}></textarea>
        <label class="chk"><input type="checkbox" .checked=${this.say} @change=${(e: Event) => (this.say = (e.target as HTMLInputElement).checked)} /> Säg det också högt i panelen</label>
        <div class="seg"><button class="btn1" ?disabled=${!this.text.trim() || this.busy} @click=${this.sendUtrop}>${this.busy ? 'Skickar …' : 'Skicka'}</button>${close}</div>`;
    else if (this.sheet === 'rost') {
      const saved = getLapp();
      body = html`<h1>Röstlapp</h1>
        <span class="muted">Spela in upp till 30 sekunder. Panelen spelar lappen när personen kommer hem (via Telefonerna), eller när ni trycker på den.</span>
        ${saved
          ? html`<div class="lapp"><span>Lapp ${saved.to ? `till ${saved.to}` : 'till den som kommer hem först'} · ${saved.secs} s</span>
              <button class="btn2" @click=${() => playLapp(saved)}>Spela</button>
              <button class="btn2" @click=${() => { setLapp(null); this.requestUpdate(); }}>Ta bort</button></div>`
          : nothing}
        <div class="seg">
          <button class="choice" aria-pressed=${this.lappTo === '' ? 'true' : 'false'} @click=${() => (this.lappTo = '')}>Den som kommer först</button>
          ${this.names().map((n) => html`<button class="choice" aria-pressed=${this.lappTo === n ? 'true' : 'false'} @click=${() => (this.lappTo = n)}>${n}</button>`)}
        </div>
        <button class=${this.recording ? 'btn1 rec' : 'btn1'} @click=${this.record}>${this.recording ? 'Stoppa inspelningen' : this.draft ? 'Spela in igen' : 'Spela in'}</button>
        ${this.draft
          ? html`<div class="seg"><button class="btn2" @click=${() => playLapp(this.draft!)}>Lyssna</button>
              <button class="btn1" @click=${() => { setLapp({ ...this.draft!, to: this.lappTo }); this.draft = null; this.msg = 'Lappen är sparad.'; }}>Spara lappen</button></div>`
          : nothing}
        ${close}`;
    } else if (this.sheet === 'ring')
      body = html`<h1>Ring</h1>
        <span class="muted">Ringer med FaceTime ljud från iPaden. Numren sparas bara på den här iPaden.</span>
        ${this.names().map((n) => {
          const num = this.contacts[n];
          return html`<div class="lapp"><span style="flex-grow:1">${n}</span>
            ${num
              ? html`<a class="btn1" href=${`facetime-audio:${facetimeTarget(num)}`}>Ring</a><a class="btn2" href=${`facetime:${facetimeTarget(num)}`}>Video</a>
                  <button class="x" aria-label="Glöm numret" @click=${() => (this.contacts = setContact(n, ''))}>×</button>`
              : html`<input placeholder="Nummer eller Apple-ID" @change=${(e: Event) => (this.contacts = setContact(n, (e.target as HTMLInputElement).value))} />`}
          </div>`;
        })}
        <form class="add" @submit=${(e: Event) => { e.preventDefault(); if (this.newName.trim() && this.newNum.trim()) { this.contacts = setContact(this.newName.trim(), this.newNum); this.newName = this.newNum = ''; } }}>
          <input placeholder="Namn" .value=${this.newName} @input=${(e: Event) => (this.newName = (e.target as HTMLInputElement).value)} />
          <input placeholder="Nummer" inputmode="tel" .value=${this.newNum} @input=${(e: Event) => (this.newNum = (e.target as HTMLInputElement).value)} />
          <button class="btn2" type="submit">Lägg till</button>
        </form>
        ${close}`;
    else if (this.sheet === 'vack')
      return html`<div class="scrim" @click=${(e: Event) => e.target === e.currentTarget && (this.sheet = '')}><div class="sheet wide">
        <ch-vackark .state=${this.state} .actions=${this.actions} @close=${() => (this.sheet = '')}></ch-vackark></div></div>`;
    else {
      const people = this.state.people ?? [];
      // I en hemskärmsapp öppnas länkar i ett eget fönster utan inloggningen; x-safari öppnar riktiga Safari där den sparas.
      const ios = /iPad|iPhone|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document;
      const findUrl = ios ? 'x-safari-https://www.icloud.com/find' : 'https://www.icloud.com/find';
      body = html`<h1>Hitta mobilen</h1>
        ${people.length
          ? people.map((p) => {
              const num = this.contacts[p.name];
              return html`<div class="lapp">
                <span class="dot" style="background:${p.color}"></span>
                <span style="flex-grow:1;display:flex;flex-direction:column"><span>${p.name}</span><span class="muted" style="font-size:15px">${p.text}${p.age ? ' · ' + p.age : ''}</span></span>
                ${p.phones ? html`<button class="btn1" ?disabled=${this.busy} @click=${() => this.find(p.id)}>Få den att låta</button>` : html`<span class="muted" style="font-size:15px;max-width:150px">Notiser inte påslagna</span>`}
                ${num ? html`<a class="btn2" href=${`facetime-audio:${facetimeTarget(num)}`}>Ring</a>` : nothing}
                ${p.pos ? html`<a class="btn2" href="#/karta">Kartan</a>` : nothing}
              </div>`;
            })
          : html`<span class="muted">Lägg till familjen under Kopplingar › Telefonerna, så går det att få en telefon att låta härifrån.</span>`}
        <span class="muted">”Få den att låta” skickar en notis med ljud från Claude Home. Står telefonen på ljudlöst hörs bara Apples Hitta:</span>
        <a class="btn2" href=${findUrl} target="_blank" rel="noopener">Öppna Apples Hitta i Safari</a>
        <span class="muted" style="font-size:15px">Med Familjedelning ser en inloggning hela familjens telefoner. Inloggningen sparas i Safari, inte i panelen; Apple släpper inte in andra appar i Hitta.</span>
        ${close}`;
    }
    return html`<div class="scrim" @click=${(e: Event) => e.target === e.currentTarget && (this.sheet = '')}><div class="sheet">${body}${msg}</div></div>`;
  }
  private nextAlarm(): string {
    const now = this.state.now.getTime();
    const next = (this.state.vack?.list ?? []).filter((v) => v.next).sort((a, b) => a.next! - b.next!)[0];
    return next?.next ? `Nästa ${whenText(next.next, now)}` : '';
  }
  shopDraft = '';
  evOpen = false;
  evDay: 'today' | 'tomorrow' = 'today';
  evTime = '';
  evTitle = '';
  /** Vilka den nya händelsen gäller. */
  evVem: string[] = [];
  /** Händelsen vars "vem" ändras just nu. */
  evEdit = '';
  nyFarg = PERSON_COLORS[2];

  private addShop(e: Event) {
    e.preventDefault();
    if (!this.shopDraft.trim()) return;
    this.actions.addShop?.(this.shopDraft);
    this.shopDraft = '';
  }

  private addEvent(e: Event) {
    e.preventDefault();
    if (!this.evTitle.trim()) return;
    const d = new Date(this.state.now);
    if (this.evDay === 'tomorrow') d.setDate(d.getDate() + 1);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    this.actions.addEvent?.(date, this.evTime, this.evTitle, this.evVem.length ? { vem: this.evVem } : undefined);
    this.evTitle = '';
    this.evVem = [];
    this.evTime = '';
    this.evOpen = false;
  }

  private events(list: CalEvent[]) {
    if (!list.length) return html`<span class="muted" style="padding:10px 0 6px">Inget inbokat</span>`;
    const rm = this.actions.removeEvent;
    const people = this.state.people ?? [];
    // Panelens egna händelser (de har id) går att trycka på för att välja vem de gäller.
    const kanAndra = (e: CalEvent) => !!e.id && !!this.actions.setEventVem && people.length > 0;
    return list.map((e) => {
      const fargar = e.colors ?? (e.color ? [e.color] : []);
      return html`<div class="row ev">
          <span>${e.time}</span>
          <button class="evt" ?disabled=${!kanAndra(e)} aria-label=${kanAndra(e) ? `${e.title}: välj vem det gäller` : e.title} @click=${() => { this.evEdit = e.id!; this.openSheet('vem'); }}>
            ${fargar.length ? html`<span class="dots">${fargar.map((c) => html`<span class="dot" style="background:${c}"></span>`)}</span>` : nothing}
            <span class="evtxt"><span>${e.title}</span>${e.who ? html`<span class="vem">${e.who}</span>` : nothing}</span>
          </button>
          ${rm && e.id ? html`<button class="x" aria-label="Ta bort ${e.title}" @click=${() => rm(e.id!)}>×</button>` : null}
        </div>`;
    });
  }

  static styles = [
    tokens,
    shared,
    css`
      .cols { flex-grow: 1; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); gap: 14px; min-height: 0; }
      .cols > .tile { min-height: 0; overflow: hidden; }
      .kal > * { flex-shrink: 0; }
      .kal { display: flex; flex-direction: column; gap: 4px; overflow: auto; min-height: 0; flex-shrink: 1; -webkit-overflow-scrolling: touch; }
      h1 { font-size: 26px; margin: 0 0 10px; }
      .ev { justify-content: flex-start; gap: 16px; }
      .ev > span:first-child { min-width: 56px; color: var(--text2); flex-shrink: 0; }
      .timer { min-height: 84px; padding: 0 18px; border-radius: 18px; background: var(--surface2); display: flex; align-items: center; justify-content: space-between; }
      .timer .v { font-size: 34px; font-weight: 300; font-variant-numeric: tabular-nums; }
      .cook { min-height: 84px; padding: 0 18px; border-radius: 18px; border: 1px solid var(--line); display: flex; align-items: center; gap: 14px; }
      .item {
        min-height: 54px; padding: 0 2px; border: none; border-top: 1px solid var(--divider); background: transparent;
        display: flex; gap: 14px; align-items: center; text-align: left; font-size: 17px; color: var(--text); cursor: pointer;
      }
      .item[aria-checked='true'] { color: var(--text3); text-decoration: line-through; }
      .box { width: 24px; height: 24px; border-radius: 7px; border: 2px solid var(--accent); flex-shrink: 0; }
      .item[aria-checked='true'] .box { background: var(--accent-deep); }
      .x { width: 44px; height: 44px; border: none; background: transparent; color: var(--text3); font-size: 22px; cursor: pointer; flex-shrink: 0; }
      .list { display: flex; flex-direction: column; overflow: auto; min-height: 0; flex-shrink: 1; }
      form.add { display: flex; gap: 8px; }
      form.add input {
        flex-grow: 1; min-width: 0; min-height: 52px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface2);
        color: var(--text); font: inherit; font-size: 17px; padding: 0 14px; outline: none;
      }
      form.add input:focus { border-color: var(--accent); }
      form.add input[type='time'] { flex-grow: 0; width: 120px; }
      .presets { display: flex; gap: 6px; }
      .presets button { flex: 1; min-height: 48px; border-radius: 14px; border: 1px solid var(--line); background: transparent; color: var(--text); font-size: 16px; cursor: pointer; }
      .seg { display: flex; gap: 6px; }
      .seg .choice { flex: 1; min-height: 48px; font-size: 16px; cursor: pointer; }
      .quick { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 12px; }
      a.cook.varna { border-color: var(--accent); }
      a.cook.varna .muted { color: var(--accent-text); }
      .piller { width: 26px; height: 12px; border-radius: 6px; border: 2px solid var(--accent); flex-shrink: 0; transform: rotate(-35deg); background: linear-gradient(90deg, var(--accent) 50%, transparent 50%); }
      .dot { width: 10px; height: 10px; border-radius: 5px; flex-shrink: 0; }
      .dot.big { width: 14px; height: 14px; border-radius: 7px; }
      .dots { display: inline-flex; gap: 3px; flex-shrink: 0; }
      .evt { flex-grow: 1; min-width: 0; min-height: 48px; display: flex; align-items: center; gap: 8px; border: none; background: transparent; color: var(--text); font: inherit; font-size: inherit; text-align: left; padding: 0; cursor: pointer; }
      .evt:disabled { cursor: default; color: var(--text); }
      .evtxt { display: flex; flex-direction: column; min-width: 0; }
      .vem { font-size: 15px; color: var(--text3); }
      .swatches { display: flex; gap: 10px; flex-wrap: wrap; }
      .sw { width: 48px; height: 48px; border-radius: 24px; border: 3px solid transparent; cursor: pointer; }
      .sw[aria-pressed='true'] { border-color: var(--text); }
      .sheet.wide { width: 760px; }
      .nextal { display: flex; align-items: baseline; gap: 6px; }
      :host { position: relative; display: block; }
      .scrim { position: absolute; inset: 0; background: rgba(20, 19, 18, 0.8); display: flex; align-items: center; justify-content: center; z-index: 10; }
      .sheet { width: 560px; max-height: 92%; overflow: auto; background: var(--surface); border-radius: 26px; padding: 26px 28px; display: flex; flex-direction: column; gap: 14px; }
      .sheet textarea, .sheet input:not([type='checkbox']) {
        min-height: 52px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface2); color: var(--text);
        font: inherit; font-size: 18px; padding: 12px 14px; outline: none; flex-grow: 1; min-width: 0;
      }
      .sheet .seg { flex-wrap: wrap; }
      .chk { display: flex; gap: 10px; align-items: center; font-size: 16px; min-height: 48px; }
      .chk input { width: 24px; height: 24px; }
      .lapp { display: flex; gap: 8px; align-items: center; min-height: 56px; border-top: 1px solid var(--divider); font-size: 17px; }
      .rec { background: var(--accent); color: var(--bg); }
      .err { color: var(--accent-text); font-size: 15px; }
      .okmsg { color: var(--ok); font-size: 15px; }
      .quick button {
        min-height: 72px; padding: 0 20px; border-radius: 18px; border: 1px solid var(--line); background: transparent; color: var(--text);
        display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 3px; text-align: left; cursor: pointer;
      }
    `,
  ];

  render() {
    const s = this.state;
    const a = this.actions;
    const c = s.calendar;
    return html`<div class="screen">
      ${this.header('familjen')}
      <div class="cols">
        <section class="tile" style="gap:4px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px"><h1 style="margin:0">Kalendern</h1>
            ${s.planering ? html`<a class="btn2" href="#/planering" style="min-height:48px;font-size:16px;padding:0 14px">Planera ${spark(16)}</a>` : nothing}</div>
          <div class="kal">
          <span class="label" style="margin-top:4px">I dag</span>
          ${this.events(c.today)}
          <span class="label" style="margin-top:14px">I morgon</span>
          ${this.events(c.tomorrow)}
          ${c.later?.length
            ? html`<span class="label" style="margin-top:14px">Längre fram</span>
                ${this.events(c.later.map((e) => ({ ...e, time: new Date(`${e.date}T12:00`).toLocaleDateString('sv-SE', { weekday: 'short', day: 'numeric' }).replace('.', '') + (e.time !== 'Heldag' ? ` ${e.time}` : '') })))}`
            : nothing}
          </div>
          <div class="grow"></div>
          ${a.addEvent
            ? this.evOpen
              ? html`<div class="seg">
                    <button class="choice" aria-pressed=${this.evDay === 'today' ? 'true' : 'false'} @click=${() => (this.evDay = 'today')}>I dag</button>
                    <button class="choice" aria-pressed=${this.evDay === 'tomorrow' ? 'true' : 'false'} @click=${() => (this.evDay = 'tomorrow')}>I morgon</button>
                  </div>
                  <form class="add" @submit=${this.addEvent}>
                    <input type="time" aria-label="Tid" .value=${this.evTime} @input=${(e: InputEvent) => (this.evTime = (e.target as HTMLInputElement).value)} />
                    <input placeholder="Vad händer?" aria-label="Händelse" .value=${this.evTitle} @input=${(e: InputEvent) => (this.evTitle = (e.target as HTMLInputElement).value)} />
                    <button class="btn1" type="submit">Lägg in</button>
                  </form>
                  <ch-vem .people=${s.people ?? []} .value=${this.evVem} ny @ny=${() => this.openSheet('familj')} @change=${(e: CustomEvent<string[]>) => (this.evVem = e.detail)}></ch-vem>`
              : html`<button class="btn2" @click=${() => (this.evOpen = true)}>+ Ny händelse</button>`
            : null}
          ${c.note
            ? html`<div class="claude-line" style="border-top:1px solid var(--divider);padding-top:16px">${spark(18)}<span class="serif" style="font-size:19px">${c.note}</span></div>`
            : null}
        </section>

        <section class="tile" style="gap:12px">
          <h1 style="margin-bottom:2px">Köket</h1>
          ${s.timers.map(
            (t) => html`<div class="timer">
              <span style="display:flex;flex-direction:column;gap:2px"><span class="label">${t.name}</span><span class="v">${mmss(t.remaining)}</span></span>
              ${t.remaining <= 0 && a.removeTimer
                ? html`<button class="btn2" @click=${() => a.removeTimer!(t.id)}>Klar</button>`
                : html`<span style="display:flex;gap:6px">
                    <button class="btn2" @click=${() => a.toggleTimer(t.id)}>${t.paused ? 'Fortsätt' : 'Pausa'}</button>
                    ${a.removeTimer ? html`<button class="x" aria-label="Ta bort ${t.name}" @click=${() => a.removeTimer!(t.id)}>×</button>` : null}
                  </span>`}
            </div>`,
          )}
          ${a.addTimer
            ? html`<span class="label" style="margin-top:4px">Ny timer, minuter</span>
                <div class="presets">${[3, 5, 10, 15, 30].map((m) => html`<button aria-label="${m} minuter" @click=${() => a.addTimer!(`${m} min`, m * 60)}>${m}</button>`)}</div>`
            : null}
          ${s.timers.length === 0 ? html`<span class="muted">Inga timers igång</span>` : null}
          <div class="grow"></div>
          ${s.lakemedel
            ? html`<a class="cook ${s.lakemedel.attGora || s.lakemedel.forslag ? 'varna' : ''}" href="#/lakemedel">
                <span class="piller" aria-hidden="true"></span>
                <span style="display:flex;flex-direction:column;gap:3px"><span style="font-size:18px">Läkemedel</span><span class="muted">${s.lakemedel.laser
                  ? 'Claude läser av det som delats …'
                  : s.lakemedel.forslag
                  ? 'Claude har läst av det som delats. Granska.'
                  : s.lakemedel.attGora
                  ? s.lakemedel.rader.filter((r) => r.s.varna).slice(0, 2).map((r) => `${r.l.namn}: ${r.s.rad.charAt(0).toLowerCase()}${r.s.rad.slice(1)}`).join(' · ')
                  : s.lakemedel.rader.length ? 'Allt räcker längre än fem dagar' : 'Påminner när det är dags att hämta ut eller förnya'}</span></span>
              </a>`
            : nothing}
          <a class="cook" href="#/kok?lista">
            ${spark(22)}
            <span style="display:flex;flex-direction:column;gap:3px"><span style="font-size:18px">Från telefonen</span><span class="muted">${kokSammanfattning()}</span></span>
          </a>
        </section>

        <section class="tile" style="gap:2px">
          <h1>Inköpslistan</h1>
          <div class="list">
            ${s.shopping.map(
              (i) => html`<button class="item" role="checkbox" aria-checked=${i.done ? 'true' : 'false'} @click=${() => a.toggleShop(i.id)}>
                <span class="box"></span>${i.name}
              </button>`,
            )}
            ${!s.shopping.length ? html`<span class="muted" style="padding:10px 0">Listan är tom. Skriv nedan, eller säg till Claude.</span>` : null}
          </div>
          <div class="grow"></div>
          ${a.addShop
            ? html`<form class="add" @submit=${this.addShop}>
                  <input placeholder="Lägg till …" aria-label="Lägg till på inköpslistan" enterkeyhint="done" .value=${this.shopDraft}
                    @input=${(e: InputEvent) => (this.shopDraft = (e.target as HTMLInputElement).value)} />
                  <button class="btn1" type="submit">Lägg till</button>
                </form>
                ${s.shopping.some((i) => i.done) && a.clearDoneShop
                  ? html`<button class="btn2" style="margin-top:8px" @click=${() => a.clearDoneShop!()}>Rensa avbockade</button>`
                  : html`<span class="muted" style="margin-top:8px">${s.vack?.available ? ((s.people ?? []).some((p) => p.synkAt) ? 'Synkas med telefonernas Påminnelser' : 'Delas med telefonerna via Kopplingar › Telefonerna') : 'Sparas på den här enheten'}</span>`}`
            : html`<span class="muted">Synkas till allas mobiler</span>`}
        </section>
      </div>

      <div class="quick">
        ${QUICK.map((q) => html`<button @click=${() => this.openSheet(q.key)}><span style="font-size:18px">${q.label}</span><span class="muted">${q.key === 'vack' ? this.nextAlarm() || q.hint : q.hint}</span></button>`)}
      </div>
    </div>
    ${this.sheet ? this.sheetView() : nothing}`;
  }
}
customElements.define('ch-familj', ChFamilj);
