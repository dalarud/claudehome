// Röstens läge för headerns mikrofon, utan att headern behöver känna till motorn.
import type { RostStatus } from './rost';

export type MicLage = RostStatus['lage'] | 'vantar-tryck' | 'ingen';

let nu: { lage: MicLage; info: string; laddat: number } = { lage: 'ingen', info: '', laddat: 0 };

export function micLage() {
  return nu;
}

export function sattMicLage(l: typeof nu): void {
  nu = l;
  window.dispatchEvent(new CustomEvent('ch-mic', { detail: l }));
}

/** Tryck på mikrofonen i headern. */
export function micTryck(): void {
  window.dispatchEvent(new Event('ch-mic-tryck'));
}
