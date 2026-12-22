// "Skicka till hemmet": något från telefonen (ett recept, en länk, en text) som panelen visar.
//
//   GET    /skicka                → { saker: [...] } de senaste 20
//   POST   /skicka {url?, text?, ldjson?, html?, titel?} → { ok, sak }
//   PUT    /skicka/:id {recept, original} | {kalender, typ?} | {instruktion} | {plats} → det panelen (Claude) tolkat
//   DELETE /skicka/:id
//   GET    /skicka/bild/:id       → ett foto som skickats
//
//   Bilder: {bild: "data:image/jpeg;base64,…", avsikt?: 'visa'|'kalender'} eller råa bytes via
//   /hem/g/:nyckel/dela. Sparas i bitar (lagringen tar ungefär 2 MB per värde).
//   Spotify-länkar och kartlänkar känns igen och får egna typer.
//
//   Öppet (via hem.ts, nyckeln är behörigheten): POST /hem/g/:nyckel/skicka – samma fält.
//
// Recept läses ur sidans schema.org-data. Sajter som stoppar servern (t.ex. ICA) fungerar
// ändå när telefonen skickar med receptdatan från sidan den har öppen (ldjson eller html).

import { getStore } from '@netlify/blobs';
import { bildTyp, kartLank, KORTLANK, liknarLakemedel, platsUrText, spotifyLank } from '../lib/dela.ts';
import { lasRecept, lasSida, receptUrJson, receptUrText, ren, sidRader, textRader, type Handelse, type Plats, type Recept, type Skickat } from '../lib/recept.ts';

export type { Skickat };


const store = () => getStore({ name: 'skicka', consistency: 'strong' });
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const rid = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

async function lista(): Promise<Skickat[]> {
  return ((await store().get('saker', { type: 'json' })) as Skickat[] | null) ?? [];
}

/** Bara vanliga https-adresser ut på nätet; aldrig något i hemmets eget nät. */
export function tillatenAdress(u: string): URL | null {
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:' || x.port || x.username) return null;
    const h = x.hostname.toLowerCase();
    if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':') || /(^|\.)(local|localhost|lan|home|internal|arpa)$/.test(h)) return null;
    return x;
  } catch {
    return null;
  }
}

async function hamta(u: URL): Promise<string | null> {
  try {
    const res = await fetch(u.href, { headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'sv-SE,sv;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(12_000) });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('html')) return null;
    const text = await res.text();
    return text.slice(0, 3_000_000);
  } catch {
    return null;
  }
}

/** Följ en kort länk (spotify.link, maps.app.goo.gl) och ge adressen den leder till. */
async function folj(u: URL): Promise<string> {
  try {
    const res = await fetch(u.href, { headers: { 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(8_000) });
    void res.body?.cancel();
    return res.url || u.href;
  } catch {
    return u.href;
  }
}

/** Låtens, albumets eller listans namn och omslag (Spotifys öppna oEmbed, ingen inloggning). */
async function spotifyTitel(url: string): Promise<{ titel?: string; bild?: string }> {
  try {
    const res = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(6_000) });
    if (!res.ok) return {};
    const j = (await res.json()) as { title?: string; thumbnail_url?: string };
    return { titel: j.title ? String(j.title).slice(0, 200) : undefined, bild: typeof j.thumbnail_url === 'string' && j.thumbnail_url.startsWith('https://') ? j.thumbnail_url : undefined };
  } catch {
    return {};
  }
}

const BIT = 1_500_000;
export const MAX_BILD = 12_000_000;

/** Spara ett foto i bitar. Ger metadata, eller ett fel att visa. */
export async function sparaBild(bytes: Uint8Array): Promise<Skickat['bild'] | string> {
  const typ = bildTyp(bytes);
  if (!typ) return 'Det där är ingen bild som panelen kan visa (jpeg, png, heic, webp).';
  if (bytes.length > MAX_BILD) return 'Bilden är för stor (högst 12 MB).';
  const id = rid();
  const n = Math.ceil(bytes.length / BIT);
  for (let i = 0; i < n; i++) await store().set(`bild:${id}:${i}`, bytes.slice(i * BIT, (i + 1) * BIT));
  await store().setJSON(`bild:${id}`, { typ, n, storlek: bytes.length });
  return { id, typ, storlek: bytes.length };
}

async function taBortBild(id: string) {
  const m = (await store().get(`bild:${id}`, { type: 'json' })) as { n?: number } | null;
  for (let i = 0; i < (m?.n ?? 0); i++) await store().delete(`bild:${id}:${i}`);
  await store().delete(`bild:${id}`);
}

function base64(s: string): Uint8Array | null {
  const m = s.match(/^data:image\/[a-z+.-]+;base64,(.+)$/i);
  try {
    const bin = atob((m ? m[1] : s).replace(/\s/g, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

const sant = (v: unknown): string => (Array.isArray(v) ? v.map(String).join('\n') : v == null ? '' : String(v));

/** Gör om det telefonen skickat till något panelen kan visa. */
export async function taEmot(b: Record<string, unknown>, fran?: string): Promise<Skickat | string> {
  const text = sant(b.text ?? b.anteckning).trim().slice(0, 20_000);
  const adress = sant(b.url ?? b.lank).trim() || text.match(/https:\/\/[^\s"'<>]+/)?.[0] || '';
  const url = adress ? tillatenAdress(adress) : null;
  const kalla = url?.href ?? '';
  const avsikt = b.avsikt === 'kalender' ? ('kalender' as const) : undefined;
  const bas = { id: rid(), at: Date.now(), ...(fran ? { fran } : {}), ...(kalla ? { url: kalla } : {}), ...(avsikt ? { avsikt } : {}) };

  // 0. Ett foto (från telefonvyn som data-adress, eller råa bytes från genvägen Dela).
  const bytes = b.bildBytes instanceof Uint8Array ? b.bildBytes : typeof b.bild === 'string' && b.bild.length > 100 ? base64(b.bild) : null;
  if (bytes) {
    const bild = await sparaBild(bytes);
    if (typeof bild === 'string') return bild;
    const titel = ren(b.titel) || text.split('\n')[0].slice(0, 80) || (avsikt ? 'Brev att läsa' : 'Foto');
    return { ...bas, typ: 'bild', titel, bild, ...(text ? { text } : {}) };
  }

  // Korta länkar: se vart de leder (Spotify, Google Maps, Apple Kartor).
  const lank = url && KORTLANK.test(url.href) ? await folj(url) : url?.href ?? '';
  // 1a. Spotify: spelas hemma.
  const sp = spotifyLank(lank) ?? spotifyLank(text);
  if (sp) {
    const o = await spotifyTitel(sp.url);
    const titel = o.titel || ren(b.titel) || { track: 'En låt', album: 'Ett album', playlist: 'En spellista', artist: 'En artist', episode: 'Ett avsnitt', show: 'En podd' }[sp.slag];
    return { ...bas, url: sp.url, typ: 'spotify', titel, spotify: { ...sp, titel, ...(o.bild ? { bild: o.bild } : {}) }, ...(text && text !== adress ? { text } : {}) };
  }
  // 1b. En plats från Kartor ("vi ska hit i morgon kl 10").
  const pl = lank ? kartLank(lank) : null;
  if (pl) {
    const plats = platsUrText(text, pl);
    return { ...bas, typ: 'plats', titel: plats.namn, plats, ...(text && text !== adress ? { text } : {}) };
  }


  // 1. Receptdata som telefonen plockat ut ur sidan.
  let ld = b.ldjson;
  if (typeof ld === 'string') {
    try {
      const p = JSON.parse(ld);
      ld = Array.isArray(p) && p.every((x) => typeof x === 'string') ? p : [ld];
    } catch {
      ld = [ld];
    }
  }
  if (Array.isArray(ld) && ld.length) {
    const r = receptUrJson(ld.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).slice(0, 20), kalla);
    if (r) return { ...bas, typ: 'recept', titel: r.namn, recept: r };
  }
  // Sidans synliga text från telefonen (innerText), för sajter som stoppar servern.
  const sidtext = typeof b.sidtext === 'string' ? b.sidtext.slice(0, 60_000) : '';
  // 2. Hela sidan från telefonen, 3. annars hämtar servern den.
  const html = typeof b.html === 'string' && b.html.length > 50 ? b.html.slice(0, 3_000_000) : url ? await hamta(url) : null;
  if (html) {
    const r = lasRecept(html, kalla);
    if (r) return { ...bas, typ: 'recept', titel: r.namn, recept: r };
    const s = lasSida(html, kalla);
    // Bloggar utan schema.org: läs receptet ur texten (sidans rader, eller det telefonen såg).
    const rt = receptUrText(sidtext ? textRader(sidtext) : sidRader(html), s.titel, kalla, s.bild);
    if (rt) return { ...bas, typ: 'recept', titel: rt.namn, recept: rt, sida: s };
    if (s.text || !text) return { ...bas, typ: 'sida', titel: ren(b.titel) || s.titel, sida: s, ...(text && text !== adress ? { text } : {}) };
  }
  if (sidtext) {
    const titel = ren(b.titel) || url?.hostname || 'Från telefonen';
    const rt = receptUrText(textRader(sidtext), titel, kalla);
    const sida = { titel, text: textRader(sidtext).join('\n').slice(0, 20_000), kalla };
    if (rt) return { ...bas, typ: 'recept', titel: rt.namn, recept: rt, sida };
    return { ...bas, typ: 'sida', titel, sida };
  }
  if (url) {
    const titel = ren(b.titel) || text.replace(adress, '').trim() || url.hostname.replace(/^www\./, '');
    return { ...bas, typ: 'sida', titel: titel.slice(0, 200), sida: { titel, text: '', kalla }, ...(text && text !== adress ? { text } : {}) };
  }
  if (text) return { ...bas, typ: 'text', titel: ren(b.titel) || text.split('\n')[0].slice(0, 80), text };
  return 'Skicka en länk, ett foto, ett recept eller en text.';
}

/** Spara och svara (används också av telefonernas öppna adress i hem.ts). */
const MAX_BOK = 300;
/** Receptboken, nyast sparad först. */
async function receptbok(): Promise<Skickat[]> {
  return ((await store().get('receptbok', { type: 'json' })) as Skickat[] | null) ?? [];
}

export async function sparaSkickat(b: Record<string, unknown>, fran?: string): Promise<Skickat | string> {
  const sak = await taEmot(b, fran);
  if (typeof sak === 'string') return sak;
  if (sak.typ !== 'recept' && liknarLakemedel(sak.url, [sak.titel, sak.text, sak.sida?.text].filter(Boolean).join('\n'))) sak.arLakemedel = true;
  const alla = [sak, ...(await lista())];
  await store().setJSON('saker', alla.slice(0, 20));
  const bok = alla.length > 20 ? new Set((await receptbok()).map((x) => x.id)) : new Set<string>();
  for (const gammal of alla.slice(20)) if (gammal.bild && !bok.has(gammal.id)) await taBortBild(gammal.bild.id);
  return sak;
}

export default async (req: Request): Promise<Response> => {
  const parts = new URL(req.url).pathname.replace(/\/+$/, '').split('/').slice(2);
  if (req.method === 'GET' && !parts.length) return json({ saker: await lista(), receptbok: await receptbok() });
  // Receptboken: recept och instruktioner som familjen sparat. Rensas aldrig av sig själv.
  if (parts[0] === 'receptbok') {
    const bok = await receptbok();
    if (req.method === 'GET' && !parts[1]) return json({ receptbok: bok });
    const id = parts[1] ?? '';
    if (req.method === 'PUT' && id) {
      const sak = (await lista()).find((x) => x.id === id) ?? bok.find((x) => x.id === id);
      if (!sak) return json({ error: 'Finns inte.' }, 404);
      if (!sak.recept) return json({ error: 'Bara recept och instruktioner kan sparas i receptboken.' }, 400);
      const ny = [{ ...sak, sparad: Date.now() }, ...bok.filter((x) => x.id !== id)].slice(0, MAX_BOK);
      await store().setJSON('receptbok', ny);
      return json({ ok: true, receptbok: ny });
    }
    if (req.method === 'DELETE' && id) {
      const ny = bok.filter((x) => x.id !== id);
      const borta = bok.find((x) => x.id === id);
      // Bilden behövs inte längre om saken inte heller ligger i flödet.
      if (borta?.bild && !(await lista()).some((x) => x.id === id)) await taBortBild(borta.bild.id);
      await store().setJSON('receptbok', ny);
      return json({ ok: true, receptbok: ny });
    }
    return json({ error: 'Fel metod.' }, 405);
  }
  if (req.method === 'GET' && parts[0] === 'bild' && /^[0-9a-f]{12}$/.test(parts[1] ?? '')) {
    const m = (await store().get(`bild:${parts[1]}`, { type: 'json' })) as { typ: string; n: number; storlek: number } | null;
    if (!m) return json({ error: 'Bilden finns inte.' }, 404);
    const out = new Uint8Array(m.storlek);
    let pos = 0;
    for (let i = 0; i < m.n; i++) {
      const d = (await store().get(`bild:${parts[1]}:${i}`, { type: 'arrayBuffer' })) as ArrayBuffer | null;
      if (!d) return json({ error: 'Bilden är trasig.' }, 500);
      out.set(new Uint8Array(d), pos);
      pos += d.byteLength;
    }
    return new Response(out, { headers: { 'content-type': m.typ, 'cache-control': 'private, max-age=31536000, immutable' } });
  }
  if (req.method === 'POST' && !parts.length) {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const sak = await sparaSkickat(b, typeof b.fran === 'string' ? b.fran.slice(0, 40) : undefined);
    return typeof sak === 'string' ? json({ error: sak }, 400) : json({ ok: true, sak });
  }
  if (req.method === 'PUT' && parts[0]) {
    // Panelen har låtit Claude tolka det: ett enklare recept (originalet sparas), en
    // instruktion, förslag på kalenderhändelser eller en plats. Eller markerat vad som lagts in.
    const b = (await req.json().catch(() => ({}))) as { recept?: Recept; original?: Recept; instruktion?: Recept; kalender?: { sammanfattning?: string; handelser?: Handelse[] }; titel?: string; tillagda?: number[]; plats?: Plats; tolkad?: boolean; arRecept?: boolean; arLakemedel?: boolean };
    const lista2 = await lista();
    const sak = lista2.find((x) => x.id === parts[0]);
    if (!sak) return json({ error: 'Finns inte.' }, 404);
    const okRecept = (r?: Recept) => !!r && Array.isArray(r.steg) && Array.isArray(r.ingredienser);
    if (okRecept(b.recept)) Object.assign(sak, { typ: 'recept', titel: String(b.recept!.namn || sak.titel).slice(0, 200), recept: b.recept, kurerad: true, ...(b.original ? { original: b.original } : {}) });
    else if (okRecept(b.instruktion)) Object.assign(sak, { typ: 'instruktion', titel: String(b.instruktion!.namn || sak.titel).slice(0, 200), recept: b.instruktion, tolkad: true });
    else if (b.kalender && Array.isArray(b.kalender.handelser)) {
      // Bilder behåller sin typ (fotot visas bredvid förslagen).
      Object.assign(sak, { ...(sak.typ === 'bild' ? {} : { typ: 'kalender' }), ...(typeof b.titel === 'string' && b.titel.trim() ? { titel: b.titel.trim().slice(0, 120) } : {}), kalender: { sammanfattning: b.kalender.sammanfattning, handelser: b.kalender.handelser.slice(0, 30), tillagda: [] }, tolkad: true });
    } else if (Array.isArray(b.tillagda) && sak.kalender) sak.kalender.tillagda = b.tillagda.filter((n) => Number.isInteger(n)).slice(0, 30);
    else if (b.plats && typeof b.plats.namn === 'string') Object.assign(sak, { typ: 'plats', titel: b.plats.namn.slice(0, 200), plats: { ...sak.plats, ...b.plats }, tolkad: true });
    else if (b.tolkad) {
      sak.tolkad = true;
      if (b.arRecept === true) sak.arRecept = true;
      if (b.arLakemedel === true) sak.arLakemedel = true;
    }
    else return json({ error: 'Inget att spara.' }, 400);
    await store().setJSON('saker', lista2);
    return json({ ok: true, sak });
  }
  if (req.method === 'DELETE' && parts[0]) {
    const alla = await lista();
    const sak = alla.find((x) => x.id === parts[0]);
    if (sak?.bild && !(await receptbok()).some((x) => x.id === parts[0])) await taBortBild(sak.bild.id);
    await store().setJSON('saker', alla.filter((x) => x.id !== parts[0]));
    return json({ ok: true });
  }
  return json({ error: 'Finns inte.' }, 404);
};

export const config = { path: ['/skicka', '/skicka/*'] };
