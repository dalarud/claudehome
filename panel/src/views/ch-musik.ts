import { css, html, nothing, svg } from 'lit';
import type { SpotifyDevice, SpotifyPlaylist } from '../data/spotify';
import { STATIONS, type Station } from '../data/radio';
import { kindIcon } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

// Musiken i två frågor: Var ska det låta? och Vad vill ni höra?
// Panelen är själv en högtalare (radio direkt i paddan). Spotify styr högtalarna
// i huset men kan inte spela i Safari, så Spotify väljs alltid till en högtalare.

const KIND: Record<string, string> = { Speaker: 'hogtalare', CastAudio: 'hogtalare', CastVideo: 'tv', TV: 'tv', Smartphone: 'telefon', Computer: 'dator', Tablet: 'platta' };
const KIND_TEXT: Record<string, string> = { Speaker: 'Högtalare', CastAudio: 'Nest-högtalare', CastVideo: 'Tv', TV: 'Tv', Smartphone: 'Telefon', Computer: 'Dator', Tablet: 'Surfplatta' };

const I = {
  play: svg`<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>`,
  pause: svg`<rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/>`,
  stop: svg`<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor"/>`,
  prev: svg`<path d="M18 6v12l-9-6zM6.5 6v12" stroke="currentColor" stroke-width="2" fill="currentColor" stroke-linejoin="round"/>`,
  next: svg`<path d="M6 6v12l9-6zM17.5 6v12" stroke="currentColor" stroke-width="2" fill="currentColor" stroke-linejoin="round"/>`,
  shuffle: svg`<path d="M3 7h3.5c4 0 6 10 10 10H21M3 17h3.5c1.6 0 2.8-1.6 3.8-3.6M21 7h-4.5c-1.6 0-2.8 1.6-3.8 3.6M18 4l3 3-3 3M18 14l3 3-3 3" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  airplay: svg`<path d="M6 17H4.5A1.5 1.5 0 0 1 3 15.5v-10A1.5 1.5 0 0 1 4.5 4h15A1.5 1.5 0 0 1 21 5.5v10a1.5 1.5 0 0 1-1.5 1.5H18" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M12 14l5 6H7z" fill="currentColor"/>`,
  vol: svg`<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round"/>`,
  panel: svg`<rect x="3" y="5" width="18" height="13" rx="2.5" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M9 21h6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="11.5" r="2.2" fill="currentColor"/>`,
  radio: svg`<rect x="3" y="8" width="18" height="12" rx="2.5" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M7 8l9-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="15.5" cy="14" r="2.6" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M6.5 12.5h4M6.5 15.5h4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>`,
  spotify: svg`<circle cx="12" cy="12" r="9.2" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M7.5 9.6c3.2-1 6.6-.7 9.3.9M8.2 12.6c2.6-.7 5.3-.5 7.4.8M8.9 15.4c2-.5 3.9-.3 5.5.6" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/>`,
};
const icon = (p: unknown, size = 24) => html`<svg width=${size} height=${size} viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const deviceIcon = (type: string, size = 22) =>
  type === 'Tablet' ? icon(I.panel, size) : type === 'Smartphone' ? kindIcon('person', size) : kindIcon(KIND[type] === 'tv' ? 'tv' : 'hogtalare', size);

const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

type Target = { kind: 'panel' } | { kind: 'spotify'; id: string; name: string; type: string; sleeping: boolean };

/** Musik: panelen som egen högtalare för radio, och Spotify till husets högtalare. */
export class ChMusik extends View {
  static properties = {
    ...View.properties,
    lists: { state: true },
    err: { state: true },
    busy: { state: true },
    pick: { state: true },
    tab: { state: true },
    help: { state: true },
    tick: { state: true },
  };
  lists: SpotifyPlaylist[] | null = null;
  err = '';
  busy = '';
  /** Vald högtalare; null = följ det som spelar. */
  pick: Target | null = null;
  tab: 'radio' | 'spotify' | null = null;
  help = false;
  tick = 0;
  private timer = 0;
  private airTimer = 0;

  static styles = [
    tokens,
    shared,
    css`
      .wrap { flex-grow: 1; display: grid; grid-template-columns: minmax(0, 1fr) 400px; gap: 22px; min-height: 0; }

      /* ---- Spelas nu ---- */
      .stage {
        position: relative; overflow: hidden; border-radius: 28px; background: var(--surface); min-height: 0;
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; padding: 24px 28px;
      }
      .bg { position: absolute; inset: -20%; background-size: cover; background-position: center; filter: blur(70px) saturate(1.5); opacity: 0.55; transform: scale(1.1); transition: background-image 0.6s; }
      .bg::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(20, 19, 18, 0.15), rgba(20, 19, 18, 0.65)); }
      .stage > *:not(.bg) { position: relative; }
      .where {
        position: absolute !important; top: 18px; left: 20px; right: 20px; display: flex; align-items: center; gap: 10px;
        font-size: 15px; color: var(--text2);
      }
      .where b { color: var(--text); font-weight: 500; }
      .where .src { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 999px; background: rgba(255, 255, 255, 0.08); }
      .art {
        width: min(250px, 34vh); aspect-ratio: 1; border-radius: 20px; object-fit: cover; background: var(--surface2);
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45); display: flex; align-items: center; justify-content: center; color: var(--text3);
      }
      .art.radio { background: var(--surface2); }
      .title { font-size: 28px; font-weight: 400; text-align: center; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 4px; }
      .artist { font-size: 17px; color: var(--text2); text-align: center; margin-top: -8px; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .live { display: inline-flex; align-items: center; gap: 8px; font-size: 15px; color: var(--text2); }
      .live i { width: 8px; height: 8px; border-radius: 4px; background: #e5484d; animation: pulse 1.6s infinite; }
      @keyframes pulse { 50% { opacity: 0.35; } }
      .prog { width: min(440px, 100%); display: grid; grid-template-columns: 44px 1fr 44px; align-items: center; gap: 10px; font-size: 15px; color: var(--text3); font-variant-numeric: tabular-nums; }
      .prog span:last-child { text-align: right; }
      .bar { height: 5px; border-radius: 3px; background: rgba(255, 255, 255, 0.14); overflow: hidden; }
      .bar i { display: block; height: 100%; background: var(--text); border-radius: 3px; transition: width 1s linear; }
      .ctl { display: flex; align-items: center; gap: 18px; margin-top: 4px; }
      .rb {
        width: 60px; height: 60px; border-radius: 30px; border: 0; background: transparent; color: var(--text);
        display: flex; align-items: center; justify-content: center; cursor: pointer;
      }
      .rb:active { background: rgba(255, 255, 255, 0.08); }
      .rb.on { color: var(--ok); }
      .rb:disabled { opacity: 0.3; cursor: default; }
      .rb.main { width: 84px; height: 84px; border-radius: 42px; background: var(--text); color: var(--bg); box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35); }
      .rb.main:active { transform: scale(0.96); }
      .vol { display: flex; align-items: center; gap: 12px; width: min(440px, 100%); color: var(--text2); font-size: 15px; min-height: 48px; }
      .vol input { flex-grow: 1; accent-color: var(--text); height: 48px; }
      .vol .pct { width: 48px; text-align: right; font-variant-numeric: tabular-nums; }
      .msg {
        max-width: 480px; font-size: 15px; line-height: 1.45; color: var(--text); text-align: center;
        background: rgba(0, 0, 0, 0.35); border: 1px solid var(--line); border-radius: 16px; padding: 12px 16px;
      }
      .msg a { color: var(--accent-text); }
      .empty { font-size: 17px; color: var(--text2); text-align: center; max-width: 380px; line-height: 1.5; }

      /* ---- Var och vad ---- */
      aside { display: flex; flex-direction: column; gap: 10px; min-height: 0; }
      h2 { font-size: 15px; font-weight: 500; color: var(--text3); margin: 4px 2px 0; display: flex; align-items: center; justify-content: space-between; }
      h2 button { background: none; border: 0; color: var(--text3); font: inherit; font-size: 15px; text-decoration: underline; cursor: pointer; min-height: 32px; }
      .speakers { display: flex; flex-direction: column; gap: 6px; max-height: 46%; overflow: auto; flex-shrink: 0; }
      .sp {
        min-height: 60px; display: flex; align-items: center; gap: 12px; padding: 6px 14px 6px 8px; border-radius: 16px;
        background: var(--surface); border: 1.5px solid transparent; color: var(--text); font: inherit; cursor: pointer; text-align: left; width: 100%;
      }
      .sp .ic { width: 44px; height: 44px; border-radius: 12px; background: var(--surface2); display: flex; align-items: center; justify-content: center; color: var(--text2); flex-shrink: 0; }
      .sp .t { flex-grow: 1; min-width: 0; display: flex; flex-direction: column; }
      .sp .n { font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .sp .s { font-size: 15px; color: var(--text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .sp[aria-pressed='true'] { border-color: var(--text2); background: var(--surface2); }
      .sp[aria-pressed='true'] .ic { background: var(--text); color: var(--bg); }
      .sp.sleep .n { color: var(--text2); }
      .sp .wake { font-size: 15px; color: var(--text3); }
      .eq { display: inline-flex; align-items: flex-end; gap: 2px; height: 16px; }
      .eq i { width: 3px; background: var(--ok); border-radius: 1px; animation: eq 0.9s ease-in-out infinite; }
      .eq i:nth-child(2) { animation-delay: -0.3s; }
      .eq i:nth-child(3) { animation-delay: -0.6s; }
      @keyframes eq { 0%, 100% { height: 4px; } 50% { height: 16px; } }
      .helpbox { background: var(--surface); border-radius: 16px; padding: 12px 16px; font-size: 15px; line-height: 1.5; color: var(--text2); }
      .helpbox ol { margin: 6px 0 0; padding-left: 20px; }
      .seg { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; background: var(--surface); border-radius: 14px; padding: 4px; flex-shrink: 0; }
      .seg button {
        min-height: 48px; border-radius: 11px; border: 0; background: transparent; color: var(--text2); font: inherit; font-size: 16px; cursor: pointer;
        display: flex; align-items: center; justify-content: center; gap: 8px;
      }
      .seg button[aria-pressed='true'] { background: var(--surface2); color: var(--text); }
      .what { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 8px; padding-bottom: 6px; }
      .st {
        display: flex; align-items: center; gap: 12px; min-height: 64px; padding: 8px 12px 8px 8px; border-radius: 16px; background: var(--surface);
        border: 1.5px solid transparent; color: var(--text); font: inherit; cursor: pointer; text-align: left; width: 100%;
      }
      .st img { width: 48px; height: 48px; border-radius: 10px; object-fit: cover; flex-shrink: 0; }
      .st .t { flex-grow: 1; min-width: 0; display: flex; flex-direction: column; }
      .st .n { font-size: 17px; }
      .st .s { font-size: 15px; color: var(--text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .st[aria-pressed='true'] { border-color: var(--text2); }
      .lists { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 14px 10px; }
      .pl { display: flex; flex-direction: column; gap: 6px; background: transparent; border: 0; padding: 0; color: var(--text); font: inherit; font-size: 15px; text-align: left; cursor: pointer; }
      .pl img, .pl .ph { width: 100%; aspect-ratio: 1; border-radius: 14px; object-fit: cover; background: var(--surface); }
      .pl[aria-pressed='true'] img { outline: 2px solid var(--text); outline-offset: 2px; }
      .pl span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .note { font-size: 15px; color: var(--text2); line-height: 1.5; background: var(--surface); border-radius: 16px; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
    `,
  ];

  connectedCallback(): void {
    super.connectedCallback();
    // Förloppet räknas fram varje sekund mellan hämtningarna.
    this.timer = window.setInterval(() => {
      if (this.state?.music?.now?.playing) this.tick++;
    }, 1000);
    this.actions?.radioOnAir?.();
    this.airTimer = window.setInterval(() => this.actions?.radioOnAir?.(), 60_000);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.timer);
    window.clearInterval(this.airTimer);
  }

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

  private async cmd(c: Parameters<NonNullable<typeof this.actions.music>>[0], arg?: string | number, device?: string) {
    this.busy = c;
    this.err = (await this.actions.music?.(c, arg, device)) ?? '';
    this.busy = '';
  }

  /** Vad ska styras? Det valda, annars det som låter, annars panelen. */
  private target(): Target {
    if (this.pick) return this.pick;
    const r = this.state.radio;
    const now = this.state.music?.now;
    if (r?.playing || r?.loading) return { kind: 'panel' };
    if (now?.device) return { kind: 'spotify', id: now.device.id, name: now.device.name, type: now.device.type, sleeping: false };
    return { kind: 'panel' };
  }

  private choosePanel() {
    this.pick = { kind: 'panel' };
    this.tab = 'radio';
    this.err = '';
  }

  private chooseSpeaker(d: SpotifyDevice, sleeping: boolean) {
    this.pick = { kind: 'spotify', id: d.id, name: d.name, type: d.type, sleeping };
    this.tab = 'spotify';
    this.err = '';
    const now = this.state.music?.now;
    // Spelar Spotify redan någon annanstans flyttas musiken hit direkt.
    if (now?.playing && now.device?.id !== d.id) void this.cmd('speaker', d.id);
  }

  private playStation(s: Station) {
    this.pick = { kind: 'panel' };
    this.err = '';
    const r = this.state.radio;
    if (r?.station?.id === s.id && (r.playing || r.loading)) this.actions.radioStop?.();
    else this.actions.radioPlay?.(s.id);
  }

  private playList(p: SpotifyPlaylist) {
    const t = this.target();
    if (t.kind === 'panel') return;
    void this.cmd('playlist', p.uri, t.id);
  }

  private toggle() {
    const t = this.target();
    const r = this.state.radio;
    if (t.kind === 'panel') {
      if (r?.playing || r?.loading) this.actions.radioStop?.();
      else if (r?.station) this.actions.radioPlay?.(r.station.id);
      else this.actions.radioPlay?.(STATIONS[0].id);
      return;
    }
    const now = this.state.music?.now;
    const here = now?.device?.id === t.id;
    void this.cmd(here && now?.playing ? 'pause' : 'play', undefined, t.id);
  }

  // ---------------------------------------------------------------- rendering

  private stage(t: Target) {
    const m = this.state.music;
    const r = this.state.radio;
    const err = this.err || (t.kind === 'spotify' ? m?.error : r?.error) || '';
    if (t.kind === 'panel') {
      const st = r?.station ?? null;
      const on = st ? r?.onAir[st.id] : undefined;
      const playing = !!(r?.playing || r?.loading);
      return html`<section class="stage" aria-label="Spelas nu">
        ${st ? html`<div class="bg" style="background-image:url('${st.image}')"></div>` : nothing}
        <div class="where">${icon(I.panel, 20)}<span>${playing ? 'Spelar i' : 'Vald:'} <b>den här panelen</b></span>
          ${st ? html`<span class="src">${icon(I.radio, 16)} Sveriges Radio</span>` : nothing}</div>
        ${st
          ? html`<img class="art" src=${st.image} alt="" />
              <span class="title">${on?.song || st.name}</span>
              <span class="artist">${on?.song ? `${st.name}${on.program ? ` · ${on.program}` : ''}` : on?.program || st.tagline}</span>
              <span class="live">${playing ? html`<i></i>${r?.loading && !r?.playing ? 'Ansluter …' : 'Direkt'}` : 'Pausad'}</span>`
          : html`<div class="art radio">${icon(I.radio, 72)}</div>
              <span class="title">Panelen är en egen högtalare</span>
              <span class="empty">Välj en radiokanal till höger, så spelar den här i paddan. Spotify väljer du till en högtalare i huset.</span>`}
        <div class="ctl">
          <button class="rb main" aria-label=${playing ? 'Stoppa' : 'Spela'} @click=${() => this.toggle()}>${icon(playing ? I.stop : I.play, 34)}</button>
          ${r?.airplay ? html`<button class="rb" aria-label="Skicka till AirPlay, till exempel tv:n" @click=${() => this.actions.radioAirplay?.()}>${icon(I.airplay, 26)}</button>` : nothing}
        </div>
        ${r?.volumeFixed
          ? html`<span class="live">${icon(I.vol, 18)} Volymen ställer du med knapparna på paddan.</span>`
          : html`<label class="vol">${icon(I.vol, 20)}<input type="range" min="0" max="100" step="5" .value=${String(r?.volume ?? 70)}
              @input=${(e: Event) => this.actions.radioVolume?.(Number((e.target as HTMLInputElement).value))} /><span class="pct">${r?.volume ?? 70} %</span></label>`}
        ${err ? html`<div class="msg">${err}</div>` : nothing}
      </section>`;
    }

    const now = m?.now;
    const here = !!now && now.device?.id === t.id;
    const playing = here && !!now?.playing;
    const pos = here && now ? Math.min(now.durationMs, now.progressMs + (now.playing ? Date.now() - (m?.fetchedAt ?? Date.now()) : 0)) : 0;
    void this.tick;
    const vol = here ? now?.device?.volume ?? null : null;
    return html`<section class="stage" aria-label="Spelas nu">
      ${here && now?.image ? html`<div class="bg" style="background-image:url('${now.image}')"></div>` : nothing}
      <div class="where">${deviceIcon(t.type, 20)}<span>${here && playing ? 'Spelar i' : 'Vald'} <b>${t.name}</b></span>
        <span class="src">${icon(I.spotify, 16)} Spotify</span></div>
      ${here && now?.track
        ? html`${now.image ? html`<img class="art" src=${now.image} alt="" />` : html`<div class="art">${icon(I.spotify, 72)}</div>`}
            <span class="title">${now.track}</span>
            <span class="artist">${now.artist}</span>
            ${now.durationMs
              ? html`<div class="prog" aria-hidden="true"><span>${mmss(pos)}</span><div class="bar"><i style="width:${(pos / now.durationMs) * 100}%"></i></div><span>${mmss(now.durationMs)}</span></div>`
              : nothing}`
        : html`<div class="art">${deviceIcon(t.type, 72)}</div>
            <span class="title">${t.name}</span>
            <span class="empty">${t.sleeping ? 'Spotify ser inte högtalaren just nu. Välj en spellista eller tryck på spela, så försöker panelen väcka den.' : 'Välj en spellista till höger, eller tryck på spela för att fortsätta där ni var.'}</span>`}
      <div class="ctl">
        <button class="rb" aria-label="Förra låten" ?disabled=${!here} @click=${() => this.cmd('prev')}>${icon(I.prev, 28)}</button>
        <button class="rb main" aria-label=${playing ? 'Pausa' : 'Spela'} ?disabled=${this.busy === 'play' || this.busy === 'pause'} @click=${() => this.toggle()}>${icon(playing ? I.pause : I.play, 34)}</button>
        <button class="rb" aria-label="Nästa låt" ?disabled=${!here} @click=${() => this.cmd('next')}>${icon(I.next, 28)}</button>
      </div>
      ${vol !== null
        ? html`<label class="vol">${icon(I.vol, 20)}<input type="range" min="0" max="100" step="5" .value=${String(vol)}
            @change=${(e: Event) => this.cmd('volume', Number((e.target as HTMLInputElement).value))} /><span class="pct">${vol} %</span></label>`
        : nothing}
      ${err ? html`<div class="msg">${err} <a href="spotify://">Öppna Spotify</a></div>` : nothing}
    </section>`;
  }

  private speakers(t: Target) {
    const m = this.state.music;
    const r = this.state.radio;
    const now = m?.now;
    const eq = html`<span class="eq" aria-label="spelar"><i></i><i></i><i></i></span>`;
    const panelOn = !!r?.playing;
    const row = (d: SpotifyDevice, sleeping: boolean) => {
      const on = !sleeping && now?.playing && now.device?.id === d.id;
      return html`<button class="sp ${sleeping ? 'sleep' : ''}" aria-pressed=${t.kind === 'spotify' && t.id === d.id ? 'true' : 'false'} @click=${() => this.chooseSpeaker(d, sleeping)}>
        <span class="ic">${deviceIcon(d.type)}</span>
        <span class="t"><span class="n">${d.name}</span><span class="s">${on ? `Spotify · ${now?.track}` : sleeping ? 'Sover · tryck så försöker vi väcka den' : `${KIND_TEXT[d.type] ?? 'Högtalare'} · redo för Spotify`}</span></span>
        ${on ? eq : nothing}</button>`;
    };
    return html`<h2>Var ska det låta?${m?.connected ? html`<button @click=${() => (this.help = !this.help)}>${this.help ? 'Stäng' : 'Saknas en högtalare?'}</button>` : nothing}</h2>
      ${this.help
        ? html`<div class="helpbox">Spotify visar bara högtalare som använts nyss. Nest-högtalare och tv somnar efter en stund. Väck en gång så går den att styra härifrån:
            <ol><li>Säg <b>”Hey Google, spela Spotify”</b> till högtalaren, eller</li><li>öppna Spotify i telefonen › <b>Enheter</b> › välj högtalaren.</li></ol>
            Vill ni spela i flera rum samtidigt: gör en högtalargrupp i Google Home, så syns gruppen här som en högtalare.</div>`
        : nothing}
      <div class="speakers">
        <button class="sp" aria-pressed=${t.kind === 'panel' ? 'true' : 'false'} @click=${() => this.choosePanel()}>
          <span class="ic">${icon(I.panel, 22)}</span>
          <span class="t"><span class="n">Den här panelen</span><span class="s">${panelOn && r?.station ? `Radio · ${r.station.name}` : 'Radio direkt i paddan'}</span></span>
          ${panelOn ? eq : nothing}</button>
        ${m?.connected ? m.devices.map((d) => row(d, false)) : nothing}
        ${m?.connected ? (m.sleeping ?? []).map((d) => row(d, true)) : nothing}
      </div>`;
  }

  private what(t: Target) {
    const m = this.state.music;
    const r = this.state.radio;
    const tab = this.tab ?? (t.kind === 'panel' ? 'radio' : 'spotify');
    const radio = html`${t.kind === 'spotify' ? html`<div class="note">Radion spelar i den här panelen. Väljer du en kanal flyttas ljudet hit, och Spotify pausas.</div>` : nothing}
      ${STATIONS.map((s) => {
        const on = r?.onAir[s.id];
        const active = r?.station?.id === s.id && (r?.playing || r?.loading);
        return html`<button class="st" aria-pressed=${active ? 'true' : 'false'} @click=${() => this.playStation(s)}>
          <img src=${s.image} alt="" loading="lazy" />
          <span class="t"><span class="n">${s.name}</span><span class="s">${on?.song || on?.program || s.tagline}</span></span>
          ${active ? html`<span class="eq" aria-label="spelar"><i></i><i></i><i></i></span>` : nothing}</button>`;
      })}`;
    let spotify: unknown;
    if (!m?.connected)
      spotify = html`<div class="note">${m && !m.available ? 'Spotify fungerar på den publicerade panelen.' : 'Koppla Spotify en gång, så styr ni Nest-högtalaren, tv:n och telefonerna härifrån.'}
        ${m?.available !== false ? html`<a class="btn1" href="#/kopplingar?valj=spotify">Koppla Spotify</a>` : nothing}</div>`;
    else if (t.kind === 'panel')
      spotify = html`<div class="note">Spotify kan inte spela i paddans webbläsare. Välj en högtalare ovan, så spelar listan där.
        ${m.devices[0] ? html`<button class="btn2" @click=${() => this.chooseSpeaker(m.devices[0], false)}>Spela i ${m.devices[0].name}</button>` : nothing}</div>`;
    else
      spotify =
        this.lists === null
          ? html`<span class="empty">Hämtar spellistor …</span>`
          : this.lists.length
            ? html`<div class="lists">${this.lists.slice(0, 30).map((p) => html`<button class="pl" aria-pressed=${m.now?.context === p.uri ? 'true' : 'false'} ?disabled=${this.busy === 'playlist'} @click=${() => this.playList(p)}>
                ${p.image ? html`<img src=${p.image} alt="" loading="lazy" />` : html`<span class="ph"></span>`}<span>${p.name}</span></button>`)}</div>`
            : html`<span class="empty">Inga spellistor i Spotify-kontot.</span>`;
    return html`<h2>Vad vill ni höra?</h2>
      <div class="seg" role="tablist">
        <button role="tab" aria-pressed=${tab === 'radio' ? 'true' : 'false'} @click=${() => (this.tab = 'radio')}>${icon(I.radio, 20)} Radio</button>
        <button role="tab" aria-pressed=${tab === 'spotify' ? 'true' : 'false'} @click=${() => (this.tab = 'spotify')}>${icon(I.spotify, 20)} Spotify</button>
      </div>
      <div class="what">${tab === 'radio' ? radio : spotify}</div>`;
  }

  render() {
    const t = this.target();
    return html`<div class="screen">
      ${this.header('musik')}
      <div class="wrap">
        ${this.stage(t)}
        <aside>${this.speakers(t)}${this.what(t)}</aside>
      </div>
    </div>`;
  }
}
customElements.define('ch-musik', ChMusik);
