// Offline cache for the app shell. Bump VERSION whenever any cached file changes.
const VERSION = 'budget-v2.5';
// On a slow connection the cached copy is used after this long (the network still refreshes the cache).
const NETWORK_TIMEOUT_MS = 4000;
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
  './lib/accounts.js',
  './lib/credit.js',
  './lib/rings.js',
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

// 'reload' fetches every file from the server, past the HTTP cache, so a new version never
// stores an older file.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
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

// Network first, so a new deploy shows on the next launch; the cache answers offline, or when the
// network is slow. Only this app's own GET requests.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(networkFirst(event));
});

// The cached copy, or for a page the app shell; undefined when nothing is cached.
function fromCache(req) {
  return caches
    .match(req, { ignoreSearch: true })
    .then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined))
    .catch(() => undefined);
}

function networkFirst(event) {
  const req = event.request;
  let saved = Promise.resolve();
  // 'no-cache' revalidates with the server: GitHub Pages lets the HTTP cache keep files for 10 minutes.
  const network = fetch(req, { cache: 'no-cache' }).then((res) => {
    if (res.status === 200) {
      const copy = res.clone();
      saved = caches.open(VERSION).then((cache) => cache.put(req, copy));
    }
    return res;
  });
  // Registered now, while the event is still running: the worker stays alive until the answer is
  // cached, also when the timeout has already answered from the cache.
  event.waitUntil(network.then(() => saved).catch(() => {}));

  return new Promise((resolve) => {
    let answered = false;
    const answer = (res) => {
      if (answered) return;
      answered = true;
      clearTimeout(timer);
      resolve(res);
    };
    const timer = setTimeout(() => fromCache(req).then((hit) => hit && answer(hit)), NETWORK_TIMEOUT_MS);
    network.then(answer, () => fromCache(req).then((hit) => answer(hit || Response.error())));
  });
}
