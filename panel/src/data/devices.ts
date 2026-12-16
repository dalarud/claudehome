// Enhetsregistret i fristående läge: maskiner och föremål som familjen själv
// lägger till. En enhet styrs på ett av tre sätt:
//
//  - smartthings: riktig status och styrning via SmartThings API
//    (tvättmaskin, torktumlare och allt annat som finns i SmartThings-appen).
//  - genvag: knappar som kör namngivna kortkommandon i Genvägar-appen på
//    iPaden. Så styrs Dreame-robotarna och Nest-högtalaren redan nu: ett
//    kortkommando kan köra Dreamehome-appens eller Google Home-appens åtgärder.
//  - manuell: bara i listan, med anteckningar och servicepåminnelse.
//
// Den här filen är ren logik utan nätverk, så att den går att testa.

export type DeviceKind =
  | 'tvatt' | 'tork' | 'disk' | 'dammsugare' | 'grasklippare' | 'hogtalare' | 'tv' | 'lampa' | 'uttag' | 'annat' | 'foremal';
export type DeviceVia = 'smartthings' | 'genvag' | 'manuell';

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
  lampa: { label: 'Lampa', actions: ['Tänd', 'Släck'] },
  uttag: { label: 'Uttag', actions: ['Slå på', 'Stäng av'] },
  annat: { label: 'Annan maskin', actions: ['Starta'] },
  foremal: { label: 'Föremål', actions: [] },
};

export const VIA_LABEL: Record<DeviceVia, string> = {
  smartthings: 'SmartThings',
  genvag: 'Kortkommandon på iPaden',
  manuell: 'Bara i listan',
};

/** Förslag på kortkommandonamn: "Robotdammsugaren – Starta". */
export function suggestShortcuts(name: string, kind: DeviceKind): Shortcut[] {
  return KINDS[kind].actions.map((label) => ({ label, name: `${name.trim() || KINDS[kind].label} – ${label}` }));
}

export function shortcutUrl(name: string): string {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(name)}`;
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
}

export interface DeviceReading {
  state: string;
  note: string;
  warn: boolean;
  running: boolean;
  /** Klar-tid för tvätt/tork, om maskinen går. */
  doneAt: Date | null;
  controls: Control[];
}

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
  if (/klipp|mower|gräs/.test(n)) return 'grasklippare';
  if (has('tvChannel') || /tv|frame/.test(n)) return 'tv';
  if (has('mediaPlayback') || has('audioVolume')) return 'hogtalare';
  if (has('colorControl') || has('switchLevel') || /lamp|ljus|light/.test(n)) return 'lampa';
  if (has('switch')) return 'uttag';
  return 'annat';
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
export function readSmartThings(_kind: DeviceKind, status: StStatus | null, now = new Date()): DeviceReading {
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
  return { state, note, warn, running, doneAt, controls };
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
