import { describe, expect, it } from 'vitest';
import { sokText, svtSok, svtTabla, tablaText } from './svtplay';

const svar = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200 });

describe('SVT Play', () => {
  it('söker program och hämtar senaste avsnitten med längd', async () => {
    const fragor: string[] = [];
    const f = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      const q = JSON.parse(String(init?.body)).query as string;
      fragor.push(q);
      if (q.includes('searchPage'))
        return svar({ searchPage: { flat: { hits: [
          { teaser: null },
          { teaser: { heading: '<em>Agenda</em>', item: { __typename: 'TvShow', name: 'Agenda', urls: { svtplay: '/agenda' } } } },
          { teaser: { heading: 'Elpriskris?', item: { __typename: 'Episode', name: 'Elpriskris?', duration: 2618, urls: { svtplay: '/video/x' }, live: null } } },
        ] } } });
      return svar({ detailsPageByPath: { associatedContent: [{ name: '2026', items: [
        { heading: 'Elpriskris?', item: { __typename: 'Episode', name: 'Elpriskris?', duration: 2618, validFrom: '2026-12-13T21:15:00+01:00', urls: { svtplay: '/video/x' } } },
      ] }] } });
    }) as typeof fetch;
    const t = await svtSok('agenda', f);
    expect(t[0]).toMatchObject({ namn: 'Agenda', typ: 'serie', avsnitt: [{ namn: 'Elpriskris?', sek: 2618 }] });
    expect(fragor[1]).toContain('"/agenda"');
    expect(sokText(t)).toBe('Agenda (program): senaste avsnitt ”Elpriskris?” 44 min (13 dec.); Elpriskris? (avsnitt, 44 min)');
  });

  it('läser tablån utan sändningsuppehåll', async () => {
    const f = (async () =>
      svar({ channels: { channels: [
        { id: 'ch-svt1', name: 'SVT 1', running: { name: 'Rapport', start: '2026-12-20T18:00:00+01:00', end: '2026-12-20T18:15:00+01:00' }, schedule: [
          { name: 'Rapport', start: '2026-12-20T18:00:00+01:00', end: '2026-12-20T18:15:00+01:00' },
          { name: 'Sändningsuppehåll', start: '2026-12-20T18:15:00+01:00', end: '2026-12-20T18:20:00+01:00' },
          { name: 'Carola', start: '2026-12-20T20:00:00+01:00', end: '2026-12-20T21:00:00+01:00' },
        ] },
        { id: 'ch-svt2', name: 'SVT 2', running: null, schedule: [] },
      ] } })) as unknown as typeof fetch;
    const k = await svtTabla('svt1', new Date('2026-12-20T18:05:00+01:00'), f);
    expect(tablaText(k)).toBe('SVT 1: nu Rapport (till 18:15); sedan 20:00 Carola');
  });
});
