// detector.js (असली JS इंजन) से data/traces के हर नमूने की हर घटना निकालता है।
// Kotlin का DetectorParityTest इन्हीं से अंक-दर-अंक मिलान करता है।
// चलाना: node scripts/js-detector-results.js <आउटपुट फ़ाइल>   (gradle का परीक्षण इसे खुद चलाता है)
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const { CrashDetector } = require(path.join(ROOT, 'src', 'detector.js'));
const dir = path.join(ROOT, 'data', 'traces');
const out = {};
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
  const tr = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const det = new CrashDetector({ vehicle: tr.vehicle });
  const events = [];
  for (const s of tr.samples) for (const e of det.push(s)) events.push(e);
  out[tr.name] = { expected: tr.expected, vehicle: tr.vehicle, events };
}
const file = process.argv[2] || path.join(__dirname, 'js_detector_results.json');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out, null, 1));
console.log('JS इंजन के नतीजे: ' + Object.keys(out).length + ' नमूने → ' + file);
