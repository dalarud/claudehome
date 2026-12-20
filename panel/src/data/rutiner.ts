// Rutiner, förslag och husets regler – det som gör panelen till en Claude-hubb.
//
// Tanken (samma som för värmen): Claude föreslår och förklarar, familjen
// bestämmer, och det som sedan körs är enkla regler utan AI. En rutin är
// skriven så att den går att läsa högt: "När tvättmaskinen är klar, om
// torktumlaren inte går: säg ”Dags att flytta tvätten”." Den körs här i
// panelen, även utan internet till Claude, och varje körning hamnar i
// Dagboken med orsak.
//
// Det finns saker en rutin aldrig kan göra: röra larm och lås, ändra värmen
// eller trycka på något som kräver ett kortkommando på iPaden. Ett sådant
// knapptryck blir i stället en stor knapp på panelen som någon trycker på.

export type Trigger =
  | { typ: 'klar'; enhet: string; efterMin?: number }
  | { typ: 'startar'; enhet: string }
  | { typ: 'klockan'; tid: string; dagar?: number[] }
  | { typ: 'billigast'; fran: string; till: string }
  | { typ: 'pris_over'; ore: number }
  | { typ: 'pris_under'; ore: number }
  | { typ: 'kommer_hem'; vem: string }
  | { typ: 'gar_hemifran'; vem: string }
  /** vem: ett barns namn, eller "barnen" = när det sista barnet har slut på speltid. */
  | { typ: 'speltid_slut'; vem: string };

/** "någon" och "alla" fungerar som vem; annars ett namn. */
export type Villkor =
  | { typ: 'tid_mellan'; fran: string; till: string }
  | { typ: 'pris_under'; ore: number }
  | { typ: 'pris_over'; ore: number }
  | { typ: 'igang'; enhet: string; ja: boolean }
  | { typ: 'hemma'; vem: string; ja: boolean }
  | { typ: 'ute_under'; grader: number };

export type Atgard =
  | { typ: 'saga'; text: string }
  | { typ: 'knapp'; enhet: string; knapp: string }
  | { typ: 'inkop'; sak: string }
  | { typ: 'timer'; namn: string; minuter: number };

export interface Rutin {
  id: string;
  namn: string;
  /** Familjens egna ord, när rutinen skrevs av Claude. */
  egnaOrd: string;
  nar: Trigger;
  om: Villkor[];
  gor: Atgard[];
  pa: boolean;
  av: 'Claude' | 'Förslag' | 'Mall';
  skapad: number;
  senast?: number;
  antal: number;
  /** Bara en gång: rutinen tas bort när den har körts (eller vid midnatt). */
  engang?: boolean;
}

export type RutinUtkast = Omit<Rutin, 'id' | 'pa' | 'skapad' | 'antal' | 'senast'>;

export interface Regler {
  /** Rutiner får trycka på knappar för maskiner (laddare, tv, tvätt …). */
  maskiner: boolean;
  /** 22–07 säger rutiner till utan ljud. */
  tyst: boolean;
  /** Familjens önskemål till Claude, i klartext. */
  onskemal: string[];
}

export const DEFAULT_REGLER: Regler = {
  maskiner: true,
  tyst: true,
  onskemal: ['Håll svaren korta.', 'Ladda bilen när elen är billig, om ingen sagt att det brådskar.'],
};

/** Regler som koden håller, oavsett vad någon säger till Claude. */
export const FASTA_REGLER = [
  'Larm och lås kräver alltid kod. Varken Claude eller rutiner kan röra dem.',
  'Värmen följer värmeplanen. Claude byter bara läge när någon ber om det.',
  'Claude gör ingenting utan att ni först sett stegen och sagt ja.',
  'Varje sak som görs automatiskt hamnar i Dagboken med orsak.',
];

/** Det Claude inte gör, som andra assistenter ofta gör. */
export const CLAUDE_GOR_INTE = [
  'Hittar inte på mätvärden. Saknas något säger Claude det.',
  'Det som skickas till Claude via API:t används inte för att träna Claude (Anthropics villkor för API).',
  'Skickar inget ljud någonstans. Med rösten på lyssnar iPaden själv efter ”Hej Claude”; bara orden efter det går till Claude.',
];

const DAGAR = ['mån', 'tis', 'ons', 'tors', 'fre', 'lör', 'sön'];

export interface EnhetRef {
  id: string;
  name: string;
}

/** "Tvättmaskinen" → "tvättmaskinen" mitt i en mening, men "Samsung The Frame" behåller sin stora bokstav. */
const lower = (s: string) => (/^[A-ZÅÄÖ][a-zåäö]+(en|et|na|n)(\s|$)/.test(s) && !/\s[A-ZÅÄÖ0-9]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const ore = (n: number) => `${Math.round(n)} öre`;

function dagText(dagar?: number[]): string {
  if (!dagar?.length || dagar.length === 7) return '';
  const s = [...dagar].sort();
  if (s.join() === '1,2,3,4,5') return ' på vardagar';
  if (s.join() === '6,7') return ' på helger';
  return ' på ' + s.map((d) => DAGAR[d - 1]).join(', ');
}

export function triggerText(t: Trigger): string {
  switch (t.typ) {
    case 'klar':
      return t.efterMin ? `${t.efterMin} min efter att ${lower(t.enhet)} blivit klar` : `När ${lower(t.enhet)} är klar`;
    case 'startar':
      return `När ${lower(t.enhet)} startar`;
    case 'klockan':
      return `Klockan ${t.tid}${dagText(t.dagar)}`;
    case 'billigast':
      return `Vid billigaste timmen ${t.fran}–${t.till}`;
    case 'pris_over':
      return `När elen går över ${ore(t.ore)}`;
    case 'pris_under':
      return `När elen går under ${ore(t.ore)}`;
    case 'kommer_hem':
      return t.vem === 'någon' ? 'När någon kommer hem' : `När ${t.vem} kommer hem`;
    case 'gar_hemifran':
      return t.vem === 'alla' ? 'När alla har gått hemifrån' : t.vem === 'någon' ? 'När någon går hemifrån' : `När ${t.vem} går hemifrån`;
    case 'speltid_slut':
      return t.vem === 'barnen' ? 'När barnens speltid är slut' : `När ${t.vem}${/s$/i.test(t.vem) ? '' : 's'} speltid är slut`;
  }
}

export function villkorText(v: Villkor): string {
  switch (v.typ) {
    case 'tid_mellan':
      return `mellan ${v.fran} och ${v.till}`;
    case 'pris_under':
      return `elen kostar under ${ore(v.ore)}`;
    case 'pris_over':
      return `elen kostar över ${ore(v.ore)}`;
    case 'igang':
      return `${lower(v.enhet)} ${v.ja ? 'går' : 'inte går'}`;
    case 'hemma':
      if (v.vem === 'ingen') return v.ja ? 'ingen är hemma' : 'någon är hemma';
      if (v.vem === 'någon') return v.ja ? 'någon är hemma' : 'ingen är hemma';
      return `${v.vem} ${v.ja ? 'är hemma' : 'inte är hemma'}`;
    case 'ute_under':
      return `det är under ${v.grader}° ute`;
  }
}

export function atgardText(a: Atgard): string {
  switch (a.typ) {
    case 'saga':
      return `säg ”${a.text}”`;
    case 'knapp':
      return `tryck ”${a.knapp}” på ${lower(a.enhet)}`;
    case 'inkop':
      return `lägg ${lower(a.sak)} på inköpslistan`;
    case 'timer':
      return `starta timern ${a.namn} (${a.minuter} min)`;
  }
}

/** Hela rutinen som en mening. */
export function describeRutin(r: Pick<Rutin, 'nar' | 'om' | 'gor'> & { engang?: boolean }): string {
  const om = r.om.length ? `, om ${r.om.map(villkorText).join(' och ')}` : '';
  const gor = r.gor.map(atgardText).join(', ');
  return `${triggerText(r.nar)}${r.engang ? ' (bara den här gången)' : ''}${om}: ${gor}${gor.endsWith('”') ? '' : '.'}`;
}

/** Delarna för kortet: När / Om / Gör. */
export function rutinDelar(r: Pick<Rutin, 'nar' | 'om' | 'gor'>): { nar: string; om: string; gor: string } {
  const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
  return {
    nar: triggerText(r.nar),
    om: r.om.length ? cap(r.om.map(villkorText).join(' och ')) : '',
    gor: cap(r.gor.map(atgardText).join(', ')),
  };
}

// ---- tolka det Claude skickar --------------------------------------------------

const TID = /^([01]\d|2[0-3]):[0-5]\d$/;

function tid(v: unknown): string | null {
  const s = String(v ?? '').trim().replace('.', ':');
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?$/);
  if (!m) return null;
  const t = `${m[1].padStart(2, '0')}:${m[2] ?? '00'}`;
  return TID.test(t) ? t : null;
}

/**
 * Gör om ett verktygsanrop (skapa_rutin) till en rutin, eller ett fel på
 * svenska som Claude får tillbaka. Enheter måste finnas i Hemmet.
 */
export function rutinFromInput(
  input: Record<string, unknown>,
  enheter: EnhetRef[],
  find: (q: string) => EnhetRef | undefined,
  personer: string[] = [],
  barn: string[] = [],
): RutinUtkast | string {
  const vem = (v: unknown, extra: string[]): string | null => {
    const q = String(v ?? '').trim().toLowerCase();
    if (extra.includes(q)) return q;
    return personer.find((p) => p.toLowerCase() === q) ?? personer.find((p) => p.toLowerCase().startsWith(q) && q.length >= 2) ?? null;
  };
  const vemFel = `Okänd person. Finns: ${personer.join(', ') || 'ingen än (lägg till under Kopplingar → Telefonerna)'}.`;
  const namn = String(input.namn ?? '').trim();
  if (!namn) return 'Rutinen behöver ett kort namn.';
  const enhet = (q: unknown): EnhetRef | string => {
    const d = find(String(q ?? ''));
    return d ?? `Hittar ingen enhet som heter ”${String(q ?? '')}”. Finns: ${enheter.map((e) => e.name).join(', ') || 'inga'}.`;
  };
  const n = (input.nar ?? {}) as Record<string, unknown>;
  let nar: Trigger;
  switch (n.typ) {
    case 'klar':
    case 'startar': {
      const d = enhet(n.enhet);
      if (typeof d === 'string') return d;
      const efter = Math.round(Number(n.efter_min) || 0);
      nar = n.typ === 'klar' ? { typ: 'klar', enhet: d.name, ...(efter > 0 ? { efterMin: Math.min(efter, 600) } : {}) } : { typ: 'startar', enhet: d.name };
      break;
    }
    case 'klockan': {
      const t = tid(n.tid);
      if (!t) return 'Tiden måste skrivas som TT:MM.';
      const dagar = Array.isArray(n.dagar) ? [...new Set((n.dagar as unknown[]).map(Number).filter((d) => d >= 1 && d <= 7))] : [];
      nar = { typ: 'klockan', tid: t, ...(dagar.length && dagar.length < 7 ? { dagar } : {}) };
      break;
    }
    case 'billigast': {
      const fran = tid(n.fran) ?? '22:00';
      const till = tid(n.till) ?? '07:00';
      nar = { typ: 'billigast', fran, till };
      break;
    }
    case 'pris_over':
    case 'pris_under': {
      const o = Number(n.ore);
      if (!Number.isFinite(o) || o < 0 || o > 2000) return 'Priset ska anges i öre/kWh, till exempel 150.';
      nar = { typ: n.typ, ore: Math.round(o) };
      break;
    }
    case 'kommer_hem':
    case 'gar_hemifran': {
      const w = vem(n.vem ?? 'någon', n.typ === 'gar_hemifran' ? ['någon', 'alla'] : ['någon']);
      if (!w) return vemFel;
      nar = { typ: n.typ, vem: w };
      break;
    }
    case 'speltid_slut': {
      const q = String(n.vem ?? 'barnen').trim().toLowerCase();
      const b = /^(barnen|alla|båda|barn)$/.test(q) ? 'barnen' : (barn.find((x) => x.toLowerCase() === q) ?? barn.find((x) => q.length >= 2 && x.toLowerCase().startsWith(q)));
      if (!b) return `Okänt barn. PlayStation känner till: ${barn.join(', ') || 'inga barn (koppla PlayStation Family under Kopplingar)'}.`;
      nar = { typ: 'speltid_slut', vem: b };
      break;
    }
    default:
      return 'Okänd sorts start. Välj klar, startar, klockan, billigast, pris_over, pris_under, kommer_hem, gar_hemifran eller speltid_slut.';
  }
  const om: Villkor[] = [];
  for (const raw of (Array.isArray(input.om) ? input.om : []) as Record<string, unknown>[]) {
    if (raw.typ === 'tid_mellan') {
      const fran = tid(raw.fran);
      const till = tid(raw.till);
      if (!fran || !till) return 'Tider i villkor skrivs som TT:MM.';
      om.push({ typ: 'tid_mellan', fran, till });
    } else if (raw.typ === 'pris_under' || raw.typ === 'pris_over') {
      const o = Number(raw.ore);
      if (!Number.isFinite(o)) return 'Priset i villkoret saknas.';
      om.push({ typ: raw.typ, ore: Math.round(o) });
    } else if (raw.typ === 'igang') {
      const d = enhet(raw.enhet);
      if (typeof d === 'string') return d;
      om.push({ typ: 'igang', enhet: d.name, ja: raw.ja !== false });
    } else if (raw.typ === 'hemma') {
      const w = vem(raw.vem ?? 'någon', ['någon', 'ingen']);
      if (!w) return vemFel;
      om.push({ typ: 'hemma', vem: w, ja: raw.ja !== false });
    } else if (raw.typ === 'ute_under') {
      const g = Number(raw.grader);
      if (!Number.isFinite(g)) return 'Ange gradtalet.';
      om.push({ typ: 'ute_under', grader: Math.round(g) });
    } else return `Okänt villkor: ${String(raw.typ)}.`;
  }
  const gor: Atgard[] = [];
  for (const raw of (Array.isArray(input.gor) ? input.gor : []) as Record<string, unknown>[]) {
    if (raw.typ === 'saga') {
      const text = String(raw.text ?? '').trim();
      if (!text) return 'Vad ska panelen säga?';
      gor.push({ typ: 'saga', text: text.slice(0, 140) });
    } else if (raw.typ === 'knapp') {
      const d = enhet(raw.enhet);
      if (typeof d === 'string') return d;
      const knapp = String(raw.knapp ?? '').trim();
      if (!knapp) return 'Vilken knapp ska tryckas?';
      gor.push({ typ: 'knapp', enhet: d.name, knapp });
    } else if (raw.typ === 'inkop') {
      const sak = String(raw.sak ?? '').trim();
      if (sak) gor.push({ typ: 'inkop', sak });
    } else if (raw.typ === 'timer') {
      const min = Math.max(1, Math.min(600, Math.round(Number(raw.minuter) || 0)));
      gor.push({ typ: 'timer', namn: String(raw.namn ?? 'Timer'), minuter: min });
    } else if (/larm|las|lås|varme|värme/i.test(String(raw.typ))) {
      return 'Rutiner kan inte röra larm, lås eller värmen. Det är husets regler.';
    } else return `Okänd åtgärd: ${String(raw.typ)}.`;
  }
  if (!gor.length) return 'Rutinen måste göra något.';
  return { namn: namn.slice(0, 60), egnaOrd: String(input.egna_ord ?? '').slice(0, 300), nar, om, gor, av: 'Claude', ...(input.engang === true ? { engang: true } : {}) };
}

// ---- när ska en rutin köras -------------------------------------------------------

const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Är klockan (minuter efter midnatt) i fönstret fran–till, som kan gå över midnatt? */
export function inWindow(nowMin: number, fran: string, till: string): boolean {
  const a = min(fran);
  const b = min(till);
  return a <= b ? nowMin >= a && nowMin < b : nowMin >= a || nowMin < b;
}

/**
 * Timmen (0–23, och dag 0 = i dag, 1 = i morgon) med lägst pris i nästa fönster
 * fran–till som börjar i dag eller pågår nu. Saknas priser räknas bara kända timmar.
 */
export function cheapestInWindow(now: Date, fran: string, till: string, today: number[] | null, tomorrow: number[] | null): { day: 0 | 1; hour: number; price: number } | null {
  const a = Math.floor(min(fran) / 60);
  const b = Math.floor(min(till) / 60);
  const nowH = now.getHours();
  // Fönstret som pågår nu, eller nästa som börjar i dag.
  let startDay: 0 | -1 = 0;
  if (a > b && nowH < b) startDay = -1; // efter midnatt i ett fönster som började i går
  const hours: { day: 0 | 1; hour: number }[] = [];
  const len = a <= b ? b - a : 24 - a + b;
  for (let i = 0; i < len; i++) {
    const abs = a + i;
    const day = startDay + Math.floor(abs / 24);
    const hour = abs % 24;
    if (day < 0) continue;
    hours.push({ day: day as 0 | 1, hour });
  }
  let best: { day: 0 | 1; hour: number; price: number } | null = null;
  for (const h of hours) {
    const p = (h.day === 0 ? today : tomorrow)?.[h.hour];
    if (p === undefined || p === null) continue;
    if (h.day === 0 && h.hour < nowH) continue;
    if (!best || p < best.price) best = { ...h, price: p };
  }
  return best;
}

export interface Lage {
  now: Date;
  priceNow: number | null;
  /** Enhetens namn → går den just nu. */
  running: (enhet: string) => boolean | null;
  /** Personens namn → hemma (null = vet inte). */
  hemma?: (vem: string) => boolean | null;
  personer?: string[];
  ute?: number | null;
}

export function villkorOk(v: Villkor, l: Lage): boolean {
  switch (v.typ) {
    case 'tid_mellan':
      return inWindow(l.now.getHours() * 60 + l.now.getMinutes(), v.fran, v.till);
    case 'pris_under':
      return l.priceNow !== null && l.priceNow < v.ore;
    case 'pris_over':
      return l.priceNow !== null && l.priceNow > v.ore;
    case 'igang': {
      const r = l.running(v.enhet);
      return r === null ? false : r === v.ja;
    }
    case 'hemma': {
      const ps = l.personer ?? [];
      if (!l.hemma || !ps.length) return false;
      const vals = ps.map((p) => l.hemma!(p));
      if (v.vem === 'någon' || v.vem === 'ingen') {
        if (vals.some((x) => x === null) && !vals.some((x) => x === true)) return false;
        const any = vals.some((x) => x === true);
        return (v.vem === 'någon') === v.ja ? any : !any;
      }
      const r = l.hemma(v.vem);
      return r === null ? false : r === v.ja;
    }
    case 'ute_under':
      return l.ute !== null && l.ute !== undefined && l.ute < v.grader;
  }
}

/**
 * Nyckel för en tidsstyrd start som ska köras nu, eller null. Nyckeln gör att
 * samma tillfälle bara körs en gång (sparas per rutin).
 */
export function tidsNyckel(t: Trigger, now: Date, today: number[] | null, tomorrow: number[] | null, prevPrice: number | null): string | null {
  const d = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  const h = now.getHours();
  switch (t.typ) {
    case 'klockan': {
      const wd = ((now.getDay() + 6) % 7) + 1;
      if (t.dagar?.length && !t.dagar.includes(wd)) return null;
      const m = h * 60 + now.getMinutes();
      const target = min(t.tid);
      return m >= target && m < target + 10 ? `${d} ${t.tid}` : null;
    }
    case 'billigast': {
      const best = cheapestInWindow(now, t.fran, t.till, today, tomorrow);
      return best && best.day === 0 && best.hour === h ? `${d} ${h}` : null;
    }
    case 'pris_over':
    case 'pris_under': {
      const p = today?.[h];
      if (p === undefined || p === null) return null;
      const over = t.typ === 'pris_over';
      const hit = over ? p > t.ore : p < t.ore;
      const was = prevPrice === null ? false : over ? prevPrice > t.ore : prevPrice < t.ore;
      return hit && !was ? `${d} ${h}` : null;
    }
    default:
      return null;
  }
}

// ---- förslag: det Claude har märkt ----------------------------------------------------

export interface EnhetLage {
  id: string;
  name: string;
  kind: string;
  running: boolean;
  /** Knapparna som finns just nu. */
  knappar: string[];
  /** Laddeffekt i kW om det är en laddare som laddar. */
  kw?: number | null;
  /** Bilen: laddnivå i procent och om den står hemma. */
  soc?: number | null;
  hemma?: boolean | null;
}

export interface Forslag {
  id: string;
  rubrik: string;
  /** Vad panelen faktiskt såg – siffror, inte gissningar. */
  sag: string;
  forslag: string;
  ja: string;
  rutin?: RutinUtkast;
  /** Något som görs direkt när familjen säger ja (utöver rutinen). */
  direkt?: Atgard;
}

const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;

export function forslag(o: {
  now: Date;
  today: number[] | null;
  tomorrow: number[] | null;
  enheter: EnhetLage[];
  rutiner: Rutin[];
  personer?: { name: string; where: 'hemma' | 'borta' | 'okant' }[];
  ute?: number | null;
}): Forslag[] {
  const out: Forslag[] = [];
  const h = o.now.getHours();
  const p = o.today?.[h] ?? null;
  const har = (pred: (r: Rutin) => boolean) => o.rutiner.some(pred);
  const night = cheapestInWindow(o.now, '22:00', '07:00', o.today, o.tomorrow);

  // 1. Laddaren laddar dyrt fast natten är billigare.
  const ladd = o.enheter.find((e) => e.kind === 'laddare' && e.running);
  if (ladd && p !== null && night && p - night.price >= 30 && !(night.day === 0 && night.hour === h)) {
    const kw = ladd.kw ?? null;
    const perH = kw ? Math.round(((p - night.price) / 100) * kw * 10) / 10 : null;
    const finns = o.rutiner.find((r) => r.pa && r.nar.typ === 'billigast' && r.gor.some((a) => a.typ === 'knapp' && a.enhet === ladd.name));
    const kanPausa = ladd.knappar.includes('Stoppa');
    if (!finns || kanPausa)
      out.push({
        id: 'ladda-billigt',
        rubrik: 'Laddaren laddar när elen är dyr',
        sag: `Laddaren laddar nu${kw ? ` med ${(Math.round(kw * 10) / 10).toString().replace('.', ',')} kW` : ''} och elen kostar ${ore(p)}. Billigast i natt är ${hh(night.hour)} för ${ore(night.price)}${perH ? ` – ungefär ${String(perH).replace('.', ',')} kr billigare per timme` : ''}.`,
        forslag: finns
          ? `Pausa nu? Rutinen ”${finns.namn}” startar laddningen igen ${hh(night.hour)}.`
          : kanPausa
            ? 'Pausa nu och låt en rutin starta laddningen vid nattens billigaste timme?'
            : 'Låt en rutin starta laddningen vid nattens billigaste timme framöver?',
        ja: finns ? 'Ja, pausa' : 'Ja, ladda i natt',
        direkt: kanPausa ? { typ: 'knapp', enhet: ladd.name, knapp: 'Stoppa' } : undefined,
        rutin: finns
          ? undefined
          : {
              namn: 'Ladda bilen billigt',
              egnaOrd: '',
              nar: { typ: 'billigast', fran: '22:00', till: '07:00' },
              om: [],
              gor: [{ typ: 'knapp', enhet: ladd.name, knapp: 'Ladda nu' }],
              av: 'Förslag',
            },
      });
  }

  // 2. Tvätten blir liggande: påminn om torktumlaren.
  const tvatt = o.enheter.find((e) => e.kind === 'tvatt');
  const tork = o.enheter.find((e) => e.kind === 'tork');
  if (tvatt && tork && !har((r) => r.nar.typ === 'klar' && r.nar.enhet === tvatt.name && !!r.nar.efterMin)) {
    out.push({
      id: 'tvatt-glomd',
      rubrik: 'Tvätten som blir liggande',
      sag: `${tvatt.name} och ${lower(tork.name)} finns båda i Hemmet. Panelen ser när tvätten blir klar, men inte om någon flyttar den.`,
      forslag: `Säg till igen 30 minuter efter att tvätten är klar, om ${lower(tork.name)} inte har startat?`,
      ja: 'Ja, påminn',
      rutin: {
        namn: 'Glöm inte tvätten',
        egnaOrd: '',
        nar: { typ: 'klar', enhet: tvatt.name, efterMin: 30 },
        om: [{ typ: 'igang', enhet: tork.name, ja: false }],
        gor: [{ typ: 'saga', text: 'Tvätten har legat klar en halvtimme. Dags att flytta den till torken.' }],
        av: 'Förslag',
      },
    });
  }

  // 3. Dyr kväll i morgon: säg till innan.
  const peak = o.tomorrow ? Math.max(...o.tomorrow) : null;
  if (peak !== null && peak > 200 && !har((r) => r.nar.typ === 'pris_over')) {
    const ph = o.tomorrow!.indexOf(peak);
    out.push({
      id: 'dyr-el',
      rubrik: 'Dyr el i morgon',
      sag: `I morgon kl ${hh(ph)} kostar elen ${ore(peak)}, mot ${ore(Math.min(...o.tomorrow!))} som lägst.`,
      forslag: 'Säg till på panelen när elen går över 2 kr, så att disk och tvätt kan vänta?',
      ja: 'Ja, säg till',
      rutin: {
        namn: 'Varna för dyr el',
        egnaOrd: '',
        nar: { typ: 'pris_over', ore: 200 },
        om: [],
        gor: [{ typ: 'saga', text: 'Elen kostar över 2 kr just nu. Vänta gärna med disk, tvätt och laddning.' }],
        av: 'Förslag',
      },
    });
  }

  // 4. Disken eller tvätten går när det är dyrt.
  const dyr = o.enheter.find((e) => (e.kind === 'disk' || e.kind === 'tvatt') && e.running);
  if (dyr && p !== null && night && p - night.price >= 50 && !har((r) => r.nar.typ === 'billigast' && r.gor.some((a) => a.typ === 'saga'))) {
    out.push({
      id: 'pamin-billigt',
      rubrik: `${dyr.name} går när elen är dyr`,
      sag: `${dyr.name} startade när elen kostar ${ore(p)}. I natt ${hh(night.hour)} kostar den ${ore(night.price)}.`,
      forslag: 'Påminn på kvällen om när det är billigast att starta?',
      ja: 'Ja, påminn',
      rutin: {
        namn: 'Billigaste timmen i kväll',
        egnaOrd: '',
        nar: { typ: 'klockan', tid: '21:00' },
        om: [],
        gor: [{ typ: 'saga', text: 'Vill ni köra disk eller tvätt? Billigast i natt syns under Värme.' }],
        av: 'Förslag',
      },
    });
  }

  // 5. Tv:n står på sent.
  const tv = o.enheter.find((e) => e.kind === 'tv' && e.running);
  if (tv && (h >= 23 || h < 5) && tv.knappar.includes('Stäng av') && !har((r) => r.gor.some((a) => a.typ === 'knapp' && a.enhet === tv.name))) {
    out.push({
      id: 'tv-natt',
      rubrik: 'Tv:n är på sent',
      sag: `${tv.name} är på nu, klockan ${hh(h).slice(0, 2)}:${String(o.now.getMinutes()).padStart(2, '0')}.`,
      forslag: 'Stäng av tv:n klockan 01 om den fortfarande är på?',
      ja: 'Ja, varje natt',
      rutin: {
        namn: 'Tv:n av på natten',
        egnaOrd: '',
        nar: { typ: 'klockan', tid: '01:00' },
        om: [{ typ: 'igang', enhet: tv.name, ja: true }],
        gor: [{ typ: 'knapp', enhet: tv.name, knapp: 'Stäng av' }],
        av: 'Förslag',
      },
    });
  }
  // 6. Alla har gått men tv:n står på.
  const folk = o.personer ?? [];
  const tvPa = o.enheter.find((e) => e.kind === 'tv' && e.running && e.knappar.includes('Stäng av'));
  if (tvPa && folk.length && folk.every((p) => p.where === 'borta') && !har((r) => r.nar.typ === 'gar_hemifran' && r.nar.vem === 'alla')) {
    out.push({
      id: 'tv-alla-borta',
      rubrik: 'Tv:n är på fast ingen är hemma',
      sag: `${folk.map((p) => p.name).join(' och ')} är borta, men ${tvPa.name} står på.`,
      forslag: 'Stäng av den nu, och varje gång alla har gått hemifrån?',
      ja: 'Ja, stäng av',
      direkt: { typ: 'knapp', enhet: tvPa.name, knapp: 'Stäng av' },
      rutin: {
        namn: 'Tv:n av när alla gått',
        egnaOrd: '',
        nar: { typ: 'gar_hemifran', vem: 'alla' },
        om: [],
        gor: [{ typ: 'knapp', enhet: tvPa.name, knapp: 'Stäng av' }],
        av: 'Förslag',
      },
    });
  }

  // 7. Kalla morgnar: förvärm bilen.
  const bil = o.enheter.find((e) => e.kind === 'bil' && e.knappar.includes('Förvärm'));
  if (bil && o.ute !== null && o.ute !== undefined && o.ute < 2 && !har((r) => r.gor.some((a) => a.typ === 'knapp' && a.enhet === bil.name && a.knapp === 'Förvärm'))) {
    out.push({
      id: 'forvarm-bilen',
      rubrik: 'Kalla morgnar',
      sag: `Det är ${String(Math.round(o.ute * 10) / 10).replace('.', ',')}° ute. ${bil.name} kan förvärmas från panelen${bil.soc !== null && bil.soc !== undefined ? ` och har ${Math.round(bil.soc)} % i batteriet` : ''}.`,
      forslag: 'Förvärm bilen 07:00 på vardagar när det är minusgrader och bilen står hemma?',
      ja: 'Ja, förvärm',
      rutin: {
        namn: 'Varm bil på morgonen',
        egnaOrd: '',
        nar: { typ: 'klockan', tid: '07:00', dagar: [1, 2, 3, 4, 5] },
        om: [{ typ: 'ute_under', grader: 0 }],
        gor: [{ typ: 'knapp', enhet: bil.name, knapp: 'Förvärm' }],
        av: 'Förslag',
      },
    });
  }
  return out;
}

/** Färdiga rutiner som går att lägga till utan Claude, byggda av husets enheter. */
export function mallar(enheter: EnhetLage[]): RutinUtkast[] {
  const out: RutinUtkast[] = [];
  const ladd = enheter.find((e) => e.kind === 'laddare');
  const tvatt = enheter.find((e) => e.kind === 'tvatt');
  const tork = enheter.find((e) => e.kind === 'tork');
  const tv = enheter.find((e) => e.kind === 'tv');
  if (ladd) out.push({ namn: 'Ladda bilen billigt', egnaOrd: '', nar: { typ: 'billigast', fran: '22:00', till: '07:00' }, om: [], gor: [{ typ: 'knapp', enhet: ladd.name, knapp: 'Ladda nu' }], av: 'Mall' });
  if (tvatt)
    out.push({
      namn: 'Glöm inte tvätten',
      egnaOrd: '',
      nar: { typ: 'klar', enhet: tvatt.name, efterMin: 30 },
      om: tork ? [{ typ: 'igang', enhet: tork.name, ja: false }] : [],
      gor: [{ typ: 'saga', text: 'Tvätten har legat klar en halvtimme.' }],
      av: 'Mall',
    });
  out.push({ namn: 'Varna för dyr el', egnaOrd: '', nar: { typ: 'pris_over', ore: 200 }, om: [], gor: [{ typ: 'saga', text: 'Elen kostar över 2 kr just nu.' }], av: 'Mall' });
  if (tv) out.push({ namn: 'Tv:n av på natten', egnaOrd: '', nar: { typ: 'klockan', tid: '01:00' }, om: [{ typ: 'igang', enhet: tv.name, ja: true }], gor: [{ typ: 'knapp', enhet: tv.name, knapp: 'Stäng av' }], av: 'Mall' });
  const bil = enheter.find((e) => e.kind === 'bil');
  if (bil)
    out.push({
      namn: 'Varm bil på morgonen',
      egnaOrd: '',
      nar: { typ: 'klockan', tid: '07:00', dagar: [1, 2, 3, 4, 5] },
      om: [{ typ: 'ute_under', grader: 0 }],
      gor: [{ typ: 'knapp', enhet: bil.name, knapp: 'Förvärm' }],
      av: 'Mall',
    });
  if (tv) out.push({ namn: 'Tv:n av när alla gått', egnaOrd: '', nar: { typ: 'gar_hemifran', vem: 'alla' }, om: [], gor: [{ typ: 'knapp', enhet: tv.name, knapp: 'Stäng av' }], av: 'Mall' });
  out.push({ namn: 'Välkommen hem', egnaOrd: '', nar: { typ: 'kommer_hem', vem: 'någon' }, om: [{ typ: 'tid_mellan', fran: '16:00', till: '22:00' }], gor: [{ typ: 'saga', text: 'Välkommen hem! Kolla Familjen för kvällens kalender.' }], av: 'Mall' });
  out.push({ namn: 'Sopkvällen', egnaOrd: '', nar: { typ: 'klockan', tid: '19:00', dagar: [3] }, om: [], gor: [{ typ: 'saga', text: 'Soporna ska ut i kväll.' }], av: 'Mall' });
  return out;
}
