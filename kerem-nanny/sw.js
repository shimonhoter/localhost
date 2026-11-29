// Service Worker — Kerem-nanny
// אסטרטגיה: קבצי האפליקציה — רשת קודם (עד 3 שניות) עם נפילה למטמון, כך שעדכונים מגיעים מיד ועבודה אופליין נשמרת.
// ספריות Firebase וגופנים — Cache-First. ללא התערבות בתעבורת Firestore/Auth.
const VERSION = 'kerem-nanny-v2';
const CORE = [
  './', './index.html', './styles.css', './app.js', './calc.js', './manifest.json',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];
// מארחים חיצוניים שמותר לשמור במטמון (ספריות Firebase וגופנים בלבד)
const CACHEABLE_HOSTS = ['www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => Promise.all(CORE.map((u) => cache.add(u).catch(() => null))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  if (!sameOrigin && !CACHEABLE_HOSTS.includes(url.hostname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const store = (res) => {
      if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()).catch(() => {});
      return res;
    };
    const cached = await cache.match(req, { ignoreSearch: sameOrigin && req.mode === 'navigate' });

    if (sameOrigin) {
      // רשת קודם, עם timeout; אם נכשל — המטמון
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), cached ? 3000 : 15000);
        const res = await fetch(req, { signal: ctrl.signal, cache: 'no-cache' });
        clearTimeout(timer);
        return store(res);
      } catch (err) {
        if (cached) return cached;
        if (req.mode === 'navigate') {
          const fallback = await cache.match('./index.html');
          if (fallback) return fallback;
        }
        return new Response('', { status: 504, statusText: 'Offline' });
      }
    }

    // חיצוני (gstatic / fonts): Cache-First עם רענון ברקע
    const refresh = fetch(req).then(store);
    if (cached) { refresh.catch(() => {}); return cached; }
    try { return await refresh; } catch (err) { return new Response('', { status: 504, statusText: 'Offline' }); }
  })());
});
