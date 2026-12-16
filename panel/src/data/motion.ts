// Rörelsevakt för iPadens kamera. Ren logik utan DOM, så att den går att testa:
// små gråskalebilder jämförs mot en långsamt uppdaterad bakgrund. Ljusskiften
// (en lampa tänds, molnet drar förbi) ändrar hela bilden lika mycket och räknas inte.

export type Sensitivity = 'lag' | 'normal' | 'hog';

const SHARE: Record<Sensitivity, number> = { lag: 0.06, normal: 0.03, hog: 0.015 };

export class MotionDetector {
  private bg: Float32Array | null = null;
  private hits = 0;
  private frames = 0;

  constructor(private sens: Sensitivity = 'normal', private needed = 3, private warmup = 8) {}

  /** Gråskala 0–255 per pixel. Svarar true när rörelse setts i flera bilder i rad. */
  feed(gray: Uint8ClampedArray | number[]): boolean {
    const n = gray.length;
    if (!this.bg || this.bg.length !== n) {
      this.bg = Float32Array.from(gray);
      this.frames = 0;
      return false;
    }
    this.frames++;
    // Hela bildens ljusskifte dras bort först.
    let shift = 0;
    for (let i = 0; i < n; i++) shift += gray[i] - this.bg[i];
    shift /= n;
    let changed = 0;
    for (let i = 0; i < n; i++) if (Math.abs(gray[i] - this.bg[i] - shift) > 28) changed++;
    for (let i = 0; i < n; i++) this.bg[i] = this.bg[i] * 0.9 + gray[i] * 0.1;
    if (this.frames < this.warmup) return false;
    this.hits = changed / n > SHARE[this.sens] ? this.hits + 1 : 0;
    if (this.hits >= this.needed) {
      this.hits = 0;
      return true;
    }
    return false;
  }

  reset(): void {
    this.bg = null;
    this.hits = 0;
  }
}

/** RGBA → gråskala. */
export function toGray(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length / 4);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) out[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  return out;
}
