// बिना इंटरनेट भी ऐप खुले: ज़रूरी फ़ाइलें फोन में सहेजना
const C = 'tylo-rakshak-beta-v3';
const FILES = ['./', './index.html', './manifest.json', './icon.svg', './src/i18n.js', './src/app.js', './src/detector.js', './src/digipin.js', './src/location.js', './src/demo-traces.js'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(C).then((c) => c.addAll(FILES))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k))))));
self.addEventListener('fetch', (e) => e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request))));
