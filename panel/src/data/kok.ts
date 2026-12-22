import { diag } from './diag';
// Köket: det som skickats från telefonerna ("Skicka till hemmet") och receptet som lagas just nu.
// Panelen frågar servern var 15:e sekund. Något nytt öppnas direkt i köksvyn (#/kok).
// Läget (vilket steg, portioner, vad som plockats fram) sparas på plattan.

import type { Handelse, Plats, Recept, Skickat } from '../../netlify/lib/recept';
import type { Tolkning } from './claude';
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

type Data = {
  saker: Skickat[];
  sett: string[];
  lage: KokLage | null;
  provat?: string[];
  visaOriginal?: string;
  /** Foton som visas i vilans bildram (id för det som skickats). */
  bildram?: string[];
  /** Påminnelser om att åka (och förvärma bilen): id → tidpunkt. */
  paminn?: { id: string; at: number }[];
  /** Det som öppnats på panelen (resten räknas som nytt i menyn). */
  oppnade?: string[];
  /** Receptboken: sparat för gott, från servern. */
  bok?: Skickat[];
};

const NYCKEL = 'ch-kok';
let data: Data = las();
const lyssnare = new Set<() => void>();

function las(): Data {
  try {
    const d = JSON.parse(localStorage.getItem(NYCKEL) ?? '');
    if (d && Array.isArray(d.saker)) return { saker: d.saker, sett: d.sett ?? [], lage: d.lage ?? null, provat: d.provat ?? [], bildram: d.bildram ?? [], paminn: d.paminn ?? [], oppnade: d.oppnade ?? d.saker.map((x: Skickat) => x.id), bok: d.bok ?? [] };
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
  const x = data.lage ? (alla().find((s) => s.id === data.lage!.id) ?? null) : null;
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

/** Flödet och receptboken (det som bara finns i boken sist). */
function alla(): Skickat[] {
  const bok = data.bok ?? [];
  return [...data.saker, ...bok.filter((b) => !data.saker.some((x) => x.id === b.id))];
}

export const kokReceptbok = (): Skickat[] => data.bok ?? [];
export const kokIReceptboken = (id: string): boolean => (data.bok ?? []).some((x) => x.id === id);

/** Spara i receptboken, eller ta bort därifrån. */
export async function kokSpara(id: string, pa: boolean): Promise<string | null> {
  const res = await fetch(`/skicka/receptbok/${encodeURIComponent(id)}`, { method: pa ? 'PUT' : 'DELETE', credentials: 'same-origin' }).catch(() => null);
  const j = (await res?.json().catch(() => null)) as { receptbok?: Skickat[]; error?: string } | null;
  if (!res?.ok || !j?.receptbok) return j?.error ?? 'Det gick inte att spara.';
  data.bok = j.receptbok;
  if (!pa && data.lage?.id === id && !data.saker.some((x) => x.id === id)) data.lage = null;
  spara();
  return null;
}

export function kokOppna(id: string, vy: KokLage['vy'] = 'oversikt') {
  const s = alla().find((x) => x.id === id);
  if (!s) return;
  const samma = data.lage?.id === id;
  data.lage = samma ? { ...data.lage!, vy } : { id, steg: 0, portioner: s.recept?.portioner ?? 4, plockat: [], vy };
  if (!(data.oppnade ?? []).includes(id)) data.oppnade = [...(data.oppnade ?? []), id].slice(-60);
  spara();
}

/** Flödet från telefonerna i grupper, i den ordning de visas. */
export const KATEGORIER = [
  ['recept', 'Recept'],
  ['kalender', 'Datum'],
  ['instruktion', 'Gör så här'],
  ['bild', 'Foton'],
  ['musik', 'Musik'],
  ['plats', 'Platser'],
  ['ovrigt', 'Länkar och lappar'],
] as const;
export type Kategori = (typeof KATEGORIER)[number][0];

export function kokKategori(x: Skickat): Kategori {
  if (x.kalender) return 'kalender';
  if (x.typ === 'recept' || (x.typ === 'sida' && x.recept)) return 'recept';
  if (x.typ === 'instruktion') return 'instruktion';
  if (x.typ === 'bild') return 'bild';
  if (x.typ === 'spotify') return 'musik';
  if (x.typ === 'plats') return 'plats';
  return 'ovrigt';
}

export const kokArOlast = (id: string): boolean => !(data.oppnade ?? []).includes(id);

/** Hur många som inte öppnats på panelen än. */
export const kokOlasta = (): number => data.saker.filter((x) => !(data.oppnade ?? []).includes(x.id)).length;

/** "2 recept, 1 brev med datum, 3 foton" för kortet i Familjen. */
export function kokSammanfattning(): string {
  if (!data.saker.length) return 'Dela › Dela till hemmet på telefonen, så hamnar det här';
  const n: Partial<Record<Kategori, number>> = {};
  for (const x of data.saker) n[kokKategori(x)] = (n[kokKategori(x)] ?? 0) + 1;
  const ord: Record<Kategori, [string, string]> = { recept: ['recept', 'recept'], kalender: ['brev med datum', 'brev med datum'], instruktion: ['instruktion', 'instruktioner'], bild: ['foto', 'foton'], musik: ['låt eller lista', 'låtar och listor'], plats: ['plats', 'platser'], ovrigt: ['länk eller lapp', 'länkar och lappar'] };
  const olasta = kokOlasta();
  return KATEGORIER.filter(([k]) => n[k]).map(([k]) => `${n[k]} ${ord[k][n[k] === 1 ? 0 : 1]}`).join(', ') + (olasta ? ` · ${olasta} nytt` : '');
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
  if (data.lage?.id === id && !kokIReceptboken(id)) data.lage = null;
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
  if (s.kalender) return `Panelen visar ${s.kalender.handelser.length} datum som Claude hittat i ”${s.titel}”; familjen godkänner själva på skärmen vad som läggs in.`;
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
  const j = (await res.json().catch(() => null)) as { saker?: Skickat[]; receptbok?: Skickat[] } | null;
  if (!j?.saker) return;
  if (j.receptbok) data.bok = j.receptbok;
  const forsta = !data.sett.length && !data.saker.length;
  const nya = j.saker.filter((x) => !data.sett.includes(x.id));
  data.saker = j.saker;
  data.sett = j.saker.map((x) => x.id);
  if (data.lage && !alla().some((x) => x.id === data.lage!.id)) data.lage = null;
  // Första gången panelen startar ska inte gamla saker hoppa upp, bara det som nyss skickats.
  const ny = nya.filter((x) => Date.now() - x.at < (forsta ? 2 * 60_000 : 30 * 60_000))[0];
  if (ny) {
    data.lage = { id: ny.id, steg: 0, portioner: ny.recept?.portioner ?? 4, plockat: [], vy: 'oversikt' };
    spara();
    window.dispatchEvent(new CustomEvent('ch-poke'));
    window.dispatchEvent(new CustomEvent('ch-skickat', { detail: ny }));
    // Från apoteket eller 1177: rakt till Läkemedel, där Claude läser av det.
    location.hash = ny.arLakemedel ? '#/lakemedel' : '#/kok';
    void kureraNasta();
    return;
  }
  spara();
  void kureraNasta();
  kollaPaminnelser();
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
  return x.typ === 'recept' || (x.typ === 'sida' && (x.arRecept || liknarRecept(x.sida?.text ?? '')));
}

async function kureraNasta(): Promise<void> {
  if (kurerar) return;
  const t = tolkare ? data.saker.find(behoverTolkning) : undefined;
  if (t) return tolkaNasta(t);
  if (!kurator) return;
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
  } catch (err) {
    diag('tolka fel', `${x.id} · ${(err as Error).message}`.slice(0, 200));
    data.provat = [...(data.provat ?? []), x.id].slice(-50);
  } finally {
    kurerar = '';
    spara();
    void kureraNasta();
  }
}

// ---- Claude läser brev, bilder och texter ------------------------------------------

type Tolkare = (kalla: { text?: string; bild?: string }, avsikt?: 'kalender') => Promise<Tolkning | null>;
let tolkare: Tolkare | null = null;

/** Sätts av panelen när Claude finns. */
export function kokSattTolkare(t: Tolkare | null): void {
  tolkare = t;
  if (t) void kureraNasta();
}

/** Ska Claude läsa det här? Texter, sidor som inte är recept, och bilder när någon bett om datum. */
export function behoverTolkning(x: Skickat): boolean {
  if (x.tolkad || x.kurerad || x.kureringFel || x.arLakemedel || data.provat?.includes(x.id)) return false;
  if (Date.now() - x.at > 7 * 86_400_000) return false;
  if (x.typ === 'text') return (x.text ?? '').trim().length >= 8;
  // Alla foton: Claude ser om det är ett brev, en inbjudan eller en instruktion, annars förblir det ett foto.
  if (x.typ === 'bild') return true;
  if (x.typ === 'sida') return !liknarRecept(x.sida?.text ?? '') && (x.avsikt === 'kalender' || (x.sida?.text ?? '').length > 60);
  return false;
}

/** Fotot som jpeg i base64 (högst 1600 px), för Claude. */
export async function bildSomJpeg(id: string): Promise<string | null> {
  const res = await fetch(`/skicka/bild/${id}`, { credentials: 'same-origin' }).catch(() => null);
  if (!res?.ok) return null;
  const url = URL.createObjectURL(await res.blob());
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85).split(',')[1] ?? null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function sparaPaServern(id: string, b: unknown): Promise<Skickat | null> {
  const res = await fetch(`/skicka/${encodeURIComponent(id)}`, { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).catch(() => null);
  const j = res?.ok ? ((await res.json().catch(() => null)) as { sak?: Skickat } | null) : null;
  return j?.sak ?? null;
}

/** Tolkningen som ändring av det som skickats (samma som servern gör). */
export function medTolkning(x: Skickat, t: Tolkning): { sak: Skickat; put: Record<string, unknown> } {
  if (t.typ === 'kalender') {
    const kalender = { sammanfattning: t.sammanfattning, handelser: t.handelser as Handelse[], tillagda: [] };
    const titel = t.titel && (x.typ !== 'bild' || /^(Foto|Brev att läsa)$/.test(x.titel)) ? t.titel : x.titel;
    return { sak: { ...x, ...(x.typ === 'bild' ? {} : { typ: 'kalender' as const }), titel, kalender, tolkad: true }, put: { kalender, titel } };
  }
  if (t.typ === 'instruktion') {
    const r: Recept = { namn: t.namn, ...(t.minuter ? { minuter: t.minuter } : {}), ingredienser: t.behover, steg: t.steg, ...(t.tips ? { tips: t.tips } : {}), kalla: x.url ?? '', ...(x.sida?.bild ? { bild: x.sida.bild } : {}) };
    return { sak: { ...x, typ: 'instruktion', titel: r.namn, recept: r, tolkad: true }, put: { instruktion: r } };
  }
  if (t.typ === 'plats') {
    const plats: Plats = { ...x.plats, namn: t.namn, ...(t.adress ? { adress: t.adress } : {}), ...(t.nar ? { nar: t.nar } : {}) };
    return { sak: { ...x, typ: 'plats', titel: t.namn, plats, tolkad: true }, put: { plats } };
  }
  // Ett recept som inte såg ut som ett: låt receptläsningen ta det.
  if (t.typ === 'recept') return { sak: { ...x, tolkad: true, arRecept: true }, put: { tolkad: true, arRecept: true } };
  if (t.typ === 'lakemedel') return { sak: { ...x, tolkad: true, arLakemedel: true }, put: { tolkad: true, arLakemedel: true } };
  return { sak: { ...x, tolkad: true }, put: { tolkad: true } };
}

async function tolkaNasta(x: Skickat): Promise<void> {
  kurerar = x.id;
  for (const f of lyssnare) f();
  try {
    const bild = x.typ === 'bild' && x.bild ? await bildSomJpeg(x.bild.id) : undefined;
    const text = [x.titel !== 'Foto' && x.titel !== 'Brev att läsa' ? x.titel : '', x.text, x.sida?.text].filter(Boolean).join('\n\n');
    data.provat = [...(data.provat ?? []), x.id].slice(-50);
    if (x.typ === 'bild' && !bild) return void diag('tolka fel', `${x.id} · bilden gick inte att hämta`);
    diag('tolka', `${x.id} · ${x.typ}${x.avsikt ? ' · ' + x.avsikt : ''}`);
    const t = await tolkare!({ text: text || undefined, ...(bild ? { bild } : {}) }, x.avsikt === 'kalender' ? 'kalender' : undefined);
    diag('tolka svar', `${x.id} · ${t ? t.typ + (t.typ === 'kalender' ? ` · ${t.handelser.length} datum` : '') : 'oläsbart'}`);
    if (!t) return;
    const { sak, put } = medTolkning(x, t);
    if (t.typ === 'recept') data.provat = (data.provat ?? []).filter((id) => id !== x.id);
    const ny = (await sparaPaServern(x.id, put)) ?? sak;
    data.saker = data.saker.map((s) => (s.id === x.id ? ny : s));
    // Blev det något att göra (förslag, instruktion, plats) och står det öppet: visa det.
    if (data.lage?.id === x.id && (ny.recept || ny.kalender || ny.plats)) data.lage = { ...data.lage, steg: 0, vy: 'oversikt', portioner: ny.recept?.portioner ?? data.lage.portioner };
  } catch {
    data.provat = [...(data.provat ?? []), x.id].slice(-50);
  } finally {
    kurerar = '';
    spara();
    void kureraNasta();
  }
}

/** Händelserna (index) som lagts in i kalendern; sparas så att samma inte läggs in två gånger. */
export async function kokTillagda(id: string, index: number[]): Promise<void> {
  const x = data.saker.find((s) => s.id === id);
  if (!x?.kalender) return;
  const tillagda = [...new Set([...(x.kalender.tillagda ?? []), ...index])];
  x.kalender = { ...x.kalender, tillagda };
  spara();
  await sparaPaServern(id, { tillagda });
}

/** Platsen fick koordinater på panelen (sökning på adressen). Sparas bara här. */
export function kokPlatsKoordinater(id: string, lat: number, lon: number): void {
  const x = data.saker.find((s) => s.id === id);
  if (!x?.plats) return;
  x.plats = { ...x.plats, lat, lon };
  spara();
}

// ---- Bildramen i vilan ----------------------------------------------------------

export const kokIBildram = (id: string): boolean => !!data.bildram?.includes(id);
export function kokBildram(id: string, pa: boolean): void {
  data.bildram = pa ? [id, ...(data.bildram ?? []).filter((x) => x !== id)].slice(0, 30) : (data.bildram ?? []).filter((x) => x !== id);
  spara();
}
/** Foton för vilan: de som lagts i bildramen, och nya foton från de senaste tre dygnen. */
export function kokRamBilder(nu = Date.now()): { id: string; src: string; titel: string }[] {
  return data.saker
    .filter((x) => x.typ === 'bild' && x.bild && x.avsikt !== 'kalender' && (data.bildram?.includes(x.id) || nu - x.at < 3 * 86_400_000))
    .map((x) => ({ id: x.id, src: `/skicka/bild/${x.bild!.id}`, titel: x.titel }));
}

// ---- Påminnelse om att åka ------------------------------------------------------

export const kokPaminnelse = (id: string): number | null => data.paminn?.find((p) => p.id === id)?.at ?? null;
export function kokPaminn(id: string, at: number | null): void {
  data.paminn = (data.paminn ?? []).filter((p) => p.id !== id);
  if (at) data.paminn.push({ id, at });
  spara();
}
/** Är det dags: öppna platsen och väck panelen (förvärmningen kräver ändå ett tryck). */
function kollaPaminnelser(): void {
  const nu = Date.now();
  const dags = (data.paminn ?? []).find((p) => p.at <= nu);
  if (!dags) return;
  data.paminn = (data.paminn ?? []).filter((p) => p !== dags);
  if (nu - dags.at > 30 * 60_000 || !data.saker.some((x) => x.id === dags.id)) return spara();
  data.lage = { id: dags.id, steg: 0, portioner: 4, plockat: [], vy: 'oversikt' };
  spara();
  window.dispatchEvent(new CustomEvent('ch-poke'));
  window.dispatchEvent(new CustomEvent('ch-dags-att-aka', { detail: dags.id }));
  location.hash = '#/kok';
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

/** Be Claude leta datum i ett foto eller en sida som först bara visades. */
export function kokHittaDatum(id: string): boolean {
  const x = data.saker.find((s) => s.id === id);
  if (!x || !tolkare) return false;
  x.avsikt = 'kalender';
  x.tolkad = false;
  data.provat = (data.provat ?? []).filter((p) => p !== id);
  spara();
  void kureraNasta();
  return true;
}
export const kokKanTolka = (): boolean => !!tolkare;
