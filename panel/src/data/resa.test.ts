import { describe, expect, it } from 'vitest';
import { along, assess, navUrl, roads, type Route, type WxPoint } from './resa';
import { coordsIn, nearRoute, routeReport } from '../../netlify/edge-functions/resa';
import { climateKey, kiaCommand, readKia } from './devices';

const route: Route = { durationS: 20 * 60, distanceM: 18_000, summary: 'väg 40', coords: [[57.7, 14.1], [57.75, 14.15], [57.78, 14.16]] };
const wx = (p: Partial<WxPoint>): WxPoint => ({ at: 0.5, time: 0, temp: 5, dew: 0, precip: 0, snow: 0, precipBefore: 0, gust: 5, code: 0, ...p });

describe('resor', () => {
  it('lägger punkter jämnt längs vägen', () => {
    const pts = along(route.coords, 5);
    expect(pts).toHaveLength(5);
    expect(pts[0].at).toBe(0);
    expect(pts[4].p).toEqual([57.75, 14.15]);
  });

  it('säger bra förutsättningar när det är torrt och plusgrader', () => {
    const a = assess(route, [wx({}), wx({ temp: 7 })], null, null);
    expect(a.tone).toBe('ok');
    expect(a.minutes).toBe(20);
  });

  it('varnar för snö och lägger på restid', () => {
    const a = assess(route, [wx({ temp: -2, snow: 1.5, at: 0.6 })], null, null);
    expect(a.tone).toBe('warn');
    expect(a.extraMin).toBeGreaterThanOrEqual(4);
    expect(a.lines[0].text).toMatch(/Snöfall/);
  });

  it('ser halkrisk runt nollan efter regn', () => {
    const a = assess(route, [wx({ temp: -1, precipBefore: 1, at: 0.1 })], null, null);
    expect(a.lines.some((l) => /halka i början/.test(l.text))).toBe(true);
  });

  it('räknar på elbilens räckvidd i kyla', () => {
    const low = assess({ ...route, distanceM: 120_000 }, [wx({ temp: -5 })], null, { name: 'NIRO', soc: 13, range: 130, ev: true });
    expect(low.lines.some((l) => /Ladda innan/.test(l.text))).toBe(true);
    const ok = assess(route, [wx({ temp: 3 })], null, { name: 'NIRO', soc: 80, range: 380, ev: true });
    expect(ok.lines.some((l) => /räcker dit och hem/.test(l.text))).toBe(true);
  });

  it('tar med Trafikverkets väglag och olyckor', () => {
    const a = assess(route, [wx({})], {
      situations: [{ id: '1', type: 'Olycka', header: 'Olycka', message: '', severity: '', severityCode: 4, road: '40', where: 'vid Ryhov', end: '', at: 0.4 }],
      conditions: [{ code: 3, text: 'Is- och snövägbana', road: '40', warning: 'Halka', cause: '', at: 0.3 }],
      stations: [],
      at: 0,
    }, null);
    expect(a.tone).toBe('warn');
    expect(a.lines.map((l) => l.text).join(' ')).toMatch(/Is- och snövägbana på väg 40.*Olycka på väg 40/);
  });

  it('väljer de vägar man kör längst på', () => {
    expect(roads([{ ref: 'E 4', distance: 9000 }, { ref: '40', distance: 5000 }, { name: 'Storgatan', distance: 300 }])).toBe('E4 och väg 40');
  });

  it('öppnar kartapparna med målet', () => {
    expect(navUrl('apple', { name: 'Ikea', sub: '', lat: 57.78, lon: 14.16 })).toContain('daddr=57.78,14.16');
    expect(navUrl('waze', { name: 'Ikea', sub: '', lat: 57.78, lon: 14.16 })).toContain('navigate=yes');
  });
});

describe('Trafikverket på servern', () => {
  it('läser koordinater ur WKT', () => {
    expect(coordsIn({ WGS84: 'POINT (14.1 57.7)' })).toEqual([[57.7, 14.1]]);
    expect(coordsIn({ Geometry: { WGS84: 'LINESTRING (14.1 57.7, 14.2 57.8)' } })).toHaveLength(2);
  });

  it('behåller bara det som ligger längs vägen', () => {
    const near = nearRoute([[57.7001, 14.1001]], route.coords);
    expect(near.m).toBeLessThan(50);
    const r = routeReport(
      {
        at: 1,
        situations: [{ Deviation: [{ Id: 'a', MessageType: 'Olycka', Geometry: { WGS84: 'POINT (14.1002 57.7001)' } }, { Id: 'b', MessageType: 'Vägarbete', Geometry: { WGS84: 'POINT (18.0 59.3)' } }] }],
        conditions: [{ ConditionCode: 3, ConditionText: 'Is', Geometry: { WGS84: 'LINESTRING (14.15 57.75, 14.151 57.751)' } }],
        stations: [{ Name: 'Ryhov', Geometry: { WGS84: 'POINT (14.16 57.78)' }, Observation: { Surface: { Temperature: { Value: -1.5 } } } }],
      },
      route.coords,
    );
    expect(r.situations.map((s) => s.id)).toEqual(['a']);
    expect(r.conditions).toHaveLength(1);
    expect(r.stations[0]).toMatchObject({ name: 'Ryhov', surface: -1.5 });
  });
});

describe('bilens förvärmning', () => {
  it('bär valen i knappens nyckel', () => {
    const key = climateKey({ temp: 21.5, minutes: 20, defrost: true, wheel: false });
    expect(kiaCommand(key)).toEqual({ action: 'climate', value: true, opts: { temp: 21.5, minutes: 20, defrost: true, wheel: false } });
  });

  it('visar Förvärm när fläkten står still', () => {
    const v = { id: '1', name: 'NIRO', model: 'NIRO', ev: true, soc: 13, range: 162, charging: false, plugged: null, chargeMin: null, fuel: null, locked: true, climate: false, climateTemp: 22, doorsOpen: false, battery12v: 83, odometer: 1, lat: 57.7, lon: 14.1, updated: Date.now() };
    const r = readKia(v, 10, new Date());
    expect(r.controls[0].key).toBe('kia:climate:on');
    expect(r.state).not.toMatch(/Klimat/);
  });
});

describe('alternativa vägar', () => {
  it('känner igen en väg som vänder tillbaka', async () => {
    const { backtracks, overlap } = await import('./resa');
    const line: [number, number][] = Array.from({ length: 50 }, (_, i) => [57.7 + i * 0.001, 14.1]);
    expect(backtracks(line)).toBe(false);
    expect(backtracks([...line, ...[...line].reverse()])).toBe(true);
    expect(overlap(line, line)).toBe(1);
    expect(overlap(line, line.map(([a, b]) => [a, b + 0.05] as [number, number]))).toBe(0);
  });
});
