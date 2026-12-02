// Service Worker for Roboko Platform
// Caches ONLY the app shell: static assets (JS, CSS, HTML, icons)
// NEVER caches Supabase API responses or any live data.

const CACHE_NAME = 'roboko-app-shell-v3'; // Bump version on deploy

// Assets to cache on install (will be updated on each build)
// This is a static list; for production, consider Workbox or build-time injection
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/favicon.svg',
  '/icons/icon-72.png',
  '/icons/icon-96.png',
  '/icons/icon-128.png',
  '/icons/icon-144.png',
  '/icons/icon-152.png',
  '/icons/icon-192.png',
  '/icons/icon-384.png',
  '/icons/icon-512.png',
  // Self-hosted type — cached at install so the offline experience keeps its voice.
  '/fonts/anton-400.woff2',
  '/fonts/ibm-plex-sans-400.woff2',
  '/fonts/ibm-plex-sans-500.woff2',
  '/fonts/ibm-plex-sans-600.woff2',
  '/fonts/ibm-plex-sans-700.woff2',
];

// --- Installation ---
self.addEventListener('install', (event) => {
  console.log('[ServiceWorker] Installing...');
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        console.log('[ServiceWorker] Caching app shell');
        return cache.addAll(STATIC_ASSETS);
      })
      .catch(err => console.error('[ServiceWorker] Cache install failed:', err))
  );
  self.skipWaiting();
});

// --- Activation ---
self.addEventListener('activate', (event) => {
  console.log('[ServiceWorker] Activating...');
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cacheName => {
          if (cacheName !== CACHE_NAME) {
            console.log('[ServiceWorker] Deleting old cache:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// --- Fetch Strategy ---
self.addEventListener('fetch', (event) => {
  const requestUrl = new URL(event.request.url);

  // 1. Same-origin only
  if (requestUrl.origin !== location.origin) {
    return; // Pass through to network
  }

  // 2. Never cache Supabase API calls
  if (requestUrl.pathname.startsWith('/rest/') || 
      requestUrl.pathname.startsWith('/functions/') ||
      requestUrl.pathname.startsWith('/auth/')) {
    event.respondWith(fetch(event.request));
    return;
  }

  // 3. NETWORK-FIRST for index.html (navigation) — always get fresh hashes
  const isNavigation = event.request.mode === 'navigate' || requestUrl.pathname === '/index.html';

  if (isNavigation) {
    event.respondWith(
      fetch(event.request)
        .then(networkResponse => {
          if (networkResponse.ok) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseClone));
          }
          return networkResponse;
        })
        .catch(() => caches.match('/index.html')) // Offline fallback
    );
    return;
  }

  // 4. Cache-first for app shell static assets (/assets/*, *.js, *.css, etc.)
  const isStaticAsset = 
    requestUrl.pathname.startsWith('/assets/') ||
    requestUrl.pathname.startsWith('/icons/') ||
    requestUrl.pathname === '/manifest.json' ||
    requestUrl.pathname.endsWith('.js') ||
    requestUrl.pathname.endsWith('.css') ||
    requestUrl.pathname.endsWith('.woff2') ||
    requestUrl.pathname.endsWith('.svg') ||
    requestUrl.pathname.endsWith('.png') ||
    requestUrl.pathname.endsWith('.ico');

  if (isStaticAsset) {
    event.respondWith(
      caches.match(event.request).then(cachedResponse => {
        return cachedResponse || fetch(event.request).then(networkResponse => {
          if (networkResponse.ok) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseClone));
          }
          return networkResponse;
        });
      })
    );
    return;
  }

  // 5. Network-only for everything else
  event.respondWith(fetch(event.request).catch(() => {
    if (event.request.mode === 'navigate') {
      return caches.match('/index.html');
    }
    return new Response('Offline', { status: 503 });
  }));
});

// --- Update Detection ---
self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') {
    self.skipWaiting();
  }
});