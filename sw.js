// Offline cache for the app shell. Bump VERSION whenever any cached file changes.
const VERSION = 'budget-v2.2';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './logic.js',
  './lib/ids.js',
  './lib/dates.js',
  './lib/money.js',
  './lib/period.js',
  './lib/palette.js',
  './lib/templates.js',
  './lib/store.js',
  './lib/budget.js',
  './lib/split.js',
  './lib/recurring.js',
  './lib/io.js',
  './ui/dom.js',
  './ui/store.js',
  './ui/dialog.js',
  './ui/forms.js',
  './ui/switcher.js',
  './ui/theme.js',
  './ui/pickers.js',
  './ui/notice.js',
  './ui/wizard.js',
  './ui/views/home.js',
  './ui/views/activity.js',
  './ui/views/insights.js',
  './ui/views/plan.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // Only this app's old caches: the GitHub Pages origin is shared with other apps.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('budget-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Cache first, falling back to the network (and caching what it returns).
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((cache) => cache.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
