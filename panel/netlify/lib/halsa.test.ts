import { describe, expect, it } from 'vitest';
import { bedom, narText, nastaPush, pushTitel, type Indata } from './halsa';

const DAG = 24 * 3600_000;
const now = Date.parse('2026-12-20T12:00:00Z'); // 13:00 i Stockholm
const tom: Indata = { ps: null, st: null, defa: false, kia: false, spotify: false, resa: false, fel: {} };

describe('kopplingarnas hälsa', () => {
  it('tar bara med det som är inloggat', () => {
    expect(bedom(tom, now)).toEqual([]);
    expect(bedom({ ...tom, defa: true }, now).map((k) => [k.id, k.lage])).toEqual([['defa', 'ok']]);
  });

  it('PlayStation: ok långt innan, varnar tio dagar före, ute efteråt', () => {
    expect(bedom({ ...tom, ps: { refreshExp: now + 30 * DAG } }, now)[0].lage).toBe('ok');
    const snart = bedom({ ...tom, ps: { refreshExp: now + 7 * DAG + 6 * 3600_000 } }, now)[0];
    expect(snart.lage).toBe('snart');
    expect(snart.text).toMatch(/^PlayStation-inloggningen går ut om 7 dagar \(sön 27 dec\)\. Logga in igen med en ny npsso/);
    expect(bedom({ ...tom, ps: { refreshExp: now - 1 } }, now)[0].lage).toBe('ute');
  });

  it('SmartThings dygnsnyckel varnar bara de sista sex timmarna', () => {
    expect(bedom({ ...tom, st: { kind: 'pat', expires: now + 20 * 3600_000 } }, now)[0].lage).toBe('ok');
    const k = bedom({ ...tom, st: { kind: 'pat', expires: now + 3 * 3600_000 } }, now)[0];
    expect(k.lage).toBe('snart');
    expect(k.text).toMatch(/går ut i dag 16:00/);
    expect(bedom({ ...tom, st: { kind: 'oauth', expires: null } }, now)[0].lage).toBe('ok');
  });

  it('ett noterat fel går före utgångsdatumet', () => {
    const k = bedom({ ...tom, ps: { refreshExp: now + 30 * DAG }, fel: { ps: { text: 'Sony godtar inte PlayStation-inloggningen längre', sedan: now - 2 * 3600_000 } } }, now)[0];
    expect(k.lage).toBe('fel');
    expect(k.text).toBe('Sony godtar inte PlayStation-inloggningen längre. Logga in igen med en ny npsso under Kopplingar › PlayStation.');
  });

  it('Spotify som loggats ut av Spotify syns som fel fast nycklarna är borta', () => {
    const k = bedom({ ...tom, fel: { spotify: { text: 'Spotify-inloggningen har gått ut', sedan: now } } }, now);
    expect(k.map((x) => [x.id, x.lage])).toEqual([['spotify', 'fel']]);
  });

  it('push: 7 dagar, 2 dagar och ute, var för sig en gång; fel först efter en timme', () => {
    const steg = (till: number) => nastaPush(bedom({ ...tom, ps: { refreshExp: till } }, now)[0], now);
    expect(steg(now + 9 * DAG)).toBeNull();
    expect(steg(now + 6 * DAG)).toBe(`ps:7d:${now + 6 * DAG}`);
    expect(steg(now + DAG)).toBe(`ps:2d:${now + DAG}`);
    expect(steg(now - 5)).toBe(`ps:ute:${now - 5}`);
    const fel = (sedan: number) => nastaPush(bedom({ ...tom, defa: true, fel: { defa: { text: 'DEFA-inloggningen har gått ut', sedan } } }, now)[0], now);
    expect(fel(now - 10 * 60_000)).toBeNull();
    expect(fel(now - 2 * 3600_000)).toBe(`defa:fel:${now - 2 * 3600_000}`);
    // SmartThings dygnsnyckel: ingen push i förväg, en när den gått ut.
    expect(nastaPush(bedom({ ...tom, st: { kind: 'pat', expires: now + 3600_000 } }, now)[0], now)).toBeNull();
    expect(nastaPush(bedom({ ...tom, st: { kind: 'pat', expires: now - 1 } }, now)[0], now)).toBe(`st:ute:${now - 1}`);
  });

  it('rubriker och tider på svenska', () => {
    expect(narText(now + DAG, now)).toBe('i morgon 13:00');
    const k = bedom({ ...tom, ps: { refreshExp: now + 2 * DAG } }, now)[0];
    expect(pushTitel(k, now)).toBe('PlayStation: inloggningen går ut om 2 dagar (tis 22 dec)');
  });
});
