import { describe, expect, it } from 'vitest';
import fixtures from './parity.json';
import { buildPlan, codes, estimate, fmtDeg, fmtNum, getMode, hourlyFromQuarters, lowText, offsets, planAria, planText, pyRound } from './heatplan';

interface Fixture {
  input: {
    prices: number[]; mode: string; start: number; outdoor: number | number[];
    start_temp?: number; current_offset?: number; hot_water?: boolean; extra?: number;
  };
  codes: string; offsets: number[]; classes: string[]; cost: number; baseline: number;
  min_temp: number; text: string; aria: string; low: string;
}

describe('paritet med Python-planeraren', () => {
  (fixtures as Fixture[]).forEach((f, i) => {
    it(`fall ${i}: ${f.input.mode}, start ${f.input.start}, ${f.input.prices.length} timmar`, () => {
      const c = f.input;
      const plan = buildPlan(c.prices, getMode(c.mode), c.start, undefined, c.current_offset ?? 0, c.hot_water ?? null);
      expect(plan.hours.map((h) => h.priceClass)).toEqual(f.classes);
      expect(codes(plan)).toBe(f.codes);
      offsets(plan).forEach((o, j) => expect(o).toBeCloseTo(f.offsets[j], 9));
      const est = estimate(plan, 21, c.start_temp ?? null, c.outdoor, undefined, 8, { vat: 1.25, extraOrePerKwh: c.extra ?? 0 });
      expect(est.costKr).toBeCloseTo(f.cost, 6);
      expect(est.baselineKr).toBeCloseTo(f.baseline, 6);
      expect(est.minTemp).toBeCloseTo(f.min_temp, 9);
      expect(planText(plan, est)).toBe(f.text);
      expect(planAria(plan)).toBe(f.aria);
      expect(lowText(est, plan)).toBe(f.low);
    });
  });
});

describe('hjälpfunktioner', () => {
  it('avrundar som Python', () => {
    expect(pyRound(0.5)).toBe(0);
    expect(pyRound(1.5)).toBe(2);
    expect(pyRound(2.5)).toBe(2);
    expect(pyRound(20.25, 1)).toBe(20.2);
    expect(pyRound(19.96, 1)).toBe(20);
  });
  it('formaterar svenskt', () => {
    expect(fmtNum(-1.5)).toBe('−1,5');
    expect(fmtDeg(20)).toBe('20°');
    expect(fmtDeg(19.5)).toBe('19,5°');
  });
  it('kvartspriser blir timpriser', () => {
    expect(hourlyFromQuarters([1, 2, 3, 4, 10, 10, 10, 10])).toEqual([2.5, 10]);
  });
});
