import { describe, expect, it } from 'vitest';
import { avrundatTillKvart, vaktLage, formatPt, nextLimit, parsePt, sonyVarde, todayLimit, tolkaSvar, usedToday } from './ps';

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

  it('ger och tar tid på minuten, aldrig under fem minuter', () => {
    expect(nextLimit(3600, 30)).toBe(5400);
    expect(nextLimit(3600, -15)).toBe(2700);
    expect(nextLimit(3600, 5)).toBe(3900);
    expect(nextLimit(3600, -5)).toBe(3300);
    expect(nextLimit(600, -15)).toBe(300);
    expect(nextLimit(null, 60)).toBe(3600);
    expect(nextLimit(0, 5)).toBe(300);
    expect(nextLimit(3630, 5)).toBe(3960);
  });

  it('i kvartar när Sony har visat att den avrundar', () => {
    expect(nextLimit(3600, 15, 15)).toBe(4500);
    expect(nextLimit(900, -15, 15)).toBe(900);
    expect(nextLimit(3700, 15, 15)).toBe(4500);
    expect(nextLimit(4500, 5, 15)).toBe(4500);
  });

  it('känner igen att Sony avrundade till kvartar', () => {
    expect(avrundatTillKvart(3600, 4800, 4500)).toBe(true); // +20 min blev +15
    expect(avrundatTillKvart(3600, 4800, 4800)).toBe(false); // som tänkt
    expect(avrundatTillKvart(3600, 3900, 3600)).toBe(false); // ingen ändring: vet inte varför
    expect(avrundatTillKvart(3600, 4800, 8400)).toBe(false); // något annat
    expect(avrundatTillKvart(3000, 3300, 3600)).toBe(true); // +5 från 50 min blev 1 h
    expect(avrundatTillKvart(null, 1200, 900)).toBe(true);
  });

  it('väljer veckoschemats rad för i dag, inte den första', () => {
    const day = (d: number, dur: string) => ({ duration: dur, recurrence: 'WEEKLY', nextDateTimeRange: { start: `2026-12-${d - 1}T23:00:00.000Z`, end: `2026-12-${d}T22:59:59.999Z` } });
    const pt = { limitSettings: { limits: [day(21, 'PT1H'), day(20, 'PT2H'), day(22, 'PT3H')] } };
    expect(todayLimit(pt, Date.parse('2026-12-20T08:00:00Z')).sec).toBe(7200);
    expect(todayLimit(pt, Date.parse('2026-12-21T08:00:00Z')).sec).toBe(3600);
  });

  it('skickar ändringen som Sony vill ha den, och känner igen det andra sättet', () => {
    // 1 h i dag, +1 h: delta skickar en timme, absolut skickar två.
    expect(sonyVarde('delta', 3600, 7200)).toBe('PT1H');
    expect(sonyVarde('absolut', 3600, 7200)).toBe('PT2H');
    expect(sonyVarde('delta', 3600, 2700)).toBe('-PT15M');
    expect(sonyVarde('delta', null, 3600)).toBe('PT1H');
    expect(tolkaSvar('delta', 3600, 7200, 7200)).toEqual({ ok: true, annatSatt: false });
    // Sony satte gränsen till det vi skickade (1 h): det var absolut.
    expect(tolkaSvar('delta', 3600, 7200, 3600)).toEqual({ ok: false, annatSatt: true });
    // Det som hände familjen: målet skickades och lades till (1 h + 2 h = 3 h).
    expect(tolkaSvar('absolut', 3600, 7200, 10800)).toEqual({ ok: false, annatSatt: true });
    expect(tolkaSvar('delta', 3600, 7200, 5400)).toEqual({ ok: false, annatSatt: false });
  });

  it('vakten: varnar vid fem minuter kvar och vaknar då', () => {
    const now = Date.parse('2026-12-20T15:00:00Z');
    // 1 h gräns, 40 min räknat av Sony för 2 min sedan: 18 min kvar, varning om 13 min (men tittar igen om 3).
    const a = vaktLage({ now, limSek: 3600, anvSek: 2400, uppdaterad: now - 120_000, sedan: now - 600_000 });
    expect(a.kvar).toBe(1080);
    expect(a.varna).toBe(false);
    expect(a.om).toBe(180_000);
    // 7 min kvar: vaknar exakt när fem återstår.
    const b = vaktLage({ now, limSek: 3600, anvSek: 3180, uppdaterad: now, sedan: now - 600_000 });
    expect(b.om).toBe(120_000);
    // 5 min 20 s kvar: varna.
    expect(vaktLage({ now, limSek: 3600, anvSek: 3280, uppdaterad: now, sedan: null }).varna).toBe(true);
    // Sonys siffra är äldre än när barnet började: räknar från start.
    expect(vaktLage({ now, limSek: 3600, anvSek: 1800, uppdaterad: now - 3600_000, sedan: now - 1500_000 }).kvar).toBe(300);
    // Slut eller obegränsat: ingen varning.
    expect(vaktLage({ now, limSek: 3600, anvSek: 3600, uppdaterad: now, sedan: now }).varna).toBe(false);
    expect(vaktLage({ now, limSek: null, anvSek: 0, sedan: now }).varna).toBe(false);
    expect(vaktLage({ now, limSek: 3600, anvSek: 0, uppdaterad: now, sedan: now }).om).toBe(180_000);
  });
});
