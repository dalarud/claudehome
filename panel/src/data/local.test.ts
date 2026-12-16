import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseBrief, describeCall } from './claude';
import { pricesFromRows } from './sources';

// Minimal webbläsarmiljö för LocalBackend (vitest kör i node).
class MemStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}

const QUARTERS = (day: string) =>
  Array.from({ length: 96 }, (_, q) => {
    const h = Math.floor(q / 4);
    const price = h >= 17 && h < 20 ? 3.2 : h < 6 ? 0.35 : 1.0; // SEK/kWh
    return { SEK_per_kWh: price, EUR_per_kWh: 0, EXR: 11, time_start: `${day}T${String(h).padStart(2, '0')}:${String((q % 4) * 15).padStart(2, '0')}:00+01:00`, time_end: '' };
  });

function fakeFetch(calls: string[]): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('elprisetjustnu')) {
      const m = url.match(/(\d{4})\/(\d{2})-(\d{2})_SE3/)!;
      if (m[3] === '17') return new Response('', { status: 404 });
      return new Response(JSON.stringify(QUARTERS(`${m[1]}-${m[2]}-${m[3]}`)), { status: 200 });
    }
    if (url.includes('open-meteo')) {
      return new Response(JSON.stringify({ current: { temperature_2m: -3, weather_code: 3 }, hourly: { temperature_2m: Array(48).fill(-3) } }), { status: 200 });
    }
    return new Response('', { status: 500 });
  }) as typeof fetch;
}

describe('datakällor och Claude-hjälpare', () => {
  it('kvartspriser blir öre per timme', () => {
    const h = pricesFromRows(QUARTERS('2026-12-16'));
    expect(h).toHaveLength(24);
    expect(h[0]).toBe(35);
    expect(h[18]).toBe(320);
  });

  it('läser morgonbeskedets två rader', () => {
    expect(parseBrief('BESKED: God morgon, Erik. Elen är dyr i kväll.\nFÖRSLAG: Starta disken kl 03.')).toEqual({
      text: 'God morgon, Erik. Elen är dyr i kväll.',
      proposal: 'Starta disken kl 03.',
    });
    expect(parseBrief('BESKED: Hej.\nFÖRSLAG: inget').proposal).toBe('');
    expect(parseBrief('Bara text.').text).toBe('Bara text.');
  });

  it('beskriver verktygsanrop på svenska', () => {
    expect(describeCall({ id: '1', name: 'lagg_till_inkop', input: { saker: ['mjölk', 'ägg'] } })).toBe('Lägga till mjölk, ägg på inköpslistan.');
    expect(describeCall({ id: '1', name: 'tand_slack', input: { rum: 'kok', niva: 0 } })).toBe('Släcka i köket (simulerat).');
  });
});

describe('fristående läge', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 16, 10, 5, 0));
    vi.stubGlobal('localStorage', new MemStorage());
    vi.stubGlobal('window', { setInterval, clearInterval, setTimeout, clearTimeout });
    vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' });
    vi.stubGlobal('location', { hash: '' });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function boot() {
    const { LocalBackend } = await import('./local');
    const calls: string[] = [];
    const b = new LocalBackend(fakeFetch(calls));
    await b.start();
    return { b, calls };
  }

  it('räknar fram dagens plan från riktiga priser, i skuggläge', async () => {
    const { b, calls } = await boot();
    const h = b.state.heat;
    expect(calls.some((u) => u.includes('2026/12-16_SE3'))).toBe(true);
    expect(h.prices[18]).toBe(320);
    expect(h.codes).toHaveLength(24);
    expect(h.codes.slice(17, 20)).toBe('sss'); // Balans sparar i toppen
    expect(h.shadow).toBe(true);
    expect(h.status).toBe('väntar');
    expect(h.text).toMatch(/Elen kostar över 3 kr\/kWh i kväll 17–20/);
    expect(h.cost).toBeGreaterThan(0);
    expect(b.state.outdoor).toBe(-3);
    b.stop();
  });

  it('godkänn, byt läge och ångra loggas i dagboken', async () => {
    const { b } = await boot();
    b.actions.approvePlan();
    expect(b.state.heat.status).toBe('aktiv');
    b.actions.setHeatMode('sparsam');
    expect(b.state.heat.mode).toBe('sparsam');
    const e = b.state.journal.find((j) => j.text.includes('Sparsam'))!;
    expect(e.canUndo).toBe(true);
    b.actions.undo(e.id);
    expect(b.state.heat.mode).toBe('balans');
    expect(b.state.journal.some((j) => j.text.startsWith('Ångrat: Värmeläget'))).toBe(true);
    b.stop();
  });

  it('timer, inköpslista och kalender sparas lokalt', async () => {
    const { b } = await boot();
    b.actions.addTimer!('Ägg', 180);
    b.actions.addShop!('mjölk');
    b.actions.addEvent!('2026-12-16', '16:00', 'Simskola');
    expect(b.state.timers[0].remaining).toBe(180);
    vi.advanceTimersByTime(60_000);
    expect(b.state.timers[0].remaining).toBe(120);
    expect(b.state.shopping[0].name).toBe('Mjölk');
    expect(b.state.calendar.today[0].title).toBe('Simskola');
    const stored = JSON.parse(localStorage.getItem('claude-home-local')!);
    expect(stored.shopping).toHaveLength(1);
    vi.advanceTimersByTime(121_000);
    expect(b.state.journal.some((j) => j.text === 'Timern Ägg är klar.')).toBe(true);
    b.stop();
  });

  it('larmet kräver en vald kod', async () => {
    const { b } = await boot();
    expect(await b.actions.setAlarm('armed_night', '1234')).toBe(false);
    expect(await b.actions.setAlarmCode!('', '2468')).toBe(true);
    expect(await b.actions.setAlarm('armed_night', '1111')).toBe(false);
    expect(await b.actions.setAlarm('armed_night', '2468')).toBe(true);
    expect(b.state.alarm).toBe('armed_night');
    expect(await b.actions.setAlarmCode!('0000', '1357')).toBe(false);
    expect(JSON.stringify(localStorage.getItem('claude-home-settings'))).not.toContain('2468');
    b.stop();
  });

  it('enkla kommandon fungerar utan API-nyckel', async () => {
    const { b } = await boot();
    b.actions.ask('Starta en timer på 5 min för pastan');
    expect(b.state.conversation.status).toBe('asking');
    expect(b.state.conversation.steps[0]).toBe('Starta en timer: Pastan, 5 min.');
    b.actions.confirmConversation(true);
    expect(b.state.conversation.status).toBe('done');
    expect(b.state.timers.some((t) => t.name === 'Pastan')).toBe(true);
    b.actions.undoConversation();
    expect(b.state.timers.some((t) => t.name === 'Pastan')).toBe(false);
    b.actions.ask('Vad kostar elen nu?');
    expect(b.state.conversation.reply).toMatch(/1,00 kr\/kWh/);
    b.stop();
  });
});
