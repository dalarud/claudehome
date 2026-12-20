import { describe, expect, it } from 'vitest';
import { cheapestWindow, prisFakta, prisRader, spotAt, windowText } from './fakta';
import { trimHistory } from './claude';

const day = (f: (h: number) => number) => Array.from({ length: 24 }, (_, h) => f(h));
const T = { vat: 1.25, extraOrePerKwh: 95 };

describe('faktalagret', () => {
  it('priset nu är timmens avrundade pris, samma som grafen', () => {
    const today = day((h) => 80.4 + h);
    expect(spotAt(today, 14)).toBe(94);
    const f = prisFakta(new Date(2026, 11, 20, 14, 59), today, null, T);
    expect(f.nu).toBe(94);
    expect(f.nuTotal).toBe(Math.round(94 * 1.25 + 95));
  });

  it('billigaste fönstret går över midnatt och är sammanhängande', () => {
    const today = day((h) => (h >= 22 ? 20 : 100));
    const tomorrow = day((h) => (h < 2 ? 10 : 100));
    const w = cheapestWindow(new Date(2026, 11, 20, 20, 0), today, tomorrow, 3)!;
    expect([w.day, w.start]).toEqual([0, 23]);
    expect(windowText(w, new Date(2026, 11, 20, 20, 0))).toBe('23–02 i kväll');
  });

  it('tidsgränser för start respekteras (tvätt inte på natten)', () => {
    const today = day((h) => (h < 6 ? 10 : h === 13 ? 50 : 100));
    const w = cheapestWindow(new Date(2026, 11, 20, 0, 0), today, null, 2, { earliest: 7, latest: 21 })!;
    expect(w.start).toBe(12);
  });

  it('raderna säger tydligt vad som gäller och när morgondagen saknas', () => {
    const today = day((h) => (h >= 17 && h < 20 ? 300 : 90));
    const now = new Date(2026, 11, 20, 18, 10);
    const rows = prisRader(prisFakta(now, today, null, T), today, null);
    expect(rows[0]).toMatch(/^ELPRIS NU \(kl\. 18–19\): 300 öre\/kWh/);
    expect(rows[0]).toContain('dyrt');
    expect(rows.join(' ')).toContain('inte publicerade än');
    expect(prisRader(prisFakta(now, null, null, T), null, null)[0]).toMatch(/inte hämtat/);
  });
});

describe('samtalshistoriken', () => {
  it('kortas alltid så att den börjar med en vanlig fråga', () => {
    const h = [
      { role: 'user' as const, content: 'fråga 1' },
      { role: 'assistant' as const, content: [{ type: 'tool_use' as const, id: 't', name: 'elpris', input: {} }] },
      { role: 'user' as const, content: [{ type: 'tool_result' as const, tool_use_id: 't', content: 'x' }] },
      { role: 'assistant' as const, content: 'svar 1' },
      { role: 'user' as const, content: 'fråga 2' },
      { role: 'assistant' as const, content: 'svar 2' },
    ];
    const t = trimHistory(h, 4);
    expect(t[0]).toEqual({ role: 'user', content: 'fråga 2' });
    expect(trimHistory(h, 10)).toHaveLength(6);
  });
});
