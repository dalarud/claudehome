// Det som delas från telefonen och inte är ett recept: Spotify-länkar, platser från
// Kartor, bilder och tider i fri text ("vi ska hit i morgon kl 10").
// Rena funktioner utan nätverk, så att de går att testa (och används både av servern och panelen).

import type { Plats, SpotifyLank } from './recept.ts';

const SLAG = ['track', 'album', 'playlist', 'artist', 'episode', 'show'] as const;

/** open.spotify.com/track/… (eller spotify:track:…) → Spotify-uri. Titeln fylls i av servern. */
export function spotifyLank(s: string): Omit<SpotifyLank, 'titel'> | null {
  const uri = s.match(/spotify:(track|album|playlist|artist|episode|show):([A-Za-z0-9]{10,40})/);
  if (uri) return { uri: uri[0], slag: uri[1] as SpotifyLank['slag'], url: `https://open.spotify.com/${uri[1]}/${uri[2]}` };
  const m = s.match(/https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?(track|album|playlist|artist|episode|show)\/([A-Za-z0-9]{10,40})/);
  if (!m || !SLAG.includes(m[1] as (typeof SLAG)[number])) return null;
  return { uri: `spotify:${m[1]}:${m[2]}`, slag: m[1] as SpotifyLank['slag'], url: `https://open.spotify.com/${m[1]}/${m[2]}` };
}

/** Korta länkar som måste följas för att se vart de leder. */
export const KORTLANK = /^https:\/\/(spotify\.link|spoti\.fi|maps\.app\.goo\.gl|goo\.gl\/maps|maps\.apple\/|g\.co\/kgs)/i;

function koord(s: string | null | undefined): [number, number] | null {
  const m = s?.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}

const plus = (s: string | null | undefined) => (s ? s.replace(/\+/g, ' ').trim() : '');

/** Länkar från Apple Kartor och Google Maps → en plats (namn, adress, koordinater när de finns). */
export function kartLank(adress: string): Plats | null {
  let u: URL;
  try {
    u = new URL(adress);
  } catch {
    return null;
  }
  const h = u.hostname.replace(/^www\./, '');
  const q = u.searchParams;
  // Google skickar ibland via samtyckessidan med den riktiga adressen i "continue".
  if (h === 'consent.google.com' && q.get('continue')) return kartLank(q.get('continue')!);
  if (h === 'maps.apple.com' || h === 'maps.apple') {
    const ll = koord(q.get('ll') ?? q.get('coordinate') ?? q.get('sll') ?? q.get('center'));
    const namn = plus(q.get('name') ?? q.get('q') ?? q.get('daddr'));
    const adr = plus(q.get('address'));
    if (!ll && !namn && !adr) return null;
    return { namn: namn || adr.split(',')[0] || 'Platsen', ...(adr ? { adress: adr } : {}), ...(ll ? { lat: ll[0], lon: ll[1] } : {}), url: u.href };
  }
  if ((h === 'google.com' || h === 'maps.google.com' || h.startsWith('google.')) && (u.pathname.startsWith('/maps') || h === 'maps.google.com')) {
    // /maps/place/Namn/@lat,lon,17z/data=…!3dLAT!4dLON (det senare är platsens egen punkt)
    const d = u.pathname.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
    const at = u.pathname.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    const qq = q.get('q') ?? q.get('query') ?? q.get('destination') ?? q.get('daddr') ?? '';
    const ll: [number, number] | null = d ? [Number(d[1]), Number(d[2])] : koord(qq) ?? (at ? [Number(at[1]), Number(at[2])] : null);
    const place = u.pathname.match(/\/maps\/(?:place|search|dir\/[^/]*)\/([^/@]+)/)?.[1];
    const namn = plus(place ? decodeURIComponent(place) : koord(qq) ? '' : qq);
    if (!ll && !namn) return null;
    const [forsta, ...rest] = namn.split(',');
    return { namn: forsta?.trim() || 'Platsen', ...(rest.length ? { adress: namn } : {}), ...(ll ? { lat: ll[0], lon: ll[1] } : {}), url: u.href };
  }
  return null;
}

/** Text som delas från Kartor: "Namn\nGatan 1, 554 46 Jönköping\nhttps://maps.apple.com/…" → namn och adress. */
export function platsUrText(text: string, p: Plats): Plats {
  const rader = text
    .split('\n')
    .map((r) => r.trim())
    .filter((r) => r && !/^https?:\/\//.test(r));
  const adr = rader.find((r) => /\d{3}\s?\d{2}/.test(r) || /\d+\s*,/.test(r));
  const forsta = rader[0] && rader[0] !== adr && rader[0].length < 80 && !NAR_ORD.test(rader[0]) ? rader[0] : '';
  return { ...p, ...(forsta && (p.namn === 'Platsen' || !p.namn) ? { namn: forsta } : {}), ...(adr && !p.adress ? { adress: adr } : {}) };
}

const NAR_ORD = /\b(i morgon|imorgon|i dag|idag|i övermorgon|kl\.?\s*\d|på (måndag|tisdag|onsdag|torsdag|fredag|lördag|söndag))/i;
const DAGAR = ['söndag', 'måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag'];
const MANAD = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const tva = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${tva(d.getMonth() + 1)}-${tva(d.getDate())}`;

/**
 * En tid i fri text, räknad från nu (lokal tid): "i morgon kl 10", "på lördag 14.30",
 * "24/12 kl 15", "den 3 januari kl 9". Ger "ÅÅÅÅ-MM-DDTHH:MM", eller null om ingen klocktid nämns.
 */
export function narUrText(text: string, nu: Date): string | null {
  const t = text.toLowerCase();
  const kl = t.match(/\b(?:kl\.?|klockan)\s*(\d{1,2})(?:[.:](\d{2}))?\b/) ?? t.match(/\b(\d{1,2})[.:](\d{2})\b(?!\s*(?:kr|%|km|mil))/);
  if (!kl) return null;
  const hh = Number(kl[1]);
  const mm = Number(kl[2] ?? 0);
  if (hh > 23 || mm > 59) return null;
  const d = new Date(nu.getFullYear(), nu.getMonth(), nu.getDate());
  let satt = false;
  if (/\bi övermorgon\b|\biövermorgon\b/.test(t)) {
    d.setDate(d.getDate() + 2);
    satt = true;
  } else if (/\bi\s?morgon\b/.test(t)) {
    d.setDate(d.getDate() + 1);
    satt = true;
  } else if (/\bi\s?dag\b|\bikväll\b|\bi kväll\b/.test(t)) satt = true;
  if (!satt) {
    const dag = DAGAR.findIndex((x) => new RegExp(`\\b(på )?${x}(en)?\\b`).test(t));
    if (dag >= 0) {
      let diff = (dag - d.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      d.setDate(d.getDate() + diff);
      satt = true;
    }
  }
  if (!satt) {
    const dm = t.match(/\b(\d{1,2})\/(\d{1,2})\b/);
    const dn = t.match(/\b(?:den\s+)?(\d{1,2})\s+(jan|feb|mar|apr|maj|jun|jul|aug|sep|okt|nov|dec)[a-z]*\b/);
    const dagNr = dm ? Number(dm[1]) : dn ? Number(dn[1]) : 0;
    const manad = dm ? Number(dm[2]) - 1 : dn ? MANAD.indexOf(dn[2]) : -1;
    if (dagNr >= 1 && dagNr <= 31 && manad >= 0 && manad <= 11) {
      d.setMonth(manad, dagNr);
      if (d.getTime() < nu.getTime() - 86_400_000) d.setFullYear(d.getFullYear() + 1);
      satt = true;
    }
  }
  // Bara en klocktid: i dag, eller i morgon om den redan har passerat.
  if (!satt && hh * 60 + mm <= nu.getHours() * 60 + nu.getMinutes()) d.setDate(d.getDate() + 1);
  return `${iso(d)}T${tva(hh)}:${tva(mm)}`;
}

/** Vilken sorts bild är det (ur de första byten)? */
export function bildTyp(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  const s = String.fromCharCode(...b.slice(0, 12));
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'image/webp';
  if (s.slice(4, 8) === 'ftyp' && /heic|heix|mif1|msf1|hevc/.test(String.fromCharCode(...b.slice(8, 24)))) return 'image/heic';
  return null;
}

/** Apotekens och 1177:s sidor, och texter som tydligt handlar om läkemedelsuttag. */
const APOTEK = /(^|\.)(1177\.se|apoteket\.se|apotekhjartat\.se|kronansapotek\.se|lloydsapotek\.se|apotea\.se|meds\.se|apoteksgruppen\.se|doz\.se|farmaci\.se|ehalsomyndigheten\.se)$/i;
export function liknarLakemedel(url: string | undefined, text: string): boolean {
  try {
    if (url && APOTEK.test(new URL(url).hostname)) return true;
  } catch {
    /* ingen adress */
  }
  const t = text.toLowerCase();
  const ord = ['uttag kvar', 'återstående uttag', 'uttag återstår', 'förskrivare', 'receptet gäller', 'giltigt till', 'högkostnadsskydd', 'dosering', 'expeditioner kvar', 'mina recept'];
  return ord.filter((o) => t.includes(o)).length >= 2;
}
