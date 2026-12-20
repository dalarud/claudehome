import { css, html, nothing, svg, type TemplateResult } from 'lit';
import type {
  SpotifyAlbum, SpotifyArtist, SpotifyClient, SpotifyCollection, SpotifyDevice, SpotifyPlaylist, SpotifySearch, SpotifyTrack,
} from '../data/spotify';
import { STATIONS, type Station } from '../data/radio';
import { kindIcon } from '../icons';
import { shared, tokens } from '../styles';
import { View } from './base';

// Musiken: till vänster vad ni vill höra (Radio, Bibliotek, Utforska), till höger
// spelaren med det som låter, var det låter och EN volym för det som spelar.
// Panelen är själv en högtalare för radio. Spotify kan inte spela i Safari, så
// Spotify spelar alltid i en högtalare: telefoner, Nest, tv:n (väcks via SmartThings).

const KIND: Record<string, string> = { Speaker: 'hogtalare', CastAudio: 'hogtalare', CastVideo: 'tv', TV: 'tv', Smartphone: 'telefon', Computer: 'dator', Tablet: 'platta' };
const KIND_TEXT: Record<string, string> = { Speaker: 'Högtalare', CastAudio: 'Nest-högtalare', CastVideo: 'Tv', TV: 'Tv', Smartphone: 'Telefon', Computer: 'Dator', Tablet: 'Surfplatta' };

const I = {
  play: svg`<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>`,
  pause: svg`<rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/>`,
  stop: svg`<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor"/>`,
  prev: svg`<path d="M18 6v12l-9-6zM6.5 6v12" stroke="currentColor" stroke-width="2" fill="currentColor" stroke-linejoin="round"/>`,
  next: svg`<path d="M6 6v12l9-6zM17.5 6v12" stroke="currentColor" stroke-width="2" fill="currentColor" stroke-linejoin="round"/>`,
  airplay: svg`<path d="M6 17H4.5A1.5 1.5 0 0 1 3 15.5v-10A1.5 1.5 0 0 1 4.5 4h15A1.5 1.5 0 0 1 21 5.5v10a1.5 1.5 0 0 1-1.5 1.5H18" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M12 14l5 6H7z" fill="currentColor"/>`,
  vol: svg`<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round"/>`,
  volLow: svg`<path d="M5 9.5h3.5L13 5.5v13l-4.5-4H5z" fill="currentColor"/>`,
  panel: svg`<rect x="3" y="5" width="18" height="13" rx="2.5" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M9 21h6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="11.5" r="2.2" fill="currentColor"/>`,
  radio: svg`<rect x="3" y="8" width="18" height="12" rx="2.5" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M7 8l9-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="15.5" cy="14" r="2.6" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M6.5 12.5h4M6.5 15.5h4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>`,
  spotify: svg`<circle cx="12" cy="12" r="9.2" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M7.5 9.6c3.2-1 6.6-.7 9.3.9M8.2 12.6c2.6-.7 5.3-.5 7.4.8M8.9 15.4c2-.5 3.9-.3 5.5.6" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/>`,
  heart: svg`<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linejoin="round"/>`,
  heartOn: svg`<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z" fill="currentColor"/>`,
  plus: svg`<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  queue: svg`<path d="M4 7h11M4 12h11M4 17h7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M17 14v6M14 17h6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
  search: svg`<circle cx="10.5" cy="10.5" r="6" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M15 15l5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
  back: svg`<path d="M15 5l-7 7 7 7" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  swap: svg`<path d="M7 7h11l-3-3M17 17H6l3 3" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  library: svg`<path d="M5 4v16M9.5 4v16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M14 4.5l5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
  compass: svg`<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M15.5 8.5l-2 5-5 2 2-5z" fill="currentColor"/>`,
};
const icon = (p: unknown, size = 24) => html`<svg width=${size} height=${size} viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const deviceIcon = (type: string, size = 22) =>
  type === 'Tablet' ? icon(I.panel, size) : type === 'Smartphone' ? kindIcon('person', size) : kindIcon(KIND[type] === 'tv' ? 'tv' : 'hogtalare', size);

const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Stämningar att utforska: söker spellistor, eftersom Spotifys kategorier är stängda för egna appar. */
export const MOODS = ['Lugnt', 'Middag', 'Barnmusik', 'Julmusik', 'Fest', 'Träning', 'Fokus', 'Svenska klassiker', 'Morgon', 'Sova'];

type Target = { kind: 'panel' } | { kind: 'spotify'; id: string; name: string; type: string; sleeping: boolean; volume: number | null; supportsVolume: boolean };
type Tab = 'radio' | 'bibliotek' | 'utforska';
type Page = { kind: 'collection'; title: string; load: () => Promise<SpotifyCollection & { albums?: SpotifyAlbum[] }> };
type Sheet = '' | 'speakers' | 'add';

/** Enkel minnescache så att flikarna inte hämtar om allt varje gång. */
const cache = new Map<string, { at: number; v: unknown }>();
async function cached<T>(key: string, ms: number, f: () => Promise<T>): Promise<T> {
  const c = cache.get(key);
  if (c && Date.now() - c.at < ms) return c.v as T;
  const v = await f();
  cache.set(key, { at: Date.now(), v });
  return v;
}
export function clearMusicCache() {
  cache.clear();
}

/** Musik: spelaren med en gemensam volym, radio i panelen och Spotify i husets högtalare. */
export class ChMusik extends View {
  static properties = {
    ...View.properties,
    err: { state: true }, busy: { state: true }, pick: { state: true }, tab: { state: true }, tick: { state: true },
    sheet: { state: true }, stack: { state: true }, coll: { state: true }, q: { state: true }, results: { state: true },
    lib: { state: true }, explore: { state: true }, saved: { state: true }, addUri: { state: true }, newName: { state: true },
    volDrag: { state: true }, toast: { state: true },
  };
  err = '';
  busy = '';
  /** Vald högtalare; null = följ det som spelar. */
  pick: Target | null = null;
  tab: Tab | null = null;
  tick = 0;
  sheet: Sheet = '';
  /** Sidor ovanpå fliken (artist, album, lista). */
  stack: Page[] = [];
  coll: (SpotifyCollection & { albums?: SpotifyAlbum[] }) | null | 'loading' | { error: string } = null;
  q = '';
  results: SpotifySearch | null | 'loading' = null;
  lib: { lists: SpotifyPlaylist[]; recent: SpotifyTrack[]; me: string } | null | 'loading' = null;
  explore: { artists: SpotifyArtist[]; fresh: SpotifyAlbum[] } | null | 'loading' = null;
  saved: Record<string, boolean> = {};
  /** Låten som ska läggas i en spellista. */
  addUri = '';
  newName = '';
  /** Volym medan reglaget dras (Spotify får värdet när man släpper). */
  volDrag: number | null = null;
  toast = '';
  private timer = 0;
  private airTimer = 0;
  private toastTimer = 0;
  private lastNowUri = '';

  static styles = [
    tokens,
    shared,
    css`
      :host { position: relative; display: block; }
      .wrap { flex-grow: 1; display: grid; grid-template-columns: minmax(0, 1fr) 380px; gap: 22px; min-height: 0; }

      /* ---- Vänster: vad ni vill höra ---- */
      .browse { display: flex; flex-direction: column; gap: 12px; min-height: 0; min-width: 0; }
      .tabs { display: flex; gap: 6px; align-items: center; flex-shrink: 0; }
      .tabs button {
        min-height: 48px; padding: 0 18px; border-radius: 24px; border: 1px solid var(--line); background: transparent; color: var(--text2);
        font: inherit; font-size: 16px; display: inline-flex; align-items: center; gap: 8px; cursor: pointer;
      }
      .tabs button[aria-pressed='true'] { background: var(--text); color: var(--bg); border-color: var(--text); }
      .tabs .back { padding: 0 14px 0 10px; color: var(--text); }
      .scroll { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 18px; padding: 2px 2px 16px; }
      h3 { font-size: 15px; font-weight: 500; color: var(--text3); margin: 0; display: flex; justify-content: space-between; align-items: center; }
      h3 button { background: none; border: 0; color: var(--text2); font: inherit; font-size: 15px; cursor: pointer; min-height: 40px; display: inline-flex; align-items: center; gap: 6px; }
      .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 16px 14px; }
      .card { display: flex; flex-direction: column; gap: 6px; background: transparent; border: 0; padding: 0; color: var(--text); font: inherit; font-size: 15px; text-align: left; cursor: pointer; min-width: 0; }
      .card img, .card .ph { width: 100%; aspect-ratio: 1; border-radius: 14px; object-fit: cover; background: var(--surface); display: flex; align-items: center; justify-content: center; color: var(--text3); }
      .card.round img, .card.round .ph { border-radius: 50%; }
      .card.round { text-align: center; }
      .card .n { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 16px; }
      .card .s { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text3); }
      .card[aria-pressed='true'] img { outline: 2px solid var(--text); outline-offset: 2px; }
      .scroll > * { flex-shrink: 0; }
      .hrow { display: flex; gap: 14px; overflow-x: auto; padding-bottom: 4px; }
      .hrow .card { width: 140px; flex-shrink: 0; }
      .stations { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
      .st {
        display: flex; align-items: center; gap: 14px; min-height: 84px; padding: 10px 14px 10px 10px; border-radius: 18px; background: var(--surface);
        border: 1.5px solid transparent; color: var(--text); font: inherit; cursor: pointer; text-align: left; width: 100%;
      }
      .st img { width: 64px; height: 64px; border-radius: 12px; object-fit: cover; flex-shrink: 0; }
      .st .t { flex-grow: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .st .n { font-size: 18px; }
      .st .s { font-size: 15px; color: var(--text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .st[aria-pressed='true'] { border-color: var(--text2); background: var(--surface2); }
      .liked { display: flex; align-items: center; gap: 16px; min-height: 84px; padding: 10px 18px 10px 10px; border-radius: 18px; border: 0; background: var(--surface); color: var(--text); font: inherit; cursor: pointer; text-align: left; }
      .liked .ic { width: 64px; height: 64px; border-radius: 12px; background: linear-gradient(135deg, #5b4bd6, #8fb4e8); display: flex; align-items: center; justify-content: center; color: #fff; flex-shrink: 0; }
      .liked .n { font-size: 18px; }
      .liked .s { font-size: 15px; color: var(--text3); }
      .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
      .searchbox { display: flex; align-items: center; gap: 10px; min-height: 56px; padding: 0 16px; border-radius: 28px; background: var(--surface); border: 1px solid var(--line); flex-shrink: 0; color: var(--text3); }
      .searchbox input { flex-grow: 1; min-width: 0; height: 54px; border: 0; background: transparent; color: var(--text); font: inherit; font-size: 18px; outline: none; }
      .searchbox button { background: none; border: 0; color: var(--text2); font: inherit; font-size: 15px; min-height: 44px; cursor: pointer; }
      .chips { display: flex; flex-wrap: wrap; gap: 8px; }
      .chips button { min-height: 48px; padding: 0 18px; border-radius: 24px; border: 0; background: var(--surface); color: var(--text); font: inherit; font-size: 16px; cursor: pointer; }
      .tracks { display: flex; flex-direction: column; }
      .tr { display: grid; grid-template-columns: 48px minmax(0, 1fr) auto 48px 48px; align-items: center; gap: 12px; min-height: 60px; border-radius: 12px; padding: 0 4px 0 6px; }
      .tr.now { background: var(--surface2); }
      .tr .main { display: contents; }
      .tr .hit { grid-column: 1 / 3; display: grid; grid-template-columns: 48px minmax(0, 1fr); gap: 12px; align-items: center; min-height: 60px; background: none; border: 0; padding: 0; color: var(--text); font: inherit; text-align: left; cursor: pointer; }
      .tr img, .tr .ph { width: 48px; height: 48px; border-radius: 8px; object-fit: cover; background: var(--surface); }
      .tr .t { min-width: 0; display: flex; flex-direction: column; }
      .tr .n { font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .tr .s { font-size: 15px; color: var(--text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .tr .d { font-size: 15px; color: var(--text3); font-variant-numeric: tabular-nums; }
      .ib { width: 48px; height: 48px; border-radius: 24px; border: 0; background: transparent; color: var(--text2); display: flex; align-items: center; justify-content: center; cursor: pointer; }
      .ib:active { background: rgba(255, 255, 255, 0.08); }
      .ib.on { color: var(--accent-text); }
      .head { display: flex; gap: 20px; align-items: flex-end; }
      .head img, .head .ph { width: 150px; height: 150px; border-radius: 16px; object-fit: cover; background: var(--surface); flex-shrink: 0; display: flex; align-items: center; justify-content: center; color: var(--text3); }
      .head.round img { border-radius: 50%; }
      .head .t { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
      .head h1 { margin: 0; font-size: 30px; font-weight: 400; line-height: 1.15; }
      .head .s { color: var(--text2); font-size: 16px; }
      .head .acts { display: flex; gap: 10px; margin-top: 6px; }
      .empty { font-size: 17px; color: var(--text2); line-height: 1.5; }
      .note { font-size: 15px; color: var(--text2); line-height: 1.5; background: var(--surface); border-radius: 16px; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }

      /* ---- Höger: spelaren ---- */
      .player {
        position: relative; overflow: hidden; border-radius: 28px; background: var(--surface); min-height: 0;
        display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 16px 22px 20px;
      }
      .bg { position: absolute; inset: -20%; background-size: cover; background-position: center; filter: blur(70px) saturate(1.5); opacity: 0.5; transform: scale(1.1); }
      .bg::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(20, 19, 18, 0.2), rgba(20, 19, 18, 0.7)); }
      .player > *:not(.bg) { position: relative; }
      .where {
        align-self: stretch; min-height: 52px; display: flex; align-items: center; gap: 10px; padding: 0 8px 0 14px; border-radius: 26px;
        background: rgba(255, 255, 255, 0.08); border: 0; color: var(--text); font: inherit; font-size: 15px; cursor: pointer; text-align: left;
      }
      .where .t { flex-grow: 1; min-width: 0; display: flex; flex-direction: column; }
      .where .k { color: var(--text3); font-size: 13px; }
      .where b { font-weight: 500; font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .where .chg { display: inline-flex; align-items: center; gap: 6px; padding: 8px 12px; border-radius: 18px; background: rgba(255, 255, 255, 0.1); color: var(--text2); }
      .art {
        width: min(230px, 30vh); aspect-ratio: 1; border-radius: 18px; object-fit: cover; background: var(--surface2); margin-top: 4px;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45); display: flex; align-items: center; justify-content: center; color: var(--text3); flex-shrink: 1; min-height: 120px;
      }
      .title { font-size: 24px; font-weight: 400; text-align: center; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .artist { font-size: 16px; color: var(--text2); text-align: center; margin-top: -8px; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .live { display: inline-flex; align-items: center; gap: 8px; font-size: 15px; color: var(--text2); }
      .live i { width: 8px; height: 8px; border-radius: 4px; background: #e5484d; animation: pulse 1.6s infinite; }
      @keyframes pulse { 50% { opacity: 0.35; } }
      .prog { width: 100%; display: grid; grid-template-columns: 40px 1fr 40px; align-items: center; gap: 8px; font-size: 13px; color: var(--text3); font-variant-numeric: tabular-nums; }
      .prog span:last-child { text-align: right; }
      .bar { height: 4px; border-radius: 2px; background: rgba(255, 255, 255, 0.14); overflow: hidden; }
      .bar i { display: block; height: 100%; background: var(--text); border-radius: 2px; transition: width 1s linear; }
      .ctl { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; }
      .rb { width: 56px; height: 56px; border-radius: 28px; border: 0; background: transparent; color: var(--text); display: flex; align-items: center; justify-content: center; cursor: pointer; }
      .rb:active { background: rgba(255, 255, 255, 0.08); }
      .rb:disabled { opacity: 0.3; cursor: default; }
      .rb.on { color: var(--accent-text); }
      .rb.main { width: 76px; height: 76px; border-radius: 38px; background: var(--text); color: var(--bg); box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35); }
      .vol { display: flex; align-items: center; gap: 10px; width: 100%; color: var(--text2); font-size: 15px; min-height: 48px; margin-top: auto; }
      .vol input { flex-grow: 1; accent-color: var(--text); height: 48px; min-width: 0; }
      .vol .pct { width: 44px; text-align: right; font-variant-numeric: tabular-nums; }
      .vol.off { color: var(--text3); font-size: 15px; justify-content: center; text-align: center; }
      .msg { font-size: 15px; line-height: 1.45; color: var(--text); text-align: center; background: rgba(0, 0, 0, 0.35); border: 1px solid var(--line); border-radius: 16px; padding: 10px 14px; }
      .msg a, .msg button { color: var(--accent-text); background: none; border: 0; font: inherit; text-decoration: underline; cursor: pointer; padding: 0; }
      .eq { display: inline-flex; align-items: flex-end; gap: 2px; height: 16px; }
      .eq i { width: 3px; background: var(--ok); border-radius: 1px; animation: eq 0.9s ease-in-out infinite; }
      .eq i:nth-child(2) { animation-delay: -0.3s; }
      .eq i:nth-child(3) { animation-delay: -0.6s; }
      @keyframes eq { 0%, 100% { height: 4px; } 50% { height: 16px; } }

      /* ---- Ark ---- */
      .scrim { position: absolute; inset: 0; background: rgba(20, 19, 18, 0.8); display: flex; align-items: center; justify-content: center; z-index: 10; }
      .sheet { width: 600px; max-height: 90%; overflow: auto; background: var(--surface); border-radius: 26px; padding: 24px 26px; display: flex; flex-direction: column; gap: 10px; }
      .sheet h1 { font-size: 26px; font-weight: 400; margin: 0 0 4px; }
      .sp {
        min-height: 64px; display: flex; align-items: center; gap: 12px; padding: 6px 14px 6px 8px; border-radius: 16px;
        background: var(--surface2); border: 1.5px solid transparent; color: var(--text); font: inherit; cursor: pointer; text-align: left; width: 100%;
      }
      .sp .ic { width: 48px; height: 48px; border-radius: 12px; background: var(--bg); display: flex; align-items: center; justify-content: center; color: var(--text2); flex-shrink: 0; }
      .sp .t { flex-grow: 1; min-width: 0; display: flex; flex-direction: column; }
      .sp .n { font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .sp .s { font-size: 15px; color: var(--text3); }
      .sp[aria-pressed='true'] { border-color: var(--text2); }
      .sp[aria-pressed='true'] .ic { background: var(--text); color: var(--bg); }
      .sp.sleep .n { color: var(--text2); }
      .help { font-size: 15px; line-height: 1.5; color: var(--text2); }
      .help ol { margin: 4px 0 0; padding-left: 20px; }
      .newpl { display: flex; gap: 10px; }
      .newpl input { flex-grow: 1; min-width: 0; min-height: 52px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface2); color: var(--text); font: inherit; font-size: 18px; padding: 0 14px; outline: none; }
      .toast { position: absolute; left: 50%; bottom: 24px; transform: translateX(-50%); background: var(--text); color: var(--bg); padding: 12px 20px; border-radius: 22px; font-size: 16px; z-index: 20; box-shadow: 0 10px 30px rgba(0,0,0,.4); }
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
    window.clearTimeout(this.toastTimer);
  }

  private get api(): SpotifyClient | undefined {
    return this.actions?.spotifyApi?.();
  }

  updated(): void {
    const m = this.state.music;
    const tab = this.curTab();
    if (m?.connected && this.api) {
      if (tab === 'bibliotek' && this.lib === null) void this.loadLib();
      if (tab === 'utforska' && this.explore === null) void this.loadExplore();
      // Hjärtat för låten som spelas.
      const uri = m.now?.uri ?? '';
      if (uri && uri !== this.lastNowUri) {
        this.lastNowUri = uri;
        void this.checkSaved([uri]);
      }
    }
  }

  private curTab(): Tab {
    if (this.tab) return this.tab;
    const r = this.state.radio;
    if (r?.playing || r?.loading || !this.state.music?.connected) return 'radio';
    return 'bibliotek';
  }

  private say(msg: string) {
    this.toast = msg;
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (this.toast = ''), 2600);
  }

  // ---------------------------------------------------------------- data

  private async loadLib() {
    const api = this.api!;
    this.lib = 'loading';
    try {
      const [lists, recent, me] = await Promise.all([
        cached('lists', 120_000, () => api.playlists()),
        cached('recent', 60_000, () => api.recent(20)).catch(() => [] as SpotifyTrack[]),
        cached('me', 3600_000, () => api.me()).catch(() => ({ id: '', name: '' })),
      ]);
      this.lib = { lists, recent, me: me.id };
    } catch (e) {
      this.lib = { lists: [], recent: [], me: '' };
      this.err = (e as Error).message;
    }
  }

  private async loadExplore() {
    const api = this.api!;
    this.explore = 'loading';
    try {
      const artists = await cached('top', 3600_000, () => api.topArtists(12)).catch(() => [] as SpotifyArtist[]);
      const fresh = await cached('fresh', 3600_000, () => api.newFromFavorites(artists)).catch(() => [] as SpotifyAlbum[]);
      this.explore = { artists, fresh };
    } catch {
      this.explore = { artists: [], fresh: [] };
    }
  }

  private async search(q: string) {
    this.q = q;
    this.stack = [];
    if (!q.trim()) {
      this.results = null;
      return;
    }
    this.results = 'loading';
    try {
      this.results = await cached('s:' + q.trim().toLowerCase(), 300_000, () => this.api!.search(q.trim()));
      void this.checkSaved(this.results.tracks.map((t) => t.uri));
    } catch (e) {
      this.results = null;
      this.err = (e as Error).message;
    }
  }

  private async mood(m: string) {
    this.q = m;
    this.stack = [];
    this.results = 'loading';
    try {
      const r = await cached('m:' + m, 600_000, () => this.api!.search(m, ['playlist', 'track']));
      this.results = { ...r, artists: [], albums: [] };
    } catch (e) {
      this.results = null;
      this.err = (e as Error).message;
    }
  }

  private async checkSaved(uris: string[]) {
    const want = uris.filter((u) => u && !(u in this.saved)).slice(0, 40);
    if (!want.length || !this.api) return;
    try {
      const r = await this.api.saved(want);
      const next = { ...this.saved };
      want.forEach((u, i) => (next[u] = !!r[i]));
      this.saved = next;
    } catch {
      /* hjärtat visas tomt */
    }
  }

  private async toggleSaved(uri: string) {
    if (!this.api || !uri) return;
    const on = !this.saved[uri];
    this.saved = { ...this.saved, [uri]: on };
    try {
      await this.api.setSaved([uri], on);
      cache.delete('liked');
      this.say(on ? 'Sparad i Gillade låtar' : 'Borttagen ur Gillade låtar');
    } catch (e) {
      this.saved = { ...this.saved, [uri]: !on };
      this.err = (e as Error).message;
    }
  }

  private open(p: Page) {
    this.stack = [...this.stack, p];
    void this.loadPage(p);
  }

  private back() {
    this.stack = this.stack.slice(0, -1);
    const top = this.stack[this.stack.length - 1];
    if (top) void this.loadPage(top);
    else this.coll = null;
  }

  private async loadPage(p: Page) {
    this.coll = 'loading';
    try {
      const c = await p.load();
      if (this.stack[this.stack.length - 1] !== p) return;
      this.coll = c;
      void this.checkSaved(c.tracks.map((t) => t.uri));
    } catch (e) {
      if (this.stack[this.stack.length - 1] !== p) return;
      this.coll = { error: (e as Error).message };
    }
  }

  private openArtist(a: SpotifyArtist) {
    this.open({ kind: 'collection', title: a.name, load: () => cached('a:' + a.id, 600_000, () => this.api!.artistPage(a)) });
  }

  private openAlbum(a: SpotifyAlbum | { id: string; name: string }) {
    this.open({ kind: 'collection', title: a.name, load: () => cached('al:' + a.id, 600_000, () => this.api!.album(a.id)) });
  }

  private openPlaylist(p: SpotifyPlaylist) {
    const me = this.lib && this.lib !== 'loading' ? this.lib.me : '';
    const page: Page = {
      kind: 'collection',
      title: p.name,
      load: () => cached('p:' + p.uri, 60_000, () => this.api!.playlist(p, me)).catch((e) => {
        // Spotifys egna listor går inte att läsa för egna appar, men de går att spela.
        if ((e as { status?: number }).status === 404 || (e as { status?: number }).status === 403)
          return { uri: p.uri, name: p.name, sub: 'Spellista', image: p.image, tracks: [], playable: true, hidden: true } as SpotifyCollection;
        throw e;
      }),
    };
    this.open(page);
  }

  private openLiked() {
    this.open({ kind: 'collection', title: 'Gillade låtar', load: () => cached('liked', 60_000, () => this.api!.liked(50)) });
  }

  // ---------------------------------------------------------------- uppspelning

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
    if (now?.device) return this.toTarget(now.device, false);
    return { kind: 'panel' };
  }

  private toTarget(d: SpotifyDevice, sleeping: boolean): Target {
    const fresh = this.state.music?.devices.find((x) => x.id === d.id) ?? d;
    const own = this.isPanelDevice(d.id);
    const pv = this.state.music?.panel;
    return {
      kind: 'spotify',
      id: d.id,
      name: own ? 'Den här panelen' : d.name,
      type: own ? 'Tablet' : d.type,
      sleeping,
      volume: fresh.volume,
      supportsVolume: own ? !pv?.buttonsVolume : fresh.supportsVolume !== false,
    };
  }

  /** Är enheten panelens egen Spotify-spelare? */
  private isPanelDevice(id: string): boolean {
    const pv = this.state.music?.panel;
    return !!pv?.deviceId && pv.deviceId === id;
  }

  /** Spotify i panelen: startas i trycket (Safari kräver det för ljud). */
  private async startPanelSpotify() {
    this.busy = 'panel';
    this.err = '';
    this.say('Startar Spotify i panelen …');
    const err = (await this.actions.musicPanelStart?.()) ?? 'Går inte här.';
    this.busy = '';
    if (err) {
      this.err = err;
      return;
    }
    const id = this.state.music?.panel?.deviceId ?? '';
    if (id) this.pick = this.toTarget({ id, name: 'Den här panelen', type: 'Tablet', active: true, volume: null }, false);
    this.sheet = '';
    if (this.curTab() === 'radio') this.tab = 'bibliotek';
  }

  /** Högtalaren Spotify ska spela i; null om ingen är vald (då öppnas valet). */
  private spotifyTarget(): string | null {
    const t = this.target();
    if (t.kind === 'spotify') return t.id;
    const m = this.state.music;
    const one = m?.devices.length === 1 ? m.devices[0] : null;
    if (one) {
      this.pick = this.toTarget(one, false);
      return one.id;
    }
    this.sheet = 'speakers';
    this.err = '';
    this.say('Välj var Spotify ska spela');
    return null;
  }

  private async playThing(opts: { context?: string; uris?: string[]; offset?: string }) {
    const id = this.spotifyTarget();
    if (!id) return;
    this.busy = 'play';
    this.err = (await this.actions.musicPlay?.(opts, id)) ?? '';
    this.busy = '';
  }

  private playTrack(t: SpotifyTrack, list: SpotifyTrack[], context?: string) {
    if (context && context !== 'liked') void this.playThing({ context, offset: t.uri });
    else void this.playThing({ uris: list.map((x) => x.uri), offset: t.uri });
  }

  private async queue(t: SpotifyTrack) {
    const id = this.spotifyTarget();
    if (!id) return;
    const e = (await this.actions.musicQueue?.(t.uri, id)) ?? '';
    if (e) this.err = e;
    else this.say(`${t.name} spelas efter den här låten`);
  }

  private choosePanel() {
    this.pick = { kind: 'panel' };
    this.tab = 'radio';
    this.stack = [];
    this.sheet = '';
    this.err = '';
  }

  private chooseSpeaker(d: SpotifyDevice, sleeping: boolean, move = true) {
    this.pick = this.toTarget(d, sleeping);
    this.sheet = '';
    this.err = '';
    if (this.curTab() === 'radio') this.tab = 'bibliotek';
    const now = this.state.music?.now;
    // Spelar Spotify redan någon annanstans flyttas musiken hit direkt.
    if (move && now?.playing && now.device?.id !== d.id) void this.cmd('speaker', d.id);
  }

  private async wakeTv(stId: string, name: string) {
    this.busy = 'tv';
    this.err = '';
    this.say(`Startar Spotify på ${name} …`);
    const r = await this.actions.musicWakeTv?.(stId);
    this.busy = '';
    if (!r) return;
    if (typeof r === 'string') {
      this.err = r;
      return;
    }
    const d: SpotifyDevice = { id: r.id, name: r.name, type: r.type, active: false, volume: null };
    this.chooseSpeaker(d, false, false);
    void this.cmd('speaker', r.id); // tv:n blir aktiv högtalare, spelar något flyttas det dit
  }

  private playStation(s: Station) {
    this.pick = { kind: 'panel' };
    this.err = '';
    const r = this.state.radio;
    if (r?.station?.id === s.id && (r.playing || r.loading)) this.actions.radioStop?.();
    else this.actions.radioPlay?.(s.id);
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

  private setVolume(v: number, final: boolean) {
    const t = this.target();
    if (t.kind === 'panel') {
      this.actions.radioVolume?.(v);
      return;
    }
    this.volDrag = final ? null : v;
    if (final) void this.cmd('volume', v, t.id);
  }

  private async createPlaylist() {
    const name = this.newName.trim();
    if (!name || !this.api) return;
    this.busy = 'add';
    try {
      const p = await this.api.createPlaylist(name);
      cache.delete('lists');
      if (this.lib && this.lib !== 'loading') this.lib = { ...this.lib, lists: [p, ...this.lib.lists] };
      this.newName = '';
      if (this.addUri) await this.addTo(p);
      else {
        this.sheet = '';
        this.say(`Spellistan ${name} är skapad`);
      }
    } catch (e) {
      this.err = (e as Error).message;
    } finally {
      this.busy = '';
    }
  }

  private async addTo(p: SpotifyPlaylist) {
    if (!this.api || !this.addUri) return;
    this.busy = 'add';
    try {
      await this.api.addToPlaylist(p, [this.addUri]);
      cache.delete('p:' + p.uri);
      this.sheet = '';
      this.say(`Tillagd i ${p.name}`);
    } catch (e) {
      this.err = (e as Error).message;
      this.sheet = '';
    } finally {
      this.busy = '';
    }
  }

  private askAdd(uri: string) {
    this.addUri = uri;
    this.sheet = 'add';
    if (this.lib === null && this.api) void this.loadLib();
  }

  // ---------------------------------------------------------------- spelaren (höger)

  private player(t: Target) {
    const m = this.state.music;
    const r = this.state.radio;
    const err = this.err || (t.kind === 'spotify' ? m?.error : r?.error) || '';
    const where = html`<button class="where" @click=${() => (this.sheet = 'speakers')} aria-label="Välj var det ska låta">
      ${t.kind === 'panel' ? icon(I.panel, 22) : deviceIcon(t.type, 22)}
      <span class="t"><span class="k">${this.isPlaying(t) ? 'Spelar i' : 'Låter i'}</span><b>${t.kind === 'panel' ? 'Den här panelen' : t.name}</b></span>
      <span class="chg">${icon(I.swap, 18)} Byt</span></button>`;
    const msg = err
      ? html`<div class="msg" role="alert">${err}${m?.relogin && /inloggning/i.test(err) ? html` <a href=${'/spotify/login'}>Logga in igen</a>` : nothing}</div>`
      : nothing;

    if (t.kind === 'panel') {
      const st = r?.station ?? null;
      const on = st ? r?.onAir[st.id] : undefined;
      const playing = !!(r?.playing || r?.loading);
      return html`<section class="player" aria-label="Spelaren">
        ${st ? html`<div class="bg" style="background-image:url('${st.image}')"></div>` : nothing}
        ${where}
        ${st ? html`<img class="art" src=${st.image} alt="" />` : html`<div class="art">${icon(I.radio, 72)}</div>`}
        <span class="title">${st ? on?.song || st.name : 'Radio i panelen'}</span>
        <span class="artist">${st ? (on?.song ? `${st.name}${on.program ? ` · ${on.program}` : ''}` : on?.program || st.tagline) : 'Välj en kanal till vänster'}</span>
        ${st ? html`<span class="live">${playing ? html`<i></i>${r?.loading && !r?.playing ? 'Ansluter …' : 'Direkt'}` : 'Pausad'}</span>` : nothing}
        <div class="ctl">
          <button class="rb main" aria-label=${playing ? 'Stoppa' : 'Spela'} @click=${() => this.toggle()}>${icon(playing ? I.stop : I.play, 32)}</button>
          ${r?.airplay ? html`<button class="rb" aria-label="Skicka till AirPlay, till exempel tv:n" @click=${() => this.actions.radioAirplay?.()}>${icon(I.airplay, 24)}</button>` : nothing}
        </div>
        ${msg}
        ${r?.volumeFixed
          ? html`<div class="vol off">${icon(I.vol, 18)} Volymen ställer du med knapparna på paddan.</div>`
          : this.volume(r?.volume ?? 70)}
      </section>`;
    }

    const now = m?.now;
    const here = !!now && now.device?.id === t.id;
    const playing = here && !!now?.playing;
    const pos = here && now ? Math.min(now.durationMs, now.progressMs + (now.playing ? Date.now() - (m?.fetchedAt ?? Date.now()) : 0)) : 0;
    void this.tick;
    const dev = m?.devices.find((d) => d.id === t.id);
    const vol = this.volDrag ?? (here ? now?.device?.volume ?? null : dev?.volume ?? null);
    const canVol = (here ? now?.device?.supportsVolume : dev?.supportsVolume) !== false;
    const uri = here ? now?.uri ?? '' : '';
    return html`<section class="player" aria-label="Spelaren">
      ${here && now?.image ? html`<div class="bg" style="background-image:url('${now.image}')"></div>` : nothing}
      ${where}
      ${here && now?.track
        ? html`${now.image ? html`<img class="art" src=${now.image} alt="" />` : html`<div class="art">${icon(I.spotify, 72)}</div>`}
            <span class="title">${now.track}</span>
            <span class="artist">${now.artist}</span>
            ${now.durationMs
              ? html`<div class="prog" aria-hidden="true"><span>${mmss(pos)}</span><div class="bar"><i style="width:${(pos / now.durationMs) * 100}%"></i></div><span>${mmss(now.durationMs)}</span></div>`
              : nothing}`
        : html`<div class="art">${deviceIcon(t.type, 72)}</div>
            <span class="title">${t.name}</span>
            <span class="artist">${t.sleeping ? 'Sover för Spotify just nu' : 'Välj något att spela till vänster'}</span>`}
      <div class="ctl">
        <button class="rb ${uri && this.saved[uri] ? 'on' : ''}" aria-label=${uri && this.saved[uri] ? 'Ta bort ur Gillade låtar' : 'Spara i Gillade låtar'} ?disabled=${!uri} @click=${() => this.toggleSaved(uri)}>${icon(uri && this.saved[uri] ? I.heartOn : I.heart, 24)}</button>
        <button class="rb" aria-label="Förra låten" ?disabled=${!here} @click=${() => this.cmd('prev')}>${icon(I.prev, 26)}</button>
        <button class="rb main" aria-label=${playing ? 'Pausa' : 'Spela'} ?disabled=${this.busy === 'play' || this.busy === 'pause'} @click=${() => this.toggle()}>${icon(playing ? I.pause : I.play, 32)}</button>
        <button class="rb" aria-label="Nästa låt" ?disabled=${!here} @click=${() => this.cmd('next')}>${icon(I.next, 26)}</button>
        <button class="rb" aria-label="Lägg till i en spellista" ?disabled=${!uri} @click=${() => this.askAdd(uri)}>${icon(I.plus, 24)}</button>
      </div>
      ${msg}
      ${vol === null
        ? html`<div class="vol off">${here ? '' : 'Volymen syns när något spelar här.'}</div>`
        : canVol
          ? this.volume(vol)
          : html`<div class="vol off">${icon(I.vol, 18)} ${this.isPanelDevice(t.id) ? 'Volymen ställer du med knapparna på paddan.' : `Volymen ställs på ${t.name}. Spotify får inte ändra den härifrån.`}</div>`}
    </section>`;
  }

  private volume(v: number) {
    return html`<label class="vol" aria-label="Volym">${icon(I.volLow, 20)}<input type="range" min="0" max="100" step="2" .value=${String(v)}
      @input=${(e: Event) => this.setVolume(Number((e.target as HTMLInputElement).value), false)}
      @change=${(e: Event) => this.setVolume(Number((e.target as HTMLInputElement).value), true)} />${icon(I.vol, 20)}<span class="pct">${v} %</span></label>`;
  }

  private isPlaying(t: Target): boolean {
    if (t.kind === 'panel') return !!this.state.radio?.playing;
    const now = this.state.music?.now;
    return !!now?.playing && now.device?.id === t.id;
  }

  // ---------------------------------------------------------------- vänster

  private tabs(tab: Tab) {
    const b = (k: Tab, label: string, ic: unknown) =>
      html`<button aria-pressed=${tab === k && !this.stack.length ? 'true' : 'false'} @click=${() => {
        this.tab = k;
        this.stack = [];
        this.coll = null;
      }}>${icon(ic, 20)} ${label}</button>`;
    return html`<div class="tabs" role="tablist">
      ${this.stack.length ? html`<button class="back" aria-label="Tillbaka" @click=${() => this.back()}>${icon(I.back, 22)} Tillbaka</button>` : nothing}
      ${b('radio', 'Radio', I.radio)}${b('bibliotek', 'Bibliotek', I.library)}${b('utforska', 'Utforska', I.compass)}
    </div>`;
  }

  private radioTab() {
    const r = this.state.radio;
    return html`<div class="stations">
      ${STATIONS.map((s) => {
        const on = r?.onAir[s.id];
        const active = r?.station?.id === s.id && (r?.playing || r?.loading);
        return html`<button class="st" aria-pressed=${active ? 'true' : 'false'} @click=${() => this.playStation(s)}>
          <img src=${s.image} alt="" loading="lazy" />
          <span class="t"><span class="n">${s.name}</span><span class="s">${on?.song || on?.program || s.tagline}</span></span>
          ${active ? html`<span class="eq" aria-label="spelar"><i></i><i></i><i></i></span>` : nothing}</button>`;
      })}
    </div>
    <span class="empty" style="font-size:15px;color:var(--text3)">Radion spelar i den här panelen. Startar ni Spotify i en högtalare tystnar radion, och tvärtom.</span>`;
  }

  private notConnected() {
    const m = this.state.music;
    return html`<div class="note">${m && !m.available ? 'Spotify fungerar på den publicerade panelen.' : 'Koppla Spotify en gång, så kan ni spela i husets högtalare, söka musik, spara låtar och göra spellistor härifrån.'}
      ${m?.available !== false ? html`<a class="btn1" href="#/kopplingar?valj=spotify">Koppla Spotify</a>` : nothing}</div>`;
  }

  private relogin() {
    return this.state.music?.relogin
      ? html`<div class="note">För att spara låtar, göra spellistor och se era favoritartister behöver Spotify en ny inloggning med fler behörigheter.
          <a class="btn1" href="/spotify/login">Logga in igen hos Spotify</a></div>`
      : nothing;
  }

  private libTab() {
    const L = this.lib;
    if (!L || L === 'loading') return html`<span class="empty">Hämtar ert bibliotek …</span>`;
    const ctx = this.state.music?.now?.context;
    return html`${this.relogin()}
      <div class="two">
        <button class="liked" @click=${() => this.openLiked()}><span class="ic">${icon(I.heartOn, 30)}</span>
          <span style="display:flex;flex-direction:column"><span class="n">Gillade låtar</span><span class="s">Det ni sparat med hjärtat</span></span></button>
        <button class="liked" @click=${() => { this.addUri = ''; this.sheet = 'add'; }}><span class="ic" style="background:var(--surface2);color:var(--text)">${icon(I.plus, 30)}</span>
          <span style="display:flex;flex-direction:column"><span class="n">Ny spellista</span><span class="s">Fyll den med hjärtat eller +</span></span></button>
      </div>
      ${L.recent.length
        ? html`<h3>Spelat nyligen</h3><div class="hrow">${L.recent.slice(0, 12).map(
            (t) => html`<button class="card" @click=${() => this.playTrack(t, L.recent)}>
              ${t.image ? html`<img src=${t.image} alt="" loading="lazy" />` : html`<span class="ph"></span>`}<span class="n">${t.name}</span><span class="s">${t.artist}</span></button>`,
          )}</div>`
        : nothing}
      <h3>Era spellistor</h3>
      ${L.lists.length
        ? html`<div class="grid">${L.lists.map(
            (p) => html`<button class="card" aria-pressed=${ctx === p.uri ? 'true' : 'false'} @click=${() => this.openPlaylist(p)}>
              ${p.image ? html`<img src=${p.image} alt="" loading="lazy" />` : html`<span class="ph">${icon(I.spotify, 40)}</span>`}<span class="n">${p.name}</span><span class="s">${p.owner}</span></button>`,
          )}</div>`
        : html`<span class="empty">Inga spellistor än. Gör en med Ny spellista.</span>`}`;
  }

  private exploreTab() {
    const res = this.results;
    const box = html`<form class="searchbox" role="search" @submit=${(e: Event) => { e.preventDefault(); void this.search(this.q); (this.renderRoot.querySelector('.searchbox input') as HTMLInputElement | null)?.blur(); }}>
      ${icon(I.search, 22)}<input type="search" enterkeyhint="search" placeholder="Låt, artist, album eller stämning" .value=${this.q}
        @input=${(e: Event) => (this.q = (e.target as HTMLInputElement).value)} />
      ${this.q ? html`<button type="button" @click=${() => { this.q = ''; this.results = null; }}>Rensa</button>` : nothing}</form>`;
    if (res === 'loading') return html`${box}<span class="empty">Söker …</span>`;
    if (res)
      return html`${box}
        ${res.tracks.length ? html`<h3>Låtar</h3>${this.trackList(res.tracks)}` : nothing}
        ${res.artists.length ? html`<h3>Artister</h3><div class="hrow">${res.artists.map((a) => this.artistCard(a))}</div>` : nothing}
        ${res.albums.length ? html`<h3>Album</h3><div class="hrow">${res.albums.map((a) => this.albumCard(a))}</div>` : nothing}
        ${res.playlists.length ? html`<h3>Spellistor</h3><div class="hrow">${res.playlists.map((p) => this.playlistCard(p))}</div>` : nothing}
        ${!res.tracks.length && !res.artists.length && !res.albums.length && !res.playlists.length ? html`<span class="empty">Inget hittades. Prova ett annat ord.</span>` : nothing}`;
    const X = this.explore;
    return html`${box}${this.relogin()}
      <h3>Stämningar</h3>
      <div class="chips">${MOODS.map((m) => html`<button @click=${() => this.mood(m)}>${m}</button>`)}</div>
      ${X === 'loading' || X === null ? html`<span class="empty">Hämtar era favoriter …</span>` : nothing}
      ${X && X !== 'loading' && X.fresh.length ? html`<h3>Nytt från era artister</h3><div class="hrow">${X.fresh.map((a) => this.albumCard(a, true))}</div>` : nothing}
      ${X && X !== 'loading' && X.artists.length ? html`<h3>Era artister</h3><div class="hrow">${X.artists.map((a) => this.artistCard(a))}</div>` : nothing}`;
  }

  private artistCard(a: SpotifyArtist) {
    return html`<button class="card round" @click=${() => this.openArtist(a)}>
      ${a.image ? html`<img src=${a.image} alt="" loading="lazy" />` : html`<span class="ph">${kindIcon('person', 40)}</span>`}<span class="n">${a.name}</span></button>`;
  }

  private albumCard(a: SpotifyAlbum, date = false) {
    return html`<button class="card" @click=${() => this.openAlbum(a)}>
      ${a.image ? html`<img src=${a.image} alt="" loading="lazy" />` : html`<span class="ph"></span>`}<span class="n">${a.name}</span>
      <span class="s">${date ? `${a.artist} · ${a.date.slice(0, 7) || a.year}` : `${a.type === 'single' ? 'Singel' : 'Album'} · ${a.year}`}</span></button>`;
  }

  private playlistCard(p: SpotifyPlaylist) {
    return html`<button class="card" @click=${() => this.openPlaylist(p)}>
      ${p.image ? html`<img src=${p.image} alt="" loading="lazy" />` : html`<span class="ph">${icon(I.spotify, 40)}</span>`}<span class="n">${p.name}</span><span class="s">${p.owner}</span></button>`;
  }

  private trackList(list: SpotifyTrack[], context?: string): TemplateResult {
    const cur = this.state.music?.now?.uri;
    return html`<div class="tracks">${list.map(
      (t) => html`<div class="tr ${cur === t.uri ? 'now' : ''}">
        <button class="hit" @click=${() => this.playTrack(t, list, context)} aria-label=${`Spela ${t.name}`}>
          ${t.image ? html`<img src=${t.image} alt="" loading="lazy" />` : html`<span class="ph"></span>`}
          <span class="t"><span class="n">${t.name}</span><span class="s">${t.artist}${t.album && !context?.startsWith('spotify:album') ? ` · ${t.album}` : ''}</span></span></button>
        <span class="d">${mmss(t.durationMs)}</span>
        <button class="ib ${this.saved[t.uri] ? 'on' : ''}" aria-label=${this.saved[t.uri] ? 'Ta bort ur Gillade låtar' : 'Spara i Gillade låtar'} @click=${() => this.toggleSaved(t.uri)}>${icon(this.saved[t.uri] ? I.heartOn : I.heart, 22)}</button>
        <button class="ib" aria-label="Lägg till i spellista eller kö" @click=${() => this.askAdd(t.uri)}>${icon(I.plus, 22)}</button>
      </div>`,
    )}</div>`;
  }

  private page() {
    const c = this.coll;
    if (c === null || c === 'loading') return html`<span class="empty">Hämtar …</span>`;
    if ('error' in c) return html`${this.relogin()}<div class="note">${c.error}</div>`;
    const artist = c.uri.startsWith('spotify:artist:');
    const hidden = (c as { hidden?: boolean }).hidden;
    const ctx = c.uri === 'liked' ? undefined : c.uri;
    return html`<div class="head ${artist ? 'round' : ''}">
        ${c.image ? html`<img src=${c.image} alt="" />` : html`<span class="ph">${icon(c.uri === 'liked' ? I.heartOn : I.spotify, 56)}</span>`}
        <div class="t"><span class="s">${c.sub}</span><h1>${c.name}</h1>
          <div class="acts">
            <button class="btn1" ?disabled=${!c.tracks.length && !hidden} @click=${() => (ctx ? this.playThing({ context: ctx }) : this.playThing({ uris: c.tracks.map((t) => t.uri) }))}>${icon(I.play, 20)} Spela</button>
          </div></div>
      </div>
      ${hidden ? html`<div class="note">Spotify visar inte låtarna i sina egna listor för egna appar, men listan går att spela.</div>` : nothing}
      ${c.tracks.length ? html`${artist ? html`<h3>Populärt</h3>` : nothing}${this.trackList(c.tracks, artist ? undefined : ctx)}` : hidden ? nothing : html`<span class="empty">Inga låtar här än.</span>`}
      ${c.albums?.length ? html`<h3>Album och singlar</h3><div class="grid">${c.albums.map((a) => this.albumCard(a))}</div>` : nothing}`;
  }

  private browse() {
    const tab = this.curTab();
    const m = this.state.music;
    let body: unknown;
    if (this.stack.length) body = this.page();
    else if (tab === 'radio') body = this.radioTab();
    else if (!m?.connected) body = this.notConnected();
    else body = tab === 'bibliotek' ? this.libTab() : this.exploreTab();
    return html`<section class="browse" aria-label="Vad vill ni höra?">${this.tabs(tab)}<div class="scroll">${body}</div></section>`;
  }

  // ---------------------------------------------------------------- ark

  private speakersSheet(t: Target) {
    const m = this.state.music;
    const r = this.state.radio;
    const now = m?.now;
    const eq = html`<span class="eq" aria-label="spelar"><i></i><i></i><i></i></span>`;
    const row = (d: SpotifyDevice, sleeping: boolean) => {
      const on = !sleeping && now?.playing && now.device?.id === d.id;
      return html`<button class="sp ${sleeping ? 'sleep' : ''}" aria-pressed=${t.kind === 'spotify' && t.id === d.id ? 'true' : 'false'} @click=${() => this.chooseSpeaker(d, sleeping)}>
        <span class="ic">${deviceIcon(d.type)}</span>
        <span class="t"><span class="n">${d.name}</span><span class="s">${on ? `Spotify · ${now?.track}` : sleeping ? 'Sover · Spotify ser den inte just nu' : `${KIND_TEXT[d.type] ?? 'Högtalare'} · redo för Spotify`}</span></span>
        ${on ? eq : nothing}</button>`;
    };
    return html`<h1>Var ska det låta?</h1>
      <button class="sp" aria-pressed=${t.kind === 'panel' ? 'true' : 'false'} @click=${() => this.choosePanel()}>
        <span class="ic">${icon(I.panel, 22)}</span>
        <span class="t"><span class="n">Den här panelen</span><span class="s">${r?.playing && r.station ? `Radio · ${r.station.name}` : 'Radio direkt i paddan'}</span></span>
        ${r?.playing ? eq : nothing}</button>
      ${m?.connected ? this.panelSpotifyRow(t, eq) : nothing}
      ${m?.connected ? m.devices.filter((d) => !this.isPanelDevice(d.id)).map((d) => row(d, false)) : nothing}
      ${m?.connected
        ? (m.tvs ?? []).map(
            (tv) => html`<button class="sp" ?disabled=${this.busy === 'tv'} @click=${() => this.wakeTv(tv.stId, tv.name)}>
              <span class="ic">${kindIcon('tv', 22)}</span>
              <span class="t"><span class="n">${tv.name}</span><span class="s">${this.busy === 'tv' ? 'Startar Spotify på tv:n …' : 'Tryck så startar panelen tv:n med Spotify'}</span></span></button>`,
          )
        : nothing}
      ${m?.connected ? (m.sleeping ?? []).map((d) => row(d, true)) : nothing}
      ${m?.connected
        ? html`<div class="help"><b>Saknas Nest-högtalarna?</b> Spotify ser bara högtalare som nyss använts, och Google släpper inte in någon annan att väcka dem. Väck en gång, sedan går den att styra härifrån en stund:
            <ol><li>Säg <b>”Hey Google, spela Spotify”</b> till högtalaren, eller</li><li>öppna Spotify i telefonen › Enheter › välj högtalaren.</li></ol>
            När Home Assistant är på plats kan den väcka Nest-högtalarna åt panelen. Vill ni spela i flera rum: gör en högtalargrupp i Google Home.</div>`
        : this.notConnected()}
      <div><button class="btn2" @click=${() => (this.sheet = '')}>Stäng</button></div>`;
  }

  private panelSpotifyRow(t: Target, eq: unknown) {
    const m = this.state.music!;
    const pv = m.panel;
    const id = pv?.deviceId ?? '';
    const on = !!id && m.now?.playing && m.now.device?.id === id;
    const sub = this.busy === 'panel' || pv?.state === 'laddar'
      ? 'Startar …'
      : pv?.state === 'fel'
        ? pv.error
        : on
          ? `Spotify · ${m.now?.track ?? ''}`
          : m.relogin
            ? 'Kräver att ni loggar in i Spotify igen'
            : pv?.buttonsVolume
              ? 'Spotify direkt i paddan · volym med paddans knappar'
              : 'Spotify direkt i panelen';
    return html`<button class="sp" ?disabled=${this.busy === 'panel'} aria-pressed=${t.kind === 'spotify' && t.id === id && !!id ? 'true' : 'false'}
      @click=${() => (m.relogin ? (location.href = '/spotify/login') : this.startPanelSpotify())}>
      <span class="ic">${icon(I.spotify, 22)}</span>
      <span class="t"><span class="n">Spotify i panelen</span><span class="s">${sub}</span></span>
      ${on ? eq : nothing}</button>`;
  }

  private addSheet() {
    const L = this.lib;
    const t = this.target();
    const me = L && L !== 'loading' ? L.me : '';
    const own = L && L !== 'loading' ? L.lists.filter((p) => !me || p.ownerId === me) : [];
    return html`<h1>${this.addUri ? 'Lägg till låten' : 'Ny spellista'}</h1>
      <form class="newpl" @submit=${(e: Event) => { e.preventDefault(); void this.createPlaylist(); }}>
        <input placeholder="Namn på ny spellista" .value=${this.newName} @input=${(e: Event) => (this.newName = (e.target as HTMLInputElement).value)} />
        <button class="btn1" type="submit" ?disabled=${!this.newName.trim() || this.busy === 'add'}>${this.addUri ? 'Skapa och lägg till' : 'Skapa'}</button>
      </form>
      ${this.addUri && t.kind === 'spotify'
        ? html`<button class="sp" @click=${() => { const uri = this.addUri; this.sheet = ''; void this.queue({ uri, name: 'Låten' } as SpotifyTrack); }}>
            <span class="ic">${icon(I.queue, 22)}</span><span class="t"><span class="n">Spela härnäst</span><span class="s">Läggs i kön i ${t.name}</span></span></button>`
        : nothing}
      ${this.addUri
        ? L === 'loading' || L === null
          ? html`<span class="empty">Hämtar spellistor …</span>`
          : own.map(
              (p) => html`<button class="sp" ?disabled=${this.busy === 'add'} @click=${() => this.addTo(p)}>
                <span class="ic">${p.image ? html`<img src=${p.image} alt="" style="width:48px;height:48px;border-radius:12px;object-fit:cover" />` : icon(I.spotify, 22)}</span>
                <span class="t"><span class="n">${p.name}</span><span class="s">Spellista</span></span></button>`,
            )
        : nothing}
      <div><button class="btn2" @click=${() => (this.sheet = '')}>Stäng</button></div>`;
  }

  render() {
    const t = this.target();
    return html`<div class="screen">
      ${this.header('musik')}
      <div class="wrap">
        ${this.browse()}
        ${this.player(t)}
      </div>
      ${this.sheet
        ? html`<div class="scrim" @click=${(e: Event) => e.target === e.currentTarget && (this.sheet = '')}>
            <div class="sheet" role="dialog" aria-label=${this.sheet === 'speakers' ? 'Var ska det låta?' : 'Spellistor'}>${this.sheet === 'speakers' ? this.speakersSheet(t) : this.addSheet()}</div></div>`
        : nothing}
      ${this.toast ? html`<div class="toast" role="status">${this.toast}</div>` : nothing}
    </div>`;
  }
}
customElements.define('ch-musik', ChMusik);
