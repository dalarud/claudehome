// Värmeplaneraren i TypeScript – en trogen port av heatplan/ (Python).
//
// Samma algoritm körs i Home Assistant (Python, AppDaemon) och här i panelen
// när den körs fristående på en surfplatta. Paritetstesterna i
// heatplan.test.ts jämför med fixturer som Python-koden har räknat fram, så att
// de två aldrig glider isär.
//
// Deterministiskt och utan AI. Se docs/04-varmestyrning-spec.md.

export type PriceClass = 'billig' | 'normal' | 'dyr' | 'topp';
export type Code = 'n' | 'p' | 's' | 'v';

export interface Mode {
  key: string;
  label: string;
  maxDrop: number;
  maxHours: number;
  preheatOffset: number;
  hint: string;
}

export const MODES: Record<string, Mode> = {
  komfort: { key: 'komfort', label: 'Komfort', maxDrop: 0, maxHours: 0, preheatOffset: 0.5, hint: 'Aldrig svalare än inställt' },
  balans: { key: 'balans', label: 'Balans', maxDrop: 1, maxHours: 3, preheatOffset: 1, hint: 'Högst 1° svalare, högst 3 timmar' },
  sparsam: { key: 'sparsam', label: 'Sparsam', maxDrop: 2, maxHours: 4, preheatOffset: 1, hint: 'Högst 2° svalare, högst 4 timmar' },
};

export function getMode(key: string | null | undefined): Mode {
  return MODES[(key ?? '').trim().toLowerCase()] ?? MODES.komfort;
}

export interface Settings {
  absCheap: number;
  absExpensive: number;
  absPeak: number;
  pctCheap: number;
  pctExpensive: number;
  pctPeak: number;
  minSavePrice: number;
  minSpread: number;
  preheatHours: number;
  preheatPriceRatio: number;
  rampPerHour: number;
  recoveryHours: number;
  hotWaterEnabled: boolean;
  hotWaterHours: number;
  hotWaterWindow: [number, number];
  guardMargin: number;
  staleAfterMinutes: number;
}

export const DEFAULT_SETTINGS: Settings = {
  absCheap: 80,
  absExpensive: 200,
  absPeak: 300,
  pctCheap: 0.25,
  pctExpensive: 0.75,
  pctPeak: 0.9,
  minSavePrice: 150,
  minSpread: 40,
  preheatHours: 3,
  preheatPriceRatio: 0.8,
  rampPerHour: 0.5,
  recoveryHours: 2,
  hotWaterEnabled: true,
  hotWaterHours: 3,
  hotWaterWindow: [0, 7],
  guardMargin: 0.3,
  staleAfterMinutes: 120,
};

export interface RoomRule {
  key: string;
  name: string;
  target: number;
  hardMin?: number;
  nightTarget?: number;
  nightHours?: [number, number];
  followsPump?: boolean;
}

export const DEFAULT_ROOMS: RoomRule[] = [
  { key: 'vardagsrum', name: 'Kök och vardagsrum', target: 21 },
  { key: 'sovrum', name: 'Sovrum', target: 21, nightTarget: 19 },
  { key: 'barnens_rum', name: 'Barnens rum', target: 21, hardMin: 20 },
  { key: 'kallare', name: 'Källare', target: 18, followsPump: false },
];

export function targetAt(rule: RoomRule, hour: number): number {
  if (rule.nightTarget !== undefined && inWindow(hour, rule.nightHours ?? [22, 6])) return rule.nightTarget;
  return rule.target;
}

export function describeRule(rule: RoomRule, mode: Mode): string {
  if (rule.hardMin !== undefined) return `Aldrig under ${fmtDeg(rule.hardMin)}`;
  if (rule.nightTarget !== undefined) return `Mål ${fmtDeg(rule.nightTarget)} på natten`;
  if (rule.followsPump === false) return 'Fläkten för hand, påminnelse vid billig el';
  if (mode.maxDrop <= 0) return `Mål ${fmtDeg(rule.target)}`;
  return `Mål ${fmtDeg(rule.target)}, lägst ${fmtDeg(rule.target - mode.maxDrop)}`;
}

export interface HourPlan {
  index: number;
  hour: number;
  price: number;
  priceClass: PriceClass;
  code: Code;
  offset: number;
  reason: string;
}

export interface Plan {
  mode: Mode;
  startHour: number;
  hours: HourPlan[];
  flatDay: boolean;
}

export const codes = (p: Plan): string => p.hours.map((h) => h.code).join('');
export const offsets = (p: Plan): number[] => p.hours.map((h) => h.offset);
export const saveBlocks = (p: Plan) => runs(p.hours, (h) => h.code === 's');
export const preheatBlocks = (p: Plan) => runs(p.hours, (h) => h.code === 'p');
export const hotWaterBlocks = (p: Plan) => runs(p.hours, (h) => h.code === 'v');

export function runs<T>(items: T[], pred: (x: T) => boolean): [number, number][] {
  const out: [number, number][] = [];
  let start: number | null = null;
  items.forEach((it, i) => {
    if (pred(it)) {
      if (start === null) start = i;
    } else if (start !== null) {
      out.push([start, i]);
      start = null;
    }
  });
  if (start !== null) out.push([start, items.length]);
  return out;
}

export function inWindow(hour: number, [a, b]: [number, number]): boolean {
  return a <= b ? a <= hour && hour < b : hour >= a || hour < b;
}

// ---- Avrundning och svensk formattering (som Python) -------------------

/** Pythons round(): jämna tal vid exakt hälft. */
export function pyRound(x: number, digits = 0): number {
  const m = 10 ** digits;
  const v = x * m;
  const f = Math.floor(v);
  const diff = v - f;
  let r: number;
  if (Math.abs(diff - 0.5) < 1e-9 && isExactHalf(x, digits)) r = f % 2 === 0 ? f : f + 1;
  else r = Math.round(v);
  return r / m;
}

function isExactHalf(x: number, digits: number): boolean {
  // Ett binärt tal är exakt en hälft bara om det har få decimaler.
  const s = x.toPrecision(17);
  const n = Number(s);
  const scaled = n * 10 ** (digits + 1);
  return Math.abs(scaled - Math.round(scaled)) < 1e-6 && Math.abs(Math.round(scaled) % 10) === 5;
}

/** Svensk decimal: 20,5 och riktigt minustecken. */
export function fmtNum(x: number, decimals = 1): string {
  const r = pyRound(x, decimals);
  return r.toFixed(decimals).replace('.', ',').replace('-', '−');
}

export function fmtDeg(x: number): string {
  if (Math.abs(x - Math.round(x)) < 1e-9) return `${Math.round(x)}°`.replace('-', '−');
  return fmtNum(x, 1) + '°';
}

// ---- Priser -----------------------------------------------------------

export function percentile(values: number[], q: number): number {
  if (!values.length) throw new Error('inga värden');
  const s = [...values].sort((a, b) => a - b);
  if (s.length === 1) return s[0];
  const pos = q * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(lo + 1, s.length - 1);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export function classify(prices: number[], st: Settings = DEFAULT_SETTINGS): PriceClass[] {
  if (!prices.length) return [];
  const qCheap = percentile(prices, st.pctCheap);
  const qExp = percentile(prices, st.pctExpensive);
  const qPeak = percentile(prices, st.pctPeak);
  const mean = prices.reduce((a, b) => a + b, 0) / prices.length;
  return prices.map((p) => {
    if (p >= st.absPeak || (p >= qPeak && p >= st.absExpensive)) return 'topp';
    if (p >= st.absExpensive || (p >= qExp && p >= mean * 1.25)) return 'dyr';
    if (p < st.absCheap || p <= qCheap) return 'billig';
    return 'normal';
  });
}

/** Kvartspriser → timpriser (medel av fyra kvartar). */
export function hourlyFromQuarters(quarters: number[]): number[] {
  if (quarters.length % 4 !== 0) throw new Error('antalet kvartspriser måste vara delbart med 4');
  const out: number[] = [];
  for (let i = 0; i < quarters.length; i += 4) out.push((quarters[i] + quarters[i + 1] + quarters[i + 2] + quarters[i + 3]) / 4);
  return out;
}

export function isFlat(prices: number[], st: Settings = DEFAULT_SETTINGS): boolean {
  return !prices.length || Math.max(...prices) - Math.min(...prices) < st.minSpread;
}

// ---- Planeraren -------------------------------------------------------

const EXPENSIVE: PriceClass[] = ['dyr', 'topp'];
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function buildPlan(
  prices: number[],
  mode: Mode,
  startHour = 0,
  st: Settings = DEFAULT_SETTINGS,
  currentOffset = 0,
  hotWater: boolean | null = null,
): Plan {
  const classes = classify(prices, st);
  const hours: HourPlan[] = prices.map((p, i) => ({
    index: i,
    hour: (startHour + i) % 24,
    price: p,
    priceClass: classes[i],
    code: 'n',
    offset: 0,
    reason: '',
  }));
  const plan: Plan = { mode, startHour, hours, flatDay: isFlat(prices, st) };

  if (!plan.flatDay) {
    for (const [a, b] of chooseSaveWindows(hours, mode, st)) {
      if (mode.maxDrop > 0) {
        for (const h of hours.slice(a, b)) {
          h.code = 's';
          h.offset = -mode.maxDrop;
          h.reason = `${h.priceClass} timme, sparar ${mode.maxDrop}°`;
        }
      }
      preheatBefore(hours, a, b, mode, st);
    }
  }
  if (hotWater ?? st.hotWaterEnabled) placeHotWater(hours, st);
  applyRamp(hours, st, currentOffset);
  return plan;
}

function chooseSaveWindows(hours: HourPlan[], mode: Mode, st: Settings): [number, number][] {
  let rs: [number, number][];
  let width: number;
  if (mode.maxDrop > 0) {
    rs = runs(hours, (h) => EXPENSIVE.includes(h.priceClass));
    width = mode.maxHours;
  } else {
    rs = runs(hours, (h) => h.priceClass === 'topp');
    width = 3;
  }
  const candidates: [number, number, number][] = [];
  for (const [a, b] of rs) {
    const w = Math.min(width, b - a);
    let best: [number, number, number] | null = null;
    for (let s = a; s <= b - w; s++) {
      const total = sum(hours.slice(s, s + w).map((h) => h.price));
      if (best === null || total > best[0]) best = [total, s, s + w];
    }
    if (best && best[0] / w >= st.minSavePrice) candidates.push(best);
  }
  // Som Pythons sorted(reverse=True) på tupler.
  candidates.sort((x, y) => y[0] - x[0] || y[1] - x[1] || y[2] - x[2]);
  const chosen: [number, number][] = [];
  for (const [, a, b] of candidates) {
    if (chosen.every(([ca, cb]) => b + st.recoveryHours <= ca || cb + st.recoveryHours <= a)) chosen.push([a, b]);
  }
  return chosen.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
}

function preheatBefore(hours: HourPlan[], a: number, b: number, mode: Mode, st: Settings): void {
  const avg = sum(hours.slice(a, b).map((h) => h.price)) / (b - a);
  const limit = avg * st.preheatPriceRatio;
  for (let i = Math.max(0, a - st.preheatHours); i < a; i++) {
    const h = hours[i];
    if (h.code !== 'n' || EXPENSIVE.includes(h.priceClass) || h.price > limit) continue;
    h.code = 'p';
    h.offset = mode.preheatOffset;
    h.reason = `förvärmer inför ${pad(hours[a].hour)}–${pad((hours[b - 1].hour + 1) % 24)}`;
  }
}

function placeHotWater(hours: HourPlan[], st: Settings): void {
  const w = st.hotWaterHours;
  if (w <= 0) return;
  let best: [number, number] | null = null;
  for (let s = 0; s < Math.min(24, hours.length - w + 1); s++) {
    const win = hours.slice(s, s + w);
    if (!win.every((h) => inWindow(h.hour, st.hotWaterWindow))) continue;
    if (win.some((h) => h.code !== 'n')) continue;
    const total = sum(win.map((h) => h.price));
    if (best === null || total < best[0]) best = [total, s];
  }
  if (!best) return;
  for (const h of hours.slice(best[1], best[1] + w)) {
    h.code = 'v';
    h.reason = 'billigaste timmarna i natt för varmvatten';
  }
}

function applyRamp(hours: HourPlan[], st: Settings, currentOffset: number): void {
  let prev = currentOffset;
  for (const h of hours) {
    const allowed = pyRound(prev + st.rampPerHour, 3);
    if (h.offset > allowed) {
      h.offset = allowed;
      if (h.code === 'n' || h.code === 'v') h.reason = (h.reason ? h.reason + '; ' : '') + 'återgår långsamt';
    }
    prev = h.offset;
  }
}

const pad = (n: number) => String(n).padStart(2, '0');

// ---- Husmodell och kostnad -------------------------------------------

export interface HouseModel {
  uaKwPerK: number;
  heatCapacityKwhPerK: number;
  heatRate: number;
  cop: number;
}

export const DEFAULT_HOUSE: HouseModel = { uaKwPerK: 0.19, heatCapacityKwhPerK: 7.6, heatRate: 0.7, cop: 4 };
export const tauLoss = (m: HouseModel) => m.heatCapacityKwhPerK / m.uaKwPerK;

const outAt = (outdoor: number[] | number, i: number) => (typeof outdoor === 'number' ? outdoor : outdoor[Math.min(i, outdoor.length - 1)]);

export function predictTemperatures(start: number, setpoints: number[], outdoor: number[] | number, m: HouseModel = DEFAULT_HOUSE): number[] {
  const out: number[] = [];
  let t = start;
  setpoints.forEach((sp, i) => {
    const to = outAt(outdoor, i);
    t = t > sp ? Math.max(sp, t - (t - to) / tauLoss(m)) : Math.min(sp, t + m.heatRate);
    out.push(t);
  });
  return out;
}

export function energyPerHour(start: number, temps: number[], outdoor: number[] | number, m: HouseModel = DEFAULT_HOUSE): number[] {
  let prev = start;
  return temps.map((t, i) => {
    const loss = m.uaKwPerK * Math.max(0, (prev + t) / 2 - outAt(outdoor, i));
    const raise = m.heatCapacityKwhPerK * (t - prev);
    prev = t;
    return Math.max(0, loss + raise) / m.cop;
  });
}

export interface Tariff {
  vat: number;
  extraOrePerKwh: number;
}

export const DEFAULT_TARIFF: Tariff = { vat: 1.25, extraOrePerKwh: 0 };
export const totalOre = (t: Tariff, spot: number) => spot * t.vat + t.extraOrePerKwh;

export interface Estimate {
  costKr: number;
  baselineKr: number;
  savedKr: number;
  kwh: number;
  baselineKwh: number;
  minTemp: number;
  minTempIndex: number;
  temps: number[];
}

export function estimate(
  plan: Plan,
  baseSetpoint = 21,
  startTemp: number | null = null,
  outdoor: number[] | number = -2,
  m: HouseModel = DEFAULT_HOUSE,
  hotWaterKwhPerDay = 8,
  tariff: Tariff = DEFAULT_TARIFF,
): Estimate {
  const n = plan.hours.length;
  if (!n) return { costKr: 0, baselineKr: 0, savedKr: 0, kwh: 0, baselineKwh: 0, minTemp: baseSetpoint, minTempIndex: 0, temps: [] };
  const t0 = startTemp ?? baseSetpoint;
  const prices = plan.hours.map((h) => totalOre(tariff, h.price));
  const temps = predictTemperatures(t0, plan.hours.map((h) => baseSetpoint + h.offset), outdoor, m);
  const tempsBase = predictTemperatures(t0, plan.hours.map(() => baseSetpoint), outdoor, m);
  const kwh = energyPerHour(t0, temps, outdoor, m);
  const kwhBase = energyPerHour(t0, tempsBase, outdoor, m);

  const hw = plan.hours.map((h, i) => (h.code === 'v' ? i : -1)).filter((i) => i >= 0);
  const hwTotal = hotWaterKwhPerDay * (n / 24);
  const hwBase = plan.hours.map(() => hwTotal / n);
  let hwPlan = hwBase;
  if (hw.length) {
    const per = hotWaterKwhPerDay / hw.length;
    const rest = (hwTotal - hotWaterKwhPerDay) / n;
    hwPlan = plan.hours.map((_, i) => rest + (hw.includes(i) ? per : 0));
  }
  const cost = sum(kwh.map((k, i) => (k + hwPlan[i]) * prices[i])) / 100;
  const base = sum(kwhBase.map((k, i) => (k + hwBase[i]) * prices[i])) / 100;
  let mi = 0;
  temps.forEach((t, i) => {
    if (t < temps[mi]) mi = i;
  });
  return {
    costKr: cost,
    baselineKr: base,
    savedKr: base - cost,
    kwh: sum(kwh) + sum(hwPlan),
    baselineKwh: sum(kwhBase) + sum(hwBase),
    minTemp: temps[mi],
    minTempIndex: mi,
    temps,
  };
}

// ---- Svenska förklaringar --------------------------------------------

export function dayPart(hour: number): string {
  if (hour < 6) return 'i natt';
  if (hour < 10) return hour < 9 ? 'i morse' : 'på förmiddagen';
  if (hour < 12) return 'på förmiddagen';
  if (hour < 16) return 'i eftermiddag';
  return 'i kväll';
}

/** Dagsdel för timme i i planen, med "i morgon" när timmen ligger nästa dygn. */
export function when(plan: Plan, i: number): string {
  const h = plan.hours[i];
  const tomorrow = h.index >= 24 - plan.startHour;
  if (!tomorrow || h.hour < 6) return dayPart(h.hour);
  if (h.hour < 10) return 'i morgon bitti';
  if (h.hour < 12) return 'i morgon förmiddag';
  if (h.hour < 16) return 'i morgon eftermiddag';
  return 'i morgon kväll';
}

function span(plan: Plan, a: number, b: number): string {
  return `${plan.hours[a].hour}–${(plan.hours[b - 1].hour + 1) % 24 || 24}`;
}

const kr = (x: number) => fmtNum(pyRound(x), 0);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function planText(plan: Plan, est: Estimate | null = null, baseSetpoint = 21): string {
  const saves = saveBlocks(plan);
  const pre = preheatBlocks(plan);
  const hw = hotWaterBlocks(plan);

  if (plan.flatDay && !hw.length) return `Elpriset är jämnt i dag. Jag kör som vanligt och håller ${fmtDeg(baseSetpoint)}.`;

  if (!saves.length) {
    const parts = [`Jag håller ${fmtDeg(baseSetpoint)} hela dagen`];
    if (pre.length) parts.push(`värmer lite extra ${when(plan, pre[0][0])} före de dyraste timmarna`);
    if (hw.length) parts.push('flyttar varmvattnet till natten, då elen är billigast');
    let text = parts.slice(0, -1).join(', ') + (parts.length > 1 ? ' och ' : '') + parts[parts.length - 1] + '.';
    text = cap(text);
    if (est && est.savedKr >= 1) text += ` Det sparar ungefär ${kr(est.savedKr)} kr i dag.`;
    return text;
  }

  let [a, b] = saves[0];
  let bestTotal = -Infinity;
  for (const [x, y] of saves) {
    const t = sum(plan.hours.slice(x, y).map((h) => h.price));
    if (t > bestTotal) {
      bestTotal = t;
      [a, b] = [x, y];
    }
  }
  const peak = Math.max(...plan.hours.slice(a, b).map((h) => h.price));
  const whenA = when(plan, a);
  const pricePart =
    peak >= 100
      ? `Elen kostar över ${fmtNum(Math.floor(peak / 100), 0)} kr/kWh ${whenA} ${span(plan, a, b)}.`
      : `Elen är som dyrast ${whenA} ${span(plan, a, b)}.`;
  let low = baseSetpoint - plan.mode.maxDrop;
  if (est) low = Math.max(low, pyRound(est.minTemp * 2) / 2);
  let prePart = '';
  const before = pre.filter((r) => r[1] <= a);
  if (before.length) prePart = `Jag värmer upp huset ${when(plan, before[before.length - 1][0])} och `;
  const body = cap((prePart || 'Jag ') + `låter det svalna till ${fmtDeg(low)} under toppen.`);
  return `${pricePart} ${body} Barnens rum hålls på 20° hela tiden.`;
}

export function planAria(plan: Plan): string {
  const names: Record<Code, string> = { n: 'vanlig drift', p: 'förvärmer', s: 'sparar', v: 'varmvatten' };
  const segs: [Code, number, number][] = [];
  for (const h of plan.hours) {
    const last = segs[segs.length - 1];
    if (last && last[0] === h.code) last[2] = h.hour + 1;
    else segs.push([h.code, h.hour, h.hour + 1]);
  }
  return 'Värmeplan: ' + segs.map(([c, a, b]) => `${a}–${b} ${names[c]}`).join(', ');
}

export function lowText(est: Estimate, plan: Plan): string {
  const h = plan.hours[est.minTempIndex].hour;
  const t = pyRound(est.minTemp, 1);
  if (plan.mode.maxDrop === 0 || !saveBlocks(plan).length) return fmtNum(t, 1) + '°';
  return `${fmtNum(t, 1)}° kl ${h}`;
}

export function changeText(old: number, next: number, reason: string): string {
  const signed = (x: number) => (x > 0 ? '+' : '') + fmtNum(x, 1) + '°';
  let what: string;
  if (next === 0 && old !== 0) what = 'Värmen är tillbaka på vanlig inställning.';
  else if (next > old) what = `Värmen höjdes ${fmtNum(next - old, 1)}° (${signed(next)}).`;
  else what = `Värmen sänktes ${fmtNum(old - next, 1)}° (${signed(next)}).`;
  return reason ? `${what} ${cap(reason)}.` : what;
}

// ---- Källarens elelement ---------------------------------------------

export function basementHeater(
  priceClass: PriceClass,
  temperature: number | null,
  target = 18,
  hysteresis = 0.5,
  currentlyOn = false,
  allowed = true,
): { on: boolean; reason: string } {
  if (!allowed) return { on: false, reason: 'elelementet får inte styras automatiskt' };
  if (temperature === null) return { on: false, reason: 'källarens temperatur saknas' };
  if (priceClass !== 'billig') return { on: false, reason: 'elen är inte billig just nu' };
  if (temperature >= target) return { on: false, reason: `källaren har nått ${fmtDeg(target)}` };
  if (currentlyOn || temperature <= target - hysteresis) return { on: true, reason: `billig el, värmer källaren mot ${fmtDeg(target)}` };
  return { on: false, reason: 'nära målet' };
}
