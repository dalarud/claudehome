// Service worker: gör panelen startbar utan nät.
// - Appens egna filer: cache först (filnamnen har hash, så nya versioner får nya namn).
// - index.html och config.json: nätet först, cache som reserv.
// - Panelens server (/st, /defa, /plats, /kia, /larm, /spotify, /hem, kodspärren) och allt annat (elpris, väder, Claude,
//   Home Assistant): rörs aldrig. Livesvar får inte sparas – v1 sparade dem av misstag,
//   så en gammal "inte inloggat" kunde visas för alltid.
const CACHE = 'claude-home-v45';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html', './manifest.webmanifest'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('claude-home-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (url.origin !== self.location.origin && !fonts) return;
  if (url.pathname.includes('/api/')) return;
  // Bara appens egna filer cachas; svar från panelens server alltid färska.
  if (url.origin === self.location.origin && /^\/(st|defa|plats|kia|larm|spotify|hem|ps|data|halsa|diag|hf|ort|skicka)(\/|$)/.test(url.pathname)) return;
  const own = url.origin === self.location.origin;
  const isFile = !own || /\.(js|css|woff2?|png|svg|webmanifest|ico|json)$/.test(url.pathname) || req.mode === 'navigate';
  if (!isFile) return;

  const networkFirst = req.mode === 'navigate' || url.pathname.endsWith('/config.json') || url.pathname.endsWith('/index.html');
  if (networkFirst) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          if (res.ok) caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('./index.html'))),
    );
    return;
  }
  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok || res.type === 'opaque') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});

// Notiser från panelens server (larm, utrop). Innehållet är krypterat till den här telefonen.
self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { title: 'Claude Home', body: e.data ? e.data.text() : '' };
  }
  e.waitUntil(
    self.registration.showNotification(d.title || 'Claude Home', {
      body: d.body || '',
      tag: d.tag,
      data: { url: d.url || '/#/mobil', ps: d.ps || null },
      // Speltid: +30 min och +1 h direkt i notisen (där telefonen visar knappar).
      actions: Array.isArray(d.actions) ? d.actions.slice(0, 2) : [],
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      requireInteraction: /larm|rörelse|här är jag|väckar/i.test(d.title || '') || !!d.ps,
    }),
  );
});

/** Ge speltid från notisen. Svaret (eller felet) visas som en ny notis. */
async function geTid(ps, minuter) {
  let title = 'Speltid';
  let body = '';
  try {
    const res = await fetch('/ps/tid', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ memberId: ps.memberId, accountId: ps.accountId, minuter, vem: 'Telefonen (notis)' }),
    });
    const d = await res.json().catch(() => null);
    if (!d) throw new Error('Öppna appen och logga in med koden, och prova igen.');
    if (!res.ok) throw new Error(d.error || `Servern svarade ${res.status}.`);
    title = d.ok ? 'Speltid given' : 'Speltid: kontrollera';
    body = d.entry && d.entry.text ? d.entry.text : '';
  } catch (err) {
    title = 'Speltiden ändrades inte';
    body = (err && err.message) || 'Ingen kontakt med panelen.';
  }
  return self.registration.showNotification(title, { body, tag: 'ps-svar-' + ps.memberId, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { url: '/#/mobil?ps=' + encodeURIComponent(ps.memberId) } });
}

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const data = e.notification.data || {};
  if (data.ps && (e.action === 'ps30' || e.action === 'ps60')) {
    e.waitUntil(geTid(data.ps, e.action === 'ps30' ? 30 : 60));
    return;
  }
  const url = data.url || '/#/mobil';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) {
          c.navigate ? c.navigate(url) : null;
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
