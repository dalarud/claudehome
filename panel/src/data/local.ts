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

import { DataSync, setAktivSync } from './sync';
import { narText, nastaPush, pushTitel, type Koppling, type KopplingId } from '../../netlify/lib/halsa';
import type { BetaContentBlock, BetaMessageParam, BetaToolResultBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import {
  buildPlan, changeText, codes as planCodes, DEFAULT_HOUSE, DEFAULT_ROOMS, DEFAULT_SETTINGS as PLAN_SETTINGS, describeRule,
  estimate, fmtNum, getMode, lowText, MODES, planAria, planText, type Estimate, type Plan,
} from '../heat/heatplan';
import * as kokMod from './kok';
import { timerNamn } from './recept';
import { bildSomJpeg, kokForClaude } from './kok';
import { ClaudeClient, describeCall, friendlyError, READ_ONLY, textOf, type ToolCall } from './claude';
import {
  brandOf, commandFromKey, kiaCommand, readKia, type KiaVehicle, cycleMeter, DEFAULT_ROOM, defaCommand, findDevice, importable, kindFromCapabilities, KINDS, readDefa, readSmartThings,
  seedDevices, suggestShortcuts, serviceLeft, serviceLine, shortcutUrl, stCapabilities, VIA_LABEL, type DefaConnector, type Device, type DeviceReading,
  type StStatus,
} from './devices';
import { DefaClient, DefaError } from './defa';
import { KiaClient, KiaError } from './kia';
import { ResaClient } from './resa';
import { kvarNu, PsClient, psMin, type PsChild } from './ps';
import { dagsForVeckan, veckoFakta, veckoNyckel } from './vecka';
import { HemClient, HemError, whenText, type HemServer } from './hem';
import { ageText, distanceM, PERSON_COLORS, PlatsClient, PlatsError, whereIs, type PlatsPerson, type Where } from './plats';
import { deg } from './format';
import type {
  ActiveTrip,
  Actions, AlarmMode, AlarmState, CalEvent, DeviceView, HeatPlan, HomeState, JournalEntry, Machine, MusicInfo, Permission, Room, ShopItem, Usage,
  DefaInfo, SmartThingsInfo, SourceStatus, KiaInfo, PersonView, Planering, LakemedelVy,
} from './model';
import { genitiv, hamtatUt, hkKop, hkStatus, kortDatum, lmPaminnelse, lmStatus, lmUppgift, tolkaLmBild, type Hogkostnad, type Lakemedel, type LmBild } from './lakemedel';
import { byggDagar, enkelPlan, komIhag, komIhagText, medHandelser, medKopplingar, namnITitel, namnKandidater, type VemKalla, spann, utanUtlandskaHelgdagar, planFakta, planNyckel, type Plan as FamiljePlan, type PlanDag, type PlanEvent, type PlanSvar } from './planering';

/** En person i planeringen: i familjen, eller ett namn i kalendern som inte är tillagt (`ny`). */
type Folk = { id: string; name: string; color: string; ny?: boolean };
import { diag } from './diag';

/** Versionen av Claudes planeringsuppgift. Höjs när den ändras, så att gamla planer görs om. */
const PLAN_V = 5;
import { SmartThingsClient, SmartThingsError, stFriendly } from './smartthings';
import { checkCode, hashCode, BRIEF_MODEL, isNightAt, loadSettings, onSettings, saveSettings, type LocalSettings } from './settings';
import { describePlan, type HomePlan } from './beskriv';
import { addFloor, addRoom, adoptLayout, floorList, getLayout, onLayout, renameRoom as renameRoomLayout, type Layout } from './layout';
import { RadioPlayer, STATIONS } from './radio';
import { SpotifyClient, SpotifyError, type SpotifyPlaylist } from './spotify';
import { PanelSpotify, PANEL_PLAYER_NAME, isIos } from './spotify-player';
import { LarmClient, LarmError, type LarmEvent } from './larm';
import { getLapp, lappFor, playLapp, setLapp } from './rostlapp';
import { wakeTone, chime, notify, siren } from './sound';
import { svtSok, svtTabla, sokText, tablaText } from './svtplay';
import { fetchSpotPrices, fetchWeather, pruneCache, staleWeather, weatherWord, ymd, type Weather } from './sources';
import { Backend, emptyConversation } from './store';
import { dagensRad, prisFakta, prisRader, prisetStammer, spotAt, cheapestWindow, windowText, totalOre, type Tariff } from './fakta';
import { handelser, type HandelseLage } from './handelser';
import { vanor, VANE_KINDS } from './vanor';
import {
  CLAUDE_GOR_INTE, DEFAULT_REGLER, describeRutin, FASTA_REGLER, forslag as findForslag, mallar as findMallar, rutinDelar, rutinFromInput,
  tidsNyckel, villkorOk, type Atgard, type EnhetLage, type Forslag, type Regler, type Rutin, type RutinUtkast,
} from './rutiner';

const STORE = 'claude-home-local';
/** Höj när morgonbeskedet skrivs på ett nytt sätt, så att dagens skrivs om. */
const TV_NOTE =
  'LG 50UA73006LA (webOS). Så kopplas den: 1) Lägg till tv:n i appen Hem på iPaden (i tv:ns inställningar för AirPlay och HomeKit visas en kod att skanna). 2) Gör två kortkommandon i Genvägar med åtgärden Styr hem: "Spelrums-tv – Slå på" och "Spelrums-tv – Stäng av". Med Home Assistant blir den en riktig enhet med volym, ingång och läge.';

/** Nyckel för att känna igen samma kalenderhändelse med olika ordalydelse. */
export function calKey(title: string, time: string): string {
  const ord = title.toLowerCase().replace(/[^a-zåäö0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !['söndagen', 'söndag', 'i', 'dagen', 'dag'].includes(w));
  return `${time}|${ord.join(' ')}`;
}

/**
 * Går posten att ångra? Speltiden gäller bara samma dag: att ångra gårdagens ändring
 * skulle sätta dagens gräns till det som gällde i går.
 */
export function canUndo(e: { at: number; undo?: { kind: string }; undone?: boolean }, today: string): boolean {
  if (!e.undo || e.undone) return false;
  if (e.undo.kind === 'ps' && ymd(new Date(e.at)) !== today) return false;
  return true;
}

const BRIEF_V = 2;
const UNDO_HOURS = 3;

/** Knappen som tar tillbaka en annan, för Ångra på det rutiner gör. */
const OPPOSITE: Record<string, string> = {
  'defa:start': 'defa:stop',
  'defa:stop': 'defa:start',
  'defa:eco:on': 'defa:eco:off',
  'defa:eco:off': 'defa:eco:on',
  'switch.on': 'switch.off',
  'switch.off': 'switch.on',
  'mediaPlayback.play': 'mediaPlayback.pause',
  'mediaPlayback.pause': 'mediaPlayback.play',
};

type Undo =
  | { kind: 'heatMode'; prev: string }
  | { kind: 'plan' }
  | { kind: 'offset' }
  | { kind: 'scene'; prev: string | null; lights: Record<string, number> }
  | { kind: 'lights'; prev: Record<string, number> }
  | { kind: 'shop'; ids: string[] }
  | { kind: 'timer'; id: string }
  | { kind: 'event'; id: string }
  /** Ta bort eller ändra: lägg tillbaka de gamla, ta bort de nya. */
  | { kind: 'eventAter'; events: StoredEvent[]; bort: string[] }
  | { kind: 'visa'; nyckel: string }
  | { kind: 'tabortTel'; date: string; time: string; title: string }
  /** Läkemedelskollen som den var före ändringen. */
  | { kind: 'lm'; lakemedel: Lakemedel[]; hogkostnad: Hogkostnad[] }
  | { kind: 'device'; id: string }
  | { kind: 'rutin'; id: string }
  | { kind: 'knapp'; deviceId: string; key: string }
  | { kind: 'ps'; memberId: string; accountId: string; satt: number | null };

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
  /** Sluttid och plats, om de är kända (t.ex. från ett skolbrev). */
  end?: string;
  plats?: string;
  /** Vilka i familjen den gäller (personernas id). Tom: hela familjen. */
  vem?: string[];
  /** Kom ihåg, t.ex. "ta med lussebulle" från ett skolbrev. */
  notering?: string;
  /** Flera dagar i rad (t.ex. semester): samma id på alla dagarna, som tas bort tillsammans. */
  serie?: string;
  /** Serien är samma tid varje vecka. */
  upprepa?: 'vecka';
}

/** Spotify ser bara högtalare som nyligen använts. Så väcker man en. */
const SPOTIFY_TIZEN = '3201606009684';
/** Appar på Samsung-tv:n (Tizen). SVT Plays id kommer från vår egen tv (SmartThings visar det när appen är öppen). */
const TV_APPAR: Record<string, { id: string; namn: string }> = {
  svtplay: { id: '5exPmCT0nz.svtplay', namn: 'SVT Play' },
  spotify: { id: SPOTIFY_TIZEN, namn: 'Spotify' },
  netflix: { id: '3201907018807', namn: 'Netflix' },
  youtube: { id: '111299001912', namn: 'YouTube' },
  disney: { id: '3201901017640', namn: 'Disney+' },
  prime: { id: '3201910019365', namn: 'Prime Video' },
  appletv: { id: '3201807016597', namn: 'Apple TV' },
};

export const WAKE_HINT = 'Högtalaren sover för Spotify. Väck den en gång: säg ”Hey Google, spela Spotify” till den, eller välj den i Spotify-appen under Enheter. Sedan går den att styra härifrån.';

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
  /** Inköpslistan som den senast stämde med servern, och dess id:n. */
  shopSynced?: string;
  shopKnown?: string[];
  /** Panelens händelser som de senast skickades till servern (telefonernas prenumeration). */
  eventsSynced?: string;
  /** Spotify-högtalare som setts, så att de syns även när de sover. */
  musicSeen?: { id: string; name: string; type: string; at: number }[];
  events: StoredEvent[];
  timers: StoredTimer[];
  lights: Record<string, number>;
  scene: string | null;
  alarm: AlarmMode;
  brief: { day: string; v?: number; text: string; proposal: string; answered: '' | 'ja' | 'nej' };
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
  /** Kia-bilar som tagits bort ur Hemmet. */
  kiaIgnored?: string[];
  /** PlayStation togs bort från Hemmet: lägg inte in den igen. */
  psIgnored?: boolean;
  /** LG-tv:n i spelrummet har lagts in (en gång; borttagen stannar borta). */
  spelTv?: boolean;
  /** Senast kända hemma/borta per person, för att märka när någon kommer eller går. */
  whereWas?: Record<string, Where>;
  /** Claude får se avstånd hemifrån (annars bara hemma/borta). */
  claudeSeesPlaces?: boolean;
  // Claude-hubben
  rutiner?: Rutin[];
  regler?: Regler;
  /** Förslag-id → visa inte igen före (ms). */
  forslagSvar?: Record<string, number>;
  /** När tvätt, tork och disk startats (för vanor), senaste 60 dagarna. */
  starts?: { enhet: string; t: number }[];
  /** Händelser som redan sagts i dag (visas via notice). */
  noticeSaid?: { day: string; ids: string[] };
  /** Rutin-id → senaste tillfälle som körts (se tidsNyckel). */
  rutinFired?: Record<string, string>;
  /** Väntande körningar ("30 min efter att tvätten blev klar"). */
  rutinQueue?: { id: string; at: number; reason: string }[];
  /** Resor vars hemkomst redan är utförd (id:startad). */
  hemkomstGjord?: string[];
  /** Senaste PlayStation-ändringen som skrivits i Dagboken. */
  psLoggAt?: number;
  /** Kopplingsvarningar som redan sagts på Hem och i Dagboken (se nastaPush). */
  halsaSagt?: string[];
  notice?: { text: string; at: number; who: string } | null;
  /** Veckans sammanfattning som redan gjorts (ISO-vecka) och den senaste texten. */
  veckaSagd?: string;
  vecka?: { nyckel: string; text: string; at: number };
  /** Familjeplaneringen som Claude (eller panelen) senast gjorde, och för vilken kalender. */
  /** v: vilken version av Claudes uppgift planen gjordes med (2: med ledig tid). */
  planering?: { nyckel: string; at: number; plan: FamiljePlan; av: 'claude' | 'panel'; v?: number };
  /** Vem telefonernas händelser gäller, när någon valt i panelen (datum + titel + tid → personer). */
  vemTelefon?: Record<string, string[]>;
  /** Telefonens händelser som dolts på panelen (datum + titel + tid → när). */
  dolda?: Record<string, number>;
  /** Kom ihåg som notis till telefonerna 19.30, och kvällen det senast gjordes. */
  komIhagNotis?: boolean;
  komIhagSkickad?: string;
  /** Läkemedelskollen: läkemedlen, högkostnadsskydden, notis på/av och vilka påminnelser som skickats. */
  lakemedel?: Lakemedel[];
  hogkostnad?: Hogkostnad[];
  lmNotis?: boolean;
  lmSkickat?: string[];
  /** Delade saker som Claude redan läst av för Läkemedelskollen. */
  lmLasta?: string[];
  /** Det Claude läst av själv, att granska. */
  lmForslag?: { bild: LmBild; titel: string; at: number };
  lmFel?: { text: string; at: number };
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

const PERMISSIONS: Permission[] = [
  { id: 'p0', name: 'Köra maskiner när elen är billig', on: true },
  { id: 'p1', name: 'Ladda varmvatten nattetid', on: true },
  { id: 'p2', name: 'Ändra värmen', on: false },
  { id: 'p3', name: 'Påminn om källarfläkten när elen är billig', on: false },
];

const id = () => Math.random().toString(36).slice(2, 10);
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const pad = (n: number) => String(n).padStart(2, '0');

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

/** Förbrukningen kräver pumpens mätare, alltså Home Assistant. */
const STANDALONE_USAGE: Usage = {
  learning: true,
  days: 0,
  text: 'Förbrukningen mäts när pumpen är inkopplad i Home Assistant. Efter en vecka kommer förslag på hur ni kan sänka den, inte bara flytta den.',
  suggestions: [],
  weekKwh: null,
  weekKr: null,
  trendPct: null,
  hwProfile: [],
  done: [],
};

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
  private sync: DataSync;
  /** Kopplingarnas hälsa från servern (/halsa). */
  private halsa: Koppling[] = [];
  private halsaPolledAt = 0;
  private unsubLayout?: () => void;
  private lastHour = -1;
  private lastMinute = -1;
  private history: BetaMessageParam[] = [];
  private pending: ToolCall[] = [];
  /** Svar från läsverktyg i samma tur som väntande ja/nej-frågor. */
  private autoResults: BetaToolResultBlockParam[] = [];
  /** När samtalet senast användes, och vilken timme. Äldre samtal börjar om. */
  private historyAt = 0;
  private historyHour = -1;
  private lastBatch: string[] = [];
  private briefBusy = false;
  /** Sammanfattning som följer med in i ett nytt samtal när det gamla blev långt. */
  private carry = '';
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
  private spotify: SpotifyClient;
  private radio!: RadioPlayer;
  private panelSpotify!: PanelSpotify;
  private music: MusicInfo = { available: true, configured: false, connected: false, user: '', redirect: '', error: '', now: null, devices: [] };
  private musicPolledAt = 0;
  private musicCheckedAt = 0;
  private devicesAt = 0;
  private musicBusy = false;
  private kia: KiaClient;
  private resa: ResaClient;
  /** Trafikverket (väglag och händelser för resor), nyckeln på servern. */
  private tvInfo = { configured: false, error: '', available: true };
  /** Claude-nyckeln på servern (för telefonernas reseplanering). */
  private claudeSrv = { configured: false, model: '', available: true };
  private kiaInfo: KiaInfo = { configured: false, email: null, error: '', available: true, vehicles: 0 };
  private kiaStatus: Record<string, KiaVehicle> = {};
  private kiaPolledAt = 0;
  private kiaBusy = false;
  private kiaAgain = false;
  private plats: PlatsClient;
  private people: PlatsPerson[] = [];
  private platsInfo = { available: true, error: '' };
  private platsPolledAt = 0;
  private trips: ActiveTrip[] = [];
  private tripsPolledAt = 0;
  private psPolledAt = 0;
  /** Barnen i PS Family (från panelens server), för spelkonsolen i Hemmet. */
  private psKids: PsChild[] | null = null;
  /** När psKids hämtades (för kvarNu). */
  private psHamtad = 0;
  /** Barn (memberId) som hade slut på speltid vid förra sekunden. */
  private psSlut = new Map<string, boolean>();
  /** En stor knapp på panelen för något som bara kan köras med ett tryck (kortkommandon). */
  private tryck: NonNullable<HomeState['tryck']> & { deviceId: string; key: string; who: string } | null = null;
  private psInfo = { configured: false, expired: false, available: false, error: '' };
  private ps = new PsClient((u, i) => this.fetcher(u, i));
  private hemvalSent = '';
  private platsBusy = false;
  /** Närvarogivare i SmartThings (telefoner): id → namn, och om de är hemma. */
  private stPresence: { id: string; label: string }[] = [];
  /** Samsung-tv som SmartThings kan starta appar på (Spotify-appen på tv:n gör den till en Spotify-högtalare). */
  private stTvs: { id: string; label: string }[] = [];
  private presence: Record<string, boolean> = {};
  // Larmet: servern som iPad och telefoner delar, kameravakten och fördröjningarna.
  private larm: LarmClient;
  private larmInfo = { available: true, error: '', phones: [] as string[], events: [] as LarmEvent[], codeSet: false, owners: [] as (string | null)[] };
  // Telefonerna som brygga (kalender, inköpslista) och väckarklockan.
  private hem: HemClient;
  private hemInfo = { available: true, error: '' };
  private hemData: HemServer | null = null;
  private hemPolledAt = 0;
  private hemBusy = false;
  private shopTimer = 0;
  private eventsTimer = 0;
  /** Väckningar panelen redan påmint servern om, och bilar som redan förvärmts. */
  private vackPoked = new Set<string>();
  private preheated = new Set<string>();
  private lastBeep = 0;
  private larmPolledAt = 0;
  private larmBusy = false;
  /** När panelen själv senast ändrade larmläget (ms), så att äldre serverläge inte skriver över. */
  private alarmChangedAt = 0;
  private armingUntil = 0;
  private alarmSince = Date.now();
  private camStatus = { text: 'Kameran är av', ok: false };
  /** Ett riktigt larm (från kameran) pågår, inte en övning. */
  private realAlarm = false;

  constructor(private fetcher: typeof fetch = (...a) => fetch(...a)) {
    super();
    this.radio = new RadioPlayer(() => this.refreshState(), fetcher);
    this.panelSpotify = new PanelSpotify(() => this.refreshState(), fetcher);
    this.st = new SmartThingsClient(fetcher);
    this.kia = new KiaClient(fetcher);
    this.resa = new ResaClient(fetcher);
    this.plats = new PlatsClient(fetcher);
    this.larm = new LarmClient(fetcher);
    this.hem = new HemClient(fetcher);
    this.defa = new DefaClient(fetcher);
    this.spotify = new SpotifyClient(fetcher);
    const now = new Date();
    this.p = this.load(now);
    this.state = this.compose(now);
    this.sync = new DataSync(
      {
        read: () => ({ ...this.p, _layout: getLayout() }),
        adopt: (v) => this.adoptServer(v),
        name: () => (typeof location !== 'undefined' && /mobil/.test(location.hash) ? 'En telefon' : 'Väggpanelen'),
      },
      fetcher,
    );
  }

  // ---- lagring ---------------------------------------------------------
  private load(now: Date): Persisted {
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) {
        const p = JSON.parse(raw) as Persisted;
        if (p.v === 1) {
          const merged = { ...fresh(now), ...p };
          // Reglaget "Slå på elelementet" styrde ingenting och stred mot regeln att fläkten aldrig
          // slås på automatiskt. Nu är det en påminnelse, avstängd tills någon slår på den.
          merged.permissions = merged.permissions.map((x) => (x.id === 'p3' && x.name !== PERMISSIONS[3].name ? { ...x, name: PERMISSIONS[3].name, on: false } : x));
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
    this.sync?.changed();
    this.queueShop();
    this.queueEvents();
  }

  /** Serverns läge (från en annan skärm eller en återställd kopia) läggs in här. */
  private adoptServer(values: Record<string, unknown>): void {
    const p = this.p as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(values)) {
      if (k === '_layout') {
        if (v && typeof v === 'object') adoptLayout(v as Layout);
      } else if (v === undefined) delete p[k];
      else p[k] = v;
    }
    // Nycklar som måste finnas (en tom eller äldre server saknar dem).
    const base = fresh(new Date()) as unknown as Record<string, unknown>;
    for (const k of Object.keys(base)) if (p[k] === undefined) p[k] = base[k];
    try {
      localStorage.setItem(STORE, JSON.stringify(this.p));
    } catch {
      /* fullt */
    }
    this.refreshState();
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
    // Köket: Claude gör recept från telefonen enklare att följa (billig modell, ett anrop per recept).
    // Brev, skärmdumpar och texter: Claude föreslår kalenderhändelser, instruktioner eller platser.
    const kurator = () => {
      kokMod.kokSattKurator(this.cfg.apiKey ? (kalla) => new ClaudeClient(this.cfg.apiKey, BRIEF_MODEL).recept(kalla) : null);
      kokMod.kokSattTolkare(this.cfg.apiKey ? (kalla, avsikt) => new ClaudeClient(this.cfg.apiKey, BRIEF_MODEL).tolka(kalla, new Date(), avsikt) : null);
    };
    kurator();
    this.unsubSettings = onSettings((c) => {
      const keyChanged = c.apiKey !== this.cfg.apiKey;
      this.cfg = c;
      if (keyChanged) kurator();
      this.recompute();
      if (keyChanged && c.apiKey && !this.p.brief.answered) {
        this.p.brief.day = '';
        void this.ensureBrief();
      }
    });
    this.secTimer = window.setInterval(() => this.everySecond(), 1000);
    document.addEventListener('visibilitychange', this.onVisible);
    // Läget delas med servern: väggpanelen och telefonerna ser samma Dagbok, enheter och rum.
    setAktivSync(this.sync);
    this.unsubLayout = onLayout(() => this.sync.changed());
    void this.sync.start();
    // Speltiden ändrad någonstans på panelen: in i Dagboken direkt.
    window.addEventListener?.('ch-ps', () => {
      void this.pollPs();
      void this.pollHalsa();
    });
    await this.fetchAll();
    this.ensureSpelTv();
    this.refreshState();
    void this.ensureBrief();
    void this.pollSmartThings(true);
    void this.pollDefa(true);
    void this.pollKia(true);
    void this.pollResa();
    void this.pollClaudeServer();
    void this.pollPlats();
    void this.pollLarm();
    void this.pollHem();
    void this.pollMusic(true);
  }

  stop(): void {
    window.clearInterval(this.secTimer);
    window.clearTimeout(this.alarmTimer);
    document.removeEventListener('visibilitychange', this.onVisible);
    this.unsubSettings?.();
    this.unsubLayout?.();
    this.sync.stop();
    setAktivSync(null);
  }

  private onVisible = () => {
    if (document.visibilityState === 'visible') {
      void this.fetchAll();
      void this.sync.pull();
    } else void this.sync.flush();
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

    // Läkemedelskollen: en notis på morgonen när något ska hämtas ut eller förnyas (en gång per läkemedel och steg).
    if (this.p.lmNotis && now.getHours() >= 8 && now.getHours() < 21 && now.getTime() - this.lmKollad > 60_000) {
      this.lmKollad = now.getTime();
      void this.skickaLm(now);
    }

    // Delat från apoteket eller 1177: Claude läser av det själv, familjen granskar i Läkemedel.
    if (this.cfg.apiKey && !this.lmLaser && now.getTime() - this.lmSpanat > 10_000) {
      this.lmSpanat = now.getTime();
      void this.lasDelatLm(now.getTime());
    }

    // Kom ihåg till i morgon: en notis till telefonerna 19.30, en gång per kväll (om det är påslaget).
    if (this.p.komIhagNotis && this.p.komIhagSkickad !== ymd(now) && now.getHours() * 60 + now.getMinutes() >= 19 * 60 + 30) void this.skickaKomIhag(now);

    // SmartThings: var 30:e sekund när något går, annars varje minut.
    const anyRunning = Object.values(this.p.running ?? {}).some(Boolean);
    if (now.getTime() - this.stPolledAt > (anyRunning ? 30_000 : 60_000) && (typeof document === 'undefined' || document.visibilityState !== 'hidden'))
      void this.pollSmartThings();
    const charging = Object.values(this.defaStatus).some((c) => c.chargingState === 'Charging');
    if (now.getTime() - this.defaPolledAt > (charging ? 20_000 : 60_000) && (typeof document === 'undefined' || document.visibilityState !== 'hidden'))
      void this.pollDefa();
    if (this.music.connected && now.getTime() - this.musicPolledAt > (this.music.now?.playing ? 8_000 : 20_000) && (typeof document === 'undefined' || document.visibilityState !== 'hidden'))
      void this.pollMusic();
    if (now.getTime() - this.kiaPolledAt > 5 * 60_000 && (typeof document === 'undefined' || document.visibilityState !== 'hidden')) void this.pollKia();
    if (now.getTime() - this.platsPolledAt > 60_000 && (typeof document === 'undefined' || document.visibilityState !== 'hidden')) void this.pollPlats();
    // Pågående resor: även när skärmen vilar, så att hemkomsten blir av.
    if (now.getTime() - this.tripsPolledAt > (this.trips.length ? 20_000 : 60_000)) void this.pollTrips();
    if (now.getTime() - this.psPolledAt > 60_000) void this.pollPs();
    this.speltidTick(now);
    if (now.getTime() - this.halsaPolledAt > 10 * 60_000) void this.pollHalsa();
    // Larmet: tätt när det är larmat, så att telefonens beslut syns direkt.
    const armed = this.p.alarm !== 'disarmed' || this.state.alarm === 'pending' || this.state.alarm === 'triggered';
    if (now.getTime() - this.larmPolledAt > (armed ? 5_000 : 30_000)) void this.pollLarm();
    this.vackTick(now.getTime());
    if (this.armingUntil && now.getTime() >= this.armingUntil) {
      this.armingUntil = 0;
      this.log('Bortalarmet är på. Kameran vakar.', 'Larmet');
      this.save();
      this.refreshState();
    }
    // Ingen stängde av inom inpasseringstiden: larma.
    if (this.realAlarm && this.state.alarm === 'pending' && this.state.alarmEvent?.countdown === 0) void this.escalate('ingen stängde av med kod');

    if (now.getMinutes() !== this.lastMinute) {
      this.lastMinute = now.getMinutes();
      void this.rutinTick(now);
      if (now.getMinutes() % 5 === 0) void this.noticeTick(now);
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
    const tariff = this.tariff();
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
        usage: STANDALONE_USAGE,
      };
    }
    const tomorrowNote = this.tomorrow
      ? `Morgondagens priser är hämtade: ${Math.round(Math.min(...this.tomorrow))}–${Math.round(Math.max(...this.tomorrow))} öre/kWh.`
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
      usage: STANDALONE_USAGE,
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
    const priceNow = spotAt(this.today, now.getHours()) ?? undefined;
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
    const alarm: AlarmState = this.state?.alarm === 'pending' || this.state?.alarm === 'triggered' ? this.state.alarm : this.armingUntil ? 'arming' : this.p.alarm;
    const night = isNightAt(now, this.cfg.nightFrom, this.cfg.nightTo);
    const watching = this.p.alarm === 'armed_away' || (this.p.alarm === 'armed_night' && this.cfg.nightCamera);
    const issues = [
      ...(!this.cfg.apiKey ? [{ id: 'key', text: 'Claude har ingen API-nyckel än', action: 'Inställningar' }] : []),
      ...(!codeSet ? [{ id: 'code', text: 'Ingen larmkod vald', action: 'Inställningar' }] : []),
      ...(this.priceError ? [{ id: 'price', text: `Elpriset: ${this.priceError.toLowerCase()}`, action: 'Försök igen' }] : []),
      ...this.deviceIssues(devices),
      ...this.halsa.filter((k) => k.lage !== 'ok').map((k) => ({ id: `halsa-${k.id}`, text: k.text.split('. ')[0], action: 'Kopplingar' })),
    ];
    return {
      vakt: {
        camera: this.cfg.camera && watching && alarm !== 'triggered',
        watching: this.cfg.camera && watching && !this.armingUntil && alarm !== 'triggered',
        sens: this.cfg.cameraSens,
        status: this.cfg.camera ? (watching ? (this.armingUntil && this.camStatus.ok ? 'Kameran startar vakten efter utpasseringen' : this.camStatus.text) : 'Kameran vakar när det är larmat') : 'Kameran används inte',
        ok: this.camStatus.ok,
        available: this.larmInfo.available,
        error: this.larmInfo.error,
        phones: this.larmInfo.phones,
        events: this.larmInfo.events,
        exitLeft: this.armingUntil ? Math.max(0, Math.ceil((this.armingUntil - now.getTime()) / 1000)) : null,
        since: this.alarmSince,
      },
      rest: { afterMin: this.cfg.restAfterMin, face: this.cfg.restFace ?? 'modular', night, nightFrom: this.cfg.nightFrom, nightTo: this.cfg.nightTo },
      demo: false,
      source: 'local',
      sources,
      connected: true,
      error: null,
      name: this.cfg.name,
      now,
      outdoor,
      weather: this.weather
        ? (() => {
            const h = now.getHours();
            const rest = this.weather.hourly.slice(h, 24).filter((x) => typeof x === 'number');
            return {
              word: weatherWord(this.weather.code),
              code: this.weather.code,
              min: rest.length ? Math.round(Math.min(...rest)) : null,
              max: rest.length ? Math.round(Math.max(...rest)) : null,
              // De närmaste timmarna, var tredje timme (som Väder-widgeten).
              hours: [1, 3, 5, 7, 9, 11]
                .map((d) => ({ h: (h + d) % 24, t: this.weather!.hourly[h + d], code: this.weather!.codes?.[h + d] ?? null }))
                .filter((x) => typeof x.t === 'number'),
            };
          })()
        : undefined,
      alarm,
      alarmEvent: this.state?.alarmEvent ?? null,
      brief: this.p.brief.day === ymd(now)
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
          { name: 'Elpriset nu', value: priceNow === undefined ? '–' : `${priceNow} öre`, warm: (priceNow ?? 0) >= 200 },
        ],
      },
      nowItems: this.nowItems(now),
      rooms,
      machines: this.machines(now, devices, cheap),
      devices,
      smartthings: { ...this.stInfo },
      defa: { ...this.defaInfo, connectors: Object.keys(this.defaStatus).length },
      music: {
        ...this.music,
        sleeping: this.sleepingSpeakers(),
        tvs: this.wakeableTvs(),
        panel: { state: this.panelSpotify.state, error: this.panelSpotify.error, deviceId: this.panelSpotify.deviceId, buttonsVolume: isIos() },
      },
      radio: this.radio.state,
      security: {
        checks: codeSet
          ? [{ id: 'sens', text: 'Dörrar, fönster och rök ansluts via Home Assistant', ok: true }]
          : [{ id: 'code', text: 'Välj en larmkod innan larmet kan användas', ok: false, action: 'Inställningar' }],
        groups: [
          { label: 'Larmet', value: codeSet ? 'Kräver kod. Kameran på panelen vakar, telefonerna får notis' : 'Ingen kod vald', warn: !codeSet },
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
      lesson: this.lessonNu(now),
      permissions: this.p.permissions,
      health: {
        title: issues.length === 0 ? 'Allt fungerar i fristående läge.' : issues.length === 1 ? 'En sak behöver dig.' : `${issues.length} saker behöver dig.`,
        issues,
      },
      categories: sources.map((x) => ({ name: x.name, state: x.state })),
      conversation: this.state?.conversation ?? emptyConversation('Panelen'),
      claude: this.claudeHub(now),
      tryck: this.tryck ? { id: this.tryck.id, text: this.tryck.text, label: this.tryck.label, href: this.tryck.href, t: this.tryck.t } : null,
      kia: this.kiaInfo,
      resor: this.trips,
      claudeServer: this.claudeSrv,
      people: this.peopleViews(now),
      planering: this.planeringVy(now),
      lakemedel: this.lakemedelVy(now),
      vack: this.vackInfo(),
      genvagar: this.hemData?.filer,
      plats: { ...this.platsInfo, home: this.home(), claudeSees: !!this.p.claudeSeesPlaces },
    };
  }

  private sourceStatus(now: Date): SourceStatus[] {
    const model = this.cfg.model.replace('claude-', '').replace(/-(\d)-(\d)$/, ' $1.$2');
    const ids: Record<string, KopplingId> = { SmartThings: 'st', 'DEFA-laddaren': 'defa', 'Musik (Spotify)': 'spotify', 'Bilen (Kia)': 'kia', Trafikverket: 'resa', PlayStation: 'ps' };
    // compose körs en gång i konstruktorn innan synken finns.
    const sync = this.sync?.status ?? { lage: 'startar' };
    const lista: SourceStatus[] = [
      { name: `Elpris ${this.cfg.priceArea}`, ok: !!this.today, state: this.today ? `Hämtat ${hhmm(new Date(this.priceAt || now))} · elprisetjustnu.se` : this.priceError || 'Hämtar …' },
      { name: 'Väder', ok: !!this.weather, state: this.weather ? `${this.cfg.place} · ${deg(this.weather.now ?? 0)}, ${weatherWord(this.weather.code)}` : this.weatherError || 'Hämtar …' },
      { name: 'Claude', ok: !!this.cfg.apiKey, state: this.cfg.apiKey ? `${model[0].toUpperCase()}${model.slice(1)} · egen nyckel` : 'Ingen API-nyckel' },
      { name: 'Värmeplanen', ok: !!this.plan, state: this.plan ? `Skuggläge · ${getMode(this.p.heatMode).label}` : 'Väntar på priser' },
      { name: 'Värmepumpen', ok: false, state: 'Inte ansluten · egen kurva 37/22' },
      { name: 'SmartThings', ok: this.stInfo.configured && !this.stInfo.error, state: this.stState() },
      { name: 'DEFA-laddaren', ok: this.defaInfo.configured && !this.defaInfo.error, state: this.defaState() },
      { name: 'Musik (Spotify)', ok: this.music.connected && !this.music.error, state: !this.music.available ? 'Bara på den publicerade panelen' : !this.music.configured ? 'Inte kopplat' : !this.music.connected ? 'Inte inloggat' : this.music.error || `Inloggat${this.music.user ? ' som ' + this.music.user : ''}` },
      { name: 'Bilen (Kia)', ok: this.kiaInfo.configured && !this.kiaInfo.error, state: !this.kiaInfo.available ? 'Bara på den publicerade panelen' : !this.kiaInfo.configured ? 'Inte inloggat' : this.kiaInfo.error || `${this.kiaInfo.vehicles === 1 ? 'En bil' : this.kiaInfo.vehicles + ' bilar'} · ${this.kiaInfo.email ?? ''}` },
      { name: 'Trafikverket', ok: this.tvInfo.configured && !this.tvInfo.error, state: !this.tvInfo.available ? 'Bara på den publicerade panelen' : !this.tvInfo.configured ? 'Väglag och händelser för resor' : this.tvInfo.error || 'Väglag, olyckor och vägarbeten för resor' },
      { name: 'Telefonerna', ok: !this.platsInfo.error, state: !this.platsInfo.available ? 'Bara på den publicerade panelen' : this.platsInfo.error || (this.people.length ? `${this.people.length} ${this.people.length === 1 ? 'person' : 'personer'} · ${(this.hemData?.synk ?? []).length} synkar kalender och inköp` : 'Kalender, inköp, plats, hitta') },
      { name: 'PlayStation', ok: this.psInfo.configured && !this.psInfo.expired && !this.psInfo.error, state: !this.psInfo.available ? 'Bara på den publicerade panelen' : !this.psInfo.configured ? 'Speltid för barnen (inofficiellt)' : this.psInfo.expired ? 'Inloggningen har gått ut' : this.psInfo.error || 'Speltid i dag, ge och ta tid' },
      { name: 'Dreame och Nest', ok: (this.p.devices ?? []).some((d) => d.via === 'genvag'), state: 'Kortkommandon på iPaden' },
      { name: 'Larm och telefoner', ok: !!this.cfg.alarmCodeHash && this.larmInfo.phones.length > 0, state: !this.cfg.alarmCodeHash ? 'Ingen kod vald' : `${this.cfg.camera ? 'Kameran vakar när det är larmat' : 'Utan kamera'} · ${this.larmInfo.phones.length ? (this.larmInfo.phones.length === 1 ? 'en telefon får notiser' : this.larmInfo.phones.length + ' telefoner får notiser') : 'ingen telefon får notiser än'}` },
      {
        name: 'Lagring',
        ok: sync.lage === 'ok' || sync.lage === 'skickar',
        state: sync.lage === 'av' ? 'Bara på den här enheten' : sync.lage === 'utan-nat' ? 'Servern svarar inte · sparas här så länge' : sync.lage === 'startar' ? 'Kontaktar servern …' : 'På servern · delas av alla skärmar',
      },
    ];
    return lista.map((x) => (ids[x.name] ? { ...x, ...(this.halsaRad(ids[x.name]) ?? {}) } : x));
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
    if (d.via === 'kia') {
      if (!this.kiaInfo.configured) return { state: 'Kia ej inloggat', note: 'Logga in under Kopplingar', warn: false, running: false, doneAt: null, controls: [] };
      const v = d.kiaId ? this.kiaStatus[d.kiaId] : undefined;
      if (!v) return { state: this.kiaInfo.error ? 'Ingen kontakt' : 'Hämtar …', note: this.kiaInfo.error, warn: !!this.kiaInfo.error, running: false, doneAt: null, controls: [] };
      return readKia(v, v.lat !== null && v.lon !== null ? distanceM({ lat: v.lat, lon: v.lon }, this.home()) : null, now);
    }
    if (d.via === 'ps') {
      if (!this.psInfo.configured) return { state: 'PS Family ej kopplat', note: 'Logga in under Kopplingar', warn: false, running: false, doneAt: null, controls: [] };
      if (!this.psKids) return { state: this.psInfo.error ? 'Ingen kontakt' : 'Hämtar …', note: this.psInfo.error, warn: !!this.psInfo.error, running: false, doneAt: null, controls: [] };
      const spelar = this.psKids.filter((k) => k.spelar);
      const kvar = this.psKids.map((k) => `${k.namn} ${k.gransMin === null ? 'obegränsat' : k.gransMin === 0 ? 'spärrad' : `${psMin(k.kvarMin ?? 0)} kvar`}`).join(' · ');
      return {
        state: spelar.length ? spelar.map((k) => `${k.namn} spelar ${k.spelar!.titel}`).join(', ') : this.psKids.some((k) => k.online) ? 'Online' : 'Ingen spelar',
        note: kvar,
        warn: false,
        running: spelar.length > 0,
        doneAt: null,
        limits: 'Sony visar vem som spelar och hur mycket tid som är kvar i dag. Ge och ta tid här eller under Familjen › Speltid; ändringen gäller bara i dag.',
        controls: [],
      };
    }
    if (d.via === 'genvag') {
      return {
        state: '',
        note: `Läget syns i ${d.brand === 'Google' ? 'Google Home' : d.brand === 'Dreame' ? 'Dreamehome' : 'tillverkarens app'}`,
        warn: false, running: false, doneAt: null,
        limits: `${d.brand || 'Tillverkaren'} har inget öppet gränssnitt som panelen kan läsa, så läget syns inte här. Knapparna kör kortkommandon i appen Genvägar på iPaden – de måste finnas där med exakt samma namn (Ändra visar namnen).`,
        controls: d.shortcuts.filter((x) => x.name.trim()).map((x, i) => ({ key: `sc:${i}`, label: x.label || x.name, href: shortcutUrl(x.name, typeof location !== 'undefined' && /^https?:/.test(String(location.protocol)) ? location.origin : ''), primary: i === 0 })),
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
        meter: (r.doneAt && d.via !== 'kia' ? cycleMeter(this.p.runSince?.[d.id] ?? null, r.doneAt, now) : r.meter) ?? null,
        geo: this.geoOf(d, now),
      };
    });
  }

  private deviceIssues(devices: DeviceView[]) {
    const out: { id: string; text: string; action: string }[] = [];
    if (this.stInfo.error && devices.some((d) => d.via === 'smartthings' && d.stId)) out.push({ id: 'st', text: `SmartThings: ${this.stInfo.error}`, action: 'Kopplingar' });
    if (this.defaInfo.error && this.defaInfo.configured) out.push({ id: 'defa', text: `DEFA: ${this.defaInfo.error}`, action: 'Kopplingar' });
    if (this.kiaInfo.error && this.kiaInfo.configured) out.push({ id: 'kia', text: `Kia: ${this.kiaInfo.error}`, action: 'Kopplingar' });
    for (const d of devices.filter((x) => x.warn && x.via === 'kia')) out.push({ id: 'dev-' + d.id, text: `${d.name}: ${d.note}`, action: 'Hemmet' });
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

  /** Inloggningar som går ut eller slutat fungera. Läser bara det servern redan vet. */
  private async pollHalsa(): Promise<void> {
    this.halsaPolledAt = Date.now();
    try {
      const res = await this.fetcher('/halsa', { cache: 'no-store', credentials: 'same-origin' });
      if (!res.ok) return;
      const b = (await res.json()) as { kopplingar?: Koppling[] };
      if (!Array.isArray(b.kopplingar)) return;
      this.halsa = b.kopplingar;
    } catch {
      return;
    }
    const now = Date.now();
    const sagt = this.p.halsaSagt ?? [];
    const nya = this.halsa.map((k) => [k, nastaPush(k, now)] as const).filter(([, steg]) => steg && !sagt.includes(steg));
    if (nya.length) {
      this.mut((p) => {
        for (const [k] of nya) this.log(k.text, 'Kopplingar');
        const [k] = nya[nya.length - 1];
        // Kort på Hem; hela texten står i Dagboken och under Kopplingar.
        p.notice = { text: `${pushTitel(k, now)}. Förnya under Kopplingar › ${k.namn}.`, at: now, who: 'Kopplingar' };
        p.halsaSagt = [...sagt, ...nya.map(([, steg]) => steg!)].slice(-60);
      });
    } else this.refreshState();
  }

  /** Läget för en koppling i listan under Kopplingar, när den går ut eller inte fungerar. */
  private halsaRad(id: KopplingId): { ok?: false; state: string } | null {
    const k = this.halsa.find((x) => x.id === id);
    if (!k || k.lage === 'ok') return null;
    // Fungerar fortfarande: bara texten varnar (kopplingen används som vanligt tills den gått ut).
    if (k.lage === 'snart') return { state: `Inloggningen går ut ${k.till ? narText(k.till, Date.now()) : 'snart'}` };
    if (k.lage === 'ute') return { ok: false, state: 'Inloggningen har gått ut' };
    return { ok: false, state: k.text.split('. ')[0] };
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
      const pres = this.people.map((p) => p.stId).filter((x): x is string => !!x);
      if (this.stInfo.configured && pres.length) {
        const res = await Promise.allSettled(pres.map((sid) => this.st.deviceStatus(sid)));
        res.forEach((r, i) => {
          if (r.status !== 'fulfilled') return;
          const v = (r.value as { components?: { main?: Record<string, Record<string, { value?: unknown }>> } }).components?.main?.presenceSensor?.presence?.value;
          if (v === 'present' || v === 'not present') this.presence[pres[i]] = v === 'present';
        });
        this.noticePeople();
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
    this.stTvs = list
      .filter((x) => stCapabilities(x).includes('custom.launchapp'))
      .map((x) => ({ id: x.deviceId, label: x.label || x.name || 'Tv' }));
    this.stPresence = list
      .filter((x) => stCapabilities(x).some((c) => /presenceSensor/i.test(c)))
      .map((x) => ({ id: x.deviceId, label: x.label || x.name || 'Telefon' }));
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

  // ---- Musik (Spotify Connect) ----------------------------------------------
  private async pollMusic(checkServer = false): Promise<void> {
    if (this.musicBusy) return;
    this.musicBusy = true;
    this.musicPolledAt = Date.now();
    try {
      if (checkServer || !this.music.connected || Date.now() - this.musicCheckedAt > 10 * 60_000) {
        this.musicCheckedAt = Date.now();
        try {
          const st = await this.spotify.status();
          this.music = { ...this.music, ...st, available: true, error: '' };
        } catch (err) {
          const missing = err instanceof SpotifyError && err.status === 404;
          this.music = { ...this.music, configured: false, connected: false, available: !missing, error: missing ? '' : (err as Error).message };
        }
      }
      if (!this.music.connected) return;
      // Ladda Spotifys spelare i förväg, så att den kan starta direkt i ett tryck.
      if (typeof document !== 'undefined' && document.head) void this.panelSpotify.preload();
      try {
        this.music.now = await this.spotify.now();
        this.music.fetchedAt = Date.now();
        if (Date.now() - this.devicesAt > 45_000 || !this.music.devices.length) {
          this.devicesAt = Date.now();
          this.music.devices = await this.spotify.devices();
          this.rememberSpeakers();
        }
        this.music.error = '';
      } catch (err) {
        this.music.error = (err as Error).message;
        if (err instanceof SpotifyError && err.status === 401) this.music.connected = false;
      }
    } finally {
      this.musicBusy = false;
      this.refreshState();
    }
  }

  /** Kom ihåg högtalarna Spotify ser, så att de går att välja även när de somnat. */
  private rememberSpeakers(): void {
    const seen = new Map((this.p.musicSeen ?? []).map((d) => [d.name, d]));
    const now = Date.now();
    let changed = false;
    for (const d of this.music.devices) {
      const old = seen.get(d.name);
      if (!old || old.id !== d.id || now - old.at > 3600_000) changed = true;
      seen.set(d.name, { id: d.id, name: d.name, type: d.type, at: now });
    }
    if (!changed) return;
    this.p.musicSeen = [...seen.values()].filter((d) => now - d.at < 60 * 86400_000).sort((a, b) => b.at - a.at).slice(0, 12);
    this.save();
  }

  /** Tv-apparater som kan väckas med Spotify, när ingen tv syns i Spotify just nu. */
  private wakeableTvs() {
    if (!this.music.connected || this.music.devices.some((d) => d.type === 'TV' || d.type === 'CastVideo')) return [];
    // Utan svar från SmartThings (betald plan sedan 15/12) går tv:n inte att väcka härifrån.
    if (!this.stInfo.configured || this.stInfo.error) return [];
    return this.stTvs.map((t) => ({ stId: t.id, name: t.label }));
  }

  /** Starta tv:n och Spotify-appen på den via SmartThings, vänta tills Spotify ser den. */
  private async wakeTv(stId: string): Promise<{ id: string; name: string; type: string } | string> {
    const tv = this.stTvs.find((t) => t.id === stId);
    if (!tv) return 'Hittar inte tv:n i SmartThings.';
    const before = new Set(this.music.devices.map((d) => d.id));
    try {
      await this.st.command(stId, { component: 'main', capability: 'switch', command: 'on' }).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 2500));
      await this.st.command(stId, { component: 'main', capability: 'custom.launchapp', command: 'launchApp', arguments: [SPOTIFY_TIZEN, 'Spotify'] });
    } catch (err) {
      return `Tv:n gick inte att starta: ${stFriendly(err)}`;
    }
    this.log(`${tv.label}: Spotify startades på tv:n.`, 'Musik, i panelen');
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 2500));
      try {
        const list = await this.spotify.devices();
        const found = list.find((d) => !before.has(d.id) && (d.type === 'TV' || d.type === 'CastVideo')) ?? list.find((d) => d.type === 'TV');
        if (found) {
          this.music.devices = list;
          this.devicesAt = Date.now();
          this.rememberSpeakers();
          this.refreshState();
          return found;
        }
      } catch {
        /* försök igen */
      }
    }
    return 'Tv:n startade men Spotify på tv:n syns inte än. Kontrollera att Spotify-appen på tv:n är inloggad på samma konto.';
  }

  private sleepingSpeakers() {
    const awake = new Set(this.music.devices.map((d) => d.name));
    return (this.p.musicSeen ?? []).filter((d) => !awake.has(d.name) && d.name !== PANEL_PLAYER_NAME).map((d) => ({ id: d.id, name: d.name, type: d.type, active: false, volume: null }));
  }

  /** Spela något bestämt: en lista, ett album, en artist eller några låtar, från en viss låt. */
  private async musicPlay(opts: { context?: string; uris?: string[]; offset?: string }, device?: string): Promise<string> {
    const target = device || this.music.now?.device?.id || this.music.devices.find((d) => d.active)?.id || this.music.devices[0]?.id;
    if (!target) {
      this.devicesAt = 0;
      void this.pollMusic();
      return WAKE_HINT;
    }
    try {
      await this.spotify.play({ ...opts, deviceId: target });
      this.radio.stop();
      window.setTimeout(() => void this.pollMusic(), 700);
      return '';
    } catch (err) {
      const e = err as SpotifyError;
      if (e.status === 404) {
        this.devicesAt = 0;
        void this.pollMusic();
        return WAKE_HINT;
      }
      return e.message;
    }
  }

  /** Styr musiken. Returnerar ett felmeddelande, eller '' om det gick. */
  private async musicCmd(cmd: 'play' | 'pause' | 'next' | 'prev' | 'volume' | 'speaker' | 'playlist', arg?: string | number, device?: string): Promise<string> {
    const sp = this.spotify;
    const cur = this.music.now;
    try {
      const target = device || cur?.device?.id || this.music.devices.find((d) => d.active)?.id || this.music.devices[0]?.id || this.p.musicSeen?.[0]?.id;
      if ((cmd === 'play' || cmd === 'playlist') && !target) {
        this.devicesAt = 0;
        void this.pollMusic();
        return WAKE_HINT;
      }
      if (cmd === 'play') await sp.play(cur?.device && (!device || device === cur.device.id) ? {} : { deviceId: target });
      else if (cmd === 'pause') await sp.pause();
      else if (cmd === 'next') await sp.next();
      else if (cmd === 'prev') await sp.previous();
      else if (cmd === 'volume') await sp.volume(Number(arg));
      else if (cmd === 'speaker') await sp.transfer(String(arg), true);
      else if (cmd === 'playlist') await sp.play({ context: String(arg), deviceId: target });
      // Optimistiskt: visa ändringen direkt, hämta sanningen strax efter.
      if (cur && (cmd === 'play' || cmd === 'pause')) this.music.now = { ...cur, playing: cmd === 'play' };
      if (cur?.device && cmd === 'volume') this.music.now = { ...cur, device: { ...cur.device, volume: Number(arg) } };
      // Bara en sak i taget: startar Spotify tystnar radion i panelen.
      if (cmd === 'play' || cmd === 'playlist' || cmd === 'speaker') this.radio.stop();
      this.devicesAt = cmd === 'speaker' ? 0 : this.devicesAt;
      this.refreshState();
      window.setTimeout(() => void this.pollMusic(), cmd === 'volume' ? 1500 : 700);
      return '';
    } catch (err) {
      const e = err as SpotifyError;
      if (e.status === 404 && cmd === 'speaker') {
        this.devicesAt = 0;
        void this.pollMusic();
        return WAKE_HINT;
      }
      if (e.status === 404) {
        this.devicesAt = 0;
        void this.pollMusic();
        return WAKE_HINT;
      }
      if (e.status === 403) return 'Spotify tillät inte det just nu (högtalaren eller kontot begränsar det).';
      return e.message;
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
      const r = d.via === 'defa' || d.via === 'kia' ? this.reading(d, now) : readSmartThings(d.kind, this.stStatus[d.stId!] ?? null, now);
      const was = running[d.id];
      if (was === false && r.running) {
        void this.rutinEvent('startar', d.name);
        if (VANE_KINDS.has(d.kind)) {
          const cut = Date.now() - 60 * 86_400_000;
          this.p.starts = [...(this.p.starts ?? []).filter((x) => x.t >= cut), { enhet: d.name, t: Date.now() }];
        }
      }
      if (was && !r.running && r.state !== 'Pausad') {
        void this.rutinEvent('klar', d.name);
        const text = d.kind === 'laddare' || d.kind === 'bil' ? `${d.name}: laddningen är klar.` : `${d.name} är klar.`;
        this.log(text, d.via === 'defa' ? 'DEFA' : d.via === 'kia' ? 'Kia' : 'SmartThings');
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

  private async control(deviceId: string, key: string, who: string, codeOk = false): Promise<string | null> {
    const d = (this.p.devices ?? []).find((x) => x.id === deviceId);
    if (!d) return 'Enheten finns inte.';
    const view = this.deviceViews(new Date()).find((x) => x.id === deviceId)!;
    // Bilens förvärmning kan ha val i nyckeln (kia:climate:on:21:15:d1:w0).
    const ctl = view.controls.find((c) => c.key === key || (d.via === 'kia' && key.startsWith(c.key + ':')));
    if (!ctl) return `${d.name} har ingen sådan knapp just nu.`;
    // Husets regel: lås kräver kod i panelen. Claude och rutiner har ingen kod.
    if (ctl.code && !codeOk) return `”${ctl.label}” kräver panelens kod och kan bara tryckas i panelen.`;
    if (d.via === 'kia') {
      const kc = kiaCommand(key);
      if (!kc || !d.kiaId) return 'Knappen fungerar inte.';
      try {
        const r = await this.kia.command(d.kiaId, kc.action, kc.value, kc.opts);
        this.mut(() => this.log(kc.action === 'refresh' ? `${d.name}: panelen frågade bilen om läget.` : kc.opts ? `${d.name}: förvärmning till ${String(kc.opts.temp).replace('.', ',')}° i ${kc.opts.minutes} min${kc.opts.defrost ? ', avfrostning' : ''}${kc.opts.wheel ? ', rattvärme' : ''}.` : `${d.name}: ${ctl.label.toLowerCase()}.`, who));
        // Bilen svarar långsamt; hämta läget igen när den hunnit.
        window.setTimeout(() => void this.pollKia(false, true), (r.wait ?? 25) * 1000);
        return null;
      } catch (err) {
        const msg = (err as Error).message;
        this.mut(() => this.log(`${d.name}: ${ctl.label.toLowerCase()} gick inte – ${msg}`, who));
        return msg;
      }
    }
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
    const m = this.music.now;
    const items = this.timers(now)
      .slice(0, 2)
      .map((t) => ({ name: t.name, value: t.remaining <= 0 ? 'Klar' : `${pad(Math.floor(t.remaining / 60))}:${pad(t.remaining % 60)}`, note: t.paused ? 'Pausad' : 'Timer i köket' }));
    if (m?.playing && m.track) items.unshift({ name: 'Musik', value: m.track, note: [m.artist, m.device?.name].filter(Boolean).join(' · ') });
    for (const d of this.deviceViews(now).filter((x) => x.running || x.active).sort((a, b) => Number(b.running) - Number(a.running)).slice(0, 3)) {
      const done = d.note.match(/Klar (\d\d:\d\d)/)?.[1];
      items.push(done ? { name: d.name, value: done, note: d.state } : { name: d.name, value: d.state.split(' · ')[0], note: [d.state.split(' · ').slice(1).join(' · '), d.note].filter(Boolean).join(' · ') });
    }
    const p = spotAt(this.today, now.getHours());
    const cls = this.plan?.hours[0]?.priceClass;
    if (p !== null) items.push({ name: 'Elpriset', value: `${p} öre`, note: `Spot exkl. moms · ${cls ?? ''}` });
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

  /** Vilka en av panelens händelser gäller: id, färger och namn ("Alma och Erik"). */
  private vemVy(e: StoredEvent): Pick<CalEvent, 'vem' | 'colors' | 'color' | 'who'> {
    const ps = (e.vem ?? []).map((pid) => this.people.find((x) => x.id === pid)).filter(Boolean) as PlatsPerson[];
    if (!ps.length) return {};
    const n = ps.map((x) => x.name);
    return { vem: ps.map((x) => x.id), colors: ps.map((x) => x.color), color: ps[0].color, who: n.length < 2 ? n[0] : `${n.slice(0, -1).join(', ')} och ${n[n.length - 1]}` };
  }

  /** Namn (som Claude eller ett skolbrev skriver dem) till familjemedlemmarnas id. */
  private vemUrNamn(namn: unknown): string[] {
    const lista = Array.isArray(namn) ? namn.map(String) : typeof namn === 'string' ? namn.split(/,| och /) : [];
    const ids = lista.map((n) => this.people.find((p) => p.name.toLowerCase() === n.trim().toLowerCase())?.id).filter((x): x is string => !!x);
    return [...new Set(ids)];
  }

  /**
   * Vem en händelse gäller, och varför: valt i panelen, namnen i titeln, eller
   * en kalender som heter som personen. Vems telefon den kom från räknas inte:
   * familjekalendrar delas mellan telefonerna. Utan något av det: hela familjen.
   * `folk` kan också ha namn i kalendern som inte är tillagda i familjen än.
   */
  private vemFor(title: string, valda: string[] | undefined, kalender?: string, folk: Folk[] = this.folk()): { ps: Folk[]; kalla?: VemKalla } {
    if (valda?.length) {
      const ps = valda.map((pid) => folk.find((x) => x.id === pid)).filter((x): x is Folk => !!x);
      if (ps.length) return { ps, kalla: 'vald' };
    }
    const namn = namnITitel(title, folk.map((x) => x.name));
    if (namn.length) return { ps: folk.filter((x) => namn.includes(x.name)), kalla: 'namn' };
    const kal = kalender ? namnITitel(kalender, folk.map((x) => x.name)) : [];
    if (kal.length === 1) return { ps: folk.filter((x) => kal.includes(x.name)), kalla: 'kalender' };
    return { ps: [] };
  }

  /** Familjen, och namn i kalendern som inte är tillagda än (`ny:` + namnet, egen färg, kan läggas till). */
  private folk(nya: string[] = []): Folk[] {
    const kanda: Folk[] = this.people.map((x) => ({ id: x.id, name: x.name, color: x.color }));
    const lediga = PERSON_COLORS.filter((c) => !kanda.some((k) => k.color === c));
    const farger = lediga.length ? lediga : PERSON_COLORS;
    return [...kanda, ...nya.filter((n) => !kanda.some((k) => k.name.toLowerCase() === n.toLowerCase())).map((n, i) => ({ id: `ny:${n}`, name: n, color: farger[i % farger.length], ny: true }))];
  }

  private calendar(now: Date) {
    const today = ymd(now);
    const tm = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
    const pick = (d: string): CalEvent[] => {
      const own: (CalEvent & { k: string })[] = this.p.events.filter((e) => e.date === d).map((e) => ({ id: e.id, time: e.time || 'Heldag', title: e.title, k: e.time || '00:00', ...this.vemVy(e) }));
      // Telefonernas Genväg skickar heldagar med tiden 00:00: visa dem som heldag.
      const phoneAll = (this.hemData?.kalender ?? [])
        .filter((e) => e.date === d)
        .map((e) => ({ ...e, time: !e.time || e.time === '00:00' ? '' : e.time }));
      const seen = new Set(own.map((o) => calKey(o.title, o.time === 'Heldag' ? '' : o.time)));
      const phone: (CalEvent & { k: string })[] = [];
      for (const e of phoneAll) {
        // Samma händelse från flera kalendrar (t.ex. "Fjärde söndagen i advent" och "Fjärde advent"): en gång.
        const key = calKey(e.title, e.time);
        if (seen.has(key) || this.p.dolda?.[d + key] || this.vantarBort(d, e.time, e.title)) continue;
        seen.add(key);
        const { ps } = this.vemFor(e.title, this.p.vemTelefon?.[d + key], e.cal, this.folk(this.p.planering?.plan.personer ?? []));
        phone.push({ time: e.time || 'Heldag', title: e.title, k: e.time || '00:00', color: ps[0]?.color, who: ps.map((x) => x.name).join(' och ') });
      }
      // Heldagar först, sedan i tidsordning.
      return [...own, ...phone].sort((a, b) => (a.time === 'Heldag' ? '' : a.k).localeCompare(b.time === 'Heldag' ? '' : b.k)).map(({ k: _k, ...e }) => e);
    };
    const t = pick(today);
    const next = t.find((e) => e.time !== 'Heldag' && e.time > hhmm(now));
    const slut = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 14));
    const later = this.p.events
      .filter((e) => e.date > tm && e.date <= slut)
      .sort((a, b) => (a.date + (a.time || '00:00')).localeCompare(b.date + (b.time || '00:00')))
      .slice(0, 5)
      .map((e) => ({ id: e.id, date: e.date, time: e.time || 'Heldag', title: e.title, ...this.vemVy(e) }));
    return { today: t, tomorrow: pick(tm), note: next ? `Nästa i dag: ${next.title} kl ${next.time}.` : '', later };
  }

  private journal(now: Date): JournalEntry[] {
    const today = ymd(now);
    // I tidsordning: poster från servern (t.ex. speltiden) kan komma in efteråt med en tidigare tid.
    return [...this.p.journal].sort((a, b) => a.at - b.at).slice(-60).map((e) => {
      const d = new Date(e.at);
      const t = ymd(d) === today ? hhmm(d) : `${d.getDate()}/${d.getMonth() + 1} ${hhmm(d)}`;
      return { id: e.id, t, text: e.text, who: e.who + (e.undone ? ' · ångrat' : ''), canUndo: canUndo(e, today) };
    });
  }

  // ---- morgonbeskedet ------------------------------------------------------
  /** Vanan som visas under "Claude har märkt" i Dagboken. */
  private vanaNu(now: Date): Forslag | null {
    const snooze = this.p.forslagSvar ?? {};
    return vanor(this.p.starts ?? [], now, this.p.rutiner ?? []).find((f) => !(snooze[f.id] > now.getTime())) ?? null;
  }

  private lessonNu(now: Date): { text: string; yes: string } | null {
    const f = this.vanaNu(now);
    return f ? { text: `${f.sag} ${f.forslag}`, yes: f.ja } : null;
  }

  /** Säg något på Hem när panelen ser något värt det. Högst fyra om dagen, Claude formulerar. */
  private noticeBusy = false;
  private async noticeTick(now: Date): Promise<void> {
    if (this.noticeBusy || !this.today) return;
    const day = ymd(now);
    const said = this.p.noticeSaid?.day === day ? this.p.noticeSaid : { day, ids: [] as string[] };
    if (said.ids.length >= 4) return;
    // Tyst läge: inga notiser på natten.
    if (this.regler().tyst && (now.getHours() >= 22 || now.getHours() < 7)) return;
    const lage: HandelseLage = {
      now,
      today: this.today,
      tomorrow: this.tomorrow,
      pris: prisFakta(now, this.today, this.tomorrow, this.tariff()),
      ute: this.weather?.hourly ?? null,
      igang: this.deviceViews(now).filter((d) => d.running).map((d) => d.name),
      flakt: this.permission('p3'),
    };
    const ev = handelser(lage).find((e) => !said.ids.includes(e.id));
    if (!ev) return;
    this.noticeBusy = true;
    let text = ev.text;
    let who = 'Panelen';
    if (this.cfg.apiKey) {
      try {
        const t = await new ClaudeClient(this.cfg.apiKey, BRIEF_MODEL).short(ev.fakta, `Säg det här till familjen på panelens startsida, vänligt och konkret. Använd siffrorna som de står.`);
        // Claudes mening används bara om priserna i den finns på riktigt.
        if (t && prisetStammer(t, this.today, this.tomorrow, lage.pris)) {
          text = t;
          who = 'Claude';
        }
      } catch {
        /* den färdiga texten räcker */
      }
    }
    this.noticeBusy = false;
    this.mut((p) => {
      p.noticeSaid = { day, ids: [...said.ids, ev.id] };
      p.notice = { text, at: Date.now(), who };
    });
  }

  /** Varför? i Dagboken: en förklaring av en post utifrån det panelen vet. */
  private async explainEntry(eid: string): Promise<string> {
    const list = this.p.journal;
    const i = list.findIndex((e) => e.id === eid);
    if (i < 0) return 'Hittar inte posten.';
    const e = list[i];
    const near = list.slice(Math.max(0, i - 4), i + 3).filter((x) => x.id !== eid);
    const t = (x: StoredEntry) => hhmm(new Date(x.at));
    const base = /Värmeplanen/.test(e.who)
      ? 'Värmeplanen gör små, tillfälliga ändringar efter elpriset och familjens regler. Pumpen ändras inte medan styrningen kör i skuggläge.'
      : /rutin/i.test(e.who) || /Rutinen/.test(e.text)
        ? 'Det här gjorde en rutin som familjen har sparat. Rutiner finns under Claude › Rutiner.'
        : `Det här loggades av ${e.who}.`;
    if (!this.cfg.apiKey) return base;
    try {
      const fakta = [
        `Posten: kl ${t(e)} "${e.text}" (av: ${e.who}).`,
        `Poster runt den: ${near.map((x) => `${t(x)} ${x.text} (${x.who})`).join(' | ') || 'inga'}.`,
        `Läget nu:`,
        this.context(new Date()),
      ].join('\n');
      return (await new ClaudeClient(this.cfg.apiKey, BRIEF_MODEL).short(fakta, 'Förklara för familjen varför det här hände och om de behöver göra något.', 400)) || base;
    } catch (err) {
      return `${base} (${friendlyError(err)})`;
    }
  }

  private fallbackBrief(now: Date): string {
    const h = now.getHours();
    const hello = h < 10 ? 'God morgon' : h < 18 ? 'Hej' : 'God kväll';
    const parts = [`${hello}, ${this.cfg.name}.`];
    if (this.plan && this.nowEst) parts.push(planText(this.plan, this.nowEst, this.cfg.baseSetpoint).split('. ').slice(0, 2).join('. ').replace(/\.?$/, '.'));
    else parts.push('Jag hämtar dagens elpriser.');
    const rad = dagensRad(prisFakta(now, this.today, this.tomorrow, this.tariff()));
    if (rad) parts.push(rad);
    const ev = this.calendar(now).today;
    if (ev.length) parts.push(`I dag: ${ev.map((e) => (e.time === 'Heldag' ? e.title : `${e.title} kl ${e.time}`)).join(', ')}.`);
    return parts.join(' ');
  }

  /** Samtalet: familjens val (standard Sonnet). */
  private chatModel(): string {
    return this.cfg.model || 'claude-sonnet-5-5';
  }

  private tariff(): Tariff {
    return { vat: 1.25, extraOrePerKwh: this.cfg.extraOrePerKwh };
  }

  /** `morgon`: läget för morgonbeskedet, som står kvar hela dagen (inget pris "nu"). */
  private context(now: Date, morgon = false): string {
    const s = this.state;
    const pf = prisFakta(now, this.today, this.tomorrow, this.tariff());
    const pris = prisRader(pf, this.today, this.tomorrow, morgon);
    const rad = dagensRad(pf, morgon);
    if (rad) pris.push(`PANELENS RÅD I DAG: ${rad}`);
    const ute = this.weather?.hourly ?? [];
    const h = now.getHours();
    const next12 = ute.slice(h, h + 12).filter((x) => typeof x === 'number');
    if (next12.length) pris.push(`Väder närmaste 12 timmarna: ${Math.round(Math.min(...next12))}° till ${Math.round(Math.max(...next12))}°.`);
    return [
      `Tid: ${now.toLocaleString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`,
      `Namn: ${this.cfg.name}. Ort: ${this.cfg.place}.`,
      `Ute: ${s.outdoor === null ? 'okänt' : deg(s.outdoor)} (${weatherWord(this.weather?.code ?? null)}).`,
      ...pris,
      `Värmeläge: ${getMode(this.p.heatMode).label}, status ${s.heat.status} (skuggläge, pumpen ej ansluten). Plan: ${s.heat.text}`,
      `Beräknad kostnad i dag ${s.heat.cost ?? '?'} kr, utan styrning ${s.heat.baseline ?? '?'} kr. Inomhus beräknat ${s.homeHeat.main}.`,
      `Kalender i dag: ${s.calendar.today.map((e) => `${e.time} ${e.title}`).join('; ') || 'inget'}. I morgon: ${s.calendar.tomorrow.map((e) => `${e.time} ${e.title}`).join('; ') || 'inget'}.`,
      `Inköpslistan: ${this.p.shopping.filter((x) => !x.done).map((x) => x.name).join(', ') || 'tom'}.`,
      `Timers: ${s.timers.map((t) => `${t.name} ${Math.ceil(t.remaining / 60)} min`).join(', ') || 'inga'}.`,
      kokForClaude(),
      `Lampor: ${this.lamps().map((d) => `${d.name} (${d.room}) ${d.state}`).join(', ') || 'inga anslutna (hemlägen finns inte än)'}.`,
      `Larm: ${this.p.alarm}.`,
      `Musik (Spotify, styr med styr_musik): ${!this.music.connected ? 'inte kopplad' : this.music.now?.track ? `${this.music.now.playing ? 'spelar' : 'pausad'} ${this.music.now.track} – ${this.music.now.artist} på ${this.music.now.device?.name ?? '?'}` : 'tyst'}. Högtalare: ${this.music.devices.map((d) => d.name).join(', ') || 'inga synliga'}.`,
      `PlayStation (ändra med speltid): ${!this.psInfo.configured ? 'inte kopplat' : !this.psKids ? 'hämtar' : this.psKids.map((k) => `${k.namn} ${k.gransMin === null ? 'obegränsat' : k.gransMin === 0 ? 'spärrad i dag' : `${psMin(Math.max(0, Math.round((kvarNu(k, now.getTime(), this.psHamtad || now.getTime()) ?? (k.kvarMin ?? 0) * 60) / 60)))} kvar av ${psMin(k.gransMin)}`}${k.spelar ? `, spelar ${k.spelar.titel}` : ''}`).join(', ')}.`,
      `Familjen: ${this.peopleViews(now).map((p) => `${p.name} ${p.where === 'hemma' ? 'hemma' : p.where === 'borta' ? (this.p.claudeSeesPlaces ? p.text.toLowerCase() : 'borta') : 'okänt var'}`).join(', ') || 'inga platser delas'}.`,
      `Läkemedel som behöver hämtas ut eller förnyas (läkemedelskollen räknar, nämn det kort i morgonbeskedet): ${lmPaminnelse(this.p.lakemedel ?? [], (id) => this.personNamn(id), ymd(now)).join('; ') || 'inget'}.`,
      `Husets önskemål (från familjen): ${this.regler().onskemal.join(' ') || 'inga'}`,
      `Rutiner som finns: ${(this.p.rutiner ?? []).map((r) => `${r.namn}${r.pa ? '' : ' (avstängd)'}: ${describeRutin(r)}`).join(' ') || 'inga'}`,
      `Husets regler: rutiner får ${this.regler().maskiner ? '' : 'inte '}trycka på knappar för maskiner.`,
      `Husets våningar och rum (ändra med andra_hemmet): ${floorList().map((f) => f.name).join(', ')}. Rum med enheter: ${[...new Set((this.p.devices ?? []).map((d) => d.room).filter(Boolean))].join(', ') || 'inga'}.`,
      `Hemmets enheter (styr med styr_enhet; knapparna som finns står inom hakparentes): ${this.deviceViews(now).map((d) => `${d.name} (${d.kindLabel}, ${d.room || 'okänt rum'}, ${d.viaLabel}): ${d.state}${d.note ? ', ' + (d.kind === 'bil' && !this.p.claudeSeesPlaces ? d.note.replace(/[\d,]+ k?m hemifrån/, 'inte hemma') : d.note) : ''}${d.service ? ', underhåll: ' + d.service : ''} [${d.controls.map((c) => c.label).join(', ')}]`).join('; ') || 'inga'}.`,
    ].join('\n');
  }

  private async ensureBrief(): Promise<void> {
    const now = new Date();
    const today = ymd(now);
    if ((this.p.brief.day === today && this.p.brief.v === BRIEF_V) || this.briefBusy) return;
    // Ett morgonbesked skrivs på morgonen, inte vid midnatt: det står kvar hela dagen.
    if (now.getHours() < 5) return;
    if (!this.cfg.apiKey || !this.today) {
      if (this.p.brief.day !== today) {
        this.p.brief = { day: '', text: '', proposal: '', answered: '' };
        this.refreshState();
      }
      return;
    }
    this.briefBusy = true;
    try {
      const b = await new ClaudeClient(this.cfg.apiKey, BRIEF_MODEL).brief(this.context(now, true));
      // Ett pris i texten som inte finns i elpriserna betyder att Claude räknat själv: använd panelens egen text.
      const ok = prisetStammer(b.text, this.today, this.tomorrow, prisFakta(now, this.today, this.tomorrow, this.tariff()));
      this.mut((p) => {
        p.brief = ok
          ? { day: today, v: BRIEF_V, text: b.text, proposal: b.proposal, answered: '' }
          : { day: today, v: BRIEF_V, text: '', proposal: '', answered: '' };
        this.log(ok ? 'Morgonbeskedet skrevs.' : 'Morgonbeskedet från Claude hade ett elpris som inte stämde, så panelen skrev sitt eget.', ok ? 'Claude' : 'Panelen');
      });
    } catch (err) {
      this.p.brief = { day: today, v: BRIEF_V, text: this.fallbackBrief(now) + ' (' + friendlyError(err) + ')', proposal: '', answered: '' };
      this.refreshState();
    } finally {
      this.briefBusy = false;
    }
  }

  /** Tv:n som Claude menar: namn, rum, eller den enda/första Samsung-tv:n. */
  private hittaTv(namn: string): Device | null {
    const tvs = (this.p.devices ?? []).filter((d) => d.kind === 'tv');
    const n = namn.toLowerCase().replace(/^(tv:n|tv)\s*(i|på)?\s*/, '').replace(/rummet$/, 'rum').trim();
    if (n) {
      const hit = tvs.find((d) => d.name.toLowerCase().includes(n) || d.room.toLowerCase().replace(/rummet$/, 'rum').includes(n) || n.includes(d.room.toLowerCase().replace(/rummet$/, 'rum')));
      if (hit) return hit;
    }
    return tvs.find((d) => d.via === 'smartthings' && d.stId) ?? tvs[0] ?? null;
  }

  /** styr_tv: Samsung via SmartThings (allt), kortkommando-tv bara på och av (stor knapp). */
  /** Receptet i köket: steg, timer och portioner (rösten: "nästa steg", "starta timern"). */
  private async recept(i: Record<string, unknown>): Promise<{ ok: boolean; result: string }> {
    const k = kokMod;
    const sak = k.kokAktuell();
    const l = k.kokLage();
    if (!sak?.recept || !l) return { ok: false, result: 'Inget recept är öppet i köket. Skicka ett från telefonen (Dela › Till hemmet).' };
    const r = sak.recept;
    const vis = () => {
      if (location.hash !== '#/kok') location.hash = '#/kok';
    };
    const stegSvar = (n: number) => {
      const t = k.kokTillSteg(n);
      vis();
      if (t === null) return { ok: false, result: n < 0 ? 'Det här är första steget.' : 'Det här är sista steget.' };
      return { ok: true, result: `Steg ${n + 1} av ${r.steg.length}: ${t}` };
    };
    switch (String(i.gor)) {
      case 'nasta':
        return l.vy === 'oversikt' ? stegSvar(l.steg) : stegSvar(l.steg + 1);
      case 'forra':
        return stegSvar(l.steg - 1);
      case 'steg':
        return stegSvar(Math.round(Number(i.steg ?? 1)) - 1);
      case 'ingredienser': {
        k.kokAndra((x) => (x.vy = 'oversikt'));
        vis();
        return { ok: true, result: `Ingredienserna för ${l.portioner} portioner: ${k.receptVy(r, l.portioner).rader.join('; ')}.` };
      }
      case 'portioner': {
        const n = Math.max(1, Math.min(40, Math.round(Number(i.portioner ?? 4))));
        k.kokAndra((x) => (x.portioner = n));
        vis();
        return { ok: true, result: r.portioner ? `Receptet är nu för ${n} portioner (omräknat från ${r.portioner}).` : 'Receptet anger inte antal portioner, så mängderna kan inte räknas om.' };
      }
      case 'starta_timer': {
        const st = k.receptVy(r, l.portioner).steg[l.steg];
        const t = l.vy === 'steg' ? st?.timrar[0] : undefined;
        if (!t) return { ok: false, result: `Steg ${l.steg + 1} anger ingen tid. Fråga hur länge, och använd starta_timer.` };
        this.actions.addTimer?.(timerNamn(st.text, l.steg), t.sek);
        return { ok: true, result: `Timern på ${Math.round(t.sek / 60)} minuter går${t.till ? ` (receptet säger ${t.text})` : ''}.` };
      }
      case 'stang':
        k.kokStang();
        return { ok: true, result: 'Receptet är stängt.' };
    }
    return { ok: false, result: 'Okänt val.' };
  }

  private async styrTv(i: Record<string, unknown>, who: string): Promise<{ ok: boolean; result: string; entry?: string }> {
    const d = this.hittaTv(String(i.enhet ?? ''));
    if (!d) return { ok: false, result: 'Det finns ingen tv i Hemmet.' };
    const gor = String(i.gor ?? '');
    if (d.via !== 'smartthings' || !d.stId) {
      const label = gor === 'sla_pa' ? 'Slå på' : gor === 'stang_av' ? 'Stäng av' : '';
      const view = this.deviceViews(new Date()).find((x) => x.id === d.id);
      const ctl = view?.controls.find((c) => c.label === label);
      if (!label || !ctl) return { ok: false, result: `${d.name} kan bara slås på och av härifrån.` };
      if (ctl.href) {
        this.visaTryck(d.id, ctl.key, `${d.name}: ${label.toLowerCase()}`, label, ctl.href, who);
        return { ok: true, result: `${d.name} styrs med kortkommando, så panelen visar en stor knapp ”${label}” som någon behöver trycka på.` };
      }
      const err = await this.control(d.id, ctl.key, who);
      return err ? { ok: false, result: err } : { ok: true, result: `${d.name}: ${label.toLowerCase()}.` };
    }
    const stId = d.stId;
    const cmd = (capability: string, command: string, args?: unknown[]) => this.st.command(stId, { component: 'main', capability, command, ...(args ? { arguments: args } : {}) });
    const app = TV_APPAR[String(i.app ?? '')];
    let text = '';
    try {
      switch (gor) {
        case 'sla_pa':
          await cmd('switch', 'on');
          text = 'slogs på';
          break;
        case 'stang_av':
          await cmd('switch', 'off');
          text = 'stängdes av';
          break;
        case 'oppna_app': {
          if (!app) return { ok: false, result: `Okänd app. Finns: ${Object.values(TV_APPAR).map((a) => a.namn).join(', ')}.` };
          const pa = this.deviceViews(new Date()).find((x) => x.id === d.id)?.active;
          if (!pa) {
            await cmd('switch', 'on');
            await new Promise((r) => setTimeout(r, 3000));
          }
          await cmd('custom.launchapp', 'launchApp', [app.id, app.namn]);
          text = `öppnade ${app.namn}${i.program ? ` (för ${String(i.program)})` : ''}`;
          break;
        }
        case 'volym': {
          const v = Math.max(0, Math.min(60, Math.round(Number(i.volym) || 0)));
          await cmd('audioVolume', 'setVolume', [v]);
          text = `volym ${v}`;
          break;
        }
        case 'volym_upp':
        case 'volym_ner':
          for (let k = 0; k < 3; k++) await cmd('audioVolume', gor === 'volym_upp' ? 'volumeUp' : 'volumeDown');
          text = gor === 'volym_upp' ? 'höjde volymen' : 'sänkte volymen';
          break;
        case 'ljud_av':
        case 'ljud_pa':
          await cmd('audioMute', gor === 'ljud_av' ? 'mute' : 'unmute');
          text = gor === 'ljud_av' ? 'ljudet av' : 'ljudet på';
          break;
        case 'pausa':
        case 'spela':
          await cmd('mediaPlayback', gor === 'pausa' ? 'pause' : 'play');
          text = gor === 'pausa' ? 'pausad' : 'spelar';
          break;
        default:
          return { ok: false, result: 'Okänd tv-åtgärd.' };
      }
    } catch (err) {
      const msg = stFriendly(err);
      this.mut(() => this.log(`${d.name}: ${gor.replace('_', ' ')} gick inte – ${msg}`, who));
      return { ok: false, result: `${d.name}: gick inte (${msg}).` };
    }
    let entry = '';
    this.mut(() => (entry = this.log(`${d.name}: ${text}.`, who)));
    window.setTimeout(() => void this.pollSmartThings(), 4000);
    return {
      ok: true,
      result: `${d.name}: ${text}.${gor === 'oppna_app' && i.program ? ` Panelen kan inte välja programmet, så säg åt familjen att välja ${String(i.program)} i ${app?.namn}.` : ''}`,
      entry,
    };
  }

  // ---- verktyg som Claude (och panelen) kan använda --------------------------
  private async run(call: ToolCall): Promise<{ ok: boolean; result: string; entry?: string; entries?: string[] }> {
    const i = call.input;
    const who = 'Claude · efter ert ja';
    switch (call.name) {
      case 'elpris': {
        const list = i.dag === 'imorgon' ? this.tomorrow : this.today;
        if (!list?.length) return { ok: false, result: i.dag === 'imorgon' ? 'Morgondagens priser är inte publicerade än (kommer runt kl. 13).' : 'Elpriset är inte hämtat än.' };
        const a = Math.max(0, Math.min(23, Number(i.fran) || 0));
        const b = Math.max(a, Math.min(23, Number(i.till ?? a) || a));
        const t = this.tariff();
        const rows: string[] = [];
        let sum = 0;
        for (let h = a; h <= b; h++) {
          const p = spotAt(list, h);
          if (p === null) continue;
          sum += p;
          rows.push(`${pad(h)}–${pad((h + 1) % 24)}: ${p} öre (${fmtNum(totalOre(t, p) / 100, 2)} kr med allt)`);
        }
        const n = rows.length;
        return { ok: n > 0, result: n ? `${i.dag === 'imorgon' ? 'I morgon' : 'I dag'}: ${rows.join('; ')}.${n > 1 ? ` Medel ${Math.round(sum / n)} öre.` : ''}` : 'Inga priser för de timmarna.' };
      }
      case 'basta_tid': {
        const now = new Date();
        const timmar = Math.max(1, Math.min(8, Math.round(Number(i.timmar) || 1)));
        const opt = { withinH: Math.max(1, Math.min(36, Number(i.inom_timmar) || 24)), earliest: i.tidigast === undefined ? undefined : Number(i.tidigast), latest: i.senast === undefined ? undefined : Number(i.senast) };
        if (opt.earliest === undefined || opt.latest === undefined) opt.earliest = opt.latest = undefined;
        const w = cheapestWindow(now, this.today, this.tomorrow, timmar, opt);
        if (!w) return { ok: false, result: 'Det finns inga priser för den tiden än.' };
        const nu = cheapestWindow(now, this.today, this.tomorrow, timmar, { withinH: 1 });
        const kwh = Number(i.kwh) || 0;
        const spar = nu && kwh ? ((nu.avg - w.avg) * this.tariff().vat * kwh) / 100 : null;
        return {
          ok: true,
          result: `Billigast: ${windowText(w, now)}, medel ${Math.round(w.avg)} öre.${nu ? ` Om det startar nu: medel ${Math.round(nu.avg)} öre.` : ''}${spar !== null && spar > 0.05 ? ` Det sparar ungefär ${fmtNum(spar, 1)} kr.` : ''}`,
        };
      }
      case 'lagg_till_inkop': {
        const alla = ((i.saker as string[]) ?? []).map((x) => String(x).trim()).filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1));
        const finns = (n: string) => this.p.shopping.some((x) => !x.done && x.name.toLowerCase() === n.toLowerCase());
        const names = [...new Set(alla)].filter((n) => !finns(n));
        if (!names.length) return { ok: true, result: `${alla.join(', ')} står redan på inköpslistan.` };
        const items = names.map((name) => ({ id: id(), name, done: false }));
        this.p.shopping.push(...items);
        const entry = this.log(`${names.join(', ')} lades på inköpslistan.`, who, { kind: 'shop', ids: items.map((x) => x.id) });
        return { ok: true, result: names.length < alla.length ? `Tillagt. ${alla.filter((n) => !names.includes(n)).join(', ')} stod redan där.` : 'Tillagt.', entry };
      }
      case 'starta_timer': {
        const min = Math.max(0.1, Math.min(600, Number(i.minuter) || 0));
        const t = this.newTimer(String(i.namn || 'Timer'), Math.round(min * 60));
        const entry = this.log(`Timern ${t.name} startade (${fmtNum(min, min % 1 ? 1 : 0)} min).`, who, { kind: 'timer', id: t.id });
        return { ok: true, result: 'Timern går.', entry };
      }
      case 'lagg_till_handelse': {
        const vem = this.vemUrNamn(i.vem);
        const e: StoredEvent = { id: id(), date: String(i.datum), time: String(i.tid ?? ''), title: String(i.titel), ...(vem.length ? { vem } : {}) };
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
        if (ctl.href) {
          this.visaTryck(d.id, ctl.key, `${d.name}: ${ctl.label.toLowerCase()}`, ctl.label, ctl.href, who);
          return { ok: true, result: `${d.name} styrs med kortkommando på iPaden, så panelen visar nu en stor knapp ”${ctl.label}” som någon behöver trycka på.` };
        }
        const err = await this.control(d.id, ctl.key, who);
        if (err) return { ok: false, result: err };
        return { ok: true, result: `${d.name}: ${ctl.label} skickat.`, entry: this.p.journal[this.p.journal.length - 1]?.id };
      }
      case 'svtplay': {
        const delar: string[] = [];
        try {
          if (i.sok) delar.push(sokText(await svtSok(String(i.sok))));
          if (i.tabla) delar.push(tablaText(await svtTabla(String(i.tabla), new Date())));
        } catch (err) {
          return { ok: false, result: `SVT Play gick inte att nå: ${(err as Error).message}` };
        }
        return delar.length ? { ok: true, result: delar.join(' ') } : { ok: false, result: 'Ange sok eller tabla.' };
      }
      case 'styr_tv':
        return this.styrTv(i, who);
      case 'recept':
        return this.recept(i);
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
      case 'styr_musik': {
        if (!this.music.connected) return { ok: false, result: 'Spotify är inte kopplat. Logga in under Kopplingar.' };
        const gor = String(i.gor ?? '');
        let err = '';
        if (i.hogtalare) {
          const want = String(i.hogtalare).toLowerCase();
          const d = this.music.devices.find((x) => x.name.toLowerCase().includes(want));
          if (!d) return { ok: false, result: `Hittar ingen högtalare som heter ${String(i.hogtalare)}. Synliga: ${this.music.devices.map((x) => x.name).join(', ') || 'inga'}.` };
          err = await this.musicCmd('speaker', d.id);
        }
        if (!err && i.spellista) {
          const want = String(i.spellista).toLowerCase();
          const pl = (await this.spotify.playlists().catch(() => [])).find((x) => x.name.toLowerCase().includes(want));
          if (!pl) return { ok: false, result: `Hittar ingen spellista som heter ${String(i.spellista)}.` };
          err = await this.musicCmd('playlist', pl.uri);
        } else if (!err && gor && gor !== 'byt_hogtalare') {
          const map = { spela: 'play', pausa: 'pause', nasta: 'next', forra: 'prev', volym: 'volume' } as const;
          const c = map[gor as keyof typeof map];
          if (!c) return { ok: false, result: 'Okänd musikåtgärd.' };
          err = await this.musicCmd(c, Number(i.volym ?? 40));
        }
        if (err) return { ok: false, result: err };
        const entry = this.log(`Musiken: ${describeCall(call)}`, who);
        return { ok: true, result: 'Klart.', entry };
      }
      case 'andra_hemmet': {
        const devs = this.p.devices ?? [];
        const floors = ((i.vaningar as { namn?: string; rum?: string[] }[]) ?? []).map((f) => {
          const name = String(f.namn ?? '').trim();
          const known = floorList().find((x) => x.name.toLowerCase() === name.toLowerCase());
          return { id: known?.id ?? name.toLowerCase(), name: known?.name ?? name, rooms: (f.rum ?? []).map((r) => String(r).trim()).filter(Boolean) };
        }).filter((f) => f.name);
        const moves = ((i.flytta as { enhet?: string; rum?: string }[]) ?? []).flatMap((m) => {
          const d = devs.find((x) => x.name.toLowerCase() === String(m.enhet ?? '').toLowerCase()) ?? devs.find((x) => x.name.toLowerCase().includes(String(m.enhet ?? '').toLowerCase()));
          return d && m.rum ? [{ deviceId: d.id, device: d.name, room: String(m.rum).trim() }] : [];
        });
        if (!floors.length && !moves.length) return { ok: false, result: 'Inget att ändra.' };
        const entry = this.applyHomePlan({ floors, moves }, who);
        return { ok: true, result: 'Klart: ' + describePlan({ floors, moves }).join('. '), entry };
      }
      case 'speltid':
        return this.geSpeltid(String(i.barn ?? ''), Number(i.minuter), who);
      case 'skapa_rutin': {
        const u = this.rutinUtkast(i);
        if (typeof u === 'string') return { ok: false, result: u };
        const r = this.addRutin(u);
        const entry = this.log(`Rutinen ”${r.namn}” sparades: ${describeRutin(r)}`, who, { kind: 'rutin', id: r.id });
        return { ok: true, result: `Sparad och påslagen: ${describeRutin(r)}`, entry };
      }
      default:
        return { ok: false, result: 'Okänt verktyg.' };
    }
  }

  /** Lägg in våningar, rum och flyttar från en beskrivning. Returnerar dagboksradens id. */
  private applyHomePlan(plan: HomePlan, who: string): string {
    for (const f of plan.floors) {
      let list = floorList();
      let fid = list.find((x) => x.id === f.id || x.name.toLowerCase() === f.name.toLowerCase())?.id;
      if (!fid) {
        addFloor(f.name);
        list = floorList();
        fid = list.find((x) => x.name === f.name)?.id ?? list[0].id;
      }
      for (const r of f.rooms) addRoom(r, fid);
    }
    let entry = '';
    this.mut((p) => {
      for (const m of plan.moves) {
        const d = (p.devices ?? []).find((x) => x.id === m.deviceId);
        if (d) d.room = m.room;
      }
      entry = this.log(`Hemmets upplägg ändrades: ${describePlan(plan).join('. ')}.`, who);
    });
    return entry;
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
      case 'event': {
        const serie = this.p.events.find((x) => x.id === u.id)?.serie;
        this.p.events = this.p.events.filter((x) => x.id !== u.id && (!serie || x.serie !== serie));
        break;
      }
      case 'eventAter':
        this.p.events = [...this.p.events.filter((x) => !u.bort.includes(x.id)), ...u.events.filter((x) => !this.p.events.some((y) => y.id === x.id))];
        break;
      case 'visa':
        if (this.p.dolda) delete this.p.dolda[u.nyckel];
        break;
      case 'lm':
        this.p.lakemedel = u.lakemedel;
        this.p.hogkostnad = u.hogkostnad;
        break;
      case 'tabortTel':
        if (this.hemData?.tabort) this.hemData.tabort = this.hemData.tabort.filter((x) => !(x.date === u.date && x.time === u.time && x.title === u.title));
        void this.hem.angraTabort(u.date, u.time, u.title).then(() => this.pollHem()).catch(() => undefined);
        break;
      case 'device':
        this.p.devices = (this.p.devices ?? []).filter((x) => x.id !== u.id);
        break;
      case 'rutin':
        this.p.rutiner = (this.p.rutiner ?? []).filter((x) => x.id !== u.id);
        break;
      case 'knapp':
        void this.control(u.deviceId, u.key, 'Ångra i Dagboken');
        break;
      case 'ps':
        // Ändringen syns i Dagboken när servern svarat (via /ps/logg).
        void this.ps.restore(u.memberId, u.accountId, u.satt, 'Ångra i Dagboken').then(() => this.pollPs()).catch((err: Error) => this.mut(() => this.log(`Ångra speltiden gick inte: ${err.message}`, 'PlayStation')));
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
      const results: BetaToolResultBlockParam[] = [...this.autoResults];
      this.autoResults = [];
      this.historyAt = Date.now();
      for (const c of calls) {
        if (!yes) {
          results.push({ type: 'tool_result', tool_use_id: c.id, content: 'Familjen sa nej. Gör inte detta; fråga vad de vill ändra.' });
          continue;
        }
        const r = await this.run(c);
        done.push(...(r.entries ?? (r.entry ? [r.entry] : [])));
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



  // ---- pågående resor och hemkomst ------------------------------------------------
  /** Knappar som går att ångra och inte kräver kod: det som kan göras när någon kommer hem. */
  private hemval(): { did: string; key: string; label: string }[] {
    const out: { did: string; key: string; label: string }[] = [];
    for (const d of this.deviceViews(new Date())) {
      for (const c of d.controls) {
        if (c.code || c.href || !['switch.on', 'defa:start'].includes(c.key)) continue;
        out.push({ did: d.id, key: c.key, label: c.key === 'defa:start' ? `Starta laddningen (${d.name})` : `${c.label} ${d.name}`.replace(/^Sätt på /, 'Tänd ') });
      }
    }
    return out.slice(0, 12);
  }

  private async pollTrips(): Promise<void> {
    this.tripsPolledAt = Date.now();
    try {
      const val = this.hemval();
      const key = JSON.stringify(val);
      if (key !== this.hemvalSent) {
        const r = await this.fetcher('/resa/hemval', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ val }) });
        if (r.ok) this.hemvalSent = key;
      }
      const res = await this.fetcher('/resa/pagaende', { cache: 'no-store' });
      if (!res.ok) return;
      const d = (await res.json()) as { trips: ActiveTrip[] };
      this.trips = d.trips ?? [];
      await this.homecoming();
      this.refreshState();
    } catch {
      /* nästa gång */
    }
  }

  /** PlayStation: kopplat? Och nya ändringar av speltiden in i Dagboken, med Ångra. */
  async pollPs(): Promise<void> {
    this.psPolledAt = Date.now();
    try {
      const st = await this.ps.status();
      this.psInfo = { configured: st.configured, expired: st.expired, available: true, error: '' };
      if (st.configured) {
        const { logg } = await this.ps.log(this.p.psLoggAt ?? Date.now() - 86_400_000);
        if (logg.length) {
          this.mut((p) => {
            for (const l of logg) this.log(l.text, `PlayStation · ${l.vem}`, { kind: 'ps', memberId: l.memberId, accountId: l.accountId, satt: l.angra }, l.at);
            p.psLoggAt = Math.max(...logg.map((l) => l.at));
          });
        }
        this.psKids = (await this.ps.children(false, true)).barn;
        this.psHamtad = Date.now();
        this.ensurePsDevice();
      }
    } catch (err) {
      this.psInfo = { ...this.psInfo, available: this.psInfo.available, error: (err as Error).message };
    }
    this.refreshState();
  }

  /** Spelrummet (finns det inget skapas det i källaren). */
  private spelrum(): string {
    const known = [...new Set([...(this.p.devices ?? []).map((d) => d.room), ...(getLayout().extraRooms ?? []).map((r) => r.name)])];
    let room = known.find((r) => /spel/i.test(r));
    if (!room) {
      room = DEFAULT_ROOM.spelkonsol ?? 'Spelrummet';
      const floors = floorList();
      const floor = floors.find((f) => f.id === 'kallare') ?? floors.find((f) => f.id !== 'ute') ?? floors[0];
      if (floor) addRoom(room, floor.id);
    }
    return room;
  }

  /** PlayStation i Hemmet, i spelrummet, när PS Family är kopplat. En gång; borttagen stannar borta. */
  private ensurePsDevice(): void {
    if (this.p.psIgnored || (this.p.devices ?? []).some((d) => d.via === 'ps')) return;
    const room = this.spelrum();
    this.mut((p) => {
      (p.devices ??= []).push({
        id: id(), name: 'PlayStation', kind: 'spelkonsol', brand: 'Sony', room, via: 'ps',
        shortcuts: [], notes: '', serviceDays: 0, serviceText: '', lastService: '',
      });
      this.log(`PlayStation lades in i Hemmet, i ${room}. Där syns vem som spelar, och speltiden går att ändra.`, 'PlayStation');
    });
  }

  /**
   * LG-tv:n i spelrummet (50UA73006LA, webOS). LG har inget öppet moln-API för tv-apparater,
   * så knapparna kör kortkommandon som styr tv:n via Apple Hem (tv:n har HomeKit).
   * Med Home Assistant blir den en riktig enhet (webOS-integrationen, i hemnätet).
   */
  private ensureSpelTv(): void {
    if (this.p.spelTv) return;
    if ((this.p.devices ?? []).some((d) => d.kind === 'tv' && /lg/i.test(d.brand))) {
      this.mut((p) => (p.spelTv = true));
      return;
    }
    const room = this.spelrum();
    this.mut((p) => {
      p.spelTv = true;
      (p.devices ??= []).push({
        id: id(), name: 'Spelrums-tv', kind: 'tv', brand: 'LG', room, via: 'genvag',
        shortcuts: suggestShortcuts('Spelrums-tv', 'tv'),
        notes: TV_NOTE, serviceDays: 0, serviceText: '', lastService: '',
      });
      this.log(`Tv:n i ${room} (LG) lades in i Hemmet. Knapparna kör kortkommandon som styr den via Apple Hem.`, 'I panelen');
    });
  }

  /** När någon som valt något inför hemkomsten är nästan hemma: gör det, en gång, och logga med Ångra. */
  private async homecoming(): Promise<void> {
    for (const t of this.trips) {
      if (!t.hem || !t.hemkomst.length) continue;
      if (!(t.framme || t.kvarM < 700)) continue;
      const tag = `${t.id}:${t.startad}`;
      if ((this.p.hemkomstGjord ?? []).includes(tag)) continue;
      this.mut((p) => (p.hemkomstGjord = [...(p.hemkomstGjord ?? []), tag].slice(-30)));
      for (const h of t.hemkomst) {
        const err = await this.control(h.did, h.key, `Hemkomst (${t.namn})`);
        const e = this.p.journal[this.p.journal.length - 1];
        if (err) {
          this.mut(() => this.log(`${h.label} gjordes inte när ${t.namn} kom hem: ${err.replace(/\.$/, '')}.`, `Hemkomst (${t.namn})`));
          continue;
        }
        const back = OPPOSITE[h.key];
        if (e) {
          e.text = e.text.replace(/\.$/, '') + ` – ${t.namn} valde det inför hemkomsten.`;
          if (back) e.undo = { kind: 'knapp', deviceId: h.did, key: back };
        }
      }
      this.save();
    }
  }

  // ---- resor (Trafikverket) --------------------------------------------------------
  private async pollClaudeServer(): Promise<void> {
    try {
      const res = await this.fetcher('/claude/status', { cache: 'no-store' });
      const d = (await res.json()) as { configured: boolean; model: string | null };
      this.claudeSrv = { configured: !!d.configured, model: d.model ?? '', available: true };
    } catch {
      this.claudeSrv = { configured: false, model: '', available: false };
    }
    this.refreshState();
  }

  private async pollResa(): Promise<void> {
    try {
      const s = await this.resa.status();
      this.tvInfo = { configured: s.configured, error: s.error, available: true };
    } catch {
      this.tvInfo = { configured: false, error: '', available: false };
    }
    this.refreshState();
  }

  // ---- bilen (Kia Connect) -------------------------------------------------------
  private async pollKia(checkServer = false, fresh = false): Promise<void> {
    if (this.kiaBusy) {
      if (checkServer || fresh) this.kiaAgain = true;
      return;
    }
    this.kiaBusy = true;
    this.kiaPolledAt = Date.now();
    try {
      if (checkServer || !this.kiaInfo.configured) {
        try {
          const s = await this.kia.status();
          this.kiaInfo = { ...this.kiaInfo, ...s, available: true };
        } catch (err) {
          const missing = err instanceof KiaError && err.status === 404;
          this.kiaInfo = { ...this.kiaInfo, configured: false, available: !missing, error: missing ? '' : (err as Error).message };
        }
      }
      if (!this.kiaInfo.configured) return;
      let list: KiaVehicle[];
      try {
        const r = await this.kia.vehicles(fresh);
        list = r.vehicles;
        this.kiaInfo.error = r.error ?? '';
      } catch (err) {
        this.kiaInfo.error = (err as Error).message;
        if (err instanceof KiaError && err.status === 409) this.kiaInfo.configured = false;
        return;
      }
      this.kiaStatus = Object.fromEntries(list.map((v) => [v.id, v]));
      this.kiaInfo.vehicles = list.length;
      const mine = (this.p.devices ??= []);
      const ignored = new Set(this.p.kiaIgnored ?? []);
      let changed = false;
      for (const v of list) {
        if (mine.some((d) => d.kiaId === v.id) || ignored.has(v.id)) continue;
        const name = list.length === 1 ? 'Bilen' : v.name;
        mine.push({
          id: id(), name, kind: 'bil', brand: `Kia${v.model ? ' ' + v.model : ''}`, room: DEFAULT_ROOM.bil ?? '', via: 'kia', kiaId: v.id,
          shortcuts: [], notes: '', serviceDays: 0, serviceText: '', lastService: '',
        });
        this.log(`${name} (${v.name}) hämtades från Kia Connect till Hemmet och kartan.`, 'Kia');
        changed = true;
      }
      if (changed) this.save();
      this.noticeFinished(mine.filter((d) => d.via === 'kia' && d.kiaId && this.kiaStatus[d.kiaId]));
    } finally {
      this.kiaBusy = false;
      this.refreshState();
      if (this.kiaAgain) {
        this.kiaAgain = false;
        void this.pollKia(true, true);
      }
    }
  }

  // ---- platser ------------------------------------------------------------------
  private home(): { lat: number; lon: number } {
    return { lat: this.cfg.lat, lon: this.cfg.lon };
  }

  private geoOf(d: Device, now: Date): DeviceView['geo'] {
    if (d.via !== 'kia' || !d.kiaId) return null;
    const v = this.kiaStatus[d.kiaId];
    if (!v || v.lat === null || v.lon === null) return null;
    const dist = distanceM({ lat: v.lat, lon: v.lon }, this.home());
    return { lat: v.lat, lon: v.lon, at: v.updated, text: dist < 150 ? 'Hemma' : `${whereIs({ pos: { lat: v.lat, lon: v.lon, acc: null, batt: null, event: '', at: now.getTime() }, present: null, home: this.home(), now: now.getTime() }).text.replace('Borta · ', '')}` };
  }

  // ---- telefonerna som brygga och väckarklockan --------------------------------
  private async pollHem(): Promise<void> {
    if (this.hemBusy) return;
    this.hemBusy = true;
    this.hemPolledAt = Date.now();
    try {
      this.hemData = await this.hem.get();
      this.hemInfo = { available: true, error: '' };
      // Ändringar i panelen som inte hunnit fram skickas först; annars gäller serverns lista.
      if (JSON.stringify(this.p.shopping) !== this.p.shopSynced) await this.pushShop();
      else this.applyShop(this.hemData.handla);
      if (JSON.stringify(this.p.events) !== this.p.eventsSynced) await this.pushEvents();
    } catch (err) {
      const missing = err instanceof HemError && err.status === 404;
      this.hemInfo = { available: !missing, error: missing ? '' : (err as Error).message };
    } finally {
      this.hemBusy = false;
      this.refreshState();
    }
  }

  private applyShop(list: { id: string; name: string; done: boolean }[]): void {
    const items = list.map((x) => ({ id: x.id, name: x.name, done: x.done }));
    const json = JSON.stringify(items);
    this.p.shopKnown = items.map((x) => x.id);
    if (json === JSON.stringify(this.p.shopping) && json === this.p.shopSynced) return;
    this.p.shopping = items;
    this.p.shopSynced = json;
    this.save();
  }

  /** Inköpslistan ändrades i panelen: skicka den till servern strax (telefonerna hämtar den där). */
  private queueShop(): void {
    if (!this.hemData || !this.hemInfo.available || this.shopTimer) return;
    if (JSON.stringify(this.p.shopping) === this.p.shopSynced) return;
    this.shopTimer = window.setTimeout(() => {
      this.shopTimer = 0;
      void this.pushShop().then(() => this.refreshState());
    }, 800);
  }

  /** Händelser som lagts in på panelen: till servern, där telefonernas Kalender prenumererar på dem. */
  private queueEvents(): void {
    if (!this.hemData || !this.hemInfo.available || this.eventsTimer) return;
    if (JSON.stringify(this.p.events) === this.p.eventsSynced) return;
    this.eventsTimer = window.setTimeout(() => {
      this.eventsTimer = 0;
      void this.pushEvents();
    }, 800);
  }

  private async pushEvents(): Promise<void> {
    // Gamla händelser behövs inte (två månader bakåt räcker för telefonerna).
    const fran = ymd(new Date(Date.now() - 60 * 86_400_000));
    if (this.p.events.some((e) => e.date < fran)) this.p.events = this.p.events.filter((e) => e.date >= fran);
    const json = JSON.stringify(this.p.events);
    try {
      await this.hem.putEvents(this.p.events);
      this.p.eventsSynced = json;
      this.save();
    } catch (err) {
      this.hemInfo.error = (err as Error).message;
    }
  }

  private async pushShop(): Promise<void> {
    try {
      const r = await this.hem.putShop(this.p.shopping, this.p.shopKnown ?? []);
      this.applyShop(r.handla);
    } catch (err) {
      this.hemInfo.error = (err as Error).message;
    }
  }

  private vackInfo() {
    const list = (this.hemData?.vack ?? []).filter((v) => !(v.label === 'Prov' && !v.on && !v.ring));
    const ringing = list.find((v) => v.ring) ?? null;
    return { available: this.hemInfo.available && !!this.hemData, error: this.hemInfo.error, list, ringing, panelSound: !!ringing && !ringing.ring?.ok };
  }

  /** Varje sekund: ringa på panelen, påminna servern när det är dags, förvärma bilen. */
  private vackTick(now: number): void {
    const list = this.hemData?.vack ?? [];
    const ringing = list.find((v) => v.ring);
    const soon = list.some((v) => (v.next && v.next - now < 90_000) || (v.snooze && v.snooze - now < 90_000));
    const every = ringing ? 5_000 : soon ? 10_000 : 30_000;
    if (now - this.hemPolledAt > every && (typeof document === 'undefined' || document.visibilityState !== 'hidden' || ringing || soon)) void this.pollHem();
    // Servern ringer av sig själv (Cloudflare). Panelen påminner också, ifall den inte hann.
    for (const v of list) {
      const due = v.snooze && v.snooze <= now ? v.snooze : v.next && v.next <= now ? v.next : 0;
      const key = `${v.id}:${due}`;
      if (due && now - due < 5 * 60_000 && !this.vackPoked.has(key)) {
        this.vackPoked.add(key);
        void this.hem.due(v.id).then(() => this.pollHem(), () => undefined);
      }
      // Förvärm bilen en kvart före väckningen när det är kallt ute.
      const pre = `${v.id}:${v.next}`;
      if (v.preheat && v.next && v.next - now < 15 * 60_000 && v.next > now && !this.preheated.has(pre)) {
        this.preheated.add(pre);
        const out = this.weather?.now ?? null;
        const car = (this.p.devices ?? []).find((d) => d.via === 'kia');
        if (car && out !== null && out < 2) {
          void this.control(car.id, 'kia:climate:on', 'Väckarklockan').then((err) => {
            this.mut(() => this.log(err ? `Väckarklockan försökte förvärma ${car.name}: ${err}` : `Det är ${Math.round(out)}° ute. ${car.name} förvärms inför väckningen ${whenText(v.next!, now)}.`, 'Väckarklockan'));
          });
        }
      }
    }
    // Panelen spelar själv när ingen högtalare valts eller högtalaren inte svarade.
    if (ringing?.ring && !ringing.ring.ok && now - this.lastBeep > 3_000) {
      this.lastBeep = now;
      const level = ringing.ramp ? Math.min(1, 0.2 + (now - ringing.ring.at) / 180_000) : 1;
      wakeTone(ringing.sound.kind === 'ton' ? ringing.sound.ton : 'mjuk', level * (ringing.volume / 100) * 1.4);
    }
  }

  private homeSent = '';

  private async pollPlats(): Promise<void> {
    if (this.platsBusy) return;
    this.platsBusy = true;
    this.platsPolledAt = Date.now();
    try {
      this.people = await this.plats.people();
      this.platsInfo = { available: true, error: '' };
      // Servern behöver hemmets läge för att se om Dela plats betyder hemma eller borta.
      const h = this.home();
      const key = `${h.lat},${h.lon}`;
      if (this.homeSent !== key) await this.plats.setHome(h.lat, h.lon).then(() => (this.homeSent = key)).catch(() => undefined);
      this.noticePeople();
    } catch (err) {
      const missing = err instanceof PlatsError && err.status === 404;
      this.platsInfo = { available: !missing, error: missing ? '' : (err as Error).message };
    } finally {
      this.platsBusy = false;
      this.refreshState();
    }
  }

  private personWhere(p: PlatsPerson, now: number) {
    return whereIs({ pos: p.pos, present: p.stId && p.stId in this.presence ? this.presence[p.stId] : null, home: this.home(), now });
  }

  private peopleViews(now: Date): PersonView[] {
    return this.people.map((p) => {
      const w = this.personWhere(p, now.getTime());
      return {
        id: p.id,
        name: p.name,
        initial: p.name.trim()[0]?.toUpperCase() ?? '?',
        color: p.color,
        where: w.where,
        text: w.text,
        age: p.pos ? ageText(p.pos.at, now.getTime()) : null,
        batt: p.pos?.batt ?? null,
        pos: p.pos ? { lat: p.pos.lat, lon: p.pos.lon, acc: p.pos.acc } : null,
        presence: !!p.stId,
        stId: p.stId ?? null,
        phones: this.larmInfo.owners.filter((o) => o === p.id).length,
        synkAt: this.hemData?.synk.find((x) => x.person === p.id)?.at ?? null,
      };
    });
  }

  /** Märk när någon kommer hem eller går, och när alla har gått. */
  private noticePeople(): void {
    const now = Date.now();
    const was = (this.p.whereWas ??= {});
    let changed = false;
    const before = this.people.map((p) => was[p.id]);
    for (const p of this.people) {
      const w = this.personWhere(p, now).where;
      if (w === 'okant') continue;
      const prev = was[p.id];
      was[p.id] = w;
      if (!prev || prev === w) continue;
      changed = true;
      this.log(w === 'hemma' ? `${p.name} kom hem.` : `${p.name} gick hemifrån.`, p.stId ? 'SmartThings' : 'Platser');
      if (w === 'hemma') {
        const lapp = getLapp();
        if (lapp && lappFor(lapp, p.name)) {
          playLapp(lapp);
          setLapp(null);
          this.log(`Röstlappen${lapp.to ? ` till ${lapp.to}` : ''} spelades när ${p.name} kom hem.`, 'Familjen');
        }
      }
      void this.rutinEvent(w === 'hemma' ? 'kommer_hem' : 'gar_hemifran', p.name);
    }
    const all = this.people.length > 0 && this.people.every((p) => was[p.id] === 'borta');
    const allBefore = this.people.length > 0 && before.every((w) => w === 'borta');
    if (all && !allBefore && changed) void this.rutinEvent('gar_hemifran', 'alla');
    if (changed) this.save();
  }

  // ---- Claude-hubben: rutiner, förslag, husets regler ----------------------------
  private regler(): Regler {
    return (this.p.regler ??= { ...DEFAULT_REGLER, onskemal: [...DEFAULT_REGLER.onskemal] });
  }

  private enhetLage(now: Date): EnhetLage[] {
    return this.deviceViews(now).map((d) => ({
      id: d.id,
      name: d.name,
      kind: d.kind,
      running: d.kind === 'tv' || d.kind === 'hogtalare' ? d.active : d.running,
      knappar: d.controls.filter((c) => !c.href).map((c) => c.label),
      kw: d.via === 'defa' && d.defaId ? (this.defaStatus[d.defaId]?.power ?? null) : null,
      soc: d.via === 'kia' && d.kiaId ? (this.kiaStatus[d.kiaId]?.soc ?? null) : null,
      hemma: d.geo ? d.geo.text === 'Hemma' : null,
    }));
  }

  // ---- familjeplaneringen --------------------------------------------------
  /** Höjs när Claudes uppgift ändras, så att gamla planer görs om. */
  /**
   * Händelser att lägga in: en, flera dagar i rad (heldagar, t.ex. semester, högst 60)
   * eller samma tid varje vecka till tillDatum (högst 52 gånger). En serie får ett gemensamt id.
   */
  private skapaHandelser(date: string, time: string, title: string, extra?: { end?: string; plats?: string; vem?: string[]; notering?: string; tillDatum?: string; varjeVecka?: boolean }): StoredEvent[] {
    const vem = (extra?.vem ?? []).filter((v) => this.people.some((x) => x.id === v));
    const bas = { title: title.trim(), ...(extra?.end ? { end: extra.end } : {}), ...(extra?.plats ? { plats: extra.plats } : {}), ...(vem.length ? { vem } : {}), ...(extra?.notering ? { notering: extra.notering.slice(0, 300) } : {}) };
    if (!bas.title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
    const vecka = !!extra?.varjeVecka;
    const dagar: string[] = [date];
    if (extra?.tillDatum && extra.tillDatum > date) {
      const d = new Date(date + 'T12:00');
      while (dagar.length < (vecka ? 52 : 60)) {
        d.setDate(d.getDate() + (vecka ? 7 : 1));
        const x = ymd(d);
        if (x > extra.tillDatum) break;
        dagar.push(x);
      }
    }
    const serie = dagar.length > 1 ? id() : undefined;
    return dagar.map((dag) => ({ id: id(), date: dag, time: serie && !vecka ? '' : time, ...bas, ...(serie ? { serie } : {}), ...(serie && vecka ? { upprepa: 'vecka' as const } : {}) }));
  }

  /** En av telefonernas händelser som väntar på att tas bort av genvägen (syns inte under tiden). */
  private vantarBort(date: string, time: string, title: string): boolean {
    const t = title.toLowerCase();
    return (this.hemData?.tabort ?? []).some((x) => x.date === date && (x.time || '') === (time || '') && x.title.toLowerCase() === t);
  }

  private serieInfo(e: StoredEvent): { serie?: string; serieFran?: string; serieTill?: string; serieAntal?: number } {
    if (!e.serie) return {};
    const alla = this.p.events.filter((x) => x.serie === e.serie).map((x) => x.date).sort();
    return { serie: e.serie, serieFran: alla[0], serieTill: alla[alla.length - 1], serieAntal: alla.length };
  }

  private serieText(nya: StoredEvent[]): string {
    if (nya.length < 2) return '';
    const f = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;
    const sista = nya[nya.length - 1].date;
    return nya[0].upprepa ? `, varje vecka ${f(nya[0].date)}–${f(sista)} (${nya.length} gånger)` : ` ${f(nya[0].date)}–${f(sista)}`;
  }

  private lmKollad = 0;
  private lmSpanat = 0;
  private lmLaser = '';

  /** Nya delade apotekssidor och skärmbilder läses av tillsammans, när inget nytt kommit på 20 sekunder. */
  private async lasDelatLm(nu: number): Promise<void> {
    const lasta = new Set(this.p.lmLasta ?? []);
    const nya = kokMod.kokSaker().filter((x) => x.arLakemedel && !lasta.has(x.id) && nu - x.at < 2 * 86_400_000);
    if (!nya.length || nya.some((x) => nu - x.at < 20_000)) return;
    const ids = nya.map((x) => x.id).slice(0, 8);
    this.p.lmLasta = [...lasta, ...ids].slice(-100);
    this.save();
    this.lmLaser = nya.length > 1 ? `${nya.length} delade saker` : nya[0].titel;
    this.refreshState();
    diag('läkemedel delat', `${ids.join(',')} · ${nya.map((x) => x.typ).join(',')}`);
    const tomSida = nya.every((x) => x.typ !== 'bild') && nya.map((x) => (x.sida?.text ?? '') + (x.text ?? '')).join('').trim().length < 80;
    try {
      const r = tomSida
        ? 'Sidan kom fram utan receptlistan, för apoteket visar den först när man är inloggad. Dela den i stället med Till hemmet i Safari, så skickas det som syns på skärmen.'
        : await this.actions.lasLakemedel!(ids);
      if (typeof r !== 'string' && (r.lakemedel.length || r.hogkostnad)) {
        this.p.lmForslag = { bild: r, titel: nya.length > 1 ? `${nya.length} delade saker från apoteket` : nya[0].titel, at: Date.now() };
        delete this.p.lmFel;
      } else this.p.lmFel = { text: typeof r === 'string' ? r : 'Claude hittade inga läkemedel i det som delades.', at: Date.now() };
      diag('läkemedel delat klart', typeof r === 'string' ? r.slice(0, 120) : `${r.lakemedel.length} läkemedel`);
      this.save();
    } finally {
      this.lmLaser = '';
      this.refreshState();
    }
  }

  private personNamn(id: string): string {
    return this.people.find((p) => p.id === id)?.name ?? 'Okänd';
  }

  private lakemedelVy(now: Date): LakemedelVy {
    const idag = ymd(now);
    const personer = this.people.map((p) => ({ id: p.id, name: p.name, color: p.color }));
    const rader = (this.p.lakemedel ?? [])
      .map((l) => ({ l, s: lmStatus(l, idag), namn: this.personNamn(l.person), farg: this.people.find((p) => p.id === l.person)?.color ?? 'var(--text3)' }))
      .sort((a, b) => Number(b.s.varna) - Number(a.s.varna) || a.s.senast.localeCompare(b.s.senast));
    const skydd = (this.p.hogkostnad ?? []).map((h) => ({ h, s: hkStatus(h, idag), namn: h.namn }));
    return {
      rader, skydd, personer, attGora: rader.filter((r) => r.s.varna).length, notis: !!this.p.lmNotis, kanLasa: !!this.cfg.apiKey,
      ...(this.lmLaser ? { laser: this.lmLaser } : {}),
      ...(this.p.lmForslag && now.getTime() - this.p.lmForslag.at < 7 * 86_400_000 ? { forslag: this.p.lmForslag } : {}),
      ...(this.p.lmFel && now.getTime() - this.p.lmFel.at < 86_400_000 ? { fel: this.p.lmFel.text } : {}),
    };
  }

  /** Ändra läkemedelskollen med en post i Dagboken som kan ångras. */
  private lmAndra(text: string, fn: (p: Persisted) => void): string {
    const fore: Undo = { kind: 'lm', lakemedel: [...(this.p.lakemedel ?? [])], hogkostnad: [...(this.p.hogkostnad ?? [])] };
    fn(this.p);
    const lid = this.log(text, 'Läkemedelskollen', fore);
    this.save();
    this.refreshState();
    return lid;
  }

  private async skickaLm(now: Date): Promise<void> {
    const idag = ymd(now);
    const skickat = new Set(this.p.lmSkickat ?? []);
    const nya = (this.p.lakemedel ?? [])
      .map((l) => ({ l, s: lmStatus(l, idag) }))
      .filter(({ s }) => s.varna)
      // En gång när förvarningen börjar, och en gång till sista dagen.
      .map(({ l, s }) => ({ l, nyckel: `${l.id}:${s.atgard}:${s.slut}:${s.dagarKvar <= 1 ? 'sista' : 'forst'}` }))
      .filter((x) => !skickat.has(x.nyckel));
    if (!nya.length) return;
    this.p.lmSkickat = [...skickat, ...nya.map((x) => x.nyckel)].slice(-200);
    this.save();
    const rader = lmPaminnelse(nya.map((x) => x.l), (id) => this.personNamn(id), idag);
    try {
      const r = await this.larm.notify('Läkemedel', rader.join('\n').slice(0, 400));
      this.log(`Påminnelse om läkemedel skickades till ${r.sent} ${r.sent === 1 ? 'telefon' : 'telefoner'}: ${rader.join('; ')}.`, 'Läkemedelskollen');
    } catch (e) {
      diag('läkemedel fel', String(e).slice(0, 200));
    }
    this.save();
    this.refreshState();
  }

  private async skickaKomIhag(now: Date): Promise<void> {
    this.p.komIhagSkickad = ymd(now);
    this.save();
    const k = this.planeringVy(now).komIhag;
    if (!k) return;
    try {
      const r = await this.larm.notify('Kom ihåg till i morgon', komIhagText(k).slice(0, 400));
      this.log(`Kom ihåg till i morgon skickades till ${r.sent} ${r.sent === 1 ? 'telefon' : 'telefoner'}.`, 'Familjeplaneringen');
    } catch (e) {
      diag('kom ihåg fel', String(e).slice(0, 200));
    }
    this.save();
    this.refreshState();
  }

  /** Panelens och telefonernas händelser de närmaste två veckorna, med namnen på dem det gäller. */
  private planDagar(now: Date, nya: string[] = []): PlanDag[] {
    const fran = ymd(now);
    const till = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 13));
    const inom = (d: string) => d >= fran && d <= till;
    type Rå = Omit<PlanEvent, 'vem'> & { valda?: string[] };
    const own: Rå[] = this.p.events.filter((e) => inom(e.date)).map((e) => ({
      id: e.id, date: e.date, time: e.time === 'Heldag' ? '' : e.time, title: e.title, fran: 'panel' as const,
      ...(e.vem?.length ? { valda: e.vem } : {}), ...(e.end ? { end: e.end } : {}), ...(e.plats ? { plats: e.plats } : {}), ...(e.notering ? { notering: e.notering } : {}), ...(e.upprepa ? { upprepa: e.upprepa } : {}), ...this.serieInfo(e),
    }));
    const seen = new Set(own.map((o) => o.date + calKey(o.title, o.time)));
    const phone: Rå[] = [];
    for (const e of this.hemData?.kalender ?? []) {
      if (!inom(e.date)) continue;
      const time = !e.time || e.time === '00:00' ? '' : e.time;
      const k = e.date + calKey(e.title, time);
      if (seen.has(k) || this.p.dolda?.[k] || this.vantarBort(e.date, time, e.title)) continue;
      seen.add(k);
      const valda = this.p.vemTelefon?.[k];
      phone.push({ date: e.date, time, title: e.title, nyckel: k, fran: 'telefon', ...(valda?.length ? { valda } : {}), ...(e.end && e.end !== '00:00' && e.end !== '23:59' ? { end: e.end } : {}), ...(e.cal ? { kalender: e.cal } : {}) });
    }
    const alla = [...own, ...phone];
    // Namn i kalendern som inte finns i familjen ("Sofia jobbar"): panelens egna fynd och Claudes.
    const utan = byggDagar(alla.map((e) => ({ ...e, vem: [] })), now, 14);
    const folk = this.folk([...new Set([...namnKandidater(utan, this.people.map((x) => x.name)), ...nya])]);
    const med: PlanEvent[] = alla.map(({ valda, ...e }) => {
      const { ps, kalla } = this.vemFor(e.title, valda, e.kalender, folk);
      return { ...e, vem: ps.map((x) => x.name), vemIds: ps.map((x) => x.id), colors: ps.map((x) => x.color), ...(kalla ? { vemKalla: kalla } : {}) };
    });
    return byggDagar(utanUtlandskaHelgdagar(med), now, 14);
  }

  /** Namnen i kalendern som inte är tillagda i familjen, med färgerna de visas med. */
  private nyaNamn(dagar: PlanDag[]): { namn: string; farg: string }[] {
    const ids = new Set(dagar.flatMap((d) => d.events.flatMap((e) => e.vemIds ?? [])).filter((x) => x.startsWith('ny:')));
    return dagar
      .flatMap((d) => d.events.flatMap((e) => (e.vemIds ?? []).map((id, i) => ({ id, namn: e.vem[i], farg: e.colors?.[i] ?? '' }))))
      .filter((x, i, a) => ids.has(x.id) && a.findIndex((y) => y.id === x.id) === i)
      .map(({ namn, farg }) => ({ namn, farg }))
      .sort((a, b) => a.namn.localeCompare(b.namn, 'sv'));
  }

  private planerar = false;
  private planeringVy(now: Date): Planering {
    const nyckel = planNyckel(this.planDagar(now));
    const sparad = this.p.planering;
    // Panelens egen plan följer alltid kalendern; Claudes står kvar tills någon ber om en ny.
    const avClaude = sparad?.av === 'claude' && sparad.v === PLAN_V && sparad.at > now.getTime() - 3 * 86_400_000;
    // Med Claudes namn (personer i kalendern som inte är tillagda) och kopplingar (händelser utan namn som tydligt gäller någon).
    const personer = avClaude ? (sparad.plan.personer ?? []) : [];
    const rå = this.planDagar(now, personer);
    const folk = this.folk([...personer, ...this.nyaNamn(rå).map((x) => x.namn)]);
    const dagar = avClaude ? medKopplingar(rå, sparad.plan.koppla, folk.map((x) => ({ namn: x.name, id: x.id, farg: x.color }))) : rå;
    const enkel = enkelPlan(dagar, now);
    return {
      dagar,
      plan: avClaude ? sparad.plan : enkel,
      av: avClaude ? 'claude' : 'panel',
      at: avClaude ? sparad.at : now.getTime(),
      arbetar: this.planerar,
      inaktuell: avClaude ? sparad.nyckel !== nyckel : false,
      claude: !!this.cfg.apiKey,
      nya: this.nyaNamn(dagar),
      komIhag: now.getHours() >= 16 ? komIhag(dagar, avClaude ? sparad.plan : enkel, now) : null,
      komIhagNotis: !!this.p.komIhagNotis,
      komIhagSkickad: this.p.komIhagSkickad === ymd(now),
      telefoner: this.people.map((x) => {
        const s = this.hemData?.synk.find((y) => y.person === x.id);
        return { namn: x.name, farg: x.color, at: s?.at ?? null, antal: s?.cal ?? 0 };
      }),
    };
  }

  /** Claude tittar på två veckor och föreslår. Utan `tvinga` bara om kalendern ändrats (högst var tionde minut). */
  private async planera(now: Date, tvinga: boolean): Promise<void> {
    if (this.planerar || !this.cfg.apiKey) return;
    // Inte innan telefonernas kalendrar har hämtats: då ser Claude bara panelens egna händelser.
    if (!tvinga && !this.hemData) return;
    const dagar = this.planDagar(now);
    const nyckel = planNyckel(dagar);
    const s = this.p.planering;
    if (!tvinga && s?.av === 'claude' && s.v === PLAN_V && (s.nyckel === nyckel || s.at > now.getTime() - 10 * 60_000)) return;
    this.planerar = true;
    this.refreshState();
    try {
      const fakta = planFakta(dagar, now, this.people.map((x) => x.name));
      const dagarMed = dagar.filter((d) => d.events.length).length;
      diag('planera', `${tvinga ? 'knapp' : 'auto'} · ${dagar.reduce((n, d) => n + d.events.length, 0)} händelser på ${dagarMed} dagar · ${fakta.length} tecken`);
      const plan = await new ClaudeClient(this.cfg.apiKey, BRIEF_MODEL).planera(fakta);
      diag(
        'planera svar',
        plan
          ? `${plan.punkter.length} punkter · ${plan.ledigt?.length ?? 0} lediga: ${(plan.ledigt ?? []).map((l) => `${l.dag.slice(5)} ${spann(l)}${l.vem.length ? ` (${l.vem.join(', ')})` : ''}`).join(', ').slice(0, 300)}`
          : 'kunde inte läsas',
      );
      if (plan) this.mut((p) => (p.planering = { nyckel, at: Date.now(), plan, av: 'claude', v: PLAN_V }));
    } catch (e) {
      diag('planera fel', String(e).slice(0, 200));
    } finally {
      this.planerar = false;
      this.refreshState();
    }
  }

  /** En fråga om kalendern till Claude. Loggas (frågan kort) i diagnosen. */
  private async fragaPlan(now: Date, fraga: string): Promise<PlanSvar | null> {
    if (!this.cfg.apiKey) return null;
    const dagar = this.planeringVy(now).dagar;
    diag('planfråga', fraga.slice(0, 80));
    try {
      const svar = await new ClaudeClient(this.cfg.apiKey, BRIEF_MODEL).fragaPlan(planFakta(dagar, now, this.people.map((x) => x.name), true), fraga.slice(0, 300));
      if (svar) svar.andringar = medHandelser(svar.andringar, dagar);
      diag('planfråga svar', svar ? `${svar.svar.length} tecken · ${svar.handelser.length} förslag · ${svar.andringar.length} ändringar` : 'kunde inte läsas');
      return svar;
    } catch (e) {
      diag('planfråga fel', String(e).slice(0, 200));
      return null;
    }
  }

  /** Veckans sammanfattning: Dagboken, Hem och telefonerna. Returnerar texten. */
  private veckanPagar = false;
  private async veckan(now = new Date(), manuell = false): Promise<string> {
    if (this.veckanPagar) return this.p.vecka?.text ?? '';
    this.veckanPagar = true;
    const nyckel = veckoNyckel(now);
    if (!manuell) this.p.veckaSagd = nyckel; // en gång, även om Claude inte svarar
    try {
      const f = veckoFakta({
        now,
        journal: this.p.journal,
        dailySaved: this.p.dailySaved,
        starts: this.p.starts ?? [],
        kopplingar: this.halsa.filter((k) => k.lage !== 'ok').map((k) => k.text.split('. ')[0]),
        styr: false,
      });
      let text = f.enkel;
      if (this.cfg.apiKey) {
        try {
          text = (await new ClaudeClient(this.cfg.apiKey, BRIEF_MODEL).vecka(f.rader.join('\n'))) || f.enkel;
        } catch {
          /* den enkla texten räcker */
        }
      }
      this.mut((p) => {
        p.vecka = { nyckel, text, at: Date.now() };
        if (!manuell) {
          p.notice = { text, at: Date.now(), who: 'Veckan' };
          this.log(text, 'Veckan');
        }
      });
      if (!manuell) {
        if (this.cfg.sound) chime();
        void this.larm.event('vecka', text).catch(() => undefined);
      }
      return text;
    } finally {
      this.veckanPagar = false;
    }
  }

  /** Ge eller ta speltid (verktyget speltid). Raderna i Dagboken kommer från servern, med Ångra. */
  private async geSpeltid(barn: string, minuter: number, who: string): Promise<{ ok: boolean; result: string; entries?: string[] }> {
    if (!this.psInfo.configured || !this.psKids) await this.pollPs();
    if (!this.psInfo.configured) return { ok: false, result: 'PlayStation Family är inte kopplat (Kopplingar → PlayStation).' };
    const kids = this.psKids ?? [];
    const q = barn.trim().toLowerCase();
    const alla = /^(barnen|alla|båda|barn|alla barnen)$/.test(q);
    const valda = alla ? kids.filter((k) => k.gransMin !== null) : kids.filter((k) => k.namn.toLowerCase() === q || (q.length >= 2 && k.namn.toLowerCase().startsWith(q)));
    if (!valda.length) return { ok: false, result: alla ? 'Inget barn har en gräns för speltiden i dag, så det finns inget att ändra.' : `Hittar inget barn som heter ${barn}. Finns: ${kids.map((k) => k.namn).join(', ') || 'inga'}.` };
    const m = Math.max(-600, Math.min(600, Math.round(minuter) || 0));
    if (!m) return { ok: false, result: 'Hur många minuter?' };
    const fore = this.p.journal.length;
    const klart: string[] = [];
    const fel: string[] = [];
    for (const k of valda) {
      if (k.gransMin === null) {
        fel.push(`${k.namn} har ingen gräns i dag`);
        continue;
      }
      try {
        const r = await this.ps.change(k, m, who);
        if (r.barn) this.psKids = (this.psKids ?? []).map((x) => (x.memberId === k.memberId ? r.barn! : x));
        klart.push(`${k.namn}${r.ok ? '' : ' (Sony visar inte den nya gränsen än)'}`);
      } catch (err) {
        fel.push(`${k.namn}: ${(err as Error).message}`);
      }
    }
    this.psHamtad = Date.now();
    await this.pollPs();
    const entries = this.p.journal.slice(fore).filter((e) => e.who.startsWith('PlayStation')).map((e) => e.id);
    const text = m > 0 ? `${m} minuter mer` : `${-m} minuter mindre`;
    if (!klart.length) return { ok: false, result: `Speltiden ändrades inte. ${fel.join('. ')}.` };
    return { ok: true, result: `${klart.join(' och ')} fick ${text} speltid i dag.${fel.length ? ` Gick inte: ${fel.join('. ')}.` : ''}`, entries };
  }

  /** Varje sekund: har något barn just fått slut på speltiden? Kör rutinerna "när speltiden är slut". */
  private speltidTick(now: Date): void {
    if (!this.psKids || !this.psHamtad) return;
    const nya: string[] = [];
    for (const k of this.psKids) {
      if (k.gransMin === null) {
        this.psSlut.delete(k.memberId);
        continue;
      }
      const kvar = kvarNu(k, now.getTime(), this.psHamtad);
      const slut = kvar !== null && kvar <= 0;
      if (this.psSlut.get(k.memberId) === false && slut) nya.push(k.namn);
      this.psSlut.set(k.memberId, slut);
    }
    if (!nya.length) return;
    const allaSlut = this.psKids.filter((k) => k.gransMin !== null).every((k) => this.psSlut.get(k.memberId));
    for (const r of [...(this.p.rutiner ?? [])]) {
      if (!r.pa || r.nar.typ !== 'speltid_slut') continue;
      if (r.nar.vem === 'barnen' ? allaSlut : nya.includes(r.nar.vem)) {
        void this.runRutin(r, now, r.nar.vem === 'barnen' ? 'barnens speltid är slut' : `${r.nar.vem}${/s$/i.test(r.nar.vem) ? '' : 's'} speltid är slut`);
      }
    }
  }

  /** Visa en stor knapp på panelen (och säg till). Kortkommandon kan bara köras med ett tryck på iPaden. */
  private visaTryck(deviceId: string, key: string, text: string, label: string, href: string, who: string): void {
    this.tryck = { id: id(), text, label, href, t: hhmm(new Date()), deviceId, key, who };
    if (this.cfg.sound) chime();
    notify(text, '');
    this.refreshState();
  }

  private rutinUtkast(input: Record<string, unknown>): RutinUtkast | string {
    const views = this.deviceViews(new Date());
    return rutinFromInput(input, views, (q) => findDevice(views, q), this.people.map((p) => p.name), (this.psKids ?? []).map((k) => k.namn));
  }

  private describe(c: ToolCall): string {
    if (c.name !== 'skapa_rutin') return describeCall(c);
    const u = this.rutinUtkast(c.input);
    return typeof u === 'string' ? `Spara rutinen ”${String(c.input.namn)}” (${u})` : `Spara rutinen ”${u.namn}”: ${describeRutin(u)}`;
  }

  private addRutin(u: RutinUtkast): Rutin {
    const r: Rutin = { ...u, id: id(), pa: true, skapad: Date.now(), antal: 0 };
    (this.p.rutiner ??= []).push(r);
    // Ett tillfälle som redan pågår ska inte köras direkt bara för att rutinen är ny.
    const k = tidsNyckel(r.nar, new Date(), this.today, this.tomorrow, null);
    if (k && r.nar.typ !== 'klockan') (this.p.rutinFired ??= {})[r.id] = k;
    return r;
  }

  private forslagNu(now: Date): Forslag[] {
    const snooze = this.p.forslagSvar ?? {};
    return [
      ...findForslag({ now, today: this.today, tomorrow: this.tomorrow, enheter: this.enhetLage(now), rutiner: this.p.rutiner ?? [], personer: this.peopleViews(now), ute: this.weather?.now ?? null }),
      ...vanor(this.p.starts ?? [], now, this.p.rutiner ?? []),
    ].filter(
      (f) => !(snooze[f.id] > now.getTime()),
    );
  }

  private claudeHub(now: Date): NonNullable<HomeState['claude']> {
    const rutiner = this.p.rutiner ?? [];
    const taken = new Set(rutiner.map((r) => r.namn));
    const n = this.p.notice;
    return {
      hasKey: !!this.cfg.apiKey,
      rutiner: rutiner.map((r) => ({
        id: r.id,
        namn: r.namn,
        ...rutinDelar(r),
        text: describeRutin(r),
        egnaOrd: r.egnaOrd,
        pa: r.pa,
        av: r.av === 'Claude' ? 'Skriven av Claude' : r.av === 'Förslag' ? 'Från ett förslag' : 'Färdig rutin',
        senast: r.senast ? `${new Date(r.senast).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' })} ${hhmm(new Date(r.senast))}` : null,
        antal: r.antal,
      })),
      forslag: this.forslagNu(now).map((f) => ({ id: f.id, rubrik: f.rubrik, sag: f.sag, forslag: f.forslag, ja: f.ja, rutin: f.rutin ? describeRutin(f.rutin) : null })),
      mallar: findMallar(this.enhetLage(now))
        .filter((m) => !taken.has(m.namn))
        .map((m) => ({ id: m.namn, namn: m.namn, text: describeRutin(m) })),
      regler: { maskiner: this.regler().maskiner, tyst: this.regler().tyst, onskemal: [...this.regler().onskemal] },
      fasta: FASTA_REGLER,
      gorInte: CLAUDE_GOR_INTE,
      notice: n && now.getTime() - n.at < (n.who === 'Veckan' ? 14 : 3) * 3600_000 ? { text: n.text, t: hhmm(new Date(n.at)), who: n.who } : null,
      vecka: this.p.vecka ? { text: this.p.vecka.text, nar: new Date(this.p.vecka.at).toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'short' }) } : null,
    };
  }

  private prevPrice: number | null = null;

  /** Varje minut: tidsstyrda rutiner och väntande körningar. */
  private async rutinTick(now: Date): Promise<void> {
    const h = now.getHours();
    const prev = h > 0 ? (this.today?.[h - 1] ?? null) : this.prevPrice;
    const fired = (this.p.rutinFired ??= {});
    const gamla = (this.p.rutiner ?? []).filter((r) => r.engang && new Date(r.skapad).toDateString() !== now.toDateString());
    if (gamla.length) {
      this.p.rutiner = (this.p.rutiner ?? []).filter((r) => !gamla.includes(r));
      for (const r of gamla) this.log(`Rutinen ”${r.namn}” blev aldrig av i går och togs bort.`, `Rutin · ${r.namn}`);
    }
    for (const r of this.p.rutiner ?? []) {
      if (!r.pa) continue;
      const k = tidsNyckel(r.nar, now, this.today, this.tomorrow, prev);
      if (!k || fired[r.id] === k) continue;
      fired[r.id] = k;
      await this.runRutin(r, now, r.nar.typ === 'billigast' ? 'det är nattens billigaste timme' : r.nar.typ === 'klockan' ? `klockan är ${r.nar.tid}` : `elpriset är ${Math.round(this.today?.[h] ?? 0)} öre`);
    }
    const due = (this.p.rutinQueue ?? []).filter((q) => q.at <= now.getTime());
    if (due.length) {
      this.p.rutinQueue = (this.p.rutinQueue ?? []).filter((q) => q.at > now.getTime());
      for (const q of due) {
        const r = (this.p.rutiner ?? []).find((x) => x.id === q.id);
        if (r?.pa) await this.runRutin(r, now, q.reason);
      }
    }
    if (h === 23) this.prevPrice = this.today?.[23] ?? null;
    if (dagsForVeckan(now, this.p.veckaSagd)) void this.veckan(now);
    this.save();
  }

  /** En maskin startade eller blev klar. */
  private async rutinEvent(typ: 'klar' | 'startar' | 'kommer_hem' | 'gar_hemifran', enhet: string): Promise<void> {
    const now = new Date();
    for (const r of this.p.rutiner ?? []) {
      if (!r.pa || r.nar.typ !== typ) continue;
      if (r.nar.typ === 'kommer_hem' || r.nar.typ === 'gar_hemifran') {
        // "någon" träffar varje person men inte händelsen "alla".
        const hit = r.nar.vem === enhet || (r.nar.vem === 'någon' && enhet !== 'alla');
        if (!hit) continue;
        const reason = enhet === 'alla' ? 'alla har gått hemifrån' : `${enhet} ${typ === 'kommer_hem' ? 'kom hem' : 'gick hemifrån'}`;
        await this.runRutin(r, now, reason);
        continue;
      }
      if (r.nar.enhet !== enhet) continue;
      const reason = `${enhet[0].toLowerCase() + enhet.slice(1)} ${typ === 'klar' ? 'blev klar' : 'startade'}`;
      if (r.nar.typ === 'klar' && r.nar.efterMin) {
        (this.p.rutinQueue ??= []).push({ id: r.id, at: now.getTime() + r.nar.efterMin * 60_000, reason: `${reason} för ${r.nar.efterMin} min sedan` });
        this.save();
      } else await this.runRutin(r, now, reason);
    }
  }

  /** Kör en rutin om villkoren stämmer. Returnerar vad som hände, på svenska. */
  private async runRutin(r: Rutin, now: Date, reason: string, force = false): Promise<string> {
    const views = this.deviceViews(now);
    const lage = {
      now,
      priceNow: this.today?.[now.getHours()] ?? null,
      running: (enhet: string) => {
        const d = views.find((x) => x.name === enhet);
        return d ? (d.kind === 'tv' || d.kind === 'hogtalare' ? d.active : d.running) : null;
      },
      personer: this.people.map((p) => p.name),
      hemma: (vem: string) => {
        const p = this.people.find((x) => x.name === vem);
        if (!p) return null;
        const w = this.personWhere(p, now.getTime()).where;
        return w === 'okant' ? null : w === 'hemma';
      },
      ute: this.weather?.now ?? null,
    };
    const who = `Rutin · ${r.namn}`;
    if (!force) {
      const miss = r.om.find((v) => !villkorOk(v, lage));
      if (miss) return 'Villkoren stämde inte, så inget gjordes.';
    }
    const done: string[] = [];
    for (const a of r.gor) done.push(await this.doAtgard(a, who, reason));
    r.senast = now.getTime();
    r.antal += 1;
    if (r.engang) {
      this.p.rutiner = (this.p.rutiner ?? []).filter((x) => x.id !== r.id);
      this.log(`Rutinen ”${r.namn}” var bara för den här gången och togs bort.`, who);
    }
    this.save();
    this.refreshState();
    return done.join(' ');
  }

  private async doAtgard(a: Atgard, who: string, reason: string): Promise<string> {
    const why = ` (för att ${reason})`;
    switch (a.typ) {
      case 'saga': {
        this.p.notice = { text: a.text, at: Date.now(), who };
        const quiet = this.regler().tyst && (new Date().getHours() >= 22 || new Date().getHours() < 7);
        if (this.cfg.sound && !quiet) chime();
        notify(a.text, '');
        this.log(`Panelen sa: ”${a.text}”${why}.`, who);
        return `Panelen sa: ”${a.text}”.`;
      }
      case 'inkop': {
        const item = { id: id(), name: a.sak[0].toUpperCase() + a.sak.slice(1), done: false };
        this.p.shopping.push(item);
        this.log(`${item.name} lades på inköpslistan${why}.`, who, { kind: 'shop', ids: [item.id] });
        return `${item.name} lades på inköpslistan.`;
      }
      case 'timer': {
        const t = this.newTimer(a.namn, a.minuter * 60);
        this.log(`Timern ${t.name} startade${why}.`, who, { kind: 'timer', id: t.id });
        return `Timern ${t.name} startade.`;
      }
      case 'knapp': {
        if (!this.regler().maskiner) {
          this.log(`${a.enhet}: ”${a.knapp}” trycktes inte – husets regler tillåter inte att rutiner styr maskiner${why}.`, who);
          return 'Husets regler stoppade knapptrycket.';
        }
        const views = this.deviceViews(new Date());
        const d = views.find((x) => x.name === a.enhet) ?? findDevice(views, a.enhet);
        const want = a.knapp.toLowerCase();
        const ctl = d?.controls.find((c) => c.label.toLowerCase() === want);
        if (d && ctl?.href) {
          this.visaTryck(d.id, ctl.key, `${reason[0].toUpperCase() + reason.slice(1)}. ${d.name}: ${ctl.label.toLowerCase()}`, ctl.label, ctl.href, who);
          this.log(`Panelen visade knappen ”${ctl.label}” för ${d.name}, som styrs med kortkommando${why}.`, who);
          return `Panelen visar knappen ”${ctl.label}” för ${d.name}.`;
        }
        if (!d || !ctl) {
          const msg = !d ? `${a.enhet} finns inte längre i Hemmet` : `${d.name} hade ingen knapp ”${a.knapp}” just då (${d.state.toLowerCase() || 'okänt läge'})`;
          this.log(`${msg}, så inget gjordes${why}.`, who);
          return msg + '.';
        }
        const err = await this.control(d.id, ctl.key, who);
        if (err) return `${d.name}: ${err}`;
        // Lägg orsak och Ångra på raden som control() skrev.
        const e = this.p.journal[this.p.journal.length - 1];
        const back = OPPOSITE[ctl.key];
        if (e) {
          e.text = e.text.replace(/\.$/, '') + why + '.';
          if (back) e.undo = { kind: 'knapp', deviceId: d.id, key: back };
        }
        return `${d.name}: ${ctl.label}.`;
      }
    }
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
      const f = prisFakta(new Date(), this.today, this.tomorrow, this.tariff());
      if (f.nu === null) return 'Jag har inte fått elpriset än.';
      const disk = f.laster.find((l) => l.key === 'disk');
      return `Spotpriset är ${f.nu} öre/kWh just nu, ungefär ${fmtNum(f.nuTotal! / 100, 2)} kr med moms och nätavgift.${disk ? ` Billigast för disken: ${disk.text}.` : ''}`;
    }
    if (/varm|kall|grader|temperatur/.test(t)) {
      return `Ute är det ${this.state.outdoor === null ? 'okänt' : deg(this.state.outdoor)}. Inne räknar jag med ungefär ${this.state.homeHeat.main}, men det är beräknat: inga givare är anslutna än.`;
    }
    return null;
  }

  private async converse(): Promise<void> {
    const client = new ClaudeClient(this.cfg.apiKey, this.chatModel());
    try {
      // Läsverktyg (elpris, bästa tid) körs direkt; högst några varv.
      for (let turn = 0; turn < 4; turn++) {
        const { text, calls } = await client.step(this.context(new Date()), this.history);
        const reads = calls.filter((c) => READ_ONLY.has(c.name));
        const writes = calls.filter((c) => !READ_ONLY.has(c.name));
        const readResults: BetaToolResultBlockParam[] = [];
        for (const c of reads) {
          const r = await this.run(c);
          readResults.push({ type: 'tool_result', tool_use_id: c.id, content: r.result, is_error: !r.ok });
        }
        if (writes.length) {
          this.pending = writes;
          this.autoResults = readResults;
          this.setConv({ status: 'asking', reply: text, steps: writes.map((c) => this.describe(c)) });
          return;
        }
        if (reads.length) {
          this.history.push({ role: 'user', content: readResults });
          continue;
        }
        this.setConv({ status: 'done', reply: text || 'Okej.', steps: this.lastBatch.length ? this.state.conversation.steps : [] });
        return;
      }
      this.setConv({ status: 'done', reply: 'Jag kom inte fram till något svar. Fråga gärna på ett annat sätt.', steps: [] });
    } catch (err) {
      this.setConv({ status: 'error', reply: friendlyError(err), steps: [] });
      // Ett fel mitt i ska inte lämna en historik som API:t sedan nekar.
      this.history = [];
      this.pending = [];
      this.autoResults = [];
    }
  }

  /**
   * Inför en ny fråga: börja om efter en kvarts tystnad eller vid ny timme (då har läget
   * ändrats), svara på obesvarade ja/nej-frågor och håll historiken kort.
   */
  private prepareHistory(now = new Date()): void {
    if (Date.now() - this.historyAt > 15 * 60_000 || now.getHours() !== this.historyHour) {
      this.history = [];
      this.pending = [];
      this.autoResults = [];
    }
    this.historyAt = Date.now();
    this.historyHour = now.getHours();
    if (this.pending.length) {
      const unanswered: BetaToolResultBlockParam[] = this.pending.map((c) => ({ type: 'tool_result', tool_use_id: c.id, content: 'Familjen svarade inte och frågade något annat. Gör inte detta.' }));
      this.history.push({ role: 'user', content: [...this.autoResults, ...unanswered] });
      this.pending = [];
      this.autoResults = [];
    }
    // Historiken får bara växa (API:t nekar en ändrad början när svaren har tankeblock).
    // Blir samtalet långt börjar vi om, med den senaste frågan och svaret som sammanfattning.
    if (this.history.length > 16) {
      const q = [...this.history].reverse().find((m) => m.role === 'user' && typeof m.content === 'string');
      const a = [...this.history].reverse().find((m) => m.role === 'assistant');
      const svar = a && Array.isArray(a.content) ? textOf(a.content as BetaContentBlock[]) : '';
      this.carry = q ? `(Tidigare i samtalet frågade familjen: "${String(q.content).slice(0, 200)}" och du svarade: "${svar.slice(0, 300)}".)\n` : '';
      this.history = [];
    }
  }

  // ---- larmet ------------------------------------------------------------------
  /** Skicka det nya läget till servern, så att telefonerna ser samma sak. */
  private async syncAlarm(mode: AlarmMode, code: string, wasReal: boolean): Promise<void> {
    try {
      try {
        await this.larm.setMode(mode, code, 'panelen');
      } catch (err) {
        // Koden finns bara på panelen än: lämna över den och försök igen.
        if (err instanceof LarmError && err.status === 403 && /Ingen larmkod/.test(err.message) && this.cfg.alarmCodeHash) {
          await this.larm.setCode(this.cfg.alarmCodeHash);
          await this.larm.setMode(mode, code, 'panelen');
        } else throw err;
      }
      if (mode === 'disarmed' && wasReal) await this.larm.event('avstangt', `Larmet stängdes av med kod på panelen ${hhmm(new Date())}.`);
      this.larmInfo.error = '';
    } catch (err) {
      if (!(err instanceof LarmError && err.status === 404)) this.larmInfo.error = (err as Error).message;
    }
    void this.pollLarm();
  }

  private async pollLarm(): Promise<void> {
    if (this.larmBusy) return;
    this.larmBusy = true;
    this.larmPolledAt = Date.now();
    try {
      const r = await this.larm.get();
      this.larmInfo = { ...this.larmInfo, available: true, error: '', phones: r.phones, events: r.events, codeSet: r.codeSet, owners: (r.telefoner ?? []).map((t) => t.person) };
      if (!r.codeSet && this.cfg.alarmCodeHash) void this.larm.setCode(this.cfg.alarmCodeHash).catch(() => undefined);
      // Någon ändrade läget från telefonen.
      if (r.mode !== this.p.alarm && r.since > this.alarmChangedAt && r.by && r.by !== 'panelen') {
        const label = { disarmed: 'Larmet stängdes av', armed_night: 'Nattlarmet slogs på', armed_away: 'Bortalarmet slogs på' }[r.mode];
        this.p.alarm = r.mode;
        this.alarmChangedAt = r.since;
        this.alarmSince = r.since;
        this.armingUntil = 0;
        this.realAlarm = false;
        this.log(`${label} från ${r.by}.`, 'Telefonen');
        this.save();
        this.update({ alarm: r.mode, alarmEvent: null });
      }
      if (r.siren && this.p.alarm !== 'disarmed') {
        await this.larm.sirenDone().catch(() => undefined);
        if (this.state.alarm !== 'triggered') await this.escalate('någon startade sirenen från telefonen', false);
      }
    } catch (err) {
      const missing = err instanceof LarmError && err.status === 404;
      this.larmInfo = { ...this.larmInfo, available: !missing, error: missing ? '' : (err as Error).message };
    } finally {
      this.larmBusy = false;
      this.refreshState();
    }
  }

  /** Kameran såg rörelse medan det var larmat: inpasseringstid, bild och notis. */
  private async onMotion(image: string): Promise<void> {
    if (this.p.alarm === 'disarmed' || this.armingUntil || this.state.alarm === 'pending' || this.state.alarm === 'triggered') return;
    const t = hhmm(new Date());
    const delay = Math.max(10, this.cfg.entryDelay);
    this.realAlarm = true;
    this.log(`Kameran på panelen såg rörelse ${t}. Bilden skickades till telefonerna.`, 'Larmet');
    this.save();
    this.update({
      alarm: 'pending',
      alarmEvent: {
        title: `Rörelse framför panelen ${t}.`,
        explanation: `Kameran såg någon medan ${this.p.alarm === 'armed_away' ? 'bortalarmet' : 'nattlarmet'} var på. Är det ni: stäng av med koden. Annars larmar panelen och telefonerna får veta.`,
        facts: [
          { t: hhmm(new Date(this.alarmSince)), text: `${this.p.alarm === 'armed_away' ? 'Bortalarmet' : 'Nattlarmet'} slogs på.`, warn: false },
          { t, text: 'Rörelse framför panelen. En bild skickades till telefonerna.', warn: true },
        ],
        countdown: delay,
      },
    });
    try {
      const r = await this.larm.event('rorelse', `Kameran såg rörelse ${t}. Stäng av med koden inom ${delay} s, annars larmar panelen.`, image);
      if (!r.sent) this.log('Ingen telefon har slagit på notiser än (Kopplingar → Larm och telefoner).', 'Larmet');
    } catch (err) {
      this.log(`Bilden kunde inte skickas: ${(err as Error).message}`, 'Larmet');
    }
    this.refreshState();
  }

  /** Larmet går: sirenljud i panelen och notis till telefonerna. */
  private async escalate(why: string, notifyPhones = true): Promise<void> {
    if (this.state.alarm === 'triggered') return;
    this.realAlarm = true;
    if (this.cfg.sound) siren(30);
    this.log(`Larmet gick: ${why}. Sirenljudet spelades i panelen.`, 'Larmet');
    this.save();
    this.update((s) => ({
      alarm: 'triggered',
      alarmEvent: s.alarmEvent
        ? { ...s.alarmEvent, countdown: 0, facts: [...s.alarmEvent.facts, { t: hhmm(new Date()), text: `Larmet gick: ${why}.`, warn: true }] }
        : { title: 'Larmet går.', explanation: `Larmet gick: ${why}.`, facts: [], countdown: 0 },
    }));
    if (notifyPhones) await this.larm.event('larm', `Larmet går hemma (${why}). Öppna för att se bilden.`).catch(() => undefined);
    this.refreshState();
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
      // Morgonbeskedet står kvar; svaret läggs efter det.
      const orig = this.p.brief.text;
      const efter = (t: string) => `${orig} ${t}`.trim();
      this.mut((p) => {
        p.brief = {
          ...p.brief,
          answered: yes ? 'ja' : 'nej',
          proposal: '',
          text: yes ? efter(proposal && this.cfg.apiKey ? 'Jag ordnar det …' : 'Bra.') : orig,
        };
        this.log(`Morgonbeskedets förslag: ${proposal || '–'}. Svar: ${yes ? 'ja' : 'nej'}.`, `${this.cfg.name}, i panelen`);
      });
      if (yes && proposal && this.cfg.apiKey) {
        // Ett ja här räknas som godkännande: kör förslaget direkt via verktygen.
        void (async () => {
          const history: BetaMessageParam[] = [{ role: 'user', content: `Familjen sa ja till ditt förslag: "${proposal}". Gör det nu med verktygen om det går, och svara sedan med en mening om vad som gjordes.` }];
          try {
            const client = new ClaudeClient(this.cfg.apiKey, this.cfg.model);
            for (let round = 0; round < 4; round++) {
              const { text, calls } = await client.step(this.context(new Date()), history);
              if (!calls.length) {
                this.mut((p) => (p.brief.text = efter(text || 'Klart.')));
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
            this.mut((p) => (p.brief.text = efter('Klart – se Dagboken.')));
          } catch (err) {
            this.mut((p) => (p.brief.text = efter(`Det gick inte: ${friendlyError(err)}`)));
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
      if (!e || !canUndo(e, ymd(new Date())) || !this.undoEntry(e)) return;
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
    answerLesson: (yes) => {
      const f = this.vanaNu(new Date());
      if (f) void this.actions.answerForslag?.(f.id, yes ? 'ja' : 'aldrig');
    },
    explainEntry: (eid) => this.explainEntry(eid),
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
      const wasReal = this.realAlarm;
      this.drill = false;
      this.realAlarm = false;
      window.clearTimeout(this.alarmTimer);
      this.p.alarm = mode;
      this.alarmChangedAt = Date.now();
      this.alarmSince = Date.now();
      this.armingUntil = mode === 'armed_away' && this.cfg.exitDelay > 0 ? Date.now() + this.cfg.exitDelay * 1000 : 0;
      const label = { disarmed: 'Larmet stängdes av', armed_night: 'Nattlarmet slogs på', armed_away: 'Bortalarmet slogs på' }[mode];
      const cam = mode !== 'disarmed' && this.cfg.camera && (mode === 'armed_away' || this.cfg.nightCamera);
      this.log(
        `${label}${this.armingUntil ? ` – ${this.cfg.exitDelay} sekunder att gå ut` : ''}.${cam ? ' Kameran på panelen vakar.' : ''}`,
        'Med kod i panelen',
      );
      this.save();
      this.update({ alarm: this.armingUntil ? 'arming' : mode, alarmEvent: null });
      this.refreshState();
      void this.syncAlarm(mode, code, wasReal);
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
    veckan: () => this.veckan(new Date(), true),
    planera: (tvinga) => this.planera(new Date(), !!tvinga),
    setTelefonVem: (nyckel, vem) =>
      this.mut((p) => {
        p.vemTelefon = { ...(p.vemTelefon ?? {}), [nyckel]: vem };
        // Gamla val (äldre än två veckor) rensas bort.
        const gräns = ymd(new Date(Date.now() - 14 * 86_400_000));
        for (const k of Object.keys(p.vemTelefon)) if (k.slice(0, 10) < gräns) delete p.vemTelefon[k];
      }),
    fragaPlan: (fraga) => this.fragaPlan(new Date(), fraga),
    tolkaHandelse: async (text) => {
      if (!this.cfg.apiKey) return null;
      const now = new Date();
      const fakta = `I dag är det ${now.toLocaleDateString('sv-SE', { weekday: 'long' })} ${ymd(now)}.\nFamiljen: ${this.people.map((x) => x.name).join(', ') || 'okänd'}.`;
      diag('ny händelse', text.slice(0, 80));
      try {
        return await new ClaudeClient(this.cfg.apiKey, BRIEF_MODEL).nyHandelse(fakta, text.slice(0, 300));
      } catch (e) {
        diag('ny händelse fel', String(e).slice(0, 200));
        return null;
      }
    },
    planBort: (i) =>
      this.mut((p) => {
        if (p.planering) p.planering.plan.punkter.splice(i, 1);
      }),
    tryckKlar: (tid, gjort) => {
      const t = this.tryck;
      if (!t || t.id !== tid) return;
      this.tryck = null;
      if (gjort) void this.control(t.deviceId, t.key, t.who).then(() => this.save());
      else this.mut(() => this.log(`Knappen ”${t.label}” stängdes utan att tryckas.`, t.who));
      this.refreshState();
    },
    ask: (text, opts) => {
      const where = opts?.rost ? 'Panelen · med rösten' : 'Panelen · fristående läge';
      this.lastBatch = [];
      this.setConv({ status: 'thinking', question: text, reply: '', steps: [], where });
      const local = this.localIntent(text);
      if (!this.cfg.apiKey) {
        if (Array.isArray(local)) {
          this.pending = local;
          this.history = [];
          this.setConv({ status: 'asking', steps: local.map((c) => this.describe(c)) });
        } else {
          this.setConv({
            status: 'done',
            reply: local ?? (/^(när|varje|säg till|påminn|om )/i.test(text.trim()) ? 'Att göra en rutin av egna ord kräver Claude – lägg in en API-nyckel under Inställningar. Under Claude finns färdiga rutiner som du kan slå på direkt.' : null) ?? 'Utan API-nyckel kan jag bara enkla saker: ”timer 5 min”, ”köp mjölk och ägg”, ”vad kostar elen?”. Lägg in en nyckel under Inställningar så kan jag svara på allt.',
          });
        }
        return;
      }
      this.prepareHistory();
      const last = this.history[this.history.length - 1];
      // Efter obesvarade frågor står svaren redan i en user-tur: lägg frågan i samma tur.
      const fraga = opts?.rost ? `(Sagt med rösten) ${text}` : text;
      if (last?.role === 'user' && Array.isArray(last.content)) last.content = [...(last.content as BetaToolResultBlockParam[]), { type: 'text' as const, text: fraga }] as unknown as typeof last.content;
      else this.history.push({ role: 'user', content: this.carry + fraga });
      this.carry = '';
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
      this.autoResults = [];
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
        if (n && !p.shopping.some((x) => !x.done && x.name.toLowerCase() === n.toLowerCase())) p.shopping.push({ id: id(), name: n[0].toUpperCase() + n.slice(1), done: false });
      }),
    clearDoneShop: () => this.mut((p) => (p.shopping = p.shopping.filter((x) => !x.done))),
    addEvent: (date, time, title, extra) =>
      this.mut((p) => {
        const nya = this.skapaHandelser(date, time, title, extra);
        if (!nya.length) return;
        p.events.push(...nya);
        this.log(`”${nya[0].title}” lades in i kalendern${this.serieText(nya)}.`, 'I panelen', { kind: 'event', id: nya[0].id });
      }),
    updateEvent: (eid, ny) => {
      const gammal = this.p.events.find((e) => e.id === eid);
      if (!gammal) return;
      const gamla = gammal.serie ? this.p.events.filter((e) => e.serie === gammal.serie) : [gammal];
      const nya = this.skapaHandelser(ny.date, ny.time, ny.title, { end: ny.end, vem: ny.vem, tillDatum: ny.tillDatum, varjeVecka: ny.varjeVecka, plats: gammal.plats, notering: gammal.notering });
      if (!nya.length) return;
      this.p.events = [...this.p.events.filter((e) => !gamla.includes(e)), ...nya];
      const lid = this.log(`”${nya[0].title}” ändrades i kalendern${this.serieText(nya)}.`, 'I panelen', { kind: 'eventAter', events: gamla, bort: nya.map((e) => e.id) });
      this.save();
      this.refreshState();
      return lid;
    },
    removeEvent: (eid, omfang = 'alla') => {
      const e = this.p.events.find((x) => x.id === eid);
      if (!e) return;
      const bort = !e.serie || omfang === 'en' ? [e] : this.p.events.filter((x) => x.serie === e.serie && (omfang === 'alla' || x.date >= e.date));
      this.p.events = this.p.events.filter((x) => !bort.includes(x));
      const antal = bort.length > 1 ? ` (${bort.length} ${e.upprepa ? 'gånger' : 'dagar'})` : e.serie ? ` den ${Number(e.date.slice(8))}/${Number(e.date.slice(5, 7))}` : '';
      const lid = this.log(`”${e.title}” togs bort ur kalendern${antal}.`, 'I panelen', { kind: 'eventAter', events: bort, bort: [] });
      this.save();
      this.refreshState();
      return lid;
    },
    sparaLakemedel: (l) => {
      const fanns = (this.p.lakemedel ?? []).some((x) => x.id === l.id);
      return this.lmAndra(`${genitiv(this.personNamn(l.person))} ${l.namn} ${fanns ? 'ändrades' : 'lades till'} i läkemedelskollen.`, (p) => {
        p.lakemedel = fanns ? (p.lakemedel ?? []).map((x) => (x.id === l.id ? l : x)) : [...(p.lakemedel ?? []), { ...l, id: l.id || id() }];
      });
    },
    taBortLakemedel: (lid) => {
      const l = (this.p.lakemedel ?? []).find((x) => x.id === lid);
      return this.lmAndra(`${l ? `${genitiv(this.personNamn(l.person))} ${l.namn}` : 'Ett läkemedel'} togs bort ur läkemedelskollen.`, (p) => {
        p.lakemedel = (p.lakemedel ?? []).filter((x) => x.id !== lid);
      });
    },
    hamtatUt: (lid, pris) => {
      const l = (this.p.lakemedel ?? []).find((x) => x.id === lid);
      if (!l) return '';
      const idag = ymd(new Date());
      const ny = hamtatUt(l, idag);
      const kvar = ny.uttagKvar === null ? '' : ny.uttagKvar === 0 ? ' Det var sista uttaget: förnya receptet i god tid.' : ` ${ny.uttagKvar} uttag kvar.`;
      return this.lmAndra(`${genitiv(this.personNamn(l.person))} ${l.namn} hämtades ut och räcker till ${kortDatum(lmStatus(ny, idag).slut)}.${kvar}`, (p) => {
        p.lakemedel = (p.lakemedel ?? []).map((x) => (x.id === lid ? ny : x));
        if (pris) p.hogkostnad = hkKop(p.hogkostnad ?? [], l.person, pris, idag);
      });
    },
    sparaLakemedelFlera: (lista, skydd) =>
      this.lmAndra(`Läkemedelskollen uppdaterades från en skärmbild: ${[...lista.map((l) => `${genitiv(this.personNamn(l.person))} ${l.namn}`), ...skydd.map((h) => `högkostnadsskyddet (${h.namn})`)].join(', ')}.`, (p) => {
        for (const l of lista) {
          const fanns = (p.lakemedel ?? []).some((x) => x.id === l.id);
          p.lakemedel = fanns ? (p.lakemedel ?? []).map((x) => (x.id === l.id ? l : x)) : [...(p.lakemedel ?? []), { ...l, id: l.id || id() }];
        }
        for (const h of skydd) {
          const fanns = (p.hogkostnad ?? []).some((x) => x.id === h.id);
          p.hogkostnad = fanns ? (p.hogkostnad ?? []).map((x) => (x.id === h.id ? h : x)) : [...(p.hogkostnad ?? []), { ...h, id: h.id || id() }];
        }
      }),
    sparaHogkostnad: (h) =>
      this.mut((p) => {
        const fanns = (p.hogkostnad ?? []).some((x) => x.id === h.id);
        p.hogkostnad = fanns ? (p.hogkostnad ?? []).map((x) => (x.id === h.id ? h : x)) : [...(p.hogkostnad ?? []), { ...h, id: h.id || id() }];
      }),
    taBortHogkostnad: (hid) =>
      this.mut((p) => {
        p.hogkostnad = (p.hogkostnad ?? []).filter((x) => x.id !== hid);
      }),
    glomLmForslag: () =>
      this.mut((p) => {
        delete p.lmForslag;
        delete p.lmFel;
      }),
    setLmNotis: (on) =>
      this.mut((p) => {
        p.lmNotis = on;
      }),
    lasLakemedel: async (ids) => {
      if (!this.cfg.apiKey) return 'Claude behöver en nyckel under Inställningar för att läsa bilder.';
      const saker = kokMod.kokSaker().filter((x) => ids.includes(x.id));
      const bilder = (await Promise.all(saker.filter((x) => x.typ === 'bild' && x.bild).slice(0, 8).map((x) => bildSomJpeg(x.bild!.id)))).filter((b): b is string => !!b);
      const text = saker.filter((x) => x.typ !== 'bild').map((x) => [x.titel, x.text, x.sida?.text].filter(Boolean).join('\n')).join('\n\n---\n\n');
      if (!bilder.length && !text.trim()) return 'Bilderna gick inte att hämta.';
      diag('läkemedel läser', `${bilder.length} bilder · ${text.length} tecken text`);
      try {
        const svar = await new ClaudeClient(this.cfg.apiKey, this.cfg.model).lakemedel(bilder, text, lmUppgift(ymd(new Date()), this.people.map((p) => p.name)));
        const r = tolkaLmBild(svar);
        diag('läkemedel svar', r ? `${r.lakemedel.length} läkemedel${r.hogkostnad ? ' · högkostnadsskydd' : ''}` : 'kunde inte läsas');
        return r ?? 'Claude hittade inga läkemedel i bilden.';
      } catch (e) {
        diag('läkemedel fel', String(e).slice(0, 200));
        return e instanceof Error ? e.message : 'Claude kunde inte läsa bilden.';
      }
    },
    setKomIhagNotis: (on) =>
      this.mut((p) => {
        p.komIhagNotis = on;
        // Slås det på efter 19.30 börjar det i morgon kväll, så att ingen notis går iväg direkt.
        const n = new Date();
        if (on && n.getHours() * 60 + n.getMinutes() >= 19 * 60 + 30) p.komIhagSkickad = ymd(n);
      }),
    taBortITelefon: async (e) => {
      try {
        const r = await this.hem.tabort(e.date, e.time, e.title);
        const namn = r.telefoner.map((x) => x.name);
        const gamla = r.telefoner.filter((x) => x.v < 3).map((x) => x.name);
        const vems = (n: string[]) => n.map((x) => (/[sxz]$/i.test(x) ? x : `${x}s`)).join(' och ');
        this.hemData = { ...this.hemData!, tabort: [...(this.hemData?.tabort ?? []), ...r.telefoner.map((x) => ({ date: e.date, time: e.time, title: e.title, at: Date.now(), person: x.id }))] };
        const lid = this.log(`”${e.title}” tas bort i ${vems(namn)} telefon nästa gång Synka hemmet körs.`, 'I panelen', { kind: 'tabortTel', date: e.date, time: e.time, title: e.title });
        this.save();
        this.refreshState();
        const text = gamla.length
          ? `”${e.title}” tas bort när ${vems(gamla)} genväg är uppdaterad (Kopplingar › Telefonerna). Den syns inte här under tiden.`
          : `”${e.title}” tas bort i ${vems(namn)} telefon nästa gång Synka hemmet körs. Telefonen frågar först.`;
        return { text, lid };
      } catch (err) {
        return err instanceof Error ? err.message : 'Det gick inte att nå servern.';
      }
    },
    doljHandelse: (nyckel, titel) => {
      const gräns = ymd(new Date(Date.now() - 14 * 86_400_000));
      this.p.dolda = Object.fromEntries(Object.entries(this.p.dolda ?? {}).filter(([k]) => k.slice(0, 10) >= gräns));
      this.p.dolda[nyckel] = Date.now();
      const lid = this.log(`”${titel}” döljs på panelen (finns kvar i telefonen).`, 'I panelen', { kind: 'visa', nyckel });
      this.save();
      this.refreshState();
      return lid;
    },
    setEventVem: (eid, vem) =>
      this.mut((p) => {
        const e = p.events.find((x) => x.id === eid);
        if (!e) return;
        const ids = vem.filter((v) => this.people.some((x) => x.id === v));
        if (ids.length) e.vem = ids;
        else delete e.vem;
      }),
    refresh: () => {
      void this.fetchAll();
    },
    recheck: (what) => {
      void this.pollHalsa();
      if (what === 'spotify') void this.pollMusic(true);
      else if (what === 'smartthings') void this.pollSmartThings(true);
      else if (what === 'defa') void this.pollDefa(true);
      else if (what === 'kia') void this.pollKia(true);
      else if (what === 'trafikverket') void this.pollResa();
      else if (what === 'ps') void this.pollPs();
      else {
        void this.pollPlats();
        void this.pollHem();
      }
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
    moveDevice: (did, room) =>
      this.mut((p) => {
        const d = (p.devices ?? []).find((x) => x.id === did);
        if (!d || d.room === room) return;
        const from = d.room;
        d.room = room.trim();
        this.log(`${d.name} flyttades${from ? ` från ${from}` : ''} till ${d.room || 'utan rum'}.`, 'I panelen');
      }),
    renameRoom: (from, to) => {
      const name = to.trim();
      if (!name || name === from) return;
      renameRoomLayout(from, name);
      this.mut((p) => {
        for (const d of p.devices ?? []) if (d.room === from) d.room = name;
        this.log(`Rummet ${from} heter nu ${name}.`, 'I panelen');
      });
    },
    applyHomePlan: (plan) => this.applyHomePlan(plan, 'I panelen'),
    removeDevice: (did) =>
      this.mut((p) => {
        const d = (p.devices ?? []).find((x) => x.id === did);
        if (!d) return;
        p.devices = (p.devices ?? []).filter((x) => x.id !== did);
        if (d.kiaId) p.kiaIgnored = [...new Set([...(p.kiaIgnored ?? []), d.kiaId])];
        if (d.stId) p.stIgnored = [...new Set([...(p.stIgnored ?? []), d.stId])];
        if (d.defaId) p.defaIgnored = [...new Set([...(p.defaIgnored ?? []), d.defaId])];
        if (d.via === 'ps') p.psIgnored = true;
        if (p.running) delete p.running[did];
        this.log(`${d.name} togs bort från Hemmet.`, 'I panelen');
      }),
    deviceControl: (did, key) => this.control(did, key, 'I panelen'),
    claudeServer: async (on) => {
      try {
        if (!on) {
          await this.fetcher('/claude/nyckel', { method: 'DELETE' });
          await this.pollClaudeServer();
          return 'Nyckeln är borttagen från servern.';
        }
        if (!this.cfg.apiKey) return '!Lägg in Claude-nyckeln under Inställningar först.';
        const res = await this.fetcher('/claude/nyckel', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: this.cfg.apiKey, model: 'claude-opus-5-5' }) });
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) return '!' + (d.error ?? `Servern svarade ${res.status}.`);
        this.mut(() => this.log('Claude-nyckeln lades på panelens server för reseplanering.', 'I panelen'));
        await this.pollClaudeServer();
        return 'Klart. Reseplanering med Claude fungerar nu på panelen och i telefonerna.';
      } catch {
        return '!Ingen kontakt med panelens server.';
      }
    },
    tripAdvice: async (facts) => {
      if (!this.cfg.apiKey) return null;
      try {
        return await new ClaudeClient(this.cfg.apiKey, this.cfg.model).trip(facts);
      } catch {
        return null;
      }
    },
    deviceControlWithCode: async (did, key, code) => {
      if (!this.cfg.alarmCodeHash) return 'Välj en kod under Inställningar först.';
      if (!(await checkCode(code, this.cfg.alarmCodeHash))) {
        this.mut(() => this.log('Fel kod angavs för ett lås.', 'I panelen'));
        return 'Fel kod.';
      }
      return this.control(did, key, 'Med kod i panelen', true);
    },
    motion: (image) => void this.onMotion(image),
    vaktStatus: (text, ok) => {
      if (this.camStatus.text === text && this.camStatus.ok === ok) return;
      this.camStatus = { text, ok };
      if (!ok && this.p.alarm !== 'disarmed' && /tillåten|kunde inte|ger inte/.test(text)) this.log(text, 'Larmet');
      this.refreshState();
    },
    findPhone: async (pid) => {
      const p = this.people.find((x) => x.id === pid);
      const name = p?.name ?? 'Telefonen';
      try {
        const r = await this.larm.find(pid, this.cfg.name || 'panelen');
        this.mut(() => this.log(`Panelen fick ${name}s telefon att låta.`, 'I panelen'));
        return `Det plingar nu i ${name}s telefon${r.sent > 1 ? 'er' : ''}.`;
      } catch (err) {
        return '!' + (err as Error).message;
      }
    },
    shortcutUrls: async (pid) => {
      try {
        return await this.hem.shortcut(pid);
      } catch (err) {
        return (err as Error).message;
      }
    },
    saveVack: async (v) => {
      try {
        const r = await this.hem.saveAlarm(v);
        const n = r.vack;
        this.mut(() => this.log(`Väckarklockan ${n.time}${n.label ? ' (' + n.label + ')' : ''} ${v.id ? 'ändrades' : 'ställdes'}${n.next ? ', ringer ' + whenText(n.next, Date.now()) : ''}.`, 'I panelen'));
        await this.pollHem();
        return '';
      } catch (err) {
        return (err as Error).message;
      }
    },
    removeVack: async (vid) => {
      await this.hem.removeAlarm(vid).catch(() => undefined);
      await this.pollHem();
    },
    stopVack: async (vid, snooze) => {
      const v = this.hemData?.vack.find((x) => x.id === vid);
      if (v && this.hemData) v.ring = null; // tyst direkt, servern hinner ikapp
      this.refreshState();
      await this.hem.stop(vid, snooze).catch(() => undefined);
      if (v) this.mut(() => this.log(snooze ? `Väckarklockan snoozar 9 minuter.` : `Väckarklockan ${v.time} stängdes av.`, 'I panelen'));
      await this.pollHem();
    },
    skipVack: async (vid) => {
      await this.hem.skip(vid).catch(() => undefined);
      await this.pollHem();
    },
    testVack: async (v) => {
      if (!v.sound || v.sound.kind === 'ton' || !v.speaker) {
        wakeTone(v.sound?.kind === 'ton' ? v.sound.ton : 'mjuk', 0.8);
        return '';
      }
      // Provet sparas som en avstängd väckarklocka och tas bort efteråt.
      try {
        const r = await this.hem.saveAlarm({ ...v, id: undefined, on: false, label: 'Prov' });
        try {
          await this.hem.test(r.vack.id);
          window.setTimeout(() => void this.hem.stop(r.vack.id, false, true).finally(() => void this.hem.removeAlarm(r.vack.id).then(() => this.pollHem())), 12_000);
          return '';
        } catch (err) {
          await this.hem.removeAlarm(r.vack.id).catch(() => undefined);
          return (err as Error).message;
        }
      } catch (err) {
        return (err as Error).message;
      }
    },
    notifyPhones: async (title, body) => {
      try {
        const r = await this.larm.notify(title, body);
        this.mut(() => this.log(`Utrop till telefonerna: ”${body}” (${r.sent} fick det).`, 'I panelen'));
        return r.sent;
      } catch (err) {
        return (err as Error).message;
      }
    },
    larmImage: (eid) => this.larm.imageUrl(eid),
    kiaLogin: async (email, password, pin) => {
      try {
        const r = await this.kia.login(email, password, pin);
        this.kiaInfo = { ...this.kiaInfo, configured: true, error: '' };
        this.log('Bilen kopplades till panelen via Kia Connect.', 'I panelen');
        this.save();
        await this.pollKia(true, true);
        return r.vehicles.length ? `Klart. ${r.vehicles.map((v) => v.name).join(', ')} finns nu i Hemmet och på kartan.` : 'Inloggat, men Kia visar ingen bil på kontot.';
      } catch (err) {
        return '!' + (err as Error).message;
      }
    },
    kiaLogout: async () => {
      try {
        await this.kia.logout();
      } catch {
        /* redan utloggat */
      }
      this.kiaStatus = {};
      this.log('Kia Connect kopplades från.', 'I panelen');
      await this.pollKia(true);
    },
    addPerson: async (name, color) => {
      try {
        const p = await this.plats.add(name, color);
        this.log(`${p.name} lades till i familjen. Positionen delas först om ${p.name} slår på det i en egen telefon.`, 'I panelen');
        await this.pollPlats();
        return { id: p.id, url: p.url ?? '' };
      } catch (err) {
        return (err as Error).message;
      }
    },
    personUrl: async (pid) => (await this.plats.get(pid)).url ?? '',
    linkPresence: async (pid, sid) => {
      try {
        await this.plats.patch(pid, { stId: sid });
        await this.pollPlats();
        void this.pollSmartThings();
        return null;
      } catch (err) {
        return (err as Error).message;
      }
    },
    removePerson: async (pid) => {
      const p = this.people.find((x) => x.id === pid);
      await this.plats.remove(pid).catch(() => undefined);
      if (p) this.log(`${p.name} togs bort från Platser, med sin senaste position.`, 'I panelen');
      await this.pollPlats();
    },
    forgetPosition: async (pid) => {
      const p = this.people.find((x) => x.id === pid);
      await this.plats.forget(pid).catch(() => undefined);
      if (p) this.log(`${p.name}s senaste position glömdes.`, 'I panelen');
      await this.pollPlats();
    },
    setHome: (lat, lon) => {
      saveSettings({ lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5 });
      this.mut(() => this.log('Hemmets plats sparades på kartan.', 'I panelen'));
      // Servern ska veta direkt, inte först vid nästa hämtning.
      void this.plats.setHome(Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5).then(() => { this.homeSent = ''; void this.pollPlats(); }).catch(() => undefined);
    },
    setClaudeSeesPlaces: (on) =>
      this.mut((p) => {
        p.claudeSeesPlaces = on;
        this.log(on ? 'Claude får se hur långt bort familjen är.' : 'Claude ser bara om familjen är hemma eller borta.', 'I panelen');
      }),
    presenceChoices: () => this.stPresence,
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
    answerForslag: async (fid, svar) => {
      const now = new Date();
      const f = this.forslagNu(now).find((x) => x.id === fid);
      if (!f) return null;
      const svarMap = (this.p.forslagSvar ??= {});
      if (svar !== 'ja') {
        svarMap[fid] = now.getTime() + (svar === 'aldrig' ? 3650 : 1) * 86_400_000;
        this.log(svar === 'aldrig' ? `Förslaget ”${f.rubrik}” visas inte igen.` : `Förslaget ”${f.rubrik}” väntar till i morgon.`, 'I panelen');
        this.save();
        this.refreshState();
        return null;
      }
      const who = 'Claude · efter ert ja';
      let msg: string | null = null;
      if (f.direkt) msg = await this.doAtgard(f.direkt, who, `ni sa ja till förslaget ”${f.rubrik}”`);
      if (f.rutin) {
        const r = this.addRutin(f.rutin);
        this.log(`Rutinen ”${r.namn}” sparades: ${describeRutin(r)}`, who, { kind: 'rutin', id: r.id });
      }
      svarMap[fid] = now.getTime() + 86_400_000;
      this.save();
      this.refreshState();
      return msg;
    },
    addMall: (mid) =>
      this.mut(() => {
        const m = findMallar(this.enhetLage(new Date())).find((x) => x.namn === mid);
        if (!m) return;
        const r = this.addRutin(m);
        this.log(`Rutinen ”${r.namn}” lades till: ${describeRutin(r)}`, 'I panelen', { kind: 'rutin', id: r.id });
      }),
    toggleRutin: (rid) =>
      this.mut(() => {
        const r = (this.p.rutiner ?? []).find((x) => x.id === rid);
        if (!r) return;
        r.pa = !r.pa;
        this.log(`Rutinen ”${r.namn}” ${r.pa ? 'slogs på' : 'stängdes av'}.`, 'I panelen');
      }),
    removeRutin: (rid) =>
      this.mut(() => {
        const r = (this.p.rutiner ?? []).find((x) => x.id === rid);
        if (!r) return;
        this.p.rutiner = (this.p.rutiner ?? []).filter((x) => x.id !== rid);
        this.p.rutinQueue = (this.p.rutinQueue ?? []).filter((q) => q.id !== rid);
        this.log(`Rutinen ”${r.namn}” togs bort.`, 'I panelen');
      }),
    runRutin: async (rid) => {
      const r = (this.p.rutiner ?? []).find((x) => x.id === rid);
      if (!r) return 'Rutinen finns inte.';
      return this.runRutin(r, new Date(), 'någon tryckte Prova nu', true);
    },
    setRegel: (key, on) =>
      this.mut(() => {
        this.regler()[key] = on;
        const label = key === 'maskiner' ? 'Rutiner får styra maskiner' : 'Tysta timmar 22–07';
        this.log(`Husets regel ändrades: ${label} – ${on ? 'ja' : 'nej'}.`, 'I panelen');
      }),
    addOnskemal: (text) =>
      this.mut(() => {
        const t = text.trim();
        if (!t) return;
        this.regler().onskemal.push(/[.!?]$/.test(t) ? t : t + '.');
        this.log(`Nytt önskemål till Claude: ”${t}”`, 'I panelen');
      }),
    removeOnskemal: (index) =>
      this.mut(() => {
        const [t] = this.regler().onskemal.splice(index, 1);
        if (t) this.log(`Önskemålet ”${t.replace(/\.$/, '')}” togs bort.`, 'I panelen');
      }),
    dismissNotice: () => this.mut((p) => (p.notice = null)),
    claudeContext: () => this.context(new Date()),
    music: (cmd, arg, device) => this.musicCmd(cmd, arg, device),
    musicPlaylists: (): Promise<SpotifyPlaylist[]> => this.spotify.playlists(),
    musicPlay: (opts, device) => this.musicPlay(opts, device),
    musicQueue: async (uri, device) => {
      try {
        await this.spotify.queue(uri, device);
        return '';
      } catch (err) {
        return (err as Error).message;
      }
    },
    musicWakeTv: (stId) => this.wakeTv(stId),
    musicPanelStart: async () => {
      // Startas i trycket: radion tystnar, spelaren låses upp innan något väntas in.
      this.radio.stop();
      const r = await this.panelSpotify.start(0.7);
      if ('error' in r) return r.error;
      try {
        await this.spotify.transfer(r.id, true);
      } catch (err) {
        // Inget att flytta (inget har spelats på kontot): panelen är ändå vald.
        if (!(err instanceof SpotifyError && err.status === 404)) return (err as Error).message;
      }
      this.log('Spotify spelar i panelen.', 'Musik, i panelen');
      this.devicesAt = 0;
      window.setTimeout(() => void this.pollMusic(), 1500);
      return '';
    },
    spotifyApi: () => this.spotify,
    radioPlay: (id) => {
      const st = STATIONS.find((s) => s.id === id);
      if (!st) return;
      this.radio.play(st);
      // Bara en sak i taget: låter Spotify i en högtalare pausas den.
      if (this.music.now?.playing) void this.musicCmd('pause');
    },
    radioStop: () => this.radio.stop(),
    radioVolume: (v) => this.radio.setVolume(v),
    radioAirplay: () => this.radio.showAirplay(),
    radioOnAir: () => void this.radio.refreshOnAir(),
    spotifySetup: async (clientId) => {
      try {
        await this.spotify.setClientId(clientId);
        this.musicBusy = false;
        await this.pollMusic(true);
        return '';
      } catch (err) {
        return (err as Error).message;
      }
    },
    spotifyLogout: async () => {
      try {
        await this.spotify.logout();
      } catch {
        /* redan utloggat */
      }
      this.music = { ...this.music, connected: false, now: null, devices: [] };
      this.log('Spotify loggades ut.', 'I panelen');
      this.refreshState();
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
      const hash = await hashCode(newCode);
      saveSettings({ alarmCodeHash: hash });
      this.mut(() => this.log('Larmkoden ändrades.', 'I panelen'));
      // Servern behöver koden för att telefonen ska kunna stänga av larmet.
      void this.larm.setCode(hash, oldCode).then(() => (this.larmInfo.codeSet = true)).catch(() => undefined);
      return true;
    },
  };
}
