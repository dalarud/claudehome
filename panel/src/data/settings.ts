// Inställningar för det fristående läget. Sparas bara i den här webbläsaren
// (localStorage) och lämnar aldrig enheten – utom API-nyckeln, som skickas till
// Anthropic när Claude anropas.

export type PanelMode = 'local' | 'ha' | 'demo';

/** Modellen för samtalet. Korta texter (morgonbesked, händelser, Varför?) skrivs alltid av Haiku. */
export const CLAUDE_MODELS: { id: string; label: string; note: string }[] = [
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5', note: 'Billigast. Kan ibland ta fel på siffror och verktyg.' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', note: 'Rekommenderas. Säkrare med siffror och verktyg, några öre per fråga.' },
  { id: 'claude-opus-5-5', label: 'Opus 5.5', note: 'Mest kapabel, dyrast per fråga.' },
];

/** Korta texter som panelen beställer själv. */
export const BRIEF_MODEL = 'claude-haiku-5-5';

export interface LocalSettings {
  name: string;
  apiKey: string;
  model: string;
  /** SHA-256 av larmkoden (aldrig koden i klartext). Tom = ingen kod vald än. */
  alarmCodeHash: string;
  /** Nätavgift + energiskatt + påslag, öre/kWh inkl. moms. Påverkar kronor, inte planen. */
  extraOrePerKwh: number;
  priceArea: 'SE1' | 'SE2' | 'SE3' | 'SE4';
  lat: number;
  lon: number;
  place: string;
  baseSetpoint: number;
  sound: boolean;
  /** Vila efter så många minuter utan tryck (0 = aldrig). */
  restAfterMin: number;
  /** Vilans urtavla. */
  restFace?: 'modular' | 'simple';
  /** Natt: vilan dämpas. "HH:MM". */
  nightFrom: string;
  nightTo: string;
  /** Kameran vakar när bortalarmet är på, och nattlarmet om nightCamera. */
  camera: boolean;
  nightCamera: boolean;
  cameraSens: 'lag' | 'normal' | 'hog';
  /** Sekunder att ta sig ut efter bortalarm, och att stänga av efter rörelse. */
  exitDelay: number;
  entryDelay: number;
  /** "Hej Claude": iPaden lyssnar själv efter väckningsordet (taligenkänningen körs i iPaden). */
  rost: boolean;
  /** Snabb = KB Whisper tiny, noggrann = KB Whisper base. */
  rostModell: 'snabb' | 'noggrann';
  /** Läs upp Claudes svar. */
  rostSvar: boolean;
}

export const DEFAULT_SETTINGS: LocalSettings = {
  name: 'Erik',
  apiKey: '',
  model: 'claude-sonnet-5-5',
  alarmCodeHash: '',
  // Ungefärligt för Jönköping Energi 2026 (nät + energiskatt + moms). Ändra i inställningarna.
  extraOrePerKwh: 95,
  priceArea: 'SE3',
  lat: 57.7,
  lon: 14.1,
  place: 'Norrahammar',
  baseSetpoint: 21,
  sound: true,
  restAfterMin: 10,
  nightFrom: '22:00',
  nightTo: '06:30',
  camera: true,
  nightCamera: false,
  cameraSens: 'normal',
  exitDelay: 45,
  entryDelay: 30,
  rost: false,
  rostModell: 'noggrann',
  rostSvar: true,
};

/** Är det natt enligt familjens tider? */
export function isNightAt(d: Date, from: string, to: string): boolean {
  const m = d.getHours() * 60 + d.getMinutes();
  const t = (x: string) => {
    const [h, mm] = x.split(':').map(Number);
    return (h || 0) * 60 + (mm || 0);
  };
  const a = t(from);
  const b = t(to);
  return a <= b ? m >= a && m < b : m >= a || m < b;
}

const KEY = 'claude-home-settings';
export const MODE_KEY = 'claude-home-mode';

type Listener = (s: LocalSettings) => void;
const listeners = new Set<Listener>();

export function loadSettings(): LocalSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<LocalSettings> & { restV?: number; modelV?: number };
      // Samtalet byter en gång från Haiku till Sonnet, som tar rätt på siffror och verktyg.
      if (!saved.modelV && saved.model === 'claude-haiku-5-5') saved.model = 'claude-sonnet-5-5';
      saved.modelV = 2;
      // Vilan kom för snabbt med 3 min som standard: gamla standardvärdet blir 10 min.
      if (!saved.restV && (saved.restAfterMin === 3 || saved.restAfterMin === undefined)) saved.restAfterMin = 10;
      // Och fortfarande för snabbt: allt under 10 min (de gamla valen 1, 3, 5) blir 10 min en gång.
      if ((saved.restV ?? 0) < 3 && saved.restAfterMin !== undefined && saved.restAfterMin > 0 && saved.restAfterMin < 10) saved.restAfterMin = 10;
      return { ...DEFAULT_SETTINGS, ...saved, restV: 3 } as LocalSettings;
    }
  } catch {
    /* trasig lagring → standardvärden */
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(patch: Partial<LocalSettings>): LocalSettings {
  const next = { ...loadSettings(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  for (const l of listeners) l(next);
  return next;
}

export function onSettings(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getMode(): PanelMode | 'auto' {
  const m = localStorage.getItem(MODE_KEY);
  return m === 'local' || m === 'ha' || m === 'demo' ? m : 'auto';
}

export function setMode(m: PanelMode): void {
  localStorage.setItem(MODE_KEY, m);
}

/** Larmkoden hashas med en fast "salt" så att den inte står i klartext i lagringen. */
export async function hashCode(code: string): Promise<string> {
  const text = 'claude-home:' + code;
  if (globalThis.crypto?.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Utan säker kontext (http i hemnätet) finns inte crypto.subtle: enkel FNV-1a.
  let h = 0x811c9dc5;
  for (const ch of text) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return 'fnv:' + h.toString(16);
}

export async function checkCode(code: string, hash: string): Promise<boolean> {
  return !!hash && (await hashCode(code)) === hash;
}

/** Rensa all lokal data (inställningar, nyckel, dagbok, listor, cache). */
export function wipeLocalData(): void {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k?.startsWith('claude-home')) localStorage.removeItem(k);
  }
}
