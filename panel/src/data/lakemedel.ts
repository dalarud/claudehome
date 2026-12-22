/**
 * Läkemedelskollen: familjens fasta läkemedel, när de tar slut och när det är dags att hämta ut
 * eller förnya receptet. Allt räknas här ur dosen och senaste uttaget; Claude läser bara av
 * skärmbilder från apotekets app eller 1177, och familjen godkänner det som ändras.
 * Inget loggar in någonstans: receptet förnyas av familjen själv på 1177 med BankID.
 */

export interface Lakemedel {
  id: string;
  /** Personens id (familjens personer). */
  person: string;
  namn: string;
  /** "10 mg". */
  styrka?: string;
  /** Enheter per dag (tabletter, doser, ml). */
  dos: number;
  /** "tabletter". */
  enhet?: string;
  /** Enheter i ett uttag (en förpackning). */
  perUttag: number;
  /** Senaste uttaget, ÅÅÅÅ-MM-DD (eller dagen då saldot räknades, om uttaget inte är känt). */
  senastUttag: string;
  /**
   * Hur många som fanns hemma den dagen: förpackningen plus det som var kvar sedan förut.
   * Saknas = en förpackning (perUttag).
   */
  saldo?: number;
  /** Datumet för senaste uttaget är inte känt; saldot är räknat från den dagen. */
  uttagOkant?: boolean;
  /** Uttag kvar på receptet; null om okänt. */
  uttagKvar: number | null;
  /** Receptet gäller till och med, ÅÅÅÅ-MM-DD. */
  giltigtTill?: string;
  /** Vad ett uttag brukar kosta (kr), för högkostnadsskyddet. */
  pris?: number;
}

/** Ett högkostnadsskydd: Sofias eget, eller barnens gemensamma. */
export interface Hogkostnad {
  id: string;
  namn: string;
  personer: string[];
  /** Första köpet i perioden, ÅÅÅÅ-MM-DD. Perioden är 12 månader. */
  start: string;
  /** Betalt hittills i perioden (kr). */
  betalt: number;
}

export type Atgard = 'ok' | 'hamta' | 'fornya';

export interface LmStatus {
  /** Sista dagen det räcker, ÅÅÅÅ-MM-DD. */
  slut: string;
  /** Dagar kvar efter i dag (0 = sista dagen i dag, negativt = slut). */
  dagarKvar: number;
  atgard: Atgard;
  /** Dags att göra något (inom förvarningen). */
  varna: boolean;
  /** Det här ska göras senast (ÅÅÅÅ-MM-DD). */
  senast: string;
  /** "Räcker till fre 27/12", "Hämta ut senast …", "Förnya receptet på 1177 …". */
  rad: string;
  /** Varför: "sista uttaget är gjort", "receptet gäller till 30/12". */
  varfor: string;
}

/** Förvarning: så många dagar innan det tar slut. */
export const FORVARNING = 5;

const DAG = 86_400_000;
const tid = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
export const plusDagar = (d: string, n: number) => new Date(tid(d) + n * DAG).toISOString().slice(0, 10);
export const dagarMellan = (fran: string, till: string) => Math.round((tid(till) - tid(fran)) / DAG);
const VD = ['sön', 'mån', 'tis', 'ons', 'tor', 'fre', 'lör'];
export const kortDatum = (d: string) => `${VD[new Date(tid(d)).getUTCDay()]} ${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;

/** Hur många dagar ett uttag (en förpackning) räcker. */
export function rackerDagar(l: Pick<Lakemedel, 'dos' | 'perUttag'>): number {
  return l.dos > 0 ? Math.floor(l.perUttag / l.dos) : 0;
}

/** Hemma vid senaste uttaget (förpackningen plus det som fanns kvar). */
export const saldoVidUttag = (l: Pick<Lakemedel, 'perUttag' | 'saldo'>) => l.saldo ?? l.perUttag;

export function lmStatus(l: Lakemedel, idag: string, forvarning = FORVARNING): LmStatus {
  // Sista dagen det finns något kvar: saldot delat med dosen, räknat från uttagsdagen.
  const slut = plusDagar(l.senastUttag, (l.dos > 0 ? Math.floor(saldoVidUttag(l) / l.dos) : 0) - 1);
  const dagarKvar = dagarMellan(idag, slut);
  const giltigt = !l.giltigtTill || l.giltigtTill >= idag;
  const uttagFinns = l.uttagKvar === null || l.uttagKvar > 0;
  // Receptet behöver förnyas om inga uttag finns kvar, eller om det går ut innan nästa förpackning tar slut.
  const gaarUt = !!l.giltigtTill && giltigt && uttagFinns && l.giltigtTill < plusDagar(slut, rackerDagar(l));
  let atgard: Atgard = 'ok';
  let varfor = '';
  let senast = slut;
  if (!giltigt || !uttagFinns) {
    atgard = 'fornya';
    varfor = !giltigt ? `receptet gick ut ${kortDatum(l.giltigtTill!)}` : 'sista uttaget är gjort';
    senast = plusDagar(slut, -forvarning);
  } else if (gaarUt && dagarMellan(idag, l.giltigtTill!) <= forvarning) {
    atgard = 'fornya';
    varfor = `receptet gäller bara till ${kortDatum(l.giltigtTill!)}`;
    senast = l.giltigtTill!;
  } else if (dagarKvar <= forvarning) {
    atgard = 'hamta';
    varfor = l.uttagKvar === null ? '' : l.uttagKvar === 1 ? 'sista uttaget på receptet' : `${l.uttagKvar} uttag kvar`;
  }
  const varna = atgard === 'fornya' ? dagarKvar <= forvarning || senast <= idag || !giltigt || gaarUt : atgard === 'hamta';
  const racker = dagarKvar < 0 ? `Tog slut ${kortDatum(slut)}` : dagarKvar === 0 ? 'Räcker bara i dag' : `Räcker till ${kortDatum(slut)} (${dagarKvar} ${dagarKvar === 1 ? 'dag' : 'dagar'})`;
  let rad = racker;
  if (varna && atgard === 'hamta') rad = dagarKvar < 0 ? `${racker}. Hämta ut nu` : `Hämta ut senast ${kortDatum(slut)}`;
  if (varna && atgard === 'fornya') rad = dagarKvar < 0 ? `${racker}. Förnya receptet nu` : `Förnya receptet senast ${kortDatum(senast < idag ? idag : senast)}`;
  return { slut, dagarKvar, atgard, varna, senast, rad, varfor };
}

/**
 * Ett uttag på apoteket: en ny förpackning läggs på det som finns kvar hemma, och receptet har
 * ett uttag mindre. Hämtas den ut innan den förra är slut räcker den alltså längre.
 */
export function hamtatUt(l: Lakemedel, idag: string): Lakemedel {
  const { uttagOkant: _, ...rest } = l;
  return { ...rest, senastUttag: idag, saldo: kvarHemma(l, idag) + l.perUttag, uttagKvar: l.uttagKvar === null ? null : Math.max(0, l.uttagKvar - 1) };
}

// ---- högkostnadsskyddet -------------------------------------------------------

/**
 * Taket före frikort. Perioder som började 1 juli 2025 eller senare: 3 800 kr. Äldre perioder:
 * 2 950 kr från 1 januari 2026 (källa: 1177, december 2026). Kan ändras av familjen i vyn.
 */
export function hkTak(start: string): number {
  return start >= '2025-07-01' ? 3800 : 2950;
}

export function hkSlut(start: string): string {
  const d = new Date(tid(start));
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return plusDagar(d.toISOString().slice(0, 10), -1);
}

export interface HkStatus {
  tak: number;
  kvar: number;
  slut: string;
  frikort: boolean;
  /** Perioden är slut: nästa köp startar en ny. */
  gammal: boolean;
  rad: string;
}

export function hkStatus(h: Hogkostnad, idag: string): HkStatus {
  const tak = hkTak(h.start);
  const slut = hkSlut(h.start);
  const gammal = slut < idag;
  const kvar = Math.max(0, tak - h.betalt);
  const kr = (n: number) => `${Math.round(n).toLocaleString('sv-SE')} kr`;
  const rad = gammal
    ? `Perioden tog slut ${kortDatum(slut)}. Nästa köp startar en ny.`
    : kvar === 0
      ? `Frikort till ${kortDatum(slut)}: läkemedlen är gratis.`
      : `${kr(h.betalt)} av ${kr(tak)}. ${kr(kvar)} kvar till frikort, perioden gäller till ${kortDatum(slut)}.`;
  return { tak, kvar, slut, frikort: kvar === 0 && !gammal, gammal, rad };
}

/** Ett köp läggs till i personens skydd (ny period om den gamla tagit slut). */
export function hkKop(lista: Hogkostnad[], person: string, belopp: number, idag: string): Hogkostnad[] {
  if (!(belopp > 0)) return lista;
  return lista.map((h) => {
    if (!h.personer.includes(person)) return h;
    if (hkSlut(h.start) < idag) return { ...h, start: idag, betalt: belopp };
    return { ...h, betalt: h.betalt + belopp };
  });
}

// ---- Claude läser en skärmbild ------------------------------------------------------

export interface LmAvlast {
  person: string;
  namn: string;
  styrka?: string;
  /** Enheter per dag, om doseringen står. */
  dos?: number;
  enhet?: string;
  perUttag?: number;
  uttagKvar?: number;
  giltigtTill?: string;
  senastUttag?: string;
  /** Sidan säger att inga uttag är gjorda på receptet (förpackningen hemma kan vara från ett äldre recept). */
  ingaUttag?: boolean;
  /** Doseringen är "vid behov" eller ett spann (1–3): dos är det lägsta. */
  vidBehov?: boolean;
}

/**
 * Ungefär hur många som finns kvar hemma i början av dagen: saldot vid senaste uttaget minus
 * dosen för varje dag sedan dess.
 */
export function kvarHemma(l: Pick<Lakemedel, 'dos' | 'perUttag' | 'senastUttag' | 'saldo'>, idag: string): number {
  const s = saldoVidUttag(l);
  if (!(l.dos > 0)) return s;
  return Math.max(0, Math.floor(s - l.dos * Math.max(0, dagarMellan(l.senastUttag, idag))));
}

/**
 * Familjen har räknat hur många som finns hemma. Är senaste uttaget känt står det kvar och
 * saldot justeras; annars räknas saldot från i dag och uttaget markeras som okänt.
 */
export function medHemma(l: Lakemedel, kvar: number, idag: string): Lakemedel {
  const n = Math.max(0, Math.round(kvar));
  if (!l.uttagOkant && l.senastUttag && l.senastUttag <= idag) {
    return { ...l, saldo: n + l.dos * dagarMellan(l.senastUttag, idag) };
  }
  return { ...l, senastUttag: idag, saldo: n, uttagOkant: true };
}

/** Ett högkostnadsskydd som det står på sidan. Apoteken visar ofta bara vad som är kvar och när perioden slutar. */
export interface HkAvlast {
  person: string;
  start?: string;
  betalt?: number;
  /** Belopp kvar till frikort (kr). */
  kvar?: number;
  /** Perioden gäller till och med, ÅÅÅÅ-MM-DD. */
  slut?: string;
}

export interface LmBild {
  lakemedel: LmAvlast[];
  /** Ett per person som sidan visar högkostnadsskyddet för. */
  hogkostnad?: HkAvlast[];
}

/** Periodens första dag ur dess sista (perioden är tolv månader). */
export function hkStartFranSlut(slut: string): string {
  const d = new Date(tid(plusDagar(slut, 1)));
  d.setUTCFullYear(d.getUTCFullYear() - 1);
  return d.toISOString().slice(0, 10);
}

/** Start och betalt ur det som stod: räknas fram ur periodens slut och beloppet kvar till frikort. */
export function hkUrAvlast(a: HkAvlast): { start?: string; betalt?: number } {
  const start = a.start ?? (a.slut ? hkStartFranSlut(a.slut) : undefined);
  const betalt = a.betalt ?? (a.kvar !== undefined && start ? Math.max(0, Math.round((hkTak(start) - a.kvar) * 100) / 100) : undefined);
  return { ...(start ? { start } : {}), ...(betalt !== undefined ? { betalt } : {}) };
}

export function lmUppgift(idag: string, namn: string[]): string {
  return `Det här är skärmbilder eller text från ett apotek eller 1177 med recept eller uttag. Flera skärmbilder är oftast delar av samma långa sida och kan överlappa: ta med varje läkemedel och person bara en gång, och slå ihop uppgifterna. Familjens personer: ${namn.join(', ')}. I dag är det ${idag}.
Läs av varje läkemedel som syns. Hitta inte på något: utelämna fält som inte står.
perUttag = antal förpackningar per uttag gånger förpackningens storlek. "Antal uttag kvar: 2 av 3" ger uttagKvar 2. Dos ur "Användning": "1 depottablett till natten" = 1; "1-3 tabletter vid behov" = 1 och vidBehov. "Mängd som återstår" är det som finns kvar på receptet, inte hemma. Står samma läkemedel på flera recept (t.ex. ett nytt och ett äldre med uttag gjorda), ta det aktuella receptets uttag kvar och giltighet, och senastUttag från det senaste uttaget på något av dem.
Svara bara med JSON:
{"lakemedel":[{"person":"namnet bland familjens personer om det framgår, annars tom sträng","namn":"läkemedlets namn utan styrka","styrka":"t.ex. 10 mg","dos":antal enheter per dag om doseringen står (t.ex. 1 tablett 2 gånger dagligen = 2),"enhet":"tabletter/doser/ml","perUttag":antal enheter i ett uttag (förpackningens storlek),"uttagKvar":antal uttag kvar,"giltigtTill":"ÅÅÅÅ-MM-DD","senastUttag":"ÅÅÅÅ-MM-DD datum för det senaste uttaget (uthämtat), om det står","ingaUttag":true om det står att inga uttag är gjorda på receptet,"vidBehov":true om doseringen är vid behov eller ett spann}],
"hogkostnad":[{"person":"vems skydd det är","betalt":kronor betalt i perioden,"kvar":"Belopp kvar till frikort" i kronor,"start":"ÅÅÅÅ-MM-DD när perioden började","slut":"ÅÅÅÅ-MM-DD Perioden gäller till och med"}]}
Ta med ett högkostnadsskydd per person som sidan visar belopp eller period för, med de fält som står (ofta bara kvar och slut). Står det att uppgifter saknas (t.ex. för barn under 18 år), ta inte med det. Belopp som tal i kronor med decimalpunkt (3 648,73 kr = 3648.73).`;
}

const datum = (x: unknown) => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : undefined);
const tal = (x: unknown) => {
  const n = typeof x === 'string' ? Number(x.replace(',', '.').replace(/[^\d.]/g, '')) : typeof x === 'number' ? x : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};
const text = (x: unknown, max = 60) => (typeof x === 'string' ? x.trim().slice(0, max) : '');

export function tolkaLmBild(svar: string): LmBild | null {
  const m = svar.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j: { lakemedel?: unknown; hogkostnad?: unknown };
  try {
    j = JSON.parse(m[0]);
  } catch {
    return null;
  }
  const lakemedel: LmAvlast[] = [];
  for (const x of Array.isArray(j.lakemedel) ? j.lakemedel.slice(0, 20) : []) {
    const o = (x ?? {}) as Record<string, unknown>;
    const namn = text(o.namn);
    if (!namn) continue;
    const a: LmAvlast = { person: text(o.person, 40), namn };
    const s = text(o.styrka, 30);
    if (s) a.styrka = s;
    const e = text(o.enhet, 20);
    if (e) a.enhet = e;
    const dos = tal(o.dos);
    if (dos) a.dos = dos;
    const per = tal(o.perUttag);
    if (per) a.perUttag = Math.round(per);
    const kvar = tal(o.uttagKvar);
    if (kvar !== undefined) a.uttagKvar = Math.round(kvar);
    const g = datum(o.giltigtTill);
    if (g) a.giltigtTill = g;
    const su = datum(o.senastUttag);
    if (su) a.senastUttag = su;
    if (o.ingaUttag === true) a.ingaUttag = true;
    if (o.vidBehov === true) a.vidBehov = true;
    lakemedel.push(a);
  }
  const res: LmBild = { lakemedel };
  const hk: HkAvlast[] = [];
  const kr = (x: unknown) => (typeof x === 'string' ? tal(x.replace(/\s/g, '').replace(/,(\d{1,2})(?!\d)/, '.$1')) : tal(x));
  for (const x of Array.isArray(j.hogkostnad) ? j.hogkostnad.slice(0, 6) : j.hogkostnad ? [j.hogkostnad] : []) {
    const h = (x ?? {}) as Record<string, unknown>;
    const a: HkAvlast = { person: text(h.person, 60) };
    if (datum(h.start)) a.start = datum(h.start);
    if (datum(h.slut)) a.slut = datum(h.slut);
    if (kr(h.betalt) !== undefined) a.betalt = kr(h.betalt);
    if (kr(h.kvar) !== undefined) a.kvar = kr(h.kvar);
    if (a.start || a.slut || a.betalt !== undefined || a.kvar !== undefined) hk.push(a);
  }
  if (hk.length) res.hogkostnad = hk;
  return lakemedel.length || res.hogkostnad ? res : null;
}

/** Sofia → Sofias, Max → Max. */
export const genitiv = (n: string) => (/[sxz]$/i.test(n) ? n : `${n}s`);

const nyckel = (s: string) => s.toLowerCase().replace(/[^a-zåäö0-9]/g, '');

/** Vilket sparat läkemedel en avläsning gäller (samma person och samma namn), om något. */
export function matcha(lista: Lakemedel[], a: LmAvlast, person: string): Lakemedel | undefined {
  const n = nyckel(a.namn);
  return lista.find((l) => l.person === person && (nyckel(l.namn) === n || nyckel(l.namn).startsWith(n) || n.startsWith(nyckel(l.namn))));
}

/** Avläsningen lagd på ett sparat läkemedel: bara det som står i bilden ändras. */
export function medAvlasning(l: Lakemedel, a: LmAvlast): Lakemedel {
  return {
    ...l,
    ...(a.styrka ? { styrka: a.styrka } : {}),
    ...(a.dos ? { dos: a.dos } : {}),
    ...(a.enhet ? { enhet: a.enhet } : {}),
    ...(a.perUttag ? { perUttag: a.perUttag } : {}),
    ...(a.uttagKvar !== undefined ? { uttagKvar: a.uttagKvar } : {}),
    ...(a.giltigtTill ? { giltigtTill: a.giltigtTill } : {}),
    // Ett nyare uttag på sidan: förpackningen läggs på det som fanns kvar hemma den dagen.
    ...(a.senastUttag && a.senastUttag > l.senastUttag
      ? { senastUttag: a.senastUttag, saldo: kvarHemma(l, a.senastUttag) + (a.perUttag ?? l.perUttag), uttagOkant: undefined }
      : {}),
  };
}

/** Vad som skiljer: "uttag kvar 3 → 2, gäller till 30/12". Tomt = inget nytt. */
export function skillnad(l: Lakemedel, ny: Lakemedel): string {
  const d: string[] = [];
  if (l.uttagKvar !== ny.uttagKvar) d.push(`uttag kvar ${l.uttagKvar ?? '?'} → ${ny.uttagKvar ?? '?'}`);
  if (l.giltigtTill !== ny.giltigtTill && ny.giltigtTill) d.push(`gäller till ${kortDatum(ny.giltigtTill)}`);
  if (l.senastUttag !== ny.senastUttag) d.push(`senaste uttag ${kortDatum(ny.senastUttag)}`);
  if (l.dos !== ny.dos) d.push(`dos ${l.dos} → ${ny.dos} per dag`);
  if (l.perUttag !== ny.perUttag) d.push(`${ny.perUttag} per uttag`);
  if (l.styrka !== ny.styrka && ny.styrka) d.push(ny.styrka);
  return d.join(', ');
}

/** Kort text till morgonbeskedet och notisen: bara det som behöver göras. */
export function lmPaminnelse(lista: Lakemedel[], namnPa: (id: string) => string, idag: string): string[] {
  return lista
    .map((l) => ({ l, s: lmStatus(l, idag) }))
    .filter((x) => x.s.varna)
    .sort((a, b) => a.s.senast.localeCompare(b.s.senast))
    .map(({ l, s }) => `${genitiv(namnPa(l.person))} ${l.namn}: ${s.rad.charAt(0).toLowerCase()}${s.rad.slice(1)}${s.varfor ? ` (${s.varfor})` : ''}`);
}
