/*
 * नकली (सिंथेटिक) सेंसर-डेटा बनाने वाली स्क्रिप्ट।
 * ईमानदार सूचना: ये असली दुर्घटनाओं के रिकॉर्ड नहीं हैं। ये भौतिकी पर आधारित नमूने हैं,
 * ताकि पहचान-इंजन को एक जैसे, दोहराए जा सकने वाले हालात में जाँचा जा सके।
 * चलाएँ:  node tools/generate_traces.js   →  data/traces/*.json
 */
const fs = require('fs');
const path = require('path');
const G = 9.80665;
const HZ = 50, DT = 1000 / HZ;

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function gauss(r) { const u = 1 - r(), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

// फोन की दिशा: सवारी में जेब/होल्डर में खड़ा (गुरुत्व y-अक्ष पर)
const UPRIGHT = [0, 1, 0];
const FLAT = [0, 0, 1];
function lerpDir(a, b, k) { const v = a.map((x, i) => x + (b[i] - x) * k); const n = Math.hypot(...v); return v.map((x) => x / n); }

/** segments: [{dur, speed:[from,to]|null, noise, dir:[from,to], ff:bool, spike:{g, ms, axis}}] */
function build(name, desc, expected, vehicle, segments, seed, gpsLost = false) {
  const r = rng(seed);
  const samples = [];
  let t = 0, lastGps = -1000, gpsSpeed = null;
  for (const seg of segments) {
    const n = Math.round(seg.dur / DT);
    for (let i = 0; i < n; i++) {
      const k = n > 1 ? i / (n - 1) : 1;
      const dir = lerpDir(seg.dir[0], seg.dir[1], k);
      let a = dir.map((x) => x * G);
      if (seg.ff) a = a.map((x) => x * 0.15);
      if (seg.spike && i * DT < seg.spike.ms) {
        const shape = Math.sin((Math.PI * (i * DT)) / seg.spike.ms);
        const ax = seg.spike.axis || [1, 0, 0];
        a = a.map((x, j) => x + ax[j] * seg.spike.g * G * shape);
      }
      a = a.map((x) => x + gauss(r) * (seg.noise || 0) * G);
      const trueSpeed = seg.speed ? seg.speed[0] + (seg.speed[1] - seg.speed[0]) * k : 0;
      // GPS 1 बार प्रति सेकंड, थोड़ी देरी और शोर के साथ
      if (t - lastGps >= 1000) { lastGps = t; gpsSpeed = gpsLost ? null : Math.max(0, +(trueSpeed + gauss(r) * 0.8).toFixed(1)); }
      samples.push({ t: Math.round(t), ax: +a[0].toFixed(3), ay: +a[1].toFixed(3), az: +a[2].toFixed(3), speed: gpsSpeed });
      t += DT;
    }
  }
  return { name, description: desc, expected, vehicle, hz: HZ, synthetic: true, samples };
}

const ride = (dur, v, noise = 0.12) => ({ dur, speed: [v, v], noise, dir: [UPRIGHT, UPRIGHT] });
const traces = [
  build('bike_crash_freefall', 'बाइक 40 km/h, फिसलकर गिरना: पहले 0.25 सेकंड गिरना, फिर 8g टक्कर, फिर सड़क पर पड़ा फोन बिना हलचल', 'crash', 'bike', [
    ride(20000, 40),
    { dur: 250, speed: [40, 38], ff: true, dir: [UPRIGHT, UPRIGHT] },
    { dur: 120, speed: [38, 20], noise: 0.2, dir: [UPRIGHT, FLAT], spike: { g: 8, ms: 100, axis: [0.6, 0, 0.8] } },
    { dur: 800, speed: [20, 0], noise: 0.4, dir: [FLAT, FLAT] },
    { dur: 15000, speed: [0, 0], noise: 0.01, dir: [FLAT, FLAT] },
  ], 11),
  build('bike_slide_tilt', 'बाइक 35 km/h, टक्कर 6.5g, बाइक झुककर फिसलती है (85°), सवार थोड़ा हिलता है', 'crash', 'bike', [
    ride(20000, 35),
    { dur: 120, speed: [35, 25], noise: 0.2, dir: [UPRIGHT, UPRIGHT], spike: { g: 6.5, ms: 90, axis: [1, 0, 0] } },
    { dur: 1500, speed: [25, 3], noise: 0.5, dir: [UPRIGHT, [0.1, 0.08, 1]] },
    { dur: 12000, speed: [2, 0], noise: 0.05, dir: [[0.1, 0.08, 1], [0.1, 0.08, 1]] },
  ], 22),
  build('car_crash_frontal', 'कार 60 km/h, सामने की टक्कर 9g, गति 0', 'crash', 'car', [
    ride(20000, 60, 0.06),
    { dur: 150, speed: [60, 10], noise: 0.1, dir: [UPRIGHT, UPRIGHT], spike: { g: 9, ms: 120, axis: [0, 0, -1] } },
    { dur: 2000, speed: [10, 0], noise: 0.2, dir: [UPRIGHT, UPRIGHT] },
    { dur: 12000, speed: [0, 0], noise: 0.02, dir: [UPRIGHT, UPRIGHT] },
  ], 33),
  build('car_hard_brake', 'कार 60 km/h से अचानक ब्रेक (0.9g), रुक जाती है: दुर्घटना नहीं', 'no_alert', 'car', [
    ride(20000, 60, 0.06),
    { dur: 2000, speed: [60, 0], noise: 0.06, dir: [UPRIGHT, UPRIGHT], spike: { g: 0.9, ms: 2000, axis: [0, 0, -1] } },
    { dur: 12000, speed: [0, 0], noise: 0.02, dir: [UPRIGHT, UPRIGHT] },
  ], 44),
  build('bike_pothole', 'बाइक 35 km/h, गहरा गड्ढा: 4.5g का छोटा झटका, गति बनी रहती है', 'no_alert', 'bike', [
    ride(20000, 35),
    { dur: 60, speed: [35, 34], noise: 0.2, dir: [UPRIGHT, UPRIGHT], spike: { g: 4.5, ms: 50, axis: [0, 1, 0] } },
    ride(15000, 34),
  ], 55),
  build('bike_big_pothole_7g', 'बाइक 40 km/h, बहुत बड़ा गड्ढा: 7g झटका, पर न गिरना, न झुकाव, गति बनी रहती है', 'no_alert', 'bike', [
    ride(20000, 40),
    { dur: 70, speed: [40, 38], noise: 0.2, dir: [UPRIGHT, UPRIGHT], spike: { g: 7, ms: 60, axis: [0, 1, 0] } },
    ride(15000, 38),
  ], 56),
  build('bike_speed_breaker', 'बाइक 25 km/h, स्पीड-ब्रेकर: 3g, गति थोड़ी घटकर फिर बढ़ती है', 'no_alert', 'bike', [
    ride(20000, 30),
    { dur: 100, speed: [25, 22], noise: 0.2, dir: [UPRIGHT, UPRIGHT], spike: { g: 3, ms: 80, axis: [0, 1, 0] } },
    { dur: 15000, speed: [22, 30], noise: 0.12, dir: [UPRIGHT, UPRIGHT] },
  ], 66),
  build('phone_drop_stationary', 'खड़े व्यक्ति के हाथ से फोन ज़मीन पर गिरा: गिरना और 7g, गति 0 (पहरा बंद है)', 'no_alert', 'bike', [
    { dur: 20000, speed: [0, 0], noise: 0.03, dir: [UPRIGHT, UPRIGHT] },
    { dur: 300, speed: [0, 0], ff: true, dir: [UPRIGHT, UPRIGHT] },
    { dur: 80, speed: [0, 0], dir: [UPRIGHT, FLAT], spike: { g: 7, ms: 60, axis: [0, 0, 1] } },
    { dur: 10000, speed: [0, 0], noise: 0.005, dir: [FLAT, FLAT] },
  ], 77),
  build('phone_drop_while_riding', 'सवारी के दौरान फोन हाथ से गोद में गिरा: गिरना और 6g, पर बाइक चलती रही', 'no_alert', 'bike', [
    ride(20000, 30),
    { dur: 250, speed: [30, 30], ff: true, dir: [UPRIGHT, UPRIGHT] },
    { dur: 80, speed: [30, 30], noise: 0.2, dir: [UPRIGHT, [0, 0.5, 0.86]], spike: { g: 6.2, ms: 60, axis: [0, 0, 1] } },
    { dur: 15000, speed: [30, 30], noise: 0.12, dir: [[0, 0.5, 0.86], [0, 0.5, 0.86]] },
  ], 88),
  build('bike_crash_gps_lost', 'बाइक दुर्घटना जब GPS नहीं मिल रहा (पेड़ों के नीचे, रात): गिरना, 7g, फिर बिना हलचल', 'crash', 'bike', [
    { dur: 20000, speed: [40, 40], noise: 0.12, dir: [UPRIGHT, UPRIGHT] },
    { dur: 250, speed: [40, 38], ff: true, dir: [UPRIGHT, UPRIGHT] },
    { dur: 120, speed: [38, 0], noise: 0.2, dir: [UPRIGHT, FLAT], spike: { g: 7, ms: 100, axis: [0.6, 0, 0.8] } },
    { dur: 15000, speed: [0, 0], noise: 0.01, dir: [FLAT, FLAT] },
  ], 99, false),
  build('bike_low_g_fall', 'धीमी गति (12 km/h... ले जाकर 18 km/h) पर गिरना: झटका केवल 4.5g। यह इंजन की ज्ञात कमी है', 'crash', 'bike', [
    ride(20000, 18),
    { dur: 200, speed: [18, 17], ff: true, dir: [UPRIGHT, UPRIGHT] },
    { dur: 120, speed: [17, 5], noise: 0.2, dir: [UPRIGHT, FLAT], spike: { g: 4.5, ms: 100, axis: [0.6, 0, 0.8] } },
    { dur: 15000, speed: [0, 0], noise: 0.01, dir: [FLAT, FLAT] },
  ], 111),
];

// GPS खोने वाले नमूने में दुर्घटना से पहले GPS था, बाद में नहीं: यहाँ बाद का GPS हटाएँ
const lost = traces.find((x) => x.name === 'bike_crash_gps_lost');
for (const s of lost.samples) if (s.t > 20000) s.speed = null;
lost.description = 'बाइक दुर्घटना और ठीक उसी समय GPS बंद (पेड़ों के नीचे, कमज़ोर सिग्नल): गिरना, 7g, फिर बिना हलचल';
const low = traces.find((x) => x.name === 'bike_low_g_fall');
low.description = 'धीमी गति (18 km/h) पर गिरना: झटका केवल 4.5g, सीमा 6g से कम। यह इंजन की ज्ञात कमी है';

const dir = path.join(__dirname, '..', 'data', 'traces');
fs.mkdirSync(dir, { recursive: true });
for (const tr of traces) fs.writeFileSync(path.join(dir, tr.name + '.json'), JSON.stringify(tr));
// ब्राउज़र ऐप के डेमो के लिए एक छोटी फ़ाइल (केवल दो नमूने, ताकि ऐप हल्का रहे)
const demo = traces.filter((x) => ['bike_crash_freefall', 'bike_pothole'].includes(x.name));
fs.writeFileSync(path.join(__dirname, '..', 'src', 'demo-traces.js'), 'window.TYLO_DEMO_TRACES = ' + JSON.stringify(demo) + ';\n');
console.log('बने:', traces.map((x) => x.name).join(', '));
