// Panelens sparade läge på servern, så att det inte bara finns i en surfplattas webbläsare:
// Dagboken, behörigheter, enheter, rutiner, regler, upplägget med våningar och rum med mera.
// Alla skärmar (väggpanelen, telefonerna) delar samma läge. Allt ligger bakom kodspärren.
// API-nyckeln och skärmens egna inställningar stannar i varje skärm.
//
//   GET  /data?rev=N              → { rev, same: true } om inget ändrats, annars { rev, at, doc }
//   PUT  /data {set, bort?, kanda?} → lägger skärmens ändringar på, { rev, at, doc }
//   GET  /data/kopior             → { kopior: [{ id, at, typ, text, storlek, rader }] }
//   POST /data/kopia {doc, text}  → sparar en skärms läge som kopia (före första synk)
//   POST /data/aterstall {id}     → återställer en kopia (nuvarande läge sparas först som kopia)
//
// En kopia per dag sparas i 14 dagar.

import { getStore } from '@netlify/blobs';
import { dagSthlm, MAX_STORLEK, rader, rensaKopior, tillampa, type Doc, type Kopia } from '../lib/data';

const store = () => getStore({ name: 'data', consistency: 'strong' });
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

interface Lagrat {
  rev: number;
  at: number;
  doc: Doc;
  /** När läget senast återställdes från en kopia: skärmarna tar då serverns läge rakt av. */
  aterstalld?: number;
}

async function las(): Promise<Lagrat> {
  const v = (await store().get('doc', { type: 'json' })) as Lagrat | null;
  return v && typeof v.rev === 'number' && v.doc ? v : { rev: 0, at: 0, doc: {} };
}

async function kopior(): Promise<Kopia[]> {
  const v = (await store().get('kopior', { type: 'json' })) as Kopia[] | null;
  return Array.isArray(v) ? v : [];
}

async function sparaKopia(doc: Doc, typ: Kopia['typ'], text: string, now: number): Promise<Kopia> {
  const s = store();
  const body = JSON.stringify(doc);
  const k: Kopia = { id: `${typ}-${now.toString(36)}`, at: now, typ, text, storlek: body.length, rader: rader(doc) };
  await s.set(`kopia/${k.id}`, body);
  const { kvar, bort } = rensaKopior([k, ...(await kopior())]);
  for (const id of bort) await s.delete(`kopia/${id}`);
  await s.setJSON('kopior', kvar);
  return k;
}

/** En kopia om dagen, av läget som det var innan dagens första ändring. */
async function dagskopia(nu: Lagrat, now: number): Promise<void> {
  if (!nu.rev) return;
  const dag = dagSthlm(now);
  if ((await kopior()).some((k) => k.typ === 'dag' && dagSthlm(k.at) === dag)) return;
  await sparaKopia(nu.doc, 'dag', `Läget ${dag}`, now);
}

export default async (req: Request): Promise<Response> => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '');
  const now = Date.now();
  try {
    if (path === '/data' && req.method === 'GET') {
      const nu = await las();
      if (url.searchParams.get('rev') === String(nu.rev)) return json({ rev: nu.rev, same: true });
      return json(nu);
    }
    if (path === '/data' && req.method === 'PUT') {
      const text = await req.text();
      if (text.length > MAX_STORLEK) return json({ error: 'För mycket att spara.' }, 413);
      const b = JSON.parse(text) as { set?: Doc; bort?: string[]; kanda?: string[] };
      if (!b.set || typeof b.set !== 'object') return json({ error: 'Inget att spara.' }, 400);
      const nu = await las();
      await dagskopia(nu, now);
      const doc = tillampa(nu.doc, b.set, Array.isArray(b.bort) ? b.bort : [], Array.isArray(b.kanda) ? b.kanda : []);
      if (JSON.stringify(doc).length > MAX_STORLEK) return json({ error: 'För mycket att spara.' }, 413);
      const ut: Lagrat = { rev: nu.rev + 1, at: now, doc, ...(nu.aterstalld ? { aterstalld: nu.aterstalld } : {}) };
      await store().setJSON('doc', ut);
      return json(ut);
    }
    if (path === '/data/kopior' && req.method === 'GET') return json({ kopior: await kopior() });
    if (path === '/data/kopia' && req.method === 'POST') {
      const text = await req.text();
      if (text.length > MAX_STORLEK) return json({ error: 'För stor.' }, 413);
      const b = JSON.parse(text) as { doc?: Doc; text?: string };
      if (!b.doc || typeof b.doc !== 'object') return json({ error: 'Ingen kopia.' }, 400);
      const k = await sparaKopia(b.doc, 'enhet', String(b.text ?? 'En skärms läge').slice(0, 120), now);
      return json({ kopia: k });
    }
    if (path === '/data/aterstall' && req.method === 'POST') {
      const b = (await req.json()) as { id?: string };
      const k = (await kopior()).find((x) => x.id === b.id);
      const doc = k ? ((await store().get(`kopia/${k.id}`, { type: 'json' })) as Doc | null) : null;
      if (!k || !doc) return json({ error: 'Kopian finns inte.' }, 404);
      const nu = await las();
      if (nu.rev) await sparaKopia(nu.doc, 'fore', 'Före återställningen', now);
      const ut: Lagrat = { rev: nu.rev + 1, at: now, doc, aterstalld: now };
      await store().setJSON('doc', ut);
      return json(ut);
    }
    return json({ error: 'Finns inte.' }, 404);
  } catch (e) {
    return json({ error: e instanceof SyntaxError ? 'Trasig förfrågan.' : 'Servern kunde inte spara.' }, e instanceof SyntaxError ? 400 : 500);
  }
};

export const config = { path: ['/data', '/data/*'] };
