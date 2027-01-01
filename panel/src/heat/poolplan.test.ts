import { describe, expect, it } from 'vitest';
import { buildPoolPlan } from './poolplan';
import cases from './pool-parity.json';

type In = { prices: number[]; start_hour: number; mmdd: string; water_temp?: number | null; outdoor?: number | null; winterized?: boolean; ran_today?: number; running_for?: number; hours_since_run?: number; extra?: number };

describe('poolplanen: samma svar som Python', () => {
  it.each(cases.map((c, i) => [i, c] as const))('fall %i', (_i, c) => {
    const x = c.in as In;
    const p = buildPoolPlan({ prices: x.prices, startHour: x.start_hour, mmdd: x.mmdd, waterTemp: x.water_temp, outdoor: x.outdoor, winterized: x.winterized, ranToday: x.ran_today, runningFor: x.running_for, hoursSinceRun: x.hours_since_run, extra: x.extra });
    expect({ kind: p.kind, codes: p.hours.map((h) => (h.on ? 'p' : '.')).join(''), need: p.need, cost: p.costOre100, baseline: p.baselineOre100, relaxed: p.relaxed, text: p.text }).toEqual({ kind: c.kind, codes: c.codes, need: c.need, cost: c.cost, baseline: c.baseline, relaxed: c.relaxed, text: c.text });
  });
});
