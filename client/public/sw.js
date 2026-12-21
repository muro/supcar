const CACHE_NAME = 'supcar-v10';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll([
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
      ]);
      // The first page can finish loading before the worker takes control.
      // Save its actual game bundle (including the scanner) for offline joins.
      const html = await (await cache.match('./')).text();
      const assets = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+\.(?:css|js))"/g)];
      await cache.addAll(assets.map(([, path]) =>
        new Request(new URL(path, self.location.href), { cache: 'force-cache' })));
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('supcar-v') && k !== CACHE_NAME).map((k) => caches.delete(k)))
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
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(scopePath)) return;

  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok && url.origin === self.location.origin && url.pathname.startsWith(scopePath)) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        const hit = await cache.match(event.request);
        if (hit) return hit;
        return event.request.mode === 'navigate' ? cache.match('./') : Response.error();
      })
  );
});
