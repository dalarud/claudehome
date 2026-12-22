// Läs ut ett recept ur en webbsida. De flesta receptsajter (ICA, Arla, Köket, Coop, Tasteline …)
// lägger receptet som schema.org/Recipe i JSON-LD för sökmotorerna; det läser vi. Annars blir
// det en vanlig sida med rubrik, bild och text.

export type ReceptSteg = { rubrik?: string; text: string };
export type Recept = {
  namn: string;
  bild?: string;
  portioner?: number;
  portionText?: string;
  minuter?: number;
  ingredienser: string[];
  /** Bra att veta i förväg (från Claude). */
  tips?: string;
  steg: ReceptSteg[];
  kalla: string;
};
export type Sida = { titel: string; bild?: string; text: string; kalla: string };

/** Något som skickats från en telefon till panelen ("Skicka till hemmet"). */
export type SpotifyLank = { uri: string; slag: 'track' | 'album' | 'playlist' | 'artist' | 'episode' | 'show'; titel: string; bild?: string; url: string };
export type Plats = { namn: string; adress?: string; lat?: number; lon?: number; /** "2026-12-21T10:00" om en tid nämns. */ nar?: string; url?: string };
export type Handelse = { titel: string; datum: string; tid?: string; slut?: string; plats?: string; vem?: string; notering?: string };

export type Skickat = {
  id: string;
  at: number;
  fran?: string;
  typ: 'recept' | 'sida' | 'text' | 'bild' | 'spotify' | 'plats' | 'kalender' | 'instruktion';
  titel: string;
  /** Vad avsändaren vill: bara visa, eller att Claude letar datum (skolbrev, inbjudan). */
  avsikt?: 'visa' | 'kalender';
  /** Ett foto från telefonen (hämtas från /skicka/bild/:id). */
  bild?: { id: string; typ: string; storlek: number };
  spotify?: SpotifyLank;
  plats?: Plats;
  /** Händelser som Claude hittat i ett brev eller en inbjudan. Inget läggs in utan ja. */
  kalender?: { sammanfattning?: string; handelser: Handelse[]; tillagda?: number[] };
  /** Claude har tolkat det (kalender, instruktion, plats); görs bara en gång. */
  tolkad?: boolean;
  /** Claude såg att sidan är ett recept, fast texten inte liknade ett. */
  arRecept?: boolean;
  /** Recept på läkemedel, uttag eller högkostnadsskydd (apoteket, 1177). Läses av i Läkemedelskollen. */
  arLakemedel?: boolean;
  /** När det sparades i receptboken. */
  sparad?: number;
  url?: string;
  recept?: Recept;
  sida?: Sida;
  text?: string;
  /** Claude har gjort receptet enklare; originalet finns kvar. */
  kurerad?: boolean;
  original?: Recept;
  /** Claude försökte men det gick inte (visas inte igen). */
  kureringFel?: string;
};

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', aring: 'å', auml: 'ä', ouml: 'ö', Aring: 'Å', Auml: 'Ä', Ouml: 'Ö', eacute: 'é', frac12: '½', frac14: '¼', frac34: '¾', deg: '°', ndash: '–', mdash: '—', hellip: '…' };

export function avkoda(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z][a-z0-9]*);/gi, (m, n) => ENT[n] ?? m);
}

/** Ren text: utan html-taggar, avkodad, med enkla mellanslag. */
export function ren(s: unknown): string {
  return avkoda(String(s ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** ISO 8601-tid (PT1H30M) till minuter. */
export function isoMinuter(s: unknown): number | undefined {
  const m = String(s ?? '').match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!m) return undefined;
  const min = Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) + Math.round(Number(m[4] ?? 0) / 60);
  return min > 0 ? min : undefined;
}

const typer = (o: Record<string, unknown>): string[] => (Array.isArray(o['@type']) ? (o['@type'] as unknown[]).map(String) : [String(o['@type'] ?? '')]);

/** Leta upp första Recipe i JSON-LD (även i @graph och listor). */
function hittaRecipe(v: unknown, djup = 0): Record<string, unknown> | null {
  if (!v || typeof v !== 'object' || djup > 6) return null;
  if (Array.isArray(v)) {
    for (const x of v) {
      const r = hittaRecipe(x, djup + 1);
      if (r) return r;
    }
    return null;
  }
  const o = v as Record<string, unknown>;
  if (typer(o).some((t) => /(^|\/)Recipe$/i.test(t))) return o;
  for (const k of ['@graph', 'mainEntity', 'itemListElement']) {
    const r = hittaRecipe(o[k], djup + 1);
    if (r) return r;
  }
  return null;
}

function bild(v: unknown): string | undefined {
  if (!v) return undefined;
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return bild(v[0]);
  const o = v as Record<string, unknown>;
  return typeof o.url === 'string' ? o.url : undefined;
}

/** recipeInstructions: text, HowToStep, HowToSection (med egna steg) eller blandat. */
function steg(v: unknown, rubrik?: string): ReceptSteg[] {
  if (!v) return [];
  if (typeof v === 'string') {
    // En lång text: dela på radbrytningar eller numrering.
    const delar = v.split(/\n+|<\/p>|<br\s*\/?>|(?:^|\s)(?=\d{1,2}[.)]\s)/i).map(ren).map((s) => s.replace(/^\d{1,2}[.)]\s*/, '')).filter((s) => s.length > 2);
    return delar.map((text, i) => ({ text, ...(i === 0 && rubrik ? { rubrik } : {}) }));
  }
  if (Array.isArray(v)) {
    const ut: ReceptSteg[] = [];
    for (const x of v) {
      const s = steg(x, ut.length ? undefined : rubrik);
      ut.push(...s);
    }
    return ut;
  }
  const o = v as Record<string, unknown>;
  if (typer(o).some((t) => /HowToSection/i.test(t))) {
    const namn = ren(o.name);
    return steg(o.itemListElement, namn || rubrik);
  }
  const text = ren(o.text ?? o.name ?? o.description);
  return text ? [{ text, ...(rubrik ? { rubrik } : {}) }] : [];
}

function portioner(v: unknown): { n?: number; text?: string } {
  const s = Array.isArray(v) ? v.map(String).join(' ') : String(v ?? '');
  const m = s.match(/\d+/);
  return { n: m ? Number(m[0]) : undefined, text: ren(s) || undefined };
}

const meta = (html: string, namn: string): string | undefined => {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${namn}["'][^>]*>`, 'i');
  const tag = html.match(re)?.[0];
  const c = tag?.match(/content=["']([^"']*)["']/i)?.[1];
  return c ? avkoda(c).trim() : undefined;
};

/** Ett recept ur sidan, eller null om sidan inte har något. */
export function lasRecept(html: string, kalla: string): Recept | null {
  const block = [...html.matchAll(/<script[^>]+application\/ld(?:\+|&#x2B;|&#43;)json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  return receptUrJson(block, kalla, html);
}

/** Recept ur JSON-LD-block (från sidan, eller som telefonen plockat ut i Safari). */
export function receptUrJson(block: string[], kalla: string, html = ''): Recept | null {
  for (const b of block) {
    let data: unknown;
    try {
      data = JSON.parse(b.trim());
    } catch {
      continue;
    }
    const r = hittaRecipe(data);
    if (!r) continue;
    const ingr = (Array.isArray(r.recipeIngredient) ? r.recipeIngredient : Array.isArray(r.ingredients) ? r.ingredients : []).map(ren).filter(Boolean);
    const s = steg(r.recipeInstructions);
    if (!ingr.length && !s.length) continue;
    const p = portioner(r.recipeYield);
    return {
      namn: ren(r.name) || meta(html, 'og:title') || 'Recept',
      bild: absolut(bild(r.image) ?? meta(html, 'og:image'), kalla),
      portioner: p.n,
      portionText: p.text,
      minuter: isoMinuter(r.totalTime) ?? ((isoMinuter(r.prepTime) ?? 0) + (isoMinuter(r.cookTime) ?? 0) || undefined),
      ingredienser: ingr.slice(0, 80),
      steg: s.slice(0, 60),
      kalla,
    };
  }
  return null;
}

/** En vanlig sida: rubrik, bild och de första styckena. */
/** Sidans synliga text som rader (rubriker, stycken, listpunkter), utan meny, sidfot och kommentarer. */
export function sidRader(html: string): string[] {
  let k = html.replace(/<(script|style|nav|header|footer|aside|noscript|svg|form|iframe|template)\b[\s\S]*?<\/\1>/gi, ' ');
  const art = k.match(/<article\b[\s\S]*?<\/article>/i)?.[0] ?? k.match(/<main\b[\s\S]*?<\/main>/i)?.[0];
  if (art) k = art;
  k = k.replace(/<(div|section)[^>]+(comment|related|share|sharedaddy|jp-relatedposts|newsletter|cookie)[^>]*>[\s\S]*$/i, ' ');
  const text = k.replace(/<\/?(p|li|h[1-6]|br|tr|ul|ol|div|section|blockquote|figcaption)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ');
  return textRader(avkoda(text));
}

/** Text (t.ex. sidans innerText från telefonen) som rensade rader. */
export function textRader(text: string): string[] {
  return text
    .split(/\n/)
    .map((r) => r.replace(/[\t ]+/g, ' ').replace(/^\s*[•·▪◦\-–*]\s*/, '').trim())
    .filter((r) => r.length > 0 && r.length < 2000);
}

/** En vanlig sida: rubrik, bild och texten rad för rad. */
export function lasSida(html: string, kalla: string): Sida {
  const titel = meta(html, 'og:title') ?? ren(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]) ?? kalla;
  const rader = sidRader(html);
  const text = (rader.join('\n') || meta(html, 'og:description') || meta(html, 'description') || '').slice(0, 20_000);
  return { titel: titel || kalla, bild: absolut(meta(html, 'og:image'), kalla), text, kalla };
}

const MANGD = /^(ca\.?\s+|cirka\s+|ungefär\s+)?(\d|[½¼¾⅓⅔⅛]|en\s|ett\s|två\s|tre\s|fyra\s|fem\s|sex\s|några\s|lite\s|1\/2|en\s+nypa)/i;
const STEG_RUBRIK = /^(så\s*här\s*gör\s*du|gör\s*så\s*här|gör\s*så|instruktioner?|tillvägagångssätt|tillagning|gör\s*så\s*här:?|så\s*gör\s*du|beskrivning|metod)\s*:?$/i;
const INGR_RUBRIK = /^(ingredienser|du\s*behöver|det\s*här\s*behöver\s*du)\s*:?$/i;
const SLUT = /^(relaterade?|dela( detta)?|kommentarer?|\d+ kommentar|läs (även|också|mer)|share|inläggsnavigering|taggar|kategori(er)?|gilla|publicerad)\b/i;
const PORTION = /^(?:ca\.?\s+|räcker till\s+|till\s+)?(\d+)(?:\s*[-–]\s*\d+)?\s*(st|st\.|stycken|port|port\.|portioner|personer|pers|bitar|bullar|kakor|bullar|muffins)\s*$/i;

const arIngr = (r: string) => MANGD.test(r) && !PORTION.test(r);

/**
 * Ett recept ur vanlig text (bloggar utan schema.org): en lista där de flesta rader
 * börjar med en mängd, och stegen efter "Så här gör du" eller efter listan.
 */
export function receptUrText(rader: string[], titel: string, kalla: string, bild?: string): Recept | null {
  // Hitta det längsta blocket av korta rader där minst hälften börjar med en mängd.
  let bast: { fran: number; till: number; n: number } | null = null;
  for (let i = 0; i < rader.length; i++) {
    if (!arIngr(rader[i]) || rader[i].length > 80) continue;
    let j = i;
    let n = 0;
    let utan = 0;
    while (j < rader.length && rader[j].length <= 80 && !STEG_RUBRIK.test(rader[j])) {
      if (arIngr(rader[j])) {
        n++;
        utan = 0;
      } else if (++utan > 3) break;
      j++;
    }
    // Slutar listan vid stegrubriken hör raderna utan mängd före den till listan ("strösocker").
    const till = j < rader.length && STEG_RUBRIK.test(rader[j]) ? j : j - utan;
    if (n >= 3 && (!bast || n > bast.n)) bast = { fran: i, till, n };
    i = Math.max(i, till - 1);
  }
  if (!bast) return null;
  // En kort rad med stor bokstav utan mängd ("Topping", "Fyllning:") är en rubrik i listan.
  const rubrik = (r: string) => !MANGD.test(r) && /^[A-ZÅÄÖ]/.test(r) && r.split(' ').length <= 3 && r.length <= 30;
  const ingredienser = rader.slice(bast.fran, bast.till).map((r) => (rubrik(r) ? `# ${r.replace(/:$/, '')}` : r));
  // Portioner och namn står ofta strax före listan.
  let portioner: number | undefined;
  let portionText: string | undefined;
  let namn = '';
  for (let k = bast.fran - 1; k >= Math.max(0, bast.fran - 4); k--) {
    const r = rader[k];
    const m = r.match(PORTION);
    if (m && !portioner) {
      portioner = Number(m[1]);
      portionText = r;
    } else if (!INGR_RUBRIK.test(r) && r.length < 90 && !namn) namn = r;
  }
  // Stegen: efter en "Så här gör du"-rubrik, annars direkt efter listan.
  let start = rader.findIndex((r, i) => i >= bast!.till && STEG_RUBRIK.test(r));
  start = start < 0 ? bast.till : start + 1;
  const steg: ReceptSteg[] = [];
  for (let i = start; i < rader.length && steg.length < 40; i++) {
    const r = rader[i];
    if (SLUT.test(r)) break;
    if (r.length < 12) {
      if (steg.length && /^[A-ZÅÄÖ]/.test(r) && r.split(' ').length <= 4) steg.push({ rubrik: r.replace(/:$/, ''), text: '' });
      continue;
    }
    const text = r.replace(/^\d{1,2}[.)]\s*/, '');
    const sista = steg.at(-1);
    if (sista && !sista.text) sista.text = text;
    else steg.push({ text });
  }
  const s = steg.filter((x) => x.text);
  if (!s.length) return null;
  return { namn: namn || titel, bild, portioner, portionText, ingredienser: ingredienser.slice(0, 80), steg: s, kalla };
}

function absolut(u: string | undefined, bas: string): string | undefined {
  if (!u) return undefined;
  try {
    const x = new URL(u, bas);
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : undefined;
  } catch {
    return undefined;
  }
}
