/* ============================================================================
 * Repz Progressive Web App Service Worker
 * - Versioned static shell & asset caching
 * - Strict security exclusion for Supabase Auth/REST/RPC/Storage & tokens
 * - Safe update lifecycle (no forced reload mid-submission)
 * ============================================================================ */

const CACHE_VERSION = 'v1';
const SHELL_CACHE = `repz-shell-${CACHE_VERSION}`;
const ASSETS_CACHE = `repz-assets-${CACHE_VERSION}`;
const ALLOWED_CACHES = new Set([SHELL_CACHE, ASSETS_CACHE]);

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/repz-logo.png',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon-maskable-192x192.png',
  '/icons/icon-maskable-512x512.png',
  '/icons/apple-touch-icon.png',
];

const STATIC_EXT_REGEX = /\.(?:js|css|png|jpg|jpeg|webp|svg|ico|woff2?|webmanifest)$/i;

function isSensitiveOrApiRequest(request, url) {
  if (request.method !== 'GET') return true;
  if (url.origin !== self.location.origin) return true;
  if (request.headers.has('authorization')) return true;

  const p = url.pathname.toLowerCase();
  if (
    p.startsWith('/auth/') ||
    p.startsWith('/rest/') ||
    p.startsWith('/storage/') ||
    p.startsWith('/rpc/') ||
    p.startsWith('/api/')
  ) {
    return true;
  }
  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' }))
          )
        )
      )
      .then(() => {
        // Activate immediately only on first install when no previous controller exists.
        // Subsequent updates wait for explicit SKIP_WAITING from the app UI.
        if (!self.registration.active) {
          return self.skipWaiting();
        }
        return undefined;
      })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('repz-') && !ALLOWED_CACHES.has(key))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (isSensitiveOrApiRequest(request, url)) return;

  // SPA Navigation requests: Network-first, fallback to cached app shell offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (
            response &&
            response.ok &&
            (response.headers.get('content-type') || '').includes('text/html')
          ) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/index.html', copy));
          }
          return response;
        })
        .catch(async () => {
          const shellCache = await caches.open(SHELL_CACHE);
          const cachedShell =
            (await shellCache.match('/index.html')) ||
            (await shellCache.match('/'));
          if (cachedShell) return cachedShell;

          return new Response(
            '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Repz — Offline</title><style>body{margin:0;font-family:system-ui,sans-serif;background:#0B2249;color:#F8FAFC;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px;text-align:center}main{max-width:360px;background:#111B27;padding:24px;border-radius:16px;border:1px solid #1E293B}button{margin-top:16px;padding:10px 18px;border:0;border-radius:10px;background:#0878D1;color:#fff;font-weight:700;cursor:pointer}</style></head><body><main><h1>You are offline</h1><p>Repz requires an internet connection to load uncached pages. Check your connection and retry.</p><button onclick="location.reload()">Retry</button></main></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        })
    );
    return;
  }

  // Static same-origin shell assets & hashed Vite bundles: Stale-while-revalidate
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    STATIC_EXT_REGEX.test(url.pathname)
  ) {
    event.respondWith(
      caches.open(ASSETS_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok && response.type === 'basic') {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkPromise;
      })
    );
  }
});
