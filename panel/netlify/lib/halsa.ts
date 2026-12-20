// Kopplingarnas hälsa: vilka inloggningar som håller på att gå ut eller har slutat fungera.
// Ren logik (bedom, nastaPush) plus en liten anteckning om fel som edge-funktionerna gör
// när en tjänst säger nej (noteraFel i halsa-fel.ts). Visas i panelen och blir push till telefonerna.

export type KopplingId = 'ps' | 'st' | 'defa' | 'kia' | 'spotify' | 'resa';
export type HalsaLage = 'ok' | 'snart' | 'ute' | 'fel';

export interface Koppling {
  id: KopplingId;
  namn: string;
  lage: HalsaLage;
  /** En mening till familjen. */
  text: string;
  /** När inloggningen slutar gälla (ms), om den vet det. */
  till: number | null;
  /** Sedan när felet funnits (ms). */
  sedan: number | null;
}

export interface Fel {
  text: string;
  sedan: number;
}

export interface Indata {
  ps: { refreshExp: number } | null;
  st: { kind: 'pat' | 'oauth'; expires: number | null } | null;
  defa: boolean;
  kia: boolean;
  spotify: boolean;
  resa: boolean;
  fel: Partial<Record<KopplingId, Fel>>;
}

export const NAMN: Record<KopplingId, string> = {
  ps: 'PlayStation',
  st: 'SmartThings',
  defa: 'DEFA-laddaren',
  kia: 'Bilen (Kia)',
  spotify: 'Musik (Spotify)',
  resa: 'Trafikverket',
};

const DAG = 24 * 3600_000;
/** Hur långt i förväg en känd utgång varnas. SmartThings personliga nyckel gäller bara ett dygn. */
const FONSTER: Record<string, number> = { ps: 10 * DAG, st: 6 * 3600_000 };

const HUR: Record<KopplingId, string> = {
  ps: 'Logga in igen med en ny npsso under Kopplingar › PlayStation.',
  st: 'Gör kopplingen permanent eller klistra in en ny nyckel under Kopplingar › SmartThings.',
  defa: 'Logga in igen med en sms-kod under Kopplingar › DEFA-laddaren.',
  kia: 'Kontrollera inloggningen under Kopplingar › Bilen (Kia).',
  spotify: 'Logga in igen under Kopplingar › Musik (Spotify).',
  resa: 'Lägg in en ny nyckel under Kopplingar › Trafikverket.',
};

/** "i morgon 10:36", "om 5 dagar (sön 27 dec)". */
export function narText(till: number, now: number): string {
  const tz = 'Europe/Stockholm';
  const dag = (t: number) => new Date(t).toLocaleDateString('sv-SE', { timeZone: tz });
  const kl = new Date(till).toLocaleTimeString('sv-SE', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  if (dag(till) === dag(now)) return `i dag ${kl}`;
  if (dag(till) === dag(now + DAG)) return `i morgon ${kl}`;
  const d = Math.round((till - now) / DAG);
  const datum = new Date(till).toLocaleDateString('sv-SE', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '');
  return `om ${d} dagar (${datum})`;
}

function utgang(id: KopplingId, till: number, now: number, vad: string): Koppling {
  const namn = NAMN[id];
  if (now >= till) return { id, namn, lage: 'ute', text: `${vad} har gått ut. ${HUR[id]}`, till, sedan: till };
  if (till - now <= (FONSTER[id] ?? 7 * DAG)) return { id, namn, lage: 'snart', text: `${vad} går ut ${narText(till, now)}. ${HUR[id]}`, till, sedan: null };
  return { id, namn, lage: 'ok', text: `${vad} gäller till ${new Date(till).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm', day: 'numeric', month: 'short' }).replace(/\./g, '')}.`, till, sedan: null };
}

/** Bedöm alla kopplingar som är inloggade. Ej inloggade tas inte med. */
export function bedom(d: Indata, now: number): Koppling[] {
  const ut: Koppling[] = [];
  const fel = (id: KopplingId): Koppling | null => {
    const f = d.fel[id];
    return f ? { id, namn: NAMN[id], lage: 'fel', text: `${f.text.replace(/\.?$/, '.')} ${HUR[id]}`, till: null, sedan: f.sedan } : null;
  };
  if (d.ps) ut.push(fel('ps') ?? utgang('ps', d.ps.refreshExp, now, 'PlayStation-inloggningen'));
  if (d.st) ut.push(fel('st') ?? (d.st.kind === 'pat' && d.st.expires ? utgang('st', d.st.expires, now, 'SmartThings-nyckeln') : { id: 'st', namn: NAMN.st, lage: 'ok', text: 'Förnyas av sig själv.', till: null, sedan: null }));
  for (const id of ['defa', 'kia', 'spotify', 'resa'] as const) {
    if (!d[id] && !(id === 'spotify' && d.fel.spotify)) continue;
    ut.push(fel(id) ?? { id, namn: NAMN[id], lage: 'ok', text: 'Fungerar.', till: null, sedan: null });
  }
  return ut;
}

/**
 * Nästa push för en koppling, eller null. Steg: 7 och 2 dagar före, när den gått ut, och ett
 * fel som funnits minst en timme. SmartThings dygnsnyckel får bara en push när den gått ut.
 * Nyckeln (steg) sparas så att samma sak bara skickas en gång.
 */
export function nastaPush(k: Koppling, now: number): string | null {
  if (k.lage === 'fel') return k.sedan !== null && now - k.sedan >= 3600_000 ? `${k.id}:fel:${k.sedan}` : null;
  if (k.till === null) return null;
  if (k.lage === 'ute') return `${k.id}:ute:${k.till}`;
  if (k.lage !== 'snart' || k.id === 'st') return null;
  const kvar = k.till - now;
  if (kvar <= 2 * DAG) return `${k.id}:2d:${k.till}`;
  if (kvar <= 7 * DAG) return `${k.id}:7d:${k.till}`;
  return null;
}

export function pushTitel(k: Koppling, now: number): string {
  if (k.lage === 'fel') return `${k.namn} fungerar inte`;
  if (k.lage === 'ute') return `${k.namn}: inloggningen har gått ut`;
  return `${k.namn}: inloggningen går ut ${k.till ? narText(k.till, now) : 'snart'}`;
}
