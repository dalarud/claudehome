// Koppla från telefonen: adresserna som QR-koden och inloggningarnas återkomst leder till.

export type What = 'spotify' | 'smartthings' | 'defa' | 'kia' | 'platser' | 'ps';

/** Läs vad som ska kopplas ur adressen: #/koppla/spotify, #/koppla/platser-<id>, eller en återkomst från Spotify/SmartThings. */
export function parseKoppla(hash: string): { what: What; id: string; back: string } | null {
  const m = hash.match(/^#\/koppla\/(spotify|smartthings|defa|kia|platser|ps)(?:-([\w-]+))?/);
  if (m) return { what: m[1] as What, id: m[2] ?? '', back: '' };
  const sp = hash.match(/^#\/kopplingar\?(?:.*&)?spotify=([^&]+)/);
  if (sp) return { what: 'spotify', id: '', back: decodeURIComponent(sp[1]) };
  const st = hash.match(/^#\/kopplingar\?(?:.*&)?st=([^&]+)/);
  if (st) return { what: 'smartthings', id: '', back: decodeURIComponent(st[1]) };
  return null;
}
