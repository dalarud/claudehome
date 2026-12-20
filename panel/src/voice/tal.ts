// Hittar när någon pratar i mikrofonens ljud (16 kHz), så att bara det skickas till
// taligenkänningen. Enkel energibaserad röstdetektor med rörlig brusnivå.
// Ren logik utan webbläsare: testas i tal.test.ts.

export const RATE = 16000;
const RAM = 480; // 30 ms

export interface TalOpts {
  /** Så här mycket över brusnivån räknas som tal. */
  faktor?: number;
  /** Lägsta nivå (RMS) som räknas som tal, oavsett brus. */
  golv?: number;
  /** Tystnad som avslutar ett yttrande (ms). */
  tystMs?: number;
  /** Ljud före starten som tas med (ms). */
  fore?: number;
  minMs?: number;
  maxMs?: number;
}

/** Delar upp en ström av ljud i yttranden. */
export class Tal {
  private o: Required<TalOpts>;
  private brus = 0.004;
  private rest = new Float32Array(0);
  private bak: Float32Array[] = [];
  private pagar: Float32Array[] | null = null;
  private talRam = 0;
  private tystRam = 0;
  private startRam = 0;
  /** Nivån i senaste ramen (0–1), för en mätare. */
  niva = 0;

  constructor(
    private ut: (ljud: Float32Array) => void,
    o: TalOpts = {},
  ) {
    this.o = { faktor: 3, golv: 0.012, tystMs: 750, fore: 300, minMs: 350, maxMs: 14_000, ...o };
  }

  /** Pågår ett yttrande just nu? */
  get talar(): boolean {
    return this.pagar !== null;
  }

  /** Släpp det som pågår (t.ex. medan panelen själv pratar). */
  nollstall(): void {
    this.pagar = null;
    this.talRam = this.tystRam = 0;
    this.bak = [];
  }

  mata(ljud: Float32Array): void {
    let buf = ljud;
    if (this.rest.length) {
      buf = new Float32Array(this.rest.length + ljud.length);
      buf.set(this.rest);
      buf.set(ljud, this.rest.length);
    }
    let i = 0;
    for (; i + RAM <= buf.length; i += RAM) this.ram(buf.subarray(i, i + RAM));
    this.rest = buf.slice(i);
  }

  private ram(r: Float32Array): void {
    let s = 0;
    for (let i = 0; i < r.length; i++) s += r[i] * r[i];
    const rms = Math.sqrt(s / r.length);
    this.niva = rms;
    const grans = Math.max(this.o.golv, this.brus * this.o.faktor);
    const tal = rms > grans;
    const kopia = r.slice();
    const ms = (n: number) => (n * RAM * 1000) / RATE;

    if (!this.pagar) {
      // Brusnivån följer tystnaden långsamt (och sjunker snabbare än den stiger).
      if (!tal) this.brus = rms < this.brus ? this.brus * 0.9 + rms * 0.1 : this.brus * 0.995 + rms * 0.005;
      this.bak.push(kopia);
      const max = Math.ceil(this.o.fore / ms(1));
      if (this.bak.length > max) this.bak.shift();
      this.talRam = tal ? this.talRam + 1 : 0;
      // Tre ramar tal i rad (90 ms) startar ett yttrande.
      if (this.talRam >= 3) {
        this.pagar = [...this.bak];
        this.bak = [];
        this.tystRam = 0;
        this.startRam = 0;
      }
      return;
    }
    this.pagar.push(kopia);
    this.startRam++;
    this.tystRam = tal ? 0 : this.tystRam + 1;
    const langd = ms(this.pagar.length);
    if (ms(this.tystRam) >= this.o.tystMs || langd >= this.o.maxMs) {
      const delar = this.pagar;
      this.pagar = null;
      this.talRam = 0;
      // Själva talet, utan ljudet före starten och tystnaden efter.
      const talMs = ms(this.startRam - this.tystRam + 3);
      if (talMs < this.o.minMs) return;
      const n = delar.reduce((a, d) => a + d.length, 0);
      const ut = new Float32Array(n);
      let o = 0;
      for (const d of delar) {
        ut.set(d, o);
        o += d.length;
      }
      this.ut(ut);
    }
  }
}

/** Gör om ljud från valfri samplingsfrekvens till 16 kHz (medelvärde per steg, enkel lågpass). */
export function till16k(ljud: Float32Array, rate: number): Float32Array {
  if (rate === RATE) return ljud;
  const steg = rate / RATE;
  const n = Math.floor(ljud.length / steg);
  const ut = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * steg);
    const b = Math.min(ljud.length, Math.max(a + 1, Math.floor((i + 1) * steg)));
    let s = 0;
    for (let j = a; j < b; j++) s += ljud[j];
    ut[i] = s / (b - a);
  }
  return ut;
}
