// "Skicka till hemmet": något från telefonen (ett recept, en länk, en text) som panelen visar.
//
//   GET    /skicka                → { saker: [...] } de senaste 20
//   POST   /skicka {url?, text?, ldjson?, html?, titel?} → { ok, sak }
//   DELETE /skicka/:id
//
//   Öppet (via hem.ts, nyckeln är behörigheten): POST /hem/g/:nyckel/skicka – samma fält.
//
// Recept läses ur sidans schema.org-data. Sajter som stoppar servern (t.ex. ICA) fungerar
// ändå när telefonen skickar med receptdatan från sidan den har öppen (ldjson eller html).

import { getStore } from '@netlify/blobs';
import { lasRecept, lasSida, receptUrJson, receptUrText, ren, sidRader, textRader, type Recept, type Skickat } from '../lib/recept.ts';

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

const sant = (v: unknown): string => (Array.isArray(v) ? v.map(String).join('\n') : v == null ? '' : String(v));

/** Gör om det telefonen skickat till något panelen kan visa. */
export async function taEmot(b: Record<string, unknown>, fran?: string): Promise<Skickat | string> {
  const text = sant(b.text ?? b.anteckning).trim().slice(0, 20_000);
  const adress = sant(b.url ?? b.lank).trim() || text.match(/https:\/\/[^\s"'<>]+/)?.[0] || '';
  const url = adress ? tillatenAdress(adress) : null;
  const kalla = url?.href ?? '';
  const bas = { id: rid(), at: Date.now(), ...(fran ? { fran } : {}), ...(kalla ? { url: kalla } : {}) };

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
  return 'Skicka en länk, ett recept eller en text.';
}

/** Spara och svara (används också av telefonernas öppna adress i hem.ts). */
export async function sparaSkickat(b: Record<string, unknown>, fran?: string): Promise<Skickat | string> {
  const sak = await taEmot(b, fran);
  if (typeof sak === 'string') return sak;
  await store().setJSON('saker', [sak, ...(await lista())].slice(0, 20));
  return sak;
}

export default async (req: Request): Promise<Response> => {
  const parts = new URL(req.url).pathname.replace(/\/+$/, '').split('/').slice(2);
  if (req.method === 'GET' && !parts.length) return json({ saker: await lista() });
  if (req.method === 'POST' && !parts.length) {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const sak = await sparaSkickat(b, typeof b.fran === 'string' ? b.fran.slice(0, 40) : undefined);
    return typeof sak === 'string' ? json({ error: sak }, 400) : json({ ok: true, sak });
  }
  if (req.method === 'PUT' && parts[0]) {
    // Panelen har låtit Claude göra receptet enklare: spara det (och originalet).
    const b = (await req.json().catch(() => ({}))) as { recept?: Recept; original?: Recept };
    const lista2 = await lista();
    const sak = lista2.find((x) => x.id === parts[0]);
    if (!sak || !b.recept || !Array.isArray(b.recept.steg) || !Array.isArray(b.recept.ingredienser)) return json({ error: 'Finns inte.' }, 404);
    Object.assign(sak, { typ: 'recept', titel: String(b.recept.namn || sak.titel).slice(0, 200), recept: b.recept, kurerad: true, ...(b.original ? { original: b.original } : {}) });
    await store().setJSON('saker', lista2);
    return json({ ok: true, sak });
  }
  if (req.method === 'DELETE' && parts[0]) {
    await store().setJSON('saker', (await lista()).filter((x) => x.id !== parts[0]));
    return json({ ok: true });
  }
  return json({ error: 'Finns inte.' }, 404);
};

export const config = { path: ['/skicka', '/skicka/*'] };
