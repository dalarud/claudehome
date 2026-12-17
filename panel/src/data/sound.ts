// Ljud utan ljudfiler (WebAudio). iPad kräver att ljudet "låses upp" av en
// beröring först, därför anropar appen unlockAudio() vid varje tryck.

let ctx: AudioContext | null = null;

export function unlockAudio(): void {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    /* inget ljud */
  }
}

function tone(freq: number, start: number, dur: number, gain = 0.2): void {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, ctx.currentTime + start);
  g.gain.linearRampToValueAtTime(gain, ctx.currentTime + start + 0.02);
  g.gain.linearRampToValueAtTime(0, ctx.currentTime + start + dur);
  o.connect(g).connect(ctx.destination);
  o.start(ctx.currentTime + start);
  o.stop(ctx.currentTime + start + dur + 0.05);
}

/** Mjuk trippelton – timer klar. */
export function chime(): void {
  unlockAudio();
  [0, 0.5, 1.0].forEach((t, i) => tone([880, 1046, 1318][i], t, 0.4));
  [2, 2.5, 3.0].forEach((t, i) => tone([880, 1046, 1318][i], t, 0.4));
}

/** Larmsignal i några sekunder (övning eller fristående larm). */
export function siren(seconds = 6): void {
  unlockAudio();
  for (let t = 0; t < seconds; t += 1) {
    tone(960, t, 0.45, 0.3);
    tone(720, t + 0.5, 0.45, 0.3);
  }
}

export function notify(title: string, body: string): void {
  try {
    if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, icon: 'icons/icon-192.png' });
  } catch {
    /* iPad utan installerad webbapp saknar notiser */
  }
}

/** Väckarklockans ton, ett par sekunder i taget. level 0–1 (mjuk start). */
export function wakeTone(kind: string, level = 1): void {
  unlockAudio();
  const g = 0.06 + 0.24 * Math.max(0, Math.min(1, level));
  if (kind === 'klassisk') {
    for (let i = 0; i < 4; i++) [0, 0.14].forEach((d) => tone(1000, i * 0.6 + d, 0.1, g));
  } else if (kind === 'fagel') {
    [0, 0.18, 0.36, 1.2, 1.38].forEach((t, i) => tone([2200, 2600, 2400, 2300, 2700][i], t, 0.12, g * 0.7));
  } else {
    // Mjuk: stigande treklang.
    [0, 0.35, 0.7].forEach((t, i) => tone([523, 659, 784][i], t, 0.9, g));
  }
}

export const WAKE_TONES: { id: string; label: string }[] = [
  { id: 'mjuk', label: 'Mjuk' },
  { id: 'fagel', label: 'Fågelsång' },
  { id: 'klassisk', label: 'Klassisk' },
];
