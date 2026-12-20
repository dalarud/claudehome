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
  steg: ReceptSteg[];
  kalla: string;
};
export type Sida = { titel: string; bild?: string; text: string; kalla: string };

/** Något som skickats från en telefon till panelen ("Skicka till hemmet"). */
export type Skickat = {
  id: string;
  at: number;
  fran?: string;
  typ: 'recept' | 'sida' | 'text';
  titel: string;
  url?: string;
  recept?: Recept;
  sida?: Sida;
  text?: string;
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
export function lasSida(html: string, kalla: string): Sida {
  const titel = meta(html, 'og:title') ?? ren(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]) ?? kalla;
  const kropp = html.replace(/<(script|style|nav|header|footer|aside|noscript)[\s\S]*?<\/\1>/gi, ' ');
  const stycken = [...kropp.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => ren(m[1])).filter((s) => s.length > 40);
  const text = (stycken.join('\n\n') || meta(html, 'og:description') || meta(html, 'description') || '').slice(0, 4000);
  return { titel: titel || kalla, bild: absolut(meta(html, 'og:image'), kalla), text, kalla };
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
