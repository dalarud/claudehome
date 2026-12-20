// Hälsokollen läser det som sparats och skickar varje varning en gång.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mem = new Map<string, unknown>();
vi.mock('@netlify/blobs', () => ({
  getStore: (o: { name: string }) => {
    const k = (x: string) => `${o.name}/${x}`;
    return {
      get: async (x: string, opt?: { type?: string }) => {
        if (!mem.has(k(x))) return null;
        const v = mem.get(k(x));
        return opt?.type === 'json' && typeof v === 'string' ? JSON.parse(v) : structuredClone(v);
      },
      setJSON: async (x: string, v: unknown) => void mem.set(k(x), structuredClone(v)),
      set: async (x: string, v: unknown) => void mem.set(k(x), v),
      delete: async (x: string) => void mem.delete(k(x)),
    };
  },
}));
const pushes: { title: string; body: string }[] = [];
vi.mock('./larm.ts', () => ({ pushTo: async (_o: string, d: { title: string; body: string }) => (pushes.push(d), 1) }));

beforeEach(async () => {
  mem.clear();
  pushes.length = 0;
  (await import('../lib/halsa-fel')).glomKant();
});

describe('/halsa', () => {
  it('visar PlayStation som snart utgången och SmartThings-nyckeln', async () => {
    mem.set('ps/auth', { refreshExp: Date.now() + 5 * 24 * 3600_000 });
    mem.set('smartthings/auth', { kind: 'pat', token: 'x', saved: Date.now() - 23 * 3600_000 });
    const { default: handler } = await import('./halsa');
    const b = (await (await handler(new Request('https://panel.example/halsa'))).json()) as { kopplingar: { id: string; lage: string }[] };
    expect(b.kopplingar.map((k) => [k.id, k.lage])).toEqual([
      ['ps', 'snart'],
      ['st', 'snart'],
    ]);
    expect(mem.get('halsa/origin')).toBe('https://panel.example');
  });

  it('skickar en push per steg, inte två gånger', async () => {
    mem.set('ps/auth', { refreshExp: Date.now() + 5 * 24 * 3600_000 });
    const { halsaTick } = await import('./halsa');
    await halsaTick('https://panel.example');
    await halsaTick('https://panel.example');
    expect(pushes).toHaveLength(1);
    expect(pushes[0].title).toMatch(/^PlayStation: inloggningen går ut om 5 dagar/);
  });

  it('ett fel som tjänsten rapporterat syns, och försvinner när den fungerar igen', async () => {
    mem.set('defa/auth', { token: 'x' });
    const { noteraFel } = await import('../lib/halsa-fel');
    const { kopplingar } = await import('./halsa');
    await noteraFel('defa', 'DEFA-inloggningen har gått ut');
    expect((await kopplingar())[0].lage).toBe('fel');
    await noteraFel('defa', null);
    expect((await kopplingar())[0].lage).toBe('ok');
  });

  it('Kias eget fel blir en varning', async () => {
    mem.set('kia/auth', { email: 'x' });
    mem.set('kia/error', 'Fel lösenord.');
    const { kopplingar } = await import('./halsa');
    const k = (await kopplingar())[0];
    expect([k.id, k.lage]).toEqual(['kia', 'fel']);
    expect(k.text).toMatch(/^Kia: Fel lösenord\. Kontrollera/);
  });
});
