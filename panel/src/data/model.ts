// Panelens datamodell. Både demoläget och Home Assistant-läget fyller i samma form,
import type { Hogkostnad, HkStatus, Lakemedel, LmBild, LmStatus } from './lakemedel';
import type { KomIhag, NyHandelse, Plan, PlanDag, PlanSvar } from './planering';
// så vyerna vet inte varifrån datan kommer.

import type { Device, DeviceKind, DeviceVia } from './devices';

export type AlarmMode = 'disarmed' | 'armed_night' | 'armed_away';
export type AlarmState = AlarmMode | 'arming' | 'pending' | 'triggered' | 'unknown';

export interface Light {
  id: string;
  name: string;
  on: boolean;
  level: number; // 0–100
}

export interface Room {
  key: string;
  name: string;
  temp: number | null;
  target: number | null;
  warm: boolean; // kallare än det ska vara → accentfärg
  lamps: string;
  lightIds: string[];
  level: number; // 0, 30, 70, 100 (närmaste)
  media: string;
  playing: boolean;
  hasMedia: boolean;
  climate: string;
  status: string;
  hint?: string;
  summary: string;
  isMachines?: boolean;
}

export interface Machine {
  name: string;
  state: string;
  note: string;
  /** Enhet i registret (fristående läge) – visar knappar. */
  deviceId?: string;
  controls?: DeviceControl[];
  warn?: boolean;
}

export interface DeviceControl {
  key: string;
  label: string;
  /** Kortkommando: öppnas som länk direkt på tryck. */
  href?: string;
  primary?: boolean;
  /** Kräver panelens kod (lås). Rutiner och Claude kan aldrig trycka på den. */
  code?: boolean;
}

/** En maskin eller ett föremål i registret, färdigt att visa. */
export interface DeviceView extends Device {
  kindLabel: string;
  viaLabel: string;
  state: string;
  note: string;
  warn: boolean;
  running: boolean;
  /** På eller i bruk just nu (tv på, bil ansluten). */
  active: boolean;
  controls: DeviceControl[];
  service: string | null;
  serviceDue: boolean;
  /** Vad som inte går att se eller styra, ärligt. */
  limits: string;
  meter: { value: number | null; label: string } | null;
  /** Visas bland favoriterna på Hem. */
  favorite?: boolean;
  /** Var enheten står, för sådant som rör sig (bilen). */
  geo?: { lat: number; lon: number; at: number | null; text: string } | null;
}

export interface DefaInfo {
  configured: boolean;
  /** Maskerat nummer, t.ex. "+46 … 67". */
  phone: string | null;
  /** En sms-kod har skickats och väntar. */
  pending: boolean;
  error: string;
  available: boolean;
  connectors: number;
}

/** Musiken via Spotify Connect. */
export interface MusicInfo {
  /** Finns servern alls (publicerad panel)? */
  available: boolean;
  configured: boolean;
  connected: boolean;
  user: string;
  redirect: string;
  error: string;
  now: import('./spotify').SpotifyNow | null;
  devices: import('./spotify').SpotifyDevice[];
  /** Högtalare Spotify sett förut men som sover nu (Nest och tv syns bara en stund). */
  sleeping?: import('./spotify').SpotifyDevice[];
  /** När now hämtades, för att räkna förloppet mellan hämtningarna. */
  fetchedAt?: number;
  /** Samsung-tv som kan väckas med Spotify via SmartThings. */
  tvs?: { stId: string; name: string }[];
  /** Inloggningen saknar behörigheter (spara, spellistor, spela i panelen). */
  relogin?: boolean;
  /** Panelen som egen Spotify-högtalare (Web Playback SDK). */
  panel?: { state: 'av' | 'laddar' | 'redo' | 'fel'; error: string; deviceId: string; buttonsVolume: boolean };
}

export interface SmartThingsInfo {
  configured: boolean;
  kind: 'pat' | 'oauth' | null;
  oauth: boolean;
  /** När en personlig token slutar gälla (ms), om känt. */
  expires: number | null;
  error: string;
  /** Finns servern alls (publicerad panel)? */
  available: boolean;
}

export interface StChoice {
  id: string;
  label: string;
  kind: DeviceKind;
  kindLabel: string;
  /** Namnet på enheten i panelen som redan är kopplad hit. */
  linkedTo?: string;
}

export type DeviceInput = Omit<Device, 'id'> & { id?: string };
export type { Device, DeviceKind, DeviceVia };

export interface NowItem {
  name: string;
  value: string;
  note: string;
}

export interface Check {
  id: string;
  text: string;
  ok: boolean;
  action?: string;
}

export interface SecurityGroup {
  label: string;
  value: string;
  warn: boolean;
}

export interface HeatMode {
  key: string;
  label: string;
  hint: string;
}

export interface HeatRoom {
  name: string;
  rule: string;
  now: string;
  warm: boolean;
}

/** Ett förbrukningsförslag från värmestyrningen (heatplan/insights.py). */
export interface UsageSuggestion {
  id: string;
  kind: 'sanka' | 'flytta' | 'varning' | 'mata';
  title: string;
  text: string;
  kwhYear: number | null;
  krYear: number | null;
  where: 'familjen' | 'pumpen';
}

export interface Usage {
  learning: boolean;
  days: number;
  text: string;
  suggestions: UsageSuggestion[];
  weekKwh: number | null;
  weekKr: number | null;
  trendPct: number | null;
  /** Tappvatten per timme på dygnet (kWh värme), 24 värden. */
  hwProfile: number[];
  done: { id: string; title: string; at: string; pct: number | null }[];
}

export interface HeatPlan {
  mode: string;
  modes: HeatMode[];
  codes: string; // 24 tecken: n p s v, timme 0–23
  prices: (number | null)[]; // 24 st, öre/kWh
  nowHour: number;
  text: string;
  aria: string;
  low: string;
  cost: number | null;
  baseline: number | null;
  savedMonth: number | null;
  status: string; // aktiv | väntar | av | ångrad | skuggläge
  approved: boolean;
  shadow: boolean;
  rooms: HeatRoom[];
  note?: string;
  usage?: Usage;
}

export interface LakemedelVy {
  rader: { l: Lakemedel; s: LmStatus; namn: string; farg: string }[];
  skydd: { h: Hogkostnad; s: HkStatus; namn: string }[];
  /** Familjens personer att välja bland. */
  personer: { id: string; name: string; color: string }[];
  /** Hur många som behöver göras något med (hämta ut eller förnya). */
  attGora: number;
  notis: boolean;
  /** Claude kan läsa skärmbilder (nyckel finns). */
  kanLasa: boolean;
  /** Claude läser just nu av något som delats från apoteket eller 1177. */
  laser?: string;
  /** Det Claude läst av själv ur en delad apotekssida eller skärmbild, att granska. */
  forslag?: { bild: LmBild; titel: string; at: number };
  /** Det delade gick inte att läsa av, och varför. */
  fel?: string;
}

export interface Planering {
  dagar: PlanDag[];
  plan: Plan;
  /** Vem som skrev planen: Claude, eller panelen själv (ingen nyckel, eller Claude svarade inte). */
  av: 'claude' | 'panel';
  at: number;
  arbetar: boolean;
  /** Kalendern har ändrats sedan Claude tittade. */
  inaktuell: boolean;
  claude: boolean;
  /** Telefonernas kalendrar: när de senast synkade och hur många händelser de skickade. */
  telefoner: { namn: string; farg: string; at: number | null; antal: number }[];
  /** Namn i kalendern som inte är tillagda i familjen än (visas med egen färg och kan läggas till). */
  nya: { namn: string; farg: string }[];
  /** Kvällen före (från 16): det att tänka på inför i morgon. */
  komIhag: KomIhag | null;
  /** Kom ihåg skickas som notis till telefonerna 19.30, och om det redan gjorts i kväll. */
  komIhagNotis: boolean;
  komIhagSkickad: boolean;
}

export interface CalEvent {
  time: string;
  title: string;
  id?: string;
  /** Från någons telefon (via Genvägen): personens färg och namn. Kan inte tas bort i panelen. */
  color?: string;
  who?: string;
  /** Panelens egna händelser: vilka i familjen de gäller (id), med färgerna i samma ordning. */
  vem?: string[];
  colors?: string[];
}

export interface Timer {
  id: string;
  name: string;
  remaining: number; // sekunder
  paused: boolean;
}

export interface ShopItem {
  id: string;
  name: string;
  done: boolean;
}

export interface JournalEntry {
  id: string;
  t: string;
  text: string;
  who: string;
  canUndo: boolean;
}

export interface Permission {
  id: string;
  name: string;
  on: boolean;
}

export interface Lesson {
  text: string;
  yes: string;
}

export interface HealthIssue {
  id: string;
  text: string;
  action: string;
}

export interface Conversation {
  status: 'idle' | 'listening' | 'thinking' | 'asking' | 'done' | 'error';
  question: string;
  reply: string;
  steps: string[];
  where: string;
}

export interface AlarmEvent {
  title: string;
  explanation: string;
  facts: { t: string; text: string; warn: boolean }[];
  countdown: number | null; // sekunder till sirenen
}

export type Source = 'demo' | 'ha' | 'local';

/** Status för en datakälla i fristående läge (visas under Enheter). */
export interface SourceStatus {
  name: string;
  state: string;
  ok: boolean;
}

export interface RutinView {
  id: string;
  namn: string;
  nar: string;
  om: string;
  gor: string;
  text: string;
  egnaOrd: string;
  pa: boolean;
  av: string;
  senast: string | null;
  antal: number;
}

export interface ForslagView {
  id: string;
  rubrik: string;
  sag: string;
  forslag: string;
  ja: string;
  /** Rutinen som skapas vid ja, i klartext. */
  rutin: string | null;
}

/** Claude-hubben: rutiner, förslag, husets regler. Finns i fristående läge. */
export interface ClaudeHub {
  hasKey: boolean;
  rutiner: RutinView[];
  forslag: ForslagView[];
  mallar: { id: string; namn: string; text: string }[];
  regler: { maskiner: boolean; tyst: boolean; onskemal: string[] };
  fasta: string[];
  gorInte: string[];
  /** Det senaste en rutin sa, visas på Hem en stund. */
  notice: { text: string; t: string; who: string } | null;
  /** Senaste veckosammanfattningen. */
  vecka?: { text: string; nar: string } | null;
}

export interface PersonView {
  id: string;
  name: string;
  initial: string;
  color: string;
  where: 'hemma' | 'borta' | 'okant';
  /** "Hemma", "Borta · 3,2 km bort", "Delar inte sin plats än". */
  text: string;
  /** "för 12 min sedan", eller null om ingen position finns. */
  age: string | null;
  batt: number | null;
  pos: { lat: number; lon: number; acc: number | null } | null;
  /** Hemma/borta kommer från SmartThings-appen. */
  presence: boolean;
  /** Kopplad närvaroenhet i SmartThings. */
  stId: string | null;
  /** Telefoner med notiser som hör till personen. */
  phones?: number;
  /** När personens Genväg senast synkade kalender och inköpslista. */
  synkAt?: number | null;
}

/** Väckarklockorna (fristående läge, panelens server). */
export interface VackInfo {
  available: boolean;
  error: string;
  list: import('./hem').Vackning[];
  /** Den som ringer just nu. */
  ringing: import('./hem').Vackning | null;
  /** Panelen spelar själv (ingen högtalare, eller den svarade inte). */
  panelSound: boolean;
}

export interface PlatsInfo {
  available: boolean;
  error: string;
  home: { lat: number; lon: number };
  /** Om Claude får se exakta avstånd (annars bara hemma/borta). */
  claudeSees: boolean;
}

export interface KiaInfo {
  configured: boolean;
  email: string | null;
  error: string;
  available: boolean;
  vehicles: number;
}

/** Larmet i fristående läge: kameravakten, telefonerna och händelserna. */
export interface VaktInfo {
  /** Rörelser räknas (efter utpasseringen). */
  watching?: boolean;
  /** Ska kameran vara igång just nu? */
  camera: boolean;
  sens: 'lag' | 'normal' | 'hog';
  status: string;
  ok: boolean;
  /** Finns larmservern (publicerad panel)? */
  available: boolean;
  error: string;
  phones: string[];
  events: { id: string; at: number; kind: string; text: string; image: boolean; decided?: string }[];
  /** Sekunder kvar att lämna huset (bortalarm), annars null. */
  exitLeft: number | null;
  since: number;
}

export interface RestInfo {
  afterMin: number;
  /** Vilans urtavla: modulär (klocka med rutor) eller enkel. */
  face?: 'modular' | 'simple';
  night: boolean;
  nightFrom: string;
  nightTo: string;
}

/** En resa som pågår, delad från en telefon. */
export interface ActiveTrip {
  id: string;
  namn: string;
  farg: string;
  mal: string;
  hem: boolean;
  eta: number;
  etaLo: number;
  etaHi: number;
  pos: [number, number];
  kvarM: number;
  andel: number;
  hemkomst: { did: string; key: string; label: string }[];
  framme: boolean;
  startad: number;
  at: number;
}

export interface HomeState {
  vakt?: VaktInfo;
  vack?: VackInfo;
  /** Signerade genvägsfiler för telefonerna (Synka hemmet, Handla). */
  genvagar?: { synka: boolean; handla: boolean; plats?: boolean; skicka?: boolean; dela?: boolean };
  rest?: RestInfo;
  kia?: KiaInfo;
  /** Resor som pågår just nu (telefonerna delar dem under navigering). */
  resor?: ActiveTrip[];
  /** Claude på panelens server (reseplanering i telefonen). */
  claudeServer?: { configured: boolean; model: string; available: boolean };
  people?: PersonView[];
  /** Familjeplaneringen (fristående läge): två veckor dag för dag och Claudes förslag. */
  planering?: Planering;
  /** Läkemedelskollen (fristående läge). */
  lakemedel?: LakemedelVy;
  plats?: PlatsInfo;
  claude?: ClaudeHub;
  /** En stor knapp på panelen för något som bara kan köras med ett tryck (kortkommando på iPaden). */
  tryck?: { id: string; text: string; label: string; href: string; t: string } | null;
  demo: boolean;
  /** Varifrån datan kommer. Saknas = härlett från `demo`. */
  source?: Source;
  sources?: SourceStatus[];
  /** Enhetsregistret (fristående läge). */
  devices?: DeviceView[];
  smartthings?: SmartThingsInfo;
  defa?: DefaInfo;
  music?: MusicInfo;
  /** Panelen som egen högtalare: radio direkt i paddan. */
  radio?: import('./radio').RadioState;
  connected: boolean;
  error: string | null;
  name: string;
  now: Date;
  outdoor: number | null;
  /** Vädret i ord och dagens spann, för vilan. */
  weather?: { word: string; min: number | null; max: number | null; code: number | null; hours?: { h: number; t: number; code: number | null }[] };
  alarm: AlarmState;
  alarmEvent: AlarmEvent | null;
  brief: { text: string; proposal: string; answered: '' | 'ja' | 'nej' };
  scenes: string[];
  scene: string | null;
  homeLights: Light[];
  homeHeat: { main: string; mainLabel: string; rows: { name: string; value: string; warm: boolean }[] };
  nowItems: NowItem[];
  rooms: Room[];
  machines: Machine[];
  security: {
    checks: Check[];
    groups: SecurityGroup[];
    summaryRows: { name: string; value: string; warn: boolean }[];
    calm: string;
    guestCode: { title: string; note: string } | null;
  };
  heat: HeatPlan;
  calendar: { today: CalEvent[]; tomorrow: CalEvent[]; note: string; /** Panelens egna händelser de närmaste två veckorna efter i morgon. */ later?: (CalEvent & { date: string })[] };
  timers: Timer[];
  shopping: ShopItem[];
  journal: JournalEntry[];
  lesson: Lesson | null;
  permissions: Permission[];
  health: { title: string; issues: HealthIssue[] };
  categories: { name: string; state: string }[];
  conversation: Conversation;
}

export interface Actions {
  pickScene(name: string): void;
  toggleLight(id: string): void;
  allLightsOff(): void;
  setRoomLevel(roomKey: string, level: number): void;
  setRoomTarget(roomKey: string, target: number): void;
  toggleMedia(roomKey: string): void;
  answerBrief(yes: boolean): void;
  setHeatMode(key: string): void;
  approvePlan(): void;
  undo(entryId: string): void;
  togglePermission(id: string): void;
  answerLesson(yes: boolean): void;
  /** Varför? i Dagboken: en förklaring av posten (Claude om nyckel finns). */
  explainEntry?(entryId: string): Promise<string>;
  toggleShop(id: string): void;
  toggleTimer(id: string): void;
  setAlarm(mode: AlarmMode, code: string): Promise<boolean>;
  alarmAction(kind: 'siren' | 'adults'): void;
  fixCheck(id: string): void;
  /** `rost`: frågan kom med rösten (svaret läses upp, så det ska vara kort). */
  ask(text: string, opts?: { rost?: boolean }): void;
  /** Den stora knappen: `gjort` = någon tryckte (kortkommandot öppnas i samma tryck), annars stängdes den. */
  tryckKlar?(id: string, gjort: boolean): void;
  /** Veckans sammanfattning nu (visas i Claude-vyn, skickas inte). */
  veckan?(): Promise<string>;
  confirmConversation(yes: boolean): void;
  undoConversation(): void;
  resetConversation(): void;
  answerInsight?(id: string, svar: 'gjort' | 'inte_nu', title: string): void;
  // Finns bara där backenden kan göra det (fristående läge).
  addTimer?(name: string, seconds: number): void;
  removeTimer?(id: string): void;
  addShop?(name: string): void;
  clearDoneShop?(): void;
  /** tillDatum: flera dagar i rad, eller med varjeVecka sista gången en återkommande händelse. */
  addEvent?(date: string, time: string, title: string, extra?: { end?: string; plats?: string; vem?: string[]; notering?: string; tillDatum?: string; varjeVecka?: boolean }): void;
  /** Ändra en av panelens händelser (en serie ändras som helhet). Returnerar Dagbokens post (för Ångra). */
  updateEvent?(id: string, ny: { date: string; time: string; title: string; end?: string; vem?: string[]; tillDatum?: string; varjeVecka?: boolean }): string | void;
  /** Dölj en av telefonens händelser på panelen (den finns kvar i telefonen). Returnerar Dagbokens post. */
  doljHandelse?(nyckel: string, titel: string): string | void;
  /**
   * Ta bort en av telefonernas händelser i telefonen: genvägen Synka hemmet gör det nästa gång den körs
   * (och frågar först). Under tiden syns den inte på panelen. Ger beskedet och Dagbokens post, eller ett fel.
   */
  taBortITelefon?(e: { date: string; time: string; title: string }): Promise<{ text: string; lid: string } | string>;
  /** Be Claude planera de närmaste två veckorna. `tvinga`: även om kalendern inte ändrats. */
  planera?(tvinga?: boolean): Promise<void>;
  /** Ta bort en av planens punkter (klar, eller inte intressant). */
  planBort?(index: number): void;
  /** Fråga Claude om kalendern. Svaret kan föreslå händelser, som läggs in med addEvent. */
  fragaPlan?(fraga: string): Promise<PlanSvar | null>;
  /** Claude gör om en mening till en händelse (fyller i bladet; inget läggs in förrän någon trycker). */
  /** Läkemedelskollen: spara (nytt eller ändrat), ta bort, hämtat ut i dag (pris i kr för högkostnadsskyddet). Returnerar Dagbokens post. */
  sparaLakemedel?(l: Lakemedel): string;
  taBortLakemedel?(id: string): string;
  hamtatUt?(id: string, pris?: number): string;
  sparaHogkostnad?(h: Hogkostnad): void;
  taBortHogkostnad?(id: string): void;
  /** Flera ändringar på en gång (från en skärmbild som familjen godkänt). */
  sparaLakemedelFlera?(lista: Lakemedel[], skydd: Hogkostnad[]): string;
  /** Claude läser delade skärmbilder och sidor (id i flödet från telefonen), flera på en gång. */
  lasLakemedel?(ids: string[]): Promise<LmBild | string>;
  /** Släpp förslaget Claude läst av (efter Spara eller Avbryt). */
  glomLmForslag?(): void;
  /** Notis till telefonerna när ett läkemedel ska hämtas ut eller förnyas (på/av). */
  setLmNotis?(on: boolean): void;
  /** Skicka Kom ihåg till telefonerna kl 19.30 (på/av). */
  setKomIhagNotis?(on: boolean): void;
  tolkaHandelse?(text: string): Promise<NyHandelse | null>;
  /** Vilka i familjen en av panelens händelser gäller. */
  setEventVem?(id: string, vem: string[]): void;
  /** Vem en händelse från telefonen gäller (nyckeln från PlanEvent.nyckel). Tomt: tillbaka till det automatiska. */
  setTelefonVem?(nyckel: string, vem: string[]): void;
  /** Ta bort en av panelens händelser: bara den, den och de som kommer efter i serien, eller hela serien (standard). Returnerar Dagbokens post. */
  removeEvent?(id: string, omfang?: 'en' | 'framat' | 'alla'): string | void;
  refresh?(): void;
  /** Sätt larmkod första gången (fristående läge). */
  setAlarmCode?(oldCode: string, newCode: string): Promise<boolean>;
  /** Lägg till eller ändra en maskin/ett föremål. Returnerar id. */
  saveDevice?(d: DeviceInput): string;
  removeDevice?(id: string): void;
  /** Flytta en enhet till ett annat rum. */
  moveDevice?(id: string, room: string): void;
  /** Byt namn på ett rum; enheterna följer med. */
  renameRoom?(from: string, to: string): void;
  /** Genomför ett godkänt förslag från "Beskriv ditt hem". */
  applyHomePlan?(plan: import('./beskriv').HomePlan): string;
  /** Tryck på en knapp. Returnerar ett felmeddelande, eller null om det gick. */
  deviceControl?(id: string, key: string): Promise<string | null>;
  /** Claudes råd inför en resa (null utan nyckel). */
  tripAdvice?(facts: string): Promise<string | null>;
  /** Lägg panelens Claude-nyckel på servern (för reseplanering i telefonen), eller ta bort den. */
  claudeServer?(on: boolean): Promise<string>;
  markServiced?(id: string): void;
  smartThingsDevices?(): Promise<StChoice[]>;
  /** Spara en personlig SmartThings-token på panelens server. Returnerar meddelande; "!" först = fel. */
  connectSmartThings?(token: string): Promise<string>;
  disconnectSmartThings?(): Promise<void>;
  /** Gör SmartThings-kopplingen permanent. Returnerar meddelande; "!" först = fel. Lyckas den ska panelen gå till /st/oauth/start. */
  setupSmartThingsOAuth?(manual?: { id: string; secret: string }): Promise<string>;
  refreshSmartThings?(): void;
  /** Fråga servern igen om en koppling (efter att telefonen loggat in via QR-koden). */
  recheck?(what: 'ps' | 'spotify' | 'smartthings' | 'defa' | 'kia' | 'platser' | 'trafikverket'): void;
  /** DEFA: be om sms-kod. Returnerar meddelande; "!" först = fel. */
  /** Musik: play, pause, next, prev, volume (arg = procent), speaker (arg = enhetens id), playlist (arg = uri). Returnerar fel eller ''. */
  music?(cmd: 'play' | 'pause' | 'next' | 'prev' | 'volume' | 'speaker' | 'playlist', arg?: string | number, device?: string): Promise<string>;
  musicPlaylists?(): Promise<import('./spotify').SpotifyPlaylist[]>;
  musicPlay?(opts: { context?: string; uris?: string[]; offset?: string }, device?: string): Promise<string>;
  musicQueue?(uri: string, device?: string): Promise<string>;
  /** Väck tv:n med Spotify. Ger högtalaren när Spotify ser den, annars ett felmeddelande. */
  musicWakeTv?(stId: string): Promise<{ id: string; name: string; type: string } | string>;
  /** Starta panelens egen Spotify-spelare och flytta musiken hit. Anropas i ett tryck. Ger fel eller ''. */
  musicPanelStart?(): Promise<string>;
  /** Spotify-klienten för att bläddra, söka, spara och göra spellistor. */
  spotifyApi?(): import('./spotify').SpotifyClient;
  /** Radio i panelen. Anropas direkt i trycket (iPad kräver det för ljud). */
  radioPlay?(id: number): void;
  radioStop?(): void;
  radioVolume?(pct: number): void;
  radioAirplay?(): void;
  radioOnAir?(): void;
  /** Spara Spotify-appens Client ID. Returnerar fel eller ''. */
  spotifySetup?(clientId: string): Promise<string>;
  spotifyLogout?(): Promise<void>;
  defaSendCode?(phone: string): Promise<string>;
  defaLogin?(code: string): Promise<string>;
  defaLogout?(): Promise<void>;
  // Claude-hubben (fristående läge)
  answerForslag?(id: string, svar: 'ja' | 'senare' | 'aldrig'): Promise<string | null>;
  addMall?(id: string): void;
  toggleRutin?(id: string): void;
  removeRutin?(id: string): void;
  /** Kör rutinens åtgärder nu, för att prova. Returnerar vad som hände. */
  runRutin?(id: string): Promise<string>;
  setRegel?(key: 'maskiner' | 'tyst', on: boolean): void;
  addOnskemal?(text: string): void;
  removeOnskemal?(index: number): void;
  dismissNotice?(): void;
  /** Exakt den text som skickas till Claude som "Läget just nu". */
  claudeContext?(): string;
  // Platser (fristående läge)
  addPerson?(name: string, color: string): Promise<{ id: string; url: string } | string>;
  /** Rapportadressen för personens telefon. */
  personUrl?(id: string): Promise<string>;
  linkPresence?(id: string, stId: string | null): Promise<string | null>;
  removePerson?(id: string): Promise<void>;
  forgetPosition?(id: string): Promise<void>;
  setHome?(lat: number, lon: number): void;
  setClaudeSeesPlaces?(on: boolean): void;
  presenceChoices?(): { id: string; label: string }[];
  /** Tryck på en knapp som kräver kod (bilens lås). Returnerar fel eller null. */
  deviceControlWithCode?(id: string, key: string, code: string): Promise<string | null>;
  /** Kia: logga in med appens e-post, lösenord och pinkod. Returnerar meddelande; "!" först = fel. */
  kiaLogin?(email: string, password: string, pin: string): Promise<string>;
  kiaLogout?(): Promise<void>;
  // Larm och vila (fristående läge)
  /** Kameran såg rörelse: bilden som data-URL. */
  motion?(image: string): void;
  vaktStatus?(text: string, ok: boolean): void;
  /** Notis till familjens telefoner (utrop). Returnerar hur många som fick den, eller fel. */
  notifyPhones?(title: string, body: string): Promise<number | string>;
  larmImage?(id: string): string;
  // Telefonerna och väckarklockan (fristående läge)
  /** Få personens telefon att låta (notis med ljud). Returnerar meddelande; "!" först = fel. */
  findPhone?(personId: string): Promise<string>;
  /** Adresserna till personens Genväg (synk, Siri-inköp, plats). */
  shortcutUrls?(personId: string): Promise<{ synk: string; handla: string; plats: string } | string>;
  saveVack?(v: import('./hem').VackningInput): Promise<string>;
  removeVack?(id: string): Promise<void>;
  stopVack?(id: string, snooze: boolean): Promise<void>;
  skipVack?(id: string): Promise<void>;
  /** Spela väckarklockans ljud en kort stund. Returnerar fel eller ''. */
  testVack?(v: import('./hem').VackningInput): Promise<string>;
}
