// Anteckningar om fel från edge-funktionerna (se halsa.ts). Skriver bara när läget ändras.

import { getStore } from '@netlify/blobs';
import { NAMN, type Fel, type KopplingId } from './halsa';


const halsaStore = () => getStore({ name: 'halsa', consistency: 'strong' });
/** Senast kända läge per koppling i den här processen, så att lyckade anrop inte skriver. */
const kant = new Map<KopplingId, string | null>();

/** En tjänst sa nej till inloggningen (text), eller fungerade igen (null). Skriver bara vid ändring. */
export async function noteraFel(id: KopplingId, text: string | null): Promise<void> {
  try {
    if (kant.has(id) && kant.get(id) === text) return;
    const s = halsaStore();
    const nu = (await s.get(`fel:${id}`, { type: 'json' })) as Fel | null;
    if (text === null) {
      if (nu) await s.delete(`fel:${id}`);
    } else if (!nu || nu.text !== text) await s.setJSON(`fel:${id}`, { text, sedan: nu?.sedan ?? Date.now() } satisfies Fel);
    kant.set(id, text);
  } catch {
    /* hälsan får aldrig stoppa det riktiga anropet */
  }
}

export async function lasFel(): Promise<Partial<Record<KopplingId, Fel>>> {
  const s = halsaStore();
  const ut: Partial<Record<KopplingId, Fel>> = {};
  for (const id of Object.keys(NAMN) as KopplingId[]) {
    const f = (await s.get(`fel:${id}`, { type: 'json' })) as Fel | null;
    if (f) ut[id] = f;
  }
  return ut;
}

/** Bara för tester. */
export function glomKant(): void {
  kant.clear();
}
