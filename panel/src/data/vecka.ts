// Veckans sammanfattning: på söndagskvällen räknar panelen ihop veckan ur Dagboken
// och Claude skriver några meningar av det. Bara fakta som panelen själv har.

export interface VeckoRad {
  at: number;
  text: string;
  who: string;
  undone?: boolean;
}

export interface VeckoIndata {
  now: Date;
  journal: VeckoRad[];
  /** "YYYY-MM-DD" → sparade kronor (beräknat, värmeplanen i skuggläge). */
  dailySaved: Record<string, number>;
  starts: { enhet: string; t: number }[];
  /** Kopplingar som behöver något, i klartext. */
  kopplingar: string[];
  /** Värmen styr på riktigt (annars skuggläge). */
  styr: boolean;
}

export interface VeckoFakta {
  rader: string[];
  /** Kort text utan Claude. */
  enkel: string;
}

/** ISO-veckans nyckel, t.ex. "2026-v51". */
export function veckoNyckel(d: Date): string {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dag = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dag);
  const ar = t.getUTCFullYear();
  const v = Math.ceil(((t.getTime() - Date.UTC(ar, 0, 1)) / 86_400_000 + 1) / 7);
  return `${ar}-v${String(v).padStart(2, '0')}`;
}

/** Söndag 19–23, en gång per vecka. */
export function dagsForVeckan(now: Date, sagd: string | undefined): boolean {
  return now.getDay() === 0 && now.getHours() >= 19 && sagd !== veckoNyckel(now);
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ggr = (n: number) => (n === 1 ? 'en gång' : `${n} gånger`);

export function veckoFakta(i: VeckoIndata): VeckoFakta {
  const fran = i.now.getTime() - 7 * 86_400_000;
  const rader = i.journal.filter((r) => r.at >= fran && r.at <= i.now.getTime());
  const vem = (r: VeckoRad) => r.who.split(' · ')[0];
  const ut: string[] = [];

  ut.push(`Dagboken fick ${rader.length} rader de senaste sju dagarna.`);

  const rutiner = rader.filter((r) => vem(r) === 'Rutin');
  if (rutiner.length) {
    const per = new Map<string, number>();
    for (const r of rutiner) {
      const namn = r.who.split(' · ')[1] ?? '';
      per.set(namn, (per.get(namn) ?? 0) + 1);
    }
    ut.push(`Rutiner körde ${ggr(rutiner.length)}: ${[...per].map(([n, c]) => `${n} ${ggr(c)}`).join(', ')}.`);
  }

  const claude = rader.filter((r) => r.who.startsWith('Claude') || r.who === 'I samtalet');
  if (claude.length) ut.push(`Claude gjorde ${ggr(claude.length)} något efter familjens ja.`);

  const angrat = rader.filter((r) => r.undone).length;
  if (angrat) ut.push(`Familjen ångrade ${ggr(angrat)}.`);

  const ps = rader.filter((r) => vem(r) === 'PlayStation' && /min/.test(r.text));
  if (ps.length) {
    let plus = 0;
    let minus = 0;
    for (const r of ps) {
      const m = r.text.match(/(\d+)\s*min/);
      if (!m) continue;
      if (/mindre|tog|drogs|−|-\s*\d/.test(r.text)) minus += Number(m[1]);
      else plus += Number(m[1]);
    }
    ut.push(`Speltiden ändrades ${ggr(ps.length)}${plus ? `, sammanlagt ${plus} min mer` : ''}${minus ? ` och ${minus} min mindre` : ''}.`);
  }

  const starter = i.starts.filter((s) => s.t >= fran);
  if (starter.length) {
    const per = new Map<string, number>();
    for (const s of starter) per.set(s.enhet, (per.get(s.enhet) ?? 0) + 1);
    ut.push(`Maskiner som startades: ${[...per].map(([n, c]) => `${n} ${ggr(c)}`).join(', ')}.`);
  }

  let kr = 0;
  let dagar = 0;
  for (let d = 0; d < 7; d++) {
    const v = i.dailySaved[iso(new Date(i.now.getTime() - d * 86_400_000))];
    if (typeof v === 'number') {
      kr += v;
      dagar++;
    }
  }
  if (dagar) ut.push(`Värmeplanen ${i.styr ? 'sparade' : 'hade sparat (skuggläge, pumpen styrs inte än)'} ungefär ${Math.round(kr)} kr på ${dagar} dagar, beräknat.`);

  const larm = rader.filter((r) => vem(r) === 'Larmet' && /gick/.test(r.text)).length;
  if (larm) ut.push(`Larmet gick ${ggr(larm)}.`);

  if (i.kopplingar.length) ut.push(`Kopplingar som behöver något: ${i.kopplingar.join('; ')}.`);

  const enkel = [
    `Veckan i huset: ${rader.length} rader i Dagboken`,
    rutiner.length ? `rutinerna körde ${ggr(rutiner.length)}` : '',
    starter.length ? `${starter.length} maskinstarter` : '',
    dagar ? `värmeplanen ${i.styr ? 'sparade' : 'hade sparat'} cirka ${Math.round(kr)} kr` : '',
  ]
    .filter(Boolean)
    .join(', ') + '.' + (i.kopplingar.length ? ` Att göra: ${i.kopplingar[0]}.` : '');
  return { rader: ut, enkel };
}
