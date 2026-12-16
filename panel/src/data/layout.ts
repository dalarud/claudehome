// Familjens eget upplägg: vilka rutor Hem visar och i vilken ordning, favoriter,
// vilken våning rummen ligger på och panelens färger. Sparas på plattan.

export type HomeTile = 'huset' | 'claude' | 'folk' | 'varme' | 'elpris' | 'pagar' | 'favoriter' | 'trygghet' | 'familjen';
export type Floor = 'over' | 'entre' | 'kallare' | 'ute';
export type Theme = 'lera' | 'hav' | 'salvia' | 'sand';
export type Surface = 'varm' | 'kol' | 'skiffer';

export interface Layout {
  v: 1;
  tiles: { key: HomeTile; on: boolean }[];
  /** Enhets-id som visas bland favoriterna på Hem. */
  favorites: string[];
  /** Rummets nyckel (se roomKey) → våning. */
  floors: Record<string, Floor>;
  theme: Theme;
  surface: Surface;
  showBrief: boolean;
}

export const TILE_LABEL: Record<HomeTile, string> = {
  huset: 'Huset',
  claude: 'Claude märker',
  folk: 'Var är alla',
  varme: 'Värme',
  elpris: 'Elpriset i dag',
  pagar: 'Pågår nu',
  favoriter: 'Favoriter',
  trygghet: 'Trygghet',
  familjen: 'Familjen i dag',
};

export const TILE_HINT: Record<HomeTile, string> = {
  huset: 'Våningar och rum, med det som är igång',
  claude: 'Förslag med det Claude såg, och vad rutinerna sagt',
  folk: 'Vem som är hemma, och bilens batteri och plats',
  varme: 'Temperatur inne och ute',
  elpris: 'Dagens timpriser som staplar',
  pagar: 'Det som går just nu, med mätare',
  favoriter: 'Enheterna du stjärnmärkt',
  trygghet: 'Larmet och sensorerna',
  familjen: 'Dagens kalender och inköpslistan',
};

export const FLOOR_LABEL: Record<Floor, string> = {
  over: 'Övervåningen',
  entre: 'Entréplan',
  kallare: 'Källaren',
  ute: 'Ute',
};
export const FLOORS: Floor[] = ['over', 'entre', 'kallare', 'ute'];

export const THEMES: Record<Theme, { label: string; accent: string; accentText: string }> = {
  lera: { label: 'Lera', accent: '#d97757', accentText: '#e8946a' },
  hav: { label: 'Hav', accent: '#6f9fc8', accentText: '#9cc0e0' },
  salvia: { label: 'Salvia', accent: '#7fa98a', accentText: '#a3c9ab' },
  sand: { label: 'Sand', accent: '#c9a76b', accentText: '#e0c690' },
};

export const SURFACES: Record<Surface, { label: string; bg: string; surface: string; surface2: string; line: string; divider: string }> = {
  varm: { label: 'Varm mörk', bg: '#1c1b19', surface: '#252422', surface2: '#2e2d2a', line: '#3d3b37', divider: '#34322f' },
  kol: { label: 'Kolsvart', bg: '#101010', surface: '#1a1a1a', surface2: '#242424', line: '#353535', divider: '#2a2a2a' },
  skiffer: { label: 'Skiffer', bg: '#191c1f', surface: '#22262a', surface2: '#2b3035', line: '#3a4046', divider: '#30353a' },
};

const KEY = 'claude-home-layout';

export function defaultLayout(): Layout {
  return {
    v: 1,
    tiles: [
      { key: 'huset', on: true },
      { key: 'claude', on: true },
      { key: 'folk', on: true },
      { key: 'pagar', on: true },
      { key: 'elpris', on: true },
      { key: 'varme', on: false },
      { key: 'trygghet', on: false },
      { key: 'favoriter', on: false },
      { key: 'familjen', on: false },
    ],
    favorites: [],
    floors: {},
    theme: 'lera',
    surface: 'varm',
    showBrief: true,
  };
}

let current: Layout | null = null;
const listeners = new Set<(l: Layout) => void>();

export function getLayout(): Layout {
  if (current) return current;
  const base = defaultLayout();
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Layout>;
      const tiles = (saved.tiles ?? []).filter((t) => base.tiles.some((b) => b.key === t.key));
      // Nya rutor som tillkommit efter att upplägget sparades läggs sist, avstängda.
      for (const b of base.tiles) if (!tiles.some((t) => t.key === b.key)) tiles.push({ key: b.key, on: false });
      // Claude-rutan är husets kärna: kommer den nytt läggs den direkt efter huset, påslagen.
      if (!(saved.tiles ?? []).some((t) => t.key === 'claude')) {
        const i = tiles.findIndex((t) => t.key === 'claude');
        const [c] = tiles.splice(i, 1);
        tiles.splice(Math.min(1, tiles.length), 0, { ...c, on: true });
      }
      // "Var är alla" kom med bilen och platserna: läggs efter Claude, påslagen. För att Hem inte ska
      // behöva rullas tar den värmerutans plats om alla fyra småplatser redan var upptagna.
      if (!(saved.tiles ?? []).some((t) => t.key === 'folk')) {
        const i = tiles.findIndex((t) => t.key === 'folk');
        const [f] = tiles.splice(i, 1);
        const at = tiles.findIndex((t) => t.key === 'claude');
        tiles.splice(at + 1, 0, { ...f, on: true });
        const small = tiles.filter((t) => t.on && t.key !== 'huset').length;
        const varme = tiles.find((t) => t.key === 'varme');
        if (small > 4 && tiles.some((t) => t.on && t.key === 'huset') && varme?.on) varme.on = false;
      }
      current = { ...base, ...saved, tiles, v: 1 };
      return current;
    }
  } catch {
    /* börja om */
  }
  current = base;
  return current;
}

export function saveLayout(patch: Partial<Layout>): Layout {
  current = { ...getLayout(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* fullt */
  }
  applyTheme(current);
  for (const fn of listeners) fn(current);
  return current;
}

export function resetLayout(): Layout {
  current = null;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ok */
  }
  return saveLayout({});
}

export function onLayout(fn: (l: Layout) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Färgerna sätts som variabler på sidan; komponenterna läser dem (styles.ts). */
export function applyTheme(l: Layout = getLayout()): void {
  if (typeof document === 'undefined') return;
  const t = THEMES[l.theme] ?? THEMES.lera;
  const s = SURFACES[l.surface] ?? SURFACES.varm;
  const st = document.documentElement.style;
  st.setProperty('--theme-accent', t.accent);
  st.setProperty('--theme-accent-text', t.accentText);
  st.setProperty('--theme-bg', s.bg);
  st.setProperty('--theme-surface', s.surface);
  st.setProperty('--theme-surface2', s.surface2);
  st.setProperty('--theme-line', s.line);
  st.setProperty('--theme-divider', s.divider);
  document.body?.style.setProperty('background', s.bg);
}

export function toggleFavorite(id: string): void {
  const f = getLayout().favorites;
  saveLayout({ favorites: f.includes(id) ? f.filter((x) => x !== id) : [...f, id] });
}

export function moveTile(key: HomeTile, dir: -1 | 1): void {
  const tiles = [...getLayout().tiles];
  const i = tiles.findIndex((t) => t.key === key);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= tiles.length) return;
  [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
  saveLayout({ tiles });
}

export function setTile(key: HomeTile, on: boolean): void {
  saveLayout({ tiles: getLayout().tiles.map((t) => (t.key === key ? { ...t, on } : t)) });
}

// ---- rum och våningar --------------------------------------------------------

/** "Vardagsrummet" och "Vardagsrum" är samma rum: "vardagsrum". */
export function roomKey(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/rummet$/, 'rum')
    .replace(/(et|en)$/, '')
    .replace(/n$/, '')
    .replace(/e$/, '');
}

/** Gissad våning från rummets namn, om familjen inte valt själv. */
export function guessFloor(name: string): Floor {
  const n = name.toLowerCase();
  if (/ute|uppfart|trädgård|garage|altan|balkong|carport|entrén? ute|framsida|baksida/.test(n)) return 'ute';
  if (/källar|pann|förråd|bastu|groventré/.test(n)) return 'kallare';
  if (/sov|barn|över|vind|kontor|arbetsrum/.test(n)) return 'over';
  return 'entre';
}

export function floorOf(name: string, l: Layout = getLayout()): Floor {
  return l.floors[roomKey(name)] ?? guessFloor(name);
}

export function setFloor(name: string, floor: Floor): void {
  saveLayout({ floors: { ...getLayout().floors, [roomKey(name)]: floor } });
}
