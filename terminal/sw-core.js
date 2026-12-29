/* Offline-Start für Kasse und Küche. Immer zuerst das Netz (damit Änderungen sofort ankommen), nach 3 Sekunden oder ohne
   Netz die gespeicherte Fassung. Anfragen an die Datenbank laufen nicht hierüber. */
const CACHE = 'stand-terminal-1';
const FILES = ['./', '../terminal/app.css', '../terminal/config.js', '../terminal/sync.js', '../terminal/ui.js', '../terminal/qr.js', self.PAGE_SCRIPT,
  '../assets/fonts/open-sans-condensed-latin-700.woff2', '../terminal/bilder/classic-chocolate.webp', '../terminal/bilder/bueno-x-nutella.webp', '../terminal/bilder/dubai-cone.webp', '../terminal/bilder/white-lotus-dream.webp'];
self.addEventListener('install', (e) => e.waitUntil((async () => { const c = await caches.open(CACHE); await Promise.all(FILES.map(async (f) => { const r = await fetch(f, { cache: 'no-cache' }); if (!r.ok) throw new Error(f); await c.put(f, r); })); await self.skipWaiting(); })()));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), key = e.request.mode === 'navigate' ? './' : e.request;
    const net = fetch(e.request.url, { cache: 'no-cache' }).then((r) => { if (r.ok) c.put(key, r.clone()).catch(() => {}); return r; });
    const old = await c.match(key, { ignoreSearch: true });
    if (!old) return net;
    net.catch(() => {});
    return Promise.race([net.then((r) => (r.ok ? r : old), () => old), new Promise((ok) => setTimeout(() => ok(old), 3000))]);
  })());
});
