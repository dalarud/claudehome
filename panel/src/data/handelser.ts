// Händelser: panelen avgör när något är värt att säga, Claude formulerar en mening.
//
// Varje händelse har ett id per dag så att den bara sägs en gång, fakta som Claude får
// (och inget annat), och en färdig text som används utan Claude eller om Claude inte svarar.

import { cheapestWindow, windowText, type PrisFakta } from './fakta';

export interface Handelse {
  /** Unikt per dag, t.ex. "dyr-17". */
  id: string;
  fakta: string;
  text: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

export interface HandelseLage {
  now: Date;
  today: number[] | null;
  tomorrow: number[] | null;
  pris: PrisFakta;
  /** Utetemperatur per timme från midnatt i dag (48 h). */
  ute: number[] | null;
  /** Maskiner som går nu. */
  igang: string[];
  /** Familjen vill bli påmind om källarfläkten när elen är billig (den slås bara på för hand). */
  flakt?: boolean;
}

/** Högst ett par om dagen; den viktigaste först. */
export function handelser(l: HandelseLage): Handelse[] {
  const out: Handelse[] = [];
  const h = l.now.getHours();
  const p = l.pris;

  // 1. En dyr topp börjar inom två timmar.
  if (p.dagMedel !== null && l.today) {
    for (let k = h + 1; k <= h + 2 && k < 24; k++) {
      const v = l.today[k];
      const prev = l.today[k - 1];
      if (v >= 150 && v >= p.dagMedel * 1.5 && prev < v * 0.8) {
        let end = k;
        while (end + 1 < 24 && l.today[end + 1] >= p.dagMedel * 1.4) end++;
        const max = Math.round(Math.max(...l.today.slice(k, end + 1)));
        const disk = cheapestWindow(l.now, l.today, l.tomorrow, 3, { withinH: 24 });
        out.push({
          id: `dyr-${k}`,
          fakta: `Elen blir dyr kl. ${pad(k)}–${pad((end + 1) % 24)}, upp till ${max} öre/kWh (dagens medel ${p.dagMedel} öre). ${l.igang.length ? `Igång nu: ${l.igang.join(', ')}.` : ''} Billigast för disken: ${disk ? windowText(disk, l.now) : 'okänt'}.`,
          text: `Elen blir dyr ${pad(k)}–${pad((end + 1) % 24)} (upp till ${max} öre). Vänta gärna med disk och tvätt${disk ? ` till ${windowText(disk, l.now)}` : ''}.`,
        });
        break;
      }
    }
  }

  // 2. Morgondagens priser har kommit och skiljer sig tydligt från i dag.
  if (p.imorgon && p.dagMedel !== null && h >= 13) {
    const diff = p.imorgon.medel - p.dagMedel;
    if (Math.abs(diff) >= 30 && Math.abs(diff) / Math.max(p.dagMedel, 1) >= 0.25) {
      const dyrare = diff > 0;
      out.push({
        id: 'imorgon',
        fakta: `Morgondagens elpris: medel ${p.imorgon.medel} öre mot ${p.dagMedel} öre i dag. Billigast i morgon ${pad(p.imorgon.min.hour)}–${pad((p.imorgon.min.hour + 1) % 24)} (${Math.round(p.imorgon.min.ore)} öre), dyrast ${pad(p.imorgon.max.hour)}–${pad((p.imorgon.max.hour + 1) % 24)} (${Math.round(p.imorgon.max.ore)} öre).`,
        text: dyrare
          ? `I morgon blir elen dyrare (medel ${p.imorgon.medel} öre mot ${p.dagMedel} i dag). Kör gärna det som kan i kväll eller i natt.`
          : `I morgon blir elen billigare (medel ${p.imorgon.medel} öre mot ${p.dagMedel} i dag). Vänta gärna med tvätten till dess.`,
      });
    }
  }

  // 3. Riktigt kallt i natt.
  if (l.ute && h >= 15 && h <= 21) {
    const natt = l.ute.slice(22, 31).filter((x) => typeof x === 'number');
    const min = natt.length ? Math.min(...natt) : null;
    if (min !== null && min <= -12) {
      out.push({
        id: 'kallt',
        fakta: `Det blir ${Math.round(min)}° ute i natt. Värmeplanen tar hänsyn till det; elpatronen ska undvikas.`,
        text: `Det blir ${Math.round(min)}° i natt. Stäng gärna dörren till källaren och dra för gardinerna.`,
      });
    }
  }
  // 4. Billig el på dagen: påminn om källarfläkten. Den slås aldrig på automatiskt.
  if (l.flakt && l.today && p.nu !== null && p.dagMedel !== null && h >= 7 && h <= 20) {
    const sorted = [...l.today.slice(7, 21)].sort((a, b) => a - b);
    const billig = sorted[2] ?? sorted[0];
    if (p.nu <= billig && p.nu <= p.dagMedel * 0.8) {
      out.push({
        id: 'flakt',
        fakta: `Elen är billig nu: ${Math.round(p.nu)} öre/kWh (dagens medel ${p.dagMedel} öre). Källarens värmefläkt (2000 W) slås bara på för hand; den får aldrig slås på automatiskt.`,
        text: `Elen är billig nu (${Math.round(p.nu)} öre). Vill ni värma källaren är det ett bra läge att slå på fläkten, för hand.`,
      });
    }
  }
  return out;
}
