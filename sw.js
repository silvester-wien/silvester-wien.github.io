/* Service Worker: macht die Karte nach dem ersten erfolgreichen Aufruf offline nutzbar.
   VERSION wird beim Veröffentlichen (tools/build.mjs) durch einen Hash über alle Inhalte ersetzt.
   Ändert sich irgendeine Datei, entsteht ein neuer Cache; der alte wird gelöscht. */
const VERSION = '47748608c9ec';
const DEV = VERSION.startsWith('__');   // ungebaute Entwicklungsfassung: nichts zwischenspeichern
// Prüfsummen (SHA-256) der Kerndateien dieser Fassung, beim Veröffentlichen eingetragen. Eine neue Fassung wird
// nur übernommen, wenn die geladenen Dateien dazu passen – liefert der Anbieter kurz nach einer Veröffentlichung
// noch eine alte Datei aus seinem Zwischenspeicher, bleibt die bisherige Fassung aktiv, bis alles zusammenpasst.
const HASHES = {"./":"bb341ef9c6ad31e8404a072b0c291822f82ad868a5d218e027f53ae9d825930e","assets/app.js":"68181e08dd10c8a02db7ba68a429b80218e0bfc97d9d44feeeccc3a2ee97cbe0","data/menu.json":"c99279c16ed4a3b3ea80462d5e89bd2cc40e42e07776260bc1b1dea2b5421509"};
// Zeitpunkt der Veröffentlichung. Geprüft wird nur in den ersten 30 Minuten danach: Länger hält kein Zwischenspeicher
// des Anbieters eine alte Datei (GitHub Pages: 10 Minuten). Passt es dann immer noch nicht, verändert der Anbieter die
// Dateien selbst – die Fassung wird dann ohne Prüfung übernommen, damit kein Gerät für immer beim alten Stand bleibt.
const BUILT = 1798756410189;
const STRICT_FOR = 30 * 60 * 1000;

// Ohne diese Dateien funktioniert die Karte nicht – die Installation gelingt nur, wenn alle da sind.
const CORE = ['./', 'assets/app.js', 'data/menu.json'];
// Schön zu haben; ein Fehlschlag verhindert die Offline-Fähigkeit nicht.
const EXTRA = ['assets/fonts/open-sans-condensed-latin-700.woff2', 'assets/fonts/open-sans-condensed-latin-ext-700.woff2', 'assets/fonts/open-sans-condensed-cyrillic-700.woff2', 'images/figur.webp', 'images/chocoberry-cones.webp', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];

const SCOPE = new URL('./', self.location).pathname;
// Der Speichername enthält den Pfad der Karte: Eine zweite Kopie unter derselben Adresse (z. B. eine Testfassung
// in einem anderen Ordner) hat damit ihren eigenen Speicher und wird beim Aufräumen nicht mitgelöscht.
const PREFIX = 'silvestermenu|' + SCOPE + '|';
const CACHE = PREFIX + VERSION;
const LEGACY = /^silvestermenu-[0-9a-f]{12}$/;   // Speichernamen der ersten veröffentlichten Fassung
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function sha256(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, '0')).join('');
}

/** Holt eine Datei mit Rückfrage beim Server (hat der Browser sie gerade erst geladen, kostet das nur eine kurze
    Bestätigung statt einer zweiten Übertragung) und vergleicht sie, wenn eine Prüfsumme bekannt ist, mit dieser
    Fassung. Ein Zusatz wie ?v=… in der Adresse hilft hier nicht: GitHub Pages speichert ohne Rücksicht darauf
    zwischen (am 14.12.2026 gemessen). */
async function fetchFresh(url, tries, expected) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(new Request(url, { cache: 'no-cache' }));
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = await res.arrayBuffer();
      if (expected && (await sha256(buf)) !== expected) { const e = new Error('Datei gehört nicht zu Fassung ' + VERSION + ': ' + url); e.mismatch = true; throw e; }
      return new Response(buf, { status: 200, headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/octet-stream' } });
    } catch (err) {
      if (i >= tries - 1) throw err;
      await wait(500 * (i + 1));
    }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    if (DEV) { await self.skipWaiting(); return; }
    const strict = Math.abs(Date.now() - BUILT) < STRICT_FOR;
    // Erst alle Kerndateien holen und prüfen, dann speichern: So entsteht nie ein halb gefüllter Speicher. Passt eine
    // Datei nicht, bricht die Installation ab; die bisherige Fassung bleibt aktiv, und der Browser versucht es bei der
    // nächsten Rückfrage erneut (die Seite fragt beim Zurückkehren und alle fünf Minuten nach).
    const fresh = await Promise.all(CORE.map((u) => fetchFresh(u, 3, strict ? HASHES[u] : null)));
    const cache = await caches.open(CACHE);
    await Promise.all(CORE.map((u, i) => cache.put(u, fresh[i])));
    await Promise.all(EXTRA.map(async (u) => { try { await cache.put(u, await fetchFresh(u, 2)); } catch { /* wird später bei Bedarf nachgeladen */ } }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if ((key.startsWith(PREFIX) && key !== CACHE) || LEGACY.test(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (DEV || req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;
  if (/^(kasse|kueche|terminal)\//.test(url.pathname.slice(SCOPE.length))) return;   // Bestellterminal: eigener Service Worker

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const rel = url.pathname.slice(SCOPE.length);
    const isShell = req.mode === 'navigate' && (rel === '' || rel === 'index.html');

    // Zuerst aus dem Gerätespeicher: sofortige Anzeige, auch ohne Netz.
    const cached = isShell ? await cache.match('./') : await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;

    try {
      // Rückfrage beim Server statt Browser-Zwischenspeicher: Was hier dauerhaft gespeichert wird, soll aktuell sein.
      const res = await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
      if (res.ok && res.type === 'basic' && !rel.startsWith('design/')) cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      // Kein Netz und nichts gespeichert: bei Seitenaufrufen wenigstens die Karte zeigen.
      if (req.mode === 'navigate') { const shell = await cache.match('./'); if (shell) return shell; }
      throw err;
    }
  })());
});
