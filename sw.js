const CACHE = 'personal-audio-v44';
const PAGES = ['./', './index.html'];
const APP = [...PAGES, './style.css?v=42', './app.js?v=44', './manifest.json', './icon.svg', './vendor/zip-full.min.js'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(APP)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith('personal-audio-') && key !== CACHE).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const matchesRequest = entry => new URL(entry, self.registration.scope).href === request.url;
  if (!APP.some(matchesRequest)) return;

  if (request.mode === 'navigate' && PAGES.some(matchesRequest)) {
    event.respondWith(fetch(request, { cache: 'no-store' }).catch(async error => {
      const cache = await caches.open(CACHE);
      const page = await cache.match(request);
      if (page) return page;
      throw error;
    }));
    return;
  }

  event.respondWith(caches.open(CACHE).then(cache => cache.match(request)).then(asset => asset || fetch(request)));
});
