// DEFA-laddaren via panelens egen server (Netlify Edge Function).
//
// DEFA Power-appen pratar med DEFA:s moln CloudCharge. Gränssnittet är inte
// officiellt dokumenterat; anropen här följer det öppna Home Assistant-tillägget
// ha-defa-power. Inloggningen sker med en sms-kod och sparas här på servern
// (Netlify Blobs), aldrig på plattan. Allt ligger bakom kodspärren (gate.ts).
//
//   GET    /defa/status               → { configured, phone, pending }
//   POST   /defa/login/start {phone}  → DEFA skickar en sms-kod
//   POST   /defa/login/finish {code}  → logga in med koden och spara
//   DELETE /defa/login                → logga ut
//   GET    /defa/chargers             → { connectors: [...] } med läge, effekt, ström, eco
//   POST   /defa/command {id, action, value}
//          action: start | stop | current (value = ampere) | eco (value = true/false)

import { getStore } from '@netlify/blobs';
import { noteraFel } from '../lib/halsa-fel';

const API = 'https://prod.cloudcharge.se/services/user';
// Samma appidentitet som DEFA Power-appen (öppet i ha-defa-power).
const DEV_TOKEN = 'XqP3sCFKdg4vrV8J';

type Auth = { userId: string; token: string; phone: string; cookie: string; saved: number };
type Pending = { phone: string; cookie: string; at: number };
type Cp = { id: string; alias: string; name: string; maxCurrent: number | null; currents: number[] };

const store = () => getStore({ name: 'defa', consistency: 'strong' });

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** 070-123 45 67 → 46701234567 (DEFA vill ha landsnummer). */
function normalizePhone(raw: string): string {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '46' + d.slice(1);
  return d;
}

function cookiesFrom(res: Response): string {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  const list = h.getSetCookie?.() ?? (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')!] : []);
  return list.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
}

class DefaError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function call<T>(path: string, init: { method?: string; body?: unknown; auth?: Auth | null; cookie?: string } = {}): Promise<{ data: T; res: Response }> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.auth) {
    headers['x-authorization'] = init.auth.token;
    headers['x-user'] = init.auth.userId;
  }
  const cookie = init.cookie ?? init.auth?.cookie;
  if (cookie) headers.cookie = cookie;
  let res: Response;
  try {
    res = await fetch(API + path, { method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
  } catch {
    throw new DefaError('Ingen kontakt med DEFA.', 502);
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (res.status === 401) {
    if (init.auth) await noteraFel('defa', 'DEFA-inloggningen har gått ut');
    throw new DefaError('DEFA-inloggningen har gått ut. Logga in igen med en ny sms-kod.', 401);
  }
  if (res.ok && init.auth) await noteraFel('defa', null);
  if (!res.ok) throw new DefaError(`DEFA svarade ${res.status}${typeof data === 'string' && data ? ': ' + data.slice(0, 120) : ''}`, res.status >= 500 ? 502 : res.status);
  return { data: data as T, res };
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

/** Laddpunkter och deras uttag. Sparas en kvart, de ändras sällan. */
async function chargepoints(auth: Auth, fresh = false): Promise<Cp[]> {
  const cached = (await store().get('cps', { type: 'json' })) as { at: number; list: Cp[] } | null;
  if (!fresh && cached && Date.now() - cached.at < 15 * 60_000) return cached.list;
  const ids = new Set<string>();
  try {
    const { data } = await call<{ data?: { id?: string } }[]>('/chargers/private', { auth });
    for (const c of data ?? []) if (c?.data?.id) ids.add(c.data.id);
  } catch (e) {
    if (e instanceof DefaError && e.status === 401) throw e;
  }
  try {
    const { data } = await call<{ receivingAccess?: { chargePoint?: { id?: string } }[] }>('/mychargers', { auth });
    for (const a of data?.receivingAccess ?? []) if (a?.chargePoint?.id) ids.add(a.chargePoint.id);
  } catch (e) {
    if (e instanceof DefaError && e.status === 401) throw e;
  }
  const list: Cp[] = [];
  for (const id of ids) {
    const { data: cp } = await call<{ displayName?: string; nickname?: string; aliasMap?: Record<string, Record<string, unknown>> }>('/chargepoints/get', {
      method: 'POST', auth, body: { token: id },
    });
    const entries = Object.entries(cp?.aliasMap ?? {});
    for (const [alias, c] of entries) {
      const cid = String(c.id ?? '');
      if (!cid) continue;
      let currents: number[] = [];
      try {
        const { data: alt } = await call<Record<string, number>>(`/connector/${encodeURIComponent(cid)}/maxcurrent/alternatives`, { auth });
        currents = Object.keys(alt ?? {}).map(Number).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
      } catch {
        /* inte alla laddare har det */
      }
      const base = String(c.nickname || c.displayName || cp.nickname || cp.displayName || 'Laddaren');
      list.push({ id: cid, alias, name: entries.length > 1 ? `${base} ${c.connector ?? alias}` : base, maxCurrent: num(c.maxProfileCurrent), currents });
    }
  }
  await store().setJSON('cps', { at: Date.now(), list });
  return list;
}

async function connectorStatus(auth: Auth, cp: Cp) {
  const { data: op } = await call<{ ocpp?: { chargingState?: string; status?: string }; powerConsumption?: unknown; meterValue?: unknown; transactionMeterValue?: unknown; errorCode?: string }>(
    `/connector/${encodeURIComponent(cp.id)}/operationaldata`, { auth },
  );
  const chargingState = op?.ocpp?.chargingState ?? '';
  if (chargingState === 'Charging') {
    // Ber laddaren skicka effekten löpande medan bilen laddar.
    await call(`/connector/${encodeURIComponent(cp.id)}/startliveconsumption`, { method: 'POST', auth }).catch(() => undefined);
  }
  let eco: boolean | null = null;
  try {
    const { data } = await call<{ active?: boolean }>(`/connector/${encodeURIComponent(cp.id)}/ecomode/configuration`, { auth });
    eco = typeof data?.active === 'boolean' ? data.active : null;
  } catch (e) {
    if (e instanceof DefaError && e.status === 401) throw e;
  }
  const meter = num(op?.meterValue);
  const tx = num(op?.transactionMeterValue);
  // transactionMeterValue är mätarställningen när laddningen började (Wh eller kWh).
  let session: number | null = null;
  if (meter !== null && tx !== null && meter >= tx) session = meter - tx;
  if (session !== null && session > 1000) session = session / 1000;
  let power = num(op?.powerConsumption);
  if (power !== null && power > 100) power = power / 1000;
  return {
    id: cp.id, alias: cp.alias, name: cp.name, chargingState, status: op?.ocpp?.status ?? '', power, session,
    maxCurrent: cp.maxCurrent, currents: cp.currents, eco, error: op?.errorCode ?? '',
  };
}

async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/defa/, '') || '/';
  const s = store();
  const auth = (await s.get('auth', { type: 'json' })) as Auth | null;

  if (path === '/status' && request.method === 'GET') {
    const pending = (await s.get('pending', { type: 'json' })) as Pending | null;
    return json({
      configured: !!auth,
      phone: auth ? auth.phone.replace(/^(\d{2})\d+(\d{2})$/, '+$1 … $2') : null,
      pending: !!pending && Date.now() - pending.at < 15 * 60_000,
    });
  }

  if (path === '/login/start' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { phone?: string };
    const phone = normalizePhone(body.phone ?? '');
    if (phone.length < 9 || phone.length > 15) return json({ error: 'Skriv mobilnumret som är kopplat till DEFA Power-appen.' }, 400);
    const { res } = await call('/prelogin', { method: 'POST', body: { phoneNr: phone, devToken: DEV_TOKEN } });
    // Samma kaka måste följa med till /login, annars hittar DEFA inte sms-koden.
    await s.setJSON('pending', { phone, cookie: cookiesFrom(res), at: Date.now() } satisfies Pending);
    return json({ ok: true });
  }

  if (path === '/login/finish' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { code?: string };
    const pending = (await s.get('pending', { type: 'json' })) as Pending | null;
    if (!pending || Date.now() - pending.at > 15 * 60_000) return json({ error: 'Be om en ny sms-kod först.' }, 400);
    const code = (body.code ?? '').replace(/\s/g, '');
    if (!code) return json({ error: 'Skriv koden från sms:et.' }, 400);
    let data: { id?: unknown; token?: unknown };
    let res: Response;
    try {
      ({ data, res } = await call<{ id?: unknown; token?: unknown }>('/login', { method: 'POST', cookie: pending.cookie, body: { phoneNr: pending.phone, password: code, devToken: DEV_TOKEN } }));
    } catch (e) {
      if (e instanceof DefaError && (e.status === 400 || e.status === 401 || e.status === 403)) return json({ error: 'DEFA godkände inte koden. Kontrollera den eller be om en ny.' }, 400);
      throw e;
    }
    if (!data?.id || !data?.token) return json({ error: 'DEFA svarade utan inloggning.' }, 502);
    const saved: Auth = { userId: String(data.id), token: String(data.token), phone: pending.phone, cookie: cookiesFrom(res) || pending.cookie, saved: Date.now() };
    await s.setJSON('auth', saved);
    await noteraFel('defa', null);
    await s.delete('pending');
    await s.delete('cps');
    // Laddarna hämtas i bakgrunden så att inloggningen svarar direkt.
    const list = await Promise.race([chargepoints(saved, true).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 4000))]);
    return json({ ok: true, connectors: list ? list.length : undefined });
  }

  if (path === '/login' && request.method === 'DELETE') {
    if (auth) await call('/logout', { method: 'POST', auth }).catch(() => undefined);
    await s.delete('auth');
    await noteraFel('defa', null);
    await s.delete('cps');
    await s.delete('pending');
    return json({ ok: true });
  }

  if (!auth) return json({ error: 'DEFA är inte inloggat.' }, 401);

  if (path === '/chargers' && request.method === 'GET') {
    const cps = await chargepoints(auth);
    const connectors = [];
    for (const cp of cps) connectors.push(await connectorStatus(auth, cp));
    return json({ connectors });
  }

  if (path === '/command' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { id?: string; action?: string; value?: unknown };
    const cps = await chargepoints(auth);
    const cp = cps.find((c) => c.id === body.id);
    if (!cp) return json({ error: 'Laddaren finns inte.' }, 404);
    const id = encodeURIComponent(cp.id);
    if (body.action === 'start' || body.action === 'stop') {
      await call(`/charging/${body.action}`, { method: 'POST', auth, body: { alias: cp.alias } });
    } else if (body.action === 'current') {
      const a = Number(body.value);
      const allowed = cp.currents.length ? cp.currents : [6, 8, 10, 13, 16, 20, 25, 32];
      if (!allowed.includes(a)) return json({ error: `Laddaren tar inte ${a} A.` }, 400);
      await call(`/connector/${id}/maxcurrent?current=${a}`, { method: 'POST', auth });
      await s.delete('cps');
    } else if (body.action === 'eco') {
      const { data: conf } = await call<Record<string, unknown>>(`/connector/${id}/ecomode/configuration`, { auth });
      await call(`/connector/${id}/ecomode/configuration`, {
        method: 'PUT', auth,
        body: { active: !!body.value, pickupTimeEnabled: conf?.pickupTimeEnabled ?? false, hoursToCharge: conf?.hoursToCharge ?? 4, dayOfWeekMap: conf?.dayOfWeekMap ?? {} },
      });
    } else return json({ error: 'Okänd åtgärd.' }, 400);
    return json({ ok: true });
  }

  return json({ error: 'not found' }, 404);
}

export default async (request: Request): Promise<Response> => {
  try {
    return await handle(request);
  } catch (e) {
    if (e instanceof DefaError) return json({ error: e.message }, e.status);
    return json({ error: 'Något gick fel hos panelens server.' }, 500);
  }
};

export const config = { path: '/defa/*' };
