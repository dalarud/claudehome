// Claude på panelens server: reseplanering som fungerar både på panelen och i
// telefonen. Nyckeln skickas hit från panelens inställningar när familjen själv
// trycker på det (Kopplingar › Claude) och ligger bakom kodspärren (gate.ts).
//
//   GET    /claude/status            → { configured, model }
//   PUT    /claude/nyckel {key, model}
//   DELETE /claude/nyckel
//   POST   /claude/resa {request, from: {lat, lon, name?}, now?}
//          → NDJSON: {"steg": "…"} medan Claude arbetar, sist {"plan": {…}} eller {"fel": "…"}
//   POST   /claude/fraga {fraga, pos, kvar: [[lat,lon]…], kvarS, stopp: [namn…], kmh}
//          → {tal, forslag: {name, lat, lon, stay?, why?} | null}   (under färd, kort svar)
//
// Claude planerar men styr ingenting: planen visas för familjen, och körningen
// startas av dem. Platser som föreslås kommer från verktygen (OpenStreetMap m.fl.).

import Anthropic from '@anthropic-ai/sdk';
import type { BetaContentBlock, BetaMessageParam, BetaToolUnion } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { getStore } from '@netlify/blobs';
import { placesAlong, sample, type Kind, type P } from '../lib/platser';
import { trafficFor } from './resa';

const store = () => getStore({ name: 'claude', consistency: 'strong' });
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const TZ = 'Europe/Stockholm';
const fmt = (t: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, ...o }).format(new Date(t));
const clock = (t: number) => fmt(t, { hour: '2-digit', minute: '2-digit' });
const dayText = (t: number) => fmt(t, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** "2026-12-18T08:30" i svensk tid → ms. */
export function localToMs(s: string): number | null {
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  // Svensk tid är UTC+1 eller UTC+2; välj den som ger samma klockslag.
  for (const off of [1, 2]) {
    const t = guess - off * 3600_000;
    if (clock(t) === `${m[4]}:${m[5]}`) return t;
  }
  return guess - 3600_000;
}

const SYSTEM = `Du är Claude i familjens hemmapanel "Claude Home" (villa i Norrahammar, Jönköping). Här hjälper du familjen att planera bilresor.
Svara på svenska. Du planerar; familjen bestämmer och kör. Du styr ingenting i bilen eller huset.

Så arbetar du:
- Börja med att ta fram vägen (rutt). Använd tidpunkterna i svaret för att veta var bilen är vid olika klockslag.
- Sök stopp med platser_langs i rätt del av resan (klockslag) och med rätt sökord. Föreslå bara platser som verktygen gav dig, med deras koordinater. Hitta aldrig på namn, öppettider eller händelser.
- Räkna in stoppens längd i tiderna efteråt. Mat med barn tar ofta 40–50 minuter, ett bad 1–2 timmar, en paus 15 minuter.
- Elbil: räkna räckvidden själv utifrån bilens läge (kyla tar 15–30 procent). Planera laddning i god tid med snabbladdare (CCS), helst samtidigt som maten. Säg ifall bilen behöver laddas hemma först.
- Tänk på tiden på dygnet och veckodagen: rusningstrafik runt större städer, helger, mörker. Se efter väder och Trafikverkets läge längs vägen och säg till om något påverkar.
- Väg in årstiden. Utomhusbad är sällan rimligt när det är kallt; föreslå då inomhusbad eller äventyrsbad och säg varför.
- Egna idéer: ta med en eller två bara om de verkligen tillför något som familjen troligen inte tänkt på (till exempel en sevärdhet precis vid vägen när barnen behöver röra på sig, eller att ladda där maten ändå äts). Ofta är det bäst att inte ha några.
- Var effektiv: några få, välriktade verktygsanrop. När planen håller, lämna den med lamna_reseplan och skriv inget annat efter.`;

const TOOLS: BetaToolUnion[] = [
  {
    name: 'sok_plats',
    description: 'Sök en ort, adress eller plats och få koordinater. Använd för resmålet och för platser familjen nämner.',
    input_schema: { type: 'object', properties: { fraga: { type: 'string', description: 'T.ex. "Falun" eller "Lugnet, Falun"' } }, required: ['fraga'], additionalProperties: false },
  },
  {
    name: 'rutt',
    description:
      'Räkna fram bilvägen genom punkterna i ordning (start, eventuella stopp, mål) med avresetid. Svarar med restid utan stopp och trafik, sträcka, vägar, alternativ (bara mellan två punkter) och var bilen är vid olika klockslag (ort och koordinater). Svaret har ett rutt_id att använda i andra verktyg.',
    input_schema: {
      type: 'object',
      properties: {
        punkter: { type: 'array', items: { type: 'object', properties: { lat: { type: 'number' }, lon: { type: 'number' } }, required: ['lat', 'lon'], additionalProperties: false }, minItems: 2, maxItems: 8 },
        avresa: { type: 'string', description: 'Lokal svensk tid, "ÅÅÅÅ-MM-DDTHH:MM"' },
      },
      required: ['punkter', 'avresa'],
      additionalProperties: false,
    },
  },
  {
    name: 'platser_langs',
    description:
      'Hitta platser nära en uträknad väg: mat (restauranger och snabbmat), bad (badplatser, stränder, inomhusbad, äventyrsbad), laddning (laddstationer), sevardhet, rast (rastplatser). Begränsa till den del av resan där stoppet passar, med klockslag. "sok" filtrerar på namn/kök, t.ex. "McDonald\'s, Sibylla, Max, burger, pizza".',
    input_schema: {
      type: 'object',
      properties: {
        rutt_id: { type: 'string' },
        typ: { type: 'string', enum: ['mat', 'bad', 'laddning', 'sevardhet', 'rast'] },
        fran_klockan: { type: 'string', description: 'HH:MM, tidigast' },
        till_klockan: { type: 'string', description: 'HH:MM, senast' },
        sok: { type: 'string' },
        radie_km: { type: 'number', description: 'Hur långt från vägen, 1–15 km. Standard 3.' },
      },
      required: ['rutt_id', 'typ'],
      additionalProperties: false,
    },
  },
  {
    name: 'vader',
    description: 'Väderprognos (temperatur, nederbörd, snö, vind) för platser och tider, t.ex. vid ett badstopp eller längs vägen.',
    input_schema: {
      type: 'object',
      properties: { punkter: { type: 'array', items: { type: 'object', properties: { lat: { type: 'number' }, lon: { type: 'number' }, tid: { type: 'string', description: 'ÅÅÅÅ-MM-DDTHH:MM' } }, required: ['lat', 'lon', 'tid'], additionalProperties: false }, minItems: 1, maxItems: 6 } },
      required: ['punkter'],
      additionalProperties: false,
    },
  },
  {
    name: 'trafiklage',
    description: 'Trafikverkets läge just nu längs vägen: olyckor, vägarbeten, väglag och vägytans temperatur. Gäller nuläget, inte framtiden.',
    input_schema: { type: 'object', properties: { rutt_id: { type: 'string' } }, required: ['rutt_id'], additionalProperties: false },
  },
  {
    name: 'lamna_reseplan',
    description: 'Lämna den färdiga reseplanen till familjen. Stoppen i ordning, sist resmålet (typ "mal").',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        titel: { type: 'string', description: 'Kort, t.ex. "Till Falun i morgon"' },
        sammanfattning: { type: 'string', description: 'Två–tre meningar: upplägget och det viktigaste att veta.' },
        avresa: { type: 'string', description: 'ÅÅÅÅ-MM-DDTHH:MM' },
        framme: { type: 'string', description: 'ÅÅÅÅ-MM-DDTHH:MM' },
        stopp: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              namn: { type: 'string' },
              typ: { type: 'string', enum: ['mat', 'bad', 'laddning', 'sevardhet', 'paus', 'mal'] },
              lat: { type: 'number' },
              lon: { type: 'number' },
              ankomst: { type: 'string', description: 'HH:MM' },
              minuter: { type: 'integer', description: 'Hur länge man stannar (0 för målet)' },
              varfor: { type: 'string', description: 'En mening om varför just här.' },
            },
            required: ['namn', 'typ', 'lat', 'lon', 'ankomst', 'minuter', 'varfor'],
            additionalProperties: false,
          },
        },
        tips: { type: 'array', items: { type: 'string' }, description: 'Egna idéer, 0–2. Bara om de verkligen tillför något.' },
        varningar: { type: 'array', items: { type: 'string' }, description: 'Sådant som kan påverka resan: väder, väglag, trafik, laddning.' },
      },
      required: ['titel', 'sammanfattning', 'avresa', 'framme', 'stopp', 'tips', 'varningar'],
      additionalProperties: false,
    },
  },
];

// ---- verktygen ---------------------------------------------------------------------
interface RouteMem {
  coords: P[];
  durationS: number;
  depart: number;
}

type OsrmRoute = { duration: number; distance: number; geometry: { coordinates: [number, number][] }; legs: { duration: number; distance: number; steps?: { name?: string; ref?: string; distance: number }[] }[] };

async function osrm(pts: P[], alternatives: boolean): Promise<OsrmRoute[]> {
  const u = `https://router.project-osrm.org/route/v1/driving/${pts.map((p) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(';')}?overview=full&geometries=geojson&alternatives=${alternatives}&steps=true`;
  const res = await fetch(u, { headers: { 'user-agent': 'claude-home-panel' } });
  const d = (await res.json().catch(() => ({}))) as { code?: string; routes?: OsrmRoute[] };
  if (d.code !== 'Ok' || !d.routes?.length) throw new Error('Hittade ingen bilväg mellan punkterna.');
  return d.routes;
}

function roadsOf(r: OsrmRoute): string {
  const by = new Map<string, number>();
  for (const s of r.legs.flatMap((l) => l.steps ?? [])) {
    const ref = (s.ref ?? '').split(';')[0].trim();
    const key = ref ? (/^E\s?\d/.test(ref) ? ref.replace(/\s/g, '') : `väg ${ref.replace(/^[A-Z]{1,2}\s+/, '')}`) : '';
    if (key) by.set(key, (by.get(key) ?? 0) + s.distance);
  }
  return [...by].sort((a, b) => b[1] - a[1]).filter(([, m]) => m > 5000).slice(0, 4).map(([k]) => k).join(', ');
}

async function placeName(p: P): Promise<string> {
  try {
    const res = await fetch(`https://photon.komoot.io/reverse?lat=${p[0]}&lon=${p[1]}&limit=1`, { headers: { 'user-agent': 'claude-home-panel' } });
    const d = (await res.json()) as { features?: { properties: Record<string, string> }[] };
    const x = d.features?.[0]?.properties ?? {};
    return x.city || x.town || x.village || x.district || x.county || x.name || '';
  } catch {
    return '';
  }
}

async function geocode(q: string) {
  try {
    const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5&lat=57.7&lon=14.1`, { headers: { 'user-agent': 'claude-home-panel' } });
    const d = (await res.json()) as { features?: { geometry: { coordinates: [number, number] }; properties: Record<string, string> }[] };
    const out = (d.features ?? []).map((f) => ({ namn: f.properties.name ?? q, beskrivning: [f.properties.osm_value, f.properties.city, f.properties.county].filter(Boolean).join(', '), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }));
    if (out.length) return out;
  } catch {
    /* prova Nominatim */
  }
  const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=5&accept-language=sv`, { headers: { 'user-agent': 'claude-home-panel' } });
  const d = (await res.json().catch(() => [])) as { display_name: string; lat: string; lon: string; name?: string }[];
  return d.map((x) => ({ namn: x.name || x.display_name.split(',')[0], beskrivning: x.display_name, lat: Number(x.lat), lon: Number(x.lon) }));
}

function hhmmOn(day: number, hhmm: string | undefined): number | null {
  const m = String(hhmm ?? '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const d = fmt(day, { year: 'numeric', month: '2-digit', day: '2-digit' }); // ÅÅÅÅ-MM-DD
  return localToMs(`${d}T${m[1].padStart(2, '0')}:${m[2]}`);
}

export async function runTool(name: string, input: Record<string, any>, mem: Map<string, RouteMem>): Promise<unknown> {
  if (name === 'sok_plats') return { traffar: await geocode(String(input.fraga ?? '')) };
  if (name === 'rutt') {
    const pts = (input.punkter as { lat: number; lon: number }[]).map((p) => [p.lat, p.lon] as P);
    const depart = localToMs(String(input.avresa)) ?? Date.now();
    const routes = await osrm(pts, pts.length === 2);
    const out = [];
    for (const [i, r] of routes.slice(0, 2).entries()) {
      const id = `r${mem.size + 1}`;
      const coords = r.geometry.coordinates.map(([lon, lat]) => [lat, lon] as P);
      mem.set(id, { coords, durationS: r.duration, depart });
      // Var bilen är var 30:e minut (ungefär, utan stopp och trafik).
      const marks: { klockan: string; andel: number; lat: number; lon: number; ort?: string }[] = [];
      if (i === 0) {
        const n = Math.min(12, Math.max(2, Math.ceil(r.duration / 1800) + 1));
        const s = sample(coords, 1000);
        const picks = Array.from({ length: n }, (_, k) => s[Math.round(((s.length - 1) * k) / (n - 1))]);
        const names = await Promise.all(picks.map((x) => placeName(x.p)));
        picks.forEach((x, k) => marks.push({ klockan: clock(depart + x.at * r.duration * 1000), andel: Math.round(x.at * 100) / 100, lat: Math.round(x.p[0] * 1e4) / 1e4, lon: Math.round(x.p[1] * 1e4) / 1e4, ort: names[k] || undefined }));
      }
      out.push({
        rutt_id: id,
        minuter: Math.round(r.duration / 60),
        km: Math.round(r.distance / 1000),
        vagar: roadsOf(r),
        delstrackor: r.legs.length > 1 ? r.legs.map((l, k) => ({ fran_punkt: k, minuter: Math.round(l.duration / 60), km: Math.round(l.distance / 1000) })) : undefined,
        framme_utan_stopp: clock(depart + r.duration * 1000),
        ...(marks.length ? { tidpunkter: marks } : {}),
      });
    }
    return { rutter: out, obs: 'Restiden saknar köer och stopp. Lägg på tid för rusning, väglag och stopp.' };
  }
  if (name === 'platser_langs') {
    const r = mem.get(String(input.rutt_id));
    if (!r) return { fel: 'Okänt rutt_id. Räkna fram rutten först.' };
    const f = hhmmOn(r.depart, input.fran_klockan);
    const t = hhmmOn(r.depart, input.till_klockan);
    const toAt = (ms: number | null, dflt: number) => (ms === null ? dflt : Math.min(1, Math.max(0, (ms - r.depart) / (r.durationS * 1000))));
    const fromAt = toAt(f, 0);
    const tillAt = Math.max(fromAt + 0.02, toAt(t, 1));
    const found = await placesAlong(r.coords, input.typ as Kind, fromAt, tillAt, Number(input.radie_km ?? 3) * 1000, String(input.sok ?? ''), 15);
    return {
      platser: found.map((x) => ({ namn: x.name, vad: x.what, lat: x.lat, lon: x.lon, km_fran_vagen: Math.round(x.offM / 100) / 10, passeras_ca: clock(r.depart + x.at * r.durationS * 1000), oppet: x.hours, ovrigt: x.extra })),
      ...(found.length ? {} : { obs: 'Inget hittat. Prova större radie, annan del av resan eller färre sökord.' }),
    };
  }
  if (name === 'vader') {
    const pts = (input.punkter as { lat: number; lon: number; tid: string }[]).slice(0, 6);
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${pts.map((p) => p.lat.toFixed(3)).join(',')}&longitude=${pts.map((p) => p.lon.toFixed(3)).join(',')}&hourly=temperature_2m,precipitation,snowfall,weather_code,wind_gusts_10m&forecast_days=7&timeformat=unixtime&wind_speed_unit=ms`;
    const raw = (await (await fetch(u)).json()) as any;
    const list = Array.isArray(raw) ? raw : [raw];
    return {
      vader: pts.map((p, i) => {
        const h = list[i]?.hourly;
        const t = localToMs(p.tid) ?? Date.now();
        if (!h) return { tid: p.tid, fel: 'saknas' };
        let k = 0;
        for (let j = 0; j < h.time.length; j++) if (Math.abs(h.time[j] * 1000 - t) < Math.abs(h.time[k] * 1000 - t)) k = j;
        return { tid: p.tid, grader: h.temperature_2m[k], nederbord_mm: h.precipitation[k], sno_cm: h.snowfall[k], vindbyar_ms: h.wind_gusts_10m[k], vaderkod: h.weather_code[k] };
      }),
    };
  }
  if (name === 'trafiklage') {
    const r = mem.get(String(input.rutt_id));
    if (!r) return { fel: 'Okänt rutt_id.' };
    const tv = await trafficFor(r.coords).catch(() => null);
    if (!tv) return { obs: 'Trafikverket är inte kopplat. Bedöm trafiken utifrån tid på dygnet.' };
    const when = (at: number) => clock(r.depart + at * r.durationS * 1000);
    return {
      handelser: tv.situations.map((s) => ({ typ: s.type, rubrik: s.header, vag: s.road, plats: s.where, slutar: s.end, passeras_ca: when(Number(s.at)) })),
      vaglag: tv.conditions.map((c) => ({ text: c.text, vag: c.road, varning: c.warning, passeras_ca: when(Number(c.at)) })),
      vagtemperatur: tv.stations.slice(0, 6).map((s) => ({ station: s.name, vagbana: s.surface, luft: s.air, is: s.ice, sno: s.snow })),
    };
  }
  return { fel: 'Okänt verktyg.' };
}

const stepText = (name: string, input: Record<string, any>): string => {
  if (name === 'sok_plats') return `Söker ${input.fraga}`;
  if (name === 'rutt') return input.punkter?.length > 2 ? `Räknar vägen med ${input.punkter.length - 2} stopp` : 'Räknar fram vägen';
  if (name === 'platser_langs') return `Letar ${({ mat: 'mat', bad: 'bad', laddning: 'laddstationer', sevardhet: 'sevärdheter', rast: 'rastplatser' } as Record<string, string>)[input.typ] ?? 'platser'}${input.sok ? ` (${String(input.sok).slice(0, 40)})` : ''}${input.fran_klockan ? ` runt ${input.fran_klockan}${input.till_klockan ? '–' + input.till_klockan : ''}` : ''}`;
  if (name === 'vader') return 'Kollar vädret';
  if (name === 'trafiklage') return 'Kollar Trafikverket';
  if (name === 'lamna_reseplan') return 'Skriver planen';
  return name;
};

async function carText(): Promise<string> {
  const c = (await getStore({ name: 'kia', consistency: 'strong' }).get('cache', { type: 'json' }).catch(() => null)) as { at: number; vehicles: Record<string, any>[] } | null;
  const v = c?.vehicles?.[0];
  if (!v) return 'Bilen: okänd (ingen koppling).';
  return `Bilen: ${v.name}${v.ev ? ' (elbil)' : ''}, ${v.soc ?? '?'} % batteri, räckvidd enligt bilen ${v.range ?? '?'} km${v.charging ? ', laddar nu' : ''}, läget från ${clock(v.updated ?? c!.at)}.`;
}

async function plan(key: string, model: string, request: string, from: { lat: number; lon: number; name?: string }, emit: (o: unknown) => void) {
  const client = new Anthropic({ apiKey: key, maxRetries: 2, timeout: 120_000 });
  const now = Date.now();
  const context = [
    `Nu: ${dayText(now)} klockan ${clock(now)} (svensk tid).`,
    `Start: ${from.name ?? 'hemma'} (${from.lat.toFixed(5)}, ${from.lon.toFixed(5)}).`,
    await carText(),
  ].join('\n');
  const messages: BetaMessageParam[] = [{ role: 'user', content: `${context}\n\nFamiljens önskemål:\n${request}` }];
  const mem = new Map<string, RouteMem>();
  const haiku = model.startsWith('claude-haiku');
  for (let turn = 0; turn < 16; turn++) {
    const res = await client.beta.messages.create({
      model,
      max_tokens: 8000,
      system: SYSTEM,
      messages,
      tools: TOOLS,
      output_config: { effort: 'high' },
      ...(haiku ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
    });
    if (res.stop_reason === 'refusal') throw new Error('Claude ville inte planera den resan.');
    messages.push({ role: 'assistant', content: res.content as BetaContentBlock[] });
    const uses = res.content.filter((b): b is Extract<BetaContentBlock, { type: 'tool_use' }> => b.type === 'tool_use');
    const final = uses.find((u) => u.name === 'lamna_reseplan');
    if (final) return final.input;
    if (!uses.length) {
      if (res.stop_reason === 'max_tokens') throw new Error('Planen blev för lång. Försök med färre önskemål.');
      messages.push({ role: 'user', content: 'Lämna planen med verktyget lamna_reseplan.' });
      continue;
    }
    const results = await Promise.all(
      uses.map(async (u) => {
        emit({ steg: stepText(u.name, u.input as Record<string, any>) });
        try {
          const out = await runTool(u.name, u.input as Record<string, any>, mem);
          return { type: 'tool_result' as const, tool_use_id: u.id, content: JSON.stringify(out).slice(0, 12_000) };
        } catch (err) {
          return { type: 'tool_result' as const, tool_use_id: u.id, content: `Fel: ${(err as Error).message}`, is_error: true };
        }
      }),
    );
    messages.push({ role: 'user', content: results });
  }
  throw new Error('Claude blev inte klar med planen. Försök igen.');
}

// ---- Fråga Claude under färd -----------------------------------------------------------
const SVARA: BetaToolUnion = {
  name: 'svara',
  description: 'Svara föraren. Svaret läses upp i bilen.',
  strict: true,
  input_schema: {
    type: 'object',
    properties: {
      tal: { type: 'string', description: 'Det som läses upp: högst två korta meningar, naturlig svenska, inga listor, inga koordinater.' },
      forslag: {
        anyOf: [
          { type: 'null' },
          {
            type: 'object',
            properties: {
              namn: { type: 'string' },
              lat: { type: 'number' },
              lon: { type: 'number' },
              minuter: { type: 'integer', description: 'Hur länge man stannar' },
              varfor: { type: 'string', description: 'En kort mening' },
            },
            required: ['namn', 'lat', 'lon', 'minuter', 'varfor'],
            additionalProperties: false,
          },
        ],
        description: 'Ett stopp att lägga till i vägen, bara om föraren bad om något sådant. Annars null.',
      },
    },
    required: ['tal', 'forslag'],
    additionalProperties: false,
  },
};

const FRAGA_SYSTEM = `Du är Claude, med i bilen som en lugn medpassagerare. Föraren frågar med rösten medan hen kör, och ditt svar läses upp.

Föraren ska kunna ha blicken på vägen. Svara därför kort: högst två meningar, utan listor, siffror bara när de behövs. Säg det viktigaste först. Om något är osäkert, säg det med ett ord ("troligen", "enligt prognosen") i stället för att gissa.

Vägen framåt finns som rutt_id "kvar". Använd verktygen när frågan gäller platser, väder eller trafik framåt, och hitta inte på platser: bara sådant verktygen har gett. Föreslår du ett stopp, välj ett som ligger nära vägen och passar tiden, lägg det i "forslag" och säg i talet varför. Föraren bestämmer själv med ett tryck om det ska läggas till.

Du kan inte styra bilen eller huset härifrån. Avsluta alltid med verktyget svara.`;

async function fraga(key: string, model: string, q: string, ctx: { pos: P; kvar: P[]; kvarS: number; stopp: string[]; kmh: number }) {
  const client = new Anthropic({ apiKey: key, maxRetries: 1, timeout: 45_000 });
  const now = Date.now();
  const mem = new Map<string, RouteMem>([['kvar', { coords: ctx.kvar, durationS: Math.max(60, ctx.kvarS), depart: now }]]);
  const context = [
    `Nu: ${dayText(now)} klockan ${clock(now)}.`,
    `Bilen är vid ${ctx.pos[0].toFixed(4)}, ${ctx.pos[1].toFixed(4)} och kör ${Math.round(ctx.kmh)} km/h.`,
    `Kvar av resan: ${Math.round(ctx.kvarS / 60)} min. Stopp kvar i ordning: ${ctx.stopp.join(' → ') || 'bara målet'}. Framme ca ${clock(now + ctx.kvarS * 1000)}.`,
    await carText(),
  ].join('\n');
  const messages: BetaMessageParam[] = [{ role: 'user', content: `${context}\n\nFöraren frågar: ${q}` }];
  const tools = [...TOOLS.filter((t) => ['sok_plats', 'platser_langs', 'vader', 'trafiklage'].includes((t as { name: string }).name)), SVARA];
  const haiku = model.startsWith('claude-haiku');
  for (let turn = 0; turn < 6; turn++) {
    const res = await client.beta.messages.create({
      model,
      max_tokens: 2000,
      system: FRAGA_SYSTEM,
      messages,
      tools,
      output_config: { effort: 'low' },
      ...(haiku ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
    });
    if (res.stop_reason === 'refusal') return { tal: 'Det kan jag inte hjälpa till med.', forslag: null };
    messages.push({ role: 'assistant', content: res.content as BetaContentBlock[] });
    const uses = res.content.filter((b): b is Extract<BetaContentBlock, { type: 'tool_use' }> => b.type === 'tool_use');
    const done = uses.find((u) => u.name === 'svara');
    if (done) {
      const i = done.input as { tal: string; forslag: { namn: string; lat: number; lon: number; minuter: number; varfor: string } | null };
      const f = i.forslag;
      return { tal: String(i.tal ?? '').slice(0, 400), forslag: f && Number.isFinite(f.lat) && Number.isFinite(f.lon) ? { name: f.namn, lat: f.lat, lon: f.lon, stay: f.minuter, why: f.varfor } : null };
    }
    if (!uses.length) {
      const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join(' ').trim();
      if (text) return { tal: text.slice(0, 400), forslag: null };
      messages.push({ role: 'user', content: 'Svara med verktyget svara.' });
      continue;
    }
    const results = await Promise.all(
      uses.map(async (u) => {
        try {
          return { type: 'tool_result' as const, tool_use_id: u.id, content: JSON.stringify(await runTool(u.name, u.input as Record<string, any>, mem)).slice(0, 8000) };
        } catch (err) {
          return { type: 'tool_result' as const, tool_use_id: u.id, content: `Fel: ${(err as Error).message}`, is_error: true };
        }
      }),
    );
    messages.push({ role: 'user', content: results });
  }
  return { tal: 'Jag hann inte få fram något svar. Fråga gärna igen.', forslag: null };
}

const isP = (x: unknown): x is P => Array.isArray(x) && Number.isFinite(x[0]) && Number.isFinite(x[1]) && Math.abs(x[0]) <= 90 && Math.abs(x[1]) <= 180;

export default async (req: Request) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/claude/, '').replace(/\/+$/, '') || '/';
  if (path === '/status') {
    const c = (await store().get('cfg', { type: 'json' })) as { key: string; model: string } | null;
    return json({ configured: !!c?.key, model: c?.model ?? null });
  }
  if (path === '/senaste') {
    if (req.method === 'DELETE') {
      await store().delete('senaste');
      return json({ ok: true });
    }
    return json({ senaste: (await store().get('senaste', { type: 'json' }).catch(() => null)) ?? null });
  }
  if (path === '/nyckel' && req.method === 'PUT') {
    const b = (await req.json().catch(() => ({}))) as { key?: string; model?: string };
    const key = String(b.key ?? '').trim();
    const model = /^claude-[a-z0-9-]+$/.test(String(b.model ?? '')) ? String(b.model) : 'claude-opus-5-5';
    if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key)) return json({ error: 'Nyckeln ser inte rätt ut.' }, 400);
    await store().setJSON('cfg', { key, model });
    return json({ ok: true, model });
  }
  if (path === '/nyckel' && req.method === 'DELETE') {
    await store().delete('cfg');
    return json({ ok: true });
  }
  if (path === '/resa' && req.method === 'POST') {
    const c = (await store().get('cfg', { type: 'json' })) as { key: string; model: string } | null;
    if (!c?.key) return json({ error: 'Claude är inte kopplat på servern. Slå på det under Kopplingar › Claude på panelen.' }, 409);
    const b = (await req.json().catch(() => ({}))) as { request?: string; from?: { lat: number; lon: number; name?: string } };
    const request = String(b.request ?? '').trim().slice(0, 2000);
    const from = b.from && Number.isFinite(b.from.lat) && Number.isFinite(b.from.lon) ? b.from : null;
    if (!request || !from) return json({ error: 'Skriv vart och hur ni vill resa.' }, 400);
    const enc = new TextEncoder();
    const { readable, writable } = new TransformStream();
    const w = writable.getWriter();
    const emit = (o: unknown) => void w.write(enc.encode(JSON.stringify(o) + '\n')).catch(() => undefined);
    (async () => {
      try {
        const p = await plan(c.key, c.model, request, from, emit);
        emit({ plan: p });
        // Senaste planen, så att den kan öppnas i telefonen när man ska köra.
        await store().setJSON('senaste', { at: Date.now(), request, from, plan: p }).catch(() => undefined);
      } catch (err) {
        const msg = err instanceof Anthropic.APIError ? (err.status === 401 ? 'Claude-nyckeln fungerar inte längre. Lägg in den igen under Kopplingar.' : `Claude svarade med fel ${err.status}.`) : (err as Error).message;
        emit({ fel: msg });
      } finally {
        await w.close().catch(() => undefined);
      }
    })();
    return new Response(readable, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' } });
  }
  if (path === '/fraga' && req.method === 'POST') {
    const c = (await store().get('cfg', { type: 'json' })) as { key: string; model: string } | null;
    if (!c?.key) return json({ error: 'Claude är inte kopplat på servern. Slå på det under Kopplingar › Claude på panelen.' }, 409);
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const q = String(b.fraga ?? '').trim().slice(0, 500);
    const kvar = (Array.isArray(b.kvar) ? b.kvar : []).filter(isP).slice(0, 120);
    if (!q || !isP(b.pos)) return json({ error: 'Frågan eller positionen saknas.' }, 400);
    if (kvar.length < 2) kvar.splice(0, kvar.length, b.pos, b.pos);
    try {
      return json(await fraga(c.key, c.model, q, { pos: b.pos, kvar, kvarS: Number(b.kvarS) || 0, stopp: (Array.isArray(b.stopp) ? b.stopp : []).map((x) => String(x).slice(0, 60)).slice(0, 8), kmh: Number(b.kmh) || 0 }));
    } catch (err) {
      const msg = err instanceof Anthropic.APIError ? (err.status === 401 ? 'Claude-nyckeln fungerar inte längre.' : `Claude svarade med fel ${err.status}.`) : (err as Error).message;
      return json({ error: msg }, 502);
    }
  }
  return json({ error: 'Okänd adress.' }, 404);
};

export const config = { path: ['/claude', '/claude/*'] };

