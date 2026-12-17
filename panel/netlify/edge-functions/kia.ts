// Bilen via Kia Connect, genom panelens egen server (Netlify Edge Function).
//
// Kia har inget öppet API för privatpersoner. Anropen här följer det öppna
// projektet Hyundai-Kia-Connect (hyundai_kia_connect_api, som Home Assistants
// Kia-integration bygger på): samma inloggning som Kia-appen i Europa. Det kan
// sluta fungera om Kia ändrar något.
//
// Inloggningen (e-post, lösenord och Kia-appens pinkod) sparas här på servern
// i Netlify Blobs, aldrig på plattan. Pinkoden behövs för att styra bilen.
// Allt ligger bakom panelens kodspärr (gate.ts).
//
//   GET    /kia/status                → { configured, email, vehicles, error }
//   POST   /kia/login {email, password, pin}
//   DELETE /kia/login
//   GET    /kia/vehicles[?fresh=1]    → { vehicles: [...] } senast kända läge (sparas 5 min)
//   POST   /kia/command {id, action, value, opts?: {temp, minutes, defrost, wheel}}
//          action: climate (value true/false) | charge (true/false) | lock | refresh
//
// Upplåsning finns inte med flit. Låsning kräver panelens kod (kontrolleras i panelen).

import { getStore } from '@netlify/blobs';

// ---- Kias konstanter (Europa, varumärke Kia) ---------------------------------
const BASE_HOST = 'prd.eu-ccapi.kia.com:8080';
const USER_API = `https://${BASE_HOST}/api/v1/user/`;
const SPA = `https://${BASE_HOST}/api/v1/spa/`;
const SPA2 = `https://${BASE_HOST}/api/v2/spa/`;
const CCSP_SERVICE_ID = 'fdc85c00-0a2f-4c64-bcb4-2cfb1500730a';
const APP_ID = 'a2b8469b-30a3-4361-8e13-6fceea8fbe74';
const CFB = 'wLTVxwidmH8CfJYBWSnHD6E0huk0ozdiuygB4hLkM5XCgzAL1Dk5sE36d/bx5PFMbZs=';
const IDP = 'https://idpconnect-eu.kia.com';
const ONEAPP_CLIENT_ID = '01b36c86-79e8-486c-8009-15f2ad88d670';
const ONEAPP_REDIRECT = 'https://oneapp.kia.com/redirect';
const CCI = 'https://cci-api-eu.kia.com';
const UA_OK = 'okhttp/3.12.0';
const UA_LOGIN = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36_CCS_APP_AOS';
// Fingeravtrycket på Kias inloggningsserver (cci_fingerprint.py).
const FP = { pkg: 'com.kia.oneapp.eu', name: 'KiaEU', version: '1.4.0', os: 'android', osVersion: '14', model: 'SM-S918B', key: 'yb4Z1n2nlKe' + 'ukNilE7QEdb' + 'KB34nStPVa' };

type Vehicle = { id: string; name: string; model: string; type: string; ccs2: number };
type Auth = {
  email: string;
  password: string;
  pin: string;
  deviceId: string;
  access: string; // "Bearer …" för bilens API
  validUntil: number;
  cci: Record<string, string>;
  control: string;
  controlUntil: number;
  vehicles: Vehicle[];
  saved: number;
};

const store = () => getStore({ name: 'kia', consistency: 'strong' });
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

class KiaError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

// ---- hjälpare ------------------------------------------------------------------
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const unb64url = (s: string) => unb64(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const uuid = () => crypto.randomUUID();

function stamp(): string {
  const raw = new TextEncoder().encode(`${APP_ID}:${Math.floor(Date.now() / 1000)}`);
  const cfb = unb64(CFB);
  const n = Math.min(raw.length, cfb.length);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = raw[i] ^ cfb[i];
  return b64(out);
}

function tz(): string {
  // Kias app skickar lokal tidszon; Sverige är +01:00 (vintertid) / +02:00.
  const month = new Date().getUTCMonth();
  return month >= 3 && month <= 9 ? '+02:00' : '+01:00';
}

async function fpHeaders(deviceId: string, body = ''): Promise<Record<string, string>> {
  const h: Record<string, string> = {
    'client-id': FP.pkg,
    'client-name': FP.name,
    'client-version': FP.version,
    'client-os-code': FP.os,
    'client-os-version': FP.osVersion,
    'client-device-id': deviceId,
    'client-device-model': FP.model,
    'client-notification-provider-type': 'FCM',
    locale: 'EN',
    timezone: tz(),
    'App-Request-Id': `${uuid().replace(/-/g, '').slice(0, 24).toUpperCase()}_${deviceId.replace(/-/g, '')}_AOS`,
    'X-Brand': 'Kia',
    'X-Region': 'eu',
    'User-Agent': 'okhttp/4.12.0',
    Accept: '*/*',
    'Accept-Language': 'en',
  };
  h['X-Timestamp'] = String(Date.now());
  const identity = FP.pkg + FP.name + FP.version + FP.os;
  const msg = identity + FP.osVersion + h['X-Timestamp'] + body.replace(/[ \t\n\r\f\v]+/g, '');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(identity + FP.key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  h['X-Fingerprint'] = hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg))));
  return h;
}

/** RSA PKCS#1 v1.5-kryptering av lösenordet (WebCrypto har bara OAEP). */
function rsaEncrypt(text: string, nB64: string, eB64: string): string {
  const nBytes = unb64url(nB64);
  const n = BigInt('0x' + hex(nBytes));
  const e = BigInt('0x' + hex(unb64url(eB64)));
  const k = nBytes[0] === 0 ? nBytes.length - 1 : nBytes.length;
  const m = new TextEncoder().encode(text);
  if (m.length > k - 11) throw new KiaError('Lösenordet är för långt.', 400);
  const em = new Uint8Array(k);
  em[1] = 2;
  const ps = em.subarray(2, k - m.length - 1);
  crypto.getRandomValues(ps);
  for (let i = 0; i < ps.length; i++) while (ps[i] === 0) ps[i] = crypto.getRandomValues(new Uint8Array(1))[0];
  em.set(m, k - m.length);
  let base = BigInt('0x' + hex(em)) % n;
  let exp = e;
  let r = 1n;
  while (exp > 0n) {
    if (exp & 1n) r = (r * base) % n;
    base = (base * base) % n;
    exp >>= 1n;
  }
  return r.toString(16).padStart(k * 2, '0');
}

function cookieJar() {
  const jar = new Map<string, string>();
  return {
    take(res: Response) {
      const h = res.headers as Headers & { getSetCookie?: () => string[] };
      const list = h.getSetCookie?.() ?? (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')!] : []);
      for (const c of list) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
      }
    },
    get header() {
      return [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    },
  };
}

async function kiaJson(res: Response, what: string): Promise<Record<string, any>> {
  const text = await res.text();
  let data: Record<string, any> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new KiaError(`Kia svarade konstigt (${what}, ${res.status}).`);
  }
  if (data.retCode === 'F' || (!res.ok && !data.accessToken)) {
    const code = String(data.resCode ?? data.errCode ?? res.status);
    const msg: Record<string, string> = {
      '7501': 'Kia godkände inte inloggningen.',
      '4004': 'Bilen fick samma kommando nyss. Vänta en stund.',
      '4005': 'Bilen stöder inte det kommandot.',
      '4081': 'Bilen svarade inte i tid.',
      '9999': 'Bilen svarade inte i tid.',
      '5031': 'Kias tjänst är nere just nu.',
      '5091': 'Kias gräns för antal anrop i dag är nådd. Det går igen i morgon.',
      '5921': 'Kia har ingen data om bilen än.',
    };
    throw new KiaError(msg[code] ?? `Kia svarade med fel ${code} (${what}).`, res.status === 401 || code === '7501' ? 401 : 502);
  }
  return data;
}

// ---- inloggning ---------------------------------------------------------------
async function registerDevice(): Promise<string> {
  const res = await fetch(SPA + 'notifications/register', {
    method: 'POST',
    headers: {
      'ccsp-service-id': CCSP_SERVICE_ID,
      'ccsp-application-id': APP_ID,
      Stamp: stamp(),
      'Content-Type': 'application/json;charset=UTF-8',
      'User-Agent': UA_OK,
    },
    body: JSON.stringify({ pushRegId: hex(crypto.getRandomValues(new Uint8Array(32))), pushType: 'APNS', uuid: uuid() }),
  });
  try {
    return String((await kiaJson(res, 'enhet')).resMsg.deviceId);
  } catch {
    return uuid();
  }
}

async function signIn(email: string, password: string): Promise<string> {
  const jar = cookieJar();
  let url = `${IDP}/auth/api/v2/user/oauth2/authorize?response_type=code&client_id=${ONEAPP_CLIENT_ID}&redirect_uri=${encodeURIComponent(ONEAPP_REDIRECT)}&lang=en&state=ccsp&country=de`;
  for (let i = 0; i < 6; i++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA_LOGIN, cookie: jar.header }, redirect: 'manual' });
    jar.take(res);
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      url = new URL(loc, url).toString();
      if (url.includes('/error?status=400')) throw new KiaError('Kias inloggning spärrade anropet. Försök igen senare.');
      continue;
    }
    const text = await res.text();
    if (/abusing/i.test(text)) throw new KiaError('Kias inloggning spärrade anropet. Försök igen senare.');
    break;
  }
  const certs = await kiaJson(await fetch(`${IDP}/auth/api/v1/accounts/certs`, { headers: { 'User-Agent': UA_LOGIN, cookie: jar.header } }), 'nycklar');
  const rv = certs.retValue ?? certs;
  const form = new URLSearchParams({
    client_id: ONEAPP_CLIENT_ID,
    encryptedPassword: 'true',
    password: rsaEncrypt(password, rv.n, rv.e),
    redirect_uri: ONEAPP_REDIRECT,
    scope: '',
    nonce: '',
    state: 'ccsp',
    username: email,
    connector_session_key: '',
    kid: rv.kid,
    _csrf: '',
  });
  const res = await fetch(`${IDP}/auth/account/signin`, {
    method: 'POST',
    headers: { 'User-Agent': UA_LOGIN, 'content-type': 'application/x-www-form-urlencoded', cookie: jar.header },
    body: form.toString(),
    redirect: 'manual',
  });
  const loc = res.headers.get('location') ?? '';
  const code = loc ? new URL(loc, IDP).searchParams.get('code') : null;
  if (code) return code;
  if (/invalid credentials/i.test(loc + (await res.text().catch(() => '')))) throw new KiaError('Fel e-post eller lösenord hos Kia.', 401);
  if (loc.includes('/web/v1/user/authorization')) throw new KiaError('Kia vill att du godkänner villkor. Öppna Kia-appen, godkänn och försök igen.', 401);
  throw new KiaError('Kia godkände inte inloggningen. Kontrollera e-post och lösenord.', 401);
}

async function exchange(a: Pick<Auth, 'deviceId' | 'cci'>): Promise<{ access: string; validUntil: number }> {
  const h = await fpHeaders(a.deviceId);
  const res = await fetch(`${CCI}/auth/v1/token-exchange?serviceType=CCS`, {
    method: 'POST',
    headers: {
      ...h,
      authorization: `Bearer ${a.cci.accessToken}`,
      Authentication: a.cci.nonCcsToken ?? '',
      ...(a.cci.exchangeableAccessToken ? { 'exchangeable-token': a.cci.exchangeableAccessToken, 'non-ccs-token': a.cci.nonCcsToken ?? '' } : {}),
    },
  });
  const d = await kiaJson(res, 'token');
  const tok = d.accessToken ?? d.ccsAccessToken;
  if (!tok) throw new KiaError('Kia gav ingen nyckel till bilen.', 401);
  const ttl = Number(d.expiresTime ?? 3600);
  return { access: `Bearer ${tok}`, validUntil: Date.now() + Math.max(ttl - 360, 300) * 1000 };
}

async function fullLogin(email: string, password: string, pin: string): Promise<Auth> {
  const deviceId = await registerDevice();
  const code = await signIn(email, password);
  const t = await kiaJson(await fetch(`${CCI}/auth/v1/token?code=${encodeURIComponent(code)}`, { method: 'POST', headers: await fpHeaders(deviceId) }), 'inloggning');
  const cci: Record<string, string> = {};
  for (const k of ['accessToken', 'refreshToken', 'nonCcsToken', 'exchangeableAccessToken', 'exchangeableRefreshToken', 'nonCcsRefreshToken', 'idToken'])
    if (t[k]) cci[k] = String(t[k]);
  const ex = await exchange({ deviceId, cci });
  const a: Auth = { email, password, pin, deviceId, cci, ...ex, control: '', controlUntil: 0, vehicles: [], saved: Date.now() };
  a.vehicles = await listVehicles(a);
  return a;
}

async function refresh(a: Auth): Promise<Auth> {
  try {
    const payload = {
      accessToken: a.cci.accessToken,
      refreshToken: a.cci.refreshToken,
      exchangeableAccessToken: a.cci.exchangeableAccessToken,
      exchangeableRefreshToken: a.cci.exchangeableRefreshToken,
      nonCcsToken: a.cci.nonCcsToken,
      nonCcsRefreshToken: a.cci.nonCcsRefreshToken,
      idToken: a.cci.idToken,
    };
    const body = JSON.stringify(payload);
    const d = await kiaJson(
      await fetch(`${CCI}/auth/v2/token-refresh`, { method: 'POST', headers: { ...(await fpHeaders(a.deviceId, body)), 'content-type': 'application/json' }, body }),
      'förnyelse',
    );
    for (const k of Object.keys(payload)) if (d[k]) a.cci[k] = String(d[k]);
    Object.assign(a, await exchange(a));
    return a;
  } catch {
    // Går förnyelsen inte: logga in på nytt med de sparade uppgifterna.
    const fresh = await fullLogin(a.email, a.password, a.pin);
    return { ...fresh, vehicles: fresh.vehicles.length ? fresh.vehicles : a.vehicles };
  }
}

function apiHeaders(a: Auth, ccs2 = 0): Record<string, string> {
  return {
    Authorization: a.access,
    'ccsp-service-id': CCSP_SERVICE_ID,
    'ccsp-application-id': APP_ID,
    Stamp: stamp(),
    'ccsp-device-id': a.deviceId,
    Ccuccs2protocolsupport: String(ccs2 || 0),
    'User-Agent': UA_OK,
  };
}

async function listVehicles(a: Auth): Promise<Vehicle[]> {
  const d = await kiaJson(await fetch(SPA + 'vehicles', { headers: apiHeaders(a) }), 'bilar');
  return ((d.resMsg?.vehicles ?? []) as Record<string, any>[]).map((v) => ({
    id: String(v.vehicleId),
    name: String(v.nickname || v.vehicleName || 'Bilen'),
    model: String(v.vehicleName ?? ''),
    type: String(v.type ?? ''),
    ccs2: Number(v.ccuCCS2ProtocolSupport ?? 0),
  }));
}

async function controlToken(a: Auth): Promise<string> {
  if (a.control && a.controlUntil > Date.now()) return a.control;
  if (!a.pin) throw new KiaError('Pinkoden från Kia-appen behövs för att styra bilen. Logga in igen under Kopplingar.', 400);
  const res = await fetch(USER_API + 'pin?token=', {
    method: 'PUT',
    headers: { Authorization: a.access, 'Content-type': 'application/json', 'User-Agent': UA_OK },
    body: JSON.stringify({ deviceId: a.deviceId, pin: a.pin }),
  });
  const d = await kiaJson(res, 'pinkod');
  if (!d.controlToken) throw new KiaError('Kia godkände inte pinkoden. Kontrollera den i Kia-appen och logga in igen.', 400);
  a.control = `Bearer ${d.controlToken}`;
  a.controlUntil = Date.now() + Number(d.expiresTime ?? 600) * 1000 - 30_000;
  return a.control;
}

// ---- läge ---------------------------------------------------------------------
const get = (o: any, path: string): any => path.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
const n = (v: any): number | null => (v === undefined || v === null || v === '' || isNaN(Number(v)) ? null : Number(v));

function kiaTime(v: any): number | null {
  if (!v) return null;
  if (typeof v === 'object' && v.Year) return Date.UTC(+v.Year, +v.Mon - 1, +v.Day, +v.Hour - 1, +v.Min, +v.Sec); // Europe/Berlin vinter
  const s = String(v);
  const m = s.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

function summarize(v: Vehicle, s: any): Record<string, unknown> {
  const ev = /EV|PHEV|PE/i.test(v.type);
  const chargeState = n(get(s, 'Green.ChargingInformation.Charging.State'));
  const fastening = n(get(s, 'Green.ChargingInformation.ConnectorFastening.State'));
  const remain = n(get(s, 'Green.ChargingInformation.Charging.RemainTime'));
  const charging = chargeState === 0 || fastening === 0 ? false : remain !== null ? remain > 0 : null;
  const lockState = n(get(s, 'Green.ChargingConnector.LockState'));
  const plugged = fastening === 1 ? true : fastening === 0 && lockState === 0 ? false : null;
  const locks = ['Row1.Driver', 'Row1.Passenger', 'Row2.Left', 'Row2.Right'].map((d) => get(s, `Cabin.Door.${d}.Lock`));
  const opens = ['Row1.Driver', 'Row1.Passenger', 'Row2.Left', 'Row2.Right'].map((d) => get(s, `Cabin.Door.${d}.Open`));
  const temp = get(s, 'Cabin.HVAC.Row1.Driver.Temperature.Value');
  const blower = n(get(s, 'Cabin.HVAC.Row1.Driver.Blower.SpeedLevel'));
  const defog = n(get(s, 'Body.Windshield.Front.Defog.State'));
  const wheel = n(get(s, 'Cabin.SteeringWheel.Heat.State'));
  return {
    id: v.id,
    name: v.name,
    model: v.model,
    ev,
    soc: n(get(s, 'Green.BatteryManagement.BatteryRemain.Ratio')),
    range: n(get(s, 'Drivetrain.FuelSystem.DTE.Total')),
    charging,
    plugged,
    chargeMin: charging ? remain : null,
    fuel: n(get(s, 'Drivetrain.FuelSystem.FuelLevel')),
    locked: locks.some((x) => x === undefined) ? null : locks.every((x) => !Number(x)),
    // Fläkten avgör om klimatet går. Temperaturen är bara det inställda värdet och finns kvar när bilen står still.
    climate: blower !== null ? blower > 0 : null,
    climateTemp: temp !== undefined && String(temp) !== 'OFF' && !isNaN(Number(temp)) ? Number(temp) : null,
    defrost: defog === 1 ? true : defog === 0 || defog === 2 ? false : null,
    wheelHeat: wheel === 1 ? true : wheel === 0 || wheel === 2 ? false : null,
    doorsOpen: opens.some((x) => x === undefined) ? null : opens.some((x) => !!Number(x)),
    battery12v: n(get(s, 'Electronics.Battery.Level')),
    odometer: n(get(s, 'Drivetrain.Odometer')),
    lat: n(get(s, 'Location.GeoCoord.Latitude')),
    lon: n(get(s, 'Location.GeoCoord.Longitude')),
    updated: kiaTime(get(s, 'Date')) ?? kiaTime(get(s, 'Location.TimeStamp')),
  };
}

// ---- servern ------------------------------------------------------------------
async function loadAuth(): Promise<Auth | null> {
  return (await store().get('auth', { type: 'json' })) as Auth | null;
}

async function authed(): Promise<Auth> {
  let a = await loadAuth();
  if (!a) throw new KiaError('Kia är inte inloggat.', 409);
  if (a.validUntil < Date.now()) {
    a = await refresh(a);
    await store().setJSON('auth', a);
  }
  return a;
}

/** Kör ett anrop; svarar Kia att nyckeln gått ut, förnya en gång och försök igen. */
async function withAuth<T>(fn: (a: Auth) => Promise<T>): Promise<T> {
  const a = await authed();
  try {
    return await fn(a);
  } catch (err) {
    if (!(err instanceof KiaError) || err.status !== 401) throw err;
    const b = await refresh(a);
    await store().setJSON('auth', b);
    return fn(b);
  }
}

const mask = (e: string) => e.replace(/^(.).*(@.*)$/, '$1…$2');

export default async (req: Request) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/kia/, '').replace(/\/+$/, '') || '/';
  try {
    if (path === '/status') {
      const a = await loadAuth();
      const err = (await store().get('error', { type: 'text' })) ?? '';
      return json({ configured: !!a, email: a ? mask(a.email) : null, vehicles: a?.vehicles.length ?? 0, error: a ? err : '' });
    }
    if (path === '/login' && req.method === 'POST') {
      const b = (await req.json().catch(() => ({}))) as Record<string, string>;
      const email = String(b.email ?? '').trim();
      const password = String(b.password ?? '');
      const pin = String(b.pin ?? '').replace(/\D/g, '');
      if (!email || !password) return json({ error: 'Skriv e-post och lösenord från Kia-appen.' }, 400);
      const a = await fullLogin(email, password, pin);
      await store().setJSON('auth', a);
      await store().delete('error');
      await store().delete('cache');
      return json({ ok: true, vehicles: a.vehicles.map((v) => ({ id: v.id, name: v.name, model: v.model })) });
    }
    if (path === '/login' && req.method === 'DELETE') {
      await store().delete('auth');
      await store().delete('cache');
      await store().delete('error');
      return json({ ok: true });
    }
    if (path === '/vehicles') {
      const cache = (await store().get('cache', { type: 'json' })) as { at: number; vehicles: unknown[] } | null;
      // Kia begränsar antalet anrop per dag: läs bilens senast kända läge högst var femte minut.
      if (cache && Date.now() - cache.at < (url.searchParams.has('fresh') ? 20_000 : 5 * 60_000)) return json({ vehicles: cache.vehicles, at: cache.at });
      try {
        const vehicles = await withAuth(async (a) => {
          const out: Record<string, unknown>[] = [];
          for (const v of a.vehicles) {
            const d = await kiaJson(await fetch(`${SPA}vehicles/${v.id}/ccs2/carstatus/latest`, { headers: apiHeaders(a, v.ccs2) }), 'läge');
            out.push(summarize(v, d.resMsg?.state?.Vehicle ?? {}));
          }
          return out;
        });
        await store().setJSON('cache', { at: Date.now(), vehicles });
        await store().delete('error');
        return json({ vehicles, at: Date.now() });
      } catch (err) {
        const msg = err instanceof KiaError ? err.message : 'Ingen kontakt med Kia.';
        await store().set('error', msg);
        if (cache) return json({ vehicles: cache.vehicles, at: cache.at, error: msg });
        throw err;
      }
    }
    if (path === '/command' && req.method === 'POST') {
      const b = (await req.json().catch(() => ({}))) as { id?: string; action?: string; value?: unknown; opts?: { temp?: number; minutes?: number; defrost?: boolean; wheel?: boolean } };
      const o = b.opts ?? {};
      // Kias tillåtna värden: 14–29,5 grader i halva steg, 1–30 minuter.
      const temp = Math.min(29.5, Math.max(14, Math.round(Number(o.temp ?? 21) * 2) / 2 || 21));
      const minutes = Math.min(30, Math.max(1, Math.round(Number(o.minutes ?? 15)) || 15));
      const defrost = o.defrost ?? true;
      const wheel = !!o.wheel;
      const tempCode = ((temp - 14) / 0.5).toString(16).toUpperCase() + 'H';
      const action = String(b.action ?? '');
      const result = await withAuth(async (a) => {
        const v = a.vehicles.find((x) => x.id === b.id);
        if (!v) throw new KiaError('Bilen finns inte på kontot.', 404);
        const legacy = !v.ccs2;
        let target: string;
        let body: Record<string, unknown>;
        let headers = apiHeaders(a, v.ccs2);
        if (action === 'refresh') {
          // Väcker bilen; nytt läge finns efter ungefär en halv minut.
          await kiaJson(await fetch(`${SPA}vehicles/${v.id}/ccs2/carstatus`, { headers }), 'väck bilen');
          await store().delete('cache');
          return { ok: true, wait: 30 };
        }
        if (!legacy) headers = { ...headers, Authorization: await controlToken(a), AuthorizationCCSP: await controlToken(a) };
        if (action === 'lock') {
          target = legacy ? `${SPA}vehicles/${v.id}/control/door` : `${SPA2}vehicles/${v.id}/ccs2/control/door`;
          body = legacy ? { action: 'close', deviceId: a.deviceId } : { command: 'close' };
        } else if (action === 'charge') {
          const cmd = b.value ? 'start' : 'stop';
          target = legacy ? `${SPA}vehicles/${v.id}/control/charge` : `${SPA2}vehicles/${v.id}/ccs2/control/charge`;
          body = legacy ? { action: cmd, deviceId: a.deviceId } : { command: cmd };
        } else if (action === 'climate') {
          target = legacy ? `${SPA}vehicles/${v.id}/control/temperature` : `${SPA2}vehicles/${v.id}/ccs2/control/temperature`;
          if (!b.value) body = legacy ? { action: 'stop', hvacType: 0, options: { defrost: true, heating1: 1 }, tempCode: '10H', unit: 'C' } : { command: 'stop' };
          else if (legacy) body = { action: 'start', hvacType: 0, options: { defrost, heating1: defrost ? 1 : 0, igniOnDuration: minutes, ...(wheel ? { wheelHeating: 1 } : {}) }, tempCode, unit: 'C' };
          else
            body = {
              command: 'start',
              ignitionDuration: minutes,
              strgWhlHeating: wheel ? 1 : 0,
              hvacTempType: 1,
              hvacTemp: temp,
              sideRearMirrorHeating: defrost ? 1 : 0,
              drvSeatLoc: 'L',
              seatClimateInfo: { drvSeatClimateState: 0, psgSeatClimateState: 0, rrSeatClimateState: 0, rlSeatClimateState: 0 },
              tempUnit: 'C',
              windshieldFrontDefogState: defrost,
            };
        } else throw new KiaError('Okänt kommando.', 400);
        const d = await kiaJson(
          await fetch(target, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json;charset=UTF-8' }, body: JSON.stringify(body) }),
          action,
        );
        await store().setJSON('auth', a);
        await store().delete('cache');
        return { ok: true, msgId: d.msgId ?? null, wait: action === 'climate' ? 40 : 25 };
      });
      return json(result);
    }
    return json({ error: 'Okänd adress.' }, 404);
  } catch (err) {
    const e = err instanceof KiaError ? err : new KiaError('Ingen kontakt med Kia.');
    return json({ error: e.message }, e.status);
  }
};

export const config = { path: ['/kia', '/kia/*'] };
