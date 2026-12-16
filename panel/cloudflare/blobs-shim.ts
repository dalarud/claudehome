// Ersätter @netlify/blobs när panelen körs på Cloudflare (se wrangler.jsonc, "alias").
// Allt sparas i en enda Durable Object (HomeStore) med SQLite-lagring. Inne i den
// skrivs direkt till lagringen; utanför (kodspärren i Workern) går anropen dit.

export interface Backend {
  kvGet(key: string): Promise<unknown>;
  kvPut(key: string, value: unknown): Promise<void>;
  kvDelete(key: string): Promise<void>;
}

let backend: Backend | null = null;
export function setBackend(b: Backend): void {
  backend = b;
}

type GetOpts = { type?: 'text' | 'json' | 'arrayBuffer' };

class Store {
  constructor(private name: string) {}
  private k(key: string) {
    return `${this.name}/${key}`;
  }
  private get b(): Backend {
    if (!backend) throw new Error('Ingen lagring.');
    return backend;
  }
  async get(key: string, opts: GetOpts = {}): Promise<unknown> {
    const v = await this.b.kvGet(this.k(key));
    if (v === undefined || v === null) return null;
    if (opts.type === 'json') return typeof v === 'string' ? JSON.parse(v) : v;
    if (opts.type === 'arrayBuffer') {
      if (v instanceof ArrayBuffer) return v;
      if (ArrayBuffer.isView(v)) return v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength);
      return new TextEncoder().encode(String(v)).buffer;
    }
    if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) return new TextDecoder().decode(v as ArrayBuffer);
    return typeof v === 'string' ? v : JSON.stringify(v);
  }
  async set(key: string, value: string | ArrayBuffer | Uint8Array, opts: { onlyIfNew?: boolean } = {}): Promise<void> {
    if (opts.onlyIfNew && (await this.b.kvGet(this.k(key))) != null) return;
    const v = value instanceof Uint8Array ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) : value;
    await this.b.kvPut(this.k(key), v);
  }
  async setJSON(key: string, value: unknown, opts: { onlyIfNew?: boolean } = {}): Promise<void> {
    await this.set(key, JSON.stringify(value), opts);
  }
  async delete(key: string): Promise<void> {
    await this.b.kvDelete(this.k(key));
  }
}

export function getStore(opts: { name: string; consistency?: string } | string): Store {
  return new Store(typeof opts === 'string' ? opts : opts.name);
}
