// Lets the installed demo open without internet. It always tries the newest files first and uses the saved copy only when offline.
const CACHE = 'smartshop-demo-v1';
const FILES = ['./', 'app.js', 'basket.mjs', 'demo.js', 'style.css', 'data.json', 'manifest.webmanifest', 'icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // Other pages can share this address, so only this app's old copies are removed.
  e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith('smartshop-demo-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : url.origin + url.pathname;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const r = await fetch(e.request, { cache: 'no-cache' });
      if (r.ok) e.waitUntil(cache.put(key, r.clone()));
      return r;
    } catch (error) {
      const saved = await cache.match(key);
      if (saved) return saved;
      throw error;
    }
  })());
});
