// Felsökningslogg från panelen (t.ex. varför iPadens skärm slocknar).
// Bakom kodspärren som allt annat. Sparar de senaste 400 raderna.
//
//   POST /diag { rader: [{ t, h, d }] }   → { ok }
//   GET  /diag                            → { rader }

import { getStore } from '@netlify/blobs';

type Rad = { t: number; h: string; d?: string; e?: string };

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export default async (req: Request): Promise<Response> => {
  const s = getStore({ name: 'diag', consistency: 'strong' });
  const gamla = ((await s.get('rader', { type: 'json' })) as Rad[] | null) ?? [];
  if (req.method === 'GET') {
    const server = ((await s.get('server', { type: 'json' })) as Rad[] | null) ?? [];
    return json({ rader: [...gamla, ...server].sort((a, b) => a.t - b.t) });
  }
  if (req.method === 'POST') {
    const b = (await req.json().catch(() => ({}))) as { rader?: unknown[] };
    const nya = (Array.isArray(b.rader) ? b.rader : []).slice(0, 100).map((r) => {
      const x = r as Record<string, unknown>;
      return { t: Number(x.t) || Date.now(), h: String(x.h ?? '').slice(0, 60), d: String(x.d ?? '').slice(0, 300), e: String(x.e ?? '').slice(0, 40) };
    });
    await s.setJSON('rader', [...gamla, ...nya].slice(-400));
    return json({ ok: true });
  }
  if (req.method === 'DELETE') {
    await s.setJSON('rader', []);
    await s.setJSON('server', []);
    return json({ ok: true });
  }
  return json({ error: 'Finns inte.' }, 404);
};

export const config = { path: ['/diag'] };
