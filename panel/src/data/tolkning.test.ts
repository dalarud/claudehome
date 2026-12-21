import { describe, expect, it } from 'vitest';
import { behoverTolkning, medTolkning } from './kok';
import { tolkaTolkning, tolkaUppgift } from './claude';
import type { Skickat } from '../../netlify/lib/recept';

const sida = (text: string): Skickat => ({ id: 's1', at: Date.now(), fran: 'Erik', typ: 'sida', titel: 'Kladdkaka', url: 'https://x.se/kladdkaka', sida: { text } }) as Skickat;

describe('Tolkningen av det som delats', () => {
  it('ett recept som inte liknade ett lämnas till receptläsningen', () => {
    expect(tolkaTolkning('{"typ":"recept"}')).toEqual({ typ: 'recept' });
    const x = sida('Publicerad 3 december. '.repeat(10));
    const { sak, put } = medTolkning(x, { typ: 'recept' });
    expect(put).toEqual({ tolkad: true, arRecept: true });
    expect(sak).toMatchObject({ typ: 'sida', arRecept: true, tolkad: true });
    expect(sak.kalender).toBeUndefined();
  });

  it('alla foton läses av Claude, och prompten ber om alla datum, också passerade', () => {
    const bild = { id: 'b1', at: Date.now(), fran: 'Erik', typ: 'bild', titel: 'Foto', bild: { id: 'abc', typ: 'image/png', storlek: 1 } } as Skickat;
    expect(behoverTolkning(bild)).toBe(true);
    expect(tolkaUppgift(new Date(2026, 11, 21))).toMatch(/också de som redan har varit/);
    expect(tolkaUppgift(new Date(2026, 11, 21))).toMatch(/"typ": "recept"/);
  });
});
