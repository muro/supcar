const CACHE_NAME = 'supcar-v8';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll([
        './',
        './index.html',
        './manifest.webmanifest',
        './icon.svg',
        './assets/supcar.svg',
        ...['balanced', 'light', 'bike', 'chariot', 'heavy'].map(id => './assets/toybox/' + id + '.webp'),
        './assets/themes/toybox_ground.jpg',
        './assets/themes/toybox_road.jpg',
        './assets/previews/toybox.jpg',
        './assets/previews/ghibli.jpg',
        './assets/previews/cartoon.jpg',
        './assets/previews/cyberpunk.jpg',
        './assets/previews/rally70s.jpg',
      ])
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  const scopePath = new URL('./', self.location.href).pathname;
  // Never cache live API or WebSocket requests
  if (
    url.pathname.startsWith(scopePath + 'api/') ||
    url.pathname.startsWith(scopePath + 'ws') ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/ws')
  ) {
    return;
  }
  if (event.request.method !== 'GET') return;

  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok && url.origin === self.location.origin && url.pathname.startsWith(scopePath)) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(event.request).then((hit) => hit || caches.match('./index.html')))
  );
});
