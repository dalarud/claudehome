// Webbapp på surfplattan: offline-cache och tänd skärm.

type WakeLockSentinel = { release(): Promise<void> };
let lock: WakeLockSentinel | null = null;

/** Håll skärmen tänd medan panelen visas (Screen Wake Lock, iPadOS 16.4+). */
export function keepAwake(): void {
  const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinel> } };
  if (!nav.wakeLock) return;
  const take = async () => {
    if (document.visibilityState !== 'visible') return;
    try {
      lock = await nav.wakeLock!.request('screen');
    } catch {
      lock = null; // t.ex. strömsparläge
    }
  };
  document.addEventListener('visibilitychange', () => void take());
  // Kräver ofta en användargest första gången.
  window.addEventListener('pointerdown', () => !lock && void take(), { passive: true });
  void take();
}

export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  // Inte när panelen serveras från Home Assistant: där sköter HA cachningen.
  if (/^\/(local|hacsfiles)\//.test(location.pathname)) return;
  // När en ny version tar över: ladda om en gång, så att plattan inte kör gammal kod.
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch((err) => console.warn('Service worker kunde inte registreras', err));
  });
}
