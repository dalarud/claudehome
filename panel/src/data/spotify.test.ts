import { describe, expect, it } from 'vitest';
import { SpotifyClient } from './spotify';
import { ALLOWED, missingScopes } from '../../netlify/edge-functions/spotify';

type Call = { url: string; method: string; body?: unknown };

function client(reply: (c: Call) => Response = () => new Response(null, { status: 204 })) {
  const calls: Call[] = [];
  const f = (async (u: string, init: RequestInit = {}) => {
    const c = { url: String(u).replace('/spotify', ''), method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(c);
    return reply(c);
  }) as unknown as typeof fetch;
  return { sp: new SpotifyClient(f), calls };
}

const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status });

describe('Spotify-proxyns regler', () => {
  it('släpper igenom det spelaren behöver och inget annat', () => {
    for (const p of ['me/player', 'me/library', 'me/library/contains', 'me/playlists', 'search', 'artists/abc/albums', 'albums/abc', 'playlists/abc/items', 'playlists/abc/tracks'])
      expect(ALLOWED.test(p), p).toBe(true);
    for (const p of ['users/x/playlists', 'browse/categories', 'artists/abc/top-tracks', '../me', 'audiobooks/x']) expect(ALLOWED.test(p), p).toBe(false);
  });

  it('ser när en äldre inloggning saknar nya behörigheter', () => {
    expect(missingScopes('user-read-playback-state')).toContain('user-library-modify');
    expect(missingScopes(undefined).length).toBeGreaterThan(3);
  });
});

describe('SpotifyClient', () => {
  it('spelar en lista från en viss låt, och en låtlista från rätt plats', async () => {
    const { sp, calls } = client();
    await sp.play({ deviceId: 'd1', context: 'spotify:playlist:p', offset: 'spotify:track:t2' });
    await sp.play({ context: 'spotify:artist:a', offset: 'spotify:track:t2' });
    await sp.play({ uris: ['spotify:track:a', 'spotify:track:b'], offset: 'spotify:track:b' });
    expect(calls[0]).toMatchObject({ url: '/api/me/player/play?device_id=d1', body: { context_uri: 'spotify:playlist:p', offset: { uri: 'spotify:track:t2' } } });
    expect(calls[1].body).toEqual({ context_uri: 'spotify:artist:a' });
    expect(calls[2].body).toEqual({ uris: ['spotify:track:a', 'spotify:track:b'], offset: { position: 1 } });
  });

  it('sparar via /me/library och faller tillbaka på /me/tracks', async () => {
    const { sp, calls } = client((c) => (c.url.startsWith('/api/me/library') ? json({ error: { status: 404, message: 'x' } }, 404) : new Response(null, { status: 204 })));
    await sp.setSaved(['spotify:track:t1'], true);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['PUT /api/me/library?uris=spotify%3Atrack%3At1', 'PUT /api/me/tracks?ids=t1']);
  });

  it('ber om ny inloggning när Spotify nekar att spara', async () => {
    const { sp } = client(() => json({ error: { status: 403, message: 'Insufficient client scope' } }, 403));
    await expect(sp.createPlaylist('Julmiddag')).rejects.toThrow(/Logga in igen/);
  });
});
