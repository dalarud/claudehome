// Larmet via panelens egen server (Netlify Edge Function), bakom kodspärren.
//
// Huset har inga larmkomponenter än. iPaden vakar med sin kamera när det är larmat
// och rapporterar rörelse hit, med en bild. Härifrån går en notis till familjens
// telefoner (Web Push), och telefonen kan ta ställning: stänga av med larmkoden
// eller starta sirenen på iPaden. Larmläget finns här så att iPad och telefon ser samma.
//
//   GET    /larm                         → { mode, since, by, events, vapidKey, phones, codeSet, siren }
//   POST   /larm/lage {mode, code, by}   → slå på eller av (kräver larmkoden)
//   POST   /larm/kod {hash, old?}        → spara larmkodens hash (byte kräver gamla koden)
//   POST   /larm/handelse {kind, text, image?}  ← iPaden: rörelse, larm, avstängt
//   GET    /larm/bild/:id                → bilden (jpeg)
//   POST   /larm/beslut {id, beslut: 'ok'|'siren', code?}  ← telefonen
//   POST   /larm/sirenen-klar            ← iPaden har spelat sirenen
//   POST   /larm/prenumerera {sub, namn} / DELETE /larm/prenumerera {endpoint}
//   POST   /larm/notis {title, body}     → notis till alla telefoner (utrop, rutiner)
//
// Bilder sparas bara vid rörelse när det är larmat, högst 20 händelser, och raderas efter 48 h.

import { getStore } from '@netlify/blobs';
import { newVapid, sendPush, type PushSub, type Vapid } from '../lib/webpush.ts';

type Mode = 'disarmed' | 'armed_night' | 'armed_away';
interface Ev { id: string; at: number; kind: string; text: string; image: boolean; decided?: string }
interface Phone { sub: PushSub; name: string; at: number }
interface State { mode: Mode; since: number; by: string; codeHash: string; siren: boolean; fails: { n: number; first: number } | null }

const store = () => getStore({ name: 'larm', consistency: 'strong' });
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const rid = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
const LABEL: Record<Mode, string> = { disarmed: 'Larmet är av', armed_night: 'Nattlarm', armed_away: 'Bortalarm' };
const KEEP_MS = 48 * 3600_000;

async function getJson<T>(key: string, fallback: T): Promise<T> {
  return ((await store().get(key, { type: 'json' })) as T | null) ?? fallback;
}

async function state(): Promise<State> {
  return getJson<State>('state', { mode: 'disarmed', since: Date.now(), by: '', codeHash: '', siren: false, fails: null });
}

async function vapid(): Promise<Vapid> {
  const s = store();
  const v = (await s.get('vapid', { type: 'json' })) as Vapid | null;
  if (v) return v;
  const n = await newVapid();
  await s.setJSON('vapid', n, { onlyIfNew: true });
  return ((await s.get('vapid', { type: 'json' })) as Vapid | null) ?? n;
}

async function sha(text: string): Promise<string> {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Larmkoden kontrolleras här också. Fem fel ger en kvarts spärr. */
async function codeOk(st: State, code: string): Promise<true | string> {
  if (!st.codeHash) return 'Ingen larmkod är vald. Välj en på panelen under Inställningar.';
  const now = Date.now();
  if (st.fails && now - st.fails.first < 15 * 60_000 && st.fails.n >= 5) return 'För många fel. Vänta en kvart.';
  if ((await sha('claude-home:' + code)) === st.codeHash) {
    st.fails = null;
    return true;
  }
  st.fails = st.fails && now - st.fails.first < 15 * 60_000 ? { n: st.fails.n + 1, first: st.fails.first } : { n: 1, first: now };
  await store().setJSON('state', st);
  return 'Fel kod.';
}

async function events(): Promise<Ev[]> {
  const list = await getJson<Ev[]>('events', []);
  const now = Date.now();
  const keep = list.filter((e) => now - e.at < KEEP_MS).slice(0, 20);
  if (keep.length !== list.length) {
    for (const e of list) if (!keep.includes(e) && e.image) await store().delete(`img:${e.id}`);
    await store().setJSON('events', keep);
  }
  return keep;
}

async function pushAll(origin: string, data: { title: string; body: string; url?: string; tag?: string }, urgent = false): Promise<number> {
  const phones = await getJson<Phone[]>('phones', []);
  if (!phones.length) return 0;
  const v = await vapid();
  let sent = 0;
  const alive: Phone[] = [];
  for (const p of phones) {
    try {
      const status = await sendPush(p.sub, { ...data, url: data.url ?? '/#/mobil' }, v, origin, urgent ? 'high' : 'normal');
      if (status === 404 || status === 410) continue; // telefonen har slutat ta emot
      alive.push(p);
      if (status < 300) sent++;
    } catch {
      alive.push(p);
    }
  }
  if (alive.length !== phones.length) await store().setJSON('phones', alive);
  return sent;
}

function dataUrlToBytes(d: string): Uint8Array | null {
  const m = d.match(/^data:image\/jpeg;base64,(.+)$/);
  if (!m || m[1].length > 600_000) return null;
  return Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
}

const hhmm = (t: number) => new Date(t).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' });

export default async (req: Request) => {
  const url = new URL(req.url);
  const origin = url.origin;
  const path = url.pathname.replace(/\/+$/, '');
  const body = async () => {
    try {
      return (await req.json()) as Record<string, unknown>;
    } catch {
      return {} as Record<string, unknown>;
    }
  };

  if (path === '/larm' && req.method === 'GET') {
    const st = await state();
    const phones = await getJson<Phone[]>('phones', []);
    return json({
      mode: st.mode, since: st.since, by: st.by, siren: st.siren, codeSet: !!st.codeHash,
      events: await events(), vapidKey: (await vapid()).publicKey, phones: phones.map((p) => p.name),
    });
  }

  if (path === '/larm/lage' && req.method === 'POST') {
    const b = await body();
    const mode = String(b.mode) as Mode;
    if (!(mode in LABEL)) return json({ error: 'Okänt läge.' }, 400);
    const st = await state();
    const ok = await codeOk(st, String(b.code ?? ''));
    if (ok !== true) return json({ error: ok }, 403);
    const by = String(b.by ?? 'panelen').slice(0, 40);
    const was = st.mode;
    Object.assign(st, { mode, since: Date.now(), by, siren: mode === 'disarmed' ? false : st.siren });
    await store().setJSON('state', st);
    if (was !== mode && by !== 'panelen')
      await pushAll(origin, { title: LABEL[mode], body: `${mode === 'disarmed' ? 'Avstängt' : 'Påslaget'} från ${by} ${hhmm(Date.now())}.`, tag: 'lage' });
    return json({ ok: true, mode });
  }

  if (path === '/larm/kod' && req.method === 'POST') {
    const b = await body();
    const hash = String(b.hash ?? '');
    if (!/^[0-9a-f]{64}$/.test(hash)) return json({ error: 'Ogiltig kod.' }, 400);
    const st = await state();
    if (st.codeHash) {
      const ok = await codeOk(st, String(b.old ?? ''));
      if (ok !== true) return json({ error: ok }, 403);
    }
    st.codeHash = hash;
    await store().setJSON('state', st);
    return json({ ok: true });
  }

  if (path === '/larm/handelse' && req.method === 'POST') {
    const b = await body();
    const kind = String(b.kind ?? 'info').slice(0, 20);
    const text = String(b.text ?? '').slice(0, 300);
    const img = typeof b.image === 'string' ? dataUrlToBytes(b.image) : null;
    const ev: Ev = { id: rid(), at: Date.now(), kind, text, image: !!img };
    if (img) await store().set(`img:${ev.id}`, img.buffer as ArrayBuffer);
    const list = await events();
    await store().setJSON('events', [ev, ...list].slice(0, 20));
    const title = kind === 'rorelse' ? 'Rörelse hemma' : kind === 'larm' ? 'LARM hemma' : kind === 'avstangt' ? 'Larmet stängdes av' : 'Claude Home';
    const sent = await pushAll(origin, { title, body: text, url: `/#/mobil?h=${ev.id}`, tag: ev.id }, kind === 'rorelse' || kind === 'larm');
    return json({ ok: true, id: ev.id, sent });
  }

  const bild = path.match(/^\/larm\/bild\/([0-9a-f]{16})$/);
  if (bild && req.method === 'GET') {
    const data = await store().get(`img:${bild[1]}`, { type: 'arrayBuffer' });
    if (!data) return json({ error: 'Bilden finns inte längre.' }, 404);
    return new Response(data, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600' } });
  }

  if (path === '/larm/beslut' && req.method === 'POST') {
    const b = await body();
    const list = await events();
    const ev = list.find((e) => e.id === b.id);
    const st = await state();
    const who = String(b.namn ?? 'telefonen').slice(0, 40);
    if (b.beslut === 'ok') {
      const ok = await codeOk(st, String(b.code ?? ''));
      if (ok !== true) return json({ error: ok }, 403);
      Object.assign(st, { mode: 'disarmed', since: Date.now(), by: who, siren: false });
      await store().setJSON('state', st);
      if (ev) ev.decided = `Stängdes av av ${who}`;
    } else if (b.beslut === 'siren') {
      // Att larma mer kräver ingen kod; att stänga av gör det.
      st.siren = true;
      await store().setJSON('state', st);
      if (ev) ev.decided = `Sirenen startades av ${who}`;
    } else return json({ error: 'Okänt beslut.' }, 400);
    await store().setJSON('events', list);
    await pushAll(origin, { title: b.beslut === 'ok' ? 'Larmet stängdes av' : 'Sirenen startas', body: `${who} tog ställning ${hhmm(Date.now())}.`, tag: 'beslut' });
    return json({ ok: true });
  }

  if (path === '/larm/sirenen-klar' && req.method === 'POST') {
    const st = await state();
    st.siren = false;
    await store().setJSON('state', st);
    return json({ ok: true });
  }

  if (path === '/larm/prenumerera') {
    const b = await body();
    const phones = await getJson<Phone[]>('phones', []);
    if (req.method === 'POST') {
      const sub = b.sub as PushSub | undefined;
      if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth || !/^https:\/\//.test(sub.endpoint)) return json({ error: 'Ogiltig prenumeration.' }, 400);
      const name = String(b.namn ?? 'Telefon').slice(0, 30);
      const next = [...phones.filter((p) => p.sub.endpoint !== sub.endpoint), { sub, name, at: Date.now() }].slice(-10);
      await store().setJSON('phones', next);
      const v = await vapid();
      const status = await sendPush(sub, { title: 'Notiser påslagna', body: `${name} får nu notiser från Claude Home.`, url: '/#/mobil' }, v, origin).catch(() => 0);
      return json({ ok: true, test: status });
    }
    if (req.method === 'DELETE') {
      await store().setJSON('phones', phones.filter((p) => p.sub.endpoint !== b.endpoint));
      return json({ ok: true });
    }
  }

  if (path === '/larm/notis' && req.method === 'POST') {
    const b = await body();
    const title = String(b.title ?? 'Claude Home').slice(0, 60);
    const text = String(b.body ?? '').slice(0, 200);
    if (!text) return json({ error: 'Tomt meddelande.' }, 400);
    return json({ ok: true, sent: await pushAll(origin, { title, body: text, tag: 'notis-' + rid() }) });
  }

  return json({ error: 'Okänd adress.' }, 404);
};

export const config = { path: ['/larm', '/larm/*'] };
