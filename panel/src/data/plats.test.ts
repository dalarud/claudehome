import { describe, expect, it } from 'vitest';
import { distanceM, distText, ageText, whereIs, HOME_RADIUS } from './plats';

const home = { lat: 57.7, lon: 14.1 };
const now = Date.UTC(2026, 11, 16, 10);
const pos = (lat: number, lon: number, at = now) => ({ lat, lon, acc: 10, batt: 80, event: '', at });

describe('platser', () => {
  it('mäter avstånd och skriver det på svenska', () => {
    expect(Math.round(distanceM(home, { lat: 57.71, lon: 14.1 }))).toBe(1112);
    expect(distText(84)).toBe('80 m bort');
    expect(distText(3240)).toBe('3,2 km bort');
    expect(distText(25_400)).toBe('25 km bort');
    expect(ageText(now - 30_000, now)).toBe('nyss');
    expect(ageText(now - 12 * 60_000, now)).toBe('för 12 min sedan');
  });

  it('SmartThings-närvaro väger tyngst, annars en färsk position', () => {
    expect(whereIs({ pos: pos(57.8, 14.1), present: true, home, now }).where).toBe('hemma');
    expect(whereIs({ pos: pos(57.7003, 14.1), present: null, home, now })).toMatchObject({ where: 'hemma', text: 'Hemma' });
    expect(whereIs({ pos: pos(57.73, 14.1), present: null, home, now })).toMatchObject({ where: 'borta', text: 'Borta · 3,3 km bort' });
    expect(whereIs({ pos: pos(57.7, 14.1), present: false, home, now })).toMatchObject({ where: 'borta', text: 'Borta' });
    // En gammal position säger inte var någon är nu.
    expect(whereIs({ pos: pos(57.73, 14.1, now - 13 * 3600_000), present: null, home, now })).toMatchObject({ where: 'okant', text: 'Senast 3,3 km bort' });
    expect(whereIs({ pos: null, present: null, home, now })).toMatchObject({ where: 'okant', text: 'Delar inte sin plats än' });
    expect(HOME_RADIUS).toBe(150);
  });
});
