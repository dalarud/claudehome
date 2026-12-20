// Alla Claude-flöden i fristående läge, mot ett låtsas-API som kontrollerar varje förfrågan
// som det riktiga gör: rollerna växlar, varje tool_use får sitt tool_result i nästa tur, och
// en tur med tankeblock skickas bara tillbaka med exakt samma historik före sig (append-only).
// Inget anrop går till Anthropic och inget i huset ändras.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class MemStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}

// 00–06: 35 öre, 17–20: 320 öre, annars 100 öre (spot exkl. moms).
const QUARTERS = (day: string) =>
  Array.from({ length: 96 }, (_, q) => {
    const h = Math.floor(q / 4);
    const price = h >= 17 && h < 20 ? 3.2 : h < 6 ? 0.35 : 1.0;
    return { SEK_per_kWh: price, EUR_per_kWh: 0, EXR: 11, time_start: `${day}T${String(h).padStart(2, '0')}:${String((q % 4) * 15).padStart(2, '0')}:00+01:00`, time_end: '' };
  });

function homeFetch(): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('elprisetjustnu')) {
      const m = url.match(/(\d{4})\/(\d{2})-(\d{2})_SE3/)!;
      if (m[3] === '17') return new Response('', { status: 404 });
      return new Response(JSON.stringify(QUARTERS(`${m[1]}-${m[2]}-${m[3]}`)), { status: 200 });
    }
    if (url.includes('open-meteo')) return new Response(JSON.stringify({ current: { temperature_2m: -3, weather_code: 3 }, hourly: { temperature_2m: Array(48).fill(-3) } }), { status: 200 });
    return new Response('', { status: 404 });
  }) as typeof fetch;
}

// ---- låtsas-API:t ---------------------------------------------------------------
type Block = { type: string; [k: string]: unknown };
type Msg = { role: 'user' | 'assistant'; content: string | Block[] };
interface Req { model: string; system: { text: string }[]; messages: Msg[]; tools?: { name: string }[] }

const blocks = (m: Msg): Block[] => (typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content);
const lastUserText = (r: Req) => blocks(r.messages[r.messages.length - 1]).filter((b) => b.type === 'text').map((b) => b.text).join(' ');
/** Läget (andra systemblocket; det första är de fasta instruktionerna). */
const contextOf = (r: Req) => r.system.slice(1).map((s) => s.text).join('\n');

class FakeClaude {
  requests: Req[] = [];
  errors: string[] = [];
  /** Svar som tests sätter: får förfrågan, ger innehållet (eller en HTTP-status). */
  script: (r: Req, n: number) => Block[] | number = () => [{ type: 'text', text: 'Okej.' }];
  private sigPrefix = new Map<string, string>();
  private n = 0;

  validate(r: Req): string | null {
    const ms = r.messages;
    if (!ms.length || ms[0].role !== 'user') return 'första meddelandet måste vara från user';
    for (let i = 0; i < ms.length; i++) {
      if (i > 0 && ms[i].role === ms[i - 1].role) return `två ${ms[i].role} i rad (index ${i})`;
      const uses = ms[i].role === 'assistant' ? blocks(ms[i]).filter((b) => b.type === 'tool_use').map((b) => b.id as string) : [];
      const results = ms[i].role === 'user' ? blocks(ms[i]).filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id as string) : [];
      if (results.length) {
        const prev = i > 0 ? blocks(ms[i - 1]).filter((b) => b.type === 'tool_use').map((b) => b.id as string) : [];
        for (const id of results) if (!prev.includes(id)) return `tool_result ${id} utan tool_use i turen före`;
        // tool_result ska komma först i turen.
        const firstText = blocks(ms[i]).findIndex((b) => b.type !== 'tool_result');
        if (firstText >= 0 && firstText < results.length) return 'tool_result efter text i samma tur';
      }
      if (uses.length) {
        const next = ms[i + 1];
        if (!next) return `tool_use ${uses[0]} sist i historiken utan svar`;
        const got = blocks(next).filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id as string);
        for (const id of uses) if (!got.includes(id)) return `tool_use ${id} saknar tool_result`;
      }
      // Tankeblock: historiken före turen måste vara exakt den som turen skrevs efter.
      if (ms[i].role === 'assistant') {
        for (const b of blocks(ms[i])) {
          if (b.type !== 'thinking') continue;
          const want = this.sigPrefix.get(b.signature as string);
          if (want === undefined) return 'okänt tankeblock';
          if (want !== JSON.stringify(ms.slice(0, i))) return 'historiken före ett tankeblock har ändrats (inte append-only)';
        }
      }
    }
    return null;
  }

  fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.includes('api.anthropic.com')) return new Response('', { status: 404 });
    const r = JSON.parse(String(init?.body)) as Req;
    this.requests.push(r);
    const bad = this.validate(r);
    if (bad) {
      this.errors.push(bad);
      return new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: bad } }), { status: 400, headers: { 'content-type': 'application/json' } });
    }
    const out = this.script(r, this.requests.length);
    if (typeof out === 'number') return new Response(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'fel' } }), { status: out, headers: { 'content-type': 'application/json' } });
    const sig = `sig-${++this.n}`;
    const content: Block[] = r.model.startsWith('claude-haiku') ? out : [{ type: 'thinking', thinking: '', signature: sig }, ...out];
    this.sigPrefix.set(sig, JSON.stringify(r.messages));
    const body = { id: `msg_${this.n}`, type: 'message', role: 'assistant', model: r.model, content, stop_reason: out.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

let toolN = 0;
const use = (name: string, input: Record<string, unknown>): Block => ({ type: 'tool_use', id: `toolu_${++toolN}`, name, input });
const text = (t: string): Block => ({ type: 'text', text: t });

describe('Claude-flöden i fristående läge', () => {
  let api: FakeClaude;
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 11, 16, 10, 5, 0));
    const ls = new MemStorage();
    ls.setItem('claude-home-settings', JSON.stringify({ apiKey: 'sk-test', model: 'claude-sonnet-5-5', name: 'Erik' }));
    vi.stubGlobal('localStorage', ls);
    vi.stubGlobal('window', { setInterval, clearInterval, setTimeout, clearTimeout });
    vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' });
    vi.stubGlobal('location', { hash: '' });
    api = new FakeClaude();
    vi.stubGlobal('fetch', api.fetch);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function boot() {
    const { LocalBackend } = await import('./local');
    api.script = (r) => (/morgonbesked/.test(lastUserText(r)) ? [text('BESKED: God morgon, Erik.\nFÖRSLAG: inget')] : [text('Okej.')]);
    const b = new LocalBackend(homeFetch());
    await b.start();
    await until(() => b.state.journal.some((j) => /Morgonbeskedet skrevs/.test(j.text)));
    return b;
  }
  async function until(f: () => boolean, ms = 3000) {
    const end = Date.now() + ms;
    while (!f()) {
      if (Date.now() > end) throw new Error('väntade för länge');
      await new Promise((r) => setTimeout(r, 5));
    }
  }
  const settled = (b: { state: { conversation: { status: string } } }) => until(() => b.state.conversation.status !== 'thinking');

  it('läsverktyg körs direkt och svaret kommer i samma fråga', async () => {
    const b = await boot();
    api.requests = [];
    api.script = (r, n) => (n === 1 ? [text('Jag kollar.'), use('elpris', { dag: 'idag', fran: 17, till: 20 })] : [text(`Dyrast 17–20. ${JSON.stringify(blocks(r.messages.at(-1)!)[0].content).slice(0, 60)}`)]);
    b.actions.ask('Vad kostar elen i kväll?');
    await settled(b);
    expect(api.errors).toEqual([]);
    expect(b.state.conversation.reply).toMatch(/320/);
    expect(b.state.conversation.status).toBe('done');
    expect(api.requests[0].model).toBe('claude-sonnet-5-5');
    expect(contextOf(api.requests[0])).toMatch(/ELPRIS NU \(kl\. 10–11\): 100 öre/);
    b.stop();
  });

  it('skrivverktyg väntar på ja, körs, och kan ångras', async () => {
    const b = await boot();
    api.requests = [];
    api.script = (_r, n) => (n === 1 ? [use('lagg_till_inkop', { saker: ['mjölk'] })] : [text('Klart, mjölk står på listan.')]);
    b.actions.ask('Lägg till mjölk');
    await until(() => b.state.conversation.status === 'asking');
    expect(b.state.conversation.steps[0]).toMatch(/mjölk/);
    expect(b.state.shopping.some((s) => s.name.toLowerCase() === 'mjölk')).toBe(false);
    b.actions.confirmConversation(true);
    await until(() => b.state.conversation.status === 'done');
    expect(api.errors).toEqual([]);
    expect(b.state.shopping.some((s) => s.name.toLowerCase() === 'mjölk')).toBe(true);
    expect(b.state.conversation.reply).toMatch(/Klart/);
    b.actions.undoConversation();
    expect(b.state.shopping.some((s) => s.name.toLowerCase() === 'mjölk')).toBe(false);
    b.stop();
  });

  it('nej skickas som svar och Claude fortsätter utan fel', async () => {
    const b = await boot();
    api.requests = [];
    api.script = (_r, n) => (n === 1 ? [use('starta_timer', { namn: 'Ägg', minuter: 7 })] : [text('Okej, ingen timer.')]);
    b.actions.ask('Timer för äggen');
    await until(() => b.state.conversation.status === 'asking');
    b.actions.confirmConversation(false);
    await until(() => b.state.conversation.reply === 'Okej, ingen timer.');
    expect(api.errors).toEqual([]);
    expect(JSON.stringify(api.requests[1].messages.at(-1))).toMatch(/sa nej/);
    b.stop();
  });

  it('en ny fråga medan Claude väntar på ja/nej ger inget fel', async () => {
    const b = await boot();
    api.requests = [];
    api.script = (_r, n) => (n === 1 ? [text('Ska jag?'), use('elpris', { dag: 'idag' }), use('starta_timer', { namn: 'Pizza', minuter: 12 })] : [text('Elen kostar 100 öre nu.')]);
    b.actions.ask('Timer för pizzan och vad kostar elen?');
    await until(() => b.state.conversation.status === 'asking');
    b.actions.ask('Glöm det. Vad kostar elen?');
    await settled(b);
    expect(api.errors).toEqual([]);
    expect(b.state.conversation.status).toBe('done');
    expect(b.state.timers.length).toBe(0);
    b.stop();
  });

  it('läs och skriv i samma tur: båda svaren skickas efter ja', async () => {
    const b = await boot();
    api.requests = [];
    api.script = (_r, n) => (n === 1 ? [use('basta_tid', { timmar: 3 }), use('lagg_till_inkop', { saker: ['diskmedel'] })] : [text('Klart.')]);
    b.actions.ask('Köp diskmedel och säg när disken ska gå');
    await until(() => b.state.conversation.status === 'asking');
    b.actions.confirmConversation(true);
    await until(() => b.state.conversation.status === 'done');
    expect(api.errors).toEqual([]);
    b.stop();
  });

  it('ett långt samtal håller sig giltigt (append-only) när historiken blir lång', async () => {
    const b = await boot();
    api.requests = [];
    api.script = (r) => (/elpris/.test(lastUserText(r)) && !blocks(r.messages.at(-1)!).some((x) => x.type === 'tool_result') ? [use('elpris', { dag: 'idag' })] : [text('Svar.')]);
    for (let i = 0; i < 14; i++) {
      b.actions.ask(i % 2 ? `Fråga ${i} om elpris` : `Fråga ${i}`);
      await settled(b);
      expect(b.state.conversation.status, `fråga ${i}: ${b.state.conversation.reply} ${api.errors.join(';')}`).toBe('done');
    }
    expect(api.errors).toEqual([]);
    b.stop();
  });

  it('ett API-fel visas lugnt, och nästa fråga fungerar', async () => {
    const b = await boot();
    api.requests = [];
    api.script = (_r, n) => (n === 1 ? 500 : n === 2 ? 500 : [text('Nu gick det.')]);
    b.actions.ask('Hej');
    await settled(b);
    expect(b.state.conversation.status).toBe('error');
    b.actions.ask('Hej igen');
    await settled(b);
    expect(b.state.conversation.reply).toBe('Nu gick det.');
    expect(api.errors).toEqual([]);
    b.stop();
  });

  it('morgonbeskedet skrivs på morgonen utan pris "nu", och ja kör förslaget', async () => {
    vi.setSystemTime(new Date(2026, 11, 16, 6, 10, 0));
    const { LocalBackend } = await import('./local');
    api.script = (r) =>
      /morgonbesked/.test(lastUserText(r))
        ? [text('BESKED: God morgon, Erik. Dyrast 17–18 (320 öre).\nFÖRSLAG: Ska jag lägga till kaffe på inköpslistan?')]
        : blocks(r.messages.at(-1)!).some((x) => x.type === 'tool_result')
          ? [text('Kaffe står på listan.')]
          : [use('lagg_till_inkop', { saker: ['kaffe'] })];
    const b = new LocalBackend(homeFetch());
    await b.start();
    await until(() => b.state.brief.proposal !== '');
    const req = api.requests.find((r) => /morgonbesked/.test(lastUserText(r)))!;
    expect(req.model).toBe('claude-haiku-5-5');
    expect(contextOf(req)).not.toMatch(/ELPRIS NU/);
    expect(contextOf(req)).toMatch(/ELPRISET I DAG/);
    expect(b.state.brief.text).toMatch(/320 öre/);
    b.actions.answerBrief(true);
    await until(() => /Kaffe står på listan\.$/.test(b.state.brief.text));
    expect(b.state.brief.text).toMatch(/^God morgon, Erik\./);
    expect(b.state.shopping.some((s) => s.name.toLowerCase() === 'kaffe')).toBe(true);
    expect(b.state.journal.some((j) => /kaffe/i.test(j.text) && j.canUndo)).toBe(true);
    expect(api.errors).toEqual([]);
    b.stop();
  });

  it('ett morgonbesked med ett påhittat elpris byts mot panelens egen text', async () => {
    vi.setSystemTime(new Date(2026, 11, 16, 6, 10, 0));
    const { LocalBackend } = await import('./local');
    api.script = () => [text('BESKED: God morgon. Elen kostar 70 öre nu.\nFÖRSLAG: inget')];
    const b = new LocalBackend(homeFetch());
    await b.start();
    await until(() => b.state.journal.some((j) => /hade ett elpris som inte stämde/.test(j.text)));
    expect(b.state.brief.text).not.toMatch(/70 öre/);
    expect(b.state.brief.text).toMatch(/God morgon, Erik/);
    b.stop();
  });

  it('inget morgonbesked skrivs vid midnatt', async () => {
    vi.setSystemTime(new Date(2026, 11, 16, 0, 10, 0));
    const { LocalBackend } = await import('./local');
    const b = new LocalBackend(homeFetch());
    await b.start();
    await new Promise((r) => setTimeout(r, 50));
    expect(api.requests.some((r) => /morgonbesked/.test(lastUserText(r)))).toBe(false);
    b.stop();
  });

  it('Varför? i Dagboken frågar Claude med posten och läget', async () => {
    const b = await boot();
    api.requests = [];
    api.script = () => [text('Värmen sänktes för att elen var dyr. Ni behöver inte göra något.')];
    b.actions.setHeatMode('sparsam');
    const e = b.state.journal.find((j) => /Sparsam/.test(j.text))!;
    const svar = await b.actions.explainEntry!(e.id);
    expect(svar).toMatch(/elen var dyr/);
    expect(contextOf(api.requests[0])).toMatch(/Sparsam/);
    expect(api.requests[0].model).toBe('claude-haiku-5-5');
    b.stop();
  });

  it('Claude skriver en rutin av egna ord, och den sparas först efter ja', async () => {
    const b = await boot();
    api.requests = [];
    api.script = (_r, n) =>
      n === 1
        ? [text('Så här blir rutinen.'), use('skapa_rutin', { namn: 'Glöm inte tvätten', egna_ord: 'säg till när tvätten är klar', nar: { typ: 'klar', enhet: 'Tvättmaskinen' }, gor: [{ typ: 'saga', text: 'Tvätten är klar.' }] })]
        : [text('Rutinen är sparad.')];
    b.actions.ask('Säg till när tvätten är klar');
    await until(() => b.state.conversation.status === 'asking');
    expect(b.state.claude?.rutiner.some((r) => r.namn === 'Glöm inte tvätten')).toBe(false);
    b.actions.confirmConversation(true);
    await until(() => b.state.conversation.status === 'done');
    expect(b.state.conversation.reply, b.state.conversation.reply).toBe('Rutinen är sparad.');
    expect(b.state.claude?.rutiner.some((r) => r.namn === 'Glöm inte tvätten')).toBe(true);
    expect(api.errors).toEqual([]);
    b.stop();
  });

  it('en vana blir ett förslag i Dagboken, och ja sparar rutinen', async () => {
    const starts = Array.from({ length: 5 }, (_, i) => ({ enhet: 'Tvättmaskinen', t: new Date(2026, 11, 15 - i * 2, 18, 10).getTime() }));
    const ls = localStorage as unknown as MemStorage;
    await boot().then((b) => b.stop());
    const p = JSON.parse(ls.getItem('claude-home-local')!);
    p.starts = starts;
    ls.setItem('claude-home-local', JSON.stringify(p));
    const b = await boot();
    expect(b.state.lesson?.text).toMatch(/Tvättmaskinen har startats 5 gånger/);
    b.actions.answerLesson(true);
    await until(() => (b.state.claude?.rutiner ?? []).some((r) => /tvättmaskinen/i.test(r.namn)));
    expect(b.state.lesson).toBeNull();
    b.stop();
  });

  it('en dyr topp på väg blir en notis på Hem, formulerad av Claude med rätt siffror', async () => {
    vi.setSystemTime(new Date(2026, 11, 16, 15, 34, 58));
    const b = await boot();
    api.script = (r) => (/dyr/.test(contextOf(r)) ? [text('Elen blir dyr 17–20, upp till 320 öre. Vänta med disken.')] : [text('Okej.')]);
    await until(() => !!b.state.claude?.notice, 5000);
    expect(b.state.claude?.notice?.who).toBe('Claude');
    expect(b.state.claude?.notice?.text).toMatch(/320 öre/);
    b.stop();
  });

  it('en notis med påhittat pris ersätts av panelens egen text', async () => {
    vi.setSystemTime(new Date(2026, 11, 16, 15, 34, 58));
    const b = await boot();
    api.script = () => [text('Elen blir dyr snart, 450 öre!')];
    await until(() => !!b.state.claude?.notice, 5000);
    expect(b.state.claude?.notice?.who).toBe('Panelen');
    expect(b.state.claude?.notice?.text).toMatch(/320 öre/);
    b.stop();
  });

  it('reseråd kommer från Claude', async () => {
    const b = await boot();
    api.script = () => [text('Åk före 16 så slipper du köerna.')];
    expect(await b.actions.tripAdvice!('Resa till Jönköping, 20 min.')).toMatch(/Åk före 16/);
    b.stop();
  });

  it('nej till morgonbeskedets förslag behåller beskedet och gör inget', async () => {
    vi.setSystemTime(new Date(2026, 11, 16, 6, 10, 0));
    const { LocalBackend } = await import('./local');
    api.script = () => [text('BESKED: God morgon, Erik.\nFÖRSLAG: Ska jag lägga till kaffe på inköpslistan?')];
    const b = new LocalBackend(homeFetch());
    await b.start();
    await until(() => b.state.brief.proposal !== '');
    const n = api.requests.length;
    b.actions.answerBrief(false);
    expect(b.state.brief.text).toBe('God morgon, Erik.');
    expect(b.state.brief.proposal).toBe('');
    await new Promise((r) => setTimeout(r, 30));
    expect(api.requests.length).toBe(n);
    b.stop();
  });
});
