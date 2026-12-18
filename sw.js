/* PocketPad service worker — full offline precaching, update prompts,
   navigation preload, and stale-while-revalidate for the JS modules. */
importScripts('./sw-cache.js');

// Bump the cache name when the precache manifest (sw-cache.js) changes —
// the browser only reinstalls the worker when sw.js itself changes.
const CACHE = 'pocketpad-v19';
const CDN_CACHE = 'pocketpad-cdn-v1';

self.addEventListener('install', (event) => {
  // No skipWaiting() here: a waiting worker is activated from the page's
  // "New version available" prompt via the SKIP_WAITING message below.
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PP_PRECACHE_URLS))
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Let navigations race the network preload against the cache.
      if (self.registration.navigationPreload) {
        try { await self.registration.navigationPreload.enable(); } catch (e) {}
      }
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k !== CACHE && k !== CDN_CACHE).map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;

  if (sameOrigin) {
    const path = url.pathname;

    // JS modules: stale-while-revalidate — instant repeat loads, refreshed
    // in the background for the next load.
    if (path.startsWith('/lib/')) {
      event.respondWith(
        caches.match(req).then((cached) => {
          const fetched = fetch(req)
            .then((res) => {
              if (res && res.status === 200) {
                const copy = res.clone();
                caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
              }
              return res;
            })
            .catch(() => cached || new Response('Offline', { status: 503 }));
          return cached || fetched;
        })
      );
      return;
    }

    const isAppShell =
      req.mode === 'navigate' ||
      path === '/' ||
      path.endsWith('.html') ||
      path.endsWith('/sw.js') ||
      path.endsWith('/sw-cache.js') ||
      path.endsWith('/manifest.json');

    if (isAppShell) {
      // Network-first (via navigation preload when available) so deploys
      // aren't stuck behind a stale PWA cache; cached copy as fallback.
      event.respondWith(
        (async () => {
          try {
            const preload = event.preloadResponse
              ? await event.preloadResponse.catch(() => undefined)
              : undefined;
            const res = preload || (await fetch(req));
            if (!res || res.status !== 200) throw new Error('network response not ok');
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
            return res;
          } catch (e) {
            const cached = await caches.match(req);
            if (cached) return cached;
            const index = await caches.match('./index.html');
            if (index) return index;
            return caches.match('./offline.html');
          }
        })()
      );
      return;
    }

    // Cache-first for hashed / versioned vendor assets
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // CDN / external: cache-first with network update
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetched = fetch(req)
        .then((res) => {
          if (res && res.status === 200 && (res.type === 'basic' || res.type === 'cors')) {
            const copy = res.clone();
            caches.open(CDN_CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached || new Response('Offline', { status: 503 }));
      return cached || fetched;
    })
  );
});
