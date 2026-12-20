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

type Data = { saker: Skickat[]; sett: string[]; lage: KokLage | null; provat?: string[]; visaOriginal?: string };

const NYCKEL = 'ch-kok';
let data: Data = las();
const lyssnare = new Set<() => void>();

function las(): Data {
  try {
    const d = JSON.parse(localStorage.getItem(NYCKEL) ?? '');
    if (d && Array.isArray(d.saker)) return { saker: d.saker, sett: d.sett ?? [], lage: d.lage ?? null, provat: d.provat ?? [] };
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
export const kokAktuell = (): Skickat | null => {
  const x = data.lage ? (data.saker.find((s) => s.id === data.lage!.id) ?? null) : null;
  // "Visa originalet": samma sak men med receptet som det stod på sidan.
  return x && x.original && data.visaOriginal === x.id ? { ...x, recept: x.original } : x;
};

/** Receptet färdigt för vyn: ingredienser för valt antal portioner, steg med timrar och ingredienser. */
export type ReceptVy = {
  r: Recept;
  faktor: number;
  ingr: Ingrediens[];
  rader: string[];
  delar: { mangd: string; namn: string }[];
  /** Rader som är rubriker i listan ("Topping"), inte varor. */
  rubrik: boolean[];
  steg: { rubrik?: string; text: string; timrar: Timer[]; ingr: number[] }[];
};

export function receptVy(r: Recept, portioner?: number): ReceptVy {
  const ingr = r.ingredienser.map(tolkaIngrediens);
  const faktor = r.portioner && portioner ? portioner / r.portioner : 1;
  return {
    r,
    faktor,
    ingr,
    rader: ingr.map((i) => (i.rad.startsWith('#') ? i.rad.replace(/^#+\s*/, '') + ':' : skala(i, faktor))),
    delar: ingr.map((i) => (i.rad.startsWith('#') ? { mangd: '', namn: i.rad.replace(/^#+\s*/, '') } : skalaDelar(i, faktor))),
    rubrik: ingr.map((i) => i.rad.startsWith('#')),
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
    void kureraNasta();
    return;
  }
  spara();
  void kureraNasta();
}

// ---- Claude gör receptet pedagogiskt -------------------------------------------

type Kurator = (kalla: string) => Promise<Omit<Recept, 'kalla' | 'bild'> | null>;
let kurator: Kurator | null = null;
let kurerar = '';

/** Sätts av panelen när Claude finns (nyckel i inställningarna). */
export function kokSattKurator(k: Kurator | null): void {
  kurator = k;
  if (k) void kureraNasta();
}

/** Id för det som Claude arbetar med just nu (visas i köket). */
export const kokKurerar = (): string => kurerar;

const MANGDRAD = /^(ca\.?\s+)?(\d|[½¼¾⅓⅔]|en\s|ett\s)[^\n]{0,40}\b(dl|msk|tsk|krm|g|kg|st|paket|ml|cl|l|nypa)\b/im;
/** Ser sidans text ut som ett recept (minst tre rader med mängder)? */
export function liknarRecept(text: string): boolean {
  return text.split('\n').filter((r) => MANGDRAD.test(r.trim())).length >= 3;
}

function behoverKurering(x: Skickat): boolean {
  if (x.kurerad || x.kureringFel || data.provat?.includes(x.id)) return false;
  if (Date.now() - x.at > 7 * 86_400_000) return false;
  return x.typ === 'recept' || (x.typ === 'sida' && liknarRecept(x.sida?.text ?? ''));
}

async function kureraNasta(): Promise<void> {
  if (!kurator || kurerar) return;
  const x = data.saker.find(behoverKurering);
  if (!x) return;
  kurerar = x.id;
  for (const f of lyssnare) f();
  try {
    const kalla = x.recept
      ? JSON.stringify({ namn: x.recept.namn, portioner: x.recept.portionText ?? x.recept.portioner, tid_minuter: x.recept.minuter, ingredienser: x.recept.ingredienser, steg: x.recept.steg }) +
        (x.sida?.text ? `\n\nSidans text, om något saknas ovan:\n${x.sida.text.slice(0, 12_000)}` : '')
      : `Sidans titel: ${x.titel}\n\n${x.sida?.text ?? x.text ?? ''}`;
    const k = await kurator(kalla);
    data.provat = [...(data.provat ?? []), x.id].slice(-50);
    if (!k) return;
    const recept: Recept = { ...k, bild: x.recept?.bild ?? x.sida?.bild, kalla: x.recept?.kalla ?? x.url ?? '' };
    const res = await fetch(`/skicka/${encodeURIComponent(x.id)}`, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ recept, ...(x.recept ? { original: x.recept } : {}) }),
    }).catch(() => null);
    const j = res?.ok ? ((await res.json().catch(() => null)) as { sak?: Skickat } | null) : null;
    const ny: Skickat = j?.sak ?? { ...x, typ: 'recept', titel: recept.namn, recept, kurerad: true, ...(x.recept ? { original: x.recept } : {}) };
    data.saker = data.saker.map((s) => (s.id === x.id ? ny : s));
    // Ändrade Claude antalet portioner och ingen har rört dem: följ med.
    if (data.lage?.id === x.id && recept.portioner && data.lage.portioner === (x.recept?.portioner ?? 4)) data.lage.portioner = recept.portioner;
  } catch {
    data.provat = [...(data.provat ?? []), x.id].slice(-50);
  } finally {
    kurerar = '';
    spara();
    void kureraNasta();
  }
}

/** Visa originalet eller Claudes enklare version. */
export function kokVisaOriginal(id: string, original: boolean): void {
  data.visaOriginal = original ? id : '';
  spara();
}
export const kokVisarOriginal = (id: string): boolean => data.visaOriginal === id;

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
