import { LitElement, css, html, nothing } from 'lit';
import { DAYS, daysText, whenText, type Vackning, type VackningInput } from '../data/hem';
import type { Actions, HomeState } from '../data/model';
import { WAKE_TONES } from '../data/sound';
import type { SpotifyPlaylist } from '../data/spotify';
import { shared, tokens } from '../styles';

type Draft = Required<Pick<VackningInput, 'time' | 'days' | 'label' | 'sound' | 'speaker' | 'volume' | 'ramp' | 'preheat'>> & { id?: string; on: boolean; person: string | null };

const blank = (): Draft => ({
  time: '06:30', days: [1, 2, 3, 4, 5], label: '', on: true, sound: { kind: 'ton', ton: 'mjuk' }, speaker: null, volume: 35, ramp: true, preheat: false, person: null,
});

/**
 * Väckarklockorna i Familjen: lista och redigering. Musiken spelas i en högtalare
 * via Spotify (Nest syns där när den används med Spotify), annars låter panelen själv.
 */
export class ChVackark extends LitElement {
  static properties = {
    state: { attribute: false },
    actions: { attribute: false },
    edit: { state: true },
    lists: { state: true },
    msg: { state: true },
    busy: { state: true },
  };
  state!: HomeState;
  actions!: Actions;
  edit: Draft | null = null;
  lists: SpotifyPlaylist[] | null = null;
  msg = '';
  busy = false;

  static styles = [
    tokens,
    shared,
    css`
      :host { display: flex; flex-direction: column; gap: 14px; }
      h1 { font-size: 26px; margin: 0; }
      .al { display: flex; align-items: center; gap: 16px; min-height: 84px; border-top: 1px solid var(--divider); }
      .al .t { font-size: 44px; font-weight: 300; font-variant-numeric: tabular-nums; width: 128px; }
      .al.off .t, .al.off .sub { color: var(--text3); }
      .al .sub { display: flex; flex-direction: column; gap: 2px; flex-grow: 1; min-width: 0; font-size: 16px; }
      .al .sub .muted { font-size: 15px; }
      .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
      .chips { display: flex; gap: 6px; flex-wrap: wrap; }
      .chips button { min-height: 48px; min-width: 56px; padding: 0 14px; border-radius: 14px; border: 1px solid var(--line); background: transparent; color: var(--text); font: inherit; font-size: 16px; cursor: pointer; }
      .chips button[aria-pressed='true'] { background: var(--text); color: var(--bg); border-color: var(--text); }
      .chips.lists button { max-width: 230px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      input[type='time'] {
        font: inherit; font-size: 44px; font-weight: 300; min-height: 72px; width: 220px; border-radius: 16px; border: 1px solid var(--line);
        background: var(--surface2); color: var(--text); padding: 0 16px; color-scheme: dark;
      }
      input[type='text'] { min-height: 52px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface2); color: var(--text); font: inherit; font-size: 18px; padding: 0 14px; flex-grow: 1; min-width: 0; }
      input[type='range'] { flex-grow: 1; accent-color: var(--accent); min-height: 48px; }
      .tog { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 56px; font-size: 17px; }
      .tog .muted { display: block; font-size: 15px; }
      .err { color: var(--accent-text); font-size: 15px; }
      .okmsg { color: var(--ok); font-size: 15px; }
      .note { font-size: 15px; color: var(--text3); line-height: 1.4; }
      .actions { position: sticky; bottom: -26px; background: var(--surface); padding: 12px 0 14px; margin-bottom: -14px; border-top: 1px solid var(--divider); z-index: 1; }
    `,
  ];

  private get music() {
    return this.state.music;
  }

  private async open(v?: Vackning) {
    this.msg = '';
    this.edit = v
      ? { id: v.id, time: v.time, days: v.days, label: v.label, on: true, sound: v.sound, speaker: v.speaker, volume: v.volume, ramp: v.ramp, preheat: v.preheat, person: v.person ?? null }
      : blank();
    if (this.lists === null && this.music?.connected && this.actions.musicPlaylists) this.lists = await this.actions.musicPlaylists().catch(() => []);
  }

  private set(p: Partial<Draft>) {
    if (this.edit) this.edit = { ...this.edit, ...p };
  }

  private async save() {
    if (!this.edit || !this.actions.saveVack) return;
    this.busy = true;
    const err = await this.actions.saveVack(this.edit);
    this.busy = false;
    if (err) this.msg = '!' + err;
    else {
      this.edit = null;
      this.msg = '';
    }
  }

  private async test() {
    if (!this.edit || !this.actions.testVack) return;
    this.busy = true;
    this.msg = '';
    const err = await this.actions.testVack(this.edit);
    this.busy = false;
    this.msg = err ? '!' + err : this.edit.sound.kind === 'spotify' ? `Spelar i ${this.edit.speaker?.name} i tolv sekunder.` : '';
  }

  private soundText(v: Vackning | Draft) {
    if (v.sound.kind === 'spotify') return `${v.sound.name || 'Spotify'} i ${v.speaker?.name ?? 'panelen'}`;
    const ton = v.sound.ton;
    return `${WAKE_TONES.find((t) => t.id === ton)?.label ?? 'Ton'} i panelen`;
  }

  private list() {
    const vi = this.state.vack!;
    const now = this.state.now.getTime();
    return html`<h1>Väckarklockor</h1>
      ${vi.list.length
        ? vi.list.map(
            (v) => html`<div class="al ${v.on ? '' : 'off'}">
              <span class="t">${v.time}</span>
              <span class="sub">
                <span>${v.label || daysText(v.days)}${v.label ? html` <span class="muted">· ${daysText(v.days)}</span>` : nothing}</span>
                <span class="muted">${this.soundText(v)}${v.on && v.next ? ` · ${v.skip ? 'hoppar över en gång, sedan ' : ''}${whenText(v.next, now)}` : ''}</span>
              </span>
              ${v.on && v.days.length && v.next && v.next - now < 36 * 3600_000
                ? html`<button class="btn2 small" @click=${() => this.actions.skipVack?.(v.id)}>${v.skip ? 'Ångra' : 'Hoppa över'}</button>`
                : nothing}
              <button class="btn2 small" @click=${() => this.open(v)}>Ändra</button>
              <input type="checkbox" aria-label="På" .checked=${v.on} @change=${(e: Event) => void this.actions.saveVack?.({ id: v.id, on: (e.target as HTMLInputElement).checked })} />
            </div>`,
          )
        : html`<span class="muted">Ingen väckarklocka än. Den kan spela en spellista i högtalaren och värma bilen när det är kallt.</span>`}
      <div class="row"><button class="btn1" @click=${() => this.open()}>+ Ny väckarklocka</button><button class="btn2" @click=${() => this.dispatchEvent(new Event('close'))}>Stäng</button></div>
      ${vi.error ? html`<span class="err">${vi.error}</span>` : nothing}`;
  }

  private editor(d: Draft) {
    const devices = this.music?.devices ?? [];
    const hasCar = (this.state.devices ?? []).some((x) => x.via === 'kia');
    const people = this.state.people ?? [];
    const spotify = d.sound.kind === 'spotify';
    const canSave = !spotify || (d.sound.kind === 'spotify' && !!d.sound.uri && !!d.speaker);
    return html`<h1>${d.id ? 'Ändra väckarklockan' : 'Ny väckarklocka'}</h1>
      <div class="row">
        <input type="time" aria-label="Tid" .value=${d.time} @input=${(e: Event) => this.set({ time: (e.target as HTMLInputElement).value })} />
        <input type="text" placeholder="Namn, t.ex. Skola" maxlength="30" .value=${d.label} @input=${(e: Event) => this.set({ label: (e.target as HTMLInputElement).value })} />
      </div>
      <div class="chips" role="group" aria-label="Dagar">
        ${[1, 2, 3, 4, 5, 6, 0].map((n) => html`<button aria-pressed=${d.days.includes(n) ? 'true' : 'false'} @click=${() => this.set({ days: d.days.includes(n) ? d.days.filter((x) => x !== n) : [...d.days, n] })}>${DAYS[n]}</button>`)}
      </div>
      <span class="note">${daysText(d.days)}${d.days.length ? '' : ': ringer nästa gång klockan är ' + d.time + ' och stänger sedan av sig.'}</span>

      <span class="label">Ljud</span>
      <div class="chips">
        <button aria-pressed=${spotify ? 'false' : 'true'} @click=${() => this.set({ sound: { kind: 'ton', ton: 'mjuk' }, speaker: null })}>Ton i panelen</button>
        <button aria-pressed=${spotify ? 'true' : 'false'} ?disabled=${!this.music?.connected} @click=${() => this.set({ sound: { kind: 'spotify', uri: '', name: '' }, speaker: devices[0] ? { id: devices[0].id, name: devices[0].name } : null })}>Musik från Spotify</button>
      </div>
      ${!this.music?.connected ? html`<span class="note">Koppla Spotify under Kopplingar för att vakna till musik i högtalaren.</span>` : nothing}
      ${d.sound.kind === 'ton'
        ? html`<div class="chips">${WAKE_TONES.map((t) => html`<button aria-pressed=${d.sound.kind === 'ton' && d.sound.ton === t.id ? 'true' : 'false'} @click=${() => this.set({ sound: { kind: 'ton', ton: t.id } })}>${t.label}</button>`)}</div>`
        : html`<div class="chips lists">
              ${(this.lists ?? []).slice(0, 14).map((p) => html`<button aria-pressed=${d.sound.kind === 'spotify' && d.sound.uri === p.uri ? 'true' : 'false'} @click=${() => this.set({ sound: { kind: 'spotify', uri: p.uri, name: p.name } })}>${p.name}</button>`)}
              ${this.lists === null ? html`<span class="muted">Hämtar spellistor …</span>` : nothing}
            </div>
            <span class="label">Högtalare</span>
            <div class="chips">
              ${devices.map((x) => html`<button aria-pressed=${d.speaker?.name === x.name ? 'true' : 'false'} @click=${() => this.set({ speaker: { id: x.id, name: x.name } })}>${x.name}</button>`)}
              ${d.speaker && !devices.some((x) => x.name === d.speaker!.name) ? html`<button aria-pressed="true">${d.speaker.name}</button>` : nothing}
            </div>
            <span class="note">Nest-högtalare syns för Spotify när de nyligen spelat från Spotify. Svarar den inte på morgonen ringer panelen i stället och telefonen får veta det.</span>`}

      <div class="tog"><span style="width:90px">Volym</span>
        <input type="range" min="5" max="100" step="5" aria-label="Volym" .value=${String(d.volume)} @input=${(e: Event) => this.set({ volume: Number((e.target as HTMLInputElement).value) })} />
        <span class="muted" style="width:52px;text-align:right">${d.volume} %</span></div>
      <label class="tog"><span>Mjuk start<span class="muted">Börjar tyst och blir starkare under tre minuter</span></span>
        <input type="checkbox" .checked=${d.ramp} @change=${(e: Event) => this.set({ ramp: (e.target as HTMLInputElement).checked })} /></label>
      ${hasCar
        ? html`<label class="tog"><span>Värm bilen när det är kallt<span class="muted">En kvart före, om det är under 2° ute</span></span>
            <input type="checkbox" .checked=${d.preheat} @change=${(e: Event) => this.set({ preheat: (e.target as HTMLInputElement).checked })} /></label>`
        : nothing}
      ${people.length
        ? html`<span class="label">Vems väckarklocka</span>
            <div class="chips">
              <button aria-pressed=${!d.person ? 'true' : 'false'} @click=${() => this.set({ person: null })}>Hela familjen</button>
              ${people.map((p) => html`<button aria-pressed=${d.person === p.id ? 'true' : 'false'} @click=${() => this.set({ person: p.id })}>${p.name}</button>`)}
            </div>`
        : nothing}
      <div class="row actions">
        <button class="btn1" ?disabled=${!canSave || this.busy} @click=${this.save}>${this.busy ? 'Sparar …' : 'Spara'}</button>
        <button class="btn2" ?disabled=${!canSave || this.busy} @click=${this.test}>Prova ljudet</button>
        ${d.id ? html`<button class="btn2 danger" @click=${() => { void this.actions.removeVack?.(d.id!); this.edit = null; }}>Ta bort</button>` : nothing}
        <button class="btn2" @click=${() => (this.edit = null)}>Avbryt</button>
      </div>`;
  }

  render() {
    const vi = this.state.vack;
    if (!vi?.available)
      return html`<h1>Väckarklockor</h1><span class="muted">Väckarklockan går via panelens server och fungerar på den publicerade panelen.</span>
        <button class="btn2" @click=${() => this.dispatchEvent(new Event('close'))}>Stäng</button>`;
    return html`${this.edit ? this.editor(this.edit) : this.list()}
      ${this.msg ? html`<span class=${this.msg.startsWith('!') ? 'err' : 'okmsg'}>${this.msg.replace(/^!/, '')}</span>` : nothing}`;
  }
}
customElements.define('ch-vackark', ChVackark);
