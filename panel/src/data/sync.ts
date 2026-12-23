// Panelens läge på servern (/data): alla skärmar delar Dagboken, behörigheter, enheter,
// rutiner, regler och upplägget. Varje skärm har kvar en kopia i webbläsaren, så att den
// startar direkt och klarar sig utan nät; ändringar skickas när nätet finns.
//
// Per nyckel: en skärm som inte ändrat något tar serverns värde, en skärm som ändrat
// skickar sitt. Dagboken slås ihop rad för rad (se netlify/lib/data.ts).

import { slaIhopDagbok, type Doc, type Kopia, type Rad } from '../../netlify/lib/data';

export type { Kopia };

const KEY = 'claude-home-sync';
const PUSH_MS = 1500;
const PULL_MS = 30_000;
const VILA_MS = 5 * 60_000;
/** Raden som en ny skärm alltid har. Följer inte med in i den gemensamma Dagboken. */
const STARTRAD = 'Panelen startade i fristående läge.';

export interface SyncHost {
  /** Skärmens nuvarande läge, platt nyckel → värde. */
  read(): Doc;
  /** Ta serverns värden för de här nycklarna (undefined = ta bort), spara lokalt och rita om. */
  adopt(values: Doc): void;
  /** Namn på skärmen i kopiorna, t.ex. "Väggpanelen". */
  name(): string;
}

interface Lagrat {
  rev: number;
  at: number;
  doc: Doc;
  aterstalld?: number;
}

interface Minne {
  rev: number;
  /** Hash per nyckel av serverns värde senast skärmen såg det. */
  bas: Record<string, string>;
  /** Dagboksrader skärmen fått från servern. */
  kanda: string[];
  aterstalld?: number;
}

export type SyncLage = 'startar' | 'ok' | 'skickar' | 'utan-nat' | 'av';
export interface SyncStatus {
  lage: SyncLage;
  /** Senast skärmen och servern stämde (ms). */
  at: number;
  fel: string;
}

/** Snabb hash (cyrb53) av ett värdes JSON. */
export function hash(v: unknown): string {
  const s = v === undefined ? '\u0000' : JSON.stringify(v);
  let h1 = 0xdeadbeef ^ s.length;
  let h2 = 0x41c6ce57 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + ':' + s.length.toString(36);
}

const ids = (doc: Doc) => (Array.isArray(doc.journal) ? (doc.journal as Rad[]).map((r) => r.id) : []);

export class DataSync {
  status: SyncStatus = { lage: 'startar', at: 0, fel: '' };
  private m: Minne;
  private kedja: Promise<unknown> = Promise.resolve();
  private pushTimer = 0;
  private pullTimer = 0;
  private vilaTill = 0;
  private igang = false;
  private lyssnare = new Set<(s: SyncStatus) => void>();

  constructor(
    private host: SyncHost,
    private fetcher: typeof fetch = (...a) => fetch(...a),
    private storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
  ) {
    this.m = this.lasMinne();
  }

  /** Första kontakten, sedan regelbundet. */
  start(): Promise<void> {
    this.igang = true;
    this.pullTimer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') void this.pull();
    }, PULL_MS) as unknown as number;
    return this.pull();
  }

  stop(): void {
    this.igang = false;
    clearInterval(this.pullTimer);
    clearTimeout(this.pushTimer);
  }

  onStatus(fn: (s: SyncStatus) => void): () => void {
    this.lyssnare.add(fn);
    return () => this.lyssnare.delete(fn);
  }

  /** Skärmen har sparat något: skicka om en stund. */
  changed(): void {
    if (!this.igang || this.status.lage === 'av') return;
    clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => void this.push(), PUSH_MS) as unknown as number;
  }

  /** Skicka det som väntar nu (när skärmen göms). */
  flush(): Promise<void> {
    clearTimeout(this.pushTimer);
    return this.push();
  }

  /** Hämta serverns läge (om något ändrats). */
  pull(force = false): Promise<void> {
    return this.ko(async () => {
      if (!force && Date.now() < this.vilaTill) return;
      const forst = this.m.rev === 0;
      const res = await this.fetcher(`/data${forst ? '' : `?rev=${this.m.rev}`}`, { cache: 'no-store', credentials: 'same-origin' });
      const svar = await this.svar(res);
      if (!svar) return;
      if ('same' in svar) return this.klar();
      if (forst) await this.forstaGangen(svar as Lagrat);
      else this.tillampa(svar as Lagrat, {});
      await this.skicka();
    });
  }

  /** Skicka skärmens ändringar. */
  push(): Promise<void> {
    return this.ko(async () => {
      if (Date.now() < this.vilaTill) return;
      if (this.m.rev === 0) {
        // Har aldrig pratat med servern: hämta först, så att inget skrivs över.
        const res = await this.fetcher('/data', { cache: 'no-store', credentials: 'same-origin' });
        const svar = await this.svar(res);
        if (!svar || 'same' in svar) return;
        await this.forstaGangen(svar as Lagrat);
      }
      await this.skicka();
    });
  }

  async kopior(): Promise<Kopia[]> {
    const res = await this.fetcher('/data/kopior', { cache: 'no-store', credentials: 'same-origin' });
    if (!res.ok) throw new Error('Kunde inte hämta kopiorna.');
    return ((await res.json()) as { kopior: Kopia[] }).kopior ?? [];
  }

  /** Återställ en kopia på servern; alla skärmar tar sedan det läget. */
  aterstall(id: string): Promise<void> {
    return this.ko(async () => {
      const res = await this.fetcher('/data/aterstall', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const b = (await res.json().catch(() => ({}))) as Lagrat & { error?: string };
      if (!res.ok || typeof b.rev !== 'number') throw new Error(b.error || 'Kunde inte återställa.');
      this.tillampa(b, {});
    });
  }

  // ---- inuti -----------------------------------------------------------------

  /** En sak i taget mot servern. */
  private ko(fn: () => Promise<void>): Promise<void> {
    const p = this.kedja.then(fn).catch((e) => this.tappat(e));
    this.kedja = p;
    return p;
  }

  private async svar(res: Response): Promise<Lagrat | { rev: number; same: true } | null> {
    if (res.status === 404 || res.status === 405) {
      // Ingen server (utvecklingsläge eller demo): panelen sparar bara här.
      this.satt({ lage: 'av', fel: '' });
      this.vilaTill = Date.now() + VILA_MS;
      return null;
    }
    const b = (await res.json().catch(() => null)) as (Lagrat & { same?: true; error?: string }) | null;
    if (!res.ok || !b || typeof b.rev !== 'number') {
      if (res.status === 401 || res.status === 403) this.vilaTill = Date.now() + VILA_MS;
      throw new Error(b?.error || `Servern svarade ${res.status}.`);
    }
    return b.same ? { rev: b.rev, same: true } : { rev: b.rev, at: b.at, doc: b.doc ?? {}, aterstalld: b.aterstalld };
  }

  /** Skärmen har aldrig synkat. */
  private async forstaGangen(s: Lagrat): Promise<void> {
    const lokal = this.host.read();
    if (s.rev === 0) {
      // Servern är tom: den här skärmens läge blir det gemensamma (allt skickas).
      this.m = { rev: 0, bas: {}, kanda: [], aterstalld: undefined };
      return;
    }
    // Servern har redan ett läge. Spara skärmens eget som kopia först, så att inget går förlorat.
    const rader = ((lokal.journal as Rad[] | undefined) ?? []).filter((r) => r.text !== STARTRAD);
    if (rader.length) {
      await this.fetcher('/data/kopia', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ doc: lokal, text: `${this.host.name()} före första synken` }),
      }).catch(() => undefined);
    }
    const doc: Doc = { ...s.doc };
    // Skärmens egna dagboksrader följer med in.
    doc.journal = slaIhopDagbok((s.doc.journal as Rad[] | undefined) ?? [], rader, []);
    const values: Doc = {};
    for (const k of new Set([...Object.keys(lokal), ...Object.keys(s.doc)])) values[k] = doc[k];
    this.host.adopt(values);
    this.m = { rev: s.rev, bas: this.baser(s.doc), kanda: ids(s.doc), aterstalld: s.aterstalld };
    this.sparaMinne();
  }

  /**
   * Lägg serverns läge på skärmens. `skickat` = hash per nyckel som just skickades;
   * en nyckel är ren om skärmen inte ändrat den sedan dess (eller sedan basen).
   */
  private tillampa(s: Lagrat, skickat: Record<string, string>): void {
    const lokal = this.host.read();
    const allt = s.aterstalld !== undefined && s.aterstalld !== this.m.aterstalld && this.m.rev > 0;
    const values: Doc = {};
    let andrat = false;
    for (const k of new Set([...Object.keys(lokal), ...Object.keys(s.doc), ...Object.keys(this.m.bas)])) {
      const h = hash(lokal[k]);
      // En nyckel som saknas i basen fanns inte när skärmen senast såg servern: basen är
      // "ingenting". Annars tolkas en nyckel som skärmen aldrig haft som borttagen här, och
      // nästa sändning tar bort den för alla (så försvann läkemedlen).
      const ren = allt || h === (skickat[k] ?? this.m.bas[k] ?? hash(undefined));
      if (ren) {
        if (h !== hash(s.doc[k])) {
          values[k] = s.doc[k];
          andrat = true;
        }
      } else if (k === 'journal') {
        // Skärmen har nya rader: ta in serverns nya också, så att de inte försvinner vid nästa sändning.
        const ihop = slaIhopDagbok((s.doc.journal as Rad[] | undefined) ?? [], (lokal.journal as Rad[] | undefined) ?? [], this.m.kanda);
        if (hash(ihop) !== h) {
          values.journal = ihop;
          andrat = true;
        }
      }
    }
    if (andrat) this.host.adopt(values);
    this.m = { rev: s.rev, bas: this.baser(s.doc), kanda: ids(s.doc), aterstalld: s.aterstalld };
    this.sparaMinne();
  }

  /** Skicka nycklar som skiljer sig från basen. */
  private async skicka(): Promise<void> {
    const lokal = this.host.read();
    const set: Doc = {};
    const bort: string[] = [];
    const skickat: Record<string, string> = {};
    for (const k of Object.keys(lokal)) {
      if (lokal[k] === undefined) continue;
      const h = hash(lokal[k]);
      if (h !== this.m.bas[k]) {
        set[k] = lokal[k];
        skickat[k] = h;
      }
    }
    for (const k of Object.keys(this.m.bas)) {
      if (lokal[k] === undefined && this.m.bas[k] !== hash(undefined)) {
        bort.push(k);
        skickat[k] = hash(undefined);
      }
    }
    if (!Object.keys(set).length && !bort.length) return this.klar();
    this.satt({ lage: 'skickar' });
    const res = await this.fetcher('/data', {
      method: 'PUT',
      credentials: 'same-origin',
      keepalive: JSON.stringify(set).length < 60_000,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ set, bort, kanda: this.m.kanda }),
    });
    const svar = await this.svar(res);
    if (!svar || 'same' in svar) return;
    this.tillampa(svar, skickat);
    this.klar();
  }

  private baser(doc: Doc): Record<string, string> {
    return Object.fromEntries(Object.keys(doc).map((k) => [k, hash(doc[k])]));
  }

  private klar(): void {
    this.satt({ lage: 'ok', at: Date.now(), fel: '' });
  }

  private tappat(e: unknown): void {
    this.satt({ lage: 'utan-nat', fel: e instanceof Error ? e.message : 'Servern svarade inte.' });
  }

  private satt(p: Partial<SyncStatus>): void {
    this.status = { ...this.status, ...p };
    for (const fn of this.lyssnare) fn(this.status);
  }

  private lasMinne(): Minne {
    try {
      const raw = this.storage?.getItem(KEY);
      if (raw) {
        const m = JSON.parse(raw) as Minne;
        if (typeof m.rev === 'number' && m.bas) return { rev: m.rev, bas: m.bas, kanda: m.kanda ?? [], aterstalld: m.aterstalld };
      }
    } catch {
      /* börja om */
    }
    return { rev: 0, bas: {}, kanda: [] };
  }

  private sparaMinne(): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.m));
    } catch {
      /* fullt */
    }
  }
}

/** Synken för den här skärmen (sätts av LocalBackend), för Inställningar. */
let aktiv: DataSync | null = null;
export function setAktivSync(s: DataSync | null): void {
  aktiv = s;
}
export function aktivSync(): DataSync | null {
  return aktiv;
}
