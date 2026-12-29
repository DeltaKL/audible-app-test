// Keeps a copy of the app on the phone, so that it opens without internet.
// tools/build.js fills in the version and the files.

const VERSION = 'f6f929ea';
const FILES = [
  "./",
  "version.txt",
  "fonts/barlow-condensed-latin-600-normal.woff2",
  "fonts/barlow-condensed-latin-700-normal.woff2",
  "fonts/barlow-latin-400-normal.woff2",
  "fonts/barlow-latin-500-normal.woff2",
  "fonts/barlow-latin-600-normal.woff2",
  "fonts/barlow-latin-700-normal.woff2",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "made-up/audible.js",
  "made-up/jumps.js",
  "manifest.webmanifest",
  "src/alarms.js",
  "src/app/alarms-screen.js",
  "src/app/curve.js",
  "src/app/drawn.js",
  "src/app/files.js",
  "src/app/format.js",
  "src/app/location.js",
  "src/app/main.js",
  "src/app/offline.js",
  "src/app/picture.js",
  "src/app/practice.js",
  "src/app/screens.js",
  "src/app/spaces.js",
  "src/audible/bluetooth.js",
  "src/audible/client.js",
  "src/audible/crc32.js",
  "src/audible/messages.js",
  "src/audible/settings.js",
  "src/audible/sync.js",
  "src/heights.js",
  "src/logbook/backup.js",
  "src/logbook/csv.js",
  "src/logbook/details.js",
  "src/logbook/form.js",
  "src/logbook/owner.js",
  "src/logbook/statistics.js",
  "src/logbook/store.js",
  "src/logbook/weather.js",
  "style.css"
];

// Other pages can share this web address, so only touch our own copies.
const PREFIX = 'audible-logbook-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

// A new version waits until the person taps the button, so that old and new
// files never run together.
self.addEventListener('message', (event) => {
  if (event.data === 'use new version') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const wanted = request.mode === 'navigate' ? './' : request;
      return (await cache.match(wanted, { ignoreSearch: true })) ?? fetch(request);
    })(),
  );
});
