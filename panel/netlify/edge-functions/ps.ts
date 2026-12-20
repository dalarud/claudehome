// PlayStation Family via panelens server: se vad barnen spelar, hur mycket tid
// som är använd och kvar i dag, och ge eller ta tid.
//
// Sony har inget öppet API för det här. Anropen följer det öppna Python-paketet
// psnfamily (MIT, github.com/parkee/psnfamily) som har tagit fram hur PS Family-
// appen pratar med Sony, och använder samma appidentitet som appen. Det är
// inofficiellt: Sony kan ändra det när som helst, och det sker på kontoägarens
// eget ansvar. Familjeansvarigas npsso används bara en gång för att få nycklar,
// sparas aldrig, och allt ligger bakom kodspärren (gate.ts).
//
//   GET    /ps/status                → { configured, refreshExp, members }
//   PUT    /ps/nyckel {npsso}        → logga in (npsso byts mot nycklar)
//   DELETE /ps/nyckel                → logga ut
//   GET    /ps/barn[?farsk|?snabb]   → { barn: Child[], at }
//   POST   /ps/tid {memberId, accountId, minuter, vem}   (+/- i kvartar) → { ok, entry, barn }
//   POST   /ps/tid {memberId, accountId, satt, vem}      (ångra: sätt tillbaka)
//   GET    /ps/logg?efter=ms         → ändringar för panelens Dagbok
//   GET/PUT /ps/varna {pa}           → push till telefonerna när fem minuter är kvar
//
// Vakten (psTick) körs av serverns schema: var femte minut ser den vem som spelar,
// och medan någon spelar räknar den ut när fem minuter är kvar och vaknar då.

import { getStore } from '@netlify/blobs';
import { noteraFel } from '../lib/halsa-fel';
import { pushTo } from './larm.ts';
import { MIN_LIMIT, VARNA_SEK, avrundatTillKvart, dagSthlm, nextLimit, vaktLage, sonyVarde, todayLimit, tolkaSvar, usedToday, type Child, type Playtime, type SonySatt } from '../lib/ps';

const AUTHORIZE = 'https://ca.account.sony.com/api/authz/v3/oauth/authorize';
const TOKEN = 'https://ca.account.sony.com/api/authz/v3/oauth/token';
const GQL = 'https://m.np.playstation.com/api/graphql/v1/op';
// PS Family-appens identitet (publicerad i psnfamily).
const CLIENT_ID = '90765a7f-5d37-49e0-8526-b86b459da220';
const CLIENT_SECRET = 'ZEH6o8MjfVEK30ga';
const REDIRECT = 'com.playstation.ohana.android.scecompcall://redirect';
const SCOPE = 'mobile:family';
const UA = 'com.playstation.ohana.android/26.4.0 (Android) okhttp/4.12.0';

const OPS = {
  ohanaGetFamilyMembers: '0c6c570e23c0dbbd602fd4154113884d8d36b7190348b7624252b4baaa0fa9ea',
  ohanaGetChildPresences: 'd39d11b74e66fa877544cacced1ba274eb0ff1cb3f756d216d86951124af733d',
  ohanaGetPlaytimeLimitData: '6d864cedf3f6b16238759aa5a21adfe8ba55a2c001681c8e13b44608ae549cde',
  ohanaGetPlaytime: 'bf536bc6bcffabd3544c4b36641ac0d61c08c0f507f6d46036220ec224dae2b8',
  ohanaGetPlaytimeLimitsForEditDailyLimitScreen: 'cbafc1ba35fceb9f5df53bab4a546259c0e475afe85defa30e9c008734394b17',
  ohanaGetWhenPlaytimeEndsData: '91f96139d644109cc6ed79fb2454c93db24da4d8c99976ceef27072fb675ce30',
  updateTodaysPlaytimeLimit: '2b86536fc8f6836ad033649722208f5d1c4baa9c591096dd55fd35ff42681517',
} as const;

type Auth = { access: string; accessExp: number; refresh: string; refreshExp: number; saved: number };
type Member = { memberId: string; accountId: string; namn: string; bild?: string };
type Logg = { id: string; at: number; text: string; vem: string; memberId: string; accountId: string; fore: number | null; efter: number;
  /** Ångra sätter tillbaka det här (null = tillbaka till veckoschemat). */
  angra: number | null };

const store = () => getStore({ name: 'ps', consistency: 'strong' });
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

class PsError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

// Lugnt tempo mot Sony: högst ett anrop per 1,2 sekunder.
let lastCall = 0;
async function gap() {
  const wait = lastCall + 1200 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
}

async function tokenRequest(form: Record<string, string>): Promise<Auth> {
  const res = await fetch(TOKEN, {
    method: 'POST',
    headers: { authorization: 'Basic ' + btoa(`${CLIENT_ID}:${CLIENT_SECRET}`), 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA },
    body: new URLSearchParams(form).toString(),
  });
  const d = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || !d.access_token) throw new PsError(res.status === 400 || res.status === 401 ? 'Sony godtog inte inloggningen. Hämta en ny npsso och försök igen.' : `Sony svarade ${res.status}.`, 401);
  const now = Date.now();
  return {
    access: String(d.access_token),
    accessExp: now + Number(d.expires_in ?? 3600) * 1000,
    refresh: String(d.refresh_token ?? ''),
    refreshExp: now + Number(d.refresh_token_expires_in ?? 5_184_000) * 1000,
    saved: now,
  };
}

async function login(npsso: string): Promise<Auth> {
  const u = new URL(AUTHORIZE);
  for (const [k, v] of Object.entries({ access_type: 'offline', client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPE })) u.searchParams.set(k, v);
  const res = await fetch(u, { headers: { cookie: `npsso=${npsso}`, 'user-agent': UA }, redirect: 'manual' });
  const loc = res.headers.get('location') ?? '';
  const code = (() => {
    try {
      return new URL(loc.replace(/^com\.playstation[^:]*:\/\//, 'https://x/')).searchParams.get('code');
    } catch {
      return null;
    }
  })();
  if (!code) throw new PsError('Sony gav ingen inloggning för den npsso-koden. Logga in på playstation.com igen och hämta en ny.', 401);
  return tokenRequest({ code, redirect_uri: REDIRECT, grant_type: 'authorization_code', token_format: 'jwt' });
}

async function auth(force = false): Promise<Auth> {
  const a = (await store().get('auth', { type: 'json' })) as Auth | null;
  if (!a) throw new PsError('PlayStation är inte kopplat. Logga in under Kopplingar › PlayStation.', 409);
  if (!force && Date.now() < a.accessExp - 60_000) return a;
  if (!a.refresh || Date.now() > a.refreshExp) {
    await noteraFel('ps', 'PlayStation-inloggningen har gått ut');
    throw new PsError('PlayStation-inloggningen har gått ut (efter ca två månader). Logga in igen med en ny npsso.', 401);
  }
  const n = await tokenRequest({ refresh_token: a.refresh, grant_type: 'refresh_token', token_format: 'jwt', scope: SCOPE }).catch(async (e) => {
    if (e instanceof PsError && e.status === 401) await noteraFel('ps', 'Sony godtar inte PlayStation-inloggningen längre');
    throw e;
  });
  // Utan ny förnyelsenyckel gäller den gamla, med sin gamla utgång.
  if (!n.refresh) {
    n.refresh = a.refresh;
    n.refreshExp = a.refreshExp;
  }
  await noteraFel('ps', null);
  await store().setJSON('auth', n);
  return n;
}

let lastErrors: unknown = null;
async function gql<T = Record<string, any>>(op: keyof typeof OPS, variables: Record<string, unknown>): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const a = await auth(attempt > 0);
    await gap();
    const res = await fetch(GQL, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${a.access}`,
        'content-type': 'application/json',
        accept: 'application/json',
        'apollographql-client-name': 'ohana',
        'apollographql-client-version': '26.4.0',
        'user-agent': UA,
      },
      body: JSON.stringify({ operationName: op, variables, extensions: { persistedQuery: { version: 1, sha256Hash: OPS[op] } } }),
    });
    if (res.status === 401 && attempt === 0) continue;
    const d = (await res.json().catch(() => ({}))) as { data?: T; errors?: { message?: string }[] };
    lastErrors = d.errors ?? null;
    if (d.errors?.length && d.data && Object.values(d.data as object).some((v) => v)) return d.data as T; // delvis svar: använd det som kom
    if (res.status === 403) throw new PsError('Sony nekade. Kontot måste vara familjeansvarig (Family Manager) i PlayStation-familjen.', 403);
    if (res.status === 401) throw new PsError('Sony godtar inte inloggningen längre. Logga in igen.', 401);
    if (d.errors?.length) throw new PsError(`Sony: ${d.errors[0].message || JSON.stringify(d.errors[0]).slice(0, 300)}`);
    if (!res.ok) throw new PsError(`Sony svarade ${res.status}.`);
    return (d.data ?? {}) as T;
  }
  throw new PsError('Sony godtar inte inloggningen.', 401);
}

/** Familjen ändras sällan: spara listan i sex timmar. */
async function members(fresh = false): Promise<Member[]> {
  const c = (await store().get('medlemmar', { type: 'json' })) as { list: Member[]; at: number } | null;
  if (c && !fresh && Date.now() - c.at < 6 * 3600_000) return c.list;
  const list = await membersFromSony();
  await store().setJSON('medlemmar', { list, at: Date.now() });
  return list;
}

async function membersFromSony(): Promise<Member[]> {
  const d = await gql<{ familyMembers?: { id: string; identity?: Record<string, any> }[] }>('ohanaGetFamilyMembers', {});
  return (d.familyMembers ?? [])
    .filter((m) => String(m.identity?.familyRole ?? '').toUpperCase() === 'CHILD')
    .map((m) => ({ memberId: m.id, accountId: String(m.identity?.accountId ?? ''), namn: String(m.identity?.onlineId ?? m.identity?.displayName ?? 'Barn'), bild: m.identity?.displayPicture?.url }));
}

async function playtime(accountId: string): Promise<Playtime> {
  const d = await gql<{ familyMember?: { playtime?: Playtime | null } }>('ohanaGetPlaytimeLimitData', { accountId });
  const pt = d.familyMember?.playtime;
  if (!pt || !pt.limitSettings) {
    const e = (lastErrors as { extensions?: { errorCode?: number; statusCode?: number } }[] | null)?.[0]?.extensions;
    throw new PsError(
      e?.statusCode === 401 || e?.statusCode === 403
        ? `Sony låter inte det inloggade kontot se speltiden för det här barnet (fel ${e.errorCode ?? e.statusCode}). Kontot behöver vara förälder eller vårdnadshavare för barnet i PS Family.`
        : 'Sony skickade ingen speltid för det här barnet.',
      403,
    );
  }
  return pt;
}

async function children(): Promise<Child[]> {
  const ms = await members();
  if (!ms.length) return [];
  const pres = await gql<{ childPresences?: Record<string, any>[] }>('ohanaGetChildPresences', { accountIds: ms.map((m) => m.accountId), includeNowPlaying: true }).catch(() => ({ childPresences: [] }));
  const out: Child[] = [];
  const vakt = await vaktState();
  for (const m of ms) {
    const p = pres.childPresences?.find((x) => String(x.accountId) === m.accountId);
    let fel: string | undefined;
    const pt = await playtime(m.accountId).catch((e: Error) => ((fel = e.message), null));
    const c = buildChild(m, p, pt, fel);
    const sedan = vakt[m.memberId]?.sedan;
    out.push(c.spelar && sedan ? { ...c, sedan } : c);
  }
  return out;
}

type Presence = Record<string, any> | undefined;
function buildChild(m: Member, p: Presence, pt: Playtime | null, fel?: string): Child {
  const lim = todayLimit(pt);
  const used = usedToday(pt);
  const t = p?.nowPlayingTitle?.title;
  return {
    ...m,
    online: String(p?.onlineStatus ?? '').toUpperCase() === 'ONLINE',
    spelar: t?.name ? { titel: String(t.name), plattform: String(t.platform ?? p?.lastPlatform ?? '') } : null,
    senast: p?.lastOnlineDate,
    gransMin: lim.sec === null ? null : Math.round(lim.sec / 60),
    idag: lim.once,
    anvMin: Math.round(used / 60),
    kvarMin: lim.sec === null ? null : Math.max(0, Math.round((lim.sec - used) / 60)),
    anvSek: used,
    kvarSek: lim.sec === null ? null : Math.max(0, lim.sec - used),
    ...(Number.isFinite(Date.parse(pt?.history?.lastUpdatedDate ?? '')) ? { uppdaterad: Date.parse(pt!.history!.lastUpdatedDate!) } : {}),
    slutAtgard: pt?.limitSettings?.onLimitReached,
    ...(fel ? { fel } : {}),
  };
}

/** Veckoschemats gräns i dag (utan dagens ändring), sekunder. */
function scheduleLimit(pt: Playtime): number | null {
  const rest = { ...pt, limitSettings: { ...pt.limitSettings, limits: (pt.limitSettings?.limits ?? []).filter((l) => l.recurrence?.toUpperCase() !== 'ONCE') } };
  return rest.limitSettings.limits.length ? todayLimit(rest).sec : null;
}

async function send(memberId: string, value: string): Promise<void> {
  const d = await gql<{ updateTodaysPlaytimeLimit?: { success?: boolean } }>('updateTodaysPlaytimeLimit', { familyMemberId: memberId, playtimeDurationChange: value });
  if (d.updateTodaysPlaytimeLimit?.success === false) throw new PsError('Sony tog inte emot ändringen.');
}

/**
 * Sätt dagens gräns till `mal` sekunder och kontrollera hos Sony att det blev så.
 * Tolkar Sony värdet på det andra sättet rättar panelen direkt och kommer ihåg det.
 */
async function setToday(memberId: string, accountId: string, mal: number): Promise<{ fore: number | null; efter: number | null; pt: Playtime; rattat: boolean }> {
  let satt: SonySatt = ((await store().get('satt', { type: 'json' })) as { satt?: SonySatt } | null)?.satt ?? 'delta';
  const pt0 = await playtime(accountId);
  const fore = todayLimit(pt0).sec;
  if (fore === mal) return { fore, efter: fore, pt: pt0, rattat: false };
  await send(memberId, sonyVarde(satt, fore, mal));
  let pt = await playtime(accountId);
  let efter = todayLimit(pt).sec;
  if (efter === fore) {
    // Sony kan ligga en stund efter.
    pt = await playtime(accountId);
    efter = todayLimit(pt).sec;
  }
  const t = tolkaSvar(satt, fore, mal, efter);
  // Oförändrad gräns utan någon ändring för i dag: Sony har inte tagit emot den än, inget att lära.
  if (t.annatSatt && efter === fore && !todayLimit(pt).once) t.annatSatt = false;
  let rattat = false;
  if (!t.ok && t.annatSatt) {
    satt = satt === 'delta' ? 'absolut' : 'delta';
    await store().setJSON('satt', { satt, lart: Date.now() });
    await send(memberId, sonyVarde(satt, efter, mal));
    pt = await playtime(accountId);
    efter = todayLimit(pt).sec;
    rattat = true;
  }
  return { fore, efter, pt, rattat };
}

/** Hur fint panelen ändrar tiden, i minuter: 1, eller 15 om Sony har visat att den avrundar till kvartar. */
async function steg(): Promise<number> {
  return ((await store().get('steg', { type: 'json' })) as { steg?: number } | null)?.steg ?? 1;
}

/** Lägg in ett barn i det sparade läget, så att nästa hämtning går snabbt. */
async function patchCache(c: Child): Promise<void> {
  const cur = (await store().get('barn', { type: 'json' })) as { barn: Child[]; at: number } | null;
  if (!cur) return;
  await store().setJSON('barn', { barn: cur.barn.map((x) => (x.memberId === c.memberId ? { ...c, online: x.online, spelar: x.spelar, senast: x.senast } : x)), at: cur.at });
}

/** `snabb`: ge det sparade läget direkt, hur gammalt det än är (panelen hämtar färskt efteråt). */
async function cachedChildren(fresh: boolean, snabb = false): Promise<{ barn: Child[]; at: number }> {
  const c = (await store().get('barn', { type: 'json' })) as { barn: Child[]; at: number } | null;
  if (c && !fresh && (snabb || Date.now() - c.at < 60_000)) return c;
  const v = { barn: await children(), at: Date.now() };
  await store().setJSON('barn', v);
  return v;
}


// ---- vakten: push när fem minuter är kvar ----------------------------------

interface VaktBarn { sedan: number | null; varnad?: { dag: string; grans: number } }
type Vakt = Record<string, VaktBarn>;
const vaktState = async () => ((await store().get('vakt', { type: 'json' })) as Vakt | null) ?? {};
const varnaPa = async () => (((await store().get('varna', { type: 'json' })) as { pa?: boolean } | null)?.pa ?? true);

type Scheduler = (at: number | null) => Promise<void>;
const scheduler = () => (globalThis as unknown as { __psSchedule?: Scheduler }).__psSchedule;

/**
 * Ett varv av vakten. Ser vem som spelar; för den som spelar hämtas speltiden och räknas
 * fram vad som är kvar just nu. Vid fem minuter kvar går en push till telefonerna, med
 * knappar för +30 min och +1 h. Svarar när vakten ska köras nästa gång (ms), eller null.
 */
export async function psTick(origin?: string): Promise<number | null> {
  const a = (await store().get('auth', { type: 'json' })) as Auth | null;
  if (!a || Date.now() > a.refreshExp || !(await varnaPa())) return null;
  const from = origin ?? String((await store().get('origin', { type: 'text' })) ?? '');
  const now = Date.now();
  const ms = await members();
  if (!ms.length) return now + 5 * 60_000;
  const pres = await gql<{ childPresences?: Record<string, any>[] }>('ohanaGetChildPresences', { accountIds: ms.map((m) => m.accountId), includeNowPlaying: true });
  const vakt = await vaktState();
  let om = 5 * 60_000;
  for (const m of ms) {
    const p = pres.childPresences?.find((x) => String(x.accountId) === m.accountId);
    const titel = p?.nowPlayingTitle?.title?.name as string | undefined;
    const v: VaktBarn = vakt[m.memberId] ?? { sedan: null };
    vakt[m.memberId] = v;
    if (!titel) {
      v.sedan = null;
      continue;
    }
    v.sedan ??= now;
    const pt = await playtime(m.accountId).catch(() => null);
    if (!pt) continue;
    const lim = todayLimit(pt, now).sec;
    const upp = Date.parse(pt.history?.lastUpdatedDate ?? '');
    const l = vaktLage({ now, limSek: lim, anvSek: usedToday(pt, now), uppdaterad: Number.isFinite(upp) ? upp : undefined, sedan: v.sedan });
    om = Math.min(om, l.om);
    const dag = dagSthlm(now);
    if (l.varna && lim !== null && !(v.varnad?.dag === dag && v.varnad.grans === lim)) {
      v.varnad = { dag, grans: lim };
      const min = Math.max(1, Math.round((l.kvar ?? VARNA_SEK) / 60));
      await pushTo(
        from,
        {
          title: `${m.namn}: ${min} min kvar`,
          body: `Spelar ${titel}. Ge mer tid med knapparna, eller låt det ta slut.`,
          url: `/#/mobil?ps=${encodeURIComponent(m.memberId)}`,
          tag: `ps-${m.memberId}`,
          actions: [
            { action: 'ps30', title: '+30 min' },
            { action: 'ps60', title: '+1 h' },
          ],
          ps: { memberId: m.memberId, accountId: m.accountId },
        },
        null,
        true,
      ).catch(() => 0);
    }
  }
  await store().setJSON('vakt', vakt);
  return Date.now() + om;
}

/** Se till att vakten är igång (anropas vid varje besök på /ps). */
async function vaktIgang(): Promise<void> {
  const sch = scheduler();
  if (!sch) return;
  const next = (await store().get('vaktNasta', { type: 'json' })) as number | null;
  if (!next || next < Date.now() - 60_000) {
    await store().setJSON('vaktNasta', Date.now() + 5_000);
    await sch(Date.now() + 5_000);
  }
}

/** Planera nästa varv (anropas av schemat efter psTick). */
export async function vaktPlanerad(at: number | null): Promise<void> {
  if (at) await store().setJSON('vaktNasta', at);
  else await store().delete('vaktNasta');
}

const minText = (m: number | null) => (m === null ? 'obegränsat' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);

async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/ps/, '').replace(/\/+$/, '') || '/';

  if ((await store().get('origin', { type: 'text' })) !== url.origin) await store().set('origin', url.origin);
  if (path === '/varna' && req.method === 'GET') return json({ pa: await varnaPa(), nasta: (await store().get('vaktNasta', { type: 'json' })) ?? null });
  if (path === '/varna' && req.method === 'PUT') {
    const b = (await req.json().catch(() => ({}))) as { pa?: boolean };
    await store().setJSON('varna', { pa: b.pa !== false });
    if (b.pa !== false) {
      await store().delete('vaktNasta');
      await vaktIgang();
    }
    return json({ pa: b.pa !== false });
  }
  if (path !== '/nyckel') await vaktIgang().catch(() => undefined);
  if (path === '/status') {
    const a = (await store().get('auth', { type: 'json' })) as Auth | null;
    return json({ configured: !!a, refreshExp: a?.refreshExp ?? null, expired: !!a && Date.now() > a.refreshExp });
  }
  if (path === '/nyckel' && req.method === 'PUT') {
    const b = (await req.json().catch(() => ({}))) as { npsso?: string };
    const npsso = String(b.npsso ?? '').trim().replace(/^.*"npsso"\s*:\s*"([^"]+)".*$/s, '$1');
    if (!/^[A-Za-z0-9]{40,80}$/.test(npsso)) return json({ error: 'Det ser inte ut som en npsso. Den är 64 tecken lång.' }, 400);
    const a = await login(npsso);
    await store().setJSON('auth', a);
    await noteraFel('ps', null);
    await store().delete('barn');
    await store().delete('vaktNasta');
    await vaktIgang().catch(() => undefined);
    await store().delete('medlemmar');
    try {
      const ms = await members();
      return json({ ok: true, barn: ms.map((m) => m.namn) });
    } catch (err) {
      await store().delete('auth');
      throw err;
    }
  }
  if (path === '/nyckel' && req.method === 'DELETE') {
    await store().delete('auth');
    await store().delete('barn');
    await store().delete('medlemmar');
    return json({ ok: true });
  }
  // Felsökning: Sonys rådata för speltiden (bara läsning).
  if (path === '/radata' && req.method === 'GET') {
    const op = url.searchParams.get('op');
    if (op && ['ohanaGetPlaytime', 'ohanaGetPlaytimeLimitsForEditDailyLimitScreen', 'ohanaGetWhenPlaytimeEndsData', 'ohanaGetPlaytimeLimitData'].includes(op)) {
      const ms = await members();
      const out = [];
      for (const m of ms) {
        const d = await gql(op as keyof typeof OPS, { accountId: m.accountId }).catch((e: Error) => ({ fel: e.message }));
        out.push({ namn: m.namn, accountId: m.accountId, memberId: m.memberId, data: d, fel: lastErrors });
      }
      return json({ op, barn: out });
    }
    const ms = await members();
    const out = [];
    for (const m of ms) {
      const pt = await playtime(m.accountId).catch((e: Error) => ({ fel: e.message }));
      out.push({ namn: m.namn, playtime: pt, fel: lastErrors });
    }
    const pres = await gql('ohanaGetChildPresences', { accountIds: ms.map((m) => m.accountId), includeNowPlaying: true }).catch((e: Error) => ({ fel: e.message }));
    return json({ nu: new Date().toISOString(), barn: out, presence: pres });
  }
  if (path === '/barn' && req.method === 'GET') return json({ ...(await cachedChildren(url.searchParams.has('farsk'), url.searchParams.has('snabb'))), steg: await steg() });
  if (path === '/logg' && req.method === 'GET') {
    const after = Number(url.searchParams.get('efter') ?? 0);
    const list = ((await store().get('logg', { type: 'json' })) ?? []) as Logg[];
    return json({ logg: list.filter((l) => l.at > after) });
  }
  if (path === '/tid' && req.method === 'POST') {
    const b = (await req.json().catch(() => ({}))) as { memberId?: string; accountId?: string; minuter?: number; satt?: number | null; vem?: string };
    const memberId = String(b.memberId ?? '');
    const accountId = String(b.accountId ?? '');
    if (!memberId || !accountId) return json({ error: 'Vem saknas.' }, 400);
    const delta = Number(b.minuter);
    const undo = b.satt !== undefined;
    if (!undo && (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 240)) return json({ error: 'Ogiltig tid.' }, 400);
    // Utgå alltid från det Sony visar nu, och räkna fram dagens nya gräns.
    const pt0 = await playtime(accountId);
    const before = todayLimit(pt0).sec;
    let st = await steg();
    const mal = undo ? (b.satt === null ? (scheduleLimit(pt0) ?? 0) : Math.max(MIN_LIMIT, Math.round(Number(b.satt)) * 60)) : nextLimit(before, delta, st);
    const ms0 = await members();
    if (!undo && mal === before) {
      // Inget att ändra (t.ex. +5 min när Sony räknar i kvartar): säg det, men skriv inget i loggen.
      const m0 = ms0.find((x) => x.memberId === memberId);
      const text = `${m0?.namn ?? 'Barnet'}: speltiden i dag är redan ${minText(Math.round(mal / 60))}.`;
      const entry: Logg = { id: crypto.randomUUID(), at: Date.now(), text, vem: String(b.vem ?? 'Panelen').slice(0, 40), memberId, accountId, fore: Math.round(mal / 60), efter: Math.round(mal / 60), angra: Math.round(mal / 60) };
      return json({ ok: true, entry, barn: m0 ? buildChild(m0, undefined, pt0) : undefined, steg: st });
    }
    const r = await setToday(memberId, accountId, mal);
    // Sony avrundade till hela kvartar: kom ihåg det, så att knapparna och nästa ändring räknar likadant.
    const avrundat = avrundatTillKvart(r.fore, mal, r.efter);
    if (avrundat && st !== 15) {
      st = 15;
      await store().setJSON('steg', { steg: 15, lart: Date.now() });
    }
    const ms = await members();
    const m = ms.find((x) => x.memberId === memberId);
    const namn = m?.namn ?? 'Barnet';
    const vem = String(b.vem ?? 'Panelen').slice(0, 40);
    const foreMin = before === null ? null : Math.round(before / 60);
    const malMin = Math.round(mal / 60);
    const efterMin = r.efter === null ? null : Math.round(r.efter / 60);
    const blev = efterMin === malMin || avrundat;
    const liten = r.efter === r.fore && Math.abs(mal - (r.fore ?? 0)) < 450;
    const text = avrundat
      ? `${namn}: speltiden i dag ${(r.efter ?? 0) > (before ?? 0) ? 'ökad' : 'minskad'} från ${minText(foreMin)} till ${minText(efterMin)}. Sony räknar bara i hela kvartar, så panelen gör det också från och med nu.`
      : !blev
      ? `${namn}: speltiden skulle bli ${minText(malMin)} i dag, men Sony visar ${minText(efterMin)}.${liten ? ' Sony tar kanske bara emot hela kvartar; prova +15.' : ' Kontrollera i PS Family-appen.'}`
      : undo
        ? `${namn}: speltiden i dag återställd till ${minText(malMin)}${b.satt === null ? ' (veckoschemat)' : ''}.`
        : `${namn}: speltiden i dag ${delta > 0 ? 'ökad' : 'minskad'} från ${minText(foreMin)} till ${minText(malMin)}.${r.rattat ? ' (Panelen rättade hur den pratar med Sony.)' : ''}`;
    const entry: Logg = { id: crypto.randomUUID(), at: Date.now(), text, vem, memberId, accountId, fore: foreMin, efter: efterMin ?? 0, angra: foreMin };
    const list = ((await store().get('logg', { type: 'json' })) ?? []) as Logg[];
    await store().setJSON('logg', [...list, entry].slice(-50));
    const barn = m ? buildChild(m, undefined, r.pt) : undefined;
    if (barn) await patchCache(barn);
    return json({ ok: blev, entry, barn, steg: st });
  }
  return json({ error: 'Okänd adress.' }, 404);
}

export default async (req: Request): Promise<Response> => {
  try {
    return await handle(req);
  } catch (e) {
    if (e instanceof PsError) return json({ error: e.message }, e.status);
    return json({ error: `Ingen kontakt med Sony: ${(e as Error).message}` }, 502);
  }
};

export const config = { path: ['/ps', '/ps/*'] };

