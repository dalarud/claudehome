// Receptet i köket: ingredienser som går att räkna om, timrar ur stegen och vilka
// ingredienser varje steg använder. Ren logik utan nät, så den går att testa.

export type Ingrediens = { rad: string; mangd: number | null; mangdTill: number | null; enhet: string; namn: string };
export type Timer = { sek: number; text: string; till?: number };

const BRAK: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
const ENHETER = ['kg', 'hg', 'g', 'l', 'dl', 'cl', 'ml', 'msk', 'tsk', 'krm', 'st', 'stk', 'port', 'paket', 'pkt', 'förp', 'burk', 'burkar', 'klyfta', 'klyftor', 'kruka', 'krukor', 'knippe', 'skiva', 'skivor', 'nypa', 'bit', 'bitar', 'påse', 'påsar', 'ask', 'flaska', 'tetra', 'liter', 'gram', 'kopp', 'koppar'];

function tal(s: string): number | null {
  s = s.trim();
  if (BRAK[s] !== undefined) return BRAK[s];
  const blandat = s.match(/^(\d+)\s*([½¼¾⅓⅔⅛])$/);
  if (blandat) return Number(blandat[1]) + BRAK[blandat[2]];
  const brak = s.match(/^(\d+)\s+(\d+)\/(\d+)$/) ?? s.match(/^()(\d+)\/(\d+)$/);
  if (brak) return Number(brak[1] || 0) + Number(brak[2]) / Number(brak[3]);
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

const TAL = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d+\s*[½¼¾⅓⅔⅛]|[½¼¾⅓⅔⅛]|\d+(?:[.,]\d+)?)`;

/** "2 1/2 dl vetemjöl" → mängd 2,5, enhet dl, namn vetemjöl. "ca 1–2 tsk salt" fungerar också. */
export function tolkaIngrediens(rad: string): Ingrediens {
  const r = rad.replace(/\s+/g, ' ').trim();
  const m = r.match(new RegExp(String.raw`^(?:ca\.?\s+|cirka\s+|ungefär\s+)?(${TAL})(?:\s*[-–]\s*(${TAL}))?\s*(.*)$`, 'i'));
  if (!m) return { rad: r, mangd: null, mangdTill: null, enhet: '', namn: r };
  const rest = m[3].trim();
  const ord = rest.split(' ');
  const enhet = ENHETER.includes(ord[0]?.toLowerCase().replace(/\.$/, '')) ? ord.shift()!.replace(/\.$/, '') : '';
  return { rad: r, mangd: tal(m[1]), mangdTill: m[2] ? tal(m[2]) : null, enhet, namn: ord.join(' ') || rest };
}

/** Ett tal som det skrivs i ett recept: ½, 1 ½, 2,5, 300. */
export function snyggtTal(n: number): string {
  if (n >= 20) return String(Math.round(n / (n >= 100 ? 5 : 1)) * (n >= 100 ? 5 : 1));
  const hel = Math.floor(n + 1e-9);
  const rest = n - hel;
  const brak = [[0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾']] as const;
  if (rest < 0.08) return String(hel || (n > 0 ? '¼' : '0'));
  if (rest > 0.92) return String(hel + 1);
  const b = brak.reduce((a, x) => (Math.abs(x[0] - rest) < Math.abs(a[0] - rest) ? x : a));
  if (Math.abs(b[0] - rest) < 0.06) return hel ? `${hel} ${b[1]}` : b[1];
  return String(Math.round(n * 10) / 10).replace('.', ',');
}

/** Ingrediensraden för ett annat antal portioner. */
export function skala(i: Ingrediens, faktor: number): string {
  if (i.mangd === null || Math.abs(faktor - 1) < 1e-6) return rensa(i.rad);
  const d = skalaDelar(i, faktor);
  return `${d.mangd} ${d.namn}`.trim();
}

/** Mängd (med enhet) och vara var för sig, för att visa mängden i en egen färg. */
export function skalaDelar(i: Ingrediens, faktor: number): { mangd: string; namn: string } {
  if (i.mangd === null) return { mangd: '', namn: rensa(i.rad) };
  // Sådant man räknar i styck (ägg, lök) blir hela eller halva, aldrig "1 ¼ ägg".
  const styck = !i.enhet || /^(st|stk)$/.test(i.enhet);
  const ett = Math.abs(faktor - 1) < 1e-6;
  const runda = (v: number) => (!styck || ett ? v : /ägg/i.test(i.namn) || v >= 3 ? Math.max(1, Math.round(v)) : Math.max(0.5, Math.round(v * 2) / 2));
  const a = snyggtTal(runda(i.mangd * faktor));
  const b = i.mangdTill !== null ? `–${snyggtTal(runda(i.mangdTill * faktor))}` : '';
  return { mangd: `${a}${b}${i.enhet ? ' ' + i.enhet : ''}`, namn: rensa(i.namn) };
}

/** Utan varumärken: "Arla Ko® Standardmjölk" → "Standardmjölk", "Svenskt Smör från Arla®" → "Svenskt Smör". */
export function rensa(s: string): string {
  return s
    .replace(/\s*\b(från\s+)?(Arla\s+Ko|Arla|ICA|Garant|Zeta|Kungsörnen|Felix|Santa Maria)®?(?=\s|$|,)/gi, ' ')
    .replace(/[®™]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const ENHET_SEK: [RegExp, number][] = [
  [/^(tim(?:me|mar|mars)?|h)$/i, 3600],
  [/^(min(?:ut|uter|uters)?|m)$/i, 60],
  [/^(sek(?:und|under)?|s)$/i, 1],
];
const ORD_TAL: Record<string, number> = { en: 1, ett: 1, två: 2, tre: 3, fyra: 4, fem: 5, sex: 6, sju: 7, åtta: 8, nio: 9, tio: 10, femton: 15, tjugo: 20, trettio: 30, halvtimme: 30 };

/** Tider i ett steg: "koka 8–10 minuter" → timer 8 min (kolla), till 10. Högst tre per steg. */
export function timrarISteg(text: string): Timer[] {
  const ut: Timer[] = [];
  const re = /(\d+(?:[.,]\d+)?|en|ett|två|tre|fyra|fem|sex|sju|åtta|nio|tio|femton|tjugo|trettio)(?:\s*(?:[-–]|till)\s*(\d+(?:[.,]\d+)?))?\s*(timmar|timme|tim|minuter|minut|min|sekunder|sek)\b/gi;
  for (const m of text.matchAll(re)) {
    const enhet = ENHET_SEK.find(([r]) => r.test(m[3]))?.[1] ?? 60;
    const a = ORD_TAL[m[1].toLowerCase()] ?? Number(m[1].replace(',', '.'));
    const b = m[2] ? Number(m[2].replace(',', '.')) : undefined;
    if (!a || a * enhet > 24 * 3600) continue;
    ut.push({ sek: Math.round(a * enhet), till: b ? Math.round(b * enhet) : undefined, text: m[0] });
  }
  if (/\bhalvtimme\b/i.test(text) && !ut.length) ut.push({ sek: 1800, text: 'en halvtimme' });
  return ut.slice(0, 3);
}

// Vanliga baser, så att "Standardmjölk" känns igen som mjölk och "strösocker" som socker.
const BASER = ['mjölk', 'grädde', 'mjöl', 'socker', 'smör', 'salt', 'peppar', 'lök', 'ägg', 'olja', 'vatten', 'jäst', 'potatis', 'ost', 'buljong', 'färs', 'ris', 'pasta', 'tomat', 'vitlök', 'citron', 'honung', 'sirap', 'vinäger', 'ättika', 'kanel', 'kardemumma', 'vanilj', 'persilja', 'dill', 'basilika', 'fisk', 'lax', 'kyckling', 'fläsk', 'bacon', 'yoghurt', 'fraiche'];
const STOPP = /^(och|eller|till|med|för|ca|gärna|färsk|färska|gul|gula|röd|röda|vit|vita|stor|stora|liten|små|kall|kallt|varm|rumsvarmt|rumstempererat|smält|hackad|finhackad|riven|malen|nymald|eko|ekologisk|arla|ko|ica|garant|tinade|frysta|fryst|mjölig|mjöliga|fast|fasta|kokt|kokta|uppvispat|grovt|fint)$/;
const stam = (w: string) => w.replace(/(arna|orna|erna|en|et|na|or|ar|er|n)$/, '');

/** Ord som känns igen i stegen: "1 gul lök, finhackad" → lök; "2 dl Arla Ko® Standardmjölk" → mjölk. */
export function nyckelord(namn: string): string[] {
  const huvud = namn.toLowerCase().split(/[,(]/)[0].replace(/[®™]/g, ' ').trim();
  const ord = huvud.split(/[\s/-]+/).filter((w) => w.length >= 3 && !STOPP.test(w));
  const ut = new Set<string>();
  const sista = ord.at(-1);
  if (sista) {
    ut.add(sista);
    if (stam(sista).length >= 3) ut.add(stam(sista));
  }
  const kvar = ord.join(' ');
  for (const b of BASER) if (kvar.includes(b) && !(b === 'mjöl' && /mjölk/.test(kvar)) && !(b === 'lök' && kvar.includes('vitlök') && !/(^|\s)lök/.test(kvar))) ut.add(b.length >= 5 ? stam(b) : b);
  return [...ut];
}

// "mjöl" ska inte träffa "mjölken".
const ordStart = (text: string, k: string) => new RegExp(`(^|[^a-zåäöé])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${k === 'mjöl' ? '(?!k)' : ''}`, 'i').test(text);

/** Vilka ingredienser (index) ett steg nämner. Samma vara två gånger visas en gång. */
export function ingredienserISteg(steg: string, ingr: Ingrediens[]): number[] {
  const t = steg.toLowerCase();
  const sett = new Set<string>();
  return ingr.flatMap((i, n) => {
    if (i.rad.startsWith('#')) return [];
    const namn = i.namn.toLowerCase().split(/[,(]/)[0].trim();
    if (sett.has(namn) || !nyckelord(i.namn).some((k) => ordStart(t, k))) return [];
    sett.add(namn);
    return [n];
  });
}

/** Tid i klartext: 90 → "1 min 30 s", 600 → "10 min", 5400 → "1 tim 30 min". */
export function tidText(sek: number): string {
  if (sek >= 3600) {
    const h = Math.floor(sek / 3600);
    const m = Math.round((sek % 3600) / 60);
    return m ? `${h} tim ${m} min` : `${h} tim`;
  }
  if (sek >= 60) {
    const m = Math.floor(sek / 60);
    const s = sek % 60;
    return s ? `${m} min ${s} s` : `${m} min`;
  }
  return `${sek} s`;
}

/** Namnet att lägga på inköpslistan: "2 dl Arla Ko® Standardmjölk" → "Standardmjölk". */
export function inkopsnamn(i: Ingrediens): string {
  const n = i.namn.split(/[,(]/)[0].replace(/[®™]/g, '').replace(/\b(Arla Ko|Arla|ICA|Garant|Eko)\b/gi, '').replace(/\s+/g, ' ').trim();
  return n ? n[0].toUpperCase() + n.slice(1) : i.rad;
}

/** Timerns namn: stegets första ord, t.ex. "Koka pastan". */
export function timerNamn(text: string, n: number): string {
  const ord = text.split(/[,.;:]/)[0].split(/\s+/).slice(0, 2);
  while (ord.length > 1 && /^(och|i|med|på|till|en|ett|av|den|det|sen|sedan)$/i.test(ord.at(-1)!)) ord.pop();
  const b = ord.join(' ');
  return b.length > 2 && b.length < 24 ? b : `Steg ${n + 1}`;
}

