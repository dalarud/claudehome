// Familjens telefoner som brygga, och väckarklockan (Netlify Edge Function / Cloudflare).
//
// Apple har inga öppna gränssnitt för Kalender, Påminnelser eller Hitta. I stället kör
// var och en en Genväg i sin egen iPhone som skickar kalendern och inköpslistan hit,
// till en adress med personens nyckel (samma som platsdelningen), och får tillbaka det
// som lagts till på panelen. Ingen Apple-inloggning lämnar telefonen.
//
//   GET    /hem                         → { kalender, handla, vack, synk, now }
//   PUT    /hem/handla {items, known}   ← panelen: hela listan (sammanfogas med telefonernas)
//   POST   /hem/vack {…}                → ny eller ändrad väckarklocka
//   DELETE /hem/vack/:id
//   POST   /hem/vack/:id/stopp {snooze?} → stäng av (eller snooza 9 min) en som ringer
//   POST   /hem/vack/:id/hoppa          → hoppa över nästa gång (eller ångra)
//   POST   /hem/vack/:id/nu             → panelen: dags att ringa (om servern inte hunnit)
//   POST   /hem/vack/:id/prova          → spela ljudet en kort stund nu
//   GET    /hem/genvag/:person          → synkadressen för personens Genväg
//   GET    /hem/fil/:namn-osignerad.shortcut → Genvägen att signera på en Mac (namn: synka, handla, plats)
//   PUT    /hem/fil/:namn               ← den signerade filen (från panelen)
//   GET    /hem/fil/:namn.shortcut      → den signerade filen, för telefonerna
//
//   Öppna (nyckeln i adressen är behörigheten, ingen kaka):
//   POST   /hem/g/:nyckel/synk {kalender?, inkop?, vara?}  ← Genvägarna; svarar {lagg_till: [...], klara: [...], text}
//   GET    /hem/g/:nyckel/handla        → inköpslistan som text (för Siri)
//   POST   /hem/g/:nyckel/handla {vara} → lägg till (för Siri)
//   POST   /hem/g/:nyckel/skicka {url?, text?, ldjson?, data?} → "Skicka till hemmet" (Genväg/bokmärke)
//   GET    /hem/g/:nyckel/kalender.ics → hemmets kalender (det som lagts in på panelen) att prenumerera på
//   PUT    /hem/kalender {events}       ← panelen: dess egna händelser (för prenumerationen)
//   POST   /hem/tabort {date, time, title} ← panelen: ta bort en av telefonernas händelser (görs av
//                                         genvägen Synka hemmet nästa gång, som frågar först)
//   DELETE /hem/tabort {date, time, title} ← ångra innan telefonen hunnit
//   POST   /hem/g/:nyckel/dela[?avsikt=kalender] råa bytes (foto, text, länk) → genvägen Dela till hemmet

import { getStore } from '@netlify/blobs';
import { pushTo } from './larm.ts';
import { spotifyApi } from './spotify.ts';
import {
  cap, efterSynk, taBortNyckel, mergeCalendars, mergeFromPanel, nextDue, nextRing, parseCalendar, splitItems, sthlm, syncPhone,
  type HemEvent, type ShopEntry, type TaBort, type Vack,
} from '../lib/hem-logik.ts';
import { MAX_BILD, sparaSkickat } from './skicka.ts';
import { bildTyp } from '../lib/dela.ts';
import { ics, type HemmetsHandelse } from '../lib/ics.ts';
import { genvag, GENVAG_NAMN, GENVAG_TITEL, GENVAG_VERSION, type GenvagNamn } from '../lib/genvag.ts';

type Person = { id: string; name: string; color: string; token: string };
/** v: genvägens version (2: kan ta bort händelser i telefonen). */
type Sync = { at: number; cal: number; shop: number; seen: string[]; v?: number };

const store = () => getStore({ name: 'hem', consistency: 'strong' });
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const rid = (n = 6) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function getJson<T>(key: string, fallback: T): Promise<T> {
  return ((await store().get(key, { type: 'json' })) as T | null) ?? fallback;
}
const put = (key: string, v: unknown) => store().setJSON(key, v);

async function people(): Promise<Person[]> {
  return ((await getStore({ name: 'plats', consistency: 'strong' }).get('people', { type: 'json' })) as Person[] | null) ?? [];
}

/** En rad i felsökningsloggen (/diag) om det som kommer från telefonerna; aldrig nyckeln eller innehållet. */
async function logga(h: string, d: string): Promise<void> {
  try {
    const s = getStore({ name: 'diag', consistency: 'strong' });
    // Egen nyckel: panelens många rader ska inte trycka ut telefonernas delningar.
    const gamla = ((await s.get('server', { type: 'json' })) as unknown[] | null) ?? [];
    await s.setJSON('server', [...gamla, { t: Date.now(), h, d: d.slice(0, 300), e: 'server' }].slice(-200));
  } catch {
    /* loggen får aldrig stoppa något */
  }
}

/** Sidans egen adress ur HTML (canonical eller og:url), om den står där. */
export function sidansAdress(html: string): string | undefined {
  const m =
    html.match(/<link[^>]+rel=["']canonical["'][^>]*href=["'](https?:[^"']+)["']/i) ??
    html.match(/<link[^>]+href=["'](https?:[^"']+)["'][^>]*rel=["']canonical["']/i) ??
    html.match(/<meta[^>]+property=["']og:url["'][^>]*content=["'](https?:[^"']+)["']/i) ??
    html.match(/<meta[^>]+content=["'](https?:[^"']+)["'][^>]*property=["']og:url["']/i);
  return m?.[1].replace(/&amp;/g, '&');
}

/** Genvägen "Dela till hemmet": tar emot det som delats och lägger det på panelen. */
async function dela(req: Request, url: URL, namn: string): Promise<Response> {
  // Genvägen i delningsmenyn skickar det som delats som en fil: ett foto, en länk
  // (Spotify, Kartor, Safari) eller en text. Allt som inte är en bild läses som text.
  const ct = req.headers.get('content-type') ?? '';
  const b: Record<string, unknown> = ct.includes('json') || ct.includes('urlencoded') ? await body(req) : {};
  const ta = (by: Uint8Array, typ = ct) => {
    if (bildTyp(by)) return void (b.bildBytes = by);
    const borjan = new TextDecoder().decode(by.slice(0, 2000));
    // Safari kan dela hela sidan som HTML: läs den som en sida (receptdata, rubrik, text), inte som text.
    if (/html/i.test(typ) || /^\s*(<!doctype html|<html|<head)/i.test(borjan)) {
      const html = new TextDecoder().decode(by.slice(0, 3_000_000));
      b.html = html;
      b.url ??= sidansAdress(html);
      return;
    }
    // Ett webbarkiv (binär plist) går inte att läsa här; länken i X-Url räcker.
    if (borjan.startsWith('bplist')) return;
    b.text = [b.text, new TextDecoder().decode(by.slice(0, 200_000)).replace(/[\x00-\x08\x0e-\x1f\ufffd]+/g, ' ')].filter(Boolean).join('\n');
  };
  if (ct.includes('multipart')) {
    const f = await req.formData().catch(() => null);
    for (const [k, v] of f ?? []) {
      if (typeof v === 'string') b[k] = v;
      else ta(new Uint8Array(await v.arrayBuffer()), v.type);
    }
  } else if (!ct.includes('json') && !ct.includes('urlencoded')) {
    const by = new Uint8Array(await req.arrayBuffer());
    if (by.length > MAX_BILD) return json({ error: 'För stort.', text: 'Det var för stort att skicka (högst 12 MB).' }, 413);
    ta(by);
  }
  // Genvägen skickar adressen i X-Url: en delad webbsida kommer annars fram som en tom fil.
  const lank = (req.headers.get('x-url') ?? '').trim().split(/\s+/)[0];
  if (/^https?:\/\//i.test(lank) && !b.bildBytes && !b.url) b.url = lank.slice(0, 2000);
  if (url.searchParams.get('avsikt') === 'kalender' || /datum/i.test(req.headers.get('x-avsikt') ?? '')) b.avsikt = 'kalender';
  const sak = await sparaSkickat(b, namn);
  const text = typeof sak === 'string' ? sak : sak.avsikt === 'kalender' ? 'Skickat. Claude letar efter datum, och du godkänner på panelen.' : `”${sak.titel}” visas nu på panelen.`;
  return json(typeof sak === 'string' ? { error: sak, text } : { ok: true, text }, typeof sak === 'string' ? 400 : 200);
}

async function body(req: Request): Promise<Record<string, unknown>> {
  const type = req.headers.get('content-type') ?? '';
  try {
    if (type.includes('form')) return Object.fromEntries((await req.formData()).entries());
    const text = await req.text();
    try {
      const j = JSON.parse(text);
      return j && typeof j === 'object' ? j : { text: String(j) };
    } catch {
      const q = new URLSearchParams(text);
      return [...q.keys()].length && text.includes('=') ? Object.fromEntries(q) : { text };
    }
  } catch {
    return {};
  }
}

/** Genvägar skickar ibland listor som riktiga listor, ibland som text. */
const asText = (v: unknown): string => (Array.isArray(v) ? v.map(String).join('\n') : v == null ? '' : String(v));

// ---- väckarklockan ----------------------------------------------------------

const RAMP_STEPS = 6;
const RAMP_EVERY = 30_000;
const RING_MAX = 45 * 60_000;

/** Den som kör schemat (Cloudflare: Durable Objects alarm). Sätts av worker.ts. */
type Scheduler = (at: number | null) => Promise<void>;
const scheduler = () => (globalThis as unknown as { __hemSchedule?: Scheduler }).__hemSchedule;

async function alarms(): Promise<Vack[]> {
  return getJson<Vack[]>('vack', []);
}
async function saveAlarms(list: Vack[]): Promise<void> {
  await put('vack', list);
  await scheduler()?.(nextDue(list, Date.now()));
}

const startVol = (v: Vack) => (v.ramp ? Math.max(5, Math.round(v.volume * 0.25)) : v.volume);

/** Starta musiken i högtalaren. Svarar med ett fel i klartext om det inte gick. */
async function playSpotify(v: Vack, vol: number): Promise<string | null> {
  if (v.sound.kind !== 'spotify' || !v.speaker) return 'Ingen högtalare vald.';
  const dev = await spotifyApi('me/player/devices');
  if (!dev) return 'Spotify är inte kopplat.';
  if (!dev.ok) return `Spotify svarade ${dev.status}.`;
  const devices = ((await dev.json().catch(() => ({}))) as { devices?: { id: string; name: string }[] }).devices ?? [];
  const want = v.speaker;
  // Cast-högtalares id kan ändras; namnet är stabilare.
  const d = devices.find((x) => x.id === want.id) ?? devices.find((x) => x.name.toLowerCase() === want.name.toLowerCase());
  if (!d) return `${want.name} syns inte för Spotify just nu.`;
  await spotifyApi('me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [d.id], play: false }) });
  await spotifyApi(`me/player/volume?volume_percent=${vol}&device_id=${encodeURIComponent(d.id)}`, { method: 'PUT' });
  const uri = v.sound.uri;
  const isTrack = uri.startsWith('spotify:track:');
  if (!isTrack) await spotifyApi(`me/player/shuffle?state=true&device_id=${encodeURIComponent(d.id)}`, { method: 'PUT' });
  const r = await spotifyApi(`me/player/play?device_id=${encodeURIComponent(d.id)}`, {
    method: 'PUT',
    body: JSON.stringify(isTrack ? { uris: [uri] } : { context_uri: uri }),
  });
  if (!r) return 'Ingen kontakt med Spotify.';
  if (r.status === 403) return 'Spotify kräver Premium för att styra uppspelning.';
  if (!r.ok && r.status !== 202) return `${want.name} svarade inte (Spotify ${r.status}).`;
  // Volymen igen: vissa högtalare tar den först när de spelar.
  await spotifyApi(`me/player/volume?volume_percent=${vol}&device_id=${encodeURIComponent(d.id)}`, { method: 'PUT' });
  return null;
}

async function ring(v: Vack, origin: string, now: number): Promise<void> {
  let err: string | null = null;
  const vol = startVol(v);
  if (v.sound.kind === 'spotify' && v.speaker) err = await playSpotify(v, vol);
  const ok = !err && v.sound.kind === 'spotify' && !!v.speaker;
  v.ring = { at: now, ok, err: err ?? undefined, vol, step: 0, next: ok && v.ramp ? now + RAMP_EVERY : now + RING_MAX };
  if (err) {
    await pushTo(origin, { title: 'Väckarklockan', body: `${v.label || v.time}: ${err} Panelen ringer i stället.`, tag: 'vack-' + v.id }, v.person ?? null, true).catch(() => 0);
  }
}

async function stopSound(v: Vack): Promise<void> {
  if (v.ring?.ok) await spotifyApi('me/player/pause', { method: 'PUT' });
}

/** Allt som är dags: väckningar, snooze och volymsteg. Körs av schemat och av panelen. */
export async function hemTick(origin?: string): Promise<number | null> {
  const list = await alarms();
  const now = Date.now();
  const from = origin ?? (await store().get('origin', { type: 'text' })) ?? '';
  let changed = false;
  for (const v of list) {
    const due = nextRing(v, now - 5 * 60_000);
    if (due && due <= now + 1000) {
      v.fired = due;
      v.snooze = null;
      if (!v.days.length) v.on = false;
      await ring(v, String(from), now);
      changed = true;
    } else if (v.snooze && v.snooze <= now + 1000) {
      v.snooze = null;
      await ring(v, String(from), now);
      changed = true;
    } else if (v.ring?.next && v.ring.next <= now + 1000) {
      if (now - v.ring.at >= RING_MAX) {
        await stopSound(v);
        v.ring = null;
      } else if (v.ring.ok && v.ramp && v.ring.step < RAMP_STEPS) {
        const step = v.ring.step + 1;
        const vol = Math.round(startVol(v) + ((v.volume - startVol(v)) * step) / RAMP_STEPS);
        await spotifyApi(`me/player/volume?volume_percent=${vol}`, { method: 'PUT' });
        v.ring = { ...v.ring, step, vol, next: step < RAMP_STEPS ? now + RAMP_EVERY : v.ring.at + RING_MAX };
      } else v.ring = { ...v.ring, next: v.ring.at + RING_MAX };
      changed = true;
    }
  }
  if (changed) await put('vack', list);
  return nextDue(list, Date.now());
}

function cleanAlarm(b: Record<string, unknown>, old?: Vack): Vack | string {
  const time = String(b.time ?? old?.time ?? '');
  if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(time)) return 'Ange en tid som 06:30.';
  const days = (Array.isArray(b.days) ? b.days : old?.days ?? []).map(Number).filter((d) => d >= 0 && d <= 6);
  const s = (b.sound ?? old?.sound) as Record<string, unknown> | undefined;
  const sound: Vack['sound'] =
    s?.kind === 'spotify' && typeof s.uri === 'string' && /^spotify:(playlist|album|track|artist):[\w]+$/.test(s.uri)
      ? { kind: 'spotify', uri: s.uri, name: String(s.name ?? '').slice(0, 60) }
      : { kind: 'ton', ton: String(s?.ton ?? 'mjuk').slice(0, 20) };
  const sp = (('speaker' in b ? b.speaker : old?.speaker) ?? null) as Record<string, unknown> | null;
  const speaker = sp && typeof sp.name === 'string' ? { id: String(sp.id ?? '').slice(0, 80), name: sp.name.slice(0, 60) } : null;
  return {
    id: old?.id ?? rid(),
    time: time.padStart(5, '0'),
    days: [...new Set(days)].sort(),
    on: b.on === undefined ? old?.on ?? true : !!b.on,
    label: String(b.label ?? old?.label ?? '').slice(0, 30),
    sound,
    speaker: sound.kind === 'spotify' ? speaker : null,
    volume: Math.max(5, Math.min(100, Math.round(Number(b.volume ?? old?.volume ?? 35)))),
    ramp: b.ramp === undefined ? old?.ramp ?? true : !!b.ramp,
    preheat: b.preheat === undefined ? old?.preheat ?? false : !!b.preheat,
    person: typeof b.person === 'string' ? b.person : old?.person ?? null,
    skip: null,
    snooze: old?.snooze ?? null,
    fired: old?.fired ?? null,
    ring: old?.ring ?? null,
  };
}

const pubAlarm = (v: Vack, now: number) => ({ ...v, next: nextRing(v, now) });

// ---- svaret till panelen ------------------------------------------------------

async function overview(now: number) {
  const ps = await people();
  const cals = await Promise.all(ps.map(async (p) => ({ person: p.id, events: await getJson<HemEvent[]>(`kal:${p.id}`, []) })));
  const today = sthlm(now).date;
  const kalender = mergeCalendars(cals).filter((e) => e.date >= today);
  const syncs = await Promise.all(ps.map(async (p) => ({ person: p.id, ...(await getJson<Sync | null>(`synk:${p.id}`, null)) })));
  return {
    now,
    kalender,
    handla: await getJson<ShopEntry[]>('handla', []),
    vack: (await alarms()).map((v) => pubAlarm(v, now)),
    synk: syncs.filter((s) => 'at' in s).map((s) => ({ person: s.person, at: s.at, cal: s.cal, shop: s.shop, v: s.v ?? 1 })),
    tabort: (await Promise.all(ps.map(async (p) => (await getJson<TaBort[]>(`tabort:${p.id}`, [])).map(({ rad: _r, ...x }) => ({ ...x, person: p.id }))))).flat(),
    // En signerad fil av en äldre version räknas som saknad (den behöver signeras om).
    filer: Object.fromEntries(
      await Promise.all(GENVAG_NAMN.map(async (n) => [n, !!(await store().get(`fil:${n}`, { type: 'text' })) && Number((await store().get(`filv:${n}`, { type: 'text' })) ?? 1) >= GENVAG_VERSION[n]])),
    ),
  };
}

export default async (req: Request) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '');
  const parts = path.split('/').slice(2);
  const now = Date.now();

  // ---- från telefonerna (öppet; nyckeln är behörigheten) ----
  if (parts[0] === 'g') {
    const token = parts[1] ?? '';
    const p = token.length >= 32 ? (await people()).find((x) => x.token === token) : undefined;
    if (!p) {
      // Vanligast: genvägen har en gammal adress (personen lades till på nytt). Nyckeln loggas inte.
      await logga('okänd nyckel', `${req.method} /hem/g/…/${parts.slice(2).join('/')}`).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 500));
      return json({ error: 'Okänd nyckel.' }, 404);
    }
    if (parts[2] === 'kalender.ics' && req.method === 'GET') {
      // Telefonens Kalender hämtar den själv var 15:e minut (webcal://).
      const fran = new Date(now - 60 * 86_400_000).toISOString().slice(0, 10);
      const alla = await people();
      // ?bara=mina: det som gäller personen själv, och det som gäller hela familjen (ingen vald).
      const bara = url.searchParams.get('bara') === 'mina';
      const evs = (await getJson<HemmetsHandelse[]>('panelkal', [])).filter((e) => e.date >= fran && (!bara || !e.vem?.length || e.vem.includes(p.id)));
      const vemNamn = Object.fromEntries(alla.map((x) => [x.id, x.name]));
      return new Response(ics(evs, new Date(now), bara ? `Hemmet · ${p.name}` : 'Hemmet', vemNamn), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': 'inline; filename="hemmet.ics"' } });
    }
    if (parts[2] === 'dela' && req.method === 'POST') {
      try {
        const svar = await dela(req, url, p.name);
        await logga('dela', `${p.name} · ${req.headers.get('content-type') ?? 'ingen typ'} · avsikt ${req.headers.get('x-avsikt') ?? '–'} · ${svar.status} ${svar.status === 200 ? '' : await svar.clone().text()}`);
        return svar;
      } catch (err) {
        await logga('dela fel', `${p.name} · ${req.headers.get('content-type') ?? 'ingen typ'} · ${(err as Error).message}`);
        return json({ error: (err as Error).message, text: `Det gick inte att skicka: ${(err as Error).message}` }, 500);
      }
    }
    if (parts[2] === 'skicka' && req.method === 'POST') {
      const form = (req.headers.get('content-type') ?? '').includes('form');
      const b = await body(req);
      // Genvägen skickar det som plockats ur Safari-sidan som en JSON-text i "data".
      if (typeof b.data === 'string') {
        try {
          const d = JSON.parse(b.data);
          if (d && typeof d === 'object') Object.assign(b, d);
        } catch {
          b.text ??= b.data;
        }
      }
      const sak = await sparaSkickat(b, p.name);
      const text = typeof sak === 'string' ? sak : `”${sak.titel}” visas nu på panelen.`;
      await logga('skicka', `${p.name} · ${form ? 'bokmärket' : 'genvägen'} · ${typeof sak === 'string' ? `fel: ${sak}` : `${sak.typ}${b.ldjson ? ' · ldjson' : ''}`}`);
      if (!form) return json(typeof sak === 'string' ? { error: sak, text } : { ok: true, text }, typeof sak === 'string' ? 400 : 200);
      // Bokmärket i Safari: en enkel bekräftelse och sedan tillbaka till sidan.
      const e = text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      return new Response(
        `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Skickat</title><body style="font:20px -apple-system,sans-serif;background:#1f1e1d;color:#f0eee6;display:grid;place-items:center;height:90vh;text-align:center"><div><div style="font-size:56px">${typeof sak === 'string' ? '⚠️' : '✓'}</div><p>${e}</p><p><a href="javascript:history.back()" style="color:#d97757">Tillbaka</a></p></div><script>setTimeout(()=>history.back(),2500)</script>`,
        { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } },
      );
    }

    const list = await getJson<ShopEntry[]>('handla', []);

    if (parts[2] === 'handla') {
      if (req.method === 'GET') {
        const open = list.filter((x) => !x.done).map((x) => x.name);
        return new Response(open.length ? open.join('\n') : 'Inköpslistan är tom.', { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
      }
      if (req.method === 'POST') {
        const b = await body(req);
        const items = splitItems(asText(b.vara ?? b.saker ?? b.text));
        if (!items.length) return json({ error: 'Vad ska läggas till?' }, 400);
        for (const name of items) {
          const hit = list.find((x) => x.name.toLowerCase() === name.toLowerCase());
          if (hit) Object.assign(hit, { done: false, at: now, by: p.name });
          else list.push({ id: rid(), name: cap(name), done: false, at: now, by: p.name });
        }
        await put('handla', list);
        return json({ ok: true, text: `${items.join(', ')} ligger nu på inköpslistan.` });
      }
    }

    if (parts[2] === 'synk' && req.method === 'POST') {
      const b = await body(req);
      const sync = await getJson<Sync>(`synk:${p.id}`, { at: 0, cal: 0, shop: 0, seen: [] });
      const out: Record<string, unknown> = { ok: true, lagg_till: [], klara: [] };
      const said: string[] = [];
      if (typeof b.vara === 'string' || Array.isArray(b.vara)) {
        // Siri: "Handla" → "mjölk och ägg".
        const items = splitItems(asText(b.vara).replace(/\s+och\s+/gi, ','));
        if (!items.length) {
          const open = list.filter((x) => !x.done).map((x) => x.name);
          return json({ ok: true, text: open.length ? `På listan: ${open.join(', ')}.` : 'Inköpslistan är tom.' });
        }
        for (const name of items) {
          const hit = list.find((x) => x.name.toLowerCase() === name.toLowerCase());
          if (hit) Object.assign(hit, { done: false, at: now, by: p.name });
          else list.push({ id: rid(), name: cap(name), done: false, at: now, by: p.name });
        }
        await put('handla', list);
        return json({ ok: true, text: `${items.map((x, i) => (i ? x.toLowerCase() : cap(x))).join(', ').replace(/, ([^,]*)$/, ' och $1')} ligger på inköpslistan.` });
      }
      if (b.v !== undefined) sync.v = Math.max(1, Math.min(9, Number(b.v) || 1));
      if ('kalender' in b) {
        const rader = asText(b.kalender).split(/\r?\n/).filter(Boolean);
        const ko = await getJson<TaBort[]>(`tabort:${p.id}`, []);
        if (ko.length) {
          const { kvar, klara } = efterSynk(ko, rader, now);
          if (klara.length || kvar.length !== ko.length) await put(`tabort:${p.id}`, kvar);
          if (klara.length) await logga('tabort klar', `${p.name} · ${klara.length} borttagna i telefonen`).catch(() => undefined);
          // Det som fortfarande finns tas bort av genvägen efter svaret (den frågar i telefonen först).
          // Genvägen (v 3) slår upp varje händelse i ordboken; äldre jämförde text.
          out.tabort = (sync.v ?? 1) >= 3 ? Object.fromEntries(kvar.map((x) => [taBortNyckel(x.rad), 1])) : kvar.map((x) => x.rad).join('\n');
          if (kvar.length) said.push(`${kvar.length} att ta bort`);
        } else out.tabort = (sync.v ?? 1) >= 3 ? {} : '';
        const events = parseCalendar(asText(b.kalender), now);
        await put(`kal:${p.id}`, events);
        sync.cal = events.length;
        said.push(`${events.length} händelser`);
        const kal = [...new Set(events.map((e) => e.cal).filter(Boolean))];
        await logga('synk', `${p.name} · ${events.length} händelser${kal.length ? ` · ${kal.join(', ')}` : ''} · ${asText(b.kalender).split(/\n/).filter(Boolean).length} rader från telefonen`).catch(() => undefined);
      }
      if ('inkop' in b || 'handla' in b) {
        const r = syncPhone(list, splitItems(asText(b.inkop ?? b.handla)), sync.seen, now, p.name, () => rid());
        await put('handla', r.list);
        sync.seen = r.seen;
        sync.shop = r.list.filter((x) => !x.done).length;
        out.lagg_till = r.add;
        out.klara = r.complete;
        said.push(`inköpslistan (${sync.shop} saker)`);
      }
      sync.at = now;
      await put(`synk:${p.id}`, sync);
      out.text = said.length ? `Synkat: ${said.join(' och ')}.` : 'Inget att synka. Skicka kalender och/eller inkop.';
      return json(out);
    }
    return json({ error: 'Okänd adress.' }, 404);
  }

  // ---- panelen (bakom kodspärren) ----
  if ((await store().get('origin', { type: 'text' })) !== url.origin) await store().set('origin', url.origin);

  if (parts.length === 0 && req.method === 'GET') {
    await hemTick(url.origin).then((n) => scheduler()?.(n));
    return json(await overview(now));
  }

  if (parts[0] === 'kalender' && req.method === 'PUT') {
    const b = await body(req);
    if (!Array.isArray(b.events)) return json({ error: 'Saknar händelserna.' }, 400);
    const evs: HemmetsHandelse[] = (b.events as Record<string, unknown>[])
      .filter((e) => e && typeof e.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(String(e.date)) && typeof e.title === 'string')
      .slice(-500)
      .map((e) => ({ id: String(e.id).slice(0, 40), date: String(e.date), time: /^\d{2}:\d{2}$/.test(String(e.time ?? '')) ? String(e.time) : '', ...(/^\d{2}:\d{2}$/.test(String(e.end ?? '')) ? { end: String(e.end) } : {}), ...(typeof e.plats === 'string' && e.plats ? { plats: e.plats.slice(0, 120) } : {}), ...(Array.isArray(e.vem) && e.vem.length ? { vem: e.vem.map(String).filter((v) => /^[\w-]{1,40}$/.test(v)).slice(0, 8) } : {}), title: String(e.title).slice(0, 200) }));
    await put('panelkal', evs);
    return json({ ok: true, antal: evs.length });
  }

  if (parts[0] === 'tabort' && (req.method === 'POST' || req.method === 'DELETE')) {
    const b = await body(req);
    const date = String(b.date ?? '');
    // Heldagar: telefonen skriver dem ofta 00:00–23:59, panelen utan tid. Samma sak.
    const tid = (t: string | undefined) => (!t || t === '00:00' ? '' : t);
    const time = tid(String(b.time ?? ''));
    const title = String(b.title ?? '').toLowerCase();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !title) return json({ error: 'Vilken händelse?' }, 400);
    const ps = await people();
    const vilka: { id: string; name: string; v: number }[] = [];
    const lika = (x: { date: string; time: string; title: string }) => x.date === date && tid(x.time) === time && x.title.toLowerCase() === title;
    for (const p of ps) {
      const ko = await getJson<TaBort[]>(`tabort:${p.id}`, []);
      if (req.method === 'DELETE') {
        const kvar = ko.filter((x) => !lika(x));
        if (kvar.length !== ko.length) await put(`tabort:${p.id}`, kvar);
        continue;
      }
      // Bara telefoner som faktiskt har händelsen (en delad kalender finns i flera).
      const hit = (await getJson<HemEvent[]>(`kal:${p.id}`, [])).find((e) => !!e.rad && lika(e));
      if (!hit?.rad) continue;
      if (!ko.some((x) => x.rad === hit.rad)) await put(`tabort:${p.id}`, [...ko, { rad: hit.rad, date, time, title: hit.title, at: now }].slice(-50));
      const s = await getJson<Sync | null>(`synk:${p.id}`, null);
      vilka.push({ id: p.id, name: p.name, v: s?.v ?? 1 });
    }
    if (req.method === 'DELETE') return json({ ok: true });
    await logga('tabort', `${vilka.map((x) => x.name).join(', ') || 'ingen telefon'} · ${date}`).catch(() => undefined);
    if (!vilka.length) return json({ error: 'Händelsen finns inte i någon telefons senaste synk. Kör Synka hemmet och försök igen.' }, 404);
    return json({ ok: true, telefoner: vilka });
  }

  if (parts[0] === 'handla' && req.method === 'PUT') {
    const b = await body(req);
    const items = Array.isArray(b.items) ? (b.items as { id: string; name: string; done: boolean }[]) : null;
    if (!items) return json({ error: 'Saknar listan.' }, 400);
    const known = Array.isArray(b.known) ? (b.known as string[]).map(String) : [];
    const next = mergeFromPanel(await getJson<ShopEntry[]>('handla', []), items, known, now);
    await put('handla', next);
    return json({ ok: true, handla: next });
  }

  if (parts[0] === 'fil' && parts[1]) {
    const m = parts[1].match(/^(synka|handla|plats|skicka|dela)(-osignerad)?(\.shortcut)?$/);
    if (!m) return json({ error: 'Okänd fil.' }, 404);
    const namn = m[1] as GenvagNamn;
    // Den osignerade får ett enkelt namn utan mellanslag, så att kommandot på Macen hittar den.
    const file = (data: BodyInit, fname: string) =>
      new Response(data, {
        headers: {
          'content-type': 'application/octet-stream',
          'content-disposition': `attachment; filename="${fname.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(fname)}`,
          'cache-control': 'no-store',
        },
      });
    if (req.method === 'GET' && m[2]) return file(genvag(namn), `${namn}-osignerad.shortcut`);
    if (req.method === 'GET') {
      const b64 = (await store().get(`fil:${namn}`, { type: 'text' })) as string | null;
      if (!b64) return json({ error: 'Genvägen är inte signerad och uppladdad än. Görs en gång från en Mac under Kopplingar › Telefonerna.' }, 404);
      return file(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), `${GENVAG_TITEL[namn]}.shortcut`);
    }
    if (req.method === 'PUT') {
      const buf = new Uint8Array(await req.arrayBuffer());
      if (buf.length < 100 || buf.length > 400_000) return json({ error: 'Filen har fel storlek.' }, 400);
      // Signerade genvägar är Apple Encrypted Archive ("AEA1").
      if (String.fromCharCode(...buf.slice(0, 4)) !== 'AEA1') return json({ error: 'Det är inte en signerad genväg. Kör shortcuts sign på Macen först.' }, 400);
      let bin = '';
      for (let i = 0; i < buf.length; i += 8192) bin += String.fromCharCode(...buf.subarray(i, i + 8192));
      await store().set(`fil:${namn}`, btoa(bin));
      await store().set(`filv:${namn}`, String(GENVAG_VERSION[namn]));
      return json({ ok: true });
    }
    if (req.method === 'DELETE') {
      await store().delete(`fil:${namn}`);
      return json({ ok: true });
    }
  }

  if (parts[0] === 'genvag' && parts[1] && req.method === 'GET') {
    const p = (await people()).find((x) => x.id === parts[1]);
    if (!p) return json({ error: 'Personen finns inte.' }, 404);
    return json({ name: p.name, synk: `${url.origin}/hem/g/${p.token}/synk`, handla: `${url.origin}/hem/g/${p.token}/handla`, plats: `${url.origin}/plats/rapport/${p.token}`, skicka: `${url.origin}/hem/g/${p.token}/skicka`, dela: `${url.origin}/hem/g/${p.token}/dela`, kalender: `webcal://${url.host}/hem/g/${p.token}/kalender.ics` });
  }

  if (parts[0] === 'vack') {
    const list = await alarms();
    if (!parts[1] && req.method === 'POST') {
      const b = await body(req);
      const old = typeof b.id === 'string' ? list.find((x) => x.id === b.id) : undefined;
      const v = cleanAlarm(b, old);
      if (typeof v === 'string') return json({ error: v }, 400);
      if (!old && list.length >= 12) return json({ error: 'Högst tolv väckarklockor.' }, 400);
      const next = old ? list.map((x) => (x.id === v.id ? v : x)) : [...list, v];
      await saveAlarms(next);
      return json({ ok: true, vack: pubAlarm(v, now) });
    }
    const v = list.find((x) => x.id === parts[1]);
    if (!v) return json({ error: 'Väckarklockan finns inte.' }, 404);
    if (!parts[2] && req.method === 'DELETE') {
      await stopSound(v);
      await saveAlarms(list.filter((x) => x.id !== v.id));
      return json({ ok: true });
    }
    if (parts[2] === 'stopp' && req.method === 'POST') {
      const b = await body(req);
      if (b.paus && !v.ring?.ok) await spotifyApi('me/player/pause', { method: 'PUT' });
      await stopSound(v);
      v.ring = null;
      v.snooze = b.snooze ? now + 9 * 60_000 : null;
      await saveAlarms(list);
      return json({ ok: true, snooze: v.snooze });
    }
    if (parts[2] === 'hoppa' && req.method === 'POST') {
      if (v.skip) v.skip = null;
      else v.skip = nextRing(v, now);
      await saveAlarms(list);
      return json({ ok: true, vack: pubAlarm(v, now) });
    }
    if (parts[2] === 'nu' && req.method === 'POST') {
      await hemTick(url.origin).then((n) => scheduler()?.(n));
      return json({ ok: true, vack: (await alarms()).map((x) => pubAlarm(x, Date.now())) });
    }
    if (parts[2] === 'prova' && req.method === 'POST') {
      if (v.sound.kind !== 'spotify' || !v.speaker) return json({ ok: true, panel: true });
      const err = await playSpotify(v, Math.min(v.volume, 30));
      if (err) return json({ error: err }, 409);
      return json({ ok: true });
    }
  }

  return json({ error: 'Okänd adress.' }, 404);
};

export const config = { path: ['/hem', '/hem/*'] };
