import { describe, expect, it } from 'vitest';
import { cheapestInWindow, describeRutin, forslag, inWindow, mallar, rutinFromInput, tidsNyckel, villkorOk, type EnhetLage, type Rutin } from './rutiner';

const enheter = [
  { id: 'w', name: 'Tvättmaskinen' },
  { id: 't', name: 'Torktumlaren' },
  { id: 'l', name: 'Elbilsladdaren' },
];
const find = (q: string) => enheter.find((e) => e.name.toLowerCase().startsWith(q.toLowerCase().slice(0, 5)));

describe('rutiner', () => {
  it('läser en rutin från Claude och beskriver den i klartext', () => {
    const r = rutinFromInput(
      {
        namn: 'Glöm inte tvätten',
        egna_ord: 'säg till om tvätten blir liggande',
        nar: { typ: 'klar', enhet: 'tvättmaskinen', efter_min: 30 },
        om: [{ typ: 'igang', enhet: 'torktumlaren', ja: false }],
        gor: [{ typ: 'saga', text: 'Dags att flytta tvätten.' }],
      },
      enheter,
      find,
    );
    expect(typeof r).toBe('object');
    expect(describeRutin(r as Rutin)).toBe('30 min efter att tvättmaskinen blivit klar, om torktumlaren inte går: säg ”Dags att flytta tvätten.”');
  });

  it('säger ifrån om enheten inte finns eller om någon vill röra larmet', () => {
    expect(rutinFromInput({ namn: 'x', nar: { typ: 'klar', enhet: 'diskmaskinen' }, gor: [{ typ: 'saga', text: 'hej' }] }, enheter, find)).toMatch(/Hittar ingen enhet/);
    expect(rutinFromInput({ namn: 'x', nar: { typ: 'klockan', tid: '22:00' }, gor: [{ typ: 'larm' }] }, enheter, find)).toMatch(/larm, lås eller värmen/);
    expect(rutinFromInput({ namn: 'x', nar: { typ: 'klockan', tid: '25:00' }, gor: [{ typ: 'saga', text: 'a' }] }, enheter, find)).toMatch(/TT:MM/);
    expect(rutinFromInput({ namn: 'x', nar: { typ: 'klockan', tid: '7' }, gor: [{ typ: 'saga', text: 'a' }] }, enheter, find)).toMatchObject({ nar: { tid: '07:00' } });
  });

  it('räknar tidsfönster över midnatt', () => {
    expect(inWindow(23 * 60, '22:00', '07:00')).toBe(true);
    expect(inWindow(3 * 60, '22:00', '07:00')).toBe(true);
    expect(inWindow(12 * 60, '22:00', '07:00')).toBe(false);
  });

  it('hittar nattens billigaste timme i dag och i morgon', () => {
    const today = Array.from({ length: 24 }, (_, h) => 100 + h);
    const tomorrow = Array.from({ length: 24 }, (_, h) => (h === 3 ? 20 : 90));
    const at18 = new Date(2026, 11, 16, 18, 0);
    expect(cheapestInWindow(at18, '22:00', '07:00', today, tomorrow)).toEqual({ day: 1, hour: 3, price: 20 });
    // Efter midnatt: i dag är det nya dygnet.
    const at1 = new Date(2026, 11, 17, 1, 0);
    expect(cheapestInWindow(at1, '22:00', '07:00', tomorrow, null)).toEqual({ day: 0, hour: 3, price: 20 });
    expect(tidsNyckel({ typ: 'billigast', fran: '22:00', till: '07:00' }, new Date(2026, 11, 17, 3, 0), tomorrow, null, null)).toBe('2026-12-17 3');
    expect(tidsNyckel({ typ: 'billigast', fran: '22:00', till: '07:00' }, new Date(2026, 11, 17, 2, 0), tomorrow, null, null)).toBeNull();
  });

  it('kör klockan-rutiner bara rätt dagar och pris-rutiner när gränsen passeras', () => {
    const wed = new Date(2026, 11, 16, 19, 2); // onsdag
    expect(tidsNyckel({ typ: 'klockan', tid: '19:00', dagar: [3] }, wed, null, null, null)).toBe('2026-12-16 19:00');
    expect(tidsNyckel({ typ: 'klockan', tid: '19:00', dagar: [4] }, wed, null, null, null)).toBeNull();
    const prices = Array(24).fill(150);
    prices[17] = 250;
    const at17 = new Date(2026, 11, 16, 17, 0);
    expect(tidsNyckel({ typ: 'pris_over', ore: 200 }, at17, prices, null, 150)).toBe('2026-12-16 17');
    expect(tidsNyckel({ typ: 'pris_over', ore: 200 }, at17, prices, null, 230)).toBeNull();
  });

  it('kontrollerar villkor mot läget', () => {
    const lage = { now: new Date(2026, 11, 16, 23, 30), priceNow: 80, running: (e: string) => (e === 'Torktumlaren' ? false : null) };
    expect(villkorOk({ typ: 'igang', enhet: 'Torktumlaren', ja: false }, lage)).toBe(true);
    expect(villkorOk({ typ: 'igang', enhet: 'Okänd', ja: false }, lage)).toBe(false);
    expect(villkorOk({ typ: 'pris_under', ore: 100 }, lage)).toBe(true);
    expect(villkorOk({ typ: 'tid_mellan', fran: '22:00', till: '06:00' }, lage)).toBe(true);
  });

  it('föreslår att ladda i natt när laddaren laddar dyrt, med siffrorna', () => {
    const today = Array(24).fill(150);
    const tomorrow = Array(24).fill(120);
    tomorrow[3] = 40;
    const ladd: EnhetLage = { id: 'l', name: 'Elbilsladdaren', kind: 'laddare', running: true, knappar: ['Stoppa', '10 A'], kw: 7.2 };
    const f = forslag({ now: new Date(2026, 11, 16, 18, 10), today, tomorrow, enheter: [ladd], rutiner: [] });
    const l = f.find((x) => x.id === 'ladda-billigt')!;
    expect(l.sag).toContain('150 öre');
    expect(l.sag).toContain('03:00 för 40 öre');
    expect(l.sag).toContain('7,9 kr billigare per timme');
    expect(l.direkt).toEqual({ typ: 'knapp', enhet: 'Elbilsladdaren', knapp: 'Stoppa' });
    expect(l.rutin?.nar).toEqual({ typ: 'billigast', fran: '22:00', till: '07:00' });
  });

  it('föreslår inget som redan finns som rutin', () => {
    const tv: EnhetLage = { id: 't', name: 'Samsung The Frame', kind: 'tv', running: true, knappar: ['Stäng av'] };
    const now = new Date(2026, 11, 16, 23, 40);
    expect(forslag({ now, today: null, tomorrow: null, enheter: [tv], rutiner: [] }).map((f) => f.id)).toEqual(['tv-natt']);
    const m = mallar([tv]).find((x) => x.namn === 'Tv:n av på natten')!;
    const r: Rutin = { ...m, id: 'r', pa: true, skapad: 0, antal: 0 };
    expect(forslag({ now, today: null, tomorrow: null, enheter: [tv], rutiner: [r] })).toEqual([]);
  });

  it('förstår familjen: kommer hem, går hemifrån, hemma och kyla', () => {
    const r = rutinFromInput(
      { namn: 'Välkommen', nar: { typ: 'kommer_hem', vem: 'erik' }, om: [{ typ: 'hemma', vem: 'Anna', ja: false }, { typ: 'ute_under', grader: -5 }], gor: [{ typ: 'saga', text: 'Hej!' }] },
      enheter,
      find,
      ['Erik', 'Anna'],
    );
    expect(describeRutin(r as Rutin)).toBe('När Erik kommer hem, om Anna inte är hemma och det är under -5° ute: säg ”Hej!”');
    expect(rutinFromInput({ namn: 'x', nar: { typ: 'kommer_hem', vem: 'Olle' }, gor: [{ typ: 'saga', text: 'a' }] }, enheter, find, ['Erik'])).toMatch(/Okänd person/);
    expect(rutinFromInput({ namn: 'x', nar: { typ: 'gar_hemifran', vem: 'alla' }, gor: [{ typ: 'saga', text: 'a' }] }, enheter, find, ['Erik'])).toMatchObject({ nar: { vem: 'alla' } });

    const hemma: Record<string, boolean | null> = { Erik: true, Anna: false };
    const l = { now: new Date(2026, 11, 16, 8), priceNow: 50, running: () => null, hemma: (v: string) => hemma[v] ?? null, personer: ['Erik', 'Anna'], ute: -7 };
    expect(villkorOk({ typ: 'hemma', vem: 'Anna', ja: false }, l)).toBe(true);
    expect(villkorOk({ typ: 'hemma', vem: 'någon', ja: true }, l)).toBe(true);
    expect(villkorOk({ typ: 'hemma', vem: 'ingen', ja: true }, l)).toBe(false);
    expect(villkorOk({ typ: 'ute_under', grader: -5 }, l)).toBe(true);
    expect(villkorOk({ typ: 'ute_under', grader: -10 }, l)).toBe(false);
  });

  it('föreslår förvärmning när det är kallt och tv:n av när alla gått', () => {
    const e: EnhetLage[] = [
      { id: 'b', name: 'Bilen', kind: 'bil', running: false, knappar: ['Förvärm', 'Fråga bilen nu'], soc: 71, hemma: true },
      { id: 'tv', name: 'The Frame', kind: 'tv', running: true, knappar: ['Stäng av'] },
    ];
    const f = forslag({ now: new Date(2026, 11, 16, 9), today: null, tomorrow: null, enheter: e, rutiner: [], personer: [{ name: 'Erik', where: 'borta' }, { name: 'Anna', where: 'borta' }], ute: -6 });
    expect(f.find((x) => x.id === 'forvarm-bilen')?.sag).toBe('Det är -6° ute. Bilen kan förvärmas från panelen och har 71 % i batteriet.');
    expect(f.find((x) => x.id === 'tv-alla-borta')?.sag).toBe('Erik och Anna är borta, men The Frame står på.');
    expect(mallar(e).map((m) => m.namn)).toEqual(expect.arrayContaining(['Varm bil på morgonen', 'Tv:n av när alla gått', 'Välkommen hem']));
  });
});
