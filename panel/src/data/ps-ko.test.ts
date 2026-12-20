// Kön för speltiden i panelen: snabba tryck, ändringar på väg, fel och Ångra.
import { describe, expect, it } from 'vitest';
import { kvarNu, kvarText, psNext, type PsChild, type PsLogg } from './ps';
import { PsKo, withLimit } from './ps-ko';

const kid = (over: Partial<PsChild> = {}): PsChild => ({
  memberId: 'm1', accountId: 'a1', namn: 'hjalmarud', online: true, spelar: null,
  gransMin: 60, idag: false, anvMin: 30, kvarMin: 30, anvSek: 1800, kvarSek: 1800, ...over,
});

/** Låtsas-server som minns gränsen och svarar som /ps/tid. */
function fake(opts: { fail?: boolean; delay?: boolean; rundar?: boolean } = {}) {
  const st = { grans: 60, calls: [] as (number | null | string)[], waiting: [] as (() => void)[] };
  const entry = (text: string, fore: number): PsLogg => ({ id: 'x', at: 0, text, vem: 'T', memberId: 'm1', accountId: 'a1', fore, efter: st.grans, angra: fore });
  const svar = async (fore: number, ok = true) => {
    if (opts.delay) await new Promise<void>((r) => st.waiting.push(r));
    return { ok, entry: entry(`från ${fore} till ${st.grans}`, fore), barn: withLimit(kid({ online: false }), st.grans), steg: opts.rundar ? 15 : 1 };
  };
  const api = {
    change: async (_c: PsChild, min: number) => {
      st.calls.push(min);
      if (opts.fail) throw new Error('Ingen kontakt med Sony.');
      const fore = st.grans;
      st.grans = opts.rundar ? Math.round((fore + min) / 15) * 15 : fore + min;
      return svar(fore);
    },
    restore: async (_m: string, _a: string, satt: number | null) => {
      st.calls.push(`ångra ${satt}`);
      const fore = st.grans;
      st.grans = satt ?? 60;
      return svar(fore);
    },
  };
  return { api, st };
}

/** Timers som testet styr själv. */
function clock() {
  const list = new Map<number, () => void>();
  let id = 0;
  return {
    t: { set: (f: () => void) => (list.set(++id, f), id), clear: (h: unknown) => void list.delete(h as number) },
    run: async () => {
      const fs = [...list.values()];
      list.clear();
      await Promise.all(fs.map((f) => f()));
      for (let i = 0; i < 5; i++) await Promise.resolve();
    },
    size: () => list.size,
  };
}

function setup(opts: Parameters<typeof fake>[0] = {}) {
  const f = fake(opts);
  const c = clock();
  let changes = 0;
  const ko = new PsKo(f.api, () => changes++, () => 'Test', 900, c.t);
  ko.apply([kid(), kid({ memberId: 'm2', accountId: 'a2', namn: 'harrudi' })], Date.now());
  return { ko, ...f, c, changes: () => changes };
}

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe('speltid i panelen', () => {
  it('tre snabba tryck blir en ändring, och syns direkt', async () => {
    const { ko, st, c } = setup();
    ko.tap('m1', 5);
    ko.tap('m1', 5);
    ko.tap('m1', 15);
    expect(ko.kids[0].gransMin).toBe(85);
    expect(ko.kids[0].kvarSek).toBe(85 * 60 - 1800);
    expect(ko.pending('m1')).toBe(true);
    expect(st.calls).toEqual([]);
    await c.run();
    expect(st.calls).toEqual([25]);
    expect(ko.kids[0].gransMin).toBe(85);
    expect(ko.pending()).toBe(false);
    expect(ko.last?.text).toBe('från 60 till 85');
  });

  it('plus och minus tar ut varandra: ingenting skickas', async () => {
    const { ko, st, c } = setup();
    ko.tap('m1', 5);
    ko.tap('m1', -5);
    expect(ko.kids[0].gransMin).toBe(60);
    await c.run();
    expect(st.calls).toEqual([]);
    expect(ko.pending()).toBe(false);
  });

  it('barnen hålls isär', async () => {
    const { ko, st, c } = setup();
    ko.tap('m1', 15);
    ko.tap('m2', -5);
    expect(ko.kids.map((k) => k.gransMin)).toEqual([75, 55]);
    await c.run();
    expect(st.calls.sort()).toEqual([-5, 15]);
  });

  it('tryck medan en ändring är på väg skickas efteråt, och syns hela tiden', async () => {
    const { ko, st, c } = setup({ delay: true });
    ko.tap('m1', 15);
    const first = c.run();
    await settle();
    expect(st.calls).toEqual([15]);
    ko.tap('m1', 5);
    expect(ko.kids[0].gransMin).toBe(80);
    // Timern skickar inte medan den första är på väg.
    await c.run();
    expect(st.calls).toEqual([15]);
    st.waiting.shift()!();
    await settle();
    // Svaret (75) får det som väntar (+5) ovanpå, och det skickas direkt.
    expect(ko.kids[0].gransMin).toBe(80);
    expect(st.calls).toEqual([15, 5]);
    st.waiting.shift()!();
    await first;
    await settle();
    expect(ko.kids[0].gransMin).toBe(80);
    expect(ko.pending()).toBe(false);
  });

  it('ett färskt läge från Sony skriver inte över ett tryck som väntar', async () => {
    const { ko, c } = setup();
    ko.tap('m1', 30);
    ko.apply([kid({ anvSek: 2000, anvMin: 33, spelar: { titel: 'Fortnite', plattform: 'PS5' } }), kid({ memberId: 'm2', accountId: 'a2' })], Date.now());
    expect(ko.kids[0].gransMin).toBe(90);
    expect(ko.kids[0].kvarSek).toBe(90 * 60 - 2000);
    expect(ko.kids[0].spelar?.titel).toBe('Fortnite');
    await c.run();
  });

  it('fel: meddelande, och panelen ska hämta färskt', async () => {
    const { ko, c } = setup({ fail: true });
    ko.tap('m1', 15);
    await c.run();
    expect(ko.msg).toBe('Ingen kontakt med Sony.');
    expect(ko.failed).toBe(true);
    expect(ko.pending()).toBe(false);
  });

  it('Ångra sätter tillbaka det som var före', async () => {
    const { ko, st, c } = setup();
    ko.tap('m1', 15);
    await c.run();
    await ko.undo();
    expect(st.calls).toEqual([15, 'ångra 60']);
    expect(ko.kids[0].gransMin).toBe(60);
    expect(ko.last).toBeNull();
  });

  it('Ångra väntar inte bort ett tryck som är på väg', async () => {
    const { ko, st, c } = setup();
    ko.tap('m1', 15);
    await c.run();
    ko.tap('m1', 5);
    await ko.undo();
    expect(st.calls).toEqual([15]);
    await c.run();
    expect(st.calls).toEqual([15, 5]);
  });

  it('räknar i kvartar när servern säger att Sony avrundar', async () => {
    const { ko, c } = setup({ rundar: true });
    ko.tap('m1', 20);
    await c.run();
    expect(ko.steg).toBe(15);
    expect(ko.kids[0].gransMin).toBe(75);
    ko.tap('m1', 5);
    expect(ko.kids[0].gransMin).toBe(75);
    await c.run();
  });

  it('flushAll skickar det som väntar när vyn stängs', async () => {
    const { ko, st, c } = setup();
    ko.tap('m1', 5);
    await ko.flushAll();
    expect(st.calls).toEqual([5]);
    expect(c.size()).toBe(0);
  });

  it('trycker man på ett barn med fel händer inget', () => {
    const { ko } = setup();
    ko.apply([kid({ fel: 'Sony skickade ingen speltid.' })], Date.now());
    ko.tap('m1', 15);
    expect(ko.pending()).toBe(false);
  });
});

describe('exakt tid kvar', () => {
  const t0 = Date.parse('2026-12-20T15:00:00Z');

  it('står still när barnet inte spelar', () => {
    expect(kvarNu(kid({ kvarSek: 1234 }), t0 + 600_000, t0)).toBe(1234);
  });

  it('räknar ned från när Sony senast räknade, medan barnet spelar', () => {
    const c = kid({ kvarSek: 1800, spelar: { titel: 'FC 26', plattform: 'PS5' }, uppdaterad: t0 - 60_000 });
    expect(kvarNu(c, t0, t0)).toBe(1740);
    expect(kvarNu(c, t0 + 30_000, t0)).toBe(1710);
    expect(kvarNu(c, t0 + 3600_000 - 1, t0)).toBe(1800); // hämtningen är för gammal: ingen nedräkning
  });

  it('gammal siffra från Sony: räknar från hämtningen, inte från Sonys tid', () => {
    const c = kid({ kvarSek: 1800, spelar: { titel: 'FC 26', plattform: 'PS5' }, uppdaterad: t0 - 3600_000 });
    expect(kvarNu(c, t0 + 90_000, t0)).toBe(1710);
  });

  it('servern vet när barnet började spela: räknar därifrån när Sonys siffra är äldre', () => {
    const c = kid({ kvarSek: 1800, spelar: { titel: 'FC 26', plattform: 'PS5' }, uppdaterad: t0 - 3600_000, sedan: t0 - 300_000 });
    expect(kvarNu(c, t0, t0)).toBe(1500);
  });

  it('aldrig under noll, och obegränsat förblir obegränsat', () => {
    expect(kvarNu(kid({ kvarSek: 30, spelar: { titel: 'x', plattform: '' } }), t0 + 120_000, t0)).toBe(0);
    expect(kvarNu(kid({ kvarSek: null, kvarMin: null }), t0, t0)).toBeNull();
    expect(kvarNu({ kvarMin: 12, spelar: null }, t0, t0)).toBe(720); // äldre svar utan sekunder
  });

  it('text: minuter, sekunder under tio minuter eller medan barnet spelar', () => {
    expect(kvarText(47 * 60)).toBe('47 min');
    expect(kvarText(47 * 60 + 20)).toBe('47 min');
    expect(kvarText(47 * 60 + 20, true)).toBe('47 min 20 s');
    expect(kvarText(7 * 60 + 5)).toBe('7 min 05 s');
    expect(kvarText(7 * 60)).toBe('7 min 00 s');
    expect(kvarText(45)).toBe('45 s');
    expect(kvarText(3900)).toBe('1 h 5 min');
    expect(kvarText(3600)).toBe('1 h');
    expect(kvarText(3600, true)).toBe('1 h 0 min 00 s');
    expect(kvarText(-3)).toBe('0 s');
  });

  it('nästa gräns: minuter, minst fem, eller kvartar', () => {
    expect(psNext(60, 5)).toBe(65);
    expect(psNext(8, -5)).toBe(5);
    expect(psNext(null, 15)).toBe(15);
    expect(psNext(60, 20, 15)).toBe(75);
    expect(psNext(15, -15, 15)).toBe(15);
  });
});
