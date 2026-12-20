import { css, html } from 'lit';
import { MODELLER, type RostModell } from '../voice/rost';
import { CLAUDE_MODELS, loadSettings, saveSettings, setMode, wipeLocalData, type LocalSettings, type PanelMode } from '../data/settings';
import { back } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';
import { wakeState } from '../data/wake';
import { diagSenaste } from '../data/diag';
import { aktivSync, type Kopia, type SyncStatus } from '../data/sync';

const MODES: { key: PanelMode; label: string; sub: string }[] = [
  { key: 'local', label: 'Fristående', sub: 'Riktiga elpriser och väder, ingen pump' },
  { key: 'ha', label: 'Home Assistant', sub: 'När HA Green och pumpen är på plats' },
  { key: 'demo', label: 'Demo', sub: 'Designens exempeldata' },
];

/** Inställningar för panelen (främst det fristående läget). */
export class ChInstallningar extends View {
  static properties = {
    ...View.properties,
    cfg: { state: true },
    msg: { state: true },
    keyDraft: { state: true },
    codeOld: { state: true },
    codeNew: { state: true },
    confirmWipe: { state: true },
    busy: { state: true },
    sync: { state: true },
    kopior: { state: true },
    aterstall: { state: true },
  };
  sync: SyncStatus | null = aktivSync()?.status ?? null;
  kopior: Kopia[] | null = null;
  /** Kopian som väntar på ett ja. */
  aterstall = '';
  private unsubSync?: () => void;

  connectedCallback() {
    super.connectedCallback();
    this.unsubSync = aktivSync()?.onStatus((st) => (this.sync = { ...st }));
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.unsubSync?.();
  }
  cfg: LocalSettings = loadSettings();
  msg: Record<string, string> = {};
  keyDraft = '';
  codeOld = '';
  codeNew = '';
  confirmWipe = false;
  busy = false;

  static styles = [
    tokens,
    shared,
    css`
      .screen { gap: 16px; }
      .top { display: flex; align-items: center; justify-content: space-between; }
      .back { min-height: 48px; display: flex; align-items: center; gap: 8px; font-size: 16px; color: var(--text2); }
      h1 { font-size: 26px; font-weight: 400; margin: 0; }
      .cols { flex-grow: 1; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; min-height: 0; }
      .tile { gap: 10px; overflow: auto; }
      h2 { font-size: 19px; font-weight: 500; margin: 0; }
      .choices { display: flex; flex-direction: column; gap: 8px; }
      .choice { min-height: 60px; padding: 8px 16px; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; text-align: left; gap: 2px; font-size: 17px; cursor: pointer; }
      .choice .sub { font-size: 14px; }
      .seg { display: flex; gap: 6px; flex-wrap: wrap; }
      .seg .choice { min-height: 48px; flex: 1 1 0; min-width: 56px; padding: 0 6px; align-items: center; white-space: nowrap; }
      .seg.tight { flex-wrap: nowrap; gap: 4px; }
      .seg.tight .choice { min-width: 0; font-size: 15px; padding: 0 2px; }
      label { display: flex; flex-direction: column; gap: 6px; font-size: 15px; color: var(--text3); }
      input {
        min-height: 52px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface2); color: var(--text);
        font: inherit; font-size: 17px; padding: 0 16px; outline: none; width: 100%; box-sizing: border-box;
      }
      input:focus { border-color: var(--accent); }
      .row2 { display: flex; gap: 8px; align-items: flex-end; }
      .row2 > :first-child { flex-grow: 1; }
      .row2 input[type="time"] { flex: 1 1 0; min-width: 0; width: auto; }
      .row2 .txt { align-self: center; }
      .msg { font-size: 15px; color: var(--ok); min-height: 20px; }
      .msg.err { color: var(--accent-text); }
      .txt { font-size: 15px; line-height: 1.45; color: var(--text2); }
      .btn1, .btn2 { min-height: 52px; }
      .danger { border-color: #6a3b2c; color: var(--accent-text); }
    `,
  ];

  private save(patch: Partial<LocalSettings>, key: string, text = 'Sparat.') {
    this.cfg = saveSettings(patch);
    this.msg = { ...this.msg, [key]: text };
  }

  private switchMode(m: PanelMode) {
    setMode(m);
    const url = new URL(location.href);
    url.search = '';
    url.hash = '#/hem';
    location.replace(url.toString());
    location.reload();
  }

  private async saveKey() {
    const key = this.keyDraft.trim();
    if (!key) return;
    this.save({ apiKey: key }, 'key', 'Nyckeln är sparad på den här enheten.');
    this.keyDraft = '';
    await this.testKey();
  }

  private async testKey() {
    if (!this.cfg.apiKey) return;
    this.busy = true;
    this.msg = { ...this.msg, key: 'Testar …' };
    const { ClaudeClient, friendlyError } = await import('../data/claude');
    try {
      const hello = await new ClaudeClient(this.cfg.apiKey, this.cfg.model).ping();
      this.msg = { ...this.msg, key: `Fungerar. Claude säger: ”${hello}”` };
    } catch (err) {
      this.msg = { ...this.msg, key: '!' + friendlyError(err) };
    } finally {
      this.busy = false;
    }
  }

  private async saveCode() {
    const fn = this.actions.setAlarmCode;
    if (!fn) {
      this.msg = { ...this.msg, code: '!Larmkoden väljs i Home Assistant i det läget.' };
      return;
    }
    if (!/^\d{4,8}$/.test(this.codeNew)) {
      this.msg = { ...this.msg, code: '!Koden ska vara 4–8 siffror.' };
      return;
    }
    const ok = await fn(this.codeOld, this.codeNew);
    this.cfg = loadSettings();
    this.msg = { ...this.msg, code: ok ? 'Larmkoden är sparad (hashad).' : '!Fel nuvarande kod.' };
    if (ok) this.codeOld = this.codeNew = '';
  }

  private async askNotify() {
    if (!('Notification' in window)) {
      this.msg = { ...this.msg, notify: '!Notiser finns bara när panelen är tillagd på hemskärmen.' };
      return;
    }
    const r = await Notification.requestPermission();
    this.msg = { ...this.msg, notify: r === 'granted' ? 'Notiser är på.' : '!Notiser nekades.' };
  }

  private async visaKopior() {
    const sy = aktivSync();
    if (!sy) return;
    this.msg = { ...this.msg, data: 'Hämtar …' };
    try {
      this.kopior = await sy.kopior();
      this.msg = { ...this.msg, data: this.kopior.length ? '' : 'Inga kopior än. Den första sparas i dag.' };
    } catch (e) {
      this.msg = { ...this.msg, data: '!' + (e instanceof Error ? e.message : 'Kunde inte hämta kopiorna.') };
    }
  }

  private async gorAterstall(id: string) {
    const sy = aktivSync();
    if (!sy) return;
    this.aterstall = '';
    try {
      await sy.aterstall(id);
      this.msg = { ...this.msg, data: 'Återställt. Alla skärmar tar det läget inom en halv minut. Läget innan sparades som en kopia.' };
      this.kopior = await sy.kopior();
    } catch (e) {
      this.msg = { ...this.msg, data: '!' + (e instanceof Error ? e.message : 'Kunde inte återställa.') };
    }
  }

  private syncLine(): string {
    const st = this.sync;
    if (!st) return 'Det här läget sparar inte på servern.';
    const nar = st.at ? new Date(st.at).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }) : '';
    switch (st.lage) {
      case 'ok':
      case 'skickar':
        return `Dagboken, enheterna, rummen, rutinerna och reglerna sparas på servern och delas av alla skärmar. Senast avstämt ${nar}.`;
      case 'av':
        return 'Ingen server här (utvecklingsläge): allt sparas bara på den här enheten.';
      case 'utan-nat':
        return `Servern svarar inte just nu (${st.fel}). Ändringar sparas här och skickas när den svarar${nar ? `; senast avstämt ${nar}` : ''}.`;
      default:
        return 'Kontaktar servern …';
    }
  }

  private dataSection() {
    const fmt = (t: number) => new Date(t).toLocaleString('sv-SE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    return html`<h2 style="margin-top:8px">Sparat på servern</h2>
      <span class="txt">${this.syncLine()}</span>
      ${this.sync && this.sync.lage !== 'av'
        ? this.kopior
          ? html`<div class="choices">
              ${this.kopior.map((k) =>
                this.aterstall === k.id
                  ? html`<div class="row2"><span class="txt">Återställa ${fmt(k.at)} på alla skärmar?</span>
                      <button class="btn2 danger" @click=${() => this.gorAterstall(k.id)}>Ja</button>
                      <button class="btn2" @click=${() => (this.aterstall = '')}>Avbryt</button></div>`
                  : html`<button class="choice" @click=${() => (this.aterstall = k.id)}>
                      ${fmt(k.at)}<span class="sub">${k.text} · ${k.rader} rader i Dagboken</span>
                    </button>`,
              )}
            </div>`
          : html`<button class="btn2" @click=${() => this.visaKopior()}>Säkerhetskopior</button>`
        : ''}
      ${this.m('data')}`;
  }

  private m(key: string) {
    const t = this.msg[key];
    if (!t) return html`<span class="msg"></span>`;
    return t.startsWith('!') ? html`<span class="msg err">${t.slice(1)}</span>` : html`<span class="msg">${t}</span>`;
  }

  private wakeLine(): string {
    const w = wakeState();
    const how = [w.lock ? 'Wake Lock' : '', w.video !== 'av' ? 'video' : ''].filter(Boolean).join(' och ');
    return how ? `Panelen håller skärmen tänd just nu (${how}).` : 'Panelen håller inte skärmen tänd än: tryck en gång var som helst på skärmen.';
  }

  private skarmLogg() {
    const r = diagSenaste().filter((x) => x.h !== 'puls').slice(-5).reverse();
    if (!r.length) return '';
    const tid = (t: number) => new Date(t).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
    return html`<span class="txt">Senast: ${r.map((x) => `${tid(x.t)} ${x.h}${x.d && x.h !== 'start' ? ` (${x.d})` : ''}`).join(' · ')}</span>`;
  }

  render() {
    const s = this.state;
    const c = this.cfg;
    const current: PanelMode = s.source ?? (s.demo ? 'demo' : 'ha');
    const local = current === 'local';
    return html`<div class="screen">
      <div class="top">
        <a class="back" href="#/kopplingar">${back}Kopplingar</a>
        <h1>Inställningar</h1>
        <span class="muted">Gäller den här enheten</span>
      </div>
      <div class="cols">
        <section class="tile">
          <h2>Panelens läge</h2>
          <div class="choices">
            ${MODES.map(
              (m) => html`<button class="choice" aria-pressed=${current === m.key ? 'true' : 'false'} @click=${() => current !== m.key && this.switchMode(m.key)}>
                ${m.label}<span class="sub">${m.sub}</span>
              </button>`,
            )}
          </div>
          <label>Namn i hälsningen
            <input .value=${c.name} @change=${(e: Event) => this.save({ name: (e.target as HTMLInputElement).value.trim() || 'Familjen' }, 'base')} />
          </label>
          <span class="label">Elområde</span>
          <div class="seg">
            ${(['SE1', 'SE2', 'SE3', 'SE4'] as const).map(
              (a) => html`<button class="choice" aria-pressed=${c.priceArea === a ? 'true' : 'false'} @click=${() => { this.save({ priceArea: a }, 'base'); this.actions.refresh?.(); }}>${a}</button>`,
            )}
          </div>
          <label>Nätavgift, energiskatt och påslag (öre/kWh inkl. moms)
            <input type="number" inputmode="decimal" .value=${String(c.extraOrePerKwh)}
              @change=${(e: Event) => this.save({ extraOrePerKwh: Math.max(0, Number((e.target as HTMLInputElement).value) || 0) }, 'base')} />
          </label>
          ${this.m('base')}
          <span class="txt">Plats för väder: ${c.place} (${c.lat}, ${c.lon}). Påslaget ändrar kronorna, inte planen.</span>
        </section>

        <section class="tile">
          <h2>Claude</h2>
          <span class="txt">${c.apiKey
            ? html`En API-nyckel är sparad (slutar på ”${c.apiKey.slice(-4)}”).`
            : html`Skapa en nyckel på console.anthropic.com under API keys och klistra in den här. Den sparas bara på den här enheten och används för morgonbesked och samtal.`}</span>
          <div class="row2">
            <label>${c.apiKey ? 'Byt nyckel' : 'API-nyckel'}
              <input type="password" autocomplete="off" placeholder="sk-ant-…" .value=${this.keyDraft}
                @input=${(e: InputEvent) => (this.keyDraft = (e.target as HTMLInputElement).value)} />
            </label>
            <button class="btn1" ?disabled=${!this.keyDraft.trim() || this.busy} @click=${this.saveKey}>Spara</button>
          </div>
          ${this.m('key')}
          <span class="label">Modell</span>
          <div class="choices">
            ${CLAUDE_MODELS.map(
              (m) => html`<button class="choice" aria-pressed=${c.model === m.id ? 'true' : 'false'} @click=${() => this.save({ model: m.id }, 'key', `Modell: ${m.label}.`)}>
                ${m.label}<span class="sub">${m.note}</span>
              </button>`,
            )}
          </div>
          <div class="row2">
            <button class="btn2" ?disabled=${!c.apiKey || this.busy} @click=${this.testKey}>Testa</button>
            <button class="btn2 danger" ?disabled=${!c.apiKey} @click=${() => this.save({ apiKey: '' }, 'key', 'Nyckeln är borttagen.')}>Ta bort nyckeln</button>
          </div>
          <span class="txt">Varje fråga kostar en liten slant på ert Anthropic-konto. Lägg aldrig upp panelen publikt med en nyckel inlagd.</span>
          <h2 style="margin-top:8px">Rösten: ”Hej Claude”</h2>
          <span class="txt">iPaden lyssnar själv efter ”Hej Claude” med KB:s svenska taligenkänning, som laddas ner en gång och körs i iPaden. Inget ljud skickas någonstans; bara orden efter ”Hej Claude” går till Claude. Allt som ändrar något visas först, och du svarar ja eller nej.</span>
          <div class="seg">
            <button class="choice" aria-pressed=${c.rost ? 'true' : 'false'} ?disabled=${!c.apiKey && !c.rost} @click=${() => this.save({ rost: true }, 'rost', 'Rösten är på. Tillåt mikrofonen om iPaden frågar.')}>På</button>
            <button class="choice" aria-pressed=${!c.rost ? 'true' : 'false'} @click=${() => this.save({ rost: false }, 'rost', 'Rösten är av. Mikrofonen är stängd.')}>Av</button>
          </div>
          ${!c.apiKey ? html`<span class="txt">Rösten behöver en API-nyckel för Claude.</span>` : null}
          <span class="label">Taligenkänning</span>
          <div class="choices">
            ${(Object.keys(MODELLER) as RostModell[]).map(
              (k) => html`<button class="choice" aria-pressed=${c.rostModell === k ? 'true' : 'false'} @click=${() => this.save({ rostModell: k }, 'rost', `${MODELLER[k].namn}: laddas ner om det behövs.`)}>
                ${MODELLER[k].namn} (${MODELLER[k].mb} MB)<span class="sub">${MODELLER[k].not}</span>
              </button>`,
            )}
          </div>
          <div class="seg">
            <button class="choice" aria-pressed=${c.rostSvar ? 'true' : 'false'} @click=${() => this.save({ rostSvar: true }, 'rost', 'Svaren läses upp.')}>Läs upp svaren</button>
            <button class="choice" aria-pressed=${!c.rostSvar ? 'true' : 'false'} @click=${() => this.save({ rostSvar: false }, 'rost', 'Svaren visas bara.')}>Bara text</button>
          </div>
          ${this.m('rost')}
        </section>

        <section class="tile">
          <h2>Larmkod</h2>
          ${local
            ? html`<span class="txt">${c.alarmCodeHash ? 'En kod är vald. Ange den för att byta.' : 'Välj en kod på 4–8 siffror. Den krävs för att slå på och stänga av larmet.'}</span>
                <div class="row2">
                  ${c.alarmCodeHash
                    ? html`<label>Nuvarande<input type="password" inputmode="numeric" .value=${this.codeOld} @input=${(e: InputEvent) => (this.codeOld = (e.target as HTMLInputElement).value)} /></label>`
                    : null}
                  <label>Ny kod<input type="password" inputmode="numeric" .value=${this.codeNew} @input=${(e: InputEvent) => (this.codeNew = (e.target as HTMLInputElement).value)} /></label>
                  <button class="btn1" @click=${this.saveCode}>Spara</button>
                </div>
                ${this.m('code')}`
            : html`<span class="txt">I det här läget hanteras larmkoden av ${current === 'demo' ? 'demon (1234)' : 'Home Assistant'}.</span>`}
          <h2 style="margin-top:8px">Ljud och notiser</h2>
          <div class="seg">
            <button class="choice" aria-pressed=${c.sound ? 'true' : 'false'} @click=${() => this.save({ sound: true }, 'notify', 'Ljud på.')}>Ljud på</button>
            <button class="choice" aria-pressed=${!c.sound ? 'true' : 'false'} @click=${() => this.save({ sound: false }, 'notify', 'Ljud av.')}>Ljud av</button>
            <button class="choice" @click=${this.askNotify}>Notiser</button>
          </div>
          ${this.m('notify')}
          <h2 style="margin-top:8px">Vila</h2>
          <span class="txt">Vila efter, minuter utan tryck</span>
          <div class="seg tight">
            ${[3, 10, 20, 30, 0].map((n) => html`<button class="choice" aria-pressed=${c.restAfterMin === n ? 'true' : 'false'} @click=${() => this.save({ restAfterMin: n }, 'rest', n ? `Vilar efter ${n} min utan tryck.` : 'Vilar bara när ni väljer det (månen uppe till höger).')}>${n ? String(n) : 'Aldrig'}</button>`)}
          </div>
          <span class="txt">Urtavla</span>
          <div class="seg" style="grid-template-columns:repeat(2,1fr)">
            ${([['modular', 'Modulär', 'Klocka, väder per timme, ett kort som byter (musik, kalender, elpris, familjen) och fyra små rutor.'], ['simple', 'Enkel', 'Klocka och väder, med dagens kalender, familjen och det som pågår i en spalt.']] as const).map(([k, label, msg]) => html`<button class="choice" aria-pressed=${(c.restFace ?? 'modular') === k ? 'true' : 'false'} @click=${() => this.save({ restFace: k }, 'rest', msg)}>${label}</button>`)}
          </div>
          <span class="txt">Natt (vilan dämpas)</span>
          <div class="row2">
            <input type="time" .value=${c.nightFrom} @change=${(e: Event) => this.save({ nightFrom: (e.target as HTMLInputElement).value || '22:00' }, 'rest')} aria-label="Natten börjar" />
            <span class="txt">till</span>
            <input type="time" .value=${c.nightTo} @change=${(e: Event) => this.save({ nightTo: (e.target as HTMLInputElement).value || '06:30' }, 'rest')} aria-label="Natten slutar" />
          </div>
          <span class="txt">När larmet slås på går panelen direkt till vila och visar bara larmet.</span>
          ${this.m('rest')}
          <h2 style="margin-top:8px">Skärmen</h2>
          <span class="txt">${this.wakeLine()} Ställ också in på iPaden: <b>Inställningar → Skärm och ljusstyrka → Automatisk låsning: Aldrig</b>. Låt laddaren sitta i.</span>
          ${this.skarmLogg()}
          ${this.dataSection()}
          <div class="grow"></div>
          ${this.confirmWipe
            ? html`<div class="row2"><span class="txt">${this.sync && this.sync.lage !== 'av' ? 'Radera inställningar och nyckel på den här enheten? Det som sparats på servern finns kvar.' : 'Radera inställningar, nyckel, dagbok och listor?'}</span>
                <button class="btn2 danger" @click=${() => { wipeLocalData(); location.reload(); }}>Ja, radera</button>
                <button class="btn2" @click=${() => (this.confirmWipe = false)}>Avbryt</button></div>`
            : html`<button class="btn2 danger" @click=${() => (this.confirmWipe = true)}>Rensa all data på enheten</button>`}
        </section>
      </div>
    </div>`;
  }
}
customElements.define('ch-installningar', ChInstallningar);
