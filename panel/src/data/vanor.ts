// Vanor: panelen ser när maskinerna brukar startas och föreslår en rutin.
//
// Bara räkning på det som hänt (när en maskin gick igång), inga gissningar.
// Förslaget blir en vanlig rutin som familjen säger ja eller nej till.

import type { Forslag, Rutin } from './rutiner';

export interface Start {
  enhet: string;
  t: number;
}

const DAGAR = ['söndagar', 'måndagar', 'tisdagar', 'onsdagar', 'torsdagar', 'fredagar', 'lördagar'];
const pad = (n: number) => String(n).padStart(2, '0');

/** Maskiner där det spelar roll när de går (inte tv eller högtalare). */
export const VANE_KINDS = new Set(['tvatt', 'tork', 'disk']);

export function vanor(starts: Start[], now: Date, rutiner: Rutin[], dyraTimmar: (h: number) => boolean = (h) => h >= 7 && h < 21): Forslag[] {
  const since = now.getTime() - 28 * 86_400_000;
  const per = new Map<string, Date[]>();
  for (const s of starts) if (s.t >= since) per.set(s.enhet, [...(per.get(s.enhet) ?? []), new Date(s.t)]);
  const out: Forslag[] = [];
  for (const [enhet, ds] of per) {
    if (ds.length < 4) continue;
    // Finns redan en rutin som nämner maskinen, föreslå inget nytt.
    if (rutiner.some((r) => r.namn.includes(enhet) || r.gor.some((a) => (a.typ === 'saga' && a.text.includes(enhet)) || (a.typ === 'knapp' && a.enhet === enhet)))) continue;
    const dyra = ds.filter((d) => dyraTimmar(d.getHours()));
    if (dyra.length / ds.length < 0.6) continue;
    const hours = ds.map((d) => d.getHours()).sort((a, b) => a - b);
    const median = hours[Math.floor(hours.length / 2)];
    const byDay = new Map<number, number>();
    for (const d of ds) byDay.set(d.getDay(), (byDay.get(d.getDay()) ?? 0) + 1);
    const [topDay, topN] = [...byDay].sort((a, b) => b[1] - a[1])[0];
    const dagText = topN >= 3 && topN / ds.length >= 0.5 ? `, oftast på ${DAGAR[topDay]}` : '';
    const lower = enhet[0].toLowerCase() + enhet.slice(1);
    out.push({
      id: `vana-${enhet}`,
      rubrik: `${enhet} brukar gå när elen är dyr`,
      sag: `${enhet} har startats ${ds.length} gånger de senaste fyra veckorna, ${dyra.length} av dem mellan 07 och 21, ofta runt kl. ${pad(median)}${dagText}.`,
      forslag: `Ska panelen säga till när elen är som billigast efter kl. ${pad(median)}, så att ${lower} kan startas då?`,
      ja: 'Ja, säg till',
      rutin: {
        namn: `Billigast för ${lower}`,
        egnaOrd: '',
        nar: { typ: 'billigast', fran: `${pad(median)}:00`, till: '23:00' },
        om: [{ typ: 'igang', enhet, ja: false }],
        gor: [{ typ: 'saga', text: `Nu är elen som billigast i kväll – bra läge att starta ${lower}.` }],
        av: 'Förslag',
      },
    });
  }
  return out;
}
