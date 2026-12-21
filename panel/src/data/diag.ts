// Felsökningslogg: korta händelser (skärmen, rösten, omstarter) som panelen skickar till
// sin egen server (/diag), så att det går att se i efterhand vad som hände på iPaden.
// Raderna sparas först lokalt, så att de inte försvinner om sidan kraschar och laddas om.

type Rad = { t: number; h: string; d?: string; e: string };

const NYCKEL = 'ch-diag-ko';
const enhet = (() => {
  try {
    let id = localStorage.getItem('ch-diag-enhet');
    if (!id) {
      id = Math.random().toString(36).slice(2, 7);
      localStorage.setItem('ch-diag-enhet', id);
    }
    return id;
  } catch {
    return 'okand';
  }
})();

let ko: Rad[] = (() => {
  try {
    return JSON.parse(localStorage.getItem(NYCKEL) || '[]') as Rad[];
  } catch {
    return [];
  }
})();
const senaste: Rad[] = [];

function spara(): void {
  try {
    localStorage.setItem(NYCKEL, JSON.stringify(ko.slice(-200)));
  } catch {
    /* fullt */
  }
}

/** Logga en händelse. h = vad (kort), d = detaljer. */
export function diag(h: string, d = ''): void {
  if (typeof window === 'undefined') return;
  const r: Rad = { t: Date.now(), h, d, e: enhet };
  ko.push(r);
  senaste.push(r);
  if (senaste.length > 60) senaste.shift();
  spara();
}

export function diagSenaste(): Rad[] {
  return [...senaste];
}

let skickar = false;
async function skicka(): Promise<void> {
  if (skickar || !ko.length || location.protocol === 'file:') return;
  skickar = true;
  const del = ko.slice(0, 100);
  try {
    const r = await fetch('/diag', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rader: del }) });
    if (r.ok) {
      ko = ko.slice(del.length);
      spara();
    }
  } catch {
    /* försök igen senare */
  } finally {
    skickar = false;
  }
}

let startad = false;
/** Starta loggen: en rad vid start, en puls var 5:e minut (glapp = sidan sov), skicka varje minut. */
export function startaDiag(info: () => string): void {
  if (startad || typeof window === 'undefined' || import.meta.env?.MODE === 'test') return;
  startad = true;
  const sa = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone;
  const version = [...document.querySelectorAll<HTMLScriptElement>('script[type=module][src]')].map((x) => x.src.match(/index-([\w-]+)\.js/)?.[1]).find(Boolean) ?? '?';
  diag('start', `${sa ? 'hemskärmsapp' : 'webbläsare'} · kod ${version} · ${navigator.userAgent.replace(/^Mozilla\/5\.0 /, '').slice(0, 160)}`);
  let forra = Date.now();
  window.setInterval(() => {
    const nu = Date.now();
    const glapp = nu - forra > 90_000 ? ` · glapp ${Math.round((nu - forra) / 1000)} s` : '';
    forra = nu;
    if (glapp || nu % 300_000 < 30_000) diag('puls', info() + glapp);
  }, 30_000);
  document.addEventListener('visibilitychange', () => {
    diag('synlig', document.visibilityState);
    if (document.visibilityState === 'hidden') void skicka();
  });
  window.addEventListener('pagehide', () => diag('pagehide'));
  window.addEventListener('error', (e) => diag('fel', String(e.message).slice(0, 200)));
  window.addEventListener('unhandledrejection', (e) => diag('fel', String((e as PromiseRejectionEvent).reason).slice(0, 200)));
  window.setInterval(() => void skicka(), 60_000);
  window.setTimeout(() => void skicka(), 5_000);
}
