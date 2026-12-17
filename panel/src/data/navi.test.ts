import { describe, expect, it } from 'vitest';
import { OffRoute, buildRoute, cue, distShort, distText, instruction, nextStep, project, remainingS, roadName, type NavStep } from './navi';
import { readLines, googleVia, hhmm } from './resa';

// En väg norrut 1 km, höger 500 m (stopp), sedan norrut 1 km till målet.
const lonlat = (lat: number, lon: number) => [lon, lat] as [number, number];
const osrm = {
  duration: 200,
  distance: 2500,
  legs: [
    {
      distance: 1500, duration: 120,
      steps: [
        { name: 'Storgatan', ref: '', distance: 1000, duration: 80, geometry: { coordinates: [lonlat(57.7, 14.1), lonlat(57.705, 14.1), lonlat(57.709, 14.1)] }, maneuver: { type: 'depart', location: lonlat(57.7, 14.1) } },
        { name: '', ref: 'F 659', distance: 500, duration: 40, geometry: { coordinates: [lonlat(57.709, 14.1), lonlat(57.709, 14.1084)] }, maneuver: { type: 'turn', modifier: 'right', location: lonlat(57.709, 14.1) } },
        { name: '', ref: '', distance: 0, duration: 0, geometry: { coordinates: [lonlat(57.709, 14.1084), lonlat(57.709, 14.1084)] }, maneuver: { type: 'arrive', location: lonlat(57.709, 14.1084) } },
      ],
    },
    {
      distance: 1000, duration: 80,
      steps: [
        { name: '', ref: 'E 4', distance: 1000, duration: 80, geometry: { coordinates: [lonlat(57.709, 14.1084), lonlat(57.718, 14.1084)] }, maneuver: { type: 'depart', location: lonlat(57.709, 14.1084) } },
        { name: '', ref: '', distance: 0, duration: 0, geometry: { coordinates: [lonlat(57.718, 14.1084), lonlat(57.718, 14.1084)] }, maneuver: { type: 'arrive', location: lonlat(57.718, 14.1084) } },
      ],
    },
  ],
};

const step = (o: Partial<NavStep>): NavStep => ({ type: 'turn', name: '', ref: '', destinations: '', loc: [0, 0], idx: 0, at: 0, leg: 0, t: 0, ...o });

describe('navigering', () => {
  const r = buildRoute(osrm);

  it('bygger vägen med manövrer, delsträckor och avstånd', () => {
    expect(r.steps.map((s) => s.type)).toEqual(['depart', 'turn', 'arrive', 'depart', 'arrive']);
    expect(r.distanceM).toBeGreaterThan(2400);
    expect(r.distanceM).toBeLessThan(2600);
    expect(r.steps[1].at).toBeCloseTo(r.cum[2], 0);
    expect(r.legEnds.length).toBe(2);
    expect(r.legEnds[0]).toBeGreaterThan(1400);
    expect(r.steps[3].leg).toBe(1);
  });

  it('skriver instruktioner på svenska', () => {
    expect(instruction(r.steps[1])).toBe('Sväng höger in på väg 659');
    expect(instruction(r.steps[2], 'McDonald’s')).toBe('Du är framme vid McDonald’s');
    expect(instruction(step({ type: 'roundabout', exit: 2, ref: 'E4' }))).toBe('I rondellen, ta andra avfarten mot E4');
    expect(instruction(step({ type: 'off ramp', modifier: 'right', destinations: 'E4: Linköping, Stockholm' }))).toBe('Ta avfarten mot Linköping');
    expect(instruction(step({ type: 'fork', modifier: 'slight left', ref: 'Rv 40' }))).toBe('Håll vänster mot väg 40');
    expect(instruction(step({ type: 'new name', modifier: 'straight', name: 'Kungsgatan' }))).toBe('Fortsätt på Kungsgatan');
    expect(instruction(step({ type: 'end of road', modifier: 'left', name: 'Ågatan' }))).toBe('I slutet av vägen, sväng vänster in på Ågatan');
    expect(roadName({ name: 'x', ref: 'E 4;E 20' })).toBe('E4');
  });

  it('avstånd i tal och på skärmen', () => {
    expect(distText(20)).toBe('nu');
    expect(distText(137)).toBe('om 140 meter');
    expect(distText(730)).toBe('om 750 meter');
    expect(distText(2340)).toBe('om 2,3 km');
    expect(distShort(1500)).toBe('1,5 km');
    expect(distShort(320)).toBe('300 m');
  });

  it('hittar telefonen på vägen och nästa manöver', () => {
    const f = project(r, [57.704, 14.1003]);
    expect(f.off).toBeLessThan(30);
    expect(f.along).toBeGreaterThan(400);
    expect(f.along).toBeLessThan(500);
    expect(nextStep(r, f.along)).toBe(1);
    expect(nextStep(r, r.steps[1].at + 50)).toBe(2);
    const t = remainingS(r, f.along);
    expect(t).toBeGreaterThan(120);
    expect(t).toBeLessThan(200);
    expect(project(r, [57.704, 14.12]).off).toBeGreaterThan(500);
  });

  it('säger till i tid, längre fram på snabba vägar', () => {
    expect(cue(1800, 25, 5000)).toBe('far');
    expect(cue(1800, 10, 5000)).toBe(null);
    expect(cue(600, 25, 5000)).toBe('near');
    expect(cue(200, 10, 5000)).toBe('near');
    expect(cue(30, 10, 5000)).toBe('now');
    expect(cue(200, 10, 100)).toBe(null);
  });

  it('räknar om efter tre fix utanför vägen, inte oftare än var tolfte sekund', () => {
    const o = new OffRoute();
    expect(o.check(80, 10, 1000)).toBe(false);
    expect(o.check(80, 10, 2000)).toBe(false);
    expect(o.check(80, 10, 3000)).toBe(true);
    expect([o.check(80, 10, 4000), o.check(80, 10, 5000), o.check(80, 10, 6000)]).toEqual([false, false, false]);
    expect(o.check(10, 10, 20_000)).toBe(false);
    // Dålig GPS (70 m) räknas inte som att köra fel.
    expect([o.check(60, 70, 21_000), o.check(60, 70, 22_000), o.check(60, 70, 23_000)]).toEqual([false, false, false]);
  });
});

describe('Claudes reseplan', () => {
  it('läser strömmen rad för rad, även delade rader', async () => {
    const enc = new TextEncoder();
    const body = new ReadableStream({
      start(c) {
        c.enqueue(enc.encode('{"steg":"Räknar fram vägen"}\n{"st'));
        c.enqueue(enc.encode('eg":"Letar mat"}\n{"plan":{"titel":"Till Falun"}}'));
        c.close();
      },
    });
    const got: unknown[] = [];
    await readLines(new Response(body), (o) => got.push(o));
    expect(got).toEqual([{ steg: 'Räknar fram vägen' }, { steg: 'Letar mat' }, { plan: { titel: 'Till Falun' } }]);
  });

  it('länk till Google Maps med stoppen och klockslag', () => {
    const u = googleVia([{ lat: 58.4, lon: 15.6 }, { lat: 60.6, lon: 15.6 }]);
    expect(u).toContain('destination=60.6,15.6');
    expect(decodeURIComponent(u)).toContain('waypoints=58.4,15.6');
    expect(hhmm('2026-12-18T08:30')).toBe('08:30');
    expect(hhmm('11:45')).toBe('11:45');
  });
});

import { bearing, lerpAngle, pointAt, routeBearing } from './navi';
describe('kameran', () => {
  const r = buildRoute(osrm);
  it('riktning, punkt längs vägen och mjuka vinklar', () => {
    expect(bearing([57.7, 14.1], [57.8, 14.1])).toBeCloseTo(0, 0);
    expect(bearing([57.7, 14.1], [57.7, 14.2])).toBeGreaterThan(89);
    const p = pointAt(r, 500);
    expect(p[0]).toBeGreaterThan(57.704);
    expect(p[0]).toBeLessThan(57.7055);
    expect(Math.abs(routeBearing(r, 300))).toBeLessThan(2);
    expect(routeBearing(r, r.steps[1].at + 100)).toBeGreaterThan(85);
    expect(lerpAngle(350, 10, 0.5)).toBeCloseTo(0, 5);
    expect(lerpAngle(10, 350, 0.25)).toBeCloseTo(5, 5);
  });
});

import { DriveClock, etaRange } from './navi';

describe('etaRange', () => {
  it('ger ett spann som växer med händelser', () => {
    const a = etaRange(3600, 0, 0, 0);
    const b = etaRange(3600, 0, 2, 0);
    expect(a.lo).toBeLessThan(a.eta);
    expect(a.eta).toBeLessThan(a.hi);
    expect(b.hi - a.hi).toBeCloseTo(600_000, 3);
    expect(etaRange(600, 1200, 0, 0).lo).toBe((570 + 1200) * 1000);
  });
});

describe('DriveClock', () => {
  it('räknar körtid och nollar efter en paus', () => {
    const c = new DriveClock();
    let t = 0;
    for (let i = 0; i <= 120; i++) c.tick(20, (t = i * 10_000));
    expect(c.drivenS).toBe(1200);
    for (let i = 1; i <= 25; i++) c.tick(0, t + i * 30_000);
    expect(c.drivenS).toBe(0);
  });
});
