// Vad som sades: väckningsordet "Hej Claude", ja och nej. Ren logik, testas i ord.test.ts.
//
// Taligenkänningen hör "Claude" på många sätt (Klaude, Clarde, Klod, Cloud …), så
// väckningsordet matchas löst – men bara i början av det som sades, efter ett "hej".

/** Små bokstäver, utan skiljetecken, ett mellanslag mellan orden. */
export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[.,!?;:"”“'’()\-–—…]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const HALSNING = new Set(['hej', 'hey', 'hei', 'hejsan', 'hallå', 'halla', 'okej', 'ok', 'a', 'ä', 'eh', 'äh']);

/** Låter ordet som "Claude"? */
export function arClaude(ord: string): boolean {
  const w = ord.toLowerCase().replace(/[^a-zåäöé]/g, '');
  if (!w) return false;
  if (/^(claude|claud|claudes|klaude|klaud|klod|klodd|klåd|klådd|clode|clod|cloud|clouds|claudi|claudio|claudia|klaudi|glod|glåd|clarde|klarde|clawd|klåde|kloud)$/.test(w)) return true;
  // Kl/Cl + en "å"-vokal + d (Klaud, Clåd, Klode …).
  return /^[ck]l(au|åu|ou|oa|å|o|ar)dd?e?$/.test(w);
}

export interface Vackning {
  /** Väckningsordet sades. */
  vaken: boolean;
  /** Det som sades efter väckningsordet (kan vara tomt). */
  resten: string;
}

/**
 * "Hej Claude, starta tvätten" → vaken, resten "starta tvätten".
 * Väckningsordet ska komma bland de tre första orden och följa på en hälsning
 * (eller stå allra först), så att ett "claude" mitt i en mening inte väcker.
 */
export function vackning(text: string): Vackning {
  const raw = text.trim();
  const ord = norm(raw).split(' ').filter(Boolean);
  for (let i = 0; i < Math.min(ord.length, 3); i++) {
    if (!arClaude(ord[i])) continue;
    const fore = ord.slice(0, i);
    if (fore.length && !fore.every((w) => HALSNING.has(w))) continue;
    // Utan hälsning: bara "Claude, …" (kommatecken eller utrop efter) eller ett kort tilltal.
    if (!fore.length && ord.length > 2 && !/^\s*\S+[,.!?]/.test(raw)) continue;
    // Resten i originalform: hoppa över så många ord som väckningen tog.
    const delar = raw.split(/\s+/);
    const resten = delar
      .slice(i + 1)
      .join(' ')
      .replace(/^[,.!?;:\s]+/, '')
      .trim();
    return { vaken: true, resten };
  }
  return { vaken: false, resten: '' };
}

/** Ja eller nej på en fråga, annars null. */
export function jaNej(text: string): 'ja' | 'nej' | null {
  const t = norm(text);
  if (!t) return null;
  if (/^(nej|nä|näe|nope|avbryt|stopp|låt bli|strunta i det|inte nu|vänta)( |$)/.test(t)) return 'nej';
  if (/^(ja|japp|jajamän|jo|absolut|gör det|kör|kör på|okej|ok|visst|gärna|det stämmer|ja tack|yes)( |$)/.test(t) && t.split(' ').length <= 5) return 'ja';
  // "Ja, gör det" hörs ibland som "jag gör det"; "jag" ensamt räknas inte.
  if (/^(jag gör det|ja men gör det|gör så|kör på det|det går bra|det är bra)$/.test(t)) return 'ja';
  return null;
}
