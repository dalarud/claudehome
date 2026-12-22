import { describe, expect, it } from 'vitest';
import { efterSynk, fromSthlm, taBortNyckel, mergeCalendars, mergeFromPanel, nextDue, nextRing, parseCalendar, parseWhen, splitItems, sthlm, syncPhone, type ShopEntry, type Vack } from './hem-logik';

const T = (iso: string) => Date.parse(iso);

describe('tid i Stockholm', () => {
  it('räknar vintertid och sommartid', () => {
    expect(sthlm(T('2026-12-17T05:30:00Z')).time).toBe('06:30');
    expect(sthlm(T('2026-07-01T04:30:00Z')).time).toBe('06:30');
    expect(fromSthlm(2026, 12, 17, 6, 30)).toBe(T('2026-12-17T05:30:00Z'));
    expect(fromSthlm(2026, 7, 1, 6, 30)).toBe(T('2026-07-01T04:30:00Z'));
    expect(sthlm(T('2026-12-17T12:00:00Z')).wd).toBe(4);
  });
});

describe('kalender från Genvägar', () => {
  const now = T('2026-12-17T06:00:00Z');
  it('läser ISO, svenska datum och heldagar', () => {
    expect(parseWhen('2026-12-17T09:00:00+01:00')?.ms).toBe(T('2026-12-17T08:00:00Z'));
    expect(parseWhen('17 dec. 2026 09:00')?.ms).toBe(T('2026-12-17T08:00:00Z'));
    expect(parseWhen('18 december 2026 kl. 14.30')?.ms).toBe(T('2026-12-18T13:30:00Z'));
    expect(parseWhen('Dec 17, 2026 at 9:00 PM')?.ms).toBe(T('2026-12-17T20:00:00Z'));
    expect(parseWhen('17 dec. 2026 at 09:00')?.ms).toBe(T('2026-12-17T08:00:00Z'));
    const text = [
      '2026-12-17T09:00:00+01:00 | 2026-12-17T10:00:00+01:00 | Tandläkare | Hem',
      '2026-12-24 | 2026-12-25 | Julafton',
      '2026-12-19 00:00 | 2026-12-21 00:00 | Fjällen',
      '2025-01-01T09:00:00+01:00 | 2025-01-01T10:00:00+01:00 | Gammalt',
      'skräp',
    ].join('\n');
    const ev = parseCalendar(text, now);
    expect(ev).toContainEqual(expect.objectContaining({ date: '2026-12-17', time: '09:00', end: '10:00', title: 'Tandläkare', cal: 'Hem' }));
    expect(ev.filter((e) => e.title === 'Julafton').map((e) => e.date)).toEqual(['2026-12-24']);
    expect(ev.filter((e) => e.title === 'Fjällen').map((e) => e.date)).toEqual(['2026-12-19', '2026-12-20']);
    expect(ev.some((e) => e.title === 'Gammalt')).toBe(false);
  });
  it('visar samma händelse en gång', () => {
    const e = { date: '2026-12-17', time: '09:00', title: 'Möte' };
    const m = mergeCalendars([{ person: 'a', events: [e] }, { person: 'b', events: [{ ...e, title: 'möte' }] }]);
    expect(m).toHaveLength(1);
    expect(m[0].people).toEqual(['a', 'b']);
  });
});

describe('inköpslistan', () => {
  let n = 0;
  const id = () => `n${++n}`;
  const item = (name: string, done = false, i = name): ShopEntry => ({ id: i, name, done, at: 0 });

  it('delar upp rader och tar bort dubbletter', () => {
    expect(splitItems('mjölk\n• Ägg, mjölk\n\n')).toEqual(['mjölk', 'Ägg']);
  });

  it('behåller det telefonen lagt till när panelen sparar', () => {
    const server = [item('Mjölk'), item('Ägg'), item('Bröd')];
    const panel = [{ id: 'Mjölk', name: 'Mjölk', done: true }];
    const out = mergeFromPanel(server, panel, ['Mjölk', 'Ägg'], 1);
    expect(out.map((x) => [x.name, x.done])).toEqual([['Mjölk', true], ['Bröd', false]]);
  });

  it('synkar åt båda hållen med en telefon', () => {
    const server = [item('Mjölk'), item('Ägg')];
    // Första gången: telefonen har Bröd, panelen har mjölk och ägg.
    const a = syncPhone(server, ['Bröd'], [], 1, 'Erik', id);
    expect(a.add).toEqual(['Mjölk', 'Ägg']);
    expect(a.list.map((x) => x.name)).toEqual(['Mjölk', 'Ägg', 'Bröd']);
    // Telefonen bockade av Mjölk; panelen bockade av Ägg.
    const list = a.list.map((x) => (x.name === 'Ägg' ? { ...x, done: true } : x));
    const b = syncPhone(list, ['Ägg', 'Bröd'], a.seen, 2, 'Erik', id);
    expect(b.list.find((x) => x.name === 'Mjölk')?.done).toBe(true);
    expect(b.complete).toEqual(['Ägg']);
    expect(b.add).toEqual([]);
    // En ny sak med samma namn som en avbockad öppnas igen.
    const c = syncPhone(b.list, ['Bröd', 'Mjölk'], ['bröd'], 3, 'Erik', id);
    expect(c.list.find((x) => x.name === 'Mjölk')?.done).toBe(false);
  });
});

describe('väckarklockan', () => {
  const base: Vack = { id: 'v', time: '06:30', days: [1, 2, 3, 4, 5], on: true, label: '', sound: { kind: 'ton', ton: 'mjuk' }, speaker: null, volume: 30, ramp: true, preheat: false };
  it('hittar nästa vardag', () => {
    // Torsdag 17 dec 05:00 svensk tid.
    expect(nextRing(base, T('2026-12-17T04:00:00Z'))).toBe(T('2026-12-17T05:30:00Z'));
    // Fredag efter väckningen → måndag.
    expect(nextRing(base, T('2026-12-18T06:00:00Z'))).toBe(T('2026-12-21T05:30:00Z'));
  });
  it('hoppar över, och ringer inte två gånger', () => {
    const now = T('2026-12-17T04:00:00Z');
    expect(nextRing({ ...base, skip: T('2026-12-17T05:30:00Z') }, now)).toBe(T('2026-12-18T05:30:00Z'));
    expect(nextRing({ ...base, fired: T('2026-12-17T05:30:00Z') }, T('2026-12-17T05:31:00Z'))).toBe(T('2026-12-18T05:30:00Z'));
    expect(nextRing({ ...base, on: false }, now)).toBeNull();
  });
  it('planerar snooze och volymsteg', () => {
    const now = T('2026-12-17T04:00:00Z');
    expect(nextDue([{ ...base, snooze: now + 60_000 }], now)).toBe(now + 60_000);
    expect(nextDue([base, { ...base, id: 'w', time: '05:15', days: [] }], now)).toBe(T('2026-12-17T04:15:00Z'));
  });
});

describe('ta bort i telefonen', () => {
  it('raden följer med och det som försvunnit räknas som borttaget', () => {
    const now = Date.UTC(2026, 11, 21, 12);
    const rad = '2026-12-22 10:00 | 2026-12-22 11:00 | Zoom möte | Kalender';
    expect(parseCalendar(rad, now)[0].rad).toBe(rad);
    expect(mergeCalendars([{ person: 'a', events: parseCalendar(rad, now) }])[0]).not.toHaveProperty('rad');
    const ko = [{ rad, date: '2026-12-22', time: '10:00', title: 'Zoom möte', at: now }, { rad: 'x', date: '2026-12-23', time: '', title: 'X', at: now }];
    const r = efterSynk(ko, [rad, 'annat'], now);
    expect(r.kvar.map((x) => x.title)).toEqual(['Zoom möte']);
    expect(r.klara.map((x) => x.title)).toEqual(['X']);
    expect(efterSynk(ko, [rad], now + 15 * 86400_000).kvar).toEqual([]);
    // Samma nyckel som genvägens Ersätt text [^A-Za-z0-9] → '' (inga punkter som blir nyckelvägar).
    expect(taBortNyckel('25 dec. 2026 00:00 | 25 dec. 2026 23:59 | Översyn PPM | erik.dalarud@gmail.com')).toBe('25dec2026000025dec20262359versynPPMerikdalarudgmailcom');
  });
});
