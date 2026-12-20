// Radion: slutadressen till Sveriges Radios strömmar.
//
// SR skickar vidare i två steg: www.sverigesradio.se → live1.sr.se → edgeN.sr.se.
// Mellansteget saknar CORS-huvud, så en iPad som vill styra volymen (Web Audio
// kräver CORS hela vägen) stoppas där. Servern följer stegen och lämnar sista
// adressen, som har CORS. Själva ljudet går direkt från SR till paddan.
//
//   GET /radio/adresser → { "164": "https://edge2.sr.se/p3-mp3-96", … }

const STATIONS = [203, 164, 132, 163, 2562, 4951];
const start = (id: number) => `https://www.sverigesradio.se/topsy/direkt/srapi/${id}.mp3`;
const OK = /^https:\/\/[a-z0-9-]+\.sr\.se\//;

let cache: { at: number; urls: Record<string, string> } | null = null;

/** Följ omdirigeringarna utan att hämta ljudet. */
export async function finalUrl(url: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  let u = url;
  for (let i = 0; i < 5; i++) {
    const res = await fetcher(u, { method: 'GET', redirect: 'manual', headers: { range: 'bytes=0-0' } });
    const loc = res.headers.get('location');
    try {
      await res.body?.cancel();
    } catch {
      /* strunt i det */
    }
    if (res.status >= 300 && res.status < 400 && loc) {
      u = new URL(loc, u).toString();
      continue;
    }
    return res.ok && OK.test(u) ? u : null;
  }
  return null;
}

export default async (req: Request): Promise<Response> => {
  const path = new URL(req.url).pathname.replace(/^\/radio\/?/, '');
  if (path !== 'adresser' || req.method !== 'GET') return new Response('Hittas inte', { status: 404 });
  if (!cache || Date.now() - cache.at > 10 * 60_000) {
    const pairs = await Promise.all(STATIONS.map(async (id) => [String(id), await finalUrl(start(id)).catch(() => null)] as const));
    const urls: Record<string, string> = {};
    for (const [id, u] of pairs) if (u) urls[id] = u;
    cache = { at: Date.now(), urls };
  }
  return new Response(JSON.stringify(cache.urls), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
};

export const config = { path: ['/radio', '/radio/*'] };
