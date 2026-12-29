const CACHE_NAME = 'supcar-v22';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll([
        './',
        './index.html',
        './manifest.webmanifest',
        './icon.svg',
        './assets/supcar.svg',
        ...['balanced', 'light', 'bike', 'chariot', 'heavy'].map(id => './assets/rally/' + id + '.webp'),
        './assets/rally/pass.webp',
        ...['hillside', 'woodland', 'water', 'villa', 'pavement', 'branches', 'understory', 'fleet'].map(id => './assets/rally/' + id + '.webp'),
        './assets/themes/rally70s_ground.jpg',
      ]);
      // The first page can finish loading before the worker takes control.
      // Save its actual game bundle (including the scanner) for offline joins.
      const html = await (await cache.match('./')).text();
      const assets = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+\.(?:css|js))"/g)];
      await cache.addAll(assets.map(([, path]) =>
        new Request(new URL(path, self.location.href), { cache: 'force-cache' })));
      // Vite fingerprints the typefaces and references them relative to the stylesheet.
      for (const [, path] of assets) {
        if (!path.endsWith('.css')) continue;
        const css = await (await cache.match(path)).text();
        const fonts = [...css.matchAll(/url\(['"]?(\.\/[^'")]+\.woff2)['"]?\)/g)];
        await cache.addAll(fonts.map(([, font]) => new URL(font, new URL(path, self.location.href)).href));
      }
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
