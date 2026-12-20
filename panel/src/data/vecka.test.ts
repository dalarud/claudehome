import { describe, expect, it } from 'vitest';
import { dagsForVeckan, veckoFakta, veckoNyckel } from './vecka';

describe('veckans sammanfattning', () => {
  it('räknar ISO-veckor och väntar till söndag kväll', () => {
    expect(veckoNyckel(new Date(2026, 11, 20))).toBe('2026-v51'); // söndag
    expect(veckoNyckel(new Date(2026, 11, 21))).toBe('2026-v52'); // måndag
    expect(veckoNyckel(new Date(2027, 0, 1))).toBe('2026-v53');
    expect(dagsForVeckan(new Date(2026, 11, 20, 18, 59), undefined)).toBe(false);
    expect(dagsForVeckan(new Date(2026, 11, 20, 19, 0), undefined)).toBe(true);
    expect(dagsForVeckan(new Date(2026, 11, 20, 21, 0), '2026-v51')).toBe(false);
    expect(dagsForVeckan(new Date(2026, 11, 19, 20, 0), undefined)).toBe(false);
  });

  it('bygger fakta bara av veckans rader', () => {
    const now = new Date(2026, 11, 20, 19, 0);
    const d = (dagar: number) => now.getTime() - dagar * 86_400_000;
    const f = veckoFakta({
      now,
      journal: [
        { at: d(10), text: 'Gammal rad.', who: 'Rutin · Tvätten' },
        { at: d(1), text: 'Panelen sa: ”Dags att hänga tvätten”.', who: 'Rutin · Tvätten' },
        { at: d(2), text: 'Panelen sa: ”Dags att hänga tvätten”.', who: 'Rutin · Tvätten' },
        { at: d(3), text: 'Alva fick 30 min mer i dag.', who: 'PlayStation · Panelen' },
        { at: d(3), text: 'Timern startade.', who: 'Claude · efter ert ja', undone: true },
      ],
      dailySaved: { '2026-12-19': 4.2, '2026-12-18': 3.1, '2026-12-01': 50 },
      starts: [{ enhet: 'Tvättmaskinen', t: d(1) }, { enhet: 'Tvättmaskinen', t: d(4) }, { enhet: 'Disken', t: d(20) }],
      kopplingar: ['PlayStation: inloggningen går ut om 7 dagar'],
      styr: false,
    });
    const t = f.rader.join('\n');
    expect(t).toMatch(/4 rader/);
    expect(t).toMatch(/Rutiner körde 2 gånger: Tvätten 2 gånger/);
    expect(t).toMatch(/30 min mer/);
    expect(t).toMatch(/ångrade en gång/);
    expect(t).toMatch(/Tvättmaskinen 2 gånger/);
    expect(t).not.toMatch(/Disken/);
    expect(t).toMatch(/ungefär 7 kr på 2 dagar.*skuggläge|skuggläge.*ungefär 7 kr/);
    expect(f.enkel).toMatch(/^Veckan i huset: 4 rader/);
    expect(f.enkel).toMatch(/Att göra: PlayStation/);
  });
});
