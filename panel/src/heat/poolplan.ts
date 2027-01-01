/**
 * Port av poolplan/ (Python) för panelens fristående läge. Ändra Python först, porta hit och
 * kör `python3 tools/gen_pool_fixtures.py` och `npm test` (paritetstest mot pool-parity.json).
 * Se docs/09-pool.md.
 */

export interface PoolSettings {
  seasonStart: string;
  seasonEnd: string;
  pumpKw: number;
  minHours: number;
  maxHours: number;
  tempDivisor: number;
  defaultTemp: number;
  minBlock: number;
  maxStarts: number;
  maxGap: number;
  dayStart: number;
  dayEnd: number;
  dayHoursWarm: number;
  warmTemp: number;
  frostTemp: number;
  fallbackStart: number;
}

export const POOL_DEFAULTS: PoolSettings = {
  seasonStart: '05-15',
  seasonEnd: '09-15',
  pumpKw: 1.1,
  minHours: 4,
  maxHours: 12,
  tempDivisor: 2,
  defaultTemp: 20,
  minBlock: 2,
  maxStarts: 3,
  maxGap: 10,
  dayStart: 10,
  dayEnd: 18,
  dayHoursWarm: 2,
  warmTemp: 24,
  frostTemp: 1,
  fallbackStart: 10,
};

export type PoolKind = 'sasong' | 'vila' | 'frost' | 'av';

export interface PoolHour {
  index: number;
  hour: number;
  price: number;
  on: boolean;
}

export interface PoolPlan {
  kind: PoolKind;
  hours: PoolHour[];
  need: number;
  ranToday: number;
  waterTemp: number | null;
  costOre100: number;
  baselineOre100: number;
  relaxed: string[];
  planned: number;
  text: string;
}

export interface PoolInput {
  prices: number[];
  startHour: number;
  mmdd: string;
  waterTemp?: number | null;
  outdoor?: number | null;
  isOpen?: boolean | null;
  winterized?: boolean;
  ranToday?: number;
  runningFor?: number;
  hoursSinceRun?: number;
  extra?: number;
}

const INF_GAP = 10_000;

export function inSeason(mmdd: string, s: PoolSettings = POOL_DEFAULTS): boolean {
  if (s.seasonStart <= s.seasonEnd) return s.seasonStart <= mmdd && mmdd <= s.seasonEnd;
  return mmdd >= s.seasonStart || mmdd <= s.seasonEnd;
}

export function needHours(waterTemp: number | null | undefined, s: PoolSettings = POOL_DEFAULTS, extra = 0): number {
  const t = waterTemp ?? s.defaultTemp;
  const base = Math.floor(t / s.tempDivisor + 0.5);
  return Math.max(0, Math.min(24, Math.max(s.minHours, Math.min(s.maxHours, base)) + Math.max(0, Math.trunc(extra))));
}

const p100 = (p: number) => Math.floor(p * 100 + 0.5);

type Val = [number, number];
const less = (a: Val, b: Val) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);

function solve(
  prices: number[], hours: number[], need: number, minBlock: number, maxStarts: number, maxGap: number,
  dayNeed: number, dayStart: number, dayEnd: number, run0: number, gap0: number,
): number[] | null {
  const n = prices.length;
  const capGap = maxGap + 1;
  const key = (t: number[]) => t.join(',');
  const startT = [0, Math.min(run0, minBlock), 0, run0 > 0 ? 0 : Math.min(gap0, capGap), 0];
  let layer = new Map<string, { t: number[]; v: Val }>([[key(startT), { t: startT, v: [0, 0] }]]);
  const parents: Map<string, { prev: string; bit: number }>[] = [];
  for (let i = 0; i < n; i++) {
    const nxt = new Map<string, { t: number[]; v: Val }>();
    const par = new Map<string, { prev: string; bit: number }>();
    const isDay = dayStart <= hours[i] && hours[i] < dayEnd;
    for (const [k, { t, v }] of layer) {
      const [used, run, starts, gap, day] = t;
      const put = (ns: number[], val: Val, bit: number) => {
        const nk = key(ns);
        const cur = nxt.get(nk);
        if (!cur || less(val, cur.v)) {
          if (cur) cur.v = val;
          else nxt.set(nk, { t: ns, v: val });
          par.set(nk, { prev: k, bit });
        }
      };
      if (!(run > 0 && run < minBlock)) {
        const g = Math.min((run === 0 ? gap : 0) + 1, capGap);
        if (g <= maxGap) put([used, 0, starts, g, day], [v[0], v[1]], 0);
      }
      if (used < need) {
        const ny = run === 0;
        const s2 = starts + (ny ? 1 : 0);
        if (s2 <= maxStarts) put([used + 1, Math.min(run + 1, minBlock), s2, 0, Math.min(day + (isDay ? 1 : 0), dayNeed)], [v[0] + prices[i], v[1] + (ny ? 1 : 0)], 1);
      }
    }
    layer = nxt;
    parents.push(par);
  }
  let best: string | null = null;
  for (const [k, { t, v }] of layer) if (t[0] === need && t[4] >= dayNeed && (best === null || less(v, layer.get(best)!.v))) best = k;
  if (best === null) return null;
  const on = new Array<number>(n).fill(0);
  let st = best;
  for (let i = n - 1; i >= 0; i--) {
    const p = parents[i].get(st)!;
    on[i] = p.bit;
    st = p.prev;
  }
  return on;
}

export function buildPoolPlan(inp: PoolInput, s: PoolSettings = POOL_DEFAULTS): PoolPlan {
  const n = Math.min(inp.prices.length, 24 - inp.startHour);
  const prices = inp.prices.slice(0, n).map(Number);
  const hrs = prices.map((_, i) => inp.startHour + i);
  const pp = prices.map(p100);
  const waterTemp = inp.waterTemp ?? null;
  const ranToday = inp.ranToday ?? 0;
  const open = inp.isOpen == null ? inSeason(inp.mmdd, s) : inp.isOpen;
  const need = open ? needHours(waterTemp, s, inp.extra ?? 0) : 0;
  const left = Math.max(0, need - Math.max(0, ranToday));
  const relaxed: string[] = [];
  let on: number[];
  let kind: PoolKind;
  const frost = !inp.winterized && inp.outdoor != null && inp.outdoor <= s.frostTemp;
  if (frost) {
    on = new Array(n).fill(1);
    kind = 'frost';
  } else if (!open) {
    on = new Array(n).fill(0);
    kind = 'vila';
  } else if (left === 0) {
    on = new Array(n).fill(0);
    kind = 'av';
  } else if (left >= n) {
    on = new Array(n).fill(1);
    kind = 'sasong';
  } else {
    kind = 'sasong';
    const warm = waterTemp !== null && waterTemp >= s.warmTemp;
    const dayLeft = hrs.filter((h) => s.dayStart <= h && h < s.dayEnd).length;
    const dayNeed = warm ? Math.min(s.dayHoursWarm, dayLeft, left) : 0;
    const tries: [number, number, number, number][] = [
      [s.minBlock, s.maxStarts, s.maxGap, dayNeed],
      [s.minBlock, s.maxStarts, INF_GAP, dayNeed],
      [s.minBlock, s.maxStarts, INF_GAP, 0],
      [s.minBlock, 24, INF_GAP, 0],
      [1, 24, INF_GAP, 0],
    ];
    const names = ['stillestånd', 'dagtimmar', 'starter', 'blocklängd'];
    let got: number[] | null = null;
    for (const [mb, ms, mg, dn] of tries) {
      got = solve(pp, hrs, left, mb, ms, mg, dn, s.dayStart, s.dayEnd, inp.runningFor ?? 0, inp.hoursSinceRun ?? 0);
      if (got) break;
      relaxed.push(names[relaxed.length]);
    }
    on = got ?? prices.map((_, i) => (i < left ? 1 : 0));
  }
  const hours = prices.map((price, i) => ({ index: i, hour: hrs[i], price, on: !!on[i] }));
  const cost = pp.reduce((a, p, i) => a + (on[i] ? p : 0), 0);
  const k = on.reduce((a, x) => a + x, 0);
  let fixed = hrs.map((h, i) => (h >= s.fallbackStart ? i : -1)).filter((i) => i >= 0).slice(0, k);
  if (fixed.length < k) fixed = fixed.concat(hrs.map((_, i) => i).filter((i) => !fixed.includes(i)).slice(0, k - fixed.length));
  const baseline = fixed.reduce((a, i) => a + pp[i], 0);
  const plan: PoolPlan = { kind, hours, need, ranToday: Math.max(0, ranToday), waterTemp, costOre100: cost, baselineOre100: baseline, relaxed, planned: k, text: '' };
  plan.text = poolText(plan, s);
  return plan;
}

const kr = (ore100: number, kw: number) => {
  const t = Math.floor((ore100 * kw) / 1000 + 0.5);
  return `${Math.floor(t / 10)},${t % 10}`;
};

export function poolRanges(hours: PoolHour[]): [number, number][] {
  const out: [number, number][] = [];
  for (const h of hours) {
    if (h.on && out.length && out[out.length - 1][1] === h.hour) out[out.length - 1][1] = h.hour + 1;
    else if (h.on) out.push([h.hour, h.hour + 1]);
  }
  return out;
}

const two = (x: number) => String(x).padStart(2, '0');
const grad = (t: number) => {
  const v = Math.floor(t * 10 + 0.5);
  return v % 10 === 0 ? `${Math.floor(v / 10)}°` : `${Math.floor(v / 10)},${v % 10}°`;
};

export function poolText(p: PoolPlan, s: PoolSettings = POOL_DEFAULTS): string {
  if (p.kind === 'vila') return `Poolen vilar. Säsongen börjar ${Number(s.seasonStart.slice(3))}/${Number(s.seasonStart.slice(0, 2))}.`;
  if (p.kind === 'frost') return 'Det fryser och poolen är inte vinterstängd: pumpen går hela tiden, så att rören inte fryser sönder.';
  if (p.kind === 'av') return `Poolen har fått sina ${p.need} filtertimmar i dag.`;
  const r = poolRanges(p.hours).map(([a, b]) => `${two(a)}–${two(b % 24)}`).join(', ');
  let t = `Pumpen går ${p.planned} h till i dag (${r})`;
  if (p.ranToday) t += `, ${p.ranToday} h har redan gått`;
  t += `. Behovet är ${p.need} h`;
  t += p.waterTemp === null ? ' (ingen vattengivare än, räknat med 20°).' : ` vid ${grad(p.waterTemp)} i vattnet.`;
  const saved = p.baselineOre100 - p.costOre100;
  t += ` Kostar ca ${kr(p.costOre100, s.pumpKw)} kr`;
  if (saved > 0) t += `, ${kr(saved, s.pumpKw)} kr mindre än från klockan ${s.fallbackStart}`;
  t += '.';
  if (p.relaxed.length) t += ` Villkoret för ${p.relaxed[p.relaxed.length - 1]} släpptes för att behovet skulle rymmas.`;
  return t;
}
