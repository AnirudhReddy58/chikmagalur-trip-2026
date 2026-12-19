// Chikmagalur trip site service worker: offline app shell + photos.
const VERSION = 'v38-2026-12-19';
const SHELL_CACHE = 'chik-shell-' + VERSION;
const IMG_CACHE = 'chik-img-' + VERSION;
const EXT_CACHE = 'chik-ext-' + VERSION;
const KEEP = [SHELL_CACHE, IMG_CACHE, EXT_CACHE];

const SHELL = [
  './',
  './index.html',
  './app.css',
  './app.js',
  './upgrade.css',
  './upgrade.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png'
];
const IMAGES = ["agumbe","attigundi","ayyanakere","baba","barkana","belavadi","belur","chikmagalur","coffee","devaramane","halebidu","hanumangundi","hebbe","hero","hirekolale","horanadu","jhari","kalasa","karkala","kaup","kemmangundi","kodibengre","kudre","kudremukh","kundadri","kurinjal","kyatanamakki","malpe","manikyadhara","manipal","map-hi","mullay","mullodi","netravati","samse","sringeri","stmary","sunset","udupi","yagachi","zpoint"].map(n => './img/' + n + '.jpg');
const EXTERNAL = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;1,9..144,400&family=Inter:wght@400;500;600;700&display=swap'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await shell.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
    const imgs = await caches.open(IMG_CACHE);
    // Don't fail the install if one photo is missing.
    await Promise.all(IMAGES.map(u => imgs.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    const ext = await caches.open(EXT_CACHE);
    await Promise.all(EXTERNAL.map(u => ext.add(new Request(u, { mode: 'cors' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('chik-') && !KEEP.includes(k)).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req, { ignoreSearch: false });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()).catch(() => {});
    return res;
  } catch (e) {
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

async function staleWhileRevalidate(req, cacheName, fallback) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req, { ignoreSearch: true });
  const network = fetch(req).then(res => {
    if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()).catch(() => {});
    return res;
  }).catch(() => null);
  if (hit) { network; return hit; }
  const res = await network;
  if (res) return res;
  if (fallback) {
    const fb = await cache.match(fallback);
    if (fb) return fb;
  }
  return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
}

// Online: get the newest page and code first, so changes show on the next open.
// Offline or slow (over 4 s): fall back to the saved copy.
async function networkFirst(req, cacheName, fallback) {
  const cache = await caches.open(cacheName);
  const network = fetch(req.mode === 'navigate' ? new Request(req.url, { cache: 'no-cache' }) : new Request(req, { cache: 'no-cache' })).then(res => {
    if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
    return res;
  });
  const timeout = new Promise(r => setTimeout(() => r(null), 4000));
  try {
    const res = await Promise.race([network, timeout]);
    if (res && res.ok) return res;
  } catch (e) {}
  const hit = (await cache.match(req, { ignoreSearch: true })) || (fallback && await cache.match(fallback));
  if (hit) return hit;
  try { const res = await network; if (res) return res; } catch (e) {}
  return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;

  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req, SHELL_CACHE, './index.html'));
    return;
  }
  if (sameOrigin) {
    if (/\/(img|icons)\//.test(url.pathname) || /\.(png|jpe?g|webp|svg|gif)$/i.test(url.pathname)) {
      event.respondWith(cacheFirst(req, IMG_CACHE));
      return;
    }
    event.respondWith(networkFirst(req, SHELL_CACHE));
    return;
  }
  // Leaflet, Google Fonts (and their font files), map tiles seen before.
  if (/(^|\.)unpkg\.com$|(^|\.)fonts\.googleapis\.com$|(^|\.)fonts\.gstatic\.com$|(^|\.)tile\.openstreetmap\.org$/.test(url.hostname)) {
    event.respondWith(url.hostname.endsWith('tile.openstreetmap.org') ? cacheFirst(req, EXT_CACHE) : staleWhileRevalidate(req, EXT_CACHE));
  }
});
