// Håll iPadens skärm tänd medan panelen visas.
//
// Två vägar samtidigt, eftersom ingen av dem räcker överallt:
// 1) Screen Wake Lock. Fungerar i Safari från iOS 16.4, men i en hemskärmsapp först
//    från iOS 18.4: innan dess säger den ja utan att göra något.
// 2) En liten svart video med (tyst) ljudspår, samma knep som NoSleep.js. Safari låter
//    skärmen somna medan en video *loopar*, så videon hoppar i stället tillbaka själv
//    innan den tar slut.
// Båda kräver ett riktigt tryck. På en pekskärm räknas inte pointerdown som ett
// tryck, bara när fingret släpps (touchend/click). Därför lyssnar vi på dem.
// Ställ också in Automatisk låsning: Aldrig på iPaden (Låg strömförbrukning tvingar
// annars låsning efter 30 sekunder).

import { diag, startaDiag } from './diag';

type Sentinel = { released: boolean; release(): Promise<void>; addEventListener(t: string, f: () => void): void };
export type WakeState = { lock: boolean; video: 'av' | 'ljud' | 'tyst'; ios: boolean };

// 3 s svart video (16×16) med tyst ljudspår, inbäddad: Safari spelar bara video med range-stöd från servern.
const VIDEO = 'data:video/mp4;base64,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';

let lock: Sentinel | null = null;
let video: HTMLVideoElement | null = null;
let quiet = false;
/** Panelens radio spelar: videons ljudspår får inte ta ljudet från den. */
let ljud = false;
let nekat = '';
const st: WakeState = { lock: false, video: 'av', ios: false };
const listeners = new Set<(s: WakeState) => void>();

export function wakeState(): WakeState {
  return { ...st };
}
export function onWake(f: (s: WakeState) => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}
const emit = () => {
  for (const f of listeners) f({ ...st });
};

export function isIOS(): boolean {
  return typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
}

async function tryLock(): Promise<boolean> {
  const wl = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<Sentinel> } }).wakeLock;
  if (!wl || document.visibilityState !== 'visible') return false;
  if (lock && !lock.released) return true;
  try {
    lock = await wl.request('screen');
    lock.addEventListener('release', () => {
      diag('lås släppt', document.visibilityState);
      st.lock = false;
      emit();
    });
    st.lock = true;
    diag('lås fått');
    nekat = '';
    emit();
    return true;
  } catch (e) {
    if (String(e) !== nekat) diag('lås nekat', String(e).slice(0, 120));
    nekat = String(e);
    return false;
  }
}

function makeVideo(): HTMLVideoElement {
  const v = document.createElement('video');
  v.setAttribute('playsinline', '');
  v.setAttribute('title', 'Håller skärmen tänd');
  v.playsInline = true;
  v.loop = false; // en loopande video håller inte skärmen tänd i Safari
  v.src = VIDEO;
  v.addEventListener('timeupdate', () => {
    if (v.currentTime > 2) v.currentTime = 0.1 + Math.random() * 0.4;
  });
  v.addEventListener('ended', () => {
    v.currentTime = 0;
    void v.play().catch(() => undefined);
  });
  v.addEventListener('pause', () => {
    // Pausad utifrån: musik i en annan app, mikrofonen (rösten) eller uppläsningen tog ljudet.
    // Fortsätt utan ljud, så att vi inte stör, och starta om direkt i stället för om 20 s.
    diag('video paus', `${v.muted ? 'tyst' : 'ljud'} · ${document.visibilityState}`);
    if (!v.muted) quiet = true;
    st.video = 'av';
    emit();
    window.setTimeout(() => {
      if (document.visibilityState === 'visible' && v.paused) void keep();
    }, 1500);
  });
  v.style.cssText = 'position:fixed;left:0;bottom:0;width:4px;height:4px;opacity:0.02;pointer-events:none;z-index:0';
  document.body.appendChild(v);
  return v;
}

async function tryVideo(gesture = false): Promise<void> {
  video ??= makeVideo();
  if (!video.paused) {
    // Startade tyst utan tryck (tillåtet): slå på det tysta ljudspåret vid första trycket.
    if (gesture && video.muted && !quiet && !ljud) {
      video.muted = false;
      if (video.paused) await video.play().catch(() => ((video!.muted = true), video!.play().catch(() => undefined)));
      st.video = video.muted ? 'tyst' : 'ljud';
      diag('video', `${st.video} · tryck`);
      emit();
    }
    return;
  }
  const fore = st.video;
  // Med ljud (tyst spår) först: Safari håller inte alltid skärmen tänd för helt ljudlös video.
  try {
    if (quiet || ljud) throw new Error('tyst');
    video.muted = false;
    await video.play();
    st.video = 'ljud';
  } catch {
    try {
      video.muted = true;
      await video.play();
      st.video = 'tyst';
    } catch {
      st.video = 'av';
    }
  }
  if (st.video !== fore) diag('video', `${st.video}${gesture ? ' · tryck' : ''}${quiet ? ' · quiet' : ''}`);
  emit();
}

async function keep(gesture = false): Promise<void> {
  // På iPad körs videon alltid, eftersom Wake Lock kan säga ja utan att verka (före iOS 18.4).
  // Videon startas först, medan trycket fortfarande räknas som ett tryck (Safari glömmer det efter en väntan).
  const v = st.ios ? tryVideo(gesture) : null;
  const locked = await tryLock();
  if (v) await v;
  else if (!locked) await tryVideo(gesture);
}

/** Något tog nyss ljudet (mikrofonen startade, uppläsningen slutade): se till att skärmen hålls tänd. */
export function vakna(): void {
  if (typeof document === 'undefined' || !started) return;
  // Det var panelen själv som tog ljudet, inte musik i en annan app: får försöka med ljudspåret igen.
  quiet = false;
  diag('vakna', `video ${video?.paused ? 'pausad' : 'spelar'}${video?.muted ? ' tyst' : ''}`);
  void keep();
}

let started = false;
export function keepAwake(): void {
  if (typeof document === 'undefined' || started) return;
  started = true;
  st.ios = isIOS();
  startaDiag(() => `lås ${st.lock ? 'ja' : 'nej'} · video ${video ? (video.paused ? 'pausad' : video.muted ? 'tyst' : 'ljud') : 'ingen'}${quiet ? ' · quiet' : ''}`);
  window.addEventListener('ch-ljud', (e) => {
    ljud = !!(e as CustomEvent<boolean>).detail;
    if (ljud && video && !video.muted) {
      video.muted = true;
      st.video = 'tyst';
      emit();
    }
  });
  const onTap = () => void keep(true);
  for (const ev of ['touchend', 'click', 'keydown']) window.addEventListener(ev, onTap, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void keep();
  });
  // Om något pausat videon (t.ex. ett samtal eller en annan app): starta om den.
  window.setInterval(() => {
    if (document.visibilityState === 'visible' && (!st.lock || (st.ios && video?.paused))) void keep();
  }, 20_000);
  void keep();
}
