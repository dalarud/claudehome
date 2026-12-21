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

// SmartThings bakom panelens server (/st). `washer` styr vad tvättmaskinen svarar.
const st = { machine: 'run', commands: [] as unknown[] };
const washerStatus = () => ({
  components: {
    main: {
      washerOperatingState: {
        machineState: { value: st.machine },
        washerJobState: { value: st.machine === 'run' ? 'rinse' : 'none' },
        completionTime: { value: '2026-12-16T10:32:00.000Z' },
      },
      remoteControlStatus: { remoteControlEnabled: { value: 'true' } },
      switch: { switch: { value: 'on' } },
    },
  },
});

const tvStatus = () => ({
  components: {
    main: {
      switch: { switch: { value: 'on' } },
      audioVolume: { volume: { value: 8 } },
      audioMute: { mute: { value: 'unmuted' } },
      tvChannel: { tvChannelName: { value: 'Real Madrid TV' } },
      'samsungvd.mediaInputSource': { inputSource: { value: 'dtv' } },
      mediaPlayback: { playbackStatus: { value: null } },
    },
  },
});

// DEFA bakom panelens server (/defa).
const defa = { configured: true, state: 'Charging', commands: [] as unknown[] };
const connector = () => ({
  id: 'c1', alias: 'ABC123', name: 'Laddbox', chargingState: defa.state, status: defa.state === 'Charging' ? 'Charging' : 'Preparing',
  power: defa.state === 'Charging' ? 7.2 : 0, session: 12.4, maxCurrent: 16, currents: [6, 10, 16, 20], eco: false, error: 'NoError',
});

// Kia och Platser bakom panelens server. Avstängda om inget test slår på dem.
const kia = { on: false, locked: false, commands: [] as unknown[] };
const car = () => ({
  id: 'k1', name: 'EV6', model: 'EV6', ev: true, soc: 64, range: 287, charging: false, plugged: false, chargeMin: null, fuel: null,
  locked: kia.locked, climate: false, doorsOpen: false, battery12v: 90, odometer: 12000, lat: 57.73, lon: 14.1, updated: Date.now() - 60_000,
});
// PlayStation Family bakom panelens server (/ps). Avstängd om inget test slår på den.
type Barn = { memberId: string; accountId: string; namn: string; online: boolean; spelar: { titel: string; plattform: string } | null; gransMin: number | null; idag: boolean; anvMin: number; kvarMin: number | null; kvarSek?: number | null; uppdaterad?: number };
const ps = { on: false, barn: [] as Barn[], calls: [] as unknown[], logg: [] as { at: number; text: string; vem: string; memberId: string; accountId: string; angra: number | null }[] };
const plats = { on: false, people: [] as { id: string; name: string; color: string; stId: string | null; pos: unknown }[] };

function fakeFetch(calls: string[]): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    if (url === '/st/status') return new Response(JSON.stringify({ configured: true, kind: 'pat', oauth: false, expires: null }), { status: 200 });
    if (url === '/st/api/devices')
      return new Response(JSON.stringify({ items: [
        { deviceId: 'w1', label: 'Tvätt', components: [{ id: 'main', capabilities: [{ id: 'washerOperatingState' }, { id: 'switch' }] }] },
        { deviceId: 'tv1', label: 'Samsung The Frame 50', manufacturerName: 'Samsung Electronics', locationId: 'L', roomId: 'R1', components: [{ id: 'main', capabilities: [{ id: 'switch' }, { id: 'audioVolume' }, { id: 'audioMute' }, { id: 'tvChannel' }, { id: 'mediaPlayback' }] }] },
        { deviceId: 'p1', label: 'iPhone', components: [{ id: 'main', capabilities: [{ id: 'presenceSensor' }] }] },
      ] }), { status: 200 });
    if (url === '/st/api/locations/L/rooms') return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403 });
    if (url === '/st/api/devices/w1/status') return new Response(JSON.stringify(washerStatus()), { status: 200 });
    if (url === '/st/api/devices/tv1/status') return new Response(JSON.stringify(tvStatus()), { status: 200 });
    if (url === '/st/api/devices/tv1/commands') {
      st.commands.push(JSON.parse(String(init?.body)));
      return new Response('{}', { status: 200 });
    }
    if (url === '/defa/status') return new Response(JSON.stringify({ configured: defa.configured, phone: '+46 … 67', pending: false }), { status: 200 });
    if (url === '/defa/login/finish') {
      defa.configured = true;
      return new Response(JSON.stringify({ ok: true, connectors: 1 }), { status: 200 });
    }
    if (url === '/defa/chargers') return new Response(JSON.stringify({ connectors: [connector()] }), { status: 200 });
    if (url === '/defa/command') {
      defa.commands.push(JSON.parse(String(init?.body)));
      return new Response('{"ok":true}', { status: 200 });
    }
    if (url === '/st/api/devices/w1/commands') {
      st.commands.push(JSON.parse(String(init?.body)));
      return new Response('{}', { status: 200 });
    }
    if (url.startsWith('/kia') && !kia.on) return new Response('', { status: 404 });
    if (url === '/kia/status') return new Response(JSON.stringify({ configured: true, email: 'e…@x.se', vehicles: 1, error: '' }), { status: 200 });
    if (url.startsWith('/kia/vehicles')) return new Response(JSON.stringify({ vehicles: [car()], at: Date.now() }), { status: 200 });
    if (url === '/kia/command') {
      const c = JSON.parse(String(init?.body));
      kia.commands.push(c);
      if (c.action === 'lock') kia.locked = true;
      return new Response('{"ok":true}', { status: 200 });
    }
    if (url.startsWith('/ps') && !ps.on) return new Response('', { status: 404 });
    if (url === '/ps/status') return new Response(JSON.stringify({ configured: true, refreshExp: null, expired: false }), { status: 200 });
    if (url.startsWith('/ps/logg')) {
      const logg = ps.logg.filter((l) => l.at > Number(url.split('=')[1] ?? 0));
      return new Response(JSON.stringify({ logg }), { status: 200 });
    }
    if (url.startsWith('/ps/barn')) return new Response(JSON.stringify({ barn: ps.barn, at: Date.now() }), { status: 200 });
    if (url === '/ps/tid') {
      const b = JSON.parse(String(init?.body)) as { memberId: string; minuter: number; vem: string };
      ps.calls.push(b);
      const k = ps.barn.find((x) => x.memberId === b.memberId)!;
      k.gransMin = (k.gransMin ?? 0) + b.minuter;
      k.kvarSek = (k.kvarSek ?? 0) + b.minuter * 60;
      k.kvarMin = Math.round(k.kvarSek / 60);
      k.uppdaterad = Date.now();
      const entry = { at: Date.now(), text: `${k.namn} fick ${b.minuter} min mer i dag.`, vem: b.vem, memberId: k.memberId, accountId: 'a', angra: k.gransMin - b.minuter };
      ps.logg.push(entry);
      return new Response(JSON.stringify({ ok: true, entry, barn: k }), { status: 200 });
    }
    if (url.startsWith('/plats') && !plats.on) return new Response('', { status: 404 });
    if (url === '/plats') return new Response(JSON.stringify({ people: plats.people }), { status: 200 });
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

  const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };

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

  it('serier: varje vecka, ta bort en, framåt, ändra och ångra', async () => {
    const { b } = await boot();
    const lagrat = () => JSON.parse(localStorage.getItem('claude-home-local')!).events as { id: string; date: string; time: string; title: string; serie?: string }[];
    b.actions.addEvent!('2026-12-16', '17:00', 'Fotboll', { end: '18:00', tillDatum: '2027-01-13', varjeVecka: true });
    let ev = lagrat();
    expect(ev.map((e) => e.date)).toEqual(['2026-12-16', '2026-12-23', '2026-12-30', '2027-01-06', '2027-01-13']);
    expect(new Set(ev.map((e) => e.serie)).size).toBe(1);
    expect(ev.every((e) => e.time === '17:00')).toBe(true);
    // En gång bort, sedan ångra.
    const lid = b.actions.removeEvent!(ev[1].id, 'en') as string;
    expect(lagrat()).toHaveLength(4);
    b.actions.undo(lid);
    expect(lagrat()).toHaveLength(5);
    // Från och med 30/12.
    ev = lagrat().sort((x, y) => x.date.localeCompare(y.date));
    b.actions.removeEvent!(ev[2].id, 'framat');
    expect(lagrat().map((e) => e.date).sort()).toEqual(['2026-12-16', '2026-12-23']);
    // Ändra serien: ny tid för alla gångerna, och ångra.
    const lid2 = b.actions.updateEvent!(lagrat()[0].id, { date: '2026-12-16', time: '18:00', title: 'Fotboll', tillDatum: '2026-12-23', varjeVecka: true }) as string;
    expect(lagrat().map((e) => e.time)).toEqual(['18:00', '18:00']);
    b.actions.undo(lid2);
    expect(lagrat().map((e) => e.time)).toEqual(['17:00', '17:00']);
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
    await flush();
    expect(b.state.conversation.status).toBe('done');
    expect(b.state.timers.some((t) => t.name === 'Pastan')).toBe(true);
    b.actions.undoConversation();
    expect(b.state.timers.some((t) => t.name === 'Pastan')).toBe(false);
    b.actions.ask('Vad kostar elen nu?');
    // Samma tal som grafen (100 öre kl. 10), och vad det blir med moms och påslag (100·1,25+95).
    expect(b.state.conversation.reply).toMatch(/100 öre\/kWh/);
    expect(b.state.conversation.reply).toMatch(/2,20 kr/);
    expect(b.state.heat.prices[10]).toBe(100);
    b.stop();
  });

  it('Claude får elpriset nu färdigräknat, samma tal som grafen, och bästa tider', async () => {
    const { b } = await boot();
    await flush();
    for (const [h, want] of [[10, 100], [18, 320], [3, 35]] as const) {
      vi.setSystemTime(new Date(2026, 11, 16, h, 30, 0));
      const ctx = b.actions.claudeContext!();
      expect(ctx).toContain(`ELPRIS NU (kl. ${String(h).padStart(2, '0')}–`);
      expect(ctx).toMatch(new RegExp(`ELPRIS NU \\(kl\\. \\d\\d–\\d\\d\\): ${want} öre/kWh`));
      expect(b.state.heat.prices[h]).toBe(want);
    }
    vi.setSystemTime(new Date(2026, 11, 16, 10, 30, 0));
    const ctx = b.actions.claudeContext!();
    // Dyrt 17–20, billigt 00–06: tvätten (07–21) ska inte hamna i toppen.
    expect(ctx).toMatch(/Bästa start.*tvätten 10–12/);
    expect(ctx).toContain('Morgondagens priser är inte publicerade än');
    await flush();
    b.stop();
  });

  it('maskinerna finns från start: tvätt och tork via SmartThings, Dreame och Nest via kortkommandon', async () => {
    const { b } = await boot();
    const d = b.state.devices!;
    expect(d.map((x) => x.name)).toEqual(['Tvättmaskinen', 'Torktumlaren', 'Robotdammsugaren', 'Robotgräsklipparen', 'Nest-högtalaren', 'Spelrums-tv']);
    const robot = d.find((x) => x.kind === 'dammsugare')!;
    expect(robot.controls[0]).toMatchObject({ label: 'Starta', href: 'shortcuts://run-shortcut?name=Robotdammsugaren%20%E2%80%93%20Starta' });
    expect(d.find((x) => x.kind === 'hogtalare')!.controls.map((c) => c.label)).toEqual(['Spela', 'Pausa', 'Volym upp', 'Volym ner']);
    expect(d[0].state).toBe('Inte kopplad');
    b.stop();
  });

  it('tvättmaskinen via SmartThings: status, paus och klar-signal', async () => {
    st.machine = 'run';
    st.commands = [];
    const { b } = await boot();
    const choices = await b.actions.smartThingsDevices!();
    expect(choices.find((c) => c.id === 'w1')).toMatchObject({ id: 'w1', kind: 'tvatt', kindLabel: 'Tvättmaskin' });
    const washer = b.state.devices![0];
    b.actions.saveDevice!({ ...washer, stId: 'w1' });
    await flush();
    await vi.advanceTimersByTimeAsync(10);
    const w = b.state.devices![0];
    expect(w.state).toBe('Sköljer');
    expect(w.note).toMatch(/^Klar \d\d:32$/);
    expect(w.running).toBe(true);
    expect(w.controls.map((c) => c.label)).toEqual(['Pausa', 'Avbryt']);
    expect(b.state.nowItems[0].name).toBe('Tvättmaskinen');

    expect(await b.actions.deviceControl!(w.id, 'washerOperatingState.setMachineState:pause')).toBeNull();
    expect(st.commands[0]).toEqual({ commands: [{ component: 'main', capability: 'washerOperatingState', command: 'setMachineState', arguments: ['pause'] }] });
    expect(b.state.journal.some((e) => e.text === 'Tvättmaskinen: pausa.')).toBe(true);

    st.machine = 'stop';
    await vi.advanceTimersByTimeAsync(61_000);
    expect(b.state.devices![0].running).toBe(false);
    expect(b.state.journal.some((e) => e.text === 'Tvättmaskinen är klar.')).toBe(true);
    b.stop();
  });

  it('lägg till ett föremål med servicepåminnelse, markera gjort och ta bort', async () => {
    const { b } = await boot();
    const id = b.actions.saveDevice!({ name: 'luftfiltret', kind: 'foremal', brand: '', room: 'Källaren', via: 'manuell', shortcuts: [], notes: 'F7', serviceDays: 90, serviceText: 'Byt filter', lastService: '' });
    let f = b.state.devices!.find((x) => x.id === id)!;
    expect(f.name).toBe('Luftfiltret');
    expect(f.service).toBe('Byt filter · var 90:e dag');
    expect(f.serviceDue).toBe(false);
    b.actions.markServiced!(id);
    f = b.state.devices!.find((x) => x.id === id)!;
    expect(f.service).toBe('Byt filter · om 90 dagar');
    b.actions.removeDevice!(id);
    expect(b.state.devices!.some((x) => x.id === id)).toBe(false);
    b.stop();
  });

  it('Claude kan styra en SmartThings-maskin men inte köra kortkommandon', async () => {
    st.machine = 'stop';
    st.commands = [];
    const { b } = await boot();
    b.actions.saveDevice!({ ...b.state.devices![0], stId: 'w1' });
    await vi.advanceTimersByTimeAsync(10);
    const run = (b as unknown as { run(c: unknown): Promise<{ ok: boolean; result: string }> }).run.bind(b);
    expect((await run({ id: '1', name: 'styr_enhet', input: { enhet: 'tvätten', knapp: 'Starta' } })).ok).toBe(true);
    expect(st.commands.at(-1)).toMatchObject({ commands: [{ arguments: ['run'] }] });
    // Kortkommandon kan bara köras med ett tryck: panelen visar en stor knapp.
    const r = await run({ id: '2', name: 'styr_enhet', input: { enhet: 'dammsugaren', knapp: 'Starta' } });
    expect(r.ok).toBe(true);
    expect(r.result).toMatch(/kortkommando.*stor knapp/);
    const t = b.state.tryck!;
    expect(t.label).toBe('Starta');
    expect(t.href).toMatch(/^shortcuts:/);
    b.actions.tryckKlar!(t.id, true);
    await vi.advanceTimersByTimeAsync(10);
    expect(b.state.tryck).toBeNull();
    expect(b.state.journal.some((e) => /Kortkommandot/.test(e.text))).toBe(true);
    expect((await run({ id: '3', name: 'lagg_till_enhet', input: { namn: 'diskmaskinen', typ: 'disk', rum: 'Köket' } })).ok).toBe(true);
    expect((b as unknown as { p: { devices: { name: string }[] } }).p.devices.at(-1)!.name).toBe('Diskmaskinen');
    b.stop();
  });

  it('ger barnen speltid och stänger av tv:n (en gång) när speltiden är slut', async () => {
    ps.on = true;
    ps.calls = [];
    ps.logg = [];
    ps.barn = [
      { memberId: 'm1', accountId: 'a1', namn: 'Alva', online: true, spelar: { titel: 'Minecraft', plattform: 'PS5' }, gransMin: 60, idag: true, anvMin: 60, kvarMin: 0, kvarSek: 0, uppdaterad: Date.now() },
      { memberId: 'm2', accountId: 'a2', namn: 'Nils', online: false, spelar: null, gransMin: null, idag: true, anvMin: 10, kvarMin: null },
    ];
    const { b } = await boot();
    await vi.advanceTimersByTimeAsync(10);
    b.actions.saveDevice!({ name: 'Spelrums-tv', kind: 'tv', brand: 'LG', room: 'Spelrummet', via: 'genvag', shortcuts: [{ name: 'Stäng av tv', label: 'Stäng av' }], notes: '', serviceDays: 0, serviceText: '', lastService: '' } as never);
    const run = (b as unknown as { run(c: unknown): Promise<{ ok: boolean; result: string; entries?: string[] }> }).run.bind(b);
    const r = await run({ id: '1', name: 'speltid', input: { barn: 'barnen', minuter: 1 } });
    expect(r.ok).toBe(true);
    expect(r.result).toMatch(/Alva fick 1 minuter mer/);
    expect(ps.calls).toHaveLength(1); // Nils har ingen gräns
    expect(r.entries?.length).toBe(1);
    const rr = await run({ id: '2', name: 'skapa_rutin', input: { namn: 'Tv av efter spelet', engang: true, nar: { typ: 'speltid_slut', vem: 'barnen' }, gor: [{ typ: 'knapp', enhet: 'Spelrums-tv', knapp: 'Stäng av' }] } });
    expect(rr.ok).toBe(true);
    expect(rr.result).toMatch(/När barnens speltid är slut \(bara den här gången\)/);
    expect(b.state.tryck ?? null).toBeNull();
    // En minut senare har Alva spelat slut.
    await vi.advanceTimersByTimeAsync(62_000);
    expect(b.state.tryck?.label).toBe('Stäng av');
    expect(b.state.tryck?.text).toMatch(/Barnens speltid är slut\. Spelrums-tv/);
    expect(b.state.claude!.rutiner.some((x) => x.namn === 'Tv av efter spelet')).toBe(false);
    expect(b.state.journal.some((e) => /bara för den här gången/.test(e.text))).toBe(true);
    ps.on = false;
    b.stop();
  });

  it('sammanfattar veckan på söndag kväll, en gång', async () => {
    vi.setSystemTime(new Date(2026, 11, 20, 18, 58, 30));
    const { b, calls } = await boot();
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    const rows = b.state.journal.filter((e) => e.who === 'Veckan');
    expect(rows).toHaveLength(1);
    expect(rows[0].text).toMatch(/^Veckan i huset/);
    expect(b.state.claude!.notice?.who).toBe('Veckan');
    expect(b.state.claude!.vecka?.text).toBe(rows[0].text);
    expect(calls.some((u) => u.includes('/larm/handelse'))).toBe(true);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(b.state.journal.filter((e) => e.who === 'Veckan')).toHaveLength(1);
    b.stop();
  });

  it('kopplar tvättmaskinen till SmartThings av sig själv när det bara finns en', async () => {
    st.machine = 'run';
    const { b } = await boot();
    await vi.advanceTimersByTimeAsync(10);
    const [washer, dryer] = b.state.devices!;
    expect(washer.stId).toBe('w1');
    expect(washer.state).toBe('Sköljer');
    expect(dryer.stId).toBeUndefined(); // ingen torktumlare i SmartThings här
    expect(b.state.journal.some((e) => e.text === 'Tvättmaskinen kopplades till SmartThings (”Tvätt”).')).toBe(true);
    b.stop();
  });

  it('hämtar tv:n från SmartThings och visar ärligt vad som går att se', async () => {
    st.commands = [];
    const { b } = await boot();
    await vi.advanceTimersByTimeAsync(10);
    const tv = b.state.devices!.find((x) => x.stId === 'tv1')!;
    expect(tv).toMatchObject({ name: 'Samsung The Frame 50', kind: 'tv', room: 'Vardagsrummet', brand: 'Samsung', state: 'På · Real Madrid TV', note: 'Volym 8', active: true, running: false });
    expect(tv.controls.map((c) => c.label)).toEqual(['Stäng av', 'Volym −', 'Volym +', 'Ljud av', 'Spela']);
    expect(tv.limits).toMatch(/vilken app eller låt/);
    expect(b.state.devices!.some((x) => x.stId === 'p1')).toBe(false); // mobilen hoppas över
    expect(await b.actions.deviceControl!(tv.id, 'audioMute.mute')).toBeNull();
    expect(st.commands.at(-1)).toEqual({ commands: [{ component: 'main', capability: 'audioMute', command: 'mute' }] });
    // Borttagen kommer inte tillbaka.
    b.actions.removeDevice!(tv.id);
    b.actions.refreshSmartThings!();
    await vi.advanceTimersByTimeAsync(10);
    expect(b.state.devices!.some((x) => x.stId === 'tv1')).toBe(false);
    expect(b.state.homeLights).toEqual([]);
    expect(b.state.scenes).toEqual([]);
    b.stop();
  });

  it('styr_tv: öppnar SVT Play, sätter volymen och stänger av tv:n i vardagsrummet', async () => {
    st.commands = [];
    const { b } = await boot();
    await vi.advanceTimersByTimeAsync(10);
    const run = (b as unknown as { run(c: unknown): Promise<{ ok: boolean; result: string }> }).run.bind(b);
    const p = run({ id: '1', name: 'styr_tv', input: { enhet: 'vardagsrummet', gor: 'oppna_app', app: 'svtplay', program: 'Agenda' } });
    await vi.advanceTimersByTimeAsync(10);
    const r = await p;
    expect(r.ok).toBe(true);
    expect(r.result).toMatch(/öppnade SVT Play \(för Agenda\).*välja Agenda/);
    expect(st.commands.at(-1)).toEqual({ commands: [{ component: 'main', capability: 'custom.launchapp', command: 'launchApp', arguments: ['5exPmCT0nz.svtplay', 'SVT Play'] }] });
    expect((await run({ id: '2', name: 'styr_tv', input: { gor: 'volym', volym: 99 } })).ok).toBe(true);
    expect(st.commands.at(-1)).toEqual({ commands: [{ component: 'main', capability: 'audioVolume', command: 'setVolume', arguments: [60] }] });
    expect((await run({ id: '3', name: 'styr_tv', input: { gor: 'stang_av' } })).result).toBe('Samsung The Frame 50: stängdes av.');
    expect(st.commands.at(-1)).toEqual({ commands: [{ component: 'main', capability: 'switch', command: 'off' }] });
    expect(b.state.journal.at(-1)!.text).toBe('Samsung The Frame 50: stängdes av.');
    b.stop();
  });

  it('DEFA-laddaren: läge, styrning och klar-signal', async () => {
    defa.state = 'Charging';
    defa.commands = [];
    const { b } = await boot();
    await vi.advanceTimersByTimeAsync(10);
    const ch = b.state.devices!.find((x) => x.kind === 'laddare')!;
    expect(ch).toMatchObject({ name: 'Elbilsladdaren', via: 'defa', state: 'Laddar 7,2 kW', running: true, active: true });
    expect(ch.note).toBe('12,4 kWh den här laddningen · max 16 A');
    expect(ch.controls.map((c) => c.label)).toEqual(['Stoppa', '10 A', '20 A', 'Eco på']);
    expect(b.state.defa).toMatchObject({ configured: true, connectors: 1 });
    expect(await b.actions.deviceControl!(ch.id, 'defa:current:10')).toBeNull();
    expect(defa.commands.at(-1)).toEqual({ id: 'c1', action: 'current', value: 10 });
    expect(b.state.journal.at(-1)!.text).toBe('Elbilsladdaren: laddströmmen sattes till 10 A.');
    const run = (b as unknown as { run(c: unknown): Promise<{ ok: boolean }> }).run.bind(b);
    expect((await run({ id: '1', name: 'styr_enhet', input: { enhet: 'laddaren', knapp: 'Stoppa' } })).ok).toBe(true);
    expect(defa.commands.at(-1)).toEqual({ id: 'c1', action: 'stop' });
    defa.state = 'SuspendedEV';
    await vi.advanceTimersByTimeAsync(61_000);
    expect(b.state.journal.some((e) => e.text === 'Elbilsladdaren: laddningen är klar.')).toBe(true);
    b.stop();
  });

  it('laddaren syns direkt efter inloggning, även om en hämtning redan pågår', async () => {
    defa.configured = false;
    defa.state = 'Charging';
    const { b } = await boot();
    await vi.advanceTimersByTimeAsync(10);
    expect(b.state.devices!.some((x) => x.kind === 'laddare')).toBe(false);
    const poll = (b as unknown as { pollDefa(c?: boolean): Promise<void> }).pollDefa.bind(b);
    const running = poll(true); // klockans hämtning pågår när koden skrivs
    const msg = await b.actions.defaLogin!('123456');
    await running;
    await vi.advanceTimersByTimeAsync(10);
    expect(msg).toMatch(/^Klart/);
    expect(b.state.devices!.find((x) => x.kind === 'laddare')?.state).toBe('Laddar 7,2 kW');
    defa.configured = true;
    b.stop();
  });
  it('rutiner: Claude skriver, panelen kör när tvätten blir klar och loggar orsaken', async () => {
    st.machine = 'run';
    const { b } = await boot();
    const washer = b.state.devices!.find((d) => d.kind === 'tvatt')!;
    b.actions.saveDevice!({ ...washer, stId: 'w1' });
    await flush();
    await vi.advanceTimersByTimeAsync(10);
    const run = (b as unknown as { run(c: unknown): Promise<{ ok: boolean; result: string }> }).run.bind(b);
    const bad = await run({ id: '1', name: 'skapa_rutin', input: { namn: 'Larma', nar: { typ: 'klockan', tid: '22:00' }, gor: [{ typ: 'larm_pa' }] } });
    expect(bad.ok).toBe(false);
    const r1 = await run({ id: '2', name: 'skapa_rutin', input: { namn: 'Tvätten klar', nar: { typ: 'klar', enhet: 'tvättmaskinen' }, gor: [{ typ: 'saga', text: 'Tvätten är klar!' }, { typ: 'inkop', sak: 'sköljmedel' }] } });
    expect(r1.ok).toBe(true);
    const r2 = await run({ id: '3', name: 'skapa_rutin', input: { namn: 'Glöm inte', nar: { typ: 'klar', enhet: 'tvättmaskinen', efter_min: 30 }, om: [{ typ: 'igang', enhet: 'torktumlaren', ja: false }], gor: [{ typ: 'saga', text: 'Flytta tvätten.' }] } });
    expect(r2.result).toContain('30 min efter att tvättmaskinen blivit klar, om torktumlaren inte går');
    (b as unknown as { recompute(): void }).recompute();
    expect(b.state.claude!.rutiner.map((r) => r.namn)).toEqual(['Tvätten klar', 'Glöm inte']);
    expect(b.state.journal.at(-1)!.canUndo).toBe(true);

    st.machine = 'stop';
    await vi.advanceTimersByTimeAsync(61_000);
    await flush();
    expect(b.state.claude!.notice?.text).toBe('Tvätten är klar!');
    expect(b.state.journal.some((e) => e.text === 'Panelen sa: ”Tvätten är klar!” (för att tvättmaskinen blev klar).')).toBe(true);
    expect(b.state.shopping.some((x) => x.name === 'Sköljmedel')).toBe(true);
    expect(b.state.claude!.rutiner[1].antal).toBe(0);
    await vi.advanceTimersByTimeAsync(31 * 60_000);
    await flush();
    expect(b.state.claude!.notice?.text).toBe('Flytta tvätten.');
    expect(b.state.claude!.rutiner[1].antal).toBe(1);
    b.stop();
  });

  it('förslag: laddaren laddar dyrt, ja pausar och sparar en rutin som laddar i natt', async () => {
    vi.setSystemTime(new Date(2026, 11, 16, 18, 5, 0));
    defa.state = 'Charging';
    defa.commands = [];
    const { b } = await boot();
    await vi.advanceTimersByTimeAsync(10);
    const f = b.state.claude!.forslag.find((x) => x.id === 'ladda-billigt')!;
    expect(f.sag).toContain('320 öre');
    expect(f.sag).toContain('22:00 för 100 öre');
    expect(await b.actions.answerForslag!('ladda-billigt', 'ja')).toBe('Elbilsladdaren: Stoppa.');
    expect(defa.commands.at(-1)).toEqual({ id: 'c1', action: 'stop' });
    expect(b.state.journal.some((e) => e.text.includes('(för att ni sa ja till förslaget') && e.canUndo)).toBe(true);
    expect(b.state.claude!.rutiner[0]).toMatchObject({ namn: 'Ladda bilen billigt', nar: 'Vid billigaste timmen 22:00–07:00', pa: true });
    expect(b.state.claude!.forslag.some((x) => x.id === 'ladda-billigt')).toBe(false);

    defa.state = 'SuspendedEV';
    await vi.advanceTimersByTimeAsync(21_000);
    const tick = (b as unknown as { rutinTick(n: Date): Promise<void> }).rutinTick.bind(b);
    await tick(new Date(2026, 11, 16, 22, 0));
    expect(defa.commands.at(-1)).toEqual({ id: 'c1', action: 'start' });
    expect(b.state.journal.at(-1)!.text).toBe('Elbilsladdaren: ladda nu (för att det är nattens billigaste timme).');
    // Samma tillfälle körs inte två gånger.
    const n = defa.commands.length;
    await tick(new Date(2026, 11, 16, 22, 1));
    expect(defa.commands.length).toBe(n);

    // Husets regel stoppar knapptryck.
    b.actions.setRegel!('maskiner', false);
    expect(await b.actions.runRutin!(b.state.claude!.rutiner[0].id)).toBe('Husets regler stoppade knapptrycket.');
    expect(defa.commands.length).toBe(n);
    expect(b.actions.claudeContext!()).toContain('rutiner får inte trycka på knappar');
    b.stop();
  });

  it('bilen och familjen: kartan, låset med kod och rutiner när någon kommer hem', async () => {
    kia.on = true;
    plats.on = true;
    kia.locked = false;
    kia.commands = [];
    const at = Date.now() - 5 * 60_000;
    plats.people = [
      { id: 'p1', name: 'Erik', color: '#d97757', stId: null, pos: { lat: 57.73, lon: 14.1, acc: 20, batt: 55, event: '', at } },
      { id: 'p2', name: 'Anna', color: '#6f9fc8', stId: null, pos: null },
    ];
    const { b } = await boot();
    await vi.advanceTimersByTimeAsync(10);
    await flush();
    const bil = b.state.devices!.find((d) => d.kind === 'bil')!;
    expect(bil.name).toBe('Bilen');
    expect(bil.state).toBe('64 % · 287 km');
    expect(bil.geo).toMatchObject({ lat: 57.73, lon: 14.1 });
    expect(b.state.people!.map((p) => [p.name, p.where, p.text])).toEqual([
      ['Erik', 'borta', 'Borta · 3,3 km bort'],
      ['Anna', 'okant', 'Delar inte sin plats än'],
    ]);
    // Claude ser bara hemma/borta tills familjen säger annat.
    expect(b.actions.claudeContext!()).toContain('Erik borta, Anna okänt var');
    expect(b.actions.claudeContext!()).not.toMatch(/3,3 km|km hemifrån/);
    expect(b.actions.claudeContext!()).toContain('inte hemma')

    // Låset kräver kod: ingen knapptryckning utan.
    expect(await b.actions.deviceControl!(bil.id, 'kia:lock')).toMatch(/kod/i);
    expect(kia.commands).toEqual([]);
    expect(await b.actions.setAlarmCode!('', '2468')).toBe(true);
    expect(await b.actions.deviceControlWithCode!(bil.id, 'kia:lock', '1111')).toBe('Fel kod.');
    expect(kia.commands).toEqual([]);
    expect(await b.actions.deviceControlWithCode!(bil.id, 'kia:lock', '2468')).toBeNull();
    expect(kia.commands).toEqual([{ id: 'k1', action: 'lock' }]);

    // Rutin: när Erik kommer hem.
    const run = (b as unknown as { run(c: unknown): Promise<{ ok: boolean; result: string }> }).run.bind(b);
    const r = await run({ id: '9', name: 'skapa_rutin', input: { namn: 'Hej Erik', nar: { typ: 'kommer_hem', vem: 'Erik' }, gor: [{ typ: 'saga', text: 'Välkommen hem, Erik!' }] } });
    expect(r.ok).toBe(true);
    plats.people[0].pos = { lat: 57.7001, lon: 14.1, acc: 20, batt: 54, event: 'kommer', at: Date.now() };
    await vi.advanceTimersByTimeAsync(61_000);
    await flush();
    expect(b.state.people![0].where).toBe('hemma');
    expect(b.state.journal.some((e) => e.text === 'Erik kom hem.')).toBe(true);
    expect(b.state.claude!.notice?.text).toBe('Välkommen hem, Erik!');
    b.stop();
    kia.on = false;
    plats.on = false;
  });
});

import { calKey, canUndo } from './local';
describe('dagboken och kalendern', () => {
  it('speltiden går bara att ångra samma dag', () => {
    const at = new Date(2026, 11, 19, 13, 3).getTime();
    expect(canUndo({ at, undo: { kind: 'ps' } }, '2026-12-19')).toBe(true);
    expect(canUndo({ at, undo: { kind: 'ps' } }, '2026-12-20')).toBe(false);
    expect(canUndo({ at, undo: { kind: 'offset' } }, '2026-12-20')).toBe(true);
    expect(canUndo({ at, undo: { kind: 'ps' }, undone: true }, '2026-12-19')).toBe(false);
    expect(canUndo({ at }, '2026-12-19')).toBe(false);
  });
  it('samma heldag från två kalendrar känns igen', () => {
    expect(calKey('Fjärde söndagen i advent', '')).toBe(calKey('Fjärde advent', ''));
    expect(calKey('Julafton', '')).not.toBe(calKey('Juldagen', ''));
    expect(calKey('Sotning', '09:00')).not.toBe(calKey('Sotning', ''));
  });
});
