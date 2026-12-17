import { css, html, nothing } from 'lit';
import type { SpotifyPlaylist } from '../data/spotify';
import { kindIcon, note } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

const DEVICE_KIND: Record<string, string> = { Speaker: 'hogtalare', CastAudio: 'hogtalare', TV: 'tv', CastVideo: 'tv', Smartphone: 'person', Computer: 'annat', Tablet: 'annat' };

/** Musik: det som spelas, högtalarna och familjens spellistor, via Spotify Connect. */
export class ChMusik extends View {
  static properties = { ...View.properties, lists: { state: true }, err: { state: true }, busy: { state: true } };
  lists: SpotifyPlaylist[] | null = null;
  err = '';
  busy = '';

  static styles = [
    tokens,
    shared,
    css`
      .wrap { flex-grow: 1; display: flex; gap: 28px; min-height: 0; }
      .player { flex: 1 1 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; min-width: 0; }
      .art {
        width: min(340px, 42vh); aspect-ratio: 1; border-radius: 22px; background: var(--surface); object-fit: cover;
        display: flex; align-items: center; justify-content: center; color: var(--text3); box-shadow: 0 20px 60px rgba(0, 0, 0, 0.35);
      }
      .title { font-size: 28px; font-weight: 400; text-align: center; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .artist { font-size: 18px; color: var(--text2); text-align: center; margin-top: -10px; }
      .prog { width: min(420px, 100%); height: 4px; border-radius: 2px; background: var(--surface2); overflow: hidden; }
      .prog i { display: block; height: 100%; background: var(--text2); }
      .ctl { display: flex; align-items: center; gap: 22px; }
      .rb {
        width: 64px; height: 64px; border-radius: 32px; border: 1px solid var(--line); background: transparent; color: var(--text);
        display: flex; align-items: center; justify-content: center; cursor: pointer; font-size: 22px;
      }
      .rb.main { width: 84px; height: 84px; border-radius: 42px; background: var(--text); color: var(--bg); border: 0; font-size: 30px; }
      .vol { display: flex; align-items: center; gap: 12px; width: min(420px, 100%); color: var(--text3); font-size: 15px; }
      .vol input { flex-grow: 1; accent-color: var(--accent); height: 48px; }
      aside { width: 380px; flex-shrink: 0; display: flex; flex-direction: column; gap: 12px; min-height: 0; overflow: auto; }
      h2 { font-size: 15px; font-weight: 500; color: var(--text3); margin: 6px 0 0; text-transform: uppercase; letter-spacing: 0.04em; }
      .dev {
        min-height: 56px; display: flex; align-items: center; gap: 12px; padding: 0 16px; border-radius: 16px; background: var(--surface);
        border: 1px solid transparent; color: var(--text); font: inherit; font-size: 17px; cursor: pointer; text-align: left;
      }
      .dev[aria-pressed='true'] { border-color: var(--ok); }
      .dev[aria-pressed='true'] .ico { color: var(--ok); }
      .dev .n { flex-grow: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .lists { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 12px 10px; }
      .pl { display: flex; flex-direction: column; gap: 6px; background: transparent; border: 0; padding: 0; color: var(--text); font: inherit; font-size: 15px; text-align: left; cursor: pointer; }
      .pl img, .pl .ph { width: 100%; aspect-ratio: 1; border-radius: 14px; object-fit: cover; background: var(--surface); }
      .pl[aria-pressed='true'] img { outline: 2px solid var(--ok); outline-offset: 2px; }
      .pl span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .err { color: var(--accent-text); font-size: 15px; text-align: center; }
      .setup { margin: auto; max-width: 520px; display: flex; flex-direction: column; gap: 16px; align-items: center; text-align: center; }
      .setup p { font-size: 17px; line-height: 1.5; color: var(--text2); margin: 0; }
      .hint { font-size: 15px; color: var(--text3); line-height: 1.45; }
    `,
  ];

  updated(): void {
    if (this.state.music?.connected && this.lists === null && !this.busy) void this.loadLists();
  }

  private async loadLists() {
    this.busy = 'lists';
    try {
      this.lists = (await this.actions.musicPlaylists?.()) ?? [];
    } catch (e) {
      this.lists = [];
      this.err = (e as Error).message;
    } finally {
      this.busy = '';
    }
  }

  private async cmd(c: Parameters<NonNullable<typeof this.actions.music>>[0], arg?: string | number) {
    this.busy = c;
    this.err = (await this.actions.music?.(c, arg)) ?? '';
    this.busy = '';
  }

  render() {
    const m = this.state.music;
    if (!m?.connected)
      return html`<div class="screen">${this.header('musik')}
        <div class="setup">
          <span style="color:var(--text3)">${note}</span>
          <h1 style="font-weight:300;margin:0">Musik i hela huset</h1>
          <p>${m && !m.available ? 'Musiken fungerar på den publicerade panelen.' : 'Koppla Spotify en gång, så styr du Nest-högtalaren, tv:n och telefonerna härifrån.'}</p>
          ${m?.available !== false ? html`<a class="btn1" href="#/kopplingar?valj=spotify">Koppla Spotify</a>` : nothing}
        </div></div>`;
    const now = m.now;
    const dev = now?.device;
    const pct = now && now.durationMs ? Math.min(100, (now.progressMs / now.durationMs) * 100) : 0;
    return html`<div class="screen">
      ${this.header('musik')}
      <div class="wrap">
        <section class="player" aria-label="Spelas nu">
          ${now?.image ? html`<img class="art" src=${now.image} alt="" />` : html`<div class="art">${kindIcon('hogtalare', 64)}</div>`}
          <span class="title">${now?.track || 'Inget spelas'}</span>
          <span class="artist">${now?.track ? now.artist : dev ? dev.name : 'Välj en högtalare eller spellista'}</span>
          ${now?.track ? html`<div class="prog" aria-hidden="true"><i style="width:${pct}%"></i></div>` : nothing}
          <div class="ctl">
            <button class="rb" aria-label="Förra låten" @click=${() => this.cmd('prev')}>⏮</button>
            <button class="rb main" aria-label=${now?.playing ? 'Pausa' : 'Spela'} @click=${() => this.cmd(now?.playing ? 'pause' : 'play')}>${now?.playing ? '❚❚' : '▶'}</button>
            <button class="rb" aria-label="Nästa låt" @click=${() => this.cmd('next')}>⏭</button>
          </div>
          ${dev && dev.volume !== null
            ? html`<label class="vol"><span>Volym</span><input type="range" min="0" max="100" step="5" .value=${String(dev.volume)}
                @change=${(e: Event) => this.cmd('volume', Number((e.target as HTMLInputElement).value))} /><span>${dev.volume} %</span></label>`
            : nothing}
          ${this.err || m.error ? html`<span class="err">${this.err || m.error}</span>` : nothing}
        </section>
        <aside>
          <h2>Högtalare</h2>
          ${m.devices.length
            ? m.devices.map((d) => html`<button class="dev" aria-pressed=${d.id === dev?.id ? 'true' : 'false'} @click=${() => this.cmd('speaker', d.id)}>
                <span class="ico">${kindIcon(DEVICE_KIND[d.type] ?? 'hogtalare', 22)}</span><span class="n">${d.name}</span>${d.id === dev?.id && now?.playing ? html`<span class="muted">spelar</span>` : nothing}</button>`)
            : html`<span class="hint">Ingen högtalare syns just nu.</span>`}
          <span class="hint">Saknas en högtalare? Google Nest och tv:n syns för Spotify bara en stund efter att de använts. Spela något på den från Spotify-appen en gång, så dyker den upp här.</span>
          <h2>Spellistor</h2>
          ${this.lists === null
            ? html`<span class="hint">Hämtar …</span>`
            : this.lists.length
              ? html`<div class="lists">${this.lists.slice(0, 18).map((p) => html`<button class="pl" aria-pressed=${now?.context === p.uri ? 'true' : 'false'} @click=${() => this.cmd('playlist', p.uri)}>
                  ${p.image ? html`<img src=${p.image} alt="" loading="lazy" />` : html`<span class="ph"></span>`}<span>${p.name}</span></button>`)}</div>`
              : html`<span class="hint">Inga spellistor.</span>`}
        </aside>
      </div>
    </div>`;
  }
}
customElements.define('ch-musik', ChMusik);
