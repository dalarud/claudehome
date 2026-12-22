import { describe, expect, it } from 'vitest';
import { hamtatUt, hkKop, hkStatus, hkTak, lmPaminnelse, lmStatus, matcha, medAvlasning, skillnad, tolkaLmBild, type Hogkostnad, type Lakemedel } from './lakemedel';

const lm = (x: Partial<Lakemedel> = {}): Lakemedel => ({ id: 'a', person: 'sofia', namn: 'Sertralin', dos: 1, perUttag: 30, senastUttag: '2026-12-01', uttagKvar: 3, ...x });

describe('lmStatus', () => {
  it('räknar ut sista dagen ur dos och förpackning', () => {
    const s = lmStatus(lm(), '2026-12-10');
    expect(s.slut).toBe('2026-12-30');
    expect(s.dagarKvar).toBe(20);
    expect(s.varna).toBe(false);
    expect(s.rad).toBe('Räcker till ons 30/12 (20 dagar)');
  });
  it('förvarnar fem dagar innan: hämta ut när uttag finns', () => {
    expect(lmStatus(lm(), '2026-12-24').varna).toBe(false);
    const s = lmStatus(lm(), '2026-12-25');
    expect(s).toMatchObject({ atgard: 'hamta', varna: true, dagarKvar: 5 });
    expect(s.rad).toBe('Hämta ut senast ons 30/12');
  });
  it('två om dagen räcker halva tiden', () => {
    expect(lmStatus(lm({ dos: 2 }), '2026-12-01').slut).toBe('2026-12-15');
  });
  it('inga uttag kvar: förnya fem dagar innan det tar slut', () => {
    expect(lmStatus(lm({ uttagKvar: 0 }), '2026-12-10').varna).toBe(false);
    const s = lmStatus(lm({ uttagKvar: 0 }), '2026-12-25');
    expect(s).toMatchObject({ atgard: 'fornya', varna: true, varfor: 'sista uttaget är gjort' });
    expect(s.rad).toBe('Förnya receptet senast fre 25/12');
  });
  it('receptet som går ut snart ska förnyas', () => {
    const s = lmStatus(lm({ giltigtTill: '2026-12-14' }), '2026-12-10');
    expect(s).toMatchObject({ atgard: 'fornya', varna: true });
    expect(s.varfor).toContain('gäller bara till');
  });
  it('slut sedan länge', () => {
    expect(lmStatus(lm(), '2027-01-02').rad).toBe('Tog slut ons 30/12. Hämta ut nu');
  });
});

describe('uttag och högkostnadsskydd', () => {
  it('hämtat ut: ny förpackning, ett uttag mindre', () => {
    expect(hamtatUt(lm(), '2026-12-28')).toMatchObject({ senastUttag: '2026-12-28', uttagKvar: 2 });
    expect(hamtatUt(lm({ uttagKvar: null }), '2026-12-28').uttagKvar).toBeNull();
  });
  it('taket beror på när perioden började', () => {
    expect(hkTak('2025-08-01')).toBe(3800);
    expect(hkTak('2025-03-01')).toBe(2950);
  });
  it('visar vad som är kvar till frikort', () => {
    const h: Hogkostnad = { id: 'b', namn: 'Barnen', personer: ['harry', 'hjalmar'], start: '2026-03-10', betalt: 1200 };
    const s = hkStatus(h, '2026-12-22');
    expect(s).toMatchObject({ tak: 3800, kvar: 2600, slut: '2027-03-09', frikort: false, gammal: false });
    expect(hkStatus({ ...h, betalt: 4000 }, '2026-12-22').frikort).toBe(true);
    expect(hkStatus(h, '2027-03-10').gammal).toBe(true);
  });
  it('ett köp läggs i rätt skydd och startar ny period när den gamla är slut', () => {
    const l: Hogkostnad[] = [{ id: 'b', namn: 'Barnen', personer: ['harry'], start: '2026-03-10', betalt: 100 }, { id: 's', namn: 'Sofia', personer: ['sofia'], start: '2025-01-01', betalt: 900 }];
    const ny = hkKop(l, 'harry', 150, '2026-12-22');
    expect(ny[0].betalt).toBe(250);
    expect(hkKop(l, 'sofia', 200, '2026-12-22')[1]).toMatchObject({ start: '2026-12-22', betalt: 200 });
  });
});

describe('skärmbilden', () => {
  it('tolkar Claudes svar och hoppar över det som saknas', () => {
    const r = tolkaLmBild('Här: {"lakemedel":[{"person":"Sofia","namn":"Sertralin","styrka":"50 mg","uttagKvar":"2","giltigtTill":"2027-05-01","dos":null},{"namn":""}],"hogkostnad":{"person":"Sofia","betalt":"1 234 kr","start":"2026-02-01"}}');
    expect(r?.lakemedel).toEqual([{ person: 'Sofia', namn: 'Sertralin', styrka: '50 mg', uttagKvar: 2, giltigtTill: '2027-05-01' }]);
    expect(r?.hogkostnad).toEqual([{ person: 'Sofia', start: '2026-02-01', betalt: 1234 }]);
    expect(tolkaLmBild('inget')).toBeNull();
  });
  it('matchar och visar vad som ändras', () => {
    const l = lm();
    expect(matcha([l], { person: 'Sofia', namn: 'sertralin' }, 'sofia')).toBe(l);
    expect(matcha([l], { person: 'Sofia', namn: 'Melatonin' }, 'sofia')).toBeUndefined();
    const ny = medAvlasning(l, { person: '', namn: 'Sertralin', uttagKvar: 2, senastUttag: '2026-11-01' });
    expect(ny.senastUttag).toBe('2026-12-01');
    expect(skillnad(l, ny)).toBe('uttag kvar 3 → 2');
  });
  it('påminnelsen nämner bara det som behöver göras', () => {
    const namn = (id: string) => ({ sofia: 'Sofia', harry: 'Harry' })[id] ?? id;
    const r = lmPaminnelse([lm(), lm({ id: 'b', person: 'harry', namn: 'Melatonin', uttagKvar: 0 })], namn, '2026-12-26');
    expect(r).toEqual(['Harrys Melatonin: förnya receptet senast lör 26/12 (sista uttaget är gjort)', 'Sofias Sertralin: hämta ut senast ons 30/12 (3 uttag kvar)']);
  });
});

describe('högkostnadsskyddet som apoteket visar det', () => {
  it('räknar fram start och betalt ur kvar till frikort och periodens sista dag', async () => {
    const { tolkaLmBild, hkUrAvlast, hkSlut } = await import('./lakemedel');
    const r = tolkaLmBild('{"lakemedel":[],"hogkostnad":[{"person":"Sofia","kvar":"3 648,73 kr","slut":"2027-12-07"}]}');
    expect(r?.hogkostnad).toEqual([{ person: 'Sofia', kvar: 3648.73, slut: '2027-12-07' }]);
    const h = hkUrAvlast(r!.hogkostnad![0]);
    expect(h).toEqual({ start: '2026-12-08', betalt: 151.27 });
    expect(hkSlut(h.start!)).toBe('2027-12-07');
  });
});

describe('kvar hemma och saldo', () => {
  it('räknar kvar ur senaste uttaget', async () => {
    const { kvarHemma, lmStatus } = await import('./lakemedel');
    const l = { id: 'x', person: 'p', namn: 'Intuniv', dos: 1, perUttag: 28, senastUttag: '2026-12-10', uttagKvar: 3 };
    expect(kvarHemma(l, '2026-12-22')).toBe(16);
    expect(lmStatus(l, '2026-12-22').slut).toBe('2027-01-06');
  });
  it('ett uttag innan förpackningen är slut läggs på det som finns kvar', async () => {
    const { hamtatUt, kvarHemma, lmStatus } = await import('./lakemedel');
    const l = { id: 'x', person: 'p', namn: 'Intuniv', dos: 1, perUttag: 28, senastUttag: '2026-12-10', uttagKvar: 3 };
    const ny = hamtatUt(l, '2026-12-22');
    expect(ny).toMatchObject({ senastUttag: '2026-12-22', saldo: 44, uttagKvar: 2 });
    expect(kvarHemma(ny, '2026-12-22')).toBe(44);
    // 16 kvar + 28 nya = 44 dagar: sista dagen 3/2.
    expect(lmStatus(ny, '2026-12-22').slut).toBe('2027-02-03');
    // Ett uttag när den förra är slut ger bara den nya förpackningen.
    expect(hamtatUt(l, '2027-01-20').saldo).toBe(28);
  });
  it('antalet hemma justerar saldot men behåller ett känt uttag', async () => {
    const { medHemma, kvarHemma, lmStatus } = await import('./lakemedel');
    const l = { id: 'x', person: 'p', namn: 'Intuniv', dos: 1, perUttag: 28, senastUttag: '2026-12-10', uttagKvar: 3 };
    const a = medHemma(l, 10, '2026-12-22');
    expect(a).toMatchObject({ senastUttag: '2026-12-10', saldo: 22 });
    expect(kvarHemma(a, '2026-12-22')).toBe(10);
    expect(lmStatus(a, '2026-12-22').slut).toBe('2026-12-31');
    // Okänt uttag: räknas från i dag, även när det finns mer än en förpackning hemma.
    const b = medHemma({ ...l, senastUttag: '2026-12-22', uttagOkant: true }, 40, '2026-12-22');
    expect(b).toMatchObject({ senastUttag: '2026-12-22', saldo: 40, uttagOkant: true });
    expect(lmStatus(b, '2026-12-22').slut).toBe('2027-01-30');
  });
  it('ett nyare uttag på sidan läggs på saldot', async () => {
    const { medAvlasning } = await import('./lakemedel');
    const l = { id: 'x', person: 'p', namn: 'Intuniv', dos: 1, perUttag: 28, senastUttag: '2026-12-10', uttagKvar: 3 };
    expect(medAvlasning(l, { person: 'p', namn: 'Intuniv', senastUttag: '2026-12-20', uttagKvar: 2 })).toMatchObject({ senastUttag: '2026-12-20', saldo: 46, uttagKvar: 2 });
  });
});
