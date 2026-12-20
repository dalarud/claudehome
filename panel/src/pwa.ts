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
    nyVersionVakt();
  });
}

/** Koden som körs nu (den hashade huvudfilen), t.ex. "/assets/index-AbC123.js". */
function minVersion(): string {
  const s = [...document.querySelectorAll<HTMLScriptElement>('script[type=module][src]')].map((x) => new URL(x.src).pathname).find((p) => /\/assets\/index-/.test(p));
  return s ?? '';
}

/**
 * Väggpanelen laddas aldrig om av sig själv. Var tionde minut jämförs koden med serverns;
 * finns en ny version laddas panelen om när ingen rört den på fem minuter (aldrig mitt i
 * ett samtal, ett larm eller när någon skriver). Köket och timrarna sparas på plattan och finns kvar.
 */
function nyVersionVakt(): void {
  const nu = minVersion();
  if (!nu) return;
  let rord = Date.now();
  for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => (rord = Date.now()), { passive: true });
  let ny = false;
  const kolla = async () => {
    if (!ny) {
      const html = await fetch('/', { cache: 'no-store', credentials: 'same-origin' }).then((r) => (r.ok ? r.text() : '')).catch(() => '');
      const server = html.match(/\/assets\/index-[\w-]+\.js/)?.[0];
      ny = !!server && server !== nu;
    }
    const upptagen = /^#\/(samtal|larm|installningar|anpassa)/.test(location.hash) || !!document.querySelector('ch-app')?.shadowRoot?.activeElement;
    if (ny && !document.hidden && Date.now() - rord > 5 * 60_000 && !upptagen) location.reload();
  };
  setInterval(() => void kolla(), 10 * 60_000);
}
