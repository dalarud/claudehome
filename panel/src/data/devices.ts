// Enhetsregistret i fristående läge: maskiner och föremål som familjen själv
// lägger till. En enhet styrs på ett av tre sätt:
//
//  - smartthings: riktig status och styrning via SmartThings API
//    (tvättmaskin, torktumlare och allt annat som finns i SmartThings-appen).
//  - genvag: knappar som kör namngivna kortkommandon i Genvägar-appen på
//    iPaden. Så styrs Dreame-robotarna och Nest-högtalaren redan nu: ett
//    kortkommando kan köra Dreamehome-appens eller Google Home-appens åtgärder.
//  - defa: elbilsladdaren via DEFA:s moln (CloudCharge), se netlify/edge-functions/defa.ts.
//  - manuell: bara i listan, med anteckningar och servicepåminnelse.
//
// Den här filen är ren logik utan nätverk, så att den går att testa.

export type DeviceKind =
  | 'tvatt' | 'tork' | 'disk' | 'dammsugare' | 'grasklippare' | 'hogtalare' | 'tv' | 'laddare' | 'bil' | 'spelkonsol' | 'lampa' | 'uttag' | 'annat' | 'foremal';
export type DeviceVia = 'smartthings' | 'defa' | 'kia' | 'ps' | 'genvag' | 'manuell';

export interface Shortcut {
  /** Knappens text, t.ex. "Starta". */
  label: string;
  /** Kortkommandots namn i Genvägar-appen, exakt. */
  name: string;
}

export interface Device {
  id: string;
  name: string;
  kind: DeviceKind;
  brand: string;
  room: string;
  via: DeviceVia;
  /** SmartThings deviceId när via = smartthings och enheten är kopplad. */
  stId?: string;
  /** DEFA-uttagets (connector) id när via = defa. */
  defaId?: string;
  /** Bilens id hos Kia Connect när via = kia. */
  kiaId?: string;
  shortcuts: Shortcut[];
  notes: string;
  /** Påminn om service/underhåll var n:e dag (0 = aldrig). */
  serviceDays: number;
  /** ÅÅÅÅ-MM-DD för senaste service. */
  lastService: string;
  /** Vad underhållet är, t.ex. "Rensa filtret". */
  serviceText: string;
}

export const KINDS: Record<DeviceKind, { label: string; actions: string[]; service?: [number, string] }> = {
  tvatt: { label: 'Tvättmaskin', actions: ['Starta', 'Pausa'], service: [30, 'Rensa luddfiltret och kör trumrengöring'] },
  tork: { label: 'Torktumlare', actions: ['Starta', 'Pausa'], service: [14, 'Rensa filtren'] },
  disk: { label: 'Diskmaskin', actions: ['Starta'], service: [30, 'Rensa filtret'] },
  dammsugare: { label: 'Robotdammsugare', actions: ['Starta', 'Skicka hem'], service: [14, 'Töm och rensa borstar och filter'] },
  grasklippare: { label: 'Robotgräsklippare', actions: ['Starta', 'Skicka hem'], service: [30, 'Rengör under kåpan och kontrollera knivarna'] },
  hogtalare: { label: 'Högtalare', actions: ['Spela', 'Pausa', 'Volym upp', 'Volym ner'] },
  tv: { label: 'Tv', actions: ['Slå på', 'Stäng av'] },
  laddare: { label: 'Elbilsladdare', actions: ['Starta', 'Stoppa'] },
  bil: { label: 'Bil', actions: [], service: [365, 'Service hos Kia'] },
  spelkonsol: { label: 'Spelkonsol', actions: [] },
  lampa: { label: 'Lampa', actions: ['Tänd', 'Släck'] },
  uttag: { label: 'Uttag', actions: ['Slå på', 'Stäng av'] },
  annat: { label: 'Annan maskin', actions: ['Starta'] },
  foremal: { label: 'Föremål', actions: [] },
};

export const VIA_LABEL: Record<DeviceVia, string> = {
  smartthings: 'SmartThings',
  defa: 'DEFA Power',
  kia: 'Kia Connect',
  ps: 'PlayStation Family',
  genvag: 'Kortkommandon på iPaden',
  manuell: 'Bara i listan',
};

/** Rimligt rum när tillverkaren inte säger något. */
export const DEFAULT_ROOM: Partial<Record<DeviceKind, string>> = {
  tvatt: 'Tvättstugan', tork: 'Tvättstugan', disk: 'Köket', tv: 'Vardagsrummet', laddare: 'Uppfarten', bil: 'Uppfarten',
  grasklippare: 'Trädgården', dammsugare: 'Nedervåningen', hogtalare: 'Köket', spelkonsol: 'Spelrummet',
};

/** Ordning för rummen i Hemmet: de vanliga först, sedan i bokstavsordning. */
export function roomOrder(a: string, b: string): number {
  const first = ['Vardagsrummet', 'Köket', 'Tvättstugan', 'Nedervåningen', 'Övervåningen', 'Källaren', 'Uppfarten', 'Trädgården'];
  const ia = first.indexOf(a), ib = first.indexOf(b);
  if (!a) return 1;
  if (!b) return -1;
  if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  return a.localeCompare(b, 'sv');
}

/** Förslag på kortkommandonamn: "Robotdammsugaren – Starta". */
export function suggestShortcuts(name: string, kind: DeviceKind): Shortcut[] {
  return KINDS[kind].actions.map((label) => ({ label, name: `${name.trim() || KINDS[kind].label} – ${label}` }));
}

const TV_APPS: Record<string, string> = {
  svtplay: 'SVT Play', tv4play: 'TV4 Play', netflix: 'Netflix', youtube: 'YouTube', disneyplus: 'Disney+', disney: 'Disney+',
  hbomax: 'Max', max: 'Max', viaplay: 'Viaplay', primevideo: 'Prime Video', amazon: 'Prime Video', spotify: 'Spotify',
  appletv: 'Apple TV', urplay: 'UR Play', skyshowtime: 'SkyShowtime', plex: 'Plex', twitch: 'Twitch',
};

/**
 * Samsung-tv:n skickar appens id som kanalnamn (t.ex. "5exPmCT0nz.svtplay" eller
 * "org.tizen.netflix-app"). Visa appens namn i stället; vanliga kanalnamn lämnas som de är.
 */
export function tvAppName(raw: string): string {
  const m = raw.match(/^(?:[A-Za-z0-9]{10}\.|org\.tizen\.|com\.samsung\.tv\.)([A-Za-z][A-Za-z0-9_-]*?)(?:-app)?$/);
  if (!m) return raw;
  const key = m[1].toLowerCase().replace(/[^a-z0-9]/g, '');
  if (TV_APPS[key]) return TV_APPS[key];
  const word = m[1].replace(/[-_]/g, ' ');
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * Länken som kör ett kortkommando. Med panelens adress (back) används x-callback, så
 * att paddan kommer tillbaka till Hemmet efteråt, och till en förklaring om genvägen
 * saknas eller heter något annat.
 */
export function shortcutUrl(name: string, back = ''): string {
  if (!back) return `shortcuts://run-shortcut?name=${encodeURIComponent(name)}`;
  const ok = `${back}/#/hemmet`;
  const fel = `${back}/#/hemmet?genvagfel=${encodeURIComponent(name)}`;
  return `shortcuts://x-callback-url/run-shortcut?name=${encodeURIComponent(name)}&x-success=${encodeURIComponent(ok)}&x-cancel=${encodeURIComponent(ok)}&x-error=${encodeURIComponent(fel)}`;
}

/** Namnet på kortkommandot i en länk från shortcutUrl. */
export function shortcutName(href: string): string {
  const q = href.split('?')[1] ?? '';
  return new URLSearchParams(q).get('name') ?? '';
}

/** Enheterna familjen redan har (december 2026). Läggs in första gången. */
export function seedDevices(newId: () => string): Device[] {
  const d = (name: string, kind: DeviceKind, brand: string, room: string, via: DeviceVia): Device => ({
    id: newId(), name, kind, brand, room, via, notes: '',
    shortcuts: via === 'genvag' ? suggestShortcuts(name, kind) : [],
    serviceDays: KINDS[kind].service?.[0] ?? 0,
    serviceText: KINDS[kind].service?.[1] ?? '',
    lastService: '',
  });
  return [
    d('Tvättmaskinen', 'tvatt', 'Samsung', 'Tvättstugan', 'smartthings'),
    d('Torktumlaren', 'tork', 'Samsung', 'Tvättstugan', 'smartthings'),
    d('Robotdammsugaren', 'dammsugare', 'Dreame', 'Nedervåningen', 'genvag'),
    d('Robotgräsklipparen', 'grasklippare', 'Dreame', 'Trädgården', 'genvag'),
    d('Nest-högtalaren', 'hogtalare', 'Google', 'Köket', 'genvag'),
  ];
}

// ---- service -------------------------------------------------------------

/** Dagar kvar till nästa service (negativt = försenad), null om ingen påminnelse. */
export function serviceLeft(d: Device, today: string): number | null {
  if (!d.serviceDays || !d.lastService) return null;
  const last = Date.parse(d.lastService + 'T12:00:00');
  const now = Date.parse(today + 'T12:00:00');
  if (Number.isNaN(last) || Number.isNaN(now)) return null;
  return d.serviceDays - Math.round((now - last) / 86_400_000);
}

function ordinal(n: number): string {
  const last = n % 10;
  return `${n}:${(last === 1 || last === 2) && n % 100 !== 11 && n % 100 !== 12 ? 'a' : 'e'}`;
}

export function serviceLine(d: Device, today: string): string | null {
  if (!d.serviceDays) return null;
  const what = d.serviceText || 'Underhåll';
  if (!d.lastService) return d.serviceDays === 1 ? `${what} · varje dag` : `${what} · var ${ordinal(d.serviceDays)} dag`;
  const left = serviceLeft(d, today);
  if (left === null) return null;
  const days = (n: number) => (n === 1 ? '1 dag' : `${n} dagar`);
  if (left < 0) return `${what} · ${days(-left)} sen`;
  if (left === 0) return `${what} · i dag`;
  return `${what} · om ${days(left)}`;
}

// ---- SmartThings ------------------------------------------------------------

/** Den del av /v1/devices som panelen använder. */
export interface StDevice {
  deviceId: string;
  label?: string;
  name?: string;
  manufacturerName?: string;
  deviceTypeName?: string;
  roomId?: string;
  locationId?: string;
  type?: string;
  components?: { id: string; capabilities: { id: string }[] }[];
}

/** /v1/devices/{id}/status → components.main.<capability>.<attribut>.value */
export type StStatus = { components?: Record<string, Record<string, Record<string, { value?: unknown; unit?: string }>>> };

export interface StCommand {
  component: string;
  capability: string;
  command: string;
  arguments?: unknown[];
}

export interface Control {
  key: string;
  label: string;
  /** Kortkommando: öppnas som länk (måste ske direkt på tryck i Safari). */
  href?: string;
  primary?: boolean;
  /** Kräver panelens kod (lås). Rutiner och Claude kan aldrig trycka på den. */
  code?: boolean;
}

export interface DeviceReading {
  state: string;
  note: string;
  warn: boolean;
  /** Ett arbetspass pågår (tvätt, städning, laddning) – panelen säger till när det tar slut. */
  running: boolean;
  /** Enheten är på eller används (tv:n är på, bilen är ansluten). Visas under Just nu. */
  active?: boolean;
  /** Klar-tid för tvätt/tork, om maskinen går. */
  doneAt: Date | null;
  controls: Control[];
  /** Ärlig förklaring av vad som inte går att se eller styra. */
  limits?: string;
  /** En mätare att rita (0–1), t.ex. laddeffekt, volym eller batteri. */
  meter?: Meter;
}

export interface Meter {
  value: number | null;
  label: string;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

export function stCapabilities(d: StDevice): string[] {
  return (d.components ?? []).flatMap((c) => c.capabilities.map((x) => x.id));
}

/** Gissa typ från SmartThings-förmågor. */
export function kindFromCapabilities(caps: string[], name = ''): DeviceKind {
  const has = (c: string) => caps.includes(c);
  const n = name.toLowerCase();
  if (has('washerOperatingState') || has('samsungce.washerOperatingState')) return 'tvatt';
  if (has('dryerOperatingState') || has('samsungce.dryerOperatingState')) return 'tork';
  if (has('dishwasherOperatingState') || has('samsungce.dishwasherOperatingState')) return 'disk';
  if (has('robotCleanerMovement')) return 'dammsugare';
  if (has('evChargingSession') || /laddbox|laddare|charger|wallbox/.test(n)) return 'laddare';
  if (/klipp|mower|gräs/.test(n)) return 'grasklippare';
  if (has('tvChannel') || /tv|frame/.test(n)) return 'tv';
  if (has('mediaPlayback') || has('audioVolume')) return 'hogtalare';
  if (has('colorControl') || has('switchLevel') || /lamp|ljus|light/.test(n)) return 'lampa';
  if (has('switch')) return 'uttag';
  return 'annat';
}

/** Ska SmartThings-enheten synas i Hemmet? Mobiler och närvarogivare hoppas över. */
export function importable(d: StDevice): boolean {
  const caps = stCapabilities(d).filter((c) => !['healthCheck', 'refresh', 'execute', 'ocf'].includes(c));
  if (!caps.length) return false;
  if (caps.every((c) => /presenceSensor|occupancySensor|battery|geolocation/i.test(c))) return false;
  if (/mobile|phone|presence/i.test(d.deviceTypeName ?? '') || d.type === 'MOBILE') return false;
  return true;
}

/** Märke ur SmartThings-uppgifterna. */
export function brandOf(d: StDevice): string {
  const m = (d.manufacturerName ?? '').trim();
  if (/samsung/i.test(m) || /samsung/i.test(d.deviceTypeName ?? '') || m === '0AJK' || m.startsWith('Samsung')) return 'Samsung';
  return m && !/^[0-9A-Z]{4}$/.test(m) && m !== 'SmartThings' && m !== 'SmartThingsCommunity' ? m : 'Samsung SmartThings';
}

const JOB: Record<string, string> = {
  wash: 'Tvättar', rinse: 'Sköljer', spin: 'Centrifugerar', preWash: 'Förtvätt', weightSensing: 'Väger tvätten',
  delayWash: 'Fördröjd start', airWash: 'Luftrengöring', drying: 'Torkar', cooling: 'Svalnar', wrinklePrevent: 'Skrynkelskydd',
  refreshing: 'Fräschar upp', finish: 'Klar', finished: 'Klar', none: '', dehumidifying: 'Avfuktar', aiDrying: 'Torkar',
  sanitizing: 'Desinficerar', freezeProtection: 'Frostskydd',
};

const ROBOT: Record<string, string> = {
  cleaning: 'Städar', homing: 'På väg hem', charging: 'Laddar', idle: 'Står still', pause: 'Pausad',
  alarm: 'Behöver hjälp', powerOff: 'Avstängd', reserve: 'Schemalagd', point: 'Punktstädar', after: 'Städar',
};

const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Gör om en SmartThings-status till text och knappar för panelen. */
export function readSmartThings(kind: DeviceKind, status: StStatus | null, now = new Date()): DeviceReading {
  const main = status?.components?.main;
  const v = (cap: string, attr: string): unknown => main?.[cap]?.[attr]?.value;
  const controls: Control[] = [];
  let state = 'Okänt läge';
  let note = '';
  let warn = false;
  let running = false;
  let doneAt: Date | null = null;
  if (!main) return { state: 'Ingen status', note: 'SmartThings svarade inte', warn: true, running, doneAt, controls };

  const opCap = main.washerOperatingState ? 'washerOperatingState' : main.dryerOperatingState ? 'dryerOperatingState' : main.dishwasherOperatingState ? 'dishwasherOperatingState' : '';
  if (opCap) {
    const machine = String(v(opCap, 'machineState') ?? '');
    const job = String(v(opCap, 'washerJobState') ?? v(opCap, 'dryerJobState') ?? v(opCap, 'dishwasherJobState') ?? '');
    const done = v(opCap, 'completionTime');
    running = machine === 'run';
    if (running) {
      state = JOB[job] || 'Går';
      if (typeof done === 'string') {
        const t = new Date(done);
        if (!Number.isNaN(t.getTime()) && t.getTime() > now.getTime()) {
          doneAt = t;
          note = `Klar ${hm(t)}`;
        }
      }
    } else if (machine === 'pause') state = 'Pausad';
    else state = job === 'finish' || job === 'finished' ? 'Klar' : 'Står still';
    const remote = v('remoteControlStatus', 'remoteControlEnabled');
    const remoteOk = remote === undefined || remote === true || remote === 'true';
    if (!remoteOk) note = running ? [note, 'fjärrstyrning av'].filter(Boolean).join(' · ') : 'Fjärrstyrning är av – tryck på fjärrknappen (Smart Control) på maskinen';
    if (remoteOk) {
      if (running) controls.push({ key: `${opCap}.setMachineState:pause`, label: 'Pausa' });
      else controls.push({ key: `${opCap}.setMachineState:run`, label: machine === 'pause' ? 'Fortsätt' : 'Starta', primary: true });
      if (running || machine === 'pause') controls.push({ key: `${opCap}.setMachineState:stop`, label: 'Avbryt' });
    }
  } else if (main.robotCleanerMovement) {
    const mv = String(v('robotCleanerMovement', 'robotCleanerMovement') ?? '');
    state = ROBOT[mv] ?? mv ?? state;
    running = mv === 'cleaning' || mv === 'point' || mv === 'after';
    warn = mv === 'alarm';
    controls.push(running
      ? { key: 'robotCleanerMovement.setRobotCleanerMovement:homing', label: 'Skicka hem', primary: true }
      : { key: 'robotCleanerMovement.setRobotCleanerMovement:cleaning', label: 'Starta', primary: true });
  } else if (main.tvChannel || main['samsungvd.mediaInputSource'] || (kind === 'tv' && main.switch)) {
    const on = v('switch', 'switch') !== 'off';
    const ps = String(v('mediaPlayback', 'playbackStatus') ?? '');
    const input = String(v('samsungvd.mediaInputSource', 'inputSource') ?? v('mediaInputSource', 'inputSource') ?? '');
    const channel = tvAppName(String(v('tvChannel', 'tvChannelName') ?? '').trim());
    const muted = v('audioMute', 'mute') === 'muted';
    const vol = v('audioVolume', 'volume');
    running = false;
    const parts: string[] = [];
    if (on) {
      if (ps === 'playing') parts.push('Spelar');
      else if (ps === 'paused') parts.push('Pausad');
      if (/^(dtv|digitalTv|TV)$/i.test(input) && channel) parts.push(channel);
      else if (/hdmi/i.test(input)) parts.push(input.replace(/hdmi\s*(\d)/i, 'HDMI $1'));
    }
    state = on ? ['På', ...parts].join(' · ') : 'Av';
    note = on ? (muted ? 'Ljud av' : typeof vol === 'number' ? `Volym ${vol}` : '') : '';
    if (on) {
      controls.push({ key: 'switch.off', label: 'Stäng av' });
      if (main.audioVolume) controls.push({ key: 'audioVolume.volumeDown', label: 'Volym −' }, { key: 'audioVolume.volumeUp', label: 'Volym +' });
      if (main.audioMute) controls.push(muted ? { key: 'audioMute.unmute', label: 'Ljud på', primary: true } : { key: 'audioMute.mute', label: 'Ljud av' });
      if (main.mediaPlayback) controls.push(ps === 'playing' ? { key: 'mediaPlayback.pause', label: 'Pausa' } : { key: 'mediaPlayback.play', label: 'Spela' });
    } else controls.push({ key: 'switch.on', label: 'Slå på', primary: true });
    return {
      state, note, warn, running, active: on, doneAt, controls,
      meter: on && typeof vol === 'number' && !muted ? { value: clamp01(vol / 100), label: `Volym ${vol}` } : undefined,
      limits: 'Samsung skickar inte till SmartThings vilken app eller låt som spelas, bara att tv:n är på, källa, kanal och volym. Ljudet och strömmen går att styra.',
    };
  } else if (main.mediaPlayback) {
    const ps = String(v('mediaPlayback', 'playbackStatus') ?? '');
    running = ps === 'playing';
    state = running ? 'Spelar' : ps === 'paused' ? 'Pausad' : 'Tyst';
    controls.push(running ? { key: 'mediaPlayback.pause', label: 'Pausa', primary: true } : { key: 'mediaPlayback.play', label: 'Spela', primary: true });
  } else if (main.switch) {
    const on = v('switch', 'switch') === 'on';
    running = on;
    const lvl = v('switchLevel', 'level');
    state = on ? (typeof lvl === 'number' ? `På · ${lvl} %` : 'På') : 'Av';
    controls.push(on ? { key: 'switch.off', label: 'Stäng av' } : { key: 'switch.on', label: 'Slå på', primary: true });
  }
  if (main.audioVolume) {
    const vol = v('audioVolume', 'volume');
    if (typeof vol === 'number') note = note ? `${note} · volym ${vol}` : `Volym ${vol}`;
    controls.push({ key: 'audioVolume.volumeDown', label: 'Volym ner' }, { key: 'audioVolume.volumeUp', label: 'Volym upp' });
  }
  // Maskiner med egen strömbrytare (tvätt/tork) – av/på bara när de står still.
  if (opCap && main.switch && !running && v('switch', 'switch') === 'off') state = 'Avstängd';
  const battery = v('battery', 'battery');
  if (typeof battery === 'number') {
    note = note ? `${note} · batteri ${battery} %` : `Batteri ${battery} %`;
    if (battery < 15) warn = true;
  }
  const active = running || (main.switch ? v('switch', 'switch') === 'on' && !opCap : false) || state === 'Spelar';
  const meter = typeof battery === 'number' ? { value: clamp01(battery / 100), label: `Batteri ${battery} %` } : undefined;
  return { state, note, warn, running, active, doneAt, controls, meter };
}

// ---- DEFA-laddaren ------------------------------------------------------------

/** Ett laddeuttag hos DEFA (CloudCharge), som panelens server sammanfattar det. */
export interface DefaConnector {
  id: string;
  alias: string;
  name: string;
  /** ocpp.chargingState: Charging, EVConnected, SuspendedEV, SuspendedEVSE, Idle … */
  chargingState: string;
  /** ocpp.status: Available, Preparing, Charging, Finishing, Faulted … */
  status: string;
  /** Effekt just nu i kW. */
  power: number | null;
  /** Energi denna laddning i kWh. */
  session: number | null;
  maxCurrent: number | null;
  currents: number[];
  eco: boolean | null;
  error: string;
}

const CHARGE: Record<string, string> = {
  Charging: 'Laddar',
  EVConnected: 'Bilen är ansluten',
  SuspendedEV: 'Bilen tar inte emot',
  SuspendedEVSE: 'Väntar på laddaren',
  Idle: 'Ingen bil ansluten',
};

const num = (n: number, d = 1) => n.toLocaleString('sv-SE', { maximumFractionDigits: d, minimumFractionDigits: d });

/** Gör om laddarens läge till text och knappar. */
export function readDefa(c: DefaConnector | null): DeviceReading {
  if (!c) return { state: 'Hämtar …', note: '', warn: false, running: false, doneAt: null, controls: [] };
  const cs = c.chargingState;
  const faulted = /fault/i.test(c.status) || (!!c.error && c.error !== 'NoError');
  const charging = cs === 'Charging';
  const connected = charging || cs === 'EVConnected' || cs === 'SuspendedEV' || cs === 'SuspendedEVSE' || /preparing|suspended|finishing/i.test(c.status);
  let state = faulted ? 'Fel på laddaren' : CHARGE[cs] ?? (/available/i.test(c.status) ? 'Ingen bil ansluten' : c.status || 'Okänt läge');
  if (charging && c.power !== null) state = `Laddar ${num(c.power)} kW`;
  const notes: string[] = [];
  if (connected && c.session !== null && c.session > 0) notes.push(`${num(c.session)} kWh den här laddningen`);
  if (c.maxCurrent !== null) notes.push(`max ${c.maxCurrent} A`);
  if (c.eco) notes.push('eco: laddar när elen är billig');
  if (cs === 'SuspendedEV') notes.unshift('Bilen är full eller har eget schema');
  const controls: Control[] = [];
  if (charging || cs === 'SuspendedEVSE' || cs === 'SuspendedEV') controls.push({ key: 'defa:stop', label: 'Stoppa', primary: charging });
  if (connected && !charging) controls.push({ key: 'defa:start', label: 'Ladda nu', primary: true });
  const cur = c.currents.length ? c.currents : [6, 8, 10, 13, 16];
  if (c.maxCurrent !== null) {
    const lower = [...cur].reverse().find((a) => a < c.maxCurrent!);
    const higher = cur.find((a) => a > c.maxCurrent!);
    if (lower !== undefined) controls.push({ key: `defa:current:${lower}`, label: `${lower} A` });
    if (higher !== undefined) controls.push({ key: `defa:current:${higher}`, label: `${higher} A` });
  }
  if (c.eco !== null) controls.push(c.eco ? { key: 'defa:eco:off', label: 'Eco av' } : { key: 'defa:eco:on', label: 'Eco på' });
  // Största effekt vid inställd ström, trefas 230 V.
  const max = c.maxCurrent !== null ? (c.maxCurrent * 3 * 230) / 1000 : null;
  const meter = charging && c.power !== null && max ? { value: clamp01(c.power / max), label: `${num(c.power)} av ${num(max, 0)} kW` } : undefined;
  return {
    state, note: notes.join(' · '), warn: faulted, running: charging, active: connected, doneAt: null, controls, meter,
    limits: 'Laddaren nås via DEFA:s moln. Det är samma väg som DEFA Power-appen använder, men den är inte officiellt dokumenterad, så den kan sluta fungera om DEFA ändrar något.',
  };
}

/** "defa:current:16" → { action: 'current', value: 16 } */
export function defaCommand(key: string): { action: 'start' | 'stop' | 'current' | 'eco'; value?: number | boolean } | null {
  const m = key.match(/^defa:(start|stop|current|eco)(?::(.+))?$/);
  if (!m) return null;
  const action = m[1] as 'start' | 'stop' | 'current' | 'eco';
  if (action === 'current') {
    const n = Number(m[2]);
    return Number.isFinite(n) && n >= 6 && n <= 32 ? { action, value: n } : null;
  }
  if (action === 'eco') return m[2] === 'on' || m[2] === 'off' ? { action, value: m[2] === 'on' } : null;
  return { action };
}

// ---- Bilen (Kia Connect) ---------------------------------------------------------

/** Bilen som panelens server (netlify/edge-functions/kia.ts) sammanfattar den. */
export interface KiaVehicle {
  id: string;
  name: string;
  model: string;
  ev: boolean;
  soc: number | null;
  range: number | null;
  charging: boolean | null;
  plugged: boolean | null;
  /** Minuter kvar till fullt, enligt bilen. */
  chargeMin: number | null;
  fuel: number | null;
  locked: boolean | null;
  climate: boolean | null;
  /** Inställd kupétemperatur (grader), om bilen skickar den. */
  climateTemp?: number | null;
  defrost?: boolean | null;
  wheelHeat?: boolean | null;
  doorsOpen: boolean | null;
  battery12v: number | null;
  odometer: number | null;
  lat: number | null;
  lon: number | null;
  /** När bilen senast rapporterade (ms). */
  updated: number | null;
}

const kmText = (n: number) => `${Math.round(n).toLocaleString('sv-SE')} km`;

/**
 * Gör om bilens läge till text och knappar. `away` är avståndet hemifrån i meter
 * (null om okänt). Upplåsning finns inte; låsning kräver kod (husets regler).
 */
export function readKia(v: KiaVehicle | null, away: number | null, now: Date): DeviceReading {
  if (!v) return { state: 'Hämtar …', note: '', warn: false, running: false, doneAt: null, controls: [] };
  const home = away !== null && away < 150;
  const charging = !!v.charging;
  const parts: string[] = [];
  if (v.soc !== null) parts.push(`${Math.round(v.soc)} %`);
  if (v.range !== null) parts.push(kmText(v.range));
  let state = charging ? `Laddar · ${parts.join(' · ')}` : parts.join(' · ') || (v.fuel !== null ? `Tank ${Math.round(v.fuel)} %` : 'Okänt läge');
  if (v.climate) state = `${v.climateTemp != null ? `Klimat ${String(v.climateTemp).replace('.', ',')}°` : 'Klimatet går'} · ${parts.join(' · ')}`;
  const notes: string[] = [];
  notes.push(away === null ? 'Okänd plats' : home ? 'Hemma' : `${away < 1000 ? Math.round(away / 10) * 10 + ' m' : (Math.round(away / 100) / 10).toString().replace('.', ',') + ' km'} hemifrån`);
  if (v.locked === false) notes.push('olåst');
  if (v.doorsOpen) notes.push('en dörr är öppen');
  if (v.plugged && !charging) notes.push('inkopplad');
  if (charging && v.chargeMin) notes.push(`fullt om ${v.chargeMin >= 60 ? `${Math.floor(v.chargeMin / 60)} h ${v.chargeMin % 60} min` : `${v.chargeMin} min`}`);
  if (v.updated) {
    const min = Math.round((now.getTime() - v.updated) / 60_000);
    notes.push(min < 2 ? 'uppdaterad nyss' : min < 90 ? `uppdaterad för ${min} min sedan` : `uppdaterad ${new Date(v.updated).toLocaleString('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`);
  }
  const controls: Control[] = [];
  controls.push(v.climate ? { key: 'kia:climate:off', label: 'Stäng av klimat', primary: true } : { key: 'kia:climate:on', label: 'Förvärm', primary: !charging });
  if (v.ev && v.plugged) controls.push(charging ? { key: 'kia:charge:off', label: 'Stoppa laddning' } : { key: 'kia:charge:on', label: 'Ladda bilen' });
  if (v.locked === false) controls.push({ key: 'kia:lock', label: 'Lås bilen', primary: true, code: true });
  controls.push({ key: 'kia:refresh', label: 'Fråga bilen nu' });
  const warn = v.locked === false && !home ? true : !!v.doorsOpen || (v.battery12v !== null && v.battery12v < 50);
  return {
    state,
    note: notes.join(' · '),
    warn,
    running: charging,
    active: charging || !!v.climate,
    doneAt: charging && v.chargeMin ? new Date(now.getTime() + v.chargeMin * 60_000) : null,
    controls,
    meter: v.soc !== null ? { value: clamp01(v.soc / 100), label: `${Math.round(v.soc)} %${v.range !== null ? ` · ${kmText(v.range)}` : ''}` } : undefined,
    limits:
      'Bilen nås via Kias moln, samma väg som Kia-appen men inte officiellt öppen. Läget är det bilen senast skickade; "Fråga bilen nu" väcker bilen och används sparsamt eftersom Kia begränsar antalet anrop per dag. Bilen kan inte låsas upp härifrån, och låsning kräver panelens kod.',
  };
}

/** "kia:climate:on" → { action: 'climate', value: true } */
export interface KiaClimateOpts {
  temp: number;
  minutes: number;
  defrost: boolean;
  wheel: boolean;
}

/** Förvärmning med val: "kia:climate:on:21.5:15:d1:w0". */
export function climateKey(o: KiaClimateOpts): string {
  return `kia:climate:on:${o.temp}:${o.minutes}:d${o.defrost ? 1 : 0}:w${o.wheel ? 1 : 0}`;
}

export function kiaCommand(key: string): { action: 'climate' | 'charge' | 'lock' | 'refresh'; value?: boolean; opts?: KiaClimateOpts } | null {
  const c = key.match(/^kia:climate:on:(\d+(?:\.\d)?):(\d+):d([01]):w([01])$/);
  if (c) return { action: 'climate', value: true, opts: { temp: Number(c[1]), minutes: Number(c[2]), defrost: c[3] === '1', wheel: c[4] === '1' } };
  const m = key.match(/^kia:(climate|charge|lock|refresh)(?::(on|off))?$/);
  if (!m) return null;
  const action = m[1] as 'climate' | 'charge' | 'lock' | 'refresh';
  if (action === 'climate' || action === 'charge') return m[2] ? { action, value: m[2] === 'on' } : null;
  return { action };
}

/** Mätare för ett tvätt- eller torkprogram: hur långt det kommit och tid kvar. */
export function cycleMeter(since: number | null, doneAt: Date | null, now: Date): Meter | undefined {
  if (!doneAt) return undefined;
  const left = Math.max(0, Math.round((doneAt.getTime() - now.getTime()) / 60_000));
  const label = left >= 60 ? `${Math.floor(left / 60)} h ${left % 60} min kvar` : `${left} min kvar`;
  const start = since ?? null;
  const total = start !== null ? doneAt.getTime() - start : 0;
  const value = total > 0 ? clamp01((now.getTime() - start!) / total) : null;
  return { value, label };
}

/** "washerOperatingState.setMachineState:run" → SmartThings-kommando. */
export function commandFromKey(key: string): StCommand | null {
  const m = key.match(/^([\w.]+?)\.(\w+)(?::(.+))?$/);
  if (!m) return null;
  return { component: 'main', capability: m[1], command: m[2], ...(m[3] !== undefined ? { arguments: [m[3]] } : {}) };
}

/** Hitta en enhet efter namn (för Claude och röst): "tvätten" → Tvättmaskinen. */
export function findDevice<T extends { name: string; kind: DeviceKind }>(list: T[], query: string): T | undefined {
  const q = query.toLowerCase().trim();
  const exact = list.find((d) => d.name.toLowerCase() === q);
  if (exact) return exact;
  const stem = (s: string) => s.toLowerCase().replace(/(maskinen|maskin|en|n|et|t)$/, '');
  const qs = stem(q);
  return list.find((d) => d.name.toLowerCase().includes(q) || (qs.length > 3 && d.name.toLowerCase().includes(qs)) || q.includes(stem(d.name)) || KINDS[d.kind].label.toLowerCase().includes(q) || stem(KINDS[d.kind].label).length > 3 && q.includes(stem(KINDS[d.kind].label)));
}
