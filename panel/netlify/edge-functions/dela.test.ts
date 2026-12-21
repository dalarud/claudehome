// Genvägen Dela till hemmet: råa bytes till personens öppna adress.
import { afterEach, describe, expect, it, vi } from 'vitest';

const mem = new Map<string, unknown>();
const TOKEN = 'a'.repeat(40);
vi.mock('@netlify/blobs', () => ({
  getStore: (o: { name: string } | string) => {
    const n = typeof o === 'string' ? o : o.name;
    const k = (x: string) => `${n}/${x}`;
    return {
      get: async (x: string, opt?: { type?: string }) => {
        if (n === 'plats' && x === 'people') return [{ id: 'p1', name: 'Erik', token: TOKEN }];
        if (!mem.has(k(x))) return null;
        const v = mem.get(k(x));
        return opt?.type === 'json' && typeof v === 'string' ? JSON.parse(v) : v;
      },
      setJSON: async (x: string, v: unknown) => void mem.set(k(x), JSON.stringify(v)),
      set: async (x: string, v: unknown) => void mem.set(k(x), v),
      delete: async (x: string) => void mem.delete(k(x)),
    };
  },
}));
vi.mock('./larm.ts', () => ({ pushTo: async () => 0 }));

describe('Dela till hemmet', () => {
  afterEach(() => {
    mem.clear();
    vi.unstubAllGlobals();
  });

  it('ett foto som fil, med avsikten i rubriken', async () => {
    const { default: hem } = await import('./hem');
    const jpeg = new Uint8Array(5000);
    jpeg.set([0xff, 0xd8, 0xff, 0xe1]);
    const res = await hem(new Request(`https://x/hem/g/${TOKEN}/dela`, { method: 'POST', headers: { 'content-type': 'image/jpeg', 'x-avsikt': 'Hitta datum (brev, inbjudan)' }, body: jpeg }));
    expect(await res.json()).toEqual({ ok: true, text: 'Skickat. Claude letar efter datum, och du godkänner på panelen.' });
    const saker = JSON.parse(mem.get('skicka/saker') as string);
    expect(saker[0]).toMatchObject({ typ: 'bild', fran: 'Erik', avsikt: 'kalender', bild: { typ: 'image/jpeg', storlek: 5000 } });
  });

  it('en länk som text (och som fil i ett formulär)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ title: 'Julmix' }), { headers: { 'content-type': 'application/json' } })));
    const { default: hem } = await import('./hem');
    let res = await hem(new Request(`https://x/hem/g/${TOKEN}/dela`, { method: 'POST', headers: { 'content-type': 'text/plain', 'x-avsikt': 'Visa' }, body: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M' }));
    expect(await res.json()).toEqual({ ok: true, text: '”Julmix” visas nu på panelen.' });
    const f = new FormData();
    f.append('fil', new Blob(['Elmia\nhttps://maps.apple.com/?q=Elmia&ll=57.77,14.20'], { type: 'text/plain' }), 'plats.txt');
    res = await hem(new Request(`https://x/hem/g/${TOKEN}/dela`, { method: 'POST', body: f }));
    expect((await res.json()).ok).toBe(true);
    const saker = JSON.parse(mem.get('skicka/saker') as string);
    expect(saker.map((s: { typ: string }) => s.typ)).toEqual(['plats', 'spotify']);
  });

  it('en webbsida kommer som tom fil, med adressen i X-Url', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html><head><title>Skolans veckobrev</title></head><body><p>Fredag 18 december: julavslutning i kyrkan kl 9.</p></body></html>', { headers: { 'content-type': 'text/html' } })));
    const { default: hem } = await import('./hem');
    const res = await hem(new Request(`https://x/hem/g/${TOKEN}/dela`, { method: 'POST', headers: { 'x-avsikt': 'Visa', 'x-url': 'https://skolan.se/veckobrev' } }));
    expect(res.status).toBe(200);
    const saker = JSON.parse(mem.get('skicka/saker') as string);
    expect(saker[0]).toMatchObject({ fran: 'Erik', url: 'https://skolan.se/veckobrev' });
  });

  it('en webbsida som Safari delar som HTML blir ett recept, inte text', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nej', { status: 500 })));
    const { default: hem } = await import('./hem');
    const ld = { '@context': 'https://schema.org', '@type': 'Recipe', name: 'Kladdkaka', recipeIngredient: ['200 g smör', '3 dl socker', '2 ägg', '1 dl kakao'], recipeInstructions: [{ '@type': 'HowToStep', text: 'Smält smöret.' }, { '@type': 'HowToStep', text: 'Grädda i 15 minuter.' }] };
    const html = `<!DOCTYPE html><html><head><title>Kladdkaka</title><link rel="canonical" href="https://recept.se/kladdkaka"><script src="https://cdn.x.se/a.js"></script><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body><p>Publicerad 3 december 2026</p></body></html>`;
    const res = await hem(new Request(`https://x/hem/g/${TOKEN}/dela`, { method: 'POST', headers: { 'content-type': 'text/html' }, body: html }));
    expect(await res.json()).toEqual({ ok: true, text: '”Kladdkaka” visas nu på panelen.' });
    const saker = JSON.parse(mem.get('skicka/saker') as string);
    expect(saker[0]).toMatchObject({ typ: 'recept', titel: 'Kladdkaka', url: 'https://recept.se/kladdkaka' });
    expect(saker[0].text).toBeUndefined();
  });

  it('fel nyckel', async () => {
    const { default: hem } = await import('./hem');
    const res = await hem(new Request(`https://x/hem/g/${'b'.repeat(40)}/dela`, { method: 'POST', body: 'x' }));
    expect(res.status).toBe(404);
  });
});

describe('Hemmets kalender', () => {
  it('panelen sparar sina händelser och telefonen hämtar dem med nyckeln', async () => {
    const { default: hem } = await import('./hem');
    const res = await hem(new Request('https://x/hem/kalender', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ events: [{ id: 'e1', date: '2026-12-22', time: '08:15', end: '09:00', title: 'Luciafirande', plats: 'Aulan' }, { id: 'e2', date: 'fel', title: 'x' }] }) }));
    expect(await res.json()).toEqual({ ok: true, antal: 1 });
    const cal = await hem(new Request(`https://x/hem/g/${TOKEN}/kalender.ics`));
    expect(cal.headers.get('content-type')).toContain('text/calendar');
    const t = await cal.text();
    expect(t).toContain('SUMMARY:Luciafirande');
    expect(t).toContain('LOCATION:Aulan');
    expect((await hem(new Request(`https://x/hem/g/${'c'.repeat(40)}/kalender.ics`))).status).toBe(404);
  });

  it('visar vem händelsen gäller, och kan visa bara ens egna', async () => {
    const { default: hem } = await import('./hem');
    await hem(new Request('https://x/hem/kalender', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ events: [
      { id: 'e1', date: '2026-12-28', time: '14:00', title: 'Tandläkaren', vem: ['p1'] },
      { id: 'e2', date: '2026-12-29', time: '', title: 'Julmiddag hos mormor' },
      { id: 'e3', date: '2026-12-30', time: '09:00', title: 'Simskola', vem: ['p9'] },
    ] }) }));
    const alla = await (await hem(new Request(`https://x/hem/g/${TOKEN}/kalender.ics`))).text();
    expect(alla).toContain('SUMMARY:Tandläkaren (Erik)');
    expect(alla).toContain('DESCRIPTION:Gäller Erik.');
    expect(alla).toContain('SUMMARY:Simskola');
    const mina = await (await hem(new Request(`https://x/hem/g/${TOKEN}/kalender.ics?bara=mina`))).text();
    expect(mina).toContain('X-WR-CALNAME:Hemmet · Erik');
    expect(mina).toContain('Tandläkaren');
    expect(mina).toContain('Julmiddag hos mormor');
    expect(mina).not.toContain('Simskola');
  });
});
