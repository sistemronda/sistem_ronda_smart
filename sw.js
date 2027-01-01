/* Service Worker PWA & Auto-Update GitHub Pages — Sistem Ronda SMART */
const CACHE_VERSION = '4.0.20270101144131';
const CACHE_NAME = 'rsm-pwa-' + CACHE_VERSION;

const CORE_ASSETS = [
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './config.js',
  './gas-shim.js',
  './pwa-updater.js'
];

const NETWORK_FIRST_PATHS = [
  '/',
  '/index.html',
  '/config.js',
  '/gas-shim.js',
  '/pwa-updater.js',
  '/manifest.webmanifest'
];

function normalizeRelPath_(urlObj) {
  const scopeUrl = new URL('./', self.location.href);
  if (!urlObj.href.startsWith(scopeUrl.href)) return '';
  let rel = '/' + urlObj.href.slice(scopeUrl.href.length).split('?')[0].split('#')[0];
  if (rel === '/' || rel === '') return '/';
  return rel;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE_NAME);
      await Promise.allSettled(
        CORE_ASSETS.map((asset) => cache.add(new Request(asset, { cache: 'reload' })))
      );
      try {
        const indexRes = await fetch(new Request('./index.html', { cache: 'reload' }));
        if (indexRes && indexRes.ok) {
          await cache.put('./index.html', indexRes.clone());
        }
      } catch (_err) {}
    } catch (_e) {}
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME && key.startsWith('rsm-pwa-')) {
            return caches.delete(key);
          }
          return Promise.resolve(false);
        })
      );
    } catch (_e) {}
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const data = event && event.data ? event.data : {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (data.type === 'CLEAR_RSM_CACHES') {
    event.waitUntil((async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith('rsm-pwa-')).map((k) => caches.delete(k))
      );
    })());
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;

  let urlObj;
  try {
    urlObj = new URL(req.url);
  } catch (_e) {
    return;
  }

  // Biarkan seluruh panggilan API Google Apps Script & resource eksternal langsung ke jaringan
  if (urlObj.origin !== self.location.origin) return;

  const relPath = normalizeRelPath_(urlObj);
  if (!relPath) return;

  // Jangan pernah cache version.json dan sw.js agar pengecekan update GitHub selalu live
  if (relPath === '/version.json' || relPath === '/sw.js') {
    return;
  }

  const isHtmlNav = req.mode === 'navigate' || relPath === '/' || relPath === '/index.html';
  const isForcedReload = urlObj.searchParams.has('_ghu') || urlObj.searchParams.has('rsm_upd');

  // HTML utama (~6.8 MB): Stale-While-Revalidate agar buka ulang / refresh instan,
  // tetap menyegarkan cache di latar belakang (kecuali saat forced update PWA).
  if (isHtmlNav && !isForcedReload) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached =
        (await cache.match('./index.html', { ignoreSearch: true })) ||
        (await caches.match('./index.html'));
      const revalidate = fetch(req, { cache: 'no-cache' })
        .then((fresh) => {
          if (fresh && fresh.ok && fresh.type === 'basic') {
            cache.put('./index.html', fresh.clone()).catch(() => {});
          }
          return fresh;
        })
        .catch(() => null);
      if (cached) {
        event.waitUntil(revalidate);
        return cached;
      }
      const netRes = await revalidate;
      if (netRes) return netRes;
      return new Response('Anda sedang offline dan halaman belum tersimpan di cache.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    })());
    return;
  }

  const isNetworkFirst = isHtmlNav || NETWORK_FIRST_PATHS.includes(relPath);

  if (isNetworkFirst) {
    event.respondWith((async () => {
      const cacheKey = isHtmlNav ? './index.html' : req;
      try {
        const fresh = await fetch(req, { cache: 'no-cache' });
        if (fresh && fresh.ok && fresh.type === 'basic') {
          const cache = await caches.open(CACHE_NAME);
          cache.put(cacheKey, fresh.clone()).catch(() => {});
        }
        return fresh;
      } catch (_err) {
        const cached =
          (await caches.match(cacheKey, { ignoreSearch: true })) ||
          (await caches.match('./index.html'));
        if (cached) return cached;
        return new Response('Anda sedang offline dan halaman belum tersimpan di cache.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  // Aset statis lokal (gambar, audio/video offline, ikon): Cache-First + Revalidate di latar belakang
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req, { ignoreSearch: true });
    const fetchPromise = fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === 'basic') {
          cache.put(req, res.clone()).catch(() => {});
        }
        return res;
      })
      .catch(() => null);

    if (cached) {
      event.waitUntil(fetchPromise);
      return cached;
    }

    const netRes = await fetchPromise;
    if (netRes) return netRes;
    return Response.error();
  })());
});
