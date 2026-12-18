// बिना इंटरनेट भी ऐप खुले: ज़रूरी फ़ाइलें फोन में सहेजना। कोई ऐप-फ़ाइल बदले तो कैश का नाम बदलें।
const C = 'tylo-rakshak-beta-v9';
const FILES = ['./', './index.html', './manifest.json', './icon.svg', './src/i18n.js', './src/app.js', './src/detector.js', './src/digipin.js', './src/location.js', './src/helplines.js', './src/roadinfo.js', './src/message.js', './src/speed.js', './src/demo-traces.js'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(C).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const req = e.request;
  // केवल अपनी फ़ाइलें; OpenStreetMap (Nominatim, Overpass) के अनुरोध सीधे इंटरनेट पर जाते हैं
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // ?demo=1 जैसे लिंक भी बिना इंटरनेट खुलें
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((r) => r || fetch(req)));
});
// सूचना दबाने पर ऐप सामने आए
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    for (const c of cs) if ('focus' in c) return c.focus();
    return self.clients.openWindow ? self.clients.openWindow('./') : null;
  }));
});
