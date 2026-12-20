// Ge och ta speltid mot ett låtsas-Sony, både om Sony lägger till värdet (delta) och om
// Sony sätter det som dagens gräns (absolut). Panelen ska landa rätt i båda fallen.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatPt, parsePt } from '../lib/ps';

const mem = new Map<string, unknown>();
vi.mock('@netlify/blobs', () => ({
  getStore: () => ({
    get: async (k: string) => (mem.has(k) ? structuredClone(mem.get(k)) : null),
    setJSON: async (k: string, v: unknown) => void mem.set(k, structuredClone(v)),
    delete: async (k: string) => void mem.delete(k),
  }),
}));

const sony = { satt: 'delta' as 'delta' | 'absolut', schema: 3600, once: null as number | null, skickat: [] as string[], kvart: false, spelat: 0, uppdaterad: '' };

function playtime() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59).toISOString();
  return {
    limitSettings: {
      onLimitReached: 'FORCE_LOGOUT',
      limits: [
        ...(sony.once !== null ? [{ duration: formatPt(sony.once), recurrence: 'ONCE' }] : []),
        { duration: 'PT3H', recurrence: 'WEEKLY', nextDateTimeRange: { start: '2000-01-01T00:00:00Z', end: '2000-01-01T23:00:00Z' } },
        { duration: formatPt(sony.schema), recurrence: 'WEEKLY', nextDateTimeRange: { start, end } },
      ],
    },
    history: { usages: sony.spelat ? [{ duration: formatPt(sony.spelat), dateTimeRange: { start, end } }] : [], ...(sony.uppdaterad ? { lastUpdatedDate: sony.uppdaterad } : {}) },
  };
}

const sonyFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const b = JSON.parse(String(init?.body ?? '{}'));
  const ok = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200, headers: { 'content-type': 'application/json' } });
  if (b.operationName === 'ohanaGetFamilyMembers') return ok({ familyMembers: [{ id: 'm1', identity: { familyRole: 'CHILD', accountId: 'a1', onlineId: 'hjalmarud' } }] });
  if (b.operationName === 'ohanaGetPlaytimeLimitData') return ok({ familyMember: { playtime: playtime() } });
  if (b.operationName === 'ohanaGetChildPresences') return ok({ childPresences: [] });
  if (b.operationName === 'updateTodaysPlaytimeLimit') {
    const v = String(b.variables.playtimeDurationChange);
    sony.skickat.push(v);
    // Ett Sony som bara tar emot hela kvartar avrundar det som skickas.
    const sec = sony.kvart ? Math.round(parsePt(v) / 900) * 900 : parsePt(v);
    if (parsePt(v) === 0) sony.once = null;
    else if (sec === 0) return ok({ updateTodaysPlaytimeLimit: { success: true } });
    else sony.once = sony.satt === 'absolut' ? sec : (sony.once ?? sony.schema) + sec;
    return ok({ updateTodaysPlaytimeLimit: { success: true } });
  }
  return new Response('{}', { status: 404 });
}) as typeof fetch;

async function post(body: Record<string, unknown>) {
  const { default: handler } = await import('./ps');
  const p = handler(new Request('https://x/ps/tid', { method: 'POST', body: JSON.stringify({ memberId: 'm1', accountId: 'a1', vem: 'Test', ...body }) }));
  let done = false;
  void p.then(() => (done = true));
  while (!done) await vi.advanceTimersByTimeAsync(1500);
  return (await p).json() as Promise<{ ok: boolean; entry: { text: string; angra: number | null }; barn?: { gransMin: number; kvarSek?: number | null; anvSek?: number; uppdaterad?: number }; steg?: number }>;
}

describe('speltid mot Sony', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    vi.setSystemTime(new Date(2026, 11, 20, 15, 0));
    mem.clear();
    mem.set('auth', { access: 'a', accessExp: Date.now() + 3600_000, refresh: 'r', refreshExp: Date.now() + 1e9, saved: Date.now() });
    Object.assign(sony, { satt: 'delta', schema: 3600, once: null, skickat: [], kvart: false, spelat: 0, uppdaterad: '' });
    vi.stubGlobal('fetch', sonyFetch);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('+1 h när Sony lägger till: en timme skickas och det blir 2 h (inte 3 h)', async () => {
    const r = await post({ minuter: 60 });
    expect(sony.skickat).toEqual(['PT1H']);
    expect(sony.once).toBe(7200);
    expect(r.ok).toBe(true);
    expect(r.barn?.gransMin).toBe(120);
    expect(r.entry.text).toBe('hjalmarud: speltiden i dag ökad från 1 h till 2 h.');
  });

  it('dagens rad i veckoschemat används, inte den första', async () => {
    const r = await post({ minuter: 15 });
    expect(r.entry.text).toMatch(/från 1 h till 1 h 15 min/);
  });

  it('om Sony i stället sätter gränsen rättar panelen sig och kommer ihåg det', async () => {
    sony.satt = 'absolut';
    const r = await post({ minuter: 60 });
    expect(sony.skickat).toEqual(['PT1H', 'PT2H']);
    expect(sony.once).toBe(7200);
    expect(r.ok).toBe(true);
    expect(r.entry.text).toMatch(/rättade/);
    sony.skickat = [];
    await post({ minuter: 30 });
    expect(sony.skickat).toEqual(['PT2H30M']);
    expect(sony.once).toBe(9000);
  });

  it('ta en kvart och ångra tillbaka till veckoschemat', async () => {
    const r = await post({ minuter: -15 });
    expect(sony.skickat).toEqual(['-PT15M']);
    expect(sony.once).toBe(2700);
    expect(r.entry.angra).toBe(60);
    const u = await post({ satt: null });
    expect(sony.once).toBe(3600);
    expect(u.ok).toBe(true);
    expect(u.entry.text).toMatch(/återställd till 1 h \(veckoschemat\)/);
  });

  it('ger på minuten: +5 min blir 1 h 5 min och kvar räknas i sekunder', async () => {
    sony.spelat = 40 * 60 + 30;
    sony.uppdaterad = '2026-12-20T13:55:00.000Z';
    const r = await post({ minuter: 5 });
    expect(sony.skickat).toEqual(['PT5M']);
    expect(sony.once).toBe(3900);
    expect(r.ok).toBe(true);
    expect(r.steg).toBe(1);
    expect(r.entry.text).toBe('hjalmarud: speltiden i dag ökad från 1 h till 1 h 5 min.');
    expect(r.barn?.kvarSek).toBe(3900 - 2430);
    expect(r.barn?.anvSek).toBe(2430);
    expect(r.barn?.uppdaterad).toBe(Date.parse('2026-12-20T13:55:00.000Z'));
  });

  it('−5 min och udda minuter går också, aldrig under fem minuter', async () => {
    await post({ minuter: -5 });
    expect(sony.skickat).toEqual(['-PT5M']);
    expect(sony.once).toBe(3300);
    sony.skickat = [];
    const r = await post({ minuter: -240 });
    expect(sony.once).toBe(300);
    expect(r.entry.text).toMatch(/till 5 min\./);
  });

  it('om Sony avrundar till kvartar lär sig panelen det och räknar i kvartar sedan', async () => {
    sony.kvart = true;
    const r = await post({ minuter: 20 });
    expect(sony.skickat).toEqual(['PT20M']);
    expect(sony.once).toBe(4500);
    expect(r.ok).toBe(true);
    expect(r.steg).toBe(15);
    expect(r.entry.text).toMatch(/från 1 h till 1 h 15 min\. Sony räknar bara i hela kvartar/);
    sony.skickat = [];
    const r2 = await post({ minuter: 5 });
    // Med kvartar blir +5 från 1 h 15 min avrundat till 1 h 15 min: inget att skicka.
    expect(sony.skickat).toEqual([]);
    expect(r2.steg).toBe(15);
    expect(r2.entry.text).toBe('hjalmarud: speltiden i dag är redan 1 h 15 min.');
    const r3 = await post({ minuter: 15 });
    expect(sony.skickat).toEqual(['PT15M']);
    expect(r3.barn?.gransMin).toBe(90);
  });

  it('säger ifrån om Sony inte rör sig alls för en liten ändring', async () => {
    sony.kvart = true;
    const r = await post({ minuter: 5 });
    expect(sony.skickat).toEqual(['PT5M']);
    expect(r.ok).toBe(false);
    expect(r.entry.text).toMatch(/prova \+15/);
  });

  it('obegränsat och ogiltiga värden', async () => {
    const { default: handler } = await import('./ps');
    const bad = await handler(new Request('https://x/ps/tid', { method: 'POST', body: JSON.stringify({ memberId: 'm1', accountId: 'a1', minuter: 0 }) }));
    expect(bad.status).toBe(400);
    const big = await handler(new Request('https://x/ps/tid', { method: 'POST', body: JSON.stringify({ memberId: 'm1', accountId: 'a1', minuter: 500 }) }));
    expect(big.status).toBe(400);
    expect(sony.skickat).toEqual([]);
  });
});
