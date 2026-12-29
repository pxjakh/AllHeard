// Offline support. The network always wins when it answers, so a new deploy is
// never hidden by an old copy. Raise VERSION when the APP list changes.
const PREFIX = 'allheard-';
const VERSION = 'v1';
const CACHE = PREFIX + VERSION;
const PATIENCE_MS = 4000;

const APP = [
  './',
  'index.html',
  'styles.css',
  'fonts/archivo.woff2',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-512-maskable.png',
  'icons/apple-touch-icon.png',
  'src/engine.js',
  'src/store.js',
  'src/sample.js',
  'src/ui.js',
  'src/views/dialog.js',
  'src/views/dom.js',
  'src/views/floor.js',
  'src/views/guest.js',
  'src/views/kitchen.js',
  'src/views/landing.js',
  'src/views/log.js',
  'src/views/menu.js',
  'src/views/parts.js',
  'src/views/picker.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // One at a time rather than addAll: a missing file must not block the rest.
    await Promise.allSettled(APP.map((url) => cache.add(new Request(url, { cache: 'reload' }))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Other apps can share this origin, so only our own old caches are removed.
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(PREFIX) && name !== CACHE)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  event.respondWith(networkFirst(event, url));
});

async function networkFirst(event, url) {
  const { request } = event;
  const key = url.origin + url.pathname; // one copy per file, whatever the query
  const fromCache = async () => {
    const cache = await caches.open(CACHE);
    return await cache.match(key)
      ?? (request.mode === 'navigate' ? await cache.match(new URL('./', self.registration.scope).href) : undefined);
  };
  try {
    // 'no-cache' makes the browser check with the server instead of its own copy.
    const network = fetch(request, { cache: 'no-cache' });
    const slow = new Promise((resolve) => { setTimeout(resolve, PATIENCE_MS); });
    let response = await Promise.race([network, slow]);
    if (!response) response = await fromCache() ?? await network; // weak Wi-Fi
    if (response.ok && response.type === 'basic' && !response.redirected) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(key, copy)).catch(() => {}));
    }
    return response;
  } catch (error) {
    const saved = await fromCache();
    if (saved) return saved;
    throw error;
  }
}
