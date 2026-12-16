// Fristående läge: panelen på en surfplatta utan Home Assistant och utan värmepump.
//
// Det som är riktigt:
// - Spotpris för elområdet (elprisetjustnu.se) och väder (Open-Meteo).
// - Värmeplanen: samma algoritm som i Home Assistant (src/heat/heatplan.ts),
//   omräknad varje timme. Den körs i skuggläge: inget skickas till pumpen.
// - Kostnad och besparing beräknade med husmodellen.
// - Dagboken med Ångra, behörigheter, hemlägen, kalender, timers med ljud,
//   inköpslista, larmkod (hashad) och Claude med egen API-nyckel.
//
// - Maskiner och föremål i ett eget register. Tvätt och tork m.m. styrs på
//   riktigt via SmartThings (src/data/smartthings.ts); Dreame och Nest via
//   kortkommandon på iPaden (src/data/devices.ts).
//
// Det som är simulerat och märkt så: lamporna och rumstemperaturerna
// (beräknade från husmodellen). Sensorer, lås och siren kräver Home Assistant.
//
// Allt sparas i webbläsarens localStorage på den här enheten.

import type { BetaMessageParam, BetaToolResultBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import {
  buildPlan, changeText, codes as planCodes, DEFAULT_HOUSE, DEFAULT_ROOMS, DEFAULT_SETTINGS as PLAN_SETTINGS, describeRule,
  estimate, fmtNum, getMode, lowText, MODES, planAria, planText, type Estimate, type Plan,
} from '../heat/heatplan';
import { ClaudeClient, describeCall, friendlyError, type ToolCall } from './claude';
import {
  brandOf, commandFromKey, cycleMeter, DEFAULT_ROOM, defaCommand, findDevice, importable, kindFromCapabilities, KINDS, readDefa, readSmartThings,
  seedDevices, serviceLeft, serviceLine, shortcutUrl, stCapabilities, VIA_LABEL, type DefaConnector, type Device, type DeviceReading,
  type StStatus,
} from './devices';
import { DefaClient, DefaError } from './defa';
import { deg } from './format';
import type {
  Actions, AlarmMode, AlarmState, CalEvent, DeviceView, HeatPlan, HomeState, JournalEntry, Machine, Permission, Room, ShopItem,
  DefaInfo, SmartThingsInfo, SourceStatus,
} from './model';
import { SmartThingsClient, SmartThingsError, stFriendly } from './smartthings';
import { checkCode, hashCode, loadSettings, onSettings, saveSettings, type LocalSettings } from './settings';
import { chime, notify, siren } from './sound';
import { fetchSpotPrices, fetchWeather, pruneCache, staleWeather, weatherWord, ymd, type Weather } from './sources';
import { Backend, emptyConversation } from './store';

const STORE = 'claude-home-local';
const UNDO_HOURS = 3;

type Undo =
  | { kind: 'heatMode'; prev: string }
  | { kind: 'plan' }
  | { kind: 'offset' }
  | { kind: 'scene'; prev: string | null; lights: Record<string, number> }
  | { kind: 'lights'; prev: Record<string, number> }
  | { kind: 'shop'; ids: string[] }
  | { kind: 'timer'; id: string }
  | { kind: 'event'; id: string }
  | { kind: 'device'; id: string };

interface StoredEntry {
  id: string;
  at: number;
  text: string;
  who: string;
  undo?: Undo;
  undone?: boolean;
}

interface StoredTimer {
  id: string;
  name: string;
  endsAt: number; // ms; när pausad: tid kvar i ms lagras i `left`
  paused: boolean;
  left: number;
  done?: boolean;
}

interface StoredEvent {
  id: string;
  date: string;
  time: string;
  title: string;
}

interface Persisted {
  v: 1;
  heatMode: string;
  approvedDay: string;
  undoneUntil: number;
  appliedOffset: number;
  day: string;
  dayCodes: string;
  dailySaved: Record<string, number>;
  journal: StoredEntry[];
  permissions: Permission[];
  shopping: ShopItem[];
  events: StoredEvent[];
  timers: StoredTimer[];
  lights: Record<string, number>;
  scene: string | null;
  alarm: AlarmMode;
  brief: { day: string; text: string; proposal: string; answered: '' | 'ja' | 'nej' };
  lessonIndex: number;
  roomTargets?: Record<string, number>;
  devices?: Device[];
  /** Senast kända "går"-läge per enhet, för att märka när tvätten blir klar. */
  running?: Record<string, boolean>;
  /** När ett pågående program sågs starta (ms), för att rita hur långt det kommit. */
  runSince?: Record<string, number>;
  /** SmartThings-enheter som tagits bort ur Hemmet och inte ska läggas in igen. */
  stIgnored?: string[];
  /** DEFA-uttag som tagits bort ur Hemmet. */
  defaIgnored?: string[];
}

const ROOMS: { key: string; name: string; lamps: string; rule?: string }[] = [
  { key: 'kok', name: 'Kök', lamps: 'Tak, bänk, matbord', rule: 'vardagsrum' },
  { key: 'vardagsrum', name: 'Vardagsrum', lamps: 'Taklampa, golvlampa', rule: 'vardagsrum' },
  { key: 'sovrum', name: 'Sovrum', lamps: 'Taklampa, sänglampor', rule: 'sovrum' },
  { key: 'barnens_rum', name: 'Barnens rum', lamps: 'Taklampa, nattlampa', rule: 'barnens_rum' },
  { key: 'kallare', name: 'Källare', lamps: 'Taklampa', rule: 'kallare' },
  { key: 'ute', name: 'Ute', lamps: 'Entré och uppfart' },
];

const SCENES: Record<string, Record<string, number>> = {
  'God morgon': { kok: 70, vardagsrum: 30, sovrum: 30, barnens_rum: 30, ute: 30 },
  Borta: { kok: 0, vardagsrum: 0, sovrum: 0, barnens_rum: 0, kallare: 0, ute: 30 },
  Middag: { kok: 70, vardagsrum: 30, ute: 30 },
  Film: { kok: 0, vardagsrum: 30 },
  'God natt': { kok: 0, vardagsrum: 0, sovrum: 0, barnens_rum: 0, kallare: 0, ute: 0 },
};

const LESSONS = [
  { text: 'Elen är billigast mitt i natten de flesta dagar. Ska jag påminna om att starta disken då?', yes: 'Ja, påminn' },
  { text: 'Vill du att jag säger till när morgondagens elpriser har kommit, runt 13?', yes: 'Ja, säg till' },
  { text: 'Inget nytt just nu. Jag säger till när jag ser ett mönster.', yes: 'Okej' },
];

const PERMISSIONS: Permission[] = [
  { id: 'p0', name: 'Köra maskiner när elen är billig', on: true },
  { id: 'p1', name: 'Ladda varmvatten nattetid', on: true },
  { id: 'p2', name: 'Ändra värmen', on: false },
  { id: 'p3', name: 'Slå på elelementet', on: false },
];

const id = () => Math.random().toString(36).slice(2, 10);
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const pad = (n: number) => String(n).padStart(2, '0');
const krStr = (ore: number) => fmtNum(ore / 100, 2) + ' kr';

function fresh(now: Date): Persisted {
  return {
    v: 1,
    heatMode: 'balans',
    approvedDay: '',
    undoneUntil: 0,
    appliedOffset: 0,
    day: ymd(now),
    dayCodes: 'n'.repeat(24),
    dailySaved: {},
    journal: [{ id: id(), at: now.getTime(), text: 'Panelen startade i fristående läge.', who: 'Panelen' }],
    permissions: PERMISSIONS,
    shopping: [],
    events: [],
    timers: [],
    lights: { kok: 0, vardagsrum: 0, sovrum: 0, barnens_rum: 0, kallare: 0, ute: 0, hall: 0 },
    scene: null,
    alarm: 'disarmed',
    brief: { day: '', text: '', proposal: '', answered: '' },
    lessonIndex: 0,
    devices: seedDevices(id),
    running: {},
  };
}

export class LocalBackend extends Backend {
  state: HomeState;
  private p: Persisted;
  private cfg: LocalSettings = loadSettings();
  private today: number[] | null = null;
  private tomorrow: number[] | null = null;
  private weather: Weather | null = null;
  private priceError = '';
  private weatherError = '';
  private priceAt = 0;
  private plan: Plan | null = null;
  private dayPlan: Plan | null = null;
  private dayEst: Estimate | null = null;
  private nowEst: Estimate | null = null;
  private secTimer?: number;
  private lastHour = -1;
  private lastMinute = -1;
  private history: BetaMessageParam[] = [];
  private pending: ToolCall[] = [];
  private lastBatch: string[] = [];
  private briefBusy = false;
  private alarmTimer?: number;
  private drill = false;
  private unsubSettings?: () => void;
  private st: SmartThingsClient;
  private stInfo: SmartThingsInfo = { configured: false, kind: null, oauth: false, expires: null, error: '', available: true };
  private stStatus: Record<string, StStatus> = {};
  private stCheckedAt = 0;
  private stPolledAt = 0;
  private stBusy = false;
  private defa: DefaClient;
  private defaInfo: DefaInfo = { configured: false, phone: null, pending: false, error: '', available: true, connectors: 0 };
  private defaStatus: Record<string, DefaConnector> = {};
  private defaCheckedAt = 0;
  private defaPolledAt = 0;
  private defaBusy = false;

  constructor(private fetcher: typeof fetch = (...a) => fetch(...a)) {
    super();
    this.st = new SmartThingsClient(fetcher);
    this.defa = new DefaClient(fetcher);
    const now = new Date();
    this.p = this.load(now);
    this.state = this.compose(now);
  }

  // ---- lagring ---------------------------------------------------------
  private load(now: Date): Persisted {
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) {
        const p = JSON.parse(raw) as Persisted;
        if (p.v === 1) {
          const merged = { ...fresh(now), ...p };
          if (!p.devices) merged.journal.push({ id: id(), at: now.getTime(), text: 'Tvättmaskinen, torktumlaren, robotdammsugaren, robotgräsklipparen och Nest-högtalaren lades in i Hemmet.', who: 'Panelen' });
          return merged;
        }
      }
    } catch {
      /* börja om */
    }
    return fresh(now);
  }

  private save(): void {
    this.p.journal = this.p.journal.slice(-300);
    const keep = Object.keys(this.p.dailySaved).sort().slice(-400);
    this.p.dailySaved = Object.fromEntries(keep.map((k) => [k, this.p.dailySaved[k]]));
    try {
      localStorage.setItem(STORE, JSON.stringify(this.p));
    } catch {
      /* fullt */
    }
  }

  /** Ändra sparat läge, spara och rita om. */
  private mut(fn: (p: Persisted) => void): void {
    fn(this.p);
    this.save();
    this.refreshState();
  }

  private refreshState(): void {
    const s = this.compose(new Date());
    this.update({ ...s, conversation: this.state.conversation });
  }

  private log(text: string, who: string, undo?: Undo, at = Date.now()): string {
    const e: StoredEntry = { id: id(), at, text, who, undo };
    this.p.journal.push(e);
    return e.id;
  }

  // ---- start och klocka -------------------------------------------------
  async start(): Promise<void> {
    this.weather = staleWeather(this.cfg.lat, this.cfg.lon);
    pruneCache();
    this.unsubSettings = onSettings((c) => {
      const keyChanged = c.apiKey !== this.cfg.apiKey;
      this.cfg = c;
      this.recompute();
      if (keyChanged && c.apiKey && !this.p.brief.answered) {
        this.p.brief.day = '';
        void this.ensureBrief();
      }
    });
    this.secTimer = window.setInterval(() => this.everySecond(), 1000);
    document.addEventListener('visibilitychange', this.onVisible);
    await this.fetchAll();
    void this.ensureBrief();
    void this.pollSmartThings(true);
    void this.pollDefa(true);
  }

  stop(): void {
    window.clearInterval(this.secTimer);
    window.clearTimeout(this.alarmTimer);
    document.removeEventListener('visibilitychange', this.onVisible);
    this.unsubSettings?.();
  }

  private onVisible = () => {
    if (document.visibilityState === 'visible') void this.fetchAll();
  };

  private everySecond(): void {
    const now = new Date();
    // Timers
    let changed = false;
    for (const t of this.p.timers) {
      if (!t.paused && !t.done && t.endsAt <= now.getTime()) {
        t.done = true;
        changed = true;
        this.log(`Timern ${t.name} är klar.`, 'Köket');
        if (this.cfg.sound) chime();
        notify('Timern är klar', t.name);
      }
    }
    // Ta bort klara timers efter två minuter.
    const before = this.p.timers.length;
    this.p.timers = this.p.timers.filter((t) => !(t.done && now.getTime() - t.endsAt > 120_000));
    if (changed || before !== this.p.timers.length) {
      this.save();
      this.refreshState();
    }

    // SmartThings: var 30:e sekund när något går, annars varje minut.
    const anyRunning = Object.values(this.p.running ?? {}).some(Boolean);
    if (now.getTime() - this.stPolledAt > (anyRunning ? 30_000 : 60_000) && (typeof document === 'undefined' || document.visibilityState !== 'hidden'))
      void this.pollSmartThings();
    const charging = Object.values(this.defaStatus).some((c) => c.chargingState === 'Charging');
    if (now.getTime() - this.defaPolledAt > (charging ? 20_000 : 60_000) && (typeof document === 'undefined' || document.visibilityState !== 'hidden'))
      void this.pollDefa();

    if (now.getMinutes() !== this.lastMinute) {
      this.lastMinute = now.getMinutes();
      if (now.getHours() !== this.lastHour) {
        this.lastHour = now.getHours();
        void this.fetchAll();
        void this.ensureBrief();
      }
    }
    const alarmEvent = this.state.alarmEvent && this.state.alarmEvent.countdown !== null
      ? { ...this.state.alarmEvent, countdown: Math.max(0, this.state.alarmEvent.countdown - 1) }
      : this.state.alarmEvent;
    this.update({ now, timers: this.timers(now), nowItems: this.nowItems(now), alarmEvent });
  }

  /** Hämta priser och väder. Fel stoppar inte panelen: senaste kända värden används. */
  private async fetchAll(): Promise<void> {
    const now = new Date();
    const tomorrowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const area = this.cfg.priceArea;
    const results = await Promise.allSettled([
      fetchSpotPrices(now, area, this.fetcher),
      now.getHours() >= 12 ? fetchSpotPrices(tomorrowDate, area, this.fetcher) : Promise.resolve(null),
      fetchWeather(this.cfg.lat, this.cfg.lon, this.fetcher),
    ]);
    const [t, tm, w] = results;
    if (t.status === 'fulfilled') {
      this.today = t.value;
      this.priceError = t.value ? '' : 'Dagens priser saknas';
      this.priceAt = Date.now();
    } else {
      this.priceError = 'Kunde inte hämtas';
    }
    if (tm.status === 'fulfilled') this.tomorrow = tm.value;
    if (w.status === 'fulfilled') {
      this.weather = w.value;
      this.weatherError = '';
    } else {
      this.weatherError = 'Kunde inte hämtas';
    }
    this.recompute();
  }

  // ---- värmeplanen --------------------------------------------------------
  private heatStatus(now: Date): string {
    if (this.p.undoneUntil > now.getTime()) return 'ångrad';
    if (this.permission('p2') || this.p.approvedDay === ymd(now)) return 'aktiv';
    return 'väntar';
  }

  private permission(pid: string): boolean {
    return this.p.permissions.find((x) => x.id === pid)?.on ?? false;
  }

  private outdoorFrom(hour: number, n: number): number[] | number {
    const h = this.weather?.hourly ?? [];
    if (h.length > hour) {
      const slice = h.slice(hour, hour + n);
      while (slice.length < n) slice.push(slice[slice.length - 1]);
      return slice;
    }
    return this.weather?.now ?? 0;
  }

  /** Räkna om planen. Körs vid start, varje timme, när priser kommer och när något ändras. */
  private recompute(): void {
    const now = new Date();
    const today = ymd(now);
    const h = now.getHours();
    const mode = getMode(this.p.heatMode);
    const hw = this.permission('p1');
    const tariff = { vat: 1.25, extraOrePerKwh: this.cfg.extraOrePerKwh };
    const base = this.cfg.baseSetpoint;

    if (this.p.day !== today) {
      this.p.day = today;
      this.p.dayCodes = 'n'.repeat(24);
      this.p.approvedDay = this.p.approvedDay === today ? today : '';
    }

    if (this.today && this.today.length >= 24) {
      const day = this.today.slice(0, 24);
      this.dayPlan = buildPlan(day, mode, 0, PLAN_SETTINGS, 0, hw);
      this.dayEst = estimate(this.dayPlan, base, null, this.outdoorFrom(0, 24), DEFAULT_HOUSE, 8, tariff);
      const fromNow = [...day.slice(h), ...(this.tomorrow ?? [])];
      this.plan = buildPlan(fromNow, mode, h, PLAN_SETTINGS, this.p.appliedOffset, hw);
      const livingNow = this.dayEst.temps[Math.max(0, h - 1)] ?? base;
      this.nowEst = estimate(this.plan, base, livingNow, this.outdoorFrom(h, fromNow.length), DEFAULT_HOUSE, 8, tariff);

      // Dagens koder: timmar som passerat behålls, resten från aktuell plan.
      const dayCodes = this.p.dayCodes.split('');
      const fromDay = planCodes(this.dayPlan);
      for (let i = 0; i < h; i++) if (dayCodes[i] === 'n' && this.p.dayCodes === 'n'.repeat(24)) dayCodes[i] = fromDay[i];
      this.plan.hours.slice(0, 24 - h).forEach((x) => (dayCodes[x.hour] = x.code));
      this.p.dayCodes = dayCodes.join('');

      // Skuggläge: förskjutningen som skulle ha skickats till pumpen.
      const status = this.heatStatus(now);
      const first = this.plan.hours[0];
      const offset = status === 'aktiv' ? first.offset : 0;
      if (offset !== this.p.appliedOffset) {
        const reason = status === 'aktiv' ? first.reason : status === 'ångrad' ? 'ångrad av familjen' : 'väntar på godkännande';
        this.log(changeText(this.p.appliedOffset, offset, reason), 'Värmeplanen · skuggläge, pumpen ändras inte', offset !== 0 ? { kind: 'offset' } : undefined);
        this.p.appliedOffset = offset;
      }
      if (status === 'aktiv') this.p.dailySaved[today] = Math.round(this.dayEst.savedKr * 10) / 10;
    } else {
      this.plan = this.dayPlan = this.dayEst = this.nowEst = null;
    }
    this.save();
    this.refreshState();
  }

  private heat(now: Date): HeatPlan {
    const mode = getMode(this.p.heatMode);
    const status = this.heatStatus(now);
    const month = ymd(now).slice(0, 7);
    const savedMonth = Object.entries(this.p.dailySaved).filter(([k]) => k.startsWith(month)).reduce((a, [, v]) => a + v, 0);
    const rooms = DEFAULT_ROOMS.map((r) => ({
      name: r.name,
      rule: describeRule(r, mode),
      now: r.followsPump === false ? 'ingen givare' : deg(this.roomTemp(r.key, now)) + ' ber.',
      warm: false,
    }));
    const modes = Object.values(MODES).map((m) => ({ key: m.key, label: m.label, hint: m.hint }));
    if (!this.plan || !this.dayEst || !this.nowEst || !this.today) {
      return {
        mode: mode.key, modes, codes: 'n'.repeat(24), prices: Array(24).fill(null), nowHour: now.getHours(),
        text: this.priceError ? `Elpriset kunde inte hämtas (${this.priceError.toLowerCase()}). Pumpen kör på sin egen kurva.` : 'Hämtar elpriset …',
        aria: 'Ingen värmeplan än', low: '–', cost: null, baseline: null, savedMonth: savedMonth || null,
        status, approved: status === 'aktiv', shadow: true, rooms,
        note: 'Fristående läge: planen räknas på riktiga elpriser, men värmepumpen är inte ansluten och ändras inte.',
      };
    }
    const tomorrowNote = this.tomorrow
      ? `Morgondagens priser är hämtade: ${krStr(Math.min(...this.tomorrow))}–${krStr(Math.max(...this.tomorrow))}/kWh.`
      : now.getHours() < 13 ? 'Morgondagens priser kommer runt 13.' : 'Morgondagens priser är inte publicerade än.';
    return {
      mode: mode.key,
      modes,
      codes: this.p.dayCodes,
      prices: Array.from({ length: 24 }, (_, i) => (this.today![i] === undefined ? null : Math.round(this.today![i]))),
      nowHour: now.getHours(),
      text: planText(this.plan, this.nowEst, this.cfg.baseSetpoint),
      aria: planAria(this.plan),
      low: lowText(this.nowEst, this.plan),
      cost: Math.round(this.dayEst.costKr * 10) / 10,
      baseline: Math.round(this.dayEst.baselineKr * 10) / 10,
      savedMonth: Math.round(savedMonth * 10) / 10,
      status,
      approved: status === 'aktiv',
      shadow: true,
      rooms,
      note: `Skuggläge: pumpen är inte ansluten, så planen visas men ändrar ingenting. ${tomorrowNote}`,
    };
  }

  /** Beräknad temperatur (husmodellen) – det finns inga givare i fristående läge. */
  private roomTemp(key: string, now: Date): number {
    const base = this.cfg.baseSetpoint;
    const h = now.getHours();
    const living = this.heatStatus(now) === 'aktiv' && this.dayEst ? this.dayEst.temps[Math.max(0, h - 1)] ?? base : base;
    if (key === 'sovrum' && (h >= 22 || h < 6)) return Math.min(living, 19);
    if (key === 'barnens_rum') return Math.max(living, 20);
    return living;
  }

  // ---- sammanställning av HomeState --------------------------------------
  private compose(now: Date): HomeState {
    const heat = this.heat(now);
    const priceNow = this.today?.[now.getHours()];
    const living = this.roomTemp('vardagsrum', now);
    const outdoor = this.weather?.now ?? null;
    const lights = this.p.lights;
    const rooms: Room[] = ROOMS.map((r) => {
      const t = r.key === 'ute' ? outdoor : r.key === 'kallare' ? null : this.roomTemp(r.key, now);
      const level = lights[r.key] ?? 0;
      return {
        key: r.key, name: r.name, temp: t, target: r.key === 'ute' || r.key === 'kallare' ? null : this.p.roomTargets?.[r.key] ?? this.cfg.baseSetpoint,
        warm: false, lamps: r.lamps + ' · simulerat', lightIds: [r.key], level, media: 'Ansluts via Home Assistant', playing: false,
        hasMedia: false,
        climate: r.key === 'ute' ? `Open-Meteo · ${weatherWord(this.weather?.code ?? null)}` : r.key === 'kallare' ? 'Ingen givare än' : 'Beräknat från husmodellen',
        status: level > 0 ? `Tänt ${level} %` : 'Släckt',
        summary: t === null ? (level ? 'tänt' : '–') : deg(t) + (level ? ' · tänt' : ''),
      };
    });
    const cheap = this.cheapestNight(now);
    rooms.push({
      key: 'maskiner', name: 'Maskiner', isMachines: true, temp: null, target: null, warm: false, lamps: '', lightIds: [],
      level: 0, media: '', playing: false, hasMedia: false, climate: '', status: 'Bästa tiden enligt elpriset',
      summary: this.machineSummary(now) ?? (cheap ? `Disk ${cheap}` : '–'),
    });
    const devices = this.deviceViews(now);
    const sources = this.sourceStatus(now);
    const codeSet = !!this.cfg.alarmCodeHash;
    const alarm: AlarmState = this.state?.alarm === 'pending' || this.state?.alarm === 'triggered' ? this.state.alarm : this.p.alarm;
    const issues = [
      ...(!this.cfg.apiKey ? [{ id: 'key', text: 'Claude har ingen API-nyckel än', action: 'Inställningar' }] : []),
      ...(!codeSet ? [{ id: 'code', text: 'Ingen larmkod vald', action: 'Inställningar' }] : []),
      ...(this.priceError ? [{ id: 'price', text: `Elpriset: ${this.priceError.toLowerCase()}`, action: 'Försök igen' }] : []),
      ...this.deviceIssues(devices),
    ];
    return {
      demo: false,
      source: 'local',
      sources,
      connected: true,
      error: null,
      name: this.cfg.name,
      now,
      outdoor,
      alarm,
      alarmEvent: this.state?.alarmEvent ?? null,
      brief: this.p.brief.day === ymd(now) || this.p.brief.text
        ? { text: this.p.brief.text || this.fallbackBrief(now), proposal: this.p.brief.proposal, answered: this.p.brief.answered }
        : { text: this.fallbackBrief(now), proposal: '', answered: '' },
      // Inga påhittade lampor eller hemlägen: de kommer när riktiga lampor kopplas.
      scenes: [],
      scene: this.p.scene,
      homeLights: [],
      homeHeat: {
        main: deg(living),
        mainLabel: 'Kök och vardagsrum · beräknat',
        rows: [
          { name: 'Ute', value: outdoor === null ? '–' : deg(outdoor), warm: false },
          { name: 'Elpriset nu', value: priceNow === undefined ? '–' : krStr(priceNow), warm: (priceNow ?? 0) >= 200 },
        ],
      },
      nowItems: this.nowItems(now),
      rooms,
      machines: this.machines(now, devices, cheap),
      devices,
      smartthings: { ...this.stInfo },
      defa: { ...this.defaInfo, connectors: Object.keys(this.defaStatus).length },
      security: {
        checks: codeSet
          ? [{ id: 'sens', text: 'Dörrar, fönster och rök ansluts via Home Assistant', ok: true }]
          : [{ id: 'code', text: 'Välj en larmkod innan larmet kan användas', ok: false, action: 'Inställningar' }],
        groups: [
          { label: 'Larmet', value: codeSet ? 'Fristående: kräver kod, ingen siren ansluten' : 'Ingen kod vald', warn: !codeSet },
          { label: 'Dörrar och lås', value: 'Ansluts via Home Assistant', warn: false },
          { label: 'Fönster', value: 'Ansluts via Home Assistant', warn: false },
          { label: 'Rök och kolmonoxid', value: 'Ansluts via Home Assistant', warn: false },
          { label: 'Vattenläckage', value: 'Ansluts via Home Assistant', warn: false },
        ],
        summaryRows: [
          { name: 'Larmet', value: { disarmed: 'Av', armed_night: 'Nattlarm', armed_away: 'Bortalarm' }[this.p.alarm], warn: false },
          { name: 'Sensorer', value: 'Inte anslutna', warn: false },
        ],
        calm: 'Sensorer och lås kommer med Home Assistant',
        guestCode: null,
      },
      heat,
      calendar: this.calendar(now),
      timers: this.timers(now),
      shopping: this.p.shopping,
      journal: this.journal(now),
      lesson: LESSONS[Math.min(this.p.lessonIndex, LESSONS.length - 1)],
      permissions: this.p.permissions,
      health: {
        title: issues.length === 0 ? 'Allt fungerar i fristående läge.' : issues.length === 1 ? 'En sak behöver dig.' : `${issues.length} saker behöver dig.`,
        issues,
      },
      categories: sources.map((x) => ({ name: x.name, state: x.state })),
      conversation: this.state?.conversation ?? emptyConversation('Panelen'),
    };
  }

  private sourceStatus(now: Date): SourceStatus[] {
    const model = this.cfg.model.replace('claude-', '').replace(/-(\d)-(\d)$/, ' $1.$2');
    return [
      { name: `Elpris ${this.cfg.priceArea}`, ok: !!this.today, state: this.today ? `Hämtat ${hhmm(new Date(this.priceAt || now))} · elprisetjustnu.se` : this.priceError || 'Hämtar …' },
      { name: 'Väder', ok: !!this.weather, state: this.weather ? `${this.cfg.place} · ${deg(this.weather.now ?? 0)}, ${weatherWord(this.weather.code)}` : this.weatherError || 'Hämtar …' },
      { name: 'Claude', ok: !!this.cfg.apiKey, state: this.cfg.apiKey ? `${model[0].toUpperCase()}${model.slice(1)} · egen nyckel` : 'Ingen API-nyckel' },
      { name: 'Värmeplanen', ok: !!this.plan, state: this.plan ? `Skuggläge · ${getMode(this.p.heatMode).label}` : 'Väntar på priser' },
      { name: 'Värmepumpen', ok: false, state: 'Inte ansluten · egen kurva 37/22' },
      { name: 'SmartThings', ok: this.stInfo.configured && !this.stInfo.error, state: this.stState() },
      { name: 'DEFA-laddaren', ok: this.defaInfo.configured && !this.defaInfo.error, state: this.defaState() },
      { name: 'Dreame och Nest', ok: (this.p.devices ?? []).some((d) => d.via === 'genvag'), state: 'Kortkommandon på iPaden' },
      { name: 'Larm', ok: !!this.cfg.alarmCodeHash, state: this.cfg.alarmCodeHash ? 'Kod vald · ingen siren' : 'Ingen kod vald' },
      { name: 'Lagring', ok: true, state: 'Bara på den här enheten' },
    ];
  }

  // ---- maskiner och föremål ---------------------------------------------------
  private reading(d: Device, now: Date): DeviceReading {
    if (d.via === 'smartthings') {
      if (!d.stId) return { state: 'Inte kopplad', note: this.stInfo.configured ? 'Välj enheten i SmartThings under Ändra' : 'Logga in på SmartThings under Kopplingar', warn: false, running: false, doneAt: null, controls: [] };
      if (!this.stInfo.configured) return { state: 'SmartThings ej inloggat', note: 'Logga in under Kopplingar', warn: false, running: false, doneAt: null, controls: [] };
      const st = this.stStatus[d.stId];
      if (!st) return { state: this.stInfo.error ? 'Ingen kontakt' : 'Hämtar …', note: this.stInfo.error, warn: !!this.stInfo.error, running: false, doneAt: null, controls: [] };
      return readSmartThings(d.kind, st, now);
    }
    if (d.via === 'defa') {
      if (!this.defaInfo.configured) return { state: 'DEFA ej inloggat', note: 'Logga in under Kopplingar', warn: false, running: false, doneAt: null, controls: [] };
      const c = d.defaId ? this.defaStatus[d.defaId] : undefined;
      if (!c) return { state: this.defaInfo.error ? 'Ingen kontakt' : 'Hämtar …', note: this.defaInfo.error, warn: !!this.defaInfo.error, running: false, doneAt: null, controls: [] };
      return readDefa(c);
    }
    if (d.via === 'genvag') {
      return {
        state: '',
        note: `Läget syns i ${d.brand === 'Google' ? 'Google Home' : d.brand === 'Dreame' ? 'Dreamehome' : 'tillverkarens app'}`,
        warn: false, running: false, doneAt: null,
        limits: `${d.brand || 'Tillverkaren'} har inget öppet gränssnitt som panelen kan läsa, så läget syns inte här. Knapparna kör kortkommandon i appen Genvägar på iPaden – de måste finnas där med exakt samma namn (Ändra visar namnen).`,
        controls: d.shortcuts.filter((x) => x.name.trim()).map((x, i) => ({ key: `sc:${i}`, label: x.label || x.name, href: shortcutUrl(x.name), primary: i === 0 })),
      };
    }
    return { state: d.kind === 'foremal' ? '' : 'Bara i listan', note: '', warn: false, running: false, doneAt: null, controls: [] };
  }

  private deviceViews(now: Date): DeviceView[] {
    const today = ymd(now);
    return (this.p.devices ?? []).map((d) => {
      const r = this.reading(d, now);
      const left = serviceLeft(d, today);
      return {
        ...d,
        kindLabel: KINDS[d.kind].label,
        viaLabel: VIA_LABEL[d.via],
        state: r.state,
        note: r.note,
        warn: r.warn,
        running: r.running,
        active: !!(r.active ?? r.running),
        controls: r.controls,
        service: serviceLine(d, today),
        serviceDue: left !== null && left <= 0,
        limits: r.limits ?? '',
        meter: (r.doneAt ? cycleMeter(this.p.runSince?.[d.id] ?? null, r.doneAt, now) : r.meter) ?? null,
      };
    });
  }

  private deviceIssues(devices: DeviceView[]) {
    const out: { id: string; text: string; action: string }[] = [];
    if (this.stInfo.error && devices.some((d) => d.via === 'smartthings' && d.stId)) out.push({ id: 'st', text: `SmartThings: ${this.stInfo.error}`, action: 'Kopplingar' });
    if (this.defaInfo.error && this.defaInfo.configured) out.push({ id: 'defa', text: `DEFA: ${this.defaInfo.error}`, action: 'Kopplingar' });
    for (const d of devices.filter((x) => x.serviceDue && x.lastService)) out.push({ id: 'svc-' + d.id, text: `${d.name}: ${d.service}`, action: 'Hemmet' });
    for (const d of devices.filter((x) => x.warn && x.via === 'smartthings' && x.stId)) out.push({ id: 'dev-' + d.id, text: `${d.name}: ${d.state.toLowerCase()}`, action: 'Hemmet' });
    return out;
  }

  private machines(now: Date, devices: DeviceView[], cheap: string | null): Machine[] {
    const list: Machine[] = devices
      .filter((d) => d.kind !== 'foremal')
      .map((d) => ({ name: d.name, state: d.state, note: [d.note, d.service && d.serviceDue ? d.service : ''].filter(Boolean).join(' · ') || d.viaLabel, deviceId: d.id, controls: d.controls, warn: d.warn }));
    list.push(
      { name: 'Bästa tid för disk och tvätt', state: cheap ? `${cheap} i natt` : 'Väntar på elpriset', note: `Billigast under dagen: ${this.cheapestDay(now) ?? '–'}` },
      { name: 'Bergvärmen', state: 'Inte ansluten', note: 'Skuggläge: planen räknas, pumpen går på kurva 37' },
    );
    return list;
  }

  private machineSummary(now: Date): string | null {
    const run = this.deviceViews(now).find((d) => d.running);
    if (!run) return null;
    const done = run.note.match(/Klar (\d\d:\d\d)/)?.[1];
    return `${run.name.replace(/(maskinen|en)$/, '')} ${done ? 'klar ' + done : run.state.toLowerCase()}`;
  }

  private stState(): string {
    const i = this.stInfo;
    if (!i.available) return 'Bara på den publicerade panelen';
    if (!i.configured) return 'Inte inloggat';
    if (i.error) return i.error;
    const n = (this.p.devices ?? []).filter((d) => d.via === 'smartthings' && d.stId).length;
    const exp = i.kind === 'pat' && i.expires ? ` · token gäller till ${hhmm(new Date(i.expires))}` : i.kind === 'oauth' ? ' · förnyas automatiskt' : '';
    return `${n} ${n === 1 ? 'enhet kopplad' : 'enheter kopplade'}${exp}`;
  }

  /** Läs serverns SmartThings-läge och status för kopplade enheter. */
  private stAgain = false;

  private async pollSmartThings(checkServer = false): Promise<void> {
    if (this.stBusy) {
      if (checkServer) this.stAgain = true;
      return;
    }
    this.stBusy = true;
    this.stPolledAt = Date.now();
    try {
      if (checkServer || !this.stInfo.configured || Date.now() - this.stCheckedAt > 10 * 60_000) {
        this.stCheckedAt = Date.now();
        try {
          const s = await this.st.status();
          this.stInfo = { ...this.stInfo, ...s, available: true, error: '' };
        } catch (err) {
          const missing = err instanceof SmartThingsError && err.status === 404;
          this.stInfo = { configured: false, kind: null, oauth: false, expires: null, available: !missing, error: missing ? '' : stFriendly(err) };
        }
      }
      if (this.stInfo.configured) await this.autoLink(checkServer);
      const linked = (this.p.devices ?? []).filter((d) => d.via === 'smartthings' && d.stId);
      if (this.stInfo.configured && linked.length) {
        const res = await Promise.allSettled(linked.map((d) => this.st.deviceStatus(d.stId!)));
        let err = '';
        res.forEach((r, i) => {
          if (r.status === 'fulfilled') this.stStatus[linked[i].stId!] = r.value;
          else err = stFriendly(r.reason);
        });
        this.stInfo.error = err;
        this.noticeFinished(linked.filter((d) => ['tvatt', 'tork', 'disk', 'dammsugare', 'grasklippare'].includes(d.kind)));
      }
    } finally {
      this.stBusy = false;
      this.refreshState();
      if (this.stAgain) {
        this.stAgain = false;
        void this.pollSmartThings(true);
      }
    }
  }

  private autoLinkedAt = 0;
  private stRooms: Record<string, string> = {};

  /**
   * Håll Hemmet i takt med SmartThings: koppla enheter i listan som inte är kopplade
   * (när det bara finns en av samma typ), och lägg in alla andra enheter som finns
   * i SmartThings – tv:n, lampor, uttag – så att inget behöver läggas till för hand.
   * Enheter som familjen tagit bort läggs inte in igen.
   */
  private async autoLink(force = false): Promise<void> {
    if (!force && Date.now() - this.autoLinkedAt < 10 * 60_000) return;
    this.autoLinkedAt = Date.now();
    let list;
    try {
      list = await this.st.devices();
    } catch {
      return;
    }
    const mine = (this.p.devices ??= []);
    const ignored = new Set(this.p.stIgnored ?? []);
    const taken = new Set(mine.map((d) => d.stId).filter(Boolean));
    let changed = false;
    for (const d of mine.filter((x) => x.via === 'smartthings' && !x.stId)) {
      const same = list.filter((x) => !taken.has(x.deviceId) && kindFromCapabilities(stCapabilities(x), x.label || x.name || '') === d.kind);
      if (same.length !== 1) continue;
      d.stId = same[0].deviceId;
      taken.add(d.stId);
      this.log(`${d.name} kopplades till SmartThings (”${same[0].label || same[0].name}”).`, 'SmartThings');
      changed = true;
    }
    const fresh = list.filter((x) => !taken.has(x.deviceId) && !ignored.has(x.deviceId) && importable(x));
    if (fresh.length) {
      await this.loadRooms(list.map((x) => x.locationId).filter((x): x is string => !!x));
      const names: string[] = [];
      for (const x of fresh) {
        const label = (x.label || x.name || 'Enhet').trim();
        const kind = kindFromCapabilities(stCapabilities(x), label);
        mine.push({
          id: id(), name: label[0].toUpperCase() + label.slice(1), kind, brand: brandOf(x),
          room: (x.roomId && this.stRooms[x.roomId]) || DEFAULT_ROOM[kind] || '', via: 'smartthings', stId: x.deviceId,
          shortcuts: [], notes: '', serviceDays: KINDS[kind].service?.[0] ?? 0, serviceText: KINDS[kind].service?.[1] ?? '', lastService: '',
        });
        names.push(label);
      }
      this.log(`${names.join(', ')} hämtades från SmartThings till Hemmet.`, 'SmartThings');
      changed = true;
    }
    if (changed) this.save();
  }

  /** Rumsnamn från SmartThings, om inloggningen får läsa dem. */
  private async loadRooms(locations: string[]): Promise<void> {
    for (const loc of new Set(locations)) {
      try {
        for (const r of await this.st.rooms(loc)) this.stRooms[r.roomId] = r.name;
      } catch {
        /* personlig token utan r:locations: rummen gissas från typen */
      }
    }
  }

  // ---- DEFA-laddaren ---------------------------------------------------------
  private defaState(): string {
    const i = this.defaInfo;
    if (!i.available) return 'Bara på den publicerade panelen';
    if (!i.configured) return i.pending ? 'Väntar på sms-koden' : 'Inte inloggat';
    if (i.error) return i.error;
    const n = Object.keys(this.defaStatus).length;
    return n ? `${n === 1 ? 'En laddare' : n + ' laddare'} · ${i.phone ?? ''}` : 'Inloggat · inga laddare hittade';
  }

  private defaAgain = false;

  private async pollDefa(checkServer = false): Promise<void> {
    if (this.defaBusy) {
      // En hämtning pågår redan (t.ex. från klockan). Kör en ny direkt efteråt,
      // så att en inloggning som just gjorts syns med en gång.
      if (checkServer) this.defaAgain = true;
      return;
    }
    this.defaBusy = true;
    this.defaPolledAt = Date.now();
    try {
      if (checkServer || !this.defaInfo.configured || Date.now() - this.defaCheckedAt > 10 * 60_000) {
        this.defaCheckedAt = Date.now();
        try {
          const s = await this.defa.status();
          this.defaInfo = { ...this.defaInfo, ...s, available: true, error: '' };
        } catch (err) {
          const missing = err instanceof DefaError && err.status === 404;
          this.defaInfo = { ...this.defaInfo, configured: false, available: !missing, error: missing ? '' : (err as Error).message };
        }
      }
      if (!this.defaInfo.configured) return;
      let list: DefaConnector[];
      try {
        list = await this.defa.connectors();
        this.defaInfo.error = '';
      } catch (err) {
        this.defaInfo.error = (err as Error).message;
        if (err instanceof DefaError && err.status === 401) this.defaInfo.configured = false;
        return;
      }
      this.defaStatus = Object.fromEntries(list.map((c) => [c.id, c]));
      const mine = (this.p.devices ??= []);
      const ignored = new Set(this.p.defaIgnored ?? []);
      let changed = false;
      for (const c of list) {
        if (mine.some((d) => d.defaId === c.id) || ignored.has(c.id)) continue;
        const name = list.length === 1 ? 'Elbilsladdaren' : c.name;
        mine.push({
          id: id(), name, kind: 'laddare', brand: 'DEFA', room: DEFAULT_ROOM.laddare ?? '', via: 'defa', defaId: c.id,
          shortcuts: [], notes: '', serviceDays: 0, serviceText: '', lastService: '',
        });
        this.log(`${name} hämtades från DEFA till Hemmet.`, 'DEFA');
        changed = true;
      }
      if (changed) this.save();
      this.noticeFinished(mine.filter((d) => d.via === 'defa' && d.defaId && this.defaStatus[d.defaId]));
    } finally {
      this.defaBusy = false;
      this.refreshState();
      if (this.defaAgain) {
        this.defaAgain = false;
        void this.pollDefa(true);
      }
    }
  }

  /** Säg till när en maskin som gick har stannat (tvätten är klar, bilen är laddad). */
  private noticeFinished(linked: Device[]): void {
    const now = new Date();
    const running = (this.p.running ??= {});
    let changed = false;
    for (const d of linked) {
      const r = d.via === 'defa' ? readDefa(this.defaStatus[d.defaId!] ?? null) : readSmartThings(d.kind, this.stStatus[d.stId!] ?? null, now);
      const was = running[d.id];
      if (was && !r.running && r.state !== 'Pausad') {
        const text = d.kind === 'laddare' ? `${d.name}: laddningen är klar.` : `${d.name} är klar.`;
        this.log(text, d.via === 'defa' ? 'DEFA' : 'SmartThings');
        if (this.cfg.sound) chime();
        notify(text.replace(/\.$/, ''), d.kind === 'tvatt' ? 'Dags att hänga eller tumla tvätten.' : '');
        changed = true;
      }
      if (was !== r.running) changed = true;
      const since = (this.p.runSince ??= {});
      if (r.running && !was) since[d.id] = Date.now();
      if (!r.running) delete since[d.id];
      running[d.id] = r.running;
    }
    if (changed) this.save();
  }

  private async control(deviceId: string, key: string, who: string): Promise<string | null> {
    const d = (this.p.devices ?? []).find((x) => x.id === deviceId);
    if (!d) return 'Enheten finns inte.';
    const view = this.deviceViews(new Date()).find((x) => x.id === deviceId)!;
    const ctl = view.controls.find((c) => c.key === key);
    if (!ctl) return `${d.name} har ingen sådan knapp just nu.`;
    if (ctl.href) {
      // Själva kortkommandot öppnas av panelen (länken); här loggas det bara.
      this.mut(() => this.log(`Kortkommandot ”${d.shortcuts[Number(key.slice(3))]?.name ?? ctl.label}” kördes för ${d.name}.`, who));
      return null;
    }
    if (d.via === 'defa') {
      const dc = defaCommand(key);
      if (!dc || !d.defaId) return 'Knappen fungerar inte.';
      try {
        await this.defa.command(d.defaId, dc.action, dc.value);
        this.mut(() => this.log(`${d.name}: ${dc.action === 'current' ? `laddströmmen sattes till ${dc.value} A` : ctl.label.toLowerCase()}.`, who));
        window.setTimeout(() => void this.pollDefa(), 3000);
        return null;
      } catch (err) {
        const msg = (err as Error).message;
        this.mut(() => this.log(`${d.name}: ${ctl.label.toLowerCase()} gick inte – ${msg}`, who));
        return msg;
      }
    }
    const cmd = commandFromKey(key);
    if (!cmd || !d.stId) return 'Knappen fungerar inte.';
    try {
      await this.st.command(d.stId, cmd);
      this.mut(() => this.log(`${d.name}: ${ctl.label.toLowerCase()}.`, who));
      window.setTimeout(() => void this.pollSmartThings(), 2500);
      return null;
    } catch (err) {
      const msg = stFriendly(err);
      this.mut(() => this.log(`${d.name}: ${ctl.label.toLowerCase()} gick inte – ${msg}`, who));
      return msg;
    }
  }

  private cheapestNight(now: Date): string | null {
    // Billigaste timmen 22–06 framåt.
    const h = now.getHours();
    const cand: [number, number][] = [];
    (this.today ?? []).forEach((p, i) => i >= Math.max(h, 22) && cand.push([p, i]));
    (this.tomorrow ?? []).forEach((p, i) => i < 6 && cand.push([p, i]));
    if (!cand.length && this.today && h < 6) this.today.forEach((p, i) => i >= h && i < 6 && cand.push([p, i]));
    if (!cand.length) return null;
    cand.sort((a, b) => a[0] - b[0]);
    return `${pad(cand[0][1])}:00`;
  }

  private cheapestDay(now: Date): string | null {
    const h = now.getHours();
    const cand = (this.today ?? []).map((p, i) => [p, i] as [number, number]).filter(([, i]) => i >= h && i >= 7 && i <= 21);
    if (!cand.length) return null;
    cand.sort((a, b) => a[0] - b[0]);
    return `${pad(cand[0][1])}:00`;
  }

  private nowItems(now: Date) {
    const items = this.timers(now)
      .slice(0, 2)
      .map((t) => ({ name: t.name, value: t.remaining <= 0 ? 'Klar' : `${pad(Math.floor(t.remaining / 60))}:${pad(t.remaining % 60)}`, note: t.paused ? 'Pausad' : 'Timer i köket' }));
    for (const d of this.deviceViews(now).filter((x) => x.running || x.active).sort((a, b) => Number(b.running) - Number(a.running)).slice(0, 3)) {
      const done = d.note.match(/Klar (\d\d:\d\d)/)?.[1];
      items.push(done ? { name: d.name, value: done, note: d.state } : { name: d.name, value: d.state.split(' · ')[0], note: [d.state.split(' · ').slice(1).join(' · '), d.note].filter(Boolean).join(' · ') });
    }
    const p = this.today?.[now.getHours()];
    const cls = this.plan?.hours[0]?.priceClass;
    if (p !== undefined) items.push({ name: 'Elpriset', value: krStr(p), note: `Spot exkl. moms · ${cls ?? ''}` });
    const cheap = this.cheapestNight(now);
    if (cheap) items.push({ name: 'Disken', value: cheap, note: 'Billigaste timmen i natt' });
    if (items.length < 4 && this.weather?.now !== undefined && this.weather?.now !== null)
      items.push({ name: 'Ute', value: deg(this.weather.now), note: weatherWord(this.weather.code) });
    return items.slice(0, 4);
  }

  private timers(now: Date) {
    return this.p.timers.map((t) => ({
      id: t.id,
      name: t.name,
      remaining: t.done ? 0 : Math.max(0, Math.ceil((t.paused ? t.left : t.endsAt - now.getTime()) / 1000)),
      paused: t.paused,
    }));
  }

  private calendar(now: Date) {
    const today = ymd(now);
    const tm = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
    const pick = (d: string): CalEvent[] =>
      this.p.events
        .filter((e) => e.date === d)
        .sort((a, b) => a.time.localeCompare(b.time))
        .map((e) => ({ id: e.id, time: e.time || 'Heldag', title: e.title }));
    const t = pick(today);
    const next = t.find((e) => e.time !== 'Heldag' && e.time > hhmm(now));
    return { today: t, tomorrow: pick(tm), note: next ? `Nästa i dag: ${next.title} kl ${next.time}.` : '' };
  }

  private journal(now: Date): JournalEntry[] {
    const today = ymd(now);
    return this.p.journal.slice(-60).map((e) => {
      const d = new Date(e.at);
      const t = ymd(d) === today ? hhmm(d) : `${d.getDate()}/${d.getMonth() + 1} ${hhmm(d)}`;
      return { id: e.id, t, text: e.text, who: e.who + (e.undone ? ' · ångrat' : ''), canUndo: !!e.undo && !e.undone };
    });
  }

  // ---- morgonbeskedet ------------------------------------------------------
  private fallbackBrief(now: Date): string {
    const h = now.getHours();
    const hello = h < 10 ? 'God morgon' : h < 18 ? 'Hej' : 'God kväll';
    const parts = [`${hello}, ${this.cfg.name}.`];
    if (this.plan && this.nowEst) parts.push(planText(this.plan, this.nowEst, this.cfg.baseSetpoint).split('. ').slice(0, 2).join('. ').replace(/\.?$/, '.'));
    else parts.push('Jag hämtar dagens elpriser.');
    const ev = this.calendar(now).today;
    if (ev.length) parts.push(`I dag: ${ev.map((e) => `${e.title} ${e.time}`).join(', ')}.`);
    return parts.join(' ');
  }

  private context(now: Date): string {
    const s = this.state;
    const prices = this.today ? this.today.map((p, i) => `${pad(i)}:${Math.round(p)}`).join(' ') : 'saknas';
    const tmr = this.tomorrow ? this.tomorrow.map((p, i) => `${pad(i)}:${Math.round(p)}`).join(' ') : 'inte publicerade';
    return [
      `Tid: ${now.toLocaleString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`,
      `Namn: ${this.cfg.name}. Ort: ${this.cfg.place}.`,
      `Ute: ${s.outdoor === null ? 'okänt' : deg(s.outdoor)} (${weatherWord(this.weather?.code ?? null)}).`,
      `Spotpris öre/kWh exkl. moms, i dag: ${prices}. I morgon: ${tmr}.`,
      `Värmeläge: ${getMode(this.p.heatMode).label}, status ${s.heat.status} (skuggläge, pumpen ej ansluten). Plan: ${s.heat.text}`,
      `Beräknad kostnad i dag ${s.heat.cost ?? '?'} kr, utan styrning ${s.heat.baseline ?? '?'} kr. Inomhus beräknat ${s.homeHeat.main}.`,
      `Kalender i dag: ${s.calendar.today.map((e) => `${e.time} ${e.title}`).join('; ') || 'inget'}. I morgon: ${s.calendar.tomorrow.map((e) => `${e.time} ${e.title}`).join('; ') || 'inget'}.`,
      `Inköpslistan: ${this.p.shopping.filter((x) => !x.done).map((x) => x.name).join(', ') || 'tom'}.`,
      `Timers: ${s.timers.map((t) => `${t.name} ${Math.ceil(t.remaining / 60)} min`).join(', ') || 'inga'}.`,
      `Lampor: ${this.lamps().map((d) => `${d.name} (${d.room}) ${d.state}`).join(', ') || 'inga anslutna (hemlägen finns inte än)'}.`,
      `Larm: ${this.p.alarm}.`,
      `Hemmets enheter (styr med styr_enhet; knapparna som finns står inom hakparentes): ${this.deviceViews(now).map((d) => `${d.name} (${d.kindLabel}, ${d.room || 'okänt rum'}, ${d.viaLabel}): ${d.state}${d.note ? ', ' + d.note : ''}${d.service ? ', underhåll: ' + d.service : ''} [${d.controls.map((c) => c.label).join(', ')}]`).join('; ') || 'inga'}.`,
    ].join('\n');
  }

  private async ensureBrief(): Promise<void> {
    const now = new Date();
    const today = ymd(now);
    if (this.p.brief.day === today || this.briefBusy) return;
    if (!this.cfg.apiKey || !this.today) {
      if (this.p.brief.day !== today) {
        this.p.brief = { day: '', text: '', proposal: '', answered: '' };
        this.refreshState();
      }
      return;
    }
    this.briefBusy = true;
    try {
      const b = await new ClaudeClient(this.cfg.apiKey, this.cfg.model).brief(this.context(now));
      this.mut((p) => {
        p.brief = { day: today, text: b.text, proposal: b.proposal, answered: '' };
        this.log('Morgonbeskedet skrevs.', 'Claude');
      });
    } catch (err) {
      this.p.brief = { day: today, text: this.fallbackBrief(now) + ' (' + friendlyError(err) + ')', proposal: '', answered: '' };
      this.refreshState();
    } finally {
      this.briefBusy = false;
    }
  }

  // ---- verktyg som Claude (och panelen) kan använda --------------------------
  private async run(call: ToolCall): Promise<{ ok: boolean; result: string; entry?: string }> {
    const i = call.input;
    const who = 'Claude · efter ert ja';
    switch (call.name) {
      case 'lagg_till_inkop': {
        const names = ((i.saker as string[]) ?? []).map((x) => String(x).trim()).filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1));
        const items = names.map((name) => ({ id: id(), name, done: false }));
        this.p.shopping.push(...items);
        const entry = this.log(`${names.join(', ')} lades på inköpslistan.`, who, { kind: 'shop', ids: items.map((x) => x.id) });
        return { ok: true, result: 'Tillagt.', entry };
      }
      case 'starta_timer': {
        const min = Math.max(0.1, Math.min(600, Number(i.minuter) || 0));
        const t = this.newTimer(String(i.namn || 'Timer'), Math.round(min * 60));
        const entry = this.log(`Timern ${t.name} startade (${fmtNum(min, min % 1 ? 1 : 0)} min).`, who, { kind: 'timer', id: t.id });
        return { ok: true, result: 'Timern går.', entry };
      }
      case 'lagg_till_handelse': {
        const e = { id: id(), date: String(i.datum), time: String(i.tid ?? ''), title: String(i.titel) };
        if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return { ok: false, result: 'Datumet måste vara ÅÅÅÅ-MM-DD.' };
        this.p.events.push(e);
        const entry = this.log(`”${e.title}” lades in i kalendern ${e.date}${e.time ? ' ' + e.time : ''}.`, who, { kind: 'event', id: e.id });
        return { ok: true, result: 'Inlagt.', entry };
      }
      case 'byt_varmelage': {
        const prev = this.p.heatMode;
        const m = getMode(String(i.lage));
        this.p.heatMode = m.key;
        const entry = this.log(`Värmeläget ändrades till ${m.label}.`, who, { kind: 'heatMode', prev });
        return { ok: true, result: `Läget är ${m.label}.`, entry };
      }
      case 'valj_hemlage':
        return { ok: false, result: 'Hemlägen finns inte i panelen än – de kommer när lamporna är kopplade. Säg det rakt ut.' };
      case 'tand_slack': {
        const lvl = Math.max(0, Math.min(100, Number(i.niva) || 0));
        const rum = String(i.rum);
        const match: Record<string, RegExp> = { kok: /kök/i, vardagsrum: /vardagsrum/i, sovrum: /sovrum/i, barnens_rum: /barn/i, kallare: /källar/i, ute: /ute|uppfart|trädgård|entré|altan/i };
        const lamps = this.lamps().filter((d) => rum === 'alla' || match[rum]?.test(d.room) || match[rum]?.test(d.name));
        if (!lamps.length) return { ok: false, result: this.lamps().length ? `Ingen lampa i SmartThings ligger i ${rum}. Lampor: ${this.lamps().map((d) => `${d.name} (${d.room})`).join(', ')}.` : 'Inga lampor är kopplade till panelen än. Säg det rakt ut.' };
        const errs: string[] = [];
        for (const d of lamps) {
          const err = await this.control(d.id, lvl ? 'switch.on' : 'switch.off', who);
          if (err) errs.push(`${d.name}: ${err}`);
        }
        if (errs.length) return { ok: false, result: errs.join(' ') };
        return { ok: true, result: `${lamps.map((d) => d.name).join(', ')}: ${lvl ? 'tänt' : 'släckt'}.`, entry: this.p.journal[this.p.journal.length - 1]?.id };
      }
      case 'styr_enhet': {
        const views = this.deviceViews(new Date());
        const d = findDevice(views, String(i.enhet ?? ''));
        if (!d) return { ok: false, result: `Hittar ingen enhet som heter ${String(i.enhet)}. Finns: ${views.map((x) => x.name).join(', ')}.` };
        const want = String(i.knapp ?? '').toLowerCase();
        const ctl = d.controls.find((c) => c.label.toLowerCase() === want) ?? d.controls.find((c) => c.label.toLowerCase().includes(want) || want.includes(c.label.toLowerCase()));
        if (!ctl) return { ok: false, result: `${d.name} har inte knappen ”${String(i.knapp)}” just nu. Knappar: ${d.controls.map((c) => c.label).join(', ') || 'inga'}.` };
        if (ctl.href) return { ok: false, result: `${d.name} styrs med kortkommando på iPaden. Be dem trycka på ”${ctl.label}” i Hemmet; det kan inte startas härifrån.` };
        const err = await this.control(d.id, ctl.key, who);
        if (err) return { ok: false, result: err };
        return { ok: true, result: `${d.name}: ${ctl.label} skickat.`, entry: this.p.journal[this.p.journal.length - 1]?.id };
      }
      case 'lagg_till_enhet': {
        const kind = (Object.keys(KINDS).includes(String(i.typ)) ? String(i.typ) : 'annat') as Device['kind'];
        const name = String(i.namn ?? '').trim();
        if (!name) return { ok: false, result: 'Enheten behöver ett namn.' };
        const dev: Device = {
          id: id(), name: name[0].toUpperCase() + name.slice(1), kind, brand: String(i.marke ?? ''), room: String(i.rum ?? ''), via: 'manuell',
          stId: undefined, shortcuts: [], notes: String(i.anteckning ?? ''), serviceDays: KINDS[kind].service?.[0] ?? 0,
          serviceText: KINDS[kind].service?.[1] ?? '', lastService: '',
        };
        (this.p.devices ??= []).push(dev);
        const entry = this.log(`${dev.name} lades till i Hemmet.`, who, { kind: 'device', id: dev.id });
        return { ok: true, result: `Tillagd. Koppla den till SmartThings eller kortkommandon i Hemmet → Ändra.`, entry };
      }
      default:
        return { ok: false, result: 'Okänt verktyg.' };
    }
  }

  /** Riktiga lampor (SmartThings) i Hemmet. */
  private lamps(): DeviceView[] {
    return this.deviceViews(new Date()).filter((d) => d.kind === 'lampa' && d.via === 'smartthings' && d.stId);
  }

  private newTimer(name: string, seconds: number): StoredTimer {
    const t: StoredTimer = { id: id(), name, endsAt: Date.now() + seconds * 1000, paused: false, left: seconds * 1000 };
    this.p.timers.push(t);
    return t;
  }

  private applyScene(name: string, who: string): string {
    const prevLights = { ...this.p.lights };
    const prev = this.p.scene;
    this.p.scene = name;
    Object.assign(this.p.lights, SCENES[name]);
    return this.log(`Hemläget blev ${name} (lamporna simulerade).`, who, { kind: 'scene', prev, lights: prevLights });
  }

  private undoEntry(e: StoredEntry): boolean {
    const u = e.undo;
    if (!u || e.undone) return false;
    switch (u.kind) {
      case 'heatMode':
        this.p.heatMode = u.prev;
        break;
      case 'plan':
        this.p.approvedDay = '';
        break;
      case 'offset':
        this.p.undoneUntil = Date.now() + UNDO_HOURS * 3600_000;
        break;
      case 'scene':
        this.p.scene = u.prev;
        this.p.lights = { ...u.lights };
        break;
      case 'lights':
        this.p.lights = { ...u.prev };
        break;
      case 'shop':
        this.p.shopping = this.p.shopping.filter((x) => !u.ids.includes(x.id));
        break;
      case 'timer':
        this.p.timers = this.p.timers.filter((x) => x.id !== u.id);
        break;
      case 'event':
        this.p.events = this.p.events.filter((x) => x.id !== u.id);
        break;
      case 'device':
        this.p.devices = (this.p.devices ?? []).filter((x) => x.id !== u.id);
        break;
    }
    e.undone = true;
    return true;
  }

  private async confirm(yes: boolean): Promise<void> {
      const calls = this.pending;
      this.pending = [];
      if (!calls.length) return this.actions.resetConversation();
      const done: string[] = [];
      const fails: string[] = [];
      if (yes) this.setConv({ status: 'thinking' });
      const results: BetaToolResultBlockParam[] = [];
      for (const c of calls) {
        if (!yes) {
          results.push({ type: 'tool_result', tool_use_id: c.id, content: 'Familjen sa nej. Gör inte detta; fråga vad de vill ändra.' });
          continue;
        }
        const r = await this.run(c);
        if (r.entry) done.push(r.entry);
        results.push({ type: 'tool_result', tool_use_id: c.id, content: r.result, is_error: !r.ok });
        if (!r.ok) fails.push(r.result);
      }
      this.lastBatch = done;
      this.save();
      this.recompute();
      const steps = this.state.conversation.steps;
      // Lokala kommandon (utan Claude) har ingen historik att fortsätta.
      if (!this.history.length || !this.cfg.apiKey) {
        this.setConv(yes ? { status: fails.length ? 'error' : 'done', steps, reply: fails.join(' ') } : { status: 'idle', steps: [], reply: '' });
        return;
      }
      this.history.push({ role: 'user', content: results });
      this.setConv({ status: 'thinking', steps: yes ? steps : [] });
      void this.converse();
    }

  // ---- samtal ----------------------------------------------------------------
  private setConv(patch: Partial<HomeState['conversation']>): void {
    this.update((s) => ({ conversation: { ...s.conversation, ...patch } }));
  }

  /** Enkla kommandon som fungerar utan Claude (och utan internet). */
  private localIntent(text: string): ToolCall[] | string | null {
    const t = text.toLowerCase();
    const timer = t.match(/timer.*?(\d+(?:[.,]\d+)?)\s*(min|minuter|sek|sekunder)/) ?? t.match(/(\d+(?:[.,]\d+)?)\s*(min|minuter)\s*timer/);
    if (timer) {
      let min = parseFloat(timer[1].replace(',', '.'));
      if (timer[2].startsWith('sek')) min /= 60;
      const name = text.match(/(?:för|till)\s+([a-zåäö]+)/i)?.[1] ?? 'Timer';
      return [{ id: id(), name: 'starta_timer', input: { namn: name[0].toUpperCase() + name.slice(1), minuter: min } }];
    }
    const shop = text.match(/(?:köp|lägg (?:till|på)) (.+?)(?: på (?:inköps)?listan)?\.?$/i);
    if (shop) return [{ id: id(), name: 'lagg_till_inkop', input: { saker: shop[1].split(/,| och /).map((x) => x.trim()).filter(Boolean) } }];
    if (/elpris|kostar elen|elen kostar/.test(t)) {
      const p = this.today?.[new Date().getHours()];
      return p === undefined ? 'Jag har inte fått elpriset än.' : `Elen kostar ${krStr(p)}/kWh just nu (spot, exkl. moms och nätavgift). ${this.state.heat.text}`;
    }
    if (/varm|kall|grader|temperatur/.test(t)) {
      return `Ute är det ${this.state.outdoor === null ? 'okänt' : deg(this.state.outdoor)}. Inne räknar jag med ungefär ${this.state.homeHeat.main}, men det är beräknat: inga givare är anslutna än.`;
    }
    return null;
  }

  private async converse(): Promise<void> {
    const client = new ClaudeClient(this.cfg.apiKey, this.cfg.model);
    try {
      const { text, calls } = await client.step(this.context(new Date()), this.history);
      if (calls.length) {
        this.pending = calls;
        this.setConv({ status: 'asking', reply: text, steps: calls.map(describeCall) });
      } else {
        this.setConv({ status: 'done', reply: text || 'Okej.', steps: this.lastBatch.length ? this.state.conversation.steps : [] });
      }
    } catch (err) {
      this.setConv({ status: 'error', reply: friendlyError(err), steps: [] });
    }
  }

  // ---- larmövning --------------------------------------------------------------
  /** Fristående: visa larmvyn som en övning. */
  triggerDrill(): void {
    this.drill = true;
    this.update({
      alarm: 'pending',
      alarmEvent: {
        title: 'Övning: så här ser ett larm ut.',
        explanation:
          'Det här är en övning i fristående läge. När Home Assistant och sensorerna är anslutna visar jag här vad som hände, i vilken ordning, och varför jag inte startat sirenen än. Stäng av med er larmkod.',
        facts: [
          { t: hhmm(new Date()), text: 'Övningen startades från panelen.', warn: false },
          { t: '–', text: 'Inga sensorer är anslutna.', warn: true },
        ],
        countdown: 45,
      },
    });
  }

  // ---- åtgärder ---------------------------------------------------------------
  actions: Actions = {
    pickScene: (name) =>
      this.mut((p) => {
        if (p.scene === name) {
          p.scene = null;
          return;
        }
        this.applyScene(name, 'I panelen');
      }),
    toggleLight: (lid) =>
      this.mut((p) => {
        const on = (p.lights[lid] ?? 0) > 0;
        p.lights[lid] = on ? 0 : lid === 'hall' ? 30 : 70;
      }),
    allLightsOff: () =>
      this.mut((p) => {
        const prev = { ...p.lights };
        for (const k of Object.keys(p.lights)) p.lights[k] = 0;
        this.log('Alla lampor släcktes (simulerat).', 'I panelen', { kind: 'lights', prev });
      }),
    setRoomLevel: (key, level) => this.mut((p) => (p.lights[key] = level)),
    setRoomTarget: (key, target) =>
      this.mut((p) => {
        p.roomTargets = { ...(p.roomTargets ?? {}), [key]: target };
        const name = ROOMS.find((r) => r.key === key)?.name ?? key;
        this.log(`Önskad temperatur i ${name}: ${deg(target)}. Sparas och används när pumpen och givarna är anslutna.`, 'I panelen');
      }),
    toggleMedia: () => {},
    answerBrief: (yes) => {
      const proposal = this.p.brief.proposal;
      this.mut((p) => {
        p.brief = {
          ...p.brief,
          answered: yes ? 'ja' : 'nej',
          proposal: '',
          text: yes ? (proposal ? 'Bra, jag ordnar det.' : 'Bra.') : 'Okej, jag låter det vara.',
        };
        this.log(`Morgonbeskedets förslag: ${proposal || '–'}. Svar: ${yes ? 'ja' : 'nej'}.`, `${this.cfg.name}, i panelen`);
      });
      if (yes && proposal && this.cfg.apiKey) {
        // Ett ja här räknas som godkännande: kör förslaget direkt via verktygen.
        void (async () => {
          const history: BetaMessageParam[] = [{ role: 'user', content: `Familjen sa ja till ditt förslag: "${proposal}". Gör det nu med verktygen om det går, och svara sedan med en mening om vad som gjordes.` }];
          try {
            const client = new ClaudeClient(this.cfg.apiKey, this.cfg.model);
            for (let round = 0; round < 3; round++) {
              const { text, calls } = await client.step(this.context(new Date()), history);
              if (!calls.length) {
                this.mut((p) => (p.brief.text = text || 'Klart.'));
                return;
              }
              const results: BetaToolResultBlockParam[] = [];
              for (const c of calls) {
                const r = await this.run(c);
                results.push({ type: 'tool_result', tool_use_id: c.id, content: r.result, is_error: !r.ok });
              }
              this.save();
              history.push({ role: 'user', content: results });
            }
          } catch (err) {
            this.mut((p) => (p.brief.text = friendlyError(err)));
          }
        })();
      }
    },
    setHeatMode: (key) => {
      const prev = this.p.heatMode;
      if (prev === key) return;
      this.p.heatMode = getMode(key).key;
      this.log(`Värmeläget ändrades till ${getMode(key).label}.`, 'I panelen', { kind: 'heatMode', prev });
      this.recompute();
    },
    approvePlan: () => {
      this.p.approvedDay = ymd(new Date());
      this.p.undoneUntil = 0;
      this.log('Dagens värmeplan godkändes (skuggläge: pumpen ändras inte).', 'Familjen, i panelen', { kind: 'plan' });
      this.recompute();
    },
    undo: (eid) => {
      const e = this.p.journal.find((x) => x.id === eid);
      if (!e || !this.undoEntry(e)) return;
      const extra = e.undo?.kind === 'offset' ? ` Värmen går på vanlig inställning de närmaste ${UNDO_HOURS} timmarna.` : '';
      this.log(`Ångrat: ${e.text.replace(/\.$/, '')}.${extra}`, 'Familjen, i panelen');
      this.recompute();
    },
    togglePermission: (pid) => {
      this.p.permissions = this.p.permissions.map((x) => (x.id === pid ? { ...x, on: !x.on } : x));
      const x = this.p.permissions.find((q) => q.id === pid)!;
      this.log(`Behörighet ${x.on ? 'på' : 'av'}: ${x.name}.`, 'I panelen');
      this.recompute();
    },
    answerLesson: () => this.mut((p) => (p.lessonIndex = Math.min(p.lessonIndex + 1, LESSONS.length - 1))),
    toggleShop: (sid) => this.mut((p) => (p.shopping = p.shopping.map((i) => (i.id === sid ? { ...i, done: !i.done } : i)))),
    toggleTimer: (tid) =>
      this.mut((p) => {
        const t = p.timers.find((x) => x.id === tid);
        if (!t || t.done) return;
        if (t.paused) {
          t.endsAt = Date.now() + t.left;
          t.paused = false;
        } else {
          t.left = Math.max(0, t.endsAt - Date.now());
          t.paused = true;
        }
      }),
    setAlarm: async (mode: AlarmMode, code: string) => {
      // En övning utan vald kod går att avsluta ändå; annars krävs alltid koden.
      const drillWithoutCode = this.drill && mode === 'disarmed' && !this.cfg.alarmCodeHash;
      if (!drillWithoutCode && (!this.cfg.alarmCodeHash || !(await checkCode(code, this.cfg.alarmCodeHash)))) return false;
      this.drill = false;
      window.clearTimeout(this.alarmTimer);
      this.p.alarm = mode;
      const label = { disarmed: 'Larmet stängdes av', armed_night: 'Nattlarmet slogs på', armed_away: 'Bortalarmet slogs på' }[mode];
      this.log(`${label} (fristående, ingen siren ansluten).`, 'Med kod i panelen');
      this.save();
      this.update({ alarm: mode, alarmEvent: null });
      this.refreshState();
      return true;
    },
    alarmAction: (kind) => {
      if (kind === 'siren') {
        if (this.cfg.sound) siren(6);
        this.log('Sirenljudet spelades i panelen (ingen riktig siren ansluten).', 'I panelen');
        this.update((s) => ({ alarm: 'triggered', alarmEvent: s.alarmEvent ? { ...s.alarmEvent, countdown: 0 } : null }));
      } else {
        this.log('Att ringa de vuxna kräver Home Assistant och mobilappen.', 'I panelen');
      }
      this.save();
      this.refreshState();
    },
    fixCheck: (cid) => {
      if (cid === 'code') location.hash = '#/installningar';
    },
    ask: (text) => {
      const where = 'Panelen · fristående läge';
      this.lastBatch = [];
      this.setConv({ status: 'thinking', question: text, reply: '', steps: [], where });
      const local = this.localIntent(text);
      if (!this.cfg.apiKey) {
        if (Array.isArray(local)) {
          this.pending = local;
          this.history = [];
          this.setConv({ status: 'asking', steps: local.map(describeCall) });
        } else {
          this.setConv({
            status: 'done',
            reply: local ?? 'Utan API-nyckel kan jag bara enkla saker: ”timer 5 min”, ”köp mjölk och ägg”, ”vad kostar elen?”. Lägg in en nyckel under Inställningar så kan jag svara på allt.',
          });
        }
        return;
      }
      this.history.push({ role: 'user', content: text });
      void this.converse();
    },
    confirmConversation: (yes) => void this.confirm(yes),
    undoConversation: () => {
      for (const eid of this.lastBatch) {
        const e = this.p.journal.find((x) => x.id === eid);
        if (e && this.undoEntry(e)) this.log(`Ångrat: ${e.text.replace(/\.$/, '')}.`, 'I samtalet');
      }
      this.lastBatch = [];
      this.save();
      this.recompute();
      this.setConv({ status: 'done', steps: [], reply: 'Ångrat. Allt är som innan.' });
    },
    resetConversation: () => {
      this.history = [];
      this.pending = [];
      this.lastBatch = [];
      this.update({ conversation: emptyConversation('Panelen · fristående läge') });
    },
    addTimer: (name, seconds) =>
      this.mut(() => {
        const t = this.newTimer(name, seconds);
        this.log(/^\d+ min$/.test(name) ? `En timer på ${name} startade.` : `Timern ${t.name} startade (${Math.round(seconds / 60)} min).`, 'I panelen', { kind: 'timer', id: t.id });
      }),
    removeTimer: (tid) => this.mut((p) => (p.timers = p.timers.filter((t) => t.id !== tid))),
    addShop: (name) =>
      this.mut((p) => {
        const n = name.trim();
        if (n) p.shopping.push({ id: id(), name: n[0].toUpperCase() + n.slice(1), done: false });
      }),
    clearDoneShop: () => this.mut((p) => (p.shopping = p.shopping.filter((x) => !x.done))),
    addEvent: (date, time, title) =>
      this.mut((p) => {
        const e = { id: id(), date, time, title: title.trim() };
        if (!e.title) return;
        p.events.push(e);
        this.log(`”${e.title}” lades in i kalendern.`, 'I panelen', { kind: 'event', id: e.id });
      }),
    removeEvent: (eid) => this.mut((p) => (p.events = p.events.filter((e) => e.id !== eid))),
    refresh: () => {
      void this.fetchAll();
    },
    saveDevice: (input) => {
      const { id: existing, ...rest } = input;
      const name = rest.name.trim() || KINDS[rest.kind].label;
      const clean: Omit<Device, 'id'> = {
        ...rest,
        name: name[0].toUpperCase() + name.slice(1),
        stId: rest.via === 'smartthings' ? rest.stId || undefined : undefined,
        defaId: rest.via === 'defa' ? rest.defaId || undefined : undefined,
        shortcuts: rest.via === 'genvag' ? rest.shortcuts.filter((x) => x.label.trim() || x.name.trim()) : rest.shortcuts,
        serviceDays: Math.max(0, Math.round(Number(rest.serviceDays) || 0)),
      };
      let did = existing ?? '';
      this.mut((p) => {
        const list = (p.devices ??= []);
        const cur = existing ? list.find((d) => d.id === existing) : undefined;
        if (cur) {
          Object.assign(cur, clean);
          this.log(`${cur.name} ändrades i Hemmet.`, 'I panelen');
        } else {
          did = id();
          list.push({ id: did, ...clean });
          this.log(`${clean.name} lades till i Hemmet.`, 'I panelen', { kind: 'device', id: did });
        }
      });
      if (clean.via === 'smartthings' && clean.stId) void this.pollSmartThings();
      return did;
    },
    removeDevice: (did) =>
      this.mut((p) => {
        const d = (p.devices ?? []).find((x) => x.id === did);
        if (!d) return;
        p.devices = (p.devices ?? []).filter((x) => x.id !== did);
        if (d.stId) p.stIgnored = [...new Set([...(p.stIgnored ?? []), d.stId])];
        if (d.defaId) p.defaIgnored = [...new Set([...(p.defaIgnored ?? []), d.defaId])];
        if (p.running) delete p.running[did];
        this.log(`${d.name} togs bort från Hemmet.`, 'I panelen');
      }),
    deviceControl: (did, key) => this.control(did, key, 'I panelen'),
    markServiced: (did) =>
      this.mut((p) => {
        const d = (p.devices ?? []).find((x) => x.id === did);
        if (!d) return;
        d.lastService = ymd(new Date());
        this.log(`${d.name}: ${(d.serviceText || 'underhåll').toLowerCase()} gjort.`, 'I panelen');
      }),
    smartThingsDevices: async () => {
      const list = await this.st.devices();
      const mine = this.p.devices ?? [];
      return list
        .map((d) => {
          const label = d.label || d.name || d.deviceId;
          const kind = kindFromCapabilities(stCapabilities(d), label);
          return { id: d.deviceId, label, kind, kindLabel: KINDS[kind].label, linkedTo: mine.find((m) => m.stId === d.deviceId)?.name };
        })
        .sort((a, b) => a.label.localeCompare(b.label, 'sv'));
    },
    connectSmartThings: async (token) => {
      try {
        const r = await this.st.saveToken(token);
        this.log('SmartThings kopplades med en personlig token.', 'I panelen');
        await this.pollSmartThings(true);
        return `Klart. SmartThings har ${r.devices} enheter.`;
      } catch (err) {
        return '!' + (err instanceof SmartThingsError && err.status === 400 ? err.message : stFriendly(err));
      }
    },
    disconnectSmartThings: async () => {
      try {
        await this.st.disconnect();
      } catch {
        /* redan bortkopplat */
      }
      this.stStatus = {};
      this.log('SmartThings kopplades från.', 'I panelen');
      await this.pollSmartThings(true);
    },
    refreshSmartThings: () => void this.pollSmartThings(true),
    defaSendCode: async (phone) => {
      try {
        await this.defa.sendCode(phone);
        this.defaInfo.pending = true;
        this.refreshState();
        return 'DEFA skickar en sms-kod till numret.';
      } catch (err) {
        return '!' + (err as Error).message;
      }
    },
    defaLogin: async (code) => {
      try {
        const r = await this.defa.login(code);
        this.defaInfo = { ...this.defaInfo, configured: true, pending: false, error: '' };
        this.defaCheckedAt = 0;
        this.log('DEFA-laddaren kopplades till panelen.', 'I panelen');
        this.save();
        await this.pollDefa(true);
        return r.connectors === undefined ? 'Inloggat. Laddaren dyker upp i Hemmet om en stund.' : r.connectors ? `Klart. ${r.connectors === 1 ? 'Laddaren' : r.connectors + ' laddare'} finns nu i Hemmet.` : 'Inloggat, men DEFA visar ingen laddare på kontot.';
      } catch (err) {
        return '!' + (err as Error).message;
      }
    },
    defaLogout: async () => {
      try {
        await this.defa.logout();
      } catch {
        /* redan utloggat */
      }
      this.defaStatus = {};
      this.log('DEFA kopplades från.', 'I panelen');
      await this.pollDefa(true);
    },
    setupSmartThingsOAuth: async (manual) => {
      try {
        if (manual) await this.st.saveClient(manual.id, manual.secret);
        else await this.st.setupOAuth();
        this.log('SmartThings-appen för permanent inloggning är klar.', 'I panelen');
        this.save();
        return 'ok';
      } catch (err) {
        return '!' + (err instanceof SmartThingsError ? err.message : stFriendly(err));
      }
    },
    setAlarmCode: async (oldCode, newCode) => {
      if (!/^\d{4,8}$/.test(newCode)) return false;
      if (this.cfg.alarmCodeHash && !(await checkCode(oldCode, this.cfg.alarmCodeHash))) return false;
      saveSettings({ alarmCodeHash: await hashCode(newCode) });
      this.mut(() => this.log('Larmkoden ändrades.', 'I panelen'));
      return true;
    },
  };
}
