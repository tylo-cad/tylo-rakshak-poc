// वेब-ऐप की फ़ाइलें (ऊपर के फ़ोल्डर से) mobile/www में कॉपी करता है, ताकि Capacitor उन्हें APK में डाल सके।
// वेब-ऐप की असली फ़ाइलें ऊपर ही रहती हैं; www/ हर बार नए सिरे से बनता है और git में नहीं जाता।
// चलाना: mobile फ़ोल्डर में `npm run copy-web`
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.resolve(__dirname, '..', 'www');

// केवल वही फ़ाइलें, जो ऐप चलाने के लिए ज़रूरी हैं (परीक्षण, नमूने और README नहीं)
const FILES = ['index.html', 'manifest.json', 'icon.svg', 'sw.js'];
const DIRS = ['src'];

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  let n = 0;
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) n += copyDir(a, b);
    else { fs.copyFileSync(a, b); n++; }
  }
  return n;
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
let count = 0;
for (const f of FILES) {
  const a = path.join(ROOT, f);
  if (!fs.existsSync(a)) { console.error('फ़ाइल नहीं मिली: ' + f); process.exit(1); }
  fs.copyFileSync(a, path.join(OUT, f));
  count++;
}
for (const d of DIRS) count += copyDir(path.join(ROOT, d), path.join(OUT, d));
// Android की अपनी स्क्रीनों के शब्द: src/i18n.js से JSON (एक ही स्रोत)
require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'export-i18n.js'), path.join(OUT, 'i18n.json')]);
count++;
console.log('वेब-ऐप की ' + count + ' फ़ाइलें mobile/www में कॉपी हुईं');
