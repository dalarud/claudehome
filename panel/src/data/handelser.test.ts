import { describe, expect, it } from 'vitest';
import { prisFakta } from './fakta';
import { handelser } from './handelser';
import { vanor } from './vanor';
import type { Rutin } from './rutiner';

const day = (f: (h: number) => number) => Array.from({ length: 24 }, (_, h) => f(h));
const T = { vat: 1.25, extraOrePerKwh: 95 };
const lage = (now: Date, today: number[], tomorrow: number[] | null = null, ute: number[] | null = null) => ({
  now,
  today,
  tomorrow,
  pris: prisFakta(now, today, tomorrow, T),
  ute,
  igang: [],
});

describe('händelser', () => {
  it('varnar för en dyr topp som börjar inom två timmar', () => {
    const today = day((h) => (h >= 17 && h < 20 ? 300 : 60));
    const ev = handelser(lage(new Date(2026, 11, 20, 15, 30), today));
    expect(ev.map((e) => e.id)).toContain('dyr-17');
    expect(ev[0].text).toMatch(/17–20/);
    expect(ev[0].text).toMatch(/300 öre/);
  });

  it('säger inget när priset är jämnt', () => {
    expect(handelser(lage(new Date(2026, 11, 20, 15, 30), day(() => 80)))).toEqual([]);
  });

  it('jämför morgondagen först efter kl. 13', () => {
    const today = day(() => 80);
    const tomorrow = day(() => 160);
    expect(handelser(lage(new Date(2026, 11, 20, 10), today, tomorrow)).map((e) => e.id)).not.toContain('imorgon');
    const ev = handelser(lage(new Date(2026, 11, 20, 14), today, tomorrow));
    expect(ev.find((e) => e.id === 'imorgon')?.text).toMatch(/dyrare/);
  });

  it('säger till om riktigt kall natt på eftermiddagen', () => {
    const ute = Array.from({ length: 48 }, (_, h) => (h >= 22 && h < 31 ? -15 : -5));
    const ev = handelser(lage(new Date(2026, 11, 20, 16), day(() => 80), null, ute));
    expect(ev.find((e) => e.id === 'kallt')?.text).toMatch(/-15°/);
  });
});

describe('vanor', () => {
  const now = new Date(2026, 11, 20, 12);
  const starts = (enhet: string, hour: number, n: number) =>
    Array.from({ length: n }, (_, i) => ({ enhet, t: new Date(2026, 11, 19 - i * 2, hour, 10).getTime() }));

  it('föreslår en rutin när maskinen ofta startas när elen är dyr', () => {
    const f = vanor(starts('Tvättmaskinen', 18, 5), now, []);
    expect(f).toHaveLength(1);
    expect(f[0].id).toBe('vana-Tvättmaskinen');
    expect(f[0].rutin!.nar).toEqual({ typ: 'billigast', fran: '18:00', till: '23:00' });
    expect(f[0].rutin!.gor[0].typ).toBe('saga');
  });

  it('kräver minst fyra starter de senaste fyra veckorna', () => {
    expect(vanor(starts('Tvättmaskinen', 18, 3), now, [])).toEqual([]);
  });

  it('föreslår inget när maskinen redan går på natten', () => {
    expect(vanor(starts('Diskmaskinen', 2, 6), now, [])).toEqual([]);
  });

  it('föreslår inget om det redan finns en rutin för maskinen', () => {
    const r = { namn: 'Billigast för tvättmaskinen', gor: [{ typ: 'saga', text: 'Starta Tvättmaskinen' }] } as unknown as Rutin;
    expect(vanor(starts('Tvättmaskinen', 18, 5), now, [r])).toEqual([]);
  });
});

describe('källarfläkten', () => {
  const dag = [80, 80, 80, 80, 80, 80, 80, 90, 100, 110, 120, 40, 35, 30, 120, 130, 160, 200, 190, 150, 120, 100, 90, 80];
  it('påminner när elen är billig på dagen, bara om familjen vill', () => {
    const now = new Date(2026, 11, 20, 13, 10);
    expect(handelser({ ...lage(now, dag), flakt: true }).some((e) => e.id === 'flakt')).toBe(true);
    const e = handelser({ ...lage(now, dag), flakt: true }).find((x) => x.id === 'flakt')!;
    expect(e.text).toMatch(/för hand/);
    expect(e.fakta).toMatch(/aldrig slås på automatiskt/);
    expect(handelser(lage(now, dag)).some((x) => x.id === 'flakt')).toBe(false);
  });
  it('inte när elen är dyr eller på natten', () => {
    expect(handelser({ ...lage(new Date(2026, 11, 20, 17, 10), dag), flakt: true }).some((e) => e.id === 'flakt')).toBe(false);
    expect(handelser({ ...lage(new Date(2026, 11, 20, 3, 10), dag), flakt: true }).some((e) => e.id === 'flakt')).toBe(false);
  });
});
