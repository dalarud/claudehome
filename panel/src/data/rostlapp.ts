// Röstlappar och familjens nummer. Sparas bara på den här enheten (iPaden).

export interface Rostlapp {
  /** Personens namn, eller '' = den som kommer hem först. */
  to: string;
  at: number;
  /** Ljudet som data-URL (iPadens inspelning, mp4/webm). */
  data: string;
  secs: number;
}

const LAPP = 'claude-home-rostlapp';
const CONTACTS = 'claude-home-contacts';

export function getLapp(): Rostlapp | null {
  try {
    return JSON.parse(localStorage.getItem(LAPP) ?? 'null') as Rostlapp | null;
  } catch {
    return null;
  }
}

export function setLapp(l: Rostlapp | null): void {
  try {
    if (l) localStorage.setItem(LAPP, JSON.stringify(l));
    else localStorage.removeItem(LAPP);
  } catch {
    /* för stort */
  }
}

/** Ska lappen spelas när `name` kommer hem? */
export function lappFor(l: Rostlapp | null, name: string): boolean {
  return !!l && (l.to === '' || l.to.toLowerCase() === name.toLowerCase());
}

export function playLapp(l: Rostlapp): void {
  if (typeof Audio === 'undefined') return;
  void new Audio(l.data).play().catch(() => undefined);
}

/** Namn → telefonnummer eller Apple-ID, för FaceTime. */
export function getContacts(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(CONTACTS) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export function setContact(name: string, number: string): Record<string, string> {
  const c = getContacts();
  if (number.trim()) c[name] = number.trim();
  else delete c[name];
  localStorage.setItem(CONTACTS, JSON.stringify(c));
  return c;
}

/** "070-123 45 67" → "+46701234567"; e-post lämnas som den är. */
export function facetimeTarget(v: string): string {
  const t = v.trim();
  if (t.includes('@')) return t;
  const d = t.replace(/[^\d+]/g, '');
  return d.startsWith('0') ? '+46' + d.slice(1) : d;
}
