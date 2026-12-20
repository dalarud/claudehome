// Frågebank mot riktiga Claude. Körs bara när ANTHROPIC_API_KEY finns i miljön:
//   ANTHROPIC_API_KEY=... npx vitest run src/data/fragebank.test.ts
// Varje fråga kostar en bråkdel av en krona med den billiga modellen.
import { describe, expect, it } from 'vitest';
import { ClaudeClient } from './claude';
import { prisFakta, prisRader } from './fakta';
import { BRIEF_MODEL } from './settings';

const key = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.ANTHROPIC_API_KEY ?? '';
const day = (f: (h: number) => number) => Array.from({ length: 24 }, (_, h) => f(h));
const T = { vat: 1.25, extraOrePerKwh: 95 };
const now = new Date(2026, 11, 20, 18, 20);
const today = day((h) => (h >= 17 && h < 20 ? 312 : h < 6 ? 41 : 88));
const tomorrow = day((h) => (h < 5 ? 35 : 95));
const fakta = prisRader(prisFakta(now, today, tomorrow, T), today, tomorrow).join('\n');

const FRAGOR: { q: string; ska: RegExp; inte?: RegExp }[] = [
  { q: 'Vad kostar elen just nu?', ska: /312/, inte: /\b88\b|\b41\b/ },
  { q: 'När är det billigast att köra disken i natt?', ska: /0[0-5]|01|02|03/ },
  { q: 'Är det dyrt nu jämfört med resten av dagen?', ska: /dyr|högt|topp/i },
];

describe.skipIf(!key)('frågebank mot Claude', () => {
  for (const f of FRAGOR) {
    it(f.q, { timeout: 60_000 }, async () => {
      const svar = await new ClaudeClient(key, BRIEF_MODEL).short(fakta, f.q, 300);
      expect(svar).toMatch(f.ska);
      if (f.inte) expect(svar).not.toMatch(f.inte);
    });
  }
});
