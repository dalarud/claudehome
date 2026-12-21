/**
 * Familjeplaneringen: de närmaste två veckorna dag för dag, krockar som panelen själv hittar,
 * och Claudes överblick med konkreta förslag. Inget här ändrar något: förslagen blir knappar
 * som någon måste trycka på.
 */

export interface PlanEvent {
  /** Panelens egna händelser har id (kan ändras och tas bort). Telefonernas saknar. */
  id?: string;
  date: string;
  /** "HH:MM", eller tom för heldag. */
  time: string;
  end?: string;
  title: string;
  plats?: string;
  /** "Kom ihåg", t.ex. från ett skolbrev. */
  notering?: string;
  /** Namnen på de det gäller. Tomt: hela familjen. */
  vem: string[];
  vemIds?: string[];
  colors?: string[];
  fran: 'panel' | 'telefon';
  /** Kalenderns namn i telefonen, t.ex. "Svenska helgdagar". */
  kalender?: string;
  /** Varför händelsen gäller just de personerna (visas i detaljerna). */
  vemKalla?: VemKalla;
  /** Telefonens händelse: nyckel för att välja vem den gäller i panelen. */
  nyckel?: string;
  /** Flera dagar i rad som lagts in tillsammans (tas bort tillsammans). */
  serie?: string;
  /** Serien upprepas varje vecka (annars: dagar i rad). */
  upprepa?: 'vecka';
  /** Hela seriens första och sista dag och antal (även utanför de två veckorna). */
  serieFran?: string;
  serieTill?: string;
  serieAntal?: number;
}

/**
 * vald: någon har valt i panelen. namn: namnet står i titeln. claude: Claude
 * kopplade den utifrån mönster i kalendern. kalender: kalendern heter som
 * personen (t.ex. "Sofia" eller "erik.x@…"). Vems telefon den kom från säger
 * inget: familjekalendrar delas mellan telefonerna.
 */
export type VemKalla = 'vald' | 'namn' | 'claude' | 'kalender';

export interface PlanDag {
  date: string;
  events: PlanEvent[];
}

export interface Krock {
  date: string;
  a: PlanEvent;
  b: PlanEvent;
  /** Vilka som skulle behöva vara på två ställen. Tomt: hela familjen. */
  vem: string[];
}

export type PunktTyp = 'krock' | 'forbered' | 'handla' | 'skjuts' | 'tips';

export type Handling =
  | { typ: 'handla'; saker: string[] }
  | { typ: 'handelse'; datum: string; tid: string; titel: string; vem: string[] };

export interface PlanPunkt {
  /** ÅÅÅÅ-MM-DD om punkten gäller en viss dag. */
  dag?: string;
  typ: PunktTyp;
  text: string;
  /** Två till fyra ord, för knappen i schemat ("Skjuts till pianot"). */
  rubrik?: string;
  handling?: Handling;
}

/** Ledig tid som Claude ser i kalendern, med varför. */
export interface LedigTid {
  dag: string;
  /** Minuter från midnatt. */
  s: number;
  slut: number;
  /** Vilka som är lediga (namn). Tomt: hela familjen. */
  vem: string[];
  text: string;
}

export interface Plan {
  overblick: string;
  punkter: PlanPunkt[];
  /** Bara från Claude; panelen gissar aldrig själv när familjen är ledig. */
  ledigt?: LedigTid[];
  /** Claudes koppling av händelser utan namn till personer (bara när kalendern visar det tydligt). */
  koppla?: { titel: string; vem: string[] }[];
  /** Namn i kalendern på personer i hushållet som inte finns i familjen än. */
  personer?: string[];
}

/** Helgdagskalendrar (Svenska helgdagar, Holidays in …) visas som en rad under datumet, inte som händelser. */
export const arHelgdag = (e: PlanEvent) => !e.time && /helgdag|holiday|röda dagar|feriados|festivi/i.test(e.kalender ?? '');

const SVENSK = /sverige|svensk/i;
/**
 * Finns en svensk helgdagskalender tas andra länders bort (Helgdagar i Italien och liknande):
 * de skulle bara ta plats. Annars behålls allt.
 */
export function utanUtlandskaHelgdagar(events: PlanEvent[]): PlanEvent[] {
  const svensk = events.some((e) => arHelgdag(e) && SVENSK.test(e.kalender ?? ''));
  return svensk ? events.filter((e) => !arHelgdag(e) || SVENSK.test(e.kalender ?? '')) : events;
}

/** Dagens helgdagar, en gång var (samma dag finns ofta i flera kalendrar). Svenska först. */
export function helgdagar(dag: PlanDag): string[] {
  const sv = (e: PlanEvent) => Number(/sverige|svensk/i.test(e.kalender ?? '')) * 2 + Number(/^[A-ZÅÄÖ]/.test(e.title));
  const h = dag.events.filter(arHelgdag).sort((a, b) => sv(b) - sv(a));
  const sett = new Set<string>();
  const ut: string[] = [];
  for (const e of h) {
    const k = e.title.toLowerCase().replace(/[^a-zåäö]/g, '');
    if (sett.has(k)) continue;
    sett.add(k);
    ut.push(e.title);
  }
  return ut;
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const minuter = (t: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

const VECKODAG = ['söndag', 'måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag'];

/** "måndag 22/12", eller "i dag"/"i morgon". */
export function dagNamn(date: string, nu: Date, stor = false): string {
  const [y, m, d] = date.split('-').map(Number);
  const dag = new Date(y, m - 1, d);
  const idag = new Date(nu.getFullYear(), nu.getMonth(), nu.getDate());
  const diff = Math.round((dag.getTime() - idag.getTime()) / 86_400_000);
  const s = diff === 0 ? 'i dag' : diff === 1 ? 'i morgon' : `${VECKODAG[dag.getDay()]} ${d}/${m}`;
  return stor ? s[0].toUpperCase() + s.slice(1) : s;
}

/** Händelserna i dagar från och med i dag, heldagar först och sedan i tidsordning. */
export function byggDagar(events: PlanEvent[], nu: Date, antal = 14): PlanDag[] {
  const dagar: PlanDag[] = [];
  for (let i = 0; i < antal; i++) {
    const date = ymd(new Date(nu.getFullYear(), nu.getMonth(), nu.getDate() + i));
    const ev = events
      .filter((e) => e.date === date)
      .sort((a, b) => (a.time || '').localeCompare(b.time || '') || a.title.localeCompare(b.title, 'sv'));
    dagar.push({ date, events: ev });
  }
  return dagar;
}

/**
 * Vilka två händelser delar. Tom lista betyder hela familjen; saknar båda namn vet panelen
 * inte vem de gäller (ofta två saker ur samma skolbrev) och räknar det inte som krock.
 */
function gemensamma(a: string[], b: string[]): string[] | null {
  if (!a.length && !b.length) return null;
  if (!a.length) return b;
  if (!b.length) return a;
  const s = a.filter((x) => b.includes(x));
  return s.length ? s : null;
}

/**
 * Krockar: två händelser med tid som överlappar och gäller samma person
 * (eller hela familjen). Utan sluttid räknas en timme.
 */
export function krockar(dag: PlanDag): Krock[] {
  const tidsatta = dag.events
    .map((e) => {
      const s = minuter(e.time);
      if (s === null) return null;
      const slut = e.end ? minuter(e.end) : null;
      return { e, s, slut: slut !== null && slut > s ? slut : s + 60 };
    })
    .filter((x): x is { e: PlanEvent; s: number; slut: number } => !!x);
  const ut: Krock[] = [];
  for (let i = 0; i < tidsatta.length; i++)
    for (let j = i + 1; j < tidsatta.length; j++) {
      const a = tidsatta[i];
      const b = tidsatta[j];
      if (a.s >= b.slut || b.s >= a.slut) continue;
      if (sammaHandelse(a.e, b.e)) continue;
      const vem = gemensamma(a.e.vem, b.e.vem);
      if (vem === null) continue;
      ut.push({ date: dag.date, a: a.e, b: b.e, vem });
    }
  return ut;
}

const enkel = (t: string) => t.toLowerCase().replace(/[^a-zåäö0-9]+/g, ' ').trim();
/** Samma sak från två kalendrar ("Julavslutning" och "Julavslutning · Kyrkan") är ingen krock. */
function sammaHandelse(a: PlanEvent, b: PlanEvent): boolean {
  if (a.time !== b.time) return false;
  const x = enkel(a.title);
  const y = enkel(b.title);
  return !!x && !!y && (x.startsWith(y) || y.startsWith(x));
}

const namnLista = (n: string[]) => (n.length < 2 ? (n[0] ?? '') : `${n.slice(0, -1).join(', ')} och ${n[n.length - 1]}`);

/** Händelser med "kom ihåg" som infaller inom tre dagar. */
function forberedelser(dagar: PlanDag[]): PlanPunkt[] {
  return dagar
    .slice(0, 4)
    .flatMap((d) => d.events.filter((e) => e.notering).map((e) => ({ dag: d.date, e })))
    .map(({ dag, e }) => ({ dag, typ: 'forbered' as const, rubrik: e.title, text: `${e.title}: ${e.notering}` }));
}

/** Det panelen kan säga utan Claude: krockar, förberedelser och fullspäckade dagar. */
export function enkelPlan(dagar: PlanDag[], nu: Date): Plan {
  const punkter: PlanPunkt[] = [];
  for (const d of dagar)
    for (const k of krockar(d))
      punkter.push({
        dag: d.date,
        typ: 'krock',
        rubrik: `${k.a.title} och ${k.b.title}`,
        text: `${dagNamn(d.date, nu, true)}: ${k.a.title} (${k.a.time}) och ${k.b.title} (${k.b.time}) krockar${k.vem.length ? ` för ${namnLista(k.vem)}` : ''}. Någon annan behöver ta en av dem, eller så flyttas den ena.`,
      });
  punkter.push(...forberedelser(dagar));
  for (const d of dagar.slice(0, 7)) {
    const tid = d.events.filter((e) => e.time);
    if (tid.length >= 4) punkter.push({ dag: d.date, typ: 'tips', rubrik: 'Full dag', text: `${dagNamn(d.date, nu, true)} är full: ${tid.length} saker med tid. Planera maten dagen före.` });
  }
  const vecka = dagar.slice(0, 7);
  const antal = vecka.reduce((n, d) => n + d.events.filter((e) => !arHelgdag(e)).length, 0);
  const lediga = vecka.filter((d) => !d.events.some((e) => !arHelgdag(e))).length;
  const overblick = !antal
    ? 'Inget inplanerat den närmaste veckan.'
    : `${antal} ${antal === 1 ? 'sak' : 'saker'} den närmaste veckan${lediga ? `, ${lediga} ${lediga === 1 ? 'dag' : 'dagar'} utan något inbokat` : ''}.${punkter.some((p) => p.typ === 'krock') ? ' Det finns krockar att lösa.' : ''}`;
  return { overblick, punkter };
}

/** Faktan Claude får: dagarna, krockarna och familjen. */
export function planFakta(dagar: PlanDag[], nu: Date, familj: string[], medRef = false): string {
  let ref = 0;
  const rader: string[] = [`I dag är det ${dagNamn(ymd(nu), nu)} ${ymd(nu)}, klockan ${String(nu.getHours()).padStart(2, '0')}:${String(nu.getMinutes()).padStart(2, '0')}.`];
  if (familj.length) rader.push(`Familjen: ${familj.join(', ')}.`);
  rader.push('Kalendern (vem: tomt betyder hela familjen):');
  for (const d of dagar) {
    const hd = helgdagar(d);
    const ev = d.events.filter((e) => !arHelgdag(e));
    rader.push(`${d.date} (${dagNamn(d.date, nu)})${hd.length ? ` [helgdag: ${hd.join(', ')}]` : ''}:${ev.length ? '' : ' inget inbokat'}`);
    for (const e of ev)
      rader.push(
        `  - ${medRef ? `#${++ref} ` : ''}${e.time ? `${e.time}${e.end ? `–${e.end}` : ''}` : 'heldag'} ${e.title}${e.vem.length ? ` [${e.vem.join(', ')}]` : ''}${e.plats ? ` @ ${e.plats}` : ''}${e.notering ? ` (kom ihåg: ${e.notering})` : ''}${medRef && e.fran === 'telefon' ? ' (telefon)' : ''}`,
      );
  }
  const k = dagar.flatMap(krockar);
  if (k.length) {
    rader.push('Krockar som panelen hittat:');
    for (const x of k) rader.push(`  - ${x.date}: ${x.a.title} ${x.a.time} och ${x.b.title} ${x.b.time}${x.vem.length ? ` (${x.vem.join(', ')})` : ''}`);
  }
  return rader.join('\n');
}

/** Händelserna i samma ordning som numren (#1, #2 …) i `planFakta(…, true)`. */
export function refHandelser(dagar: PlanDag[]): PlanEvent[] {
  return dagar.flatMap((d) => d.events.filter((e) => !arHelgdag(e)));
}

export const PLAN_UPPGIFT = `Du hjälper familjen att planera de närmaste två veckorna. Svara ENDAST med JSON:
{"overblick": "två eller tre korta meningar: hur veckan ser ut och det viktigaste att ta tag i",
 "ledigt": [{"dag": "ÅÅÅÅ-MM-DD", "fran": "HH:MM", "till": "HH:MM", "vem": [], "text": "varför"}],
 "punkter": [{"dag": "ÅÅÅÅ-MM-DD", "typ": "krock|forbered|handla|skjuts|tips", "rubrik": "två till fyra ord", "text": "en konkret mening", "handling": {"typ": "handla", "saker": ["lussebullar"]}}],
 "koppla": [{"titel": "exakt titel ur kalendern", "vem": ["namn"]}],
 "personer": ["namn"]}
Regler:
- Högst sex punkter, viktigast och närmast först. Hellre färre än luddiga.
- "rubrik": två till fyra ord som säger vad punkten gäller, t.ex. "Skjuts till pianot" eller "Lussebullar till Sara".
- Varje punkt ska vara konkret: vad, vem och när. Föreslå en lösning, inte bara ett problem (t.ex. vem som kan skjutsa, eller att flytta något).
- "ledigt": den tid du bedömer att familjen (eller någon) verkligen är ledig och kan använda, högst tio luckor: {"dag":"ÅÅÅÅ-MM-DD","fran":"HH:MM","till":"HH:MM","vem":["namn"] eller [] för alla,"text":"kort varför, t.ex. 'Juldagen, inget inbokat efter julbordet'"}. Bygg bara på kalendern: heldagar (ledighet, resor, helgdagar), vad som ligger före och efter, och mönster som syns (t.ex. arbetspass, skola, träningar som återkommer). Räkna med restid och måltider. Ta inte med nätter eller tid du inte kan motivera; hellre färre luckor. Använd gärna luckorna i punkterna (när det passar att handla, baka eller göra något tillsammans).
- "krock": bara krockar som står i fakta. "forbered": något som ska tas med, fixas eller köpas före en händelse. "handla": saker att köpa, med handling {"typ":"handla","saker":[...]}. "skjuts": vem som behöver skjuts vart. "tips": en lucka att använda eller något att planera.
- En punkt kan föreslå en ny händelse med handling {"typ":"handelse","datum":"ÅÅÅÅ-MM-DD","tid":"HH:MM","titel":"...","vem":["namn"]}, t.ex. en påminnelse kvällen före. Bara när det verkligen hjälper.
- "koppla": händelser som saknar person men där kalendern tydligt visar vem de gäller (t.ex. "Fotboll" när samma aktivitet står med ett namn en annan dag, eller "Pianolektion" när det är Almas). Titeln exakt som i fakta. Gissa inte: hellre tomt.
- "personer": förnamn i kalendern på personer som verkar höra till hushållet (t.ex. "Sofia jobbar", "Hjalmar idrott") men inte står bland familjen. Inte kollegor, läkare eller platser. Annars [].
- I "koppla" och "vem" får du använda både familjens namn och namnen i "personer".
- Använd bara namn och händelser som står i fakta. Hitta inte på tider, platser eller personer.
- Svenska, vardagligt, utan hälsning.`;

const TYPER: PunktTyp[] = ['krock', 'forbered', 'handla', 'skjuts', 'tips'];
const str = (x: unknown, max = 300) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, max) : undefined);

/** Läs Claudes svar. Ogiltiga delar tas bort; inget giltigt alls ger null. */
/**
 * Första JSON-objektet i texten. Tål text före och efter, kodstaket och
 * avslutande kommatecken (som modeller ibland skriver).
 */
export function forstaJson(text: string): unknown {
  for (let i = text.indexOf('{'); i >= 0; i = text.indexOf('{', i + 1)) {
    let djup = 0;
    let iStr = false;
    for (let k = i; k < text.length; k++) {
      const c = text[k];
      if (iStr) {
        if (c === '\\') k++;
        else if (c === '"') iStr = false;
      } else if (c === '"') iStr = true;
      else if (c === '{') djup++;
      else if (c === '}' && --djup === 0) {
        const bit = text.slice(i, k + 1);
        for (const t of [bit, bit.replace(/,\s*([}\]])/g, '$1')]) {
          try {
            return JSON.parse(t);
          } catch {
            /* prova nästa */
          }
        }
        break;
      }
    }
  }
  return null;
}

export function tolkaPlan(text: string): Plan | null {
  const j = forstaJson(text);
  if (!j || typeof j !== 'object') return null;
  const o = j as Record<string, unknown>;
  const overblick = str(o.overblick, 600);
  const punkter: PlanPunkt[] = [];
  for (const p of Array.isArray(o.punkter) ? o.punkter.slice(0, 8) : []) {
    if (!p || typeof p !== 'object') continue;
    const x = p as Record<string, unknown>;
    const text = str(x.text);
    if (!text) continue;
    const typ = TYPER.includes(x.typ as PunktTyp) ? (x.typ as PunktTyp) : 'tips';
    const dag = typeof x.dag === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.dag) ? x.dag : undefined;
    let handling: Handling | undefined;
    const h = x.handling as Record<string, unknown> | undefined;
    if (h?.typ === 'handla' && Array.isArray(h.saker)) {
      const saker = h.saker.map((s) => str(s, 60)).filter((s): s is string => !!s).slice(0, 10);
      if (saker.length) handling = { typ: 'handla', saker };
    } else if (h?.typ === 'handelse' && typeof h.datum === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h.datum) && str(h.titel)) {
      const tid = typeof h.tid === 'string' && /^\d{1,2}:\d{2}$/.test(h.tid) ? h.tid.padStart(5, '0') : '';
      const vem = Array.isArray(h.vem) ? h.vem.map((v) => str(v, 40)).filter((v): v is string => !!v) : [];
      handling = { typ: 'handelse', datum: h.datum, tid, titel: str(h.titel, 120)!, vem };
    }
    const rubrik = str(x.rubrik, 40);
    punkter.push({ ...(dag ? { dag } : {}), typ, text, ...(rubrik ? { rubrik } : {}), ...(handling ? { handling } : {}) });
  }
  const ledigt: LedigTid[] = [];
  for (const l of Array.isArray(o.ledigt) ? o.ledigt.slice(0, 14) : []) {
    if (!l || typeof l !== 'object') continue;
    const x = l as Record<string, unknown>;
    const s = typeof x.fran === 'string' ? minuter(x.fran) : null;
    const sl = typeof x.till === 'string' ? (x.till === '24:00' ? 1440 : minuter(x.till)) : null;
    if (typeof x.dag !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.dag) || s === null || sl === null || sl <= s) continue;
    const vem = Array.isArray(x.vem) ? x.vem.map((v) => str(v, 40)).filter((v): v is string => !!v) : [];
    ledigt.push({ dag: x.dag, s, slut: sl, vem, text: str(x.text, 200) ?? '' });
  }
  const koppla: { titel: string; vem: string[] }[] = [];
  for (const k of Array.isArray(o.koppla) ? o.koppla.slice(0, 30) : []) {
    if (!k || typeof k !== 'object') continue;
    const x = k as Record<string, unknown>;
    const titel = str(x.titel, 120);
    const vem = Array.isArray(x.vem) ? x.vem.map((v) => str(v, 40)).filter((v): v is string => !!v) : [];
    if (titel && vem.length) koppla.push({ titel, vem });
  }
  const personer = [...new Set((Array.isArray(o.personer) ? o.personer : []).map((x) => str(x, 30)).filter((x): x is string => !!x && /^\p{Lu}[\p{L}-]{1,29}$/u.test(x)))].slice(0, 8);
  if (!overblick && !punkter.length && !ledigt.length) return null;
  return { overblick: overblick ?? '', punkter, ...(ledigt.length ? { ledigt } : {}), ...(koppla.length ? { koppla } : {}), ...(personer.length ? { personer } : {}) };
}

/** Ändras kalendern ska Claude titta igen; samma kalender ger samma nyckel. */
export function planNyckel(dagar: PlanDag[]): string {
  const s = dagar.map((d) => d.date + d.events.map((e) => `${e.time}${e.end ?? ''}${e.title}${e.vem.join()}${e.notering ?? ''}`).join('|')).join('#');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

// ---- tidslinjen -------------------------------------------------------------

export interface Block {
  e: PlanEvent;
  /** Minuter från midnatt. */
  s: number;
  slut: number;
  /** Kolumn och antal kolumner när block överlappar. */
  kol: number;
  antal: number;
}


/** Händelserna med tid som block, sida vid sida där de överlappar. */
export function block(events: PlanEvent[]): Block[] {
  const b = events
    .map((e) => {
      const s = minuter(e.time);
      if (s === null) return null;
      const sl = e.end ? minuter(e.end) : null;
      return { e, s, slut: sl !== null && sl > s ? sl : s + 60, kol: 0, antal: 1 };
    })
    .filter((x): x is Block => !!x)
    .sort((a, b) => a.s - b.s || b.slut - a.slut);
  // Grupper av block som hänger ihop; inom en grupp får varje block första lediga kolumn.
  let grupp: Block[] = [];
  let gruppSlut = -1;
  const stang = () => {
    const n = Math.max(1, ...grupp.map((x) => x.kol + 1));
    for (const x of grupp) x.antal = n;
    grupp = [];
  };
  for (const x of b) {
    if (x.s >= gruppSlut) {
      stang();
      gruppSlut = -1;
    }
    const upptagna = new Set(grupp.filter((g) => g.slut > x.s).map((g) => g.kol));
    let k = 0;
    while (upptagna.has(k)) k++;
    x.kol = k;
    grupp.push(x);
    gruppSlut = Math.max(gruppSlut, x.slut);
  }
  stang();
  return b;
}

export const klocka = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
/** "16–21" eller "16:30–21". */
export const spann = (l: { s: number; slut: number }) => [l.s, l.slut].map((m) => (m % 60 ? klocka(m) : String(m / 60))).join('–');

/** Timmarna tidslinjen visar: 7–21, utökat så att allt får plats. */
export function timmar(dagar: PlanDag[]): { fran: number; till: number } {
  const b = dagar.flatMap((d) => block(d.events));
  const fran = Math.min(7, ...b.map((x) => Math.floor(x.s / 60)));
  const till = Math.max(21, ...b.map((x) => Math.ceil(x.slut / 60)));
  return { fran, till: Math.min(24, till) };
}

// ---- heldagar som band -------------------------------------------------------

export interface Band {
  e: PlanEvent;
  /** Index för första dagen i de visade dagarna, och hur många dagar bandet täcker. */
  start: number;
  langd: number;
  rad: number;
  /** Alla dagarnas händelser i bandet (samma heldag ligger en gång per dag). */
  alla: PlanEvent[];
}

/**
 * Heldagar som sammanhängande band över de dagar de gäller (som i en kalenderapp),
 * packade i högst `maxRader` rader. Det som inte får plats räknas per dag i `dolda`.
 */
export function heldagsband(dagar: PlanDag[], visa: (e: PlanEvent) => boolean = () => true, maxRader = 3): { band: Band[]; dolda: PlanEvent[][]; rader: number } {
  const nyckel = (e: PlanEvent) => `${e.title.trim().toLowerCase()}|${[...e.vem].sort().join(',')}`;
  const band: Band[] = [];
  const oppna = new Map<string, Band>();
  dagar.forEach((d, i) => {
    for (const e of d.events) {
      if (e.time || arHelgdag(e) || !visa(e)) continue;
      const k = nyckel(e);
      const b = oppna.get(k);
      if (b && b.start + b.langd === i) {
        b.langd++;
        b.alla.push(e);
      } else if (!b || b.start + b.langd <= i) {
        const nytt = { e, start: i, langd: 1, rad: 0, alla: [e] };
        band.push(nytt);
        oppna.set(k, nytt);
      }
    }
  });
  band.sort((a, b) => a.start - b.start || b.langd - a.langd || a.e.title.localeCompare(b.e.title, 'sv'));
  const radSlut: number[] = [];
  const dolda: PlanEvent[][] = dagar.map(() => []);
  const synliga: Band[] = [];
  for (const b of band) {
    let r = radSlut.findIndex((slut) => slut <= b.start);
    if (r < 0) r = radSlut.length;
    if (r >= maxRader) {
      for (let i = b.start; i < b.start + b.langd; i++) dolda[i].push(b.alla[i - b.start] ?? b.e);
      continue;
    }
    radSlut[r] = b.start + b.langd;
    b.rad = r;
    synliga.push(b);
  }
  const rader = radSlut.length + (dolda.some((x) => x.length) ? 1 : 0);
  return { band: synliga, dolda, rader };
}

// ---- vem gäller det ----------------------------------------------------------

const BOKSTAV = /[\p{L}\p{N}]/u;

/**
 * Familjemedlemmar vars namn står i titeln, som ett eget ord ("Alma", "Almas",
 * "alma:", "Fotboll – Alma"), inte inuti ett annat ord ("Palmaresa").
 */
export function namnITitel(titel: string, namn: string[]): string[] {
  const t = titel.toLocaleLowerCase('sv-SE');
  const hit: string[] = [];
  for (const n of namn) {
    const m = n.trim().toLocaleLowerCase('sv-SE');
    if (m.length < 2) continue;
    for (let i = t.indexOf(m); i >= 0; i = t.indexOf(m, i + 1)) {
      const fore = i > 0 ? t[i - 1] : '';
      let efter = t.slice(i + m.length, i + m.length + 2);
      // Genitiv: "Almas" (men inte "Almasson").
      if (efter[0] === 's' && !BOKSTAV.test(efter[1] ?? '')) efter = efter.slice(1);
      if ((!fore || !BOKSTAV.test(fore)) && !BOKSTAV.test(efter[0] ?? '')) {
        hit.push(n);
        break;
      }
    }
  }
  return hit;
}

/** Titel utan namn och skiljetecken, för att jämföra "Fotboll" med "Almas fotboll". */
const kortTitel = (t: string) => t.toLocaleLowerCase('sv-SE').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();

/**
 * Claudes kopplingar på händelser som saknar person. Händelser där någon valt
 * eller namnet står i titeln rörs inte.
 */
export function medKopplingar(dagar: PlanDag[], koppla: { titel: string; vem: string[] }[] | undefined, folk: { namn: string; id: string; farg: string }[]): PlanDag[] {
  if (!koppla?.length) return dagar;
  const k = new Map(koppla.map((x) => [kortTitel(x.titel), x.vem]));
  return dagar.map((d) => ({
    ...d,
    events: d.events.map((e) => {
      if (e.vemKalla === 'vald' || e.vemKalla === 'namn' || e.vem.length) return e;
      const vem = k.get(kortTitel(e.title));
      const ps = (vem ?? []).map((n) => folk.find((f) => f.namn.toLowerCase() === n.toLowerCase())).filter((f): f is { namn: string; id: string; farg: string } => !!f);
      if (!ps.length) return e;
      return { ...e, vem: ps.map((p) => p.namn), vemIds: ps.map((p) => p.id), colors: ps.map((p) => p.farg), vemKalla: 'claude' as const };
    }),
  }));
}

/**
 * Händelserna en av Claudes punkter handlar om: samma dag, och titelns första
 * ord (minst fyra bokstäver) står i punktens text. Används för att lysa upp dem i schemat.
 */
export function punktensHandelser(p: { dag?: string; text: string }, dagar: PlanDag[]): PlanEvent[] {
  if (!p.dag) return [];
  const d = dagar.find((x) => x.date === p.dag);
  if (!d) return [];
  const text = kortTitel(p.text);
  const ord = text.split(' ');
  return d.events.filter((e) => {
    const forsta = kortTitel(e.title).split(' ').filter((w) => w.length >= 4);
    return forsta.some((w) => ord.some((o) => o.length >= 4 && o.startsWith(w.slice(0, 5))));
  });
}

/** Punktens korta rubrik: Claudes, annars början av texten. */
export function rubrikFor(p: PlanPunkt): string {
  if (p.rubrik) return p.rubrik;
  const ord = p.text.replace(/[.:,;!?].*$/, '').split(/\s+/);
  return ord.length <= 5 ? ord.join(' ') : `${ord.slice(0, 4).join(' ')} …`;
}

// ---- fråga Claude om veckan ----------------------------------------------------

export interface PlanSvar {
  svar: string;
  /** Händelser Claude föreslår; läggs in först när någon trycker. */
  handelser: { datum: string; tid: string; slut?: string; titel: string; vem: string[] }[];
  /** Ändringar familjen bett om; görs först när någon trycker. */
  andringar: Andring[];
}

/** En ändring Claude föreslår i kalendern: ta bort eller flytta en händelse (nummer ur fakta). */
export interface Andring {
  ref: number;
  gor: 'ta bort' | 'flytta';
  datum?: string;
  tid?: string;
  slut?: string;
  /** Fylls i av panelen: händelsen numret pekar på. */
  event?: PlanEvent;
}

export const FRAGA_UPPGIFT = `Svara på familjens fråga om kalendern. Svara ENDAST med JSON:
{"svar": "två till fyra korta meningar, konkret: vilken dag, tid och vem", "handelser": [{"datum": "ÅÅÅÅ-MM-DD", "tid": "HH:MM", "slut": "HH:MM", "titel": "...", "vem": ["namn"]}], "andringar": [{"ref": 3, "gor": "ta bort|flytta", "datum": "ÅÅÅÅ-MM-DD", "tid": "HH:MM", "slut": "HH:MM"}]}
Regler:
- Bygg bara på kalendern i fakta. Hitta inte på tider eller personer. Säg det om något inte går att veta.
- "handelser": bara när frågan ber om att planera in något och du föreslår en konkret tid som är ledig. Högst tre. Annars [].
- "andringar": bara när familjen ber om att ta bort, stryka, ställa in eller flytta något. "ref" är numret (#) framför händelsen i fakta. "flytta": ny dag och tid (behåll längden om inget annat sägs). Ta med alla händelser som frågan gäller ("alla zoommöten"), högst tio. Säg i "svar" vad du föreslår; inget ändras förrän familjen trycker. Händelser märkta (telefon) kan tas bort (telefonen gör det nästa gång den synkar, och frågar först) men inte flyttas härifrån: säg då att de flyttas i telefonen. Annars [].
- Svenska, vardagligt, utan hälsning.`;

/** Claudes svar på en fråga om kalendern, eller null. */
export function tolkaSvar(text: string): PlanSvar | null {
  const j = forstaJson(text);
  if (!j || typeof j !== 'object') {
    const t = text.trim();
    return t ? { svar: t.slice(0, 800), handelser: [], andringar: [] } : null;
  }
  const o = j as Record<string, unknown>;
  const svar = str(o.svar, 800);
  if (!svar) return null;
  const handelser: PlanSvar['handelser'] = [];
  for (const h of Array.isArray(o.handelser) ? o.handelser.slice(0, 3) : []) {
    if (!h || typeof h !== 'object') continue;
    const x = h as Record<string, unknown>;
    const titel = str(x.titel, 120);
    if (!titel || typeof x.datum !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.datum)) continue;
    const tid = typeof x.tid === 'string' && /^\d{1,2}:\d{2}$/.test(x.tid) ? x.tid.padStart(5, '0') : '';
    const slut = typeof x.slut === 'string' && /^\d{1,2}:\d{2}$/.test(x.slut) ? x.slut.padStart(5, '0') : undefined;
    const vem = Array.isArray(x.vem) ? x.vem.map((v) => str(v, 40)).filter((v): v is string => !!v) : [];
    handelser.push({ datum: x.datum, tid, ...(slut ? { slut } : {}), titel, vem });
  }
  const andringar: Andring[] = [];
  for (const a of Array.isArray(o.andringar) ? o.andringar.slice(0, 10) : []) {
    if (!a || typeof a !== 'object') continue;
    const x = a as Record<string, unknown>;
    const ref = typeof x.ref === 'number' ? x.ref : typeof x.ref === 'string' ? Number(x.ref.replace('#', '')) : NaN;
    const gor = x.gor === 'flytta' ? 'flytta' : x.gor === 'ta bort' || x.gor === 'tabort' || x.gor === 'ta_bort' ? 'ta bort' : null;
    if (!Number.isInteger(ref) || ref < 1 || !gor || andringar.some((y) => y.ref === ref)) continue;
    if (gor === 'flytta') {
      if (typeof x.datum !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.datum)) continue;
      const tid = typeof x.tid === 'string' && /^\d{1,2}:\d{2}$/.test(x.tid) ? x.tid.padStart(5, '0') : '';
      const slut = tid && typeof x.slut === 'string' && /^\d{1,2}:\d{2}$/.test(x.slut) ? x.slut.padStart(5, '0') : undefined;
      andringar.push({ ref, gor, datum: x.datum, tid, ...(slut ? { slut } : {}) });
    } else andringar.push({ ref, gor });
  }
  return { svar, handelser, andringar };
}

/** Koppla Claudes nummer till händelserna. Nummer som inte finns tas bort. */
export function medHandelser(andringar: Andring[], dagar: PlanDag[]): Andring[] {
  const lista = refHandelser(dagar);
  return andringar.flatMap((a) => {
    const e = lista[a.ref - 1];
    if (!e) return [];
    // Telefonens händelser kan bara döljas, och panelens heldagsserier flyttas inte en dag i taget.
    if (a.gor === 'flytta' && (e.fran === 'telefon' || !e.id || e.serie)) return [];
    return [{ ...a, event: e }];
  });
}

/** Ord som ser ut som namn men inte är det (stor bokstav först i en titel). */
const INTE_NAMN = new Set(['zoom', 'teams', 'möte', 'lunch', 'middag', 'frukost', 'jobb', 'skola', 'förskola', 'fritids', 'träning', 'match', 'kalas', 'tandläkare', 'läkare', 'julafton', 'jul', 'nyår']);

/**
 * Förnamn i kalendern som inte finns i familjen: ett ord med stor bokstav först
 * i titeln följt av gemener ("Sofia jobbar"), minst två gånger, eller ett ord
 * med stor bokstav efter "och", "med", "hämta" eller "till" ("Hjalmar och Harry").
 */
export function namnKandidater(dagar: PlanDag[], kanda: string[]): string[] {
  const kand = new Set(kanda.map((n) => n.toLocaleLowerCase('sv-SE')));
  const forst = new Map<string, Set<string>>();
  const efter = new Set<string>();
  const ok = (w: string) => /^\p{Lu}\p{Ll}{2,14}$/u.test(w) && !kand.has(w.toLocaleLowerCase('sv-SE')) && !INTE_NAMN.has(w.toLocaleLowerCase('sv-SE'));
  for (const d of dagar)
    for (const e of d.events) {
      if (arHelgdag(e)) continue;
      // Meningar: "Arbetsterapeut. Hjalmar och Harry" har två.
      for (const mening of e.title.split(/[.:;!?–—-]\s+|\s+[–—-]\s+/)) {
        const ord = mening.trim().split(/\s+/);
        if (ord.length >= 2 && ok(ord[0]) && /^\p{Ll}/u.test(ord[1])) {
          const set = forst.get(ord[0]) ?? new Set<string>();
          set.add(d.date + e.title);
          forst.set(ord[0], set);
        }
        for (let i = 1; i < ord.length; i++)
          if (/^(och|med|hämta|hämtar|till|&)$/i.test(ord[i - 1]) && ok(ord[i].replace(/[,.)]+$/, ''))) {
            const w = ord[i].replace(/[,.)]+$/, '');
            efter.add(w);
            // "Hjalmar och Harry": namnet före "och" är också ett namn.
            if (i >= 2 && ord[i - 1].toLowerCase() === 'och' && ok(ord[i - 2])) efter.add(ord[i - 2]);
          }
      }
    }
  const ut = new Set<string>(efter);
  for (const [w, set] of forst) if (set.size >= 2) ut.add(w);
  return [...ut].sort((a, b) => a.localeCompare(b, 'sv'));
}

// ---- lägga in en händelse med egna ord ---------------------------------------------

export interface NyHandelse {
  titel: string;
  datum: string;
  /** Sista dagen, för något som pågår flera dagar (semester, resa). */
  tillDatum?: string;
  /** Tom: hela dagen. */
  tid: string;
  slut?: string;
  vem: string[];
  /** Varje vecka från datum till tillDatum ("fotboll varje måndag till mars"). */
  upprepa?: 'vecka';
}

export const NY_UPPGIFT = `Gör om familjens mening till en kalenderhändelse. Svara ENDAST med JSON:
{"titel": "kort titel utan datum och tid", "datum": "ÅÅÅÅ-MM-DD", "tillDatum": "ÅÅÅÅ-MM-DD eller tom", "tid": "HH:MM eller tom för hela dagen", "slut": "HH:MM eller tom", "vem": ["namn"], "upprepa": "vecka eller tom"}
Regler:
- Räkna datum från dagens datum i fakta. "på tisdag" är nästa tisdag, "i helgen" lördag.
- Flera dagar (t.ex. "semester 28 dec till 3 jan"): datum och tillDatum, ingen tid.
- Återkommande ("varje måndag", "tisdagar kl 18 till påsk"): "upprepa": "vecka", "datum" är första gången och "tillDatum" sista gången (högst ett år fram; står inget slut, tio veckor fram). Tiden gäller varje gång.
- "vem": bara namn ur familjen i fakta som nämns. Annars [].
- Titeln på svenska med stor bokstav, utan namnen om de står i "vem" (t.ex. "Fotboll", inte "Alma fotboll").`;

/** Claudes tolkning av en mening som en händelse, eller null. */
export function tolkaNy(text: string): NyHandelse | null {
  const j = forstaJson(text);
  if (!j || typeof j !== 'object') return null;
  const o = j as Record<string, unknown>;
  const titel = str(o.titel, 120);
  const dag = (x: unknown) => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : undefined);
  const tid = (x: unknown) => (typeof x === 'string' && /^\d{1,2}:\d{2}$/.test(x) ? x.padStart(5, '0') : '');
  const datum = dag(o.datum);
  if (!titel || !datum) return null;
  const till = dag(o.tillDatum);
  const vem = Array.isArray(o.vem) ? o.vem.map((v) => str(v, 40)).filter((v): v is string => !!v) : [];
  const vecka = o.upprepa === 'vecka' && !!till && till > datum;
  const t = till && till > datum && !vecka ? '' : tid(o.tid);
  const slut = t ? tid(o.slut) : '';
  return { titel, datum, ...(till && till > datum ? { tillDatum: till } : {}), tid: t, ...(slut ? { slut } : {}), vem, ...(vecka ? { upprepa: 'vecka' as const } : {}) };
}

// ---- kom ihåg kvällen före -------------------------------------------------------

export interface KomIhagRad {
  text: string;
  vem: string[];
  /** Varifrån: händelsens "Kom ihåg", Claudes förslag, en tidig start eller en heldag. */
  kalla: 'notering' | 'claude' | 'tidigt' | 'heldag';
}

export interface KomIhag {
  /** Dagen det gäller (i morgon). */
  dag: string;
  rader: KomIhagRad[];
}

/**
 * Det familjen behöver tänka på i kväll inför i morgon: händelsernas "Kom ihåg"
 * (t.ex. från skolbrev), Claudes förberedelser för i morgon (eller i kväll),
 * en tidig start och ledigheter som börjar. Högst sex rader, null om inget.
 */
export function komIhag(dagar: PlanDag[], plan: Plan | null, nu: Date): KomIhag | null {
  const idag = ymd(nu);
  const imorgon = ymd(new Date(nu.getFullYear(), nu.getMonth(), nu.getDate() + 1));
  const d = dagar.find((x) => x.date === imorgon);
  const rader: KomIhagRad[] = [];
  const ev = (d?.events ?? []).filter((e) => !arHelgdag(e));
  for (const e of ev) if (e.notering) rader.push({ text: `${e.title}${e.time ? ` ${e.time}` : ''}: ${e.notering}`, vem: e.vem, kalla: 'notering' });
  for (const p of plan?.punkter ?? []) {
    const galler = (p.dag === imorgon && (p.typ === 'forbered' || p.typ === 'handla' || p.typ === 'skjuts')) || (p.dag === idag && p.typ === 'forbered');
    // Inte om Claude bara upprepar en händelses eget Kom ihåg.
    const upprepar = ev.some((e) => e.notering && p.text.toLowerCase().includes(e.title.toLowerCase().split(/\s+/)[0]));
    if (galler && !upprepar && !rader.some((r) => r.text === p.text)) rader.push({ text: p.text, vem: [], kalla: 'claude' });
  }
  const forsta = ev.filter((e) => e.time).sort((a, b) => a.time.localeCompare(b.time))[0];
  if (forsta && forsta.time < '08:30') rader.push({ text: `Tidig start: ${forsta.title} ${forsta.time}`, vem: forsta.vem, kalla: 'tidigt' });
  // En heldag som börjar i morgon (inte samma som i dag), t.ex. resa eller lov.
  const iDag = new Set((dagar.find((x) => x.date === idag)?.events ?? []).filter((e) => !e.time).map((e) => e.title.toLowerCase()));
  for (const e of ev) if (!e.time && !e.notering && !iDag.has(e.title.toLowerCase())) rader.push({ text: `${e.title} börjar`, vem: e.vem, kalla: 'heldag' });
  return rader.length ? { dag: imorgon, rader: rader.slice(0, 6) } : null;
}

/** Notisens text: raderna efter varandra. */
export function komIhagText(k: KomIhag): string {
  return k.rader.map((r) => `${r.vem.length ? `${r.vem.join(' och ')}: ` : ''}${r.text.replace(/\.$/, '')}`).join('. ') + '.';
}
