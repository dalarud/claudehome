// Faktalagret: det panelen själv räknar fram och som Claude alltid får färdigt.
//
// Claude ska aldrig behöva räkna ut vilken timme som gäller, lägga på moms eller leta
// billigaste tiden i en lista. Allt sådant görs här, deterministiskt och testat, och
// samma funktioner används av grafen och rubrikerna så att siffrorna inte kan skilja sig.

export interface Tariff {
  /** Moms som faktor, 1,25. */
  vat: number;
  /** Nätavgift, energiskatt och påslag i öre/kWh inkl. moms. */
  extraOrePerKwh: number;
}

const pad = (n: number) => String(n).padStart(2, '0');
const r0 = (n: number) => Math.round(n);
const kr = (ore: number) => (Math.round(ore) / 100).toFixed(2).replace('.', ',') + ' kr';

/** Spotpriset (öre/kWh exkl. moms) för en viss timme, avrundat som i grafen. */
export function spotAt(prices: number[] | null | undefined, hour: number): number | null {
  const p = prices?.[hour];
  return p === undefined || p === null || Number.isNaN(p) ? null : r0(p);
}

/** Det man betalar per kWh: spot med moms plus nätavgift, skatt och påslag. */
export const totalOre = (t: Tariff, spot: number) => spot * t.vat + t.extraOrePerKwh;

export interface Slot {
  day: 0 | 1;
  hour: number;
  ore: number;
}

/** Kända timpriser från och med nu (dagens resterande, sedan morgondagens). */
export function slotsFrom(now: Date, today: number[] | null, tomorrow: number[] | null): Slot[] {
  const h = now.getHours();
  const out: Slot[] = [];
  (today ?? []).forEach((p, i) => i >= h && i < 24 && out.push({ day: 0, hour: i, ore: p }));
  (tomorrow ?? []).forEach((p, i) => i < 24 && out.push({ day: 1, hour: i, ore: p }));
  return out;
}

export interface Window {
  day: 0 | 1;
  start: number;
  hours: number;
  /** Medelpris i fönstret, öre/kWh exkl. moms. */
  avg: number;
}

/**
 * Billigaste sammanhängande fönster på `hours` timmar som börjar inom `withinH` timmar från nu.
 * `earliest`/`latest` begränsar starttimmen (klockslag), t.ex. inte mitt i natten för tvätten.
 */
export function cheapestWindow(
  now: Date,
  today: number[] | null,
  tomorrow: number[] | null,
  hours: number,
  o: { withinH?: number; earliest?: number; latest?: number } = {},
): Window | null {
  const slots = slotsFrom(now, today, tomorrow);
  const within = o.withinH ?? 24;
  let best: Window | null = null;
  for (let i = 0; i + hours <= slots.length && i < within; i++) {
    const s = slots[i];
    if (o.earliest !== undefined && o.latest !== undefined) {
      const ok = o.earliest <= o.latest ? s.hour >= o.earliest && s.hour <= o.latest : s.hour >= o.earliest || s.hour <= o.latest;
      if (!ok) continue;
    }
    // Fönstret måste vara sammanhängande (dag 0 23:00 följs av dag 1 00:00).
    let contiguous = true;
    for (let k = 1; k < hours; k++) {
      const a = slots[i + k - 1];
      const b = slots[i + k];
      if ((b.day - a.day) * 24 + b.hour - a.hour !== 1) contiguous = false;
    }
    if (!contiguous) continue;
    const avg = slots.slice(i, i + hours).reduce((x, y) => x + y.ore, 0) / hours;
    if (!best || avg < best.avg - 0.01) best = { day: s.day, start: s.hour, hours, avg };
  }
  return best;
}

/** "22–00 i kväll", "03–05 i natt", "13–15 i morgon". */
export function windowText(w: { day: 0 | 1; start: number; hours: number }, now: Date): string {
  const end = (w.start + w.hours) % 24;
  const span = `${pad(w.start)}–${pad(end)}`;
  if (w.day === 0) {
    if (w.start === now.getHours()) return `${span}, alltså nu`;
    return w.start >= 18 ? `${span} i kväll` : `${span} i dag`;
  }
  return w.start < 7 ? `${span} i natt` : `${span} i morgon`;
}

/** Hushållets vanliga laster: ungefärlig tid och energi per gång. */
export const LASTER = [
  { key: 'tvatt', namn: 'Tvätten', timmar: 2, kwh: 1.0, earliest: 7, latest: 21 },
  { key: 'tork', namn: 'Torktumlaren', timmar: 2, kwh: 2.0, earliest: 7, latest: 21 },
  { key: 'disk', namn: 'Disken', timmar: 3, kwh: 1.1, earliest: 0, latest: 23 },
  { key: 'bil', namn: 'Bilen', timmar: 4, kwh: 15, earliest: 20, latest: 4 },
] as const;

export interface LastRad {
  key: string;
  namn: string;
  window: Window;
  text: string;
  /** Kronor som sparas mot att starta nu (med moms), avrundat till 10 öre. */
  sparKr: number;
}

export interface PrisFakta {
  hour: number;
  /** Spot öre/kWh exkl. moms nu, samma tal som grafen visar. */
  nu: number | null;
  /** Det ni betalar per kWh nu, öre inkl. moms och påslag. */
  nuTotal: number | null;
  dagMedel: number | null;
  min: Slot | null;
  max: Slot | null;
  klass: 'billigt' | 'normalt' | 'dyrt' | null;
  laster: LastRad[];
  imorgon: { medel: number; min: Slot; max: Slot } | null;
}

export function prisFakta(now: Date, today: number[] | null, tomorrow: number[] | null, tariff: Tariff): PrisFakta {
  const h = now.getHours();
  const nu = spotAt(today, h);
  const day = (today ?? []).slice(0, 24);
  const dagMedel = day.length ? r0(day.reduce((a, b) => a + b, 0) / day.length) : null;
  const rest = slotsFrom(now, today, null);
  const pick = (xs: Slot[], f: (a: Slot, b: Slot) => boolean) => xs.reduce<Slot | null>((acc, x) => (!acc || f(x, acc) ? x : acc), null);
  const min = pick(rest, (a, b) => a.ore < b.ore);
  const max = pick(rest, (a, b) => a.ore > b.ore);
  const klass = nu === null || dagMedel === null ? null : nu <= dagMedel * 0.85 ? 'billigt' : nu >= dagMedel * 1.2 && nu >= 60 ? 'dyrt' : 'normalt';
  const laster: LastRad[] = [];
  for (const l of LASTER) {
    const w = cheapestWindow(now, today, tomorrow, l.timmar, { withinH: 24, earliest: l.earliest, latest: l.latest });
    if (!w) continue;
    const ifNow = cheapestWindow(now, today, tomorrow, l.timmar, { withinH: 1 });
    const spar = ifNow ? Math.max(0, ((ifNow.avg - w.avg) * tariff.vat * l.kwh) / 100) : 0;
    laster.push({ key: l.key, namn: l.namn, window: w, text: windowText(w, now), sparKr: Math.round(spar * 10) / 10 });
  }
  let imorgon: PrisFakta['imorgon'] = null;
  if (tomorrow?.length) {
    const t = tomorrow.slice(0, 24).map((ore, hour) => ({ day: 1 as const, hour, ore }));
    imorgon = { medel: r0(t.reduce((a, b) => a + b.ore, 0) / t.length), min: pick(t, (a, b) => a.ore < b.ore)!, max: pick(t, (a, b) => a.ore > b.ore)! };
  }
  return { hour: h, nu, nuTotal: nu === null ? null : r0(totalOre(tariff, nu)), dagMedel, min, max, klass, laster, imorgon };
}

const slotText = (s: Slot) => `${pad(s.hour)}–${pad((s.hour + 1) % 24)} (${r0(s.ore)} öre)`;

/**
 * Raderna Claude får om elpriset. Allt är färdigräknat.
 * `morgon`: för morgonbeskedet, som står kvar hela dagen. Då finns inget pris "nu" att citera,
 * bara sådant som är sant hela dagen (medel, billigast, dyrast med klockslag).
 */
export function prisRader(f: PrisFakta, today: number[] | null, tomorrow: number[] | null, morgon = false): string[] {
  if (f.nu === null) return ['Elpriset: inte hämtat än. Säg det om någon frågar; gissa aldrig.'];
  const out = [
    morgon
      ? `ELPRISET I DAG (morgonbeskedet står kvar på skärmen hela dagen, så nämn inget pris "nu" eller "just nu"): ` +
        `dagens medel ${f.dagMedel} öre/kWh spotpris exkl. moms. Nämn priser bara med klockslag, t.ex. "dyrast 17–18 (210 öre)".`
      : `ELPRIS NU (kl. ${pad(f.hour)}–${pad((f.hour + 1) % 24)}): ${f.nu} öre/kWh spotpris exkl. moms. Det är samma tal som grafen och rubriken i panelen visar. ` +
      `Med moms, nätavgift, skatt och påslag blir det ungefär ${kr(f.nuTotal!)}/kWh. Nivå just nu: ${f.klass}. Dagens medel ${f.dagMedel} öre.`,
    `Resten av i dag: billigast ${f.min ? slotText(f.min) : '–'}, dyrast ${f.max ? slotText(f.max) : '–'}.`,
    `Bästa start (inom ett dygn, räknat av panelen): ${f.laster.map((l) => `${l.namn.toLowerCase()} ${l.text}${l.sparKr >= 0.1 ? `, sparar ca ${kr(l.sparKr * 100)} mot att starta nu` : ''}`).join('; ')}.`,
    f.imorgon
      ? `I morgon: medel ${f.imorgon.medel} öre, billigast ${slotText(f.imorgon.min)}, dyrast ${slotText(f.imorgon.max)}.`
      : 'Morgondagens priser är inte publicerade än (kommer runt kl. 13).',
    `Timpriser i dag, öre exkl. moms (timme=pris): ${(today ?? []).slice(0, 24).map((p, i) => `${pad(i)}=${r0(p)}`).join(' ')}.`,
  ];
  if (tomorrow?.length) out.push(`Timpriser i morgon: ${tomorrow.slice(0, 24).map((p, i) => `${pad(i)}=${r0(p)}`).join(' ')}.`);
  return out;
}

/** Panelens råd för dagen: det enskilt mest lönsamma att flytta, eller null. */
export function dagensRad(f: PrisFakta, morgon = false): string | null {
  const best = [...f.laster].sort((a, b) => b.sparKr - a.sparKr)[0];
  const mot = morgon ? `kl. ${pad(f.hour)}` : 'nu';
  if (best && best.sparKr >= 0.5) return `${best.namn} ${best.text} i stället för ${mot}: sparar ungefär ${kr(best.sparKr * 100)}.`;
  if (f.max && f.dagMedel !== null && f.max.ore >= f.dagMedel * 1.5 && f.max.ore >= 150)
    return `Undvik att köra tvätt och disk ${pad(f.max.hour)}–${pad((f.max.hour + 1) % 24)}, då kostar elen ${r0(f.max.ore)} öre.`;
  return null;
}

/**
 * Stämmer alla "NN öre" i en text med ett pris som finns (en timme i dag eller i morgon,
 * eller ett medel)? Annars har Claude räknat eller gissat, och texten används inte.
 */
export function prisetStammer(text: string, today: number[] | null, tomorrow: number[] | null, f: PrisFakta): boolean {
  const kanda = [...(today ?? []), ...(tomorrow ?? [])].map(r0);
  if (f.dagMedel !== null) kanda.push(f.dagMedel);
  if (f.imorgon) kanda.push(f.imorgon.medel);
  for (const m of text.matchAll(/(\d+)(?:[,.]\d+)?\s*öre/g)) {
    const v = Number(m[1]);
    if (!kanda.some((k) => Math.abs(k - v) <= 1)) return false;
  }
  return true;
}
