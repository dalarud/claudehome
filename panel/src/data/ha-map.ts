// Översätter Home Assistants entiteter till panelens datamodell.
// Rena funktioner utan nätverk, så att de kan testas (ha-map.test.ts).

import type { PanelConfig } from './config';
import { clock, deg, minutesLeft, mmss, num, parseDuration } from './format';
import type {
  AlarmState, CalEvent, Check, HeatPlan, HealthIssue, HomeState, JournalEntry, Light, Machine, NowItem, Room, SecurityGroup, ShopItem, Timer, Usage, UsageSuggestion,
} from './model';

export interface Ent {
  entity_id?: string;
  state: string;
  attributes: Record<string, any>;
  last_changed?: string;
}
export type Ents = Record<string, Ent>;

export interface Extras {
  calendarToday: CalEvent[];
  calendarTomorrow: CalEvent[];
  shopping: ShopItem[];
  answered: Record<string, 'ja' | 'nej'>;
}

const BAD = new Set(['unknown', 'unavailable', '', undefined as unknown as string]);

export function f(e: Ent | undefined): number | null {
  if (!e || BAD.has(e.state)) return null;
  const v = Number(e.state);
  return Number.isFinite(v) ? v : null;
}

const nameOf = (e: Ent | undefined, fallback: string) => (e?.attributes?.friendly_name as string) || fallback;

export function mapAlarm(state: string | undefined): AlarmState {
  switch (state) {
    case 'disarmed':
    case 'armed_night':
    case 'armed_away':
    case 'arming':
    case 'pending':
    case 'triggered':
      return state;
    case 'armed_home':
    case 'armed_custom_bypass':
      return 'armed_night';
    case 'armed_vacation':
      return 'armed_away';
    default:
      return 'unknown';
  }
}

export function lightLevel(e: Ent | undefined): number {
  if (!e || e.state !== 'on') return 0;
  const b = e.attributes.brightness;
  return typeof b === 'number' ? Math.round((b / 255) * 100) : 100;
}

export function nearestLevel(pct: number): number {
  if (pct <= 0) return 0;
  return [30, 70, 100].reduce((best, l) => (Math.abs(l - pct) < Math.abs(best - pct) ? l : best), 30);
}

export function timerRemaining(e: Ent, now: Date): number {
  if (e.state === 'active' && e.attributes.finishes_at) {
    return Math.max(0, (new Date(e.attributes.finishes_at).getTime() - now.getTime()) / 1000);
  }
  return parseDuration(e.attributes.remaining ?? e.attributes.duration);
}

export function nowItem(e: Ent | undefined, name: string, note: string | undefined, now: Date): NowItem | null {
  if (!e || BAD.has(e.state)) return null;
  const domain = (e.entity_id ?? '').split('.')[0];
  if (domain === 'timer') {
    if (e.state === 'idle') return null;
    return { name, value: mmss(timerRemaining(e, now)), note: note ?? (e.state === 'paused' ? 'Pausad' : '') };
  }
  if (domain === 'media_player') {
    if (!['playing', 'paused', 'buffering'].includes(e.state)) return null;
    const value = (e.attributes.source as string) || (e.attributes.media_title as string) || 'Spelar';
    return { name, value, note: note ?? (e.attributes.media_artist as string) ?? '' };
  }
  if (['off', 'idle', 'standby', '0', 'none', 'Klar', 'Av'].includes(e.state)) return null;
  const unit = e.attributes.unit_of_measurement as string | undefined;
  const value = unit === 'min' ? minutesLeft(Number(e.state) * 60) : unit ? `${e.state} ${unit}` : e.state;
  return { name, value, note: note ?? '' };
}

function roomOf(cfg: PanelConfig, key: string) {
  return cfg.rooms?.find((r) => r.key === key);
}

function warm(temp: number | null, below?: number) {
  return temp !== null && below !== undefined && temp < below;
}

export function mapRooms(ents: Ents, cfg: PanelConfig): Room[] {
  const rooms: Room[] = (cfg.rooms ?? []).map((rc) => {
    const temp = f(ents[rc.temperature ?? '']);
    const hum = f(ents[rc.humidity ?? '']);
    const lightEnts = (rc.lights ?? []).map((id) => ents[id]).filter(Boolean);
    const on = lightEnts.filter((l) => l.state === 'on');
    const level = on.length ? nearestLevel(on.reduce((s, l) => s + lightLevel(l), 0) / on.length) : 0;
    const media = rc.media ? ents[rc.media] : undefined;
    const presence = rc.presence ? ents[rc.presence] : undefined;
    const target = rc.targetHelper ? f(ents[rc.targetHelper]) : null;
    const isWarm = warm(temp, rc.warmBelow);
    const status = presence ? (presence.state === 'on' ? 'Någon är här' : 'Tomt') : '';
    return {
      key: rc.key,
      name: rc.name,
      temp,
      target,
      warm: isWarm,
      lamps: lightEnts.map((l) => nameOf(l, '')).filter(Boolean).join(', '),
      lightIds: rc.lights ?? [],
      level,
      media: media ? mediaText(media) : 'Ingen högtalare',
      playing: media?.state === 'playing',
      hasMedia: !!media,
      climate: rc.climate ? rc.climate + (hum !== null ? ` · fukt ${num(hum, 0)} %` : '') : '',
      status,
      summary: deg(temp) + (on.length ? ' · tänt' : ''),
    };
  });
  if (cfg.machines?.length) {
    const machines = mapMachines(ents, cfg);
    const running = machines.find((m) => m.state && !/klar|av|väntar|idle|off/i.test(m.state));
    rooms.push({
      key: 'maskiner', name: 'Maskiner', isMachines: true, temp: null, target: null, warm: false, lamps: '', lightIds: [],
      level: 0, media: '', playing: false, hasMedia: false, climate: '', status: 'Går när elen är billig',
      summary: running ? `${running.name.replace(/maskinen$/, '')} ${running.state}`.trim() : 'Inget går',
    });
  }
  return rooms;
}

function mediaText(m: Ent): string {
  if (m.state === 'playing') return [m.attributes.source || m.attributes.media_title, m.attributes.volume_level !== undefined && m.attributes.volume_level < 0.3 ? 'låg volym' : ''].filter(Boolean).join(' · ') || 'Spelar';
  if (m.state === 'paused') return 'Pausad';
  if (m.state === 'off' || m.state === 'standby') return 'Av';
  return 'Inget spelas';
}

export function mapMachines(ents: Ents, cfg: PanelConfig): Machine[] {
  return (cfg.machines ?? []).map((m) => {
    const e = ents[m.entity];
    return { name: m.name, state: e && !BAD.has(e.state) ? e.state + (e.attributes.unit_of_measurement ? ' ' + e.attributes.unit_of_measurement : '') : 'Okänt', note: m.note ?? '' };
  });
}

export function mapSecurity(ents: Ents, cfg: PanelConfig): HomeState['security'] {
  const sec = cfg.security ?? {};
  const checks: Check[] = [];
  const groups: SecurityGroup[] = [];
  const summaryRows: { name: string; value: string; warn: boolean }[] = [];

  for (const l of sec.locks ?? []) {
    const e = ents[l.entity];
    const locked = e?.state === 'locked';
    const value = !e || BAD.has(e.state) ? 'Svarar inte' : locked ? 'Låst' : e.state === 'unlocked' ? 'Olåst' : e.state;
    groups.push({ label: l.name.replace(/en$/, ''), value, warn: !locked });
    summaryRows.push({ name: l.name, value, warn: !locked });
    checks.push({ id: l.entity, text: locked ? `${l.name} är låst` : `${l.name} är olåst`, ok: locked, action: locked ? undefined : 'Lås' });
  }

  const openings = [...(sec.windows ?? []), ...(sec.doors ?? [])];
  const open = openings.filter((id) => ents[id]?.state === 'on');
  const known = openings.filter((id) => ents[id] && !BAD.has(ents[id].state));
  if (openings.length) {
    const closed = known.length - open.length;
    groups.push({
      label: 'Dörrar och fönster',
      value: open.length === 0 ? `Alla ${known.length} stängda` : `${closed} stängda · ${open.map((id) => nameOf(ents[id], id).toLowerCase()).join(', ')} öppet`,
      warn: open.length > 0,
    });
    for (const id of open) {
      const n = nameOf(ents[id], id);
      checks.push({ id, text: `${n} är öppet`, ok: false, action: 'Påminn mig' });
      summaryRows.push({ name: n, value: 'Öppet', warn: true });
    }
  }

  const motion = (sec.motion ?? []).filter((id) => ents[id]?.state === 'on').map((id) => nameOf(ents[id], id));
  if (sec.motion?.length) groups.push({ label: 'Rörelse', value: motion.length ? motion.join(', ') + ' just nu' : 'Ingen rörelse', warn: false });

  const smokeAlarm = (sec.smoke ?? []).some((id) => ents[id]?.state === 'on');
  const leak = (sec.leak ?? []).some((id) => ents[id]?.state === 'on');
  if (sec.smoke?.length) groups.push({ label: 'Rök och kolmonoxid', value: smokeAlarm ? 'LARM' : 'Alla fungerar', warn: smokeAlarm });
  if (sec.leak?.length) groups.push({ label: 'Vattenläckage', value: leak ? 'Vatten upptäckt' : 'Torrt', warn: leak });
  if (sec.doorbell) groups.push({ label: 'Dörrklocka', value: ents[sec.doorbell]?.state === 'on' ? 'Någon vid dörren' : 'Ingen vid dörren', warn: false });
  if (sec.stove) {
    const on = ents[sec.stove]?.state === 'on';
    checks.push({ id: sec.stove, text: on ? 'Spisen är på' : 'Spisen och ugnen är av', ok: !on });
  }

  const calm = smokeAlarm || leak ? 'Rök eller vatten: se Trygghet' : 'Rök och vatten: allt lugnt';
  return { checks, groups, summaryRows: summaryRows.slice(0, 3), calm, guestCode: null };
}

/** Dagens 24 timmar ur värmeplanens attribut. */
export function mapHeat(plan: Ent | undefined, modeEnt: Ent | undefined, ents: Ents, cfg: PanelConfig, now: Date): HeatPlan {
  const a = plan?.attributes ?? {};
  const modes = (a.modes as HeatPlan['modes']) ?? [
    { key: 'komfort', label: 'Komfort', hint: 'Aldrig svalare än inställt' },
    { key: 'balans', label: 'Balans', hint: 'Högst 1° svalare, högst 3 timmar' },
    { key: 'sparsam', label: 'Sparsam', hint: 'Högst 2° svalare, högst 4 timmar' },
  ];
  const modeKey = (modeEnt?.state ?? a.mode ?? 'balans').toString().toLowerCase();
  const dayCodes: string = a.day_codes ?? ''.padStart(a.start_hour ?? 0, 'n') + (a.codes ?? '');
  const dayPrices: (number | null)[] = a.day_prices ?? [...Array(a.start_hour ?? 0).fill(null), ...(a.today_prices ?? [])];
  const rooms = ((a.rooms as { key: string; name: string; rule: string; entity?: string }[]) ?? []).map((r) => {
    const rc = roomOf(cfg, r.key);
    const t = f(ents[r.entity ?? rc?.temperature ?? '']);
    return { name: r.name, rule: r.rule, now: deg(t), warm: warm(t, rc?.warmBelow) };
  });
  const status = (a.status as string) ?? (plan ? 'okänd' : 'saknas');
  return {
    mode: modeKey,
    modes,
    codes: dayCodes.padEnd(24, 'n').slice(0, 24),
    prices: Array.from({ length: 24 }, (_, i) => (dayPrices[i] ?? null)),
    nowHour: now.getHours(),
    text: (a.text as string) ?? 'Värmeplanen saknas. Starta värmestyrningen i Home Assistant (AppDaemon).',
    aria: (a.aria as string) ?? 'Värmeplan saknas',
    low: (a.low as string) ?? '–',
    cost: typeof a.cost_kr === 'number' ? a.cost_kr : null,
    baseline: typeof a.baseline_kr === 'number' ? a.baseline_kr : null,
    savedMonth: typeof a.month_saved_kr === 'number' ? a.month_saved_kr : null,
    status,
    approved: status === 'aktiv',
    shadow: a.writes_to_pump === false,
    rooms,
    usage: mapUsage(ents[cfg.usage ?? 'sensor.claude_home_forslag']),
  };
}

const KINDS = ['sanka', 'flytta', 'varning', 'mata'];

export function mapUsage(e: Ent | undefined): Usage | undefined {
  if (!e) return undefined;
  const a = e.attributes ?? {};
  const n = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : null);
  const week = (a.summary?.week ?? {}) as Record<string, { kwh?: number; kr?: number }>;
  const wk = (k: 'kwh' | 'kr') => (week.el_heat || week.el_hw ? (n(week.el_heat?.[k]) ?? 0) + (n(week.el_hw?.[k]) ?? 0) : null);
  const sugg = Array.isArray(a.suggestions) ? (a.suggestions as Record<string, unknown>[]) : [];
  return {
    learning: a.learning !== false,
    days: n(a.days) ?? 0,
    text: typeof a.text === 'string' ? a.text : '',
    suggestions: sugg
      .filter((x) => typeof x.id === 'string' && typeof x.title === 'string')
      .map((x) => ({
        id: x.id as string,
        kind: (KINDS.includes(x.kind as string) ? x.kind : 'sanka') as UsageSuggestion['kind'],
        title: x.title as string,
        text: typeof x.text === 'string' ? x.text : '',
        kwhYear: n(x.kwh_year),
        krYear: n(x.kr_year),
        where: x.where === 'pumpen' ? 'pumpen' : 'familjen',
      })),
    weekKwh: wk('kwh'),
    weekKr: wk('kr'),
    trendPct: n(a.summary?.trend_pct),
    hwProfile: Array.isArray(a.summary?.hw_profile) ? (a.summary.hw_profile as number[]).slice(0, 24) : [],
    done: (Array.isArray(a.done) ? (a.done as Record<string, unknown>[]) : []).map((d) => ({
      id: String(d.id),
      title: String(d.title ?? d.id),
      at: String(d.at ?? ''),
      pct: n((d.effect as { pct?: number } | null)?.pct),
    })),
  };
}

export function mapHealth(ents: Ents, referenced: string[]): { title: string; issues: HealthIssue[] } {
  const issues: HealthIssue[] = [];
  for (const id of referenced) {
    const e = ents[id];
    if (e && e.state === 'unavailable') issues.push({ id, text: `${nameOf(e, id)} svarar inte`, action: 'Visa hur' });
  }
  for (const [id, e] of Object.entries(ents)) {
    if (e.attributes?.device_class === 'battery' && e.attributes?.unit_of_measurement === '%') {
      const v = f(e);
      if (v !== null && v < 20) issues.push({ id, text: `${nameOf(e, id).replace(/ batteri$/i, '')} har lite batteri`, action: 'Lägg på listan' });
    }
  }
  const n = issues.length;
  const words = ['Inget', 'En sak', 'Två saker', 'Tre saker'];
  const title = n === 0 ? 'Allt fungerar.' : `${words[n] ?? `${n} saker`} behöver dig. Resten fungerar.`;
  return { title, issues: issues.slice(0, 4) };
}

export function mapCategories(ents: Ents): { name: string; state: string }[] {
  const list = Object.values(ents);
  const count = (pred: (e: Ent) => boolean) => list.filter(pred).length;
  const dom = (e: Ent) => (e.entity_id ?? '').split('.')[0];
  const dc = (e: Ent) => e.attributes?.device_class;
  const cats: [string, number, string][] = [
    ['Ljus', count((e) => dom(e) === 'light'), 'lampor'],
    ['Lås', count((e) => dom(e) === 'lock'), 'lås'],
    ['Dörrar och fönster', count((e) => dom(e) === 'binary_sensor' && ['door', 'window', 'opening', 'garage_door'].includes(dc(e))), 'sensorer'],
    ['Larm', count((e) => dom(e) === 'alarm_control_panel' || dom(e) === 'siren'), 'enheter'],
    ['Rörelse', count((e) => dom(e) === 'binary_sensor' && ['motion', 'occupancy', 'presence'].includes(dc(e))), 'sensorer'],
    ['Rök och kolmonoxid', count((e) => dom(e) === 'binary_sensor' && ['smoke', 'carbon_monoxide', 'gas'].includes(dc(e))), 'larm'],
    ['Vattenläckage', count((e) => dom(e) === 'binary_sensor' && dc(e) === 'moisture'), 'sensorer'],
    ['Klimat', count((e) => dom(e) === 'sensor' && dc(e) === 'temperature'), 'givare'],
    ['Musik och tv', count((e) => dom(e) === 'media_player'), 'spelare'],
    ['Energi', count((e) => dom(e) === 'sensor' && ['energy', 'power'].includes(dc(e))), 'mätare'],
    ['Kontakter', count((e) => dom(e) === 'switch'), 'st'],
    ['Kalendrar', count((e) => dom(e) === 'calendar'), 'st'],
  ];
  return cats.map(([name, n, unit]) => ({ name, state: n ? `${n} ${unit}` : 'Inga än' }));
}

export function mapJournal(e: Ent | undefined): JournalEntry[] {
  const list = (e?.attributes?.entries as any[]) ?? [];
  return list.map((x) => ({ id: String(x.id), t: x.t, text: x.text, who: x.who, canUndo: !!x.canUndo }));
}

export function mapTimers(ents: Ents, ids: string[], now: Date): Timer[] {
  return ids
    .map((id) => ents[id])
    .filter((e): e is Ent => !!e && e.state !== 'idle' && !BAD.has(e.state))
    .map((e) => ({ id: e.entity_id ?? '', name: nameOf(e, ''), remaining: timerRemaining(e, now), paused: e.state === 'paused' }));
}

export function mapLights(ents: Ents, ids: string[]): Light[] {
  return ids
    .filter((id) => ents[id])
    .map((id) => ({ id, name: nameOf(ents[id], id), on: ents[id].state === 'on', level: lightLevel(ents[id]) || 100 }));
}

export function mapHomeHeat(ents: Ents, cfg: PanelConfig): HomeState['homeHeat'] {
  const keys = cfg.home?.heatRooms ?? (cfg.rooms ?? []).slice(0, 3).map((r) => r.key);
  const rs = keys.map((k) => roomOf(cfg, k)).filter((r): r is NonNullable<typeof r> => !!r);
  const first = rs[0];
  const t0 = first ? f(ents[first.temperature ?? '']) : null;
  return {
    main: deg(t0),
    mainLabel: first?.name === 'Vardagsrum' ? 'Kök och vardagsrum' : first?.name ?? '',
    rows: rs.slice(1, 3).map((r) => {
      const t = f(ents[r.temperature ?? '']);
      return { name: r.name, value: deg(t), warm: warm(t, r.warmBelow) };
    }),
  };
}

export function eventTime(start: string | undefined): string {
  if (!start) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(start)) return 'Heldag';
  return clock(new Date(start));
}

/** Allt utom samtal och sådant som hålls lokalt. */
export function mapAll(ents: Ents, cfg: PanelConfig, extras: Extras, now: Date): Partial<HomeState> {
  const brief = ents[cfg.brief ?? ''];
  const plan = ents[cfg.plan ?? ''];
  const proposal = (brief?.attributes?.forslag as string) || '';
  const sceneSel = ents[cfg.sceneSelect ?? ''];
  const referenced = [
    ...(cfg.rooms ?? []).flatMap((r) => [r.temperature, ...(r.lights ?? [])]),
    ...(cfg.security?.windows ?? []),
    ...(cfg.security?.doors ?? []),
    ...(cfg.security?.locks ?? []).map((l) => l.entity),
  ].filter((x): x is string => !!x);

  return {
    name: cfg.name ?? '',
    now,
    outdoor: f(ents[cfg.outdoor ?? '']),
    alarm: cfg.alarm ? mapAlarm(ents[cfg.alarm]?.state) : 'disarmed',
    brief: {
      text: (brief?.attributes?.text as string) || (plan?.attributes?.text as string) || `Hej${cfg.name ? ' ' + cfg.name : ''}. Inget särskilt just nu.`,
      proposal,
      answered: proposal ? extras.answered[proposal] ?? '' : '',
    },
    scenes: ((sceneSel?.attributes?.options as string[]) ?? []).filter((o) => o !== 'Ingen'),
    scene: sceneSel && sceneSel.state !== 'Ingen' ? sceneSel.state : null,
    homeLights: mapLights(ents, cfg.home?.lights ?? []),
    homeHeat: mapHomeHeat(ents, cfg),
    nowItems: (cfg.home?.now ?? []).map((n) => nowItem(ents[n.entity], n.name, n.note, now)).filter((x): x is NowItem => !!x).slice(0, 4),
    rooms: mapRooms(ents, cfg),
    machines: mapMachines(ents, cfg),
    security: mapSecurity(ents, cfg),
    heat: mapHeat(plan, ents[cfg.heatMode ?? ''], ents, cfg, now),
    calendar: { today: extras.calendarToday, tomorrow: extras.calendarTomorrow, note: '' },
    timers: mapTimers(ents, cfg.timers ?? [], now),
    shopping: extras.shopping,
    journal: mapJournal(ents[cfg.journal ?? '']),
    permissions: (cfg.permissions ?? []).filter((p) => ents[p.entity]).map((p) => ({ id: p.entity, name: p.name, on: ents[p.entity].state === 'on' })),
    health: mapHealth(ents, referenced),
    categories: mapCategories(ents),
  };
}
