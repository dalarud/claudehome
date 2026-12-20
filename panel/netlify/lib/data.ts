// Panelens sparade läge på servern: sammanslagning av ändringar från flera skärmar.
// Ren logik utan lagring, så att den går att testa (data.ts i edge-functions sparar).
//
// Dokumentet är en platt karta nyckel → värde (Dagboken, behörigheter, enheter, upplägget …).
// En skärm skickar bara de nycklar den ändrat. Den som skriver sist vinner per nyckel, utom
// Dagboken, som slås ihop rad för rad så att ingen skärms rader försvinner.

export type Doc = Record<string, unknown>;

export interface Rad {
  id: string;
  at: number;
  undone?: boolean;
  [k: string]: unknown;
}

export const DAGBOK_MAX = 300;
/** Största dokument som tas emot (tecken JSON). Lagringen tar 2 MB per värde. */
export const MAX_STORLEK = 1_500_000;
/** Så många dagliga kopior sparas. */
export const KOPIOR_DAGAR = 14;
/** Så många kopior från enheter (före första synk, före återställning). */
export const KOPIOR_ENHET = 10;

/**
 * Dagboken: skärmens lista gäller, plus serverns rader som skärmen inte kände till
 * (`kanda` = id:n skärmen senast fick från servern). En rad som ångrats någonstans
 * förblir ångrad.
 */
export function slaIhopDagbok(server: Rad[], skarm: Rad[], kanda: string[]): Rad[] {
  const kand = new Set(kanda);
  const srv = new Map(server.map((r) => [r.id, r]));
  const ut = new Map<string, Rad>();
  for (const r of skarm) {
    const s = srv.get(r.id);
    ut.set(r.id, s?.undone && !r.undone ? { ...r, undone: true } : r);
  }
  for (const r of server) if (!ut.has(r.id) && !kand.has(r.id)) ut.set(r.id, r);
  return [...ut.values()].sort((a, b) => a.at - b.at).slice(-DAGBOK_MAX);
}

/** Lägg skärmens ändringar på serverns dokument. */
export function tillampa(doc: Doc, satt: Doc, bort: string[] = [], kanda: string[] = []): Doc {
  const ut: Doc = { ...doc };
  for (const [k, v] of Object.entries(satt)) {
    if (k === 'journal' && Array.isArray(v)) ut.journal = slaIhopDagbok(Array.isArray(doc.journal) ? (doc.journal as Rad[]) : [], v as Rad[], kanda);
    else ut[k] = v;
  }
  for (const k of bort) delete ut[k];
  return ut;
}

/** Datum i Stockholm, ÅÅÅÅ-MM-DD. */
export function dagSthlm(t: number): string {
  return new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });
}

export interface Kopia {
  id: string;
  at: number;
  typ: 'dag' | 'enhet' | 'fore';
  text: string;
  storlek: number;
  rader: number;
}

/** Vilka kopior som ska bort: äldre dagskopior än 14 dagar, fler än 10 enhetskopior. */
export function rensaKopior(lista: Kopia[]): { kvar: Kopia[]; bort: string[] } {
  const dag = lista.filter((k) => k.typ === 'dag').sort((a, b) => b.at - a.at);
  const ovr = lista.filter((k) => k.typ !== 'dag').sort((a, b) => b.at - a.at);
  const kvar = [...dag.slice(0, KOPIOR_DAGAR), ...ovr.slice(0, KOPIOR_ENHET)].sort((a, b) => b.at - a.at);
  const ids = new Set(kvar.map((k) => k.id));
  return { kvar, bort: lista.filter((k) => !ids.has(k.id)).map((k) => k.id) };
}

export function rader(doc: Doc): number {
  return Array.isArray(doc.journal) ? doc.journal.length : 0;
}
