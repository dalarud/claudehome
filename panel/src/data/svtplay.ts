// SVT Play: sök program, avsnittens längd och tv-tablån, från SVT:s öppna programgränssnitt
// (Contento, samma som svtplay.se använder). Anropen går direkt från panelen (CORS är öppet)
// och kräver ingen nyckel. Bara läsning.

// SVT vill veta vilken app som frågar (mallen lag-app-miljö).
const UA = 'hemmet-panel-prod';
const API = `https://api.svt.se/contento/graphql?ua=${UA}`;

type Fetch = typeof fetch;

export type SvtAvsnitt = { namn: string; sek: number; fran: string; url: string };
export type SvtTraff = { namn: string; typ: 'serie' | 'avsnitt' | 'film' | 'annat'; url: string; sek?: number; live?: boolean; avsnitt: SvtAvsnitt[] };
export type SvtSandning = { namn: string; start: number; slut: number };
export type SvtKanal = { id: string; namn: string; nu: SvtSandning | null; sedan: SvtSandning[] };

async function gql<T>(query: string, f: Fetch): Promise<T> {
  const r = await f(API, { method: 'POST', headers: { 'content-type': 'application/json', 'x-svt-user-agent': UA }, body: JSON.stringify({ query }) });
  if (!r.ok) throw new Error(`SVT Play svarade ${r.status}`);
  const j = (await r.json()) as { data?: T; errors?: { message: string }[] };
  if (!j.data) throw new Error(j.errors?.[0]?.message ?? 'SVT Play svarade inte');
  return j.data;
}

const q = (s: string) => JSON.stringify(s);
const ren = (s: string) => s.replace(/<\/?em>/g, '').trim();

/** Sök på SVT Play. De två bästa programmen får sina senaste avsnitt med längd. */
export async function svtSok(sok: string, f: Fetch = (...a) => fetch(...a)): Promise<SvtTraff[]> {
  type Item = { __typename: string; name?: string; duration?: number; urls?: { svtplay?: string }; live?: { liveNow?: boolean } | null };
  const d = await gql<{ searchPage: { flat: { hits: { teaser: { heading: string; item: Item | null } | null }[] } | null } }>(
    `query { searchPage(query: ${q(sok)}, maxHits: 6) { flat { hits { teaser { heading item { __typename
      ... on TvShow { name urls { svtplay } } ... on KidsTvShow { name urls { svtplay } } ... on TvSeries { name urls { svtplay } }
      ... on Episode { name duration urls { svtplay } live { liveNow } } ... on Single { name duration urls { svtplay } live { liveNow } } } } } } } }`,
    f,
  );
  const hits = (d.searchPage.flat?.hits ?? []).flatMap((h) => (h.teaser?.item ? [{ rubrik: ren(h.teaser.heading), item: h.teaser.item }] : []));
  const traffar: SvtTraff[] = hits.slice(0, 5).map(({ rubrik, item }) => {
    const t = item.__typename;
    const typ = /TvShow|KidsTvShow|TvSeries/.test(t) ? 'serie' : t === 'Episode' ? 'avsnitt' : t === 'Single' ? 'film' : 'annat';
    return { namn: item.name || rubrik, typ, url: item.urls?.svtplay ?? '', sek: item.duration, live: !!item.live?.liveNow, avsnitt: [] };
  });
  // Senaste avsnitten för de två första programmen.
  await Promise.all(
    traffar.filter((t) => t.typ === 'serie' && t.url).slice(0, 2).map(async (t) => {
      try {
        t.avsnitt = await svtAvsnitt(t.url, f);
      } catch {
        /* utan avsnitt */
      }
    }),
  );
  return traffar;
}

/** Avsnitten på ett programs sida (första sektionen, oftast den senaste säsongen). */
export async function svtAvsnitt(path: string, f: Fetch = (...a) => fetch(...a)): Promise<SvtAvsnitt[]> {
  type It = { __typename: string; name?: string; duration?: number; validFrom?: string; urls?: { svtplay?: string } };
  const d = await gql<{ detailsPageByPath: { associatedContent: { name: string; items: { heading: string; item: It | null }[] }[] | null } | null }>(
    `query { detailsPageByPath(path: ${q(path)}) { associatedContent { name items { heading item { __typename
      ... on Episode { name duration validFrom urls { svtplay } } ... on Single { name duration validFrom urls { svtplay } } } } } } }`,
    f,
  );
  const sek = d.detailsPageByPath?.associatedContent ?? [];
  const forsta = sek.find((s) => s.items?.some((i) => i.item?.duration)) ?? sek[0];
  return (forsta?.items ?? [])
    .flatMap((i) => (i.item && i.item.duration ? [{ namn: i.item.name || ren(i.heading), sek: i.item.duration, fran: i.item.validFrom ?? '', url: i.item.urls?.svtplay ?? '' }] : []))
    .slice(0, 6);
}

const KANAL: Record<string, string> = { svt1: 'ch-svt1', svt2: 'ch-svt2', barn: 'ch-barnkanalen', kunskap: 'ch-kunskapskanalen', svt24: 'ch-svt24' };

/** Vad som sänds nu och härnäst. kanal: svt1, svt2, barn, kunskap, svt24 eller alla. */
export async function svtTabla(kanal: string, now: Date, f: Fetch = (...a) => fetch(...a)): Promise<SvtKanal[]> {
  type B = { name: string; start: string; end: string };
  const d = await gql<{ channels: { channels: { id: string; name: string; running: B | null; schedule: B[] | null }[] } }>(
    'query { channels { channels { id name running { name start end } schedule { name start end } } } }',
    f,
  );
  const s = (b: B): SvtSandning => ({ namn: b.name, start: Date.parse(b.start), slut: Date.parse(b.end) });
  const id = KANAL[kanal];
  return d.channels.channels
    .filter((c) => !id || c.id === id)
    .map((c) => ({
      id: c.id,
      namn: c.name,
      nu: c.running && c.running.name !== 'Sändningsuppehåll' ? s(c.running) : null,
      sedan: (c.schedule ?? []).map(s).filter((b) => b.start > now.getTime() && b.namn !== 'Sändningsuppehåll').slice(0, id ? 8 : 4),
    }));
}

export const minuter = (sek: number) => Math.max(1, Math.round(sek / 60));
const hm = (t: number) => new Date(t).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' });
const dag = (iso: string) => (iso ? new Date(iso).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', timeZone: 'Europe/Stockholm' }) : '');

/** Sökträffarna som text till Claude. */
export function sokText(traffar: SvtTraff[]): string {
  if (!traffar.length) return 'Inget på SVT Play matchade sökningen.';
  return traffar
    .map((t) => {
      const typ = t.typ === 'serie' ? 'program' : t.typ === 'film' ? 'film/enstaka' : t.typ;
      let s = `${t.namn} (${typ}${t.sek ? `, ${minuter(t.sek)} min` : ''}${t.live ? ', sänds direkt nu' : ''})`;
      if (t.avsnitt.length) s += `: senaste avsnitt ${t.avsnitt.slice(0, 4).map((a) => `”${a.namn}” ${minuter(a.sek)} min${a.fran ? ` (${dag(a.fran)})` : ''}`).join(', ')}`;
      return s;
    })
    .join('; ');
}

/** Tablån som text till Claude. */
export function tablaText(kanaler: SvtKanal[]): string {
  if (!kanaler.length) return 'Ingen sådan kanal.';
  return kanaler
    .map((c) => `${c.namn}: ${c.nu ? `nu ${c.nu.namn} (till ${hm(c.nu.slut)})` : 'inget just nu'}${c.sedan.length ? `; sedan ${c.sedan.map((b) => `${hm(b.start)} ${b.namn}`).join(', ')}` : ''}`)
    .join('. ');
}
