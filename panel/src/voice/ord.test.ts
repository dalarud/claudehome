import { describe, expect, it } from 'vitest';
import { arClaude, jaNej, vackning } from './ord';

describe('väckningsordet', () => {
  it('hör Claude på många sätt', () => {
    for (const w of ['Claude', 'Klaude', 'Clarde', 'klod', 'Klåd', 'Cloud', 'Claudio']) expect(arClaude(w), w).toBe(true);
    for (const w of ['Klara', 'kloka', 'klocka', 'clown', 'kladd']) expect(arClaude(w), w).toBe(false);
  });

  it('tar ut kommandot efter "hej Claude"', () => {
    expect(vackning('Hej Claude, ge barnen 30 minuter till och stäng sedan av tv:n när det är slut.')).toEqual({ vaken: true, resten: 'ge barnen 30 minuter till och stäng sedan av tv:n när det är slut.' });
    expect(vackning(' Hej, Clarde!')).toEqual({ vaken: true, resten: '' });
    expect(vackning('Hej Klaude! Starta tvättmaskinen.')).toEqual({ vaken: true, resten: 'Starta tvättmaskinen.' });
    expect(vackning('Claude, vad kostar elen?')).toEqual({ vaken: true, resten: 'vad kostar elen?' });
  });

  it('väcks inte av vanligt prat', () => {
    expect(vackning('Vi ska äta middag snart, kan du duka bordet?').vaken).toBe(false);
    expect(vackning('Jag pratade med Claude i går om elen').vaken).toBe(false);
    expect(vackning('Hej Klara, kommer du?').vaken).toBe(false);
  });
});

describe('ja och nej', () => {
  it('förstår korta svar', () => {
    expect(jaNej('Ja.')).toBe('ja');
    expect(jaNej('Ja tack, gör det')).toBe('ja');
    expect(jaNej('Gör det!')).toBe('ja');
    expect(jaNej('Nej, vänta')).toBe('nej');
    expect(jaNej('Avbryt')).toBe('nej');
    expect(jaNej('Ja men vad kostar det egentligen i kväll om vi väntar')).toBeNull();
    expect(jaNej('Kanske')).toBeNull();
    expect(jaNej('Jag gör det.')).toBe('ja');
    expect(jaNej('Jag vet inte')).toBeNull();
  });
});
