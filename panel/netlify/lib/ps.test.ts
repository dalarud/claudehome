import { describe, expect, it } from 'vitest';
import { formatPt, nextLimit, parsePt, todayLimit, usedToday } from './ps';

describe('PS Family-tider', () => {
  it('läser och skriver ISO-längder', () => {
    expect(parsePt('PT1H30M')).toBe(5400);
    expect(parsePt('P0D')).toBe(0);
    expect(parsePt('P0DT45M')).toBe(2700);
    expect(parsePt('-PT30M')).toBe(-1800);
    expect(parsePt('PT-30M')).toBe(-1800);
    expect(parsePt('')).toBe(0);
    expect(() => parsePt('1 timme')).toThrow();
    expect(formatPt(5400)).toBe('PT1H30M');
    expect(formatPt(0)).toBe('PT0M');
    expect(formatPt(900)).toBe('PT15M');
  });

  it('väljer dagens gräns: engångsändring före dagligt före schema', () => {
    expect(todayLimit(null)).toEqual({ sec: null, once: false });
    expect(todayLimit({ limitSettings: { limits: [{ duration: 'PT2H', recurrence: 'WEEKLY' }] } })).toEqual({ sec: 7200, once: false });
    expect(todayLimit({ limitSettings: { limits: [{ duration: 'PT2H', recurrence: 'DAILY' }, { duration: 'PT3H', recurrence: 'ONCE' }] } })).toEqual({ sec: 10800, once: true });
    expect(todayLimit({ limitSettings: { limits: [{ duration: 'P0D', recurrence: 'DAILY' }] } }).sec).toBe(0);
  });

  it('räknar dagens speltid i barnets tidszon', () => {
    const now = Date.parse('2026-12-17T22:30:00Z'); // 23:30 i Sverige
    const pt = {
      timezone: { utcOffsetInMinutes: 60 },
      history: { usages: [
        { duration: 'PT45M', dateTimeRange: { start: '2026-12-16T23:00:00Z' } }, // 17 dec 00:00 lokalt
        { duration: 'PT2H', dateTimeRange: { start: '2026-12-15T23:00:00Z' } },
      ] },
    };
    expect(usedToday(pt, now)).toBe(2700);
    expect(usedToday({ history: { usages: [{ duration: 'PT2H', dateTimeRange: { start: '2026-12-10T10:00:00Z' } }] } }, now)).toBe(0);
  });

  it('ger och tar tid i kvartar, aldrig under en kvart', () => {
    expect(nextLimit(3600, 30)).toBe(5400);
    expect(nextLimit(3600, -15)).toBe(2700);
    expect(nextLimit(900, -15)).toBe(900);
    expect(nextLimit(null, 60)).toBe(3600);
    expect(nextLimit(0, 15)).toBe(900);
    expect(nextLimit(3700, 15)).toBe(4500);
  });
});
