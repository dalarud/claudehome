import { describe, expect, it } from 'vitest';
import { RATE, Tal, till16k } from './tal';

const tyst = (ms: number, niva = 0.002) => Float32Array.from({ length: (RATE * ms) / 1000 }, () => (Math.random() * 2 - 1) * niva);
const ton = (ms: number, niva = 0.2) => Float32Array.from({ length: (RATE * ms) / 1000 }, (_, i) => Math.sin(i / 3) * niva);

describe('röstdetektorn', () => {
  it('hittar ett yttrande mellan tystnader, med lite ljud före', () => {
    const ut: Float32Array[] = [];
    const t = new Tal((l) => ut.push(l));
    for (const d of [tyst(1000), ton(1200), tyst(1200)]) for (let i = 0; i < d.length; i += 512) t.mata(d.subarray(i, i + 512));
    expect(ut).toHaveLength(1);
    const ms = (ut[0].length / RATE) * 1000;
    expect(ms).toBeGreaterThan(1200);
    expect(ms).toBeLessThan(1200 + 300 + 800 + 60);
  });

  it('struntar i korta smällar och jämnt brus', () => {
    const ut: Float32Array[] = [];
    const t = new Tal((l) => ut.push(l));
    for (const d of [tyst(800), ton(150), tyst(1500), tyst(3000, 0.006)]) t.mata(d);
    expect(ut).toHaveLength(0);
  });

  it('delar upp två meningar med paus emellan', () => {
    const ut: Float32Array[] = [];
    const t = new Tal((l) => ut.push(l));
    for (const d of [tyst(500), ton(800), tyst(1000), ton(900), tyst(1000)]) t.mata(d);
    expect(ut).toHaveLength(2);
  });

  it('klipper ett långt yttrande vid max', () => {
    const ut: Float32Array[] = [];
    const t = new Tal((l) => ut.push(l), { maxMs: 3000 });
    t.mata(tyst(500));
    t.mata(ton(5000));
    expect(ut.length).toBeGreaterThanOrEqual(1);
  });

  it('omsampling 48 → 16 kHz', () => {
    expect(till16k(new Float32Array(48000), 48000)).toHaveLength(16000);
  });
});
