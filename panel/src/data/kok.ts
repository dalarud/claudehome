// Köket: det som skickats från telefonerna ("Skicka till hemmet") och receptet som lagas just nu.
// Panelen frågar servern var 15:e sekund. Något nytt öppnas direkt i köksvyn (#/kok).
// Läget (vilket steg, portioner, vad som plockats fram) sparas på plattan.

import type { Recept, Skickat } from '../../netlify/lib/recept';
import { ingredienserISteg, skala, skalaDelar, timrarISteg, tolkaIngrediens, type Ingrediens, type Timer } from './recept';

export type { Skickat };

export type KokLage = {
  /** Det som visas (id i listan). */
  id: string;
  steg: number;
  portioner: number;
  /** Ingredienser (index) som plockats fram. */
  plockat: number[];
  /** -1 = översikten (ingredienserna), annars stegvyn. */
  vy: 'oversikt' | 'steg';
};

type Data = { saker: Skickat[]; sett: string[]; lage: KokLage | null };

const NYCKEL = 'ch-kok';
let data: Data = las();
const lyssnare = new Set<() => void>();

function las(): Data {
  try {
    const d = JSON.parse(localStorage.getItem(NYCKEL) ?? '');
    if (d && Array.isArray(d.saker)) return { saker: d.saker, sett: d.sett ?? [], lage: d.lage ?? null };
  } catch {
    /* inget sparat */
  }
  return { saker: [], sett: [], lage: null };
}

function spara() {
  try {
    localStorage.setItem(NYCKEL, JSON.stringify(data));
  } catch {
    /* fullt */
  }
  for (const f of lyssnare) f();
}

export function kokLyssna(f: () => void): () => void {
  lyssnare.add(f);
  return () => lyssnare.delete(f);
}

export const kokSaker = (): Skickat[] => data.saker;
export const kokLage = (): KokLage | null => data.lage;
export const kokAktuell = (): Skickat | null => (data.lage ? (data.saker.find((x) => x.id === data.lage!.id) ?? null) : null);

/** Receptet färdigt för vyn: ingredienser för valt antal portioner, steg med timrar och ingredienser. */
export type ReceptVy = {
  r: Recept;
  faktor: number;
  ingr: Ingrediens[];
  rader: string[];
  delar: { mangd: string; namn: string }[];
  steg: { rubrik?: string; text: string; timrar: Timer[]; ingr: number[] }[];
};

export function receptVy(r: Recept, portioner?: number): ReceptVy {
  const ingr = r.ingredienser.map(tolkaIngrediens);
  const faktor = r.portioner && portioner ? portioner / r.portioner : 1;
  return {
    r,
    faktor,
    ingr,
    rader: ingr.map((i) => skala(i, faktor)),
    delar: ingr.map((i) => skalaDelar(i, faktor)),
    steg: r.steg.map((s) => ({ ...s, timrar: timrarISteg(s.text), ingr: ingredienserISteg(s.text, ingr) })),
  };
}

export function kokOppna(id: string, vy: KokLage['vy'] = 'oversikt') {
  const s = data.saker.find((x) => x.id === id);
  if (!s) return;
  const samma = data.lage?.id === id;
  data.lage = samma ? { ...data.lage!, vy } : { id, steg: 0, portioner: s.recept?.portioner ?? 4, plockat: [], vy };
  spara();
}

export function kokAndra(f: (l: KokLage) => void) {
  if (!data.lage) return;
  f(data.lage);
  spara();
}

export function kokStang() {
  data.lage = null;
  spara();
}

/** Gå till ett steg (räknat från 0). Ger stegets text, eller null om det inte finns. */
export function kokTillSteg(n: number): string | null {
  const s = kokAktuell();
  if (!s?.recept || !data.lage) return null;
  const max = s.recept.steg.length - 1;
  if (n < 0 || n > max) return null;
  data.lage.steg = n;
  data.lage.vy = 'steg';
  spara();
  return s.recept.steg[n].text;
}

export async function kokTaBort(id: string) {
  data.saker = data.saker.filter((x) => x.id !== id);
  if (data.lage?.id === id) data.lage = null;
  spara();
  await fetch(`/skicka/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'same-origin' }).catch(() => null);
}

/** Det Claude får veta om köket (i "Läget just nu"). */
export function kokForClaude(): string {
  const s = kokAktuell();
  if (!s) {
    const senast = data.saker[0];
    return senast ? `Köket: inget recept öppet. Senast skickat från telefonen: ”${senast.titel}”.` : 'Köket: inget recept öppet.';
  }
  if (!s.recept || !data.lage) return `Köket: visar ”${s.titel}” som skickats från telefonen${s.fran ? ` av ${s.fran}` : ''}.`;
  const v = receptVy(s.recept, data.lage.portioner);
  const n = data.lage.steg;
  const st = v.steg[n];
  return [
    `Köket (styr med verktyget recept): lagar ”${s.recept.namn}”, ${data.lage.portioner} portioner, ${data.lage.vy === 'steg' ? `steg ${n + 1} av ${v.steg.length}` : 'tittar på ingredienserna'}.`,
    `Ingredienser: ${v.rader.join('; ')}.`,
    st ? `Steg ${n + 1}: ${st.text}${st.timrar.length ? ` (timrar: ${st.timrar.map((t) => t.text).join(', ')})` : ''}` : '',
    v.steg[n + 1] ? `Nästa steg: ${v.steg[n + 1].text}` : 'Det är sista steget.',
  ]
    .filter(Boolean)
    .join('\n');
}

let timer: number | undefined;
let igang = false;

/** Hämta det som skickats. Nytt öppnas i köksvyn och väcker panelen. */
export async function kokHamta(): Promise<void> {
  const res = await fetch('/skicka', { credentials: 'same-origin', cache: 'no-store' }).catch(() => null);
  if (!res?.ok) return;
  const j = (await res.json().catch(() => null)) as { saker?: Skickat[] } | null;
  if (!j?.saker) return;
  const forsta = !data.sett.length && !data.saker.length;
  const nya = j.saker.filter((x) => !data.sett.includes(x.id));
  data.saker = j.saker;
  data.sett = j.saker.map((x) => x.id);
  if (data.lage && !data.saker.some((x) => x.id === data.lage!.id)) data.lage = null;
  // Första gången panelen startar ska inte gamla saker hoppa upp, bara det som nyss skickats.
  const ny = nya.filter((x) => Date.now() - x.at < (forsta ? 2 * 60_000 : 30 * 60_000))[0];
  if (ny) {
    data.lage = { id: ny.id, steg: 0, portioner: ny.recept?.portioner ?? 4, plockat: [], vy: 'oversikt' };
    spara();
    window.dispatchEvent(new CustomEvent('ch-poke'));
    window.dispatchEvent(new CustomEvent('ch-skickat', { detail: ny }));
    location.hash = '#/kok';
    return;
  }
  spara();
}

export function kokStarta(): void {
  if (igang) return;
  igang = true;
  void kokHamta();
  timer = window.setInterval(() => {
    if (!document.hidden) void kokHamta();
  }, 15_000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void kokHamta();
  });
}

export function kokStoppa(): void {
  window.clearInterval(timer);
  igang = false;
}
