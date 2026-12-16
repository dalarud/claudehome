import { describe, expect, it } from 'vitest';
import { MotionDetector, toGray } from './motion';

const W = 64, H = 48;
const frame = (base: number, box?: { x: number; y: number; s: number; v: number }) => {
  const g = new Uint8ClampedArray(W * H).fill(base);
  if (box) for (let y = box.y; y < box.y + box.s; y++) for (let x = box.x; x < box.x + box.s; x++) g[y * W + x] = box.v;
  return g;
};

describe('MotionDetector', () => {
  it('stilla rum ger inget larm', () => {
    const m = new MotionDetector('normal');
    for (let i = 0; i < 40; i++) expect(m.feed(frame(100))).toBe(false);
  });

  it('en lampa som tänds (hela bilden ljusare) räknas inte', () => {
    const m = new MotionDetector('normal');
    for (let i = 0; i < 10; i++) m.feed(frame(80));
    for (let i = 0; i < 10; i++) expect(m.feed(frame(160))).toBe(false);
  });

  it('någon som går genom rummet ger larm efter några bilder', () => {
    const m = new MotionDetector('normal');
    for (let i = 0; i < 10; i++) m.feed(frame(100));
    const hits = [0, 1, 2, 3].map((i) => m.feed(frame(100, { x: 5 + i * 6, y: 10, s: 16, v: 220 })));
    expect(hits).toContain(true);
  });

  it('låg känslighet bryr sig inte om en liten sak', () => {
    const m = new MotionDetector('lag');
    for (let i = 0; i < 10; i++) m.feed(frame(100));
    const hits = [0, 1, 2, 3, 4].map((i) => m.feed(frame(100, { x: 5 + i * 3, y: 10, s: 8, v: 220 })));
    expect(hits).not.toContain(true);
  });

  it('toGray väger färgerna', () => {
    expect([...toGray(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]))]).toEqual([255, 0]);
  });
});
