import type { Actions, HomeState } from './model';

export type Listener = (s: HomeState) => void;

/** Gemensam bas för demoläget och Home Assistant-läget. */
export abstract class Backend {
  abstract state: HomeState;
  abstract actions: Actions;
  private listeners = new Set<Listener>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  protected update(patch: Partial<HomeState> | ((s: HomeState) => Partial<HomeState>)): void {
    const p = typeof patch === 'function' ? patch(this.state) : patch;
    this.state = { ...this.state, ...p };
    for (const l of this.listeners) l(this.state);
  }

  abstract start(): Promise<void>;
}

export function emptyConversation(where = 'Köket'): HomeState['conversation'] {
  return { status: 'idle', question: '', reply: '', steps: [], where };
}
