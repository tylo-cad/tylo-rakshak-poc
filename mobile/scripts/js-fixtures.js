// वेब-ऐप के JS नियमों से नमूना-नतीजे (fixtures) बनाता है। Kotlin के परीक्षण इन्हीं से मिलान करते हैं:
// संदेश (src/message.js), DIGIPIN, सड़क-वर्ग और जगह (src/roadinfo.js), अस्पताल, लोकेशन-फ़िल्टर (src/location.js)।
// चलाना: node scripts/js-fixtures.js <आउटपुट फ़ाइल>   (gradle का परीक्षण इसे खुद चलाता है)
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const req = (f) => require(path.join(ROOT, 'src', f));
const I = req('i18n.js');
const M = req('message.js');
const D = req('digipin.js');
const R = req('roadinfo.js');
const LOC = req('location.js');

// ---------- संदेश ----------
const people = [
  { name: 'आशीष', vehicle: 'bike', people: 1, fuel: '', blood: 'B+', med: 'कोई नहीं' },
  { name: '', vehicle: 'car', people: 3, fuel: 'cng', blood: '', med: '' },
  { name: "O'Brien & Co", vehicle: 'car', people: 8, fuel: 'ev', blood: 'AB-', med: 'Diabetes; insulin' },
];
const places = [
  { lat: 25.4762, lon: 80.3359, acc: 7.4, note: null, place: 'NH 35, बाँदा, Banda', addr: '', placeEn: 'NH 35, Banda, Uttar Pradesh' },
  { lat: 28.622788, lon: 77.213033, acc: null, note: ['msg_stale', { s: 42 }], place: '', addr: 'Station Road, Civil Lines, बाँदा, पिन 210001, Kotwali से 120 मीटर' },
  { lat: 13.0827, lon: 80.2707, acc: 34.5, note: ['msg_weak', { s: 3 }], place: 'SH 49, Chennai', addr: '' },
];
const kinds = ['crash_auto', 'crash_now', 'sos'];
const messages = [];
let i = 0;
for (const lang of I.LANGS.map((l) => l.code)) {
  for (const kind of kinds) {
    for (const flags of [{ test: false, smsPrefix: false }, { test: true, smsPrefix: false }, { test: false, smsPrefix: true }]) {
      const p = people[i % people.length], pl = places[(i + 1) % places.length];
      const o = Object.assign({ lang, kind, countdown: [15, 20, 10][i % 3], time: '18-12-2026, 09:05:07' }, p, pl, flags);
      messages.push({ input: o, output: M.compose(I, o) });
      i++;
    }
  }
}

// ---------- DIGIPIN ----------
const pts = [[28.622788, 77.213033], [25.4762, 80.3359], [8.0883, 77.5385], [34.0837, 74.7973], [22.5726, 88.3639], [2.5, 63.5], [38.5, 99.5], [19.076, 72.8777], [1, 70]];
const digipin = pts.map(([lat, lon]) => ({ lat, lon, code: D.encode(lat, lon) }));

// ---------- सड़क (Nominatim) ----------
const nom = [
  { category: 'highway', type: 'trunk', name: 'Jhansi Mirzapur Road', address: { road: 'Jhansi Mirzapur Road', city: 'बाँदा', state_district: 'Banda', state: 'Uttar Pradesh' }, namedetails: { name: 'Jhansi Mirzapur Road', ref: 'NH35' } },
  { category: 'highway', type: 'primary', name: '', address: { road: 'Station Road', suburb: 'Civil Lines', town: 'Banda', county: 'Banda' }, extratags: { ref: 'SH-92' } },
  { category: 'highway', type: 'motorway', name: 'Bundelkhand Expressway', address: { road: 'Bundelkhand Expressway', village: 'Gonda', state_district: 'Chitrakoot' }, namedetails: { name: 'Bundelkhand Expressway', 'name:hi': 'बुंदेलखंड एक्सप्रेसवे', ref: 'NH 35A' } },
  { category: 'highway', type: 'residential', name: 'Gali 4', address: { road: 'Gali 4', neighbourhood: 'Ward 7', city: 'Banda' } },
  { category: 'building', type: 'yes', address: { house_number: '12', city: 'Banda', state_district: 'Banda' } },
  { category: 'highway', type: 'trunk', address: { road: 'Unnamed', county: 'Mahoba' } },
  { error: 'Unable to geocode' },
  {},
  { category: 'highway', type: 'secondary', name: 'Station Road', address: { road: 'Station Road', city: 'बंडा', state_district: 'सागर जिला' }, namedetails: { name: 'Station Road', ref: 'NE 4; NH-44' } },
];
const road = nom.map((j) => {
  const info = R.parseNominatim(j);
  return { input: j, info: info ? Object.assign({}, info, { cls: R.classify(info), place: R.placeLine(info), short: R.shortLine(info) }) : null };
});
const refs = ['NH35', 'NH-35', 'nh 35', 'SH92', 'NE 4', 'MDR 12a', 'AH1', ' NH 44 ', 'National Highway 2'].map((r) => ({ in: r, out: R.normRef(r) }));

// ---------- अस्पताल ----------
const hospJson = {
  elements: [
    { type: 'node', lat: 25.48, lon: 80.34, tags: { name: 'District Hospital', 'name:hi': 'ज़िला अस्पताल', phone: '+91 5192 222222; 112', emergency: 'yes' } },
    { type: 'way', center: { lat: 25.4765, lon: 80.336 }, tags: { name: 'City Care', 'contact:phone': '05192-111111' } },
    { type: 'node', lat: 25.5, lon: 80.4, tags: {} },
    { type: 'node', lat: 25.48, lon: 80.34, tags: { name: 'District Hospital', 'name:hi': 'ज़िला अस्पताल' } },
    { type: 'relation', tags: { name: 'No coords' } },
  ],
};
const hospitals = ['hi', 'en'].map((lang) => ({ lang, out: R.parseHospitals(hospJson, 25.4762, 80.3359, lang, 3) }));
const tel = ['+91 5192 222222', '05192-111111', '12', '', '(0522) 2201'].map((p) => ({ in: p, out: R.telHref(p) }));

// ---------- लोकेशन-फ़िल्टर ----------
function locCase(fixes, ask) {
  const L = new LOC.LocationTracker();
  const steps = fixes.map((f) => {
    const r = L.add(f);
    return { r, speed: L.speedKmh(f.t), filtered: L.filtered() };
  });
  return { fixes, steps, crash: L.crashLocation(ask), stats: L.stats(ask) };
}
const base = 1797580000000;
const drive = [];
for (let k = 0; k < 20; k++) drive.push({ lat: 25.4762 + k * 0.00012, lon: 80.3359 + k * 0.00005, acc: 4 + (k % 5) * 3, speed: k % 4 === 0 ? null : 13 + (k % 3), t: base + k * 1000 });
drive.push({ lat: 26.5, lon: 81.5, acc: 5, speed: 13, t: base + 20000 }); // छलांग
drive.push({ lat: 25.4762 + 21 * 0.00012, lon: 80.3359 + 21 * 0.00005, acc: 80, speed: 12, t: base + 21000 }); // कमज़ोर
const stop = [];
for (let k = 0; k < 8; k++) stop.push({ lat: 25.4762 + (k % 2) * 0.00002, lon: 80.3359, acc: [6, 9, 4, 12, 5, 7, 3, 8][k], speed: 0.4, t: base + k * 1000 });
const jumps = [];
for (let k = 0; k < 6; k++) jumps.push({ lat: k < 2 ? 25.4762 : 27 + k * 0.0001, lon: 80.3359, acc: 5, speed: null, t: base + k * 1000 });
const location = [locCase(drive, base + 21500), locCase(stop, base + 7500), locCase(jumps, base + 5500), locCase([{ lat: 25.4, lon: 80.3, acc: 120, speed: null, t: base }], base + 60000)];

const out = { messages, digipin, road, refs, hospitals, tel, location };
const file = process.argv[2] || path.join(__dirname, 'js_fixtures.json');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out, null, 1));
console.log(`JS fixtures: संदेश ${messages.length}, DIGIPIN ${digipin.length}, सड़क ${road.length}, लोकेशन ${location.length} → ${file}`);
