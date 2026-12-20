import { describe, expect, it } from 'vitest';
import { isoMinuter, lasRecept, lasSida, receptUrJson } from './recept';
import { taEmot, tillatenAdress } from '../edge-functions/skicka';

const ld = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebPage', name: 'Sidan' },
    {
      '@type': ['Recipe'],
      name: 'Köttbullar med potatismos',
      image: [{ '@type': 'ImageObject', url: '/bilder/kb.jpg' }],
      recipeYield: '4 portioner',
      totalTime: 'PT1H15M',
      recipeIngredient: ['500 g blandfärs', '1 gul lök', '&frac12; dl ströbröd'],
      recipeInstructions: [
        { '@type': 'HowToSection', name: 'Köttbullar', itemListElement: [{ '@type': 'HowToStep', text: 'Blanda färsen med löken.' }, { '@type': 'HowToStep', text: 'Stek i <b>smör</b> 8–10 minuter.' }] },
        { '@type': 'HowToSection', name: 'Mos', itemListElement: [{ '@type': 'HowToStep', text: 'Koka potatisen 20 minuter.' }] },
      ],
    },
  ],
};

describe('recept ur webbsidor', () => {
  it('läser schema.org/Recipe, också med kodat plustecken och sektioner', () => {
    const html = `<html><head><script type="application/ld&#x2B;json">${JSON.stringify(ld)}</script></head></html>`;
    const r = lasRecept(html, 'https://exempel.se/recept/kottbullar')!;
    expect(r.namn).toBe('Köttbullar med potatismos');
    expect(r.bild).toBe('https://exempel.se/bilder/kb.jpg');
    expect(r.portioner).toBe(4);
    expect(r.minuter).toBe(75);
    expect(r.ingredienser).toEqual(['500 g blandfärs', '1 gul lök', '½ dl ströbröd']);
    expect(r.steg).toEqual([
      { rubrik: 'Köttbullar', text: 'Blanda färsen med löken.' },
      { text: 'Stek i smör 8–10 minuter.' },
      { rubrik: 'Mos', text: 'Koka potatisen 20 minuter.' },
    ]);
  });

  it('delar en lång instruktionstext i steg och klarar trasig JSON', () => {
    const r = receptUrJson(['{trasig', JSON.stringify({ '@type': 'Recipe', name: 'Pannkakor', recipeIngredient: ['3 ägg'], recipeInstructions: '1. Vispa ihop.\n2. Stek tunt.' })], '')!;
    expect(r.steg.map((s) => s.text)).toEqual(['Vispa ihop.', 'Stek tunt.']);
    expect(isoMinuter('PT30M')).toBe(30);
    expect(isoMinuter('P0D')).toBeUndefined();
  });

  it('läser en vanlig sida när det inte är ett recept', () => {
    const s = lasSida('<meta property="og:title" content="Nyheten"><p>Det här är ett stycke som är tillräckligt långt för att räknas som text.</p>', 'https://x.se/a');
    expect(s.titel).toBe('Nyheten');
    expect(s.text).toContain('tillräckligt långt');
  });
});

describe('Skicka till hemmet', () => {
  it('släpper bara igenom vanliga https-adresser ute på nätet', () => {
    expect(tillatenAdress('https://www.arla.se/recept/x')).not.toBeNull();
    for (const u of ['http://arla.se', 'https://192.168.1.10/', 'https://homeassistant.local/', 'https://localhost/', 'https://arla.se:8443/', 'file:///etc/passwd', 'https://[::1]/'])
      expect(tillatenAdress(u)).toBeNull();
  });

  it('tar receptdata från telefonen utan att hämta sidan', async () => {
    const s = await taEmot({ url: 'https://www.ica.se/recept/kottbullar', ldjson: JSON.stringify([JSON.stringify(ld)]) }, 'Erik');
    expect(s).toMatchObject({ typ: 'recept', titel: 'Köttbullar med potatismos', fran: 'Erik', url: 'https://www.ica.se/recept/kottbullar' });
  });

  it('tar emot en lapp och säger till när inget skickats', async () => {
    expect(await taEmot({ text: 'Glöm inte att vattna blommorna' })).toMatchObject({ typ: 'text', titel: 'Glöm inte att vattna blommorna' });
    expect(typeof (await taEmot({}))).toBe('string');
  });
});

describe('recept ur vanlig text (bloggar)', () => {
  it('hittar listan, portionerna och stegen efter "Såhär gör du"', async () => {
    const { receptUrText, textRader } = await import('./recept');
    const text = `Vet ni vilket mitt mest lästa recept var? Det här är en lång inledning om bullar och jul som inte hör till receptet.
Saffransbullar med brynt apelsinsmör
16 stycken
1/2 paket jäst
2,5 dl mjölk
100 g smör
7 dl vetemjöl
1 ägg
strösocker
Topping
50 g smör
apelsin, zesten
Såhär gör du
Smula ner jästen i en bunke. Smält smöret tillsammans med den kalla mjölken.
Låt maskinen arbeta ca 10 minuter. Låt jäsa under bakduk 40 minuter.
Grädda bullarna i ugnen ca 8 minuter.
Relaterade
Mitt favoritställe i hela världen`;
    const r = receptUrText(textRader(text), 'Sidans titel', 'https://x.se/')!;
    expect(r.namn).toBe('Saffransbullar med brynt apelsinsmör');
    expect(r.portioner).toBe(16);
    expect(r.ingredienser).toContain('# Topping');
    expect(r.ingredienser).toContain('strösocker');
    expect(r.ingredienser[0]).toBe('1/2 paket jäst');
    expect(r.ingredienser.at(-1)).toBe('apelsin, zesten');
    expect(r.steg.map((s) => s.text)).toEqual([
      'Smula ner jästen i en bunke. Smält smöret tillsammans med den kalla mjölken.',
      'Låt maskinen arbeta ca 10 minuter. Låt jäsa under bakduk 40 minuter.',
      'Grädda bullarna i ugnen ca 8 minuter.',
    ]);
  });
});
