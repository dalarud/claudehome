/**
 * Förstå hemmet utifrån hur familjen beskriver det, utan nätverk:
 * "På övervåningen har vi tre sovrum, badrummet och kontoret. Tvättmaskinen står i tvättstugan."
 * Resultatet är ett förslag som visas och godkänns innan något ändras.
 */
import { roomKey, type Floor } from './layout';

export interface HomePlan {
  floors: { id: Floor; name: string; rooms: string[] }[];
  moves: { deviceId: string; device: string; room: string }[];
}

const w = (src: string) => new RegExp(`(?<![\\p{L}\\d])(${src})(?![\\p{L}\\d])`, 'iu');
const FLOOR_WORDS: [RegExp, Floor, string][] = [
  [w('vind(en|svåningen)?|loft(et)?|tredje våning(en)?'), 'vind', 'Vind'],
  [w('övervåning(en)?|övre plan(et)?|andra våning(en)?|ovanvåning(en)?'), 'over', 'Övervåning'],
  [w('entréplan(et)?|bottenvåning(en)?|nedervåning(en)?|markplan(et)?|första våning(en)?|nedre plan(et)?'), 'entre', 'Entréplan'],
  [w('källar(e|en|plan(et)?|våning(en)?)|souterräng(en)?'), 'kallare', 'Källare'],
  [w('ute|utomhus|trädgård(en)?|tomten|på gården'), 'ute', 'Ute'],
];
/** Vaga ord används bara när inget tydligare står i meningen. */
const VAGUE: [RegExp, Floor, string][] = [
  [w('uppe|en trappa upp'), 'over', 'Övervåning'],
  [w('nere|på bottenplan'), 'entre', 'Entréplan'],
];

/** Ord som gör en bit text till ett rum. */
const ROOM_ROOTS = [
  'rum', 'rummet', 'kök', 'köket', 'hall', 'hallen', 'badrum', 'toalett', 'toa', 'wc', 'tvättstuga', 'tvättstugan', 'kontor', 'kontoret',
  'förråd', 'förrådet', 'garage', 'garaget', 'gym', 'gymmet', 'matsal', 'matsalen', 'bibliotek', 'pannrum', 'groventré', 'groventrén',
  'entré', 'entrén', 'klädkammare', 'klädkammaren', 'altan', 'altanen', 'uterum', 'uterummet', 'carport', 'bastu', 'bastun', 'trapphall',
  'trapphallen', 'allrum', 'allrummet', 'vardagsrum', 'vardagsrummet', 'sovrum', 'sovrummet', 'tv-rum', 'tv-rummet', 'lekrum', 'verkstad',
  'verkstaden', 'friggebod', 'friggeboden', 'förråd', 'balkong', 'balkongen', 'terrass', 'terrassen', 'gästrum', 'gästrummet', 'arbetsrum',
  'arbetsrummet', 'vind', 'vinden', 'jourrum', 'skafferi', 'skafferiet', 'grovkök', 'grovköket', 'trädgård', 'trädgården', 'uppfart',
  'uppfarten', 'pool', 'poolen', 'bod', 'boden', 'gäststuga', 'gäststugan', 'attefallshus', 'attefallshuset', 'sovloft',
];
const ROOM_RE = new RegExp(`(${ROOM_ROOTS.map((r) => r.replace('-', '\\-')).join('|')})$`, 'i');

const NUMBERS: Record<string, number> = { två: 2, tre: 3, fyra: 4, fem: 5, sex: 6, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6 };

const FILLER = /^(och|samt|plus|men|där|det|den|de|vi|har|har vi|finns|finns det|ligger|är|med|en|ett|ett stort|en stor|ett litet|en liten|stort|stor|litet|liten|också|även|dessutom|så|sen|sedan|i|på|:)\s+/i;

const cap = (s: string) => (s ? s[0].toLocaleUpperCase('sv') + s.slice(1) : s);

function cleanRoom(chunk: string): string[] {
  let c = chunk.trim().replace(/[()"”]/g, '');
  for (let i = 0; i < 6; i++) c = c.replace(FILLER, '');
  c = c.trim();
  if (!c || c.split(/\s+/).length > 4 || !ROOM_RE.test(c)) return [];
  const m = c.match(/^(två|tre|fyra|fem|sex|\d)\s+(.+)$/i);
  if (m) {
    const n = NUMBERS[m[1].toLowerCase()] ?? 1;
    const base = cap(m[2].replace(/(rummen|rum)$/i, 'rum'));
    return Array.from({ length: n }, (_, i) => `${base} ${i + 1}`);
  }
  return [cap(c)];
}

function floorIn(sentence: string): { id: Floor; name: string; at: number; len: number } | null {
  let best: { id: Floor; name: string; at: number; len: number } | null = null;
  for (const list of [FLOOR_WORDS, VAGUE]) {
    for (const [re, id, name] of list) {
      const m = re.exec(sentence);
      if (m && (best === null || m.index < best.at)) best = { id, name, at: m.index, len: m[0].length };
    }
    if (best) return best;
  }
  return best;
}

/** Läs en beskrivning. `devices` används för att känna igen "X står i Y". */
export function parseHome(text: string, devices: { id: string; name: string }[]): HomePlan {
  const floors: HomePlan['floors'] = [];
  const moves: HomePlan['moves'] = [];
  const floor = (id: Floor, name: string) => {
    let f = floors.find((x) => x.id === id);
    if (!f) floors.push((f = { id, name, rooms: [] }));
    return f;
  };
  const addRoom = (f: HomePlan['floors'][number], r: string) => {
    if (!floors.some((x) => x.rooms.some((y) => roomKey(y) === roomKey(r)))) f.rooms.push(r);
  };
  const byName = [...devices].sort((a, b) => b.name.length - a.name.length);
  let current: HomePlan['floors'][number] | null = null;

  for (const raw of text.split(/[.\n;!?]+/)) {
    const s = raw.trim();
    if (!s) continue;
    // Flytt: "Tvättmaskinen står i tvättstugan", "flytta roboten till hallen".
    const mv = s.match(/^(?:flytta\s+)?(.+?)\s+(?:står|finns|sitter|hänger|ligger|bor|hör hemma|ska stå|ska vara)?\s*(?:i|på|till)\s+(.+)$/i);
    if (mv) {
      const who = mv[1].toLowerCase().replace(/^(vår|våran|vårt|våra|den|det)\s+/, '');
      const dev = byName.find((d) => who === d.name.toLowerCase() || who.includes(d.name.toLowerCase()) || d.name.toLowerCase().includes(who));
      if (dev && who.length >= 3) {
        const target = cleanRoom(mv[2].replace(/\s+(på|i)\s+.*$/i, ''))[0] ?? cap(mv[2].trim());
        const fl = floorIn(mv[2]);
        const f = fl ? floor(fl.id, fl.name) : current;
        if (f) addRoom(f, target);
        moves.push({ deviceId: dev.id, device: dev.name, room: target });
        continue;
      }
    }
    const fl = floorIn(s);
    let rest = s;
    if (fl) {
      current = floor(fl.id, fl.name);
      rest = s.slice(0, fl.at) + ' ' + s.slice(fl.at + fl.len);
    }
    if (!current) current = floor('entre', 'Entréplan');
    rest = rest.replace(/^.*?(:|(?<![\p{L}])(har vi|finns( det)?|ligger|är det|med)(?![\p{L}]))/iu, '');
    for (const chunk of rest.split(/,|(?<![\p{L}])(?:och|samt|plus)(?![\p{L}])/iu)) for (const r of cleanRoom(chunk)) addRoom(current, r);
  }
  return { floors: floors.filter((f) => f.rooms.length), moves };
}

/** Kort svensk sammanfattning av ett förslag, för förhandsvisningen. */
export function describePlan(p: HomePlan): string[] {
  return [
    ...p.floors.map((f) => `${f.name}: ${f.rooms.join(', ')}`),
    ...p.moves.map((m) => `${m.device} flyttas till ${m.room}`),
  ];
}
