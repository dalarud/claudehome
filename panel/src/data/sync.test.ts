// Två skärmar (väggpanelen och en telefon) som delar läge via den riktiga serverkoden (/data).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSync, type SyncHost } from './sync';

const mem = new Map<string, unknown>();
vi.mock('@netlify/blobs', () => ({
  getStore: () => ({
    get: async (k: string, o?: { type?: string }) => {
      if (!mem.has(k)) return null;
      const v = mem.get(k);
      return o?.type === 'json' && typeof v === 'string' ? JSON.parse(v) : structuredClone(v);
    },
    setJSON: async (k: string, v: unknown) => void mem.set(k, structuredClone(v)),
    set: async (k: string, v: unknown) => void mem.set(k, v),
    delete: async (k: string) => void mem.delete(k),
  }),
}));

const server = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const { default: handler } = await import('../../netlify/edge-functions/data');
  return handler(new Request(new URL(String(input), 'https://x'), init as RequestInit));
}) as typeof fetch;

type Rad = { id: string; at: number; text: string; who: string; undone?: boolean };

class Skarm implements SyncHost {
  doc: Record<string, unknown>;
  store = new Map<string, string>();
  sync: DataSync;
  constructor(doc: Record<string, unknown>, fetcher = server) {
    this.doc = structuredClone(doc);
    this.sync = new DataSync(this, fetcher, { getItem: (k) => this.store.get(k) ?? null, setItem: (k, v) => void this.store.set(k, v) });
  }
  read() {
    return this.doc;
  }
  adopt(v: Record<string, unknown>) {
    for (const [k, x] of Object.entries(v)) if (x === undefined) delete this.doc[k];
    else this.doc[k] = structuredClone(x);
  }
  name() {
    return 'Testskärm';
  }
  get rader() {
    return (this.doc.journal as Rad[]).map((r) => r.text);
  }
  logga(text: string, at = Date.now()) {
    (this.doc.journal as Rad[]).push({ id: Math.random().toString(36).slice(2), at, text, who: 'Test' });
  }
}

const panelen = () => ({
  v: 1,
  journal: [
    { id: 'a', at: 1, text: 'Panelen startade i fristående läge.', who: 'Panelen' },
    { id: 'b', at: 2, text: 'Tvätten är klar.', who: 'Tvättmaskinen' },
  ],
  permissions: [{ id: 'p1', on: true }],
  _layout: { floors: ['Bottenvåning'] },
});

beforeEach(() => mem.clear());

describe('panelens läge på servern', () => {
  it('första skärmen fyller en tom server med allt den har', async () => {
    const ipad = new Skarm(panelen());
    await ipad.sync.pull();
    const lagrat = mem.get('doc') as { rev: number; doc: Record<string, unknown> };
    expect(lagrat.rev).toBe(1);
    expect(lagrat.doc).toEqual(panelen());
    expect(ipad.sync.status.lage).toBe('ok');
  });

  it('en ny telefon tar serverns läge, sparar sitt eget som kopia och tar med sina rader', async () => {
    const ipad = new Skarm(panelen());
    await ipad.sync.pull();
    const tel = new Skarm({ v: 1, journal: [{ id: 'x', at: 3, text: 'Telefonen gav 30 min speltid.', who: 'Telefonen' }], permissions: [{ id: 'p1', on: false }] });
    await tel.sync.pull();
    expect(tel.doc.permissions).toEqual([{ id: 'p1', on: true }]);
    expect(tel.doc._layout).toEqual({ floors: ['Bottenvåning'] });
    expect(tel.rader).toEqual(['Panelen startade i fristående läge.', 'Tvätten är klar.', 'Telefonen gav 30 min speltid.']);
    const { default: handler } = await import('../../netlify/edge-functions/data');
    const kopior = (await (await handler(new Request('https://x/data/kopior'))).json()) as { kopior: { typ: string; text: string }[] };
    expect(kopior.kopior.some((k) => k.typ === 'enhet' && /före första synken/.test(k.text))).toBe(true);
    // Och väggpanelen får telefonens rad.
    await ipad.sync.pull(true);
    expect(ipad.rader).toContain('Telefonen gav 30 min speltid.');
  });

  it('en ändring på en skärm syns på den andra, och ingen dagboksrad försvinner när båda skriver', async () => {
    const ipad = new Skarm(panelen());
    await ipad.sync.pull();
    const tel = new Skarm({ v: 1, journal: [] });
    await tel.sync.pull();

    tel.doc.permissions = [{ id: 'p1', on: false }];
    tel.logga('Från telefonen', 10);
    ipad.logga('Från panelen', 11);
    await tel.sync.flush();
    await ipad.sync.flush();
    await tel.sync.pull(true);

    for (const s of [ipad, tel]) {
      expect(s.doc.permissions).toEqual([{ id: 'p1', on: false }]);
      expect(s.rader).toEqual(expect.arrayContaining(['Tvätten är klar.', 'Från telefonen', 'Från panelen']));
      expect(s.rader).toHaveLength(4);
    }
  });

  it('en rad som ångrats på en skärm förblir ångrad', async () => {
    const ipad = new Skarm(panelen());
    await ipad.sync.pull();
    const tel = new Skarm({ v: 1, journal: [] });
    await tel.sync.pull();
    (tel.doc.journal as Rad[])[1].undone = true;
    ipad.logga('Något annat');
    await tel.sync.flush();
    await ipad.sync.flush();
    expect((ipad.doc.journal as Rad[]).find((r) => r.id === 'b')?.undone).toBe(true);
  });

  it('en ändring medan en sändning pågår skrivs inte över av svaret', async () => {
    const ipad = new Skarm(panelen());
    await ipad.sync.pull();
    let släpp: () => void = () => {};
    let håll = true;
    const seg = (async (i: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT' && håll) await new Promise<void>((r) => (släpp = r));
      return server(i, init);
    }) as typeof fetch;
    const tel = new Skarm({ v: 1, journal: [] }, seg);
    await tel.sync.pull();
    tel.doc.permissions = [{ id: 'p1', on: false }];
    const p = tel.sync.flush();
    await new Promise((r) => setTimeout(r, 5));
    tel.doc.permissions = [{ id: 'p1', on: 'ny' }];
    håll = false;
    släpp();
    await p;
    expect(tel.doc.permissions).toEqual([{ id: 'p1', on: 'ny' }]);
    await tel.sync.flush();
    await ipad.sync.pull(true);
    expect(ipad.doc.permissions).toEqual([{ id: 'p1', on: 'ny' }]);
  });

  it('dagens kopia sparas, och en återställning gäller på alla skärmar', async () => {
    const ipad = new Skarm(panelen());
    await ipad.sync.pull();
    ipad.doc.permissions = [{ id: 'p1', on: false }];
    await ipad.sync.flush();
    const lista = await ipad.sync.kopior();
    const dag = lista.find((k) => k.typ === 'dag')!;
    expect(dag).toBeTruthy();
    expect(dag.rader).toBe(2);

    const tel = new Skarm({ v: 1, journal: [] });
    await tel.sync.pull();
    tel.doc.permissions = [{ id: 'p1', on: 'lokalt' }]; // osänt på telefonen
    await ipad.sync.aterstall(dag.id);
    expect(ipad.doc.permissions).toEqual([{ id: 'p1', on: true }]);
    await tel.sync.pull(true);
    expect(tel.doc.permissions).toEqual([{ id: 'p1', on: true }]);
    expect((await ipad.sync.kopior()).some((k) => k.typ === 'fore')).toBe(true);
  });

  it('utan server (utvecklingsläge) sparar skärmen bara lokalt, utan fel', async () => {
    const ingen = (async () => new Response('nej', { status: 404 })) as typeof fetch;
    const s = new Skarm(panelen(), ingen);
    await s.sync.pull();
    expect(s.sync.status.lage).toBe('av');
    expect(s.doc).toEqual(panelen());
  });

  it('nere nät: läget finns kvar och skickas när servern svarar igen', async () => {
    let nere = true;
    const ibland = (async (i: RequestInfo | URL, init?: RequestInit) => {
      if (nere) throw new TypeError('Failed to fetch');
      return server(i, init);
    }) as typeof fetch;
    const s = new Skarm(panelen(), ibland);
    await s.sync.pull();
    expect(s.sync.status.lage).toBe('utan-nat');
    nere = false;
    await s.sync.pull();
    expect((mem.get('doc') as { doc: unknown }).doc).toEqual(panelen());
  });

  it('servern tar inte emot för stora lägen', async () => {
    const { default: handler } = await import('../../netlify/edge-functions/data');
    const res = await handler(new Request('https://x/data', { method: 'PUT', body: JSON.stringify({ set: { x: 'a'.repeat(1_600_000) } }) }));
    expect(res.status).toBe(413);
  });
});

describe('en nyckel som en skärm aldrig haft', () => {
  it('tas in från servern och tas inte bort (läkemedlen försvann)', async () => {
    const ipad = new Skarm(panelen());
    await ipad.sync.pull();
    const tel = new Skarm(panelen());
    await tel.sync.pull();
    ipad.doc.lakemedel = [{ id: 'l1', namn: 'Intuniv' }];
    await ipad.sync.push();
    // Telefonen har aldrig sett nyckeln: den ska ta in den, inte skicka en borttagning.
    await tel.sync.pull();
    expect(tel.doc.lakemedel).toEqual([{ id: 'l1', namn: 'Intuniv' }]);
    await tel.sync.push();
    const lagrat = mem.get('doc') as { doc: Record<string, unknown> };
    expect(lagrat.doc.lakemedel).toEqual([{ id: 'l1', namn: 'Intuniv' }]);
    await ipad.sync.pull(true);
    expect(ipad.doc.lakemedel).toEqual([{ id: 'l1', namn: 'Intuniv' }]);
  });

  it('en borttagning på en skärm som haft nyckeln går fortfarande fram', async () => {
    const ipad = new Skarm({ ...panelen(), lakemedel: [{ id: 'l1' }] });
    await ipad.sync.pull();
    const tel = new Skarm(panelen());
    await tel.sync.pull();
    expect(tel.doc.lakemedel).toEqual([{ id: 'l1' }]);
    delete tel.doc.lakemedel;
    await tel.sync.push();
    await ipad.sync.pull(true);
    expect(ipad.doc.lakemedel).toBeUndefined();
  });
});
