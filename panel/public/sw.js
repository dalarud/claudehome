// Service worker: gör panelen startbar utan nät.
// - Appens egna filer: cache först (filnamnen har hash, så nya versioner får nya namn).
// - index.html och config.json: nätet först, cache som reserv.
// - Panelens server (/st, /defa, /plats, /kia, /larm, /spotify, /hem, kodspärren) och allt annat (elpris, väder, Claude,
//   Home Assistant): rörs aldrig. Livesvar får inte sparas – v1 sparade dem av misstag,
//   så en gammal "inte inloggat" kunde visas för alltid.
const CACHE = 'claude-home-v7';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html', './manifest.webmanifest'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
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
  if (url.origin === self.location.origin && /^\/(st|defa|plats|kia|larm|spotify|hem)(\/|$)/.test(url.pathname)) return;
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
      data: { url: d.url || '/#/mobil' },
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      requireInteraction: /larm|rörelse|här är jag|väckar/i.test(d.title || ''),
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/#/mobil';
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
