// Delat från telefonen: Spotify, Kartor, tider i fri text, bilder. Och hela vägen genom servern.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bildTyp, kartLank, narUrText, platsUrText, spotifyLank } from './dela';

const mem = new Map<string, unknown>();
vi.mock('@netlify/blobs', () => ({
  getStore: () => ({
    get: async (k: string, o?: { type?: string }) => {
      if (!mem.has(k)) return null;
      const v = mem.get(k);
      if (o?.type === 'json') return typeof v === 'string' ? JSON.parse(v) : v;
      if (o?.type === 'arrayBuffer') return v instanceof Uint8Array ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : v;
      return v;
    },
    setJSON: async (k: string, v: unknown) => void mem.set(k, JSON.stringify(v)),
    set: async (k: string, v: unknown) => void mem.set(k, v),
    delete: async (k: string) => void mem.delete(k),
  }),
}));

describe('Spotify-länkar', () => {
  it('känner igen låtar, listor och album, också med intl och spårning', () => {
    expect(spotifyLank('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=abc')).toEqual({ uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC', slag: 'track', url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC' });
    expect(spotifyLank('Lyssna! https://open.spotify.com/intl-sv/playlist/37i9dQZF1DXcBWIGoYBM5M')?.uri).toBe('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M');
    expect(spotifyLank('spotify:album:1DFixLWuPkv3KT3TnV35m3')?.slag).toBe('album');
    expect(spotifyLank('https://open.spotify.com/user/abc')).toBeNull();
    expect(spotifyLank('https://example.com/track/4uLU6hMCjMI75M1A2tKUQC')).toBeNull();
  });
});

describe('Kartlänkar', () => {
  it('Apple Kartor: namn, adress och koordinater', () => {
    const p = kartLank('https://maps.apple.com/?address=Elmiav%C3%A4gen%2C%20554%2054%20J%C3%B6nk%C3%B6ping&ll=57.7726,14.2055&q=Elmia');
    expect(p).toMatchObject({ namn: 'Elmia', adress: 'Elmiavägen, 554 54 Jönköping', lat: 57.7726, lon: 14.2055 });
    expect(kartLank('https://maps.apple.com/place?coordinate=57.78,14.16&name=Jönköpings%20centralstation')).toMatchObject({ namn: 'Jönköpings centralstation', lat: 57.78 });
  });
  it('Google Maps: platsens egen punkt före kartans mitt', () => {
    const p = kartLank('https://www.google.com/maps/place/A6+Center,+J%C3%B6nk%C3%B6ping/@57.7701,14.1900,15z/data=!4m6!3m5!1s0x0:0x0!8m2!3d57.7712!4d14.2012');
    expect(p).toMatchObject({ namn: 'A6 Center', lat: 57.7712, lon: 14.2012 });
    expect(kartLank('https://maps.google.com/?q=57.70,14.10')).toMatchObject({ lat: 57.7, lon: 14.1 });
    expect(kartLank('https://consent.google.com/ml?continue=https://www.google.com/maps/place/Elmia/@57.77,14.20,15z')).toMatchObject({ namn: 'Elmia', lat: 57.77 });
  });
  it('andra adresser är inga platser', () => {
    expect(kartLank('https://www.ica.se/recept/kladdkaka/')).toBeNull();
    expect(kartLank('inte en länk')).toBeNull();
  });
  it('text från Kartor ger namn och adress', () => {
    const p = platsUrText('Elmia\nElmiavägen 15, 554 54 Jönköping\nhttps://maps.apple.com/?ll=57.77,14.20', { namn: 'Platsen', lat: 57.77, lon: 14.2 });
    expect(p).toMatchObject({ namn: 'Elmia', adress: 'Elmiavägen 15, 554 54 Jönköping' });
    // "vi ska hit i morgon kl 10" är ingen platsrad
    expect(platsUrText('Vi ska hit i morgon kl 10 https://maps.apple.com/?q=Elmia', { namn: 'Elmia' }).namn).toBe('Elmia');
  });
});

describe('Tid i fri text', () => {
  const lor = new Date(2026, 11, 19, 15, 30); // lördag 19 december 2026, 15:30
  it('i morgon, i dag, veckodag', () => {
    expect(narUrText('Vi ska hit i morgon kl 10', lor)).toBe('2026-12-20T10:00');
    expect(narUrText('imorgon klockan 9.30', lor)).toBe('2026-12-20T09:30');
    expect(narUrText('i dag kl 18', lor)).toBe('2026-12-19T18:00');
    expect(narUrText('på måndag 14:15', lor)).toBe('2026-12-21T14:15');
    expect(narUrText('lördag kl 10', lor)).toBe('2026-12-26T10:00');
  });
  it('datum och bara klocktid', () => {
    expect(narUrText('24/12 kl 15', lor)).toBe('2026-12-24T15:00');
    expect(narUrText('den 3 januari kl 9', lor)).toBe('2027-01-03T09:00');
    expect(narUrText('kl 17', lor)).toBe('2026-12-19T17:00');
    expect(narUrText('kl 8', lor)).toBe('2026-12-20T08:00');
    expect(narUrText('Elmia, Jönköping', lor)).toBeNull();
  });
});

describe('Bilder', () => {
  it('känner igen formaten', () => {
    expect(bildTyp(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(bildTyp(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBe('image/png');
    expect(bildTyp(new TextEncoder().encode('\0\0\0\x18ftypheic\0\0\0\0mif1heic'))).toBe('image/heic');
    expect(bildTyp(new TextEncoder().encode('https://open.spotify.com/track/x'))).toBeNull();
  });
});

describe('Servern tar emot', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    mem.clear();
  });

  it('en Spotify-länk blir något att spela, med namnet från Spotify', async () => {
    const f = vi.fn(async (u: string) => {
      expect(u).toContain('open.spotify.com/oembed?url=');
      return new Response(JSON.stringify({ title: 'Jul, jul, strålande jul', thumbnail_url: 'https://i.scdn.co/image/abc' }), { headers: { 'content-type': 'application/json' } });
    });
    vi.stubGlobal('fetch', f);
    const { taEmot } = await import('../edge-functions/skicka');
    const s = await taEmot({ text: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=1' }, 'Erik');
    expect(s).toMatchObject({ typ: 'spotify', titel: 'Jul, jul, strålande jul', spotify: { uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC', bild: 'https://i.scdn.co/image/abc' } });
  });

  it('en kartlänk med text blir en plats, och texten följer med', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    const { taEmot } = await import('../edge-functions/skicka');
    const s = await taEmot({ text: 'Vi ska hit i morgon kl 10 https://maps.apple.com/?q=Elmia&ll=57.77,14.20' });
    expect(s).toMatchObject({ typ: 'plats', titel: 'Elmia', plats: { lat: 57.77, lon: 14.2 }, text: 'Vi ska hit i morgon kl 10 https://maps.apple.com/?q=Elmia&ll=57.77,14.20' });
  });

  it('ett foto sparas i bitar och kan hämtas igen; borttaget tar bort bitarna', async () => {
    const { default: skicka, sparaSkickat } = await import('../edge-functions/skicka');
    const bytes = new Uint8Array(3_200_000);
    bytes.set([0xff, 0xd8, 0xff, 0xe0]);
    bytes[3_199_999] = 7;
    let bin = '';
    for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const s = await sparaSkickat({ bild: 'data:image/jpeg;base64,' + btoa(bin), avsikt: 'kalender' }, 'Erik');
    if (typeof s === 'string') throw new Error(s);
    expect(s).toMatchObject({ typ: 'bild', avsikt: 'kalender', titel: 'Brev att läsa', bild: { typ: 'image/jpeg', storlek: 3_200_000 } });
    expect([...mem.keys()].filter((k) => k.startsWith(`bild:${s.bild!.id}:`))).toHaveLength(3);
    const res = await skicka(new Request(`https://x/skicka/bild/${s.bild!.id}`));
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    const tillbaka = new Uint8Array(await res.arrayBuffer());
    expect(tillbaka.length).toBe(3_200_000);
    expect(tillbaka[3_199_999]).toBe(7);
    await skicka(new Request(`https://x/skicka/${s.id}`, { method: 'DELETE' }));
    expect([...mem.keys()].some((k) => k.startsWith('bild:'))).toBe(false);
  });

  it('inget foto som inte är en bild', async () => {
    const { taEmot } = await import('../edge-functions/skicka');
    expect(await taEmot({ bild: 'data:image/jpeg;base64,' + btoa('x'.repeat(200)) })).toMatch(/ingen bild/);
  });

  it('Claudes förslag sparas, och vad som lagts in', async () => {
    const { default: skicka, sparaSkickat } = await import('../edge-functions/skicka');
    const s = await sparaSkickat({ text: 'Luciafirande i aulan tisdag 13/12 kl 8.15' });
    if (typeof s === 'string') throw new Error(s);
    const put = (b: unknown) => skicka(new Request(`https://x/skicka/${s.id}`, { method: 'PUT', body: JSON.stringify(b) }));
    let j = await (await put({ kalender: { sammanfattning: 'Lucia', handelser: [{ titel: 'Luciafirande', datum: '2026-12-13', tid: '08:15' }] } })).json();
    expect(j.sak).toMatchObject({ typ: 'kalender', tolkad: true, kalender: { handelser: [{ titel: 'Luciafirande' }], tillagda: [] } });
    j = await (await put({ tillagda: [0] })).json();
    expect(j.sak.kalender.tillagda).toEqual([0]);
    j = await (await put({ instruktion: { namn: 'Avkalka', ingredienser: ['Ättika'], steg: [{ text: 'Häll i.' }], kalla: '' } })).json();
    expect(j.sak).toMatchObject({ typ: 'instruktion', titel: 'Avkalka' });
    expect((await put({})).status).toBe(400);
  });

  it('receptboken sparar recept permanent, också när flödet rensas', async () => {
    const { default: skicka, sparaSkickat } = await import('../edge-functions/skicka');
    const s = await sparaSkickat({ text: 'Avkalka kaffebryggaren' });
    if (typeof s === 'string') throw new Error(s);
    const anrop = (metod: string, sti: string, b?: unknown) => skicka(new Request(`https://x/skicka/${sti}`, { method: metod, ...(b ? { body: JSON.stringify(b) } : {}) }));
    expect((await anrop('PUT', `receptbok/${s.id}`)).status).toBe(400);
    await anrop('PUT', s.id, { instruktion: { namn: 'Avkalka', ingredienser: ['Ättika'], steg: [{ text: 'Häll i.' }], kalla: '' } });
    const j = await (await anrop('PUT', `receptbok/${s.id}`)).json();
    expect(j.receptbok[0]).toMatchObject({ id: s.id, titel: 'Avkalka' });
    expect(j.receptbok[0].sparad).toBeGreaterThan(0);
    for (let i = 0; i < 21; i++) await sparaSkickat({ text: `Lapp nummer ${i}` });
    const g = await (await skicka(new Request('https://x/skicka'))).json();
    expect(g.saker.some((x: { id: string }) => x.id === s.id)).toBe(false);
    expect(g.receptbok.map((x: { id: string }) => x.id)).toEqual([s.id]);
    expect((await (await anrop('DELETE', `receptbok/${s.id}`)).json()).receptbok).toEqual([]);
  });
});

describe('liknarLakemedel', () => {
  it('känner igen apotekens och 1177:s sidor', async () => {
    const { liknarLakemedel } = await import('./dela');
    expect(liknarLakemedel('https://www.apotekhjartat.se/mina-sidor/recept', '')).toBe(true);
    expect(liknarLakemedel('https://e-tjanster.1177.se/mvk/', '')).toBe(true);
    expect(liknarLakemedel('https://www.ica.se/recept/kakor', 'Ingredienser')).toBe(false);
  });
  it('känner igen en receptlista på texten', async () => {
    const { liknarLakemedel } = await import('./dela');
    expect(liknarLakemedel(undefined, 'Melatonin 3 mg\nDosering: 1 tablett till natten\n2 uttag kvar\nGiltigt till 2027-06-30')).toBe(true);
    expect(liknarLakemedel(undefined, 'Veckobrev: luciafirande på fredag')).toBe(false);
  });
});
