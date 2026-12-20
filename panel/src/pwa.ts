// Webbapp på surfplattan: offline-cache och tänd skärm.

export { keepAwake } from './data/wake';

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
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        // Väggpanelen laddas aldrig om av sig själv: leta efter en ny version var 30:e minut.
        setInterval(() => void reg.update().catch(() => undefined), 30 * 60_000);
      })
      .catch((err) => console.warn('Service worker kunde inte registreras', err));
  });
}
