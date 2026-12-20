// Barnens speltid i panelen: det som syns direkt när man trycker, och kön till Sony.
// Ren logik utan Lit, så att den går att testa (ps-ko.test.ts).

import { psNext, type PsChild, type PsClient, type PsLogg } from './ps';

type Api = Pick<PsClient, 'change' | 'restore'>;
type Timers = { set: (f: () => void, ms: number) => unknown; clear: (h: unknown) => void };

export interface Senast {
  memberId: string;
  accountId: string;
  angra: number | null;
  text: string;
}

/**
 * Varje tryck syns direkt. Tryck på samma barn inom en kort paus slås ihop till en
 * ändring, och bara en ändring per barn är på väg till Sony åt gången. Svaret från Sony
 * (läget efter ändringen) ersätter gissningen, med det som ännu väntar lagt ovanpå.
 */
export class PsKo {
  kids: PsChild[] = [];
  /** Minuter per steg hos Sony: 1, eller 15 om Sony har visat att den avrundar. */
  steg = 1;
  /** När varje barns siffror hämtades från Sony (ms), för nedräkningen. */
  private hamtadAt = new Map<string, number>();
  msg = '';
  last: Senast | null = null;
  busy = '';
  /** Anropas när Sony har fått en ändring (Dagboken hämtar då loggen). */
  onSent?: () => void;
  private queued = new Map<string, number>();
  private timers = new Map<string, unknown>();
  private inflight = new Set<string>();

  constructor(
    private api: Api,
    private changed: () => void,
    private vem: () => string,
    private delay = 900,
    private t: Timers = { set: (f, ms) => setTimeout(f, ms), clear: (h) => clearTimeout(h as number) },
  ) {}

  /** Väntar eller skickas något för det här barnet (eller något alls)? */
  pending(memberId?: string): boolean {
    return memberId ? this.queued.has(memberId) || this.inflight.has(memberId) : this.queued.size > 0 || this.inflight.size > 0;
  }

  /** Nytt läge från servern. Barn med ändringar på väg behåller det som syns, men får färsk närvaro och använd tid. */
  apply(list: PsChild[], at: number, steg?: number) {
    if (steg) this.steg = steg;
    const old = new Map(this.kids.map((k) => [k.memberId, k]));
    this.kids = list.map((b) => {
      const k = old.get(b.memberId);
      if (!k || !this.pending(b.memberId)) {
        this.hamtadAt.set(b.memberId, at);
        return b;
      }
      return withLimit({ ...b, idag: true }, k.gransMin);
    });
    this.changed();
  }

  tap(memberId: string, min: number) {
    const k = this.kids.find((x) => x.memberId === memberId);
    if (!k || k.fel || !min) return;
    this.msg = '';
    this.queued.set(memberId, (this.queued.get(memberId) ?? 0) + min);
    this.kids = this.kids.map((x) => (x.memberId === memberId ? withLimit({ ...x, idag: true }, psNext(x.gransMin, min, this.steg)) : x));
    this.t.clear(this.timers.get(memberId));
    this.timers.set(memberId, this.t.set(() => void this.flush(memberId), this.delay));
    this.changed();
  }

  /** Skicka det som väntar för barnet. */
  async flush(memberId: string): Promise<void> {
    this.t.clear(this.timers.get(memberId));
    this.timers.delete(memberId);
    if (this.inflight.has(memberId)) return;
    const min = this.queued.get(memberId) ?? 0;
    this.queued.delete(memberId);
    const c = this.kids.find((k) => k.memberId === memberId);
    if (!c || !min) return this.changed();
    this.inflight.add(memberId);
    this.changed();
    try {
      const r = await this.api.change(c, min, this.vem());
      this.done(r);
    } catch (err) {
      this.msg = (err as Error).message;
      this.failed = true;
    } finally {
      this.inflight.delete(memberId);
      // Trycktes det mer medan ändringen var på väg: skicka det också.
      if (this.queued.has(memberId)) await this.flush(memberId);
      else this.changed();
    }
  }

  /** Sant efter ett fel: då ska panelen hämta färskt från Sony. */
  failed = false;

  /** Skicka allt som väntar nu (när vyn stängs). */
  flushAll(): Promise<void[]> {
    return Promise.all([...this.queued.keys()].map((id) => this.flush(id)));
  }

  async undo(): Promise<void> {
    const l = this.last;
    if (!l || this.busy || this.pending(l.memberId)) return;
    this.busy = l.memberId;
    this.changed();
    try {
      const r = await this.api.restore(l.memberId, l.accountId, l.angra, this.vem());
      this.done(r);
      this.last = null;
    } catch (err) {
      this.msg = (err as Error).message;
      this.failed = true;
    } finally {
      this.busy = '';
      this.changed();
    }
  }

  private done(r: { ok: boolean; entry: PsLogg; barn?: PsChild; steg?: number }) {
    if (r.steg) this.steg = r.steg;
    this.last = { memberId: r.entry.memberId, accountId: r.entry.accountId, angra: r.entry.angra, text: r.entry.text };
    if (!r.ok) this.msg = r.entry.text;
    if (r.barn) this.merge(r.barn);
    this.onSent?.();
  }

  /** När barnets siffror hämtades (ms). */
  hamtad(memberId: string): number {
    return this.hamtadAt.get(memberId) ?? 0;
  }

  /** Läget från Sony efter en ändring (det som ännu väntar läggs ovanpå). Närvaron behålls. */
  private merge(b: PsChild, at = Date.now()) {
    this.hamtadAt.set(b.memberId, at);
    const extra = this.queued.get(b.memberId) ?? 0;
    this.kids = this.kids.map((k) => {
      if (k.memberId !== b.memberId) return k;
      const base = { ...b, online: k.online, spelar: k.spelar, senast: k.senast };
      return extra ? withLimit({ ...base, idag: true }, psNext(b.gransMin, extra, this.steg)) : base;
    });
  }
}

/** Barnet med en ny gräns i dag; kvar räknas om från använd tid. */
export function withLimit(k: PsChild, gransMin: number | null): PsChild {
  if (gransMin === null) return { ...k, gransMin, kvarMin: null, kvarSek: null };
  const anvSek = k.anvSek ?? k.anvMin * 60;
  const kvarSek = Math.max(0, gransMin * 60 - anvSek);
  return { ...k, gransMin, kvarSek, kvarMin: Math.round(kvarSek / 60) };
}
