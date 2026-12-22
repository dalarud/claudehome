// Ren logik för hemmets gemensamma saker (hem.ts): tid i Stockholm, kalenderrader
// från telefonens Genväg, inköpslistans synk med Påminnelser och väckarklockans tider.
// Inga beroenden, så att det går att testa.

export const TZ = 'Europe/Stockholm';

// ---- tid ---------------------------------------------------------------------

/** Datum och klockslag i Stockholm för en tidpunkt. wd: 0 = söndag. */
export function sthlm(ms: number): { y: number; mo: number; d: number; h: number; mi: number; wd: number; date: string; time: string } {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  const y = +p.year, mo = +p.month, d = +p.day, h = +p.hour % 24, mi = +p.minute;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  const two = (n: number) => String(n).padStart(2, '0');
  return { y, mo, d, h, mi, wd, date: `${y}-${two(mo)}-${two(d)}`, time: `${two(h)}:${two(mi)}` };
}

/** Tidpunkten för ett klockslag i Stockholm (sommartid hanteras). */
export function fromSthlm(y: number, mo: number, d: number, h: number, mi: number): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let t = guess;
  for (let i = 0; i < 2; i++) {
    const s = sthlm(t);
    const diff = Date.UTC(s.y, s.mo - 1, s.d, s.h, s.mi) - guess;
    if (!diff) break;
    t -= diff;
  }
  return t;
}

// ---- kalender från Genvägar ----------------------------------------------------

export interface HemEvent {
  date: string;
  /** "HH:MM", tom för heldag. */
  time: string;
  end?: string;
  title: string;
  cal?: string;
  /** Raden precis som telefonen skrev den: genvägen känner igen händelsen på den när den ska tas bort. */
  rad?: string;
}

/** En händelse som ska tas bort i en telefon, nästa gång dess genväg körs. */
export interface TaBort {
  rad: string;
  date: string;
  time: string;
  title: string;
  at: number;
}

/** Nyckeln genvägen slår upp en händelse med: raden med bara a–z och 0–9 (som genvägens Ersätt text). */
export const taBortNyckel = (rad: string) => rad.replace(/[^A-Za-z0-9]/g, '');

/**
 * Efter en synk: det som inte längre finns i telefonen är borttaget (klart), resten väntar.
 * Det som väntat i två veckor släpps.
 */
export function efterSynk(ko: TaBort[], rader: string[], now: number): { kvar: TaBort[]; klara: TaBort[] } {
  const finns = new Set(rader.map((r) => r.trim()));
  const kvar: TaBort[] = [];
  const klara: TaBort[] = [];
  for (const x of ko) {
    if (!finns.has(x.rad)) klara.push(x);
    else if (x.at > now - 14 * 86400_000) kvar.push(x);
  }
  return { kvar, klara };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const MONTHS_EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** En tidpunkt som Genvägar skriver den: ISO 8601, "2026-12-17 09:00" eller "17 dec. 2026 09:00". */
export function parseWhen(raw: string): { ms: number; hasTime: boolean } | null {
  const s = raw.trim().replace(/\u202f|\u00a0/g, ' ');
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2})[:.](\d{2})(?:[:.]\d{2}(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/);
  if (m) {
    const [, y, mo, d, h, mi, z] = m;
    if (h === undefined) return { ms: fromSthlm(+y, +mo, +d, 0, 0), hasTime: false };
    if (z) {
      const off = z === 'Z' ? 0 : (z[0] === '-' ? -1 : 1) * (+z.slice(1, 3) * 60 + +z.slice(-2));
      return { ms: Date.UTC(+y, +mo - 1, +d, +h, +mi) - off * 60_000, hasTime: true };
    }
    return { ms: fromSthlm(+y, +mo, +d, +h, +mi), hasTime: true };
  }
  // "Dec 17, 2026 at 9:00 AM" (engelska)
  const en = s.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})(?:,?\s*(?:at\s*)?(\d{1,2}):(\d{2})\s*([AaPp][Mm])?)?/);
  if (en) {
    const mo = MONTHS_EN.indexOf(en[1].toLowerCase());
    if (mo >= 0) {
      const hasTime = en[4] !== undefined;
      let h = hasTime ? +en[4] : 0;
      if (en[6]) h = (h % 12) + (/p/i.test(en[6]) ? 12 : 0);
      return { ms: fromSthlm(+en[3], mo + 1, +en[2], h, hasTime ? +en[5] : 0), hasTime };
    }
  }
  m = s.toLowerCase().match(/^(\d{1,2})\s+([a-zåäö]+)\.?\s+(\d{4})(?:,?\s*(?:kl\.?\s*|at\s*)?(\d{1,2})[:.](\d{2}))?/);
  if (m) {
    const mon = m[2].slice(0, 3);
    let mo = MONTHS.indexOf(mon);
    if (mo < 0) mo = MONTHS_EN.indexOf(mon);
    if (mo < 0) return null;
    const hasTime = m[4] !== undefined;
    return { ms: fromSthlm(+m[3], mo + 1, +m[1], hasTime ? +m[4] : 0, hasTime ? +m[5] : 0), hasTime };
  }
  return null;
}

/**
 * Kalenderrader från Genvägen: en händelse per rad, "start | slut | titel | kalender".
 * Heldagar känns igen på att tiden saknas eller att de går midnatt till midnatt.
 * Händelser över flera dagar visas på varje dag (högst 14).
 */
export function parseCalendar(text: string, now: number, days = 14): HemEvent[] {
  const out: HemEvent[] = [];
  const first = sthlm(now).date;
  const last = sthlm(now + days * 86400_000).date;
  for (const line of text.split(/\r?\n/)) {
    const parts = line.split(/\s*[|¦]\s*/);
    if (parts.length < 3) continue;
    const start = parseWhen(parts[0]);
    const end = parseWhen(parts[1]);
    const title = parts[2].trim().slice(0, 80);
    if (!start || !title) continue;
    const s = sthlm(start.ms);
    const e = end ? sthlm(end.ms) : null;
    const allDay = !start.hasTime || (s.time === '00:00' && (!e || e.time === '00:00') && (!end || end.ms - start.ms >= 86400_000 - 60_000));
    const cal = parts[3]?.trim().slice(0, 40) || undefined;
    const rad = line.trim().slice(0, 400);
    if (allDay) {
      const stop = end && end.ms > start.ms ? end.ms - 60_000 : start.ms;
      for (let t = start.ms, n = 0; t <= stop && n < 14; t += 86400_000, n++) {
        const d = sthlm(t).date;
        if (d >= first && d <= last) out.push({ date: d, time: '', title, cal, rad });
      }
    } else if (s.date >= first && s.date <= last) {
      out.push({ date: s.date, time: s.time, end: e && e.date === s.date ? e.time : undefined, title, cal, rad });
    }
  }
  return out.slice(0, 300);
}

/** Familjens kalendrar ihop: samma händelse från två telefoner visas en gång, med båda personerna. */
export function mergeCalendars(byPerson: { person: string; events: HemEvent[] }[]): (HemEvent & { people: string[] })[] {
  const map = new Map<string, HemEvent & { people: string[] }>();
  for (const { person, events } of byPerson)
    for (const e of events) {
      const key = `${e.date}|${e.time}|${e.title.toLowerCase()}`;
      const hit = map.get(key);
      if (hit) {
        if (!hit.people.includes(person)) hit.people.push(person);
      } else {
        // Raden stannar på servern (panelen behöver den inte).
        const { rad: _rad, ...utan } = e;
        map.set(key, { ...utan, people: [person] });
      }
    }
  return [...map.values()].sort((a, b) => (a.date + (a.time || '00:00')).localeCompare(b.date + (b.time || '00:00')));
}

// ---- inköpslistan --------------------------------------------------------------

export interface ShopEntry {
  id: string;
  name: string;
  done: boolean;
  at: number;
  by?: string;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
export const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Rader från en telefon eller Siri: en sak per rad, eller kommaseparerat. */
export function splitItems(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/\r?\n|,/)) {
    const t = raw.replace(/^[\s•\-*☐◯○]+/, '').trim().slice(0, 60);
    if (t && !seen.has(norm(t))) {
      seen.add(norm(t));
      out.push(t);
    }
  }
  return out.slice(0, 100);
}

/**
 * Panelen skickar hela sin lista och de id:n den kände till när den senast hämtade.
 * Saker som någon annan lagt till under tiden (telefon, Siri) behålls; det panelen
 * tagit bort försvinner.
 */
export function mergeFromPanel(server: ShopEntry[], panel: { id: string; name: string; done: boolean }[], known: string[], now: number): ShopEntry[] {
  const byId = new Map(server.map((x) => [x.id, x]));
  const out: ShopEntry[] = panel.slice(0, 200).map((p) => {
    const s = byId.get(p.id);
    const name = String(p.name).slice(0, 60);
    return s && s.name === name && s.done === p.done ? s : { id: String(p.id).slice(0, 24), name, done: !!p.done, at: now, by: s?.by ?? 'panelen' };
  });
  const have = new Set(out.map((x) => x.id));
  const knew = new Set(known);
  for (const s of server) if (!have.has(s.id) && !knew.has(s.id)) out.push(s);
  return out;
}

/**
 * Synk med en telefons lista i Påminnelser. phone = det som är oavbockat där nu.
 * seen = det telefonen hade förra gången. Svarar med nya listan, vad telefonen ska
 * lägga till och vad den ska bocka av.
 */
export function syncPhone(
  server: ShopEntry[],
  phone: string[],
  seen: string[],
  now: number,
  by: string,
  newId: () => string,
): { list: ShopEntry[]; add: string[]; complete: string[]; seen: string[] } {
  const P = new Map(phone.map((p) => [norm(p), p]));
  const S = new Set(seen.map(norm));
  const list = server.map((x) => ({ ...x }));
  const add: string[] = [];
  const complete: string[] = [];
  const open = new Map(list.filter((x) => !x.done).map((x) => [norm(x.name), x]));
  for (const [k, item] of open) {
    if (P.has(k)) continue;
    if (S.has(k)) {
      // Bockades av i telefonen.
      item.done = true;
      item.at = now;
      item.by = by;
    } else add.push(item.name);
  }
  for (const [k, name] of P) {
    if (open.has(k)) continue;
    const done = list.find((x) => x.done && norm(x.name) === k);
    if (S.has(k)) complete.push(name); // avbockad eller borttagen någon annanstans
    else if (done) {
      done.done = false;
      done.at = now;
      done.by = by;
    } else list.push({ id: newId(), name: cap(name.slice(0, 60)), done: false, at: now, by });
  }
  const nextSeen = [...[...P.keys()].filter((k) => !complete.some((c) => norm(c) === k)), ...add.map(norm)];
  return { list: list.slice(-200), add, complete, seen: [...new Set(nextSeen)] };
}

// ---- väckarklockan ---------------------------------------------------------------

export interface Vack {
  id: string;
  /** "HH:MM" i Stockholm. */
  time: string;
  /** Veckodagar, 0 = söndag. Tom = en gång. */
  days: number[];
  on: boolean;
  label: string;
  sound: { kind: 'spotify'; uri: string; name: string } | { kind: 'ton'; ton: string };
  /** Spotify-högtalaren. null = panelen själv. */
  speaker: { id: string; name: string } | null;
  volume: number;
  ramp: boolean;
  preheat: boolean;
  person?: string | null;
  /** Hoppa över nästa gång (tidpunkten som hoppas över). */
  skip?: number | null;
  snooze?: number | null;
  /** Senast utlöst (den planerade tidpunkten), så att samma väckning inte går två gånger. */
  fired?: number | null;
  ring?: { at: number; ok: boolean; err?: string; vol: number; step: number; next: number | null } | null;
}

/** Nästa planerade väckning (utan snooze), eller null om den är av. */
export function nextRing(v: Vack, now: number): number | null {
  if (!v.on) return null;
  const m = v.time.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const s = sthlm(now);
  for (let i = 0; i < 9; i++) {
    const day = sthlm(fromSthlm(s.y, s.mo, s.d, 12, 0) + i * 86400_000);
    const t = fromSthlm(day.y, day.mo, day.d, +m[1], +m[2]);
    if (t <= now - 60_000) continue;
    if (v.days.length && !v.days.includes(day.wd)) continue;
    if (v.fired && t <= v.fired) continue;
    if (v.skip && Math.abs(t - v.skip) < 60_000) continue;
    return t;
  }
  return null;
}

/** När något med väckarklockorna ska hända härnäst: väckning, snooze eller nästa volymsteg. */
export function nextDue(list: Vack[], now: number): number | null {
  let best: number | null = null;
  const take = (t: number | null | undefined) => {
    if (t && (best === null || t < best)) best = t;
  };
  for (const v of list) {
    take(nextRing(v, now));
    take(v.snooze);
    take(v.ring?.next);
  }
  return best;
}
