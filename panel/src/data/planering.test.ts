import { describe, expect, it } from 'vitest';
import { block, byggDagar, dagNamn, enkelPlan, krockar, ledigt, planFakta, planNyckel, spann, timmar, tolkaPlan, type PlanEvent } from './planering';

const nu = new Date(2026, 11, 21, 9, 0); // måndag 21/12
const ev = (date: string, time: string, title: string, vem: string[] = [], extra: Partial<PlanEvent> = {}): PlanEvent => ({ date, time, title, vem, fran: 'panel', ...extra });

describe('planeringen', () => {
  it('bygger fjorton dagar från i dag, heldagar först', () => {
    const d = byggDagar([ev('2026-12-22', '18:00', 'Träning'), ev('2026-12-22', '', 'Lov')], nu);
    expect(d).toHaveLength(14);
    expect(d[0].date).toBe('2026-12-21');
    expect(d[1].events.map((e) => e.title)).toEqual(['Lov', 'Träning']);
  });

  it('namnger dagarna', () => {
    expect(dagNamn('2026-12-21', nu)).toBe('i dag');
    expect(dagNamn('2026-12-22', nu, true)).toBe('I morgon');
    expect(dagNamn('2026-12-24', nu)).toBe('torsdag 24/12');
  });

  it('hittar krockar för samma person men inte för olika', () => {
    const [d] = byggDagar(
      [
        ev('2026-12-21', '17:00', 'Fotboll', ['Alma'], { end: '18:30' }),
        ev('2026-12-21', '18:00', 'Pianolektion', ['Alma']),
        ev('2026-12-21', '17:30', 'Simning', ['Sara']),
      ],
      nu,
      1,
    );
    const k = krockar(d);
    expect(k).toHaveLength(1);
    expect(k[0].vem).toEqual(['Alma']);
  });

  it('räknar inte två saker utan namn, eller samma sak från två kalendrar, som krock', () => {
    const [d] = byggDagar(
      [ev('2026-12-21', '08:15', 'Luciafirande i aulan'), ev('2026-12-21', '08:30', 'Lucia för Alma'), ev('2026-12-21', '10:00', 'Julavslutning', ['Erik']), ev('2026-12-21', '10:00', 'Julavslutning · Kyrkan')],
      nu,
      1,
    );
    expect(krockar(d)).toEqual([]);
  });

  it('räknar hela familjen som alla', () => {
    const [d] = byggDagar([ev('2026-12-21', '17:00', 'Julmiddag'), ev('2026-12-21', '17:30', 'Simning', ['Sara'])], nu, 1);
    expect(krockar(d)[0].vem).toEqual(['Sara']);
  });

  it('ger överblick, krockar och förberedelser utan Claude', () => {
    const dagar = byggDagar(
      [ev('2026-12-22', '17:00', 'Fotboll', ['Alma']), ev('2026-12-22', '17:30', 'Kalas', ['Alma']), ev('2026-12-23', '10:00', 'Lucia', ['Sara'], { notering: 'ta med lussebulle' })],
      nu,
    );
    const p = enkelPlan(dagar, nu);
    expect(p.overblick).toContain('3 saker');
    expect(p.punkter.map((x) => x.typ)).toEqual(['krock', 'forbered']);
    expect(p.punkter[1].text).toContain('lussebulle');
  });

  it('skriver fakta med vem, plats och kom ihåg', () => {
    const f = planFakta(byggDagar([ev('2026-12-21', '17:00', 'Fotboll', ['Alma'], { plats: 'Råslätt', notering: 'benskydd' })], nu, 2), nu, ['Alma', 'Erik']);
    expect(f).toContain('17:00 Fotboll [Alma] @ Råslätt (kom ihåg: benskydd)');
    expect(f).toContain('Familjen: Alma, Erik.');
    expect(f).toContain('ledigt');
  });

  it('tolkar Claudes plan och slänger det ogiltiga', () => {
    const p = tolkaPlan(
      'Här: {"overblick":"Lugn vecka.","punkter":[{"dag":"2026-12-22","typ":"handla","text":"Köp saffran.","handling":{"typ":"handla","saker":["saffran",""]}},{"typ":"konstig","text":"Ta det lugnt."},{"text":""},{"typ":"forbered","text":"Påminn Alma.","handling":{"typ":"handelse","datum":"2026-12-22","tid":"9:00","titel":"Packa väskan","vem":["Alma"]}}]}',
    );
    expect(p?.overblick).toBe('Lugn vecka.');
    expect(p?.punkter).toHaveLength(3);
    expect(p?.punkter[0].handling).toEqual({ typ: 'handla', saker: ['saffran'] });
    expect(p?.punkter[1].typ).toBe('tips');
    expect(p?.punkter[2].handling).toEqual({ typ: 'handelse', datum: '2026-12-22', tid: '09:00', titel: 'Packa väskan', vem: ['Alma'] });
    expect(tolkaPlan('inget json')).toBeNull();
  });

  it('ger samma nyckel för samma kalender', () => {
    const a = byggDagar([ev('2026-12-22', '17:00', 'Fotboll')], nu);
    const b = byggDagar([ev('2026-12-22', '17:00', 'Fotboll')], nu);
    const c = byggDagar([ev('2026-12-22', '17:30', 'Fotboll')], nu);
    expect(planNyckel(a)).toBe(planNyckel(b));
    expect(planNyckel(a)).not.toBe(planNyckel(c));
  });
});

describe('tidslinjen', () => {
  it('lägger överlappande block sida vid sida', () => {
    const b = block([ev('2026-12-21', '17:00', 'A', [], { end: '18:30' }), ev('2026-12-21', '18:00', 'B'), ev('2026-12-21', '20:00', 'C')]);
    expect(b.map((x) => [x.e.title, x.kol, x.antal])).toEqual([['A', 0, 2], ['B', 1, 2], ['C', 0, 1]]);
  });

  it('hittar ledig tid, för alla eller en person', () => {
    const [d] = byggDagar([ev('2026-12-21', '17:00', 'Fotboll', ['Alma'], { end: '18:30' }), ev('2026-12-21', '', 'Lov')], nu, 1);
    expect(ledigt(d).map(spann)).toEqual(['18:30–21']);
    expect(ledigt(d, 'Sara').map(spann)).toEqual(['16–21']);
    const [lor] = byggDagar([], new Date(2026, 11, 26), 1);
    expect(ledigt(lor).map(spann)).toEqual(['9–20']);
  });

  it('visar 7–21 och mer om något ligger utanför', () => {
    expect(timmar(byggDagar([ev('2026-12-21', '06:30', 'Flyg', [], { end: '22:15' })], nu, 1))).toEqual({ fran: 6, till: 23 });
    expect(timmar(byggDagar([], nu, 1))).toEqual({ fran: 7, till: 21 });
  });

  it('ger Claude den lediga tiden', () => {
    expect(planFakta(byggDagar([], nu, 1), nu, [])).toContain('2026-12-21 (i dag): 16–21');
  });
});
