/*
 * परीक्षण: लोकेशन-फ़िल्टर (src/location.js) को नकली GPS रीडिंग से जाँचना।
 * ईमानदार सूचना: ये रीडिंग नकली (सिंथेटिक) हैं, असली फोन के रिकॉर्ड नहीं।
 * चलाएँ:  node tools/test_location.js
 */
const { LocationTracker, quality, distM } = require('../src/location.js');

// एक जैसे नतीजे के लिए तय बीज वाला random
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function gauss(r) { const u = 1 - r(), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
const BASE = { lat: 25.4762, lon: 80.3359 }; // बाँदा
// उत्तर (n) और पूर्व (e) की ओर मीटर खिसकाकर नई लोकेशन
function move(p, n, e) { return { lat: p.lat + n / 111320, lon: p.lon + e / (111320 * Math.cos((p.lat * Math.PI) / 180)) }; }

let pass = 0, total = 0;
function check(name, ok, detail) {
  total++; if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`);
}

// 1. अचानक छलांग: 40 km/h पर चलती बाइक, बीच में 2 km दूर की एक गलत रीडिંग
{
  const tr = new LocationTracker();
  let t = 0, res;
  for (let i = 0; i < 6; i++) { tr.add({ ...move(BASE, i * 11.1, 0), acc: 6, speed: 11.1, t }); t += 1000; }
  res = tr.add({ ...move(BASE, 2000, 0), acc: 6, speed: 11.1, t }); t += 1000;
  const after = tr.add({ ...move(BASE, 7 * 11.1, 0), acc: 6, speed: 11.1, t });
  const f = tr.filtered();
  check('छलांग वाली रीडिंग हटाई गई', res.accepted === false && res.reason === 'छलांग', `गति बनती ${res.impliedKmh} km/h`);
  check('छलांग के बाद सामान्य रीडिंग मानी गई', after.accepted === true && tr.rejected === 1);
  check('फ़िल्टर की लोकेशन पर छलांग का असर नहीं', distM(f, move(BASE, 7 * 11.1, 0)) < 20, `दूरी ${distM(f, move(BASE, 7 * 11.1, 0)).toFixed(1)} मीटर`);
}

// 2. लगातार 3 "छलांगें" = फोन सच में नई जगह (जैसे सुरंग से निकलना): फ़िल्टर नए सिरे से शुरू
{
  const tr = new LocationTracker();
  tr.add({ ...BASE, acc: 8, speed: 0, t: 0 });
  const far = move(BASE, 5000, 0);
  const r1 = tr.add({ ...far, acc: 8, speed: 0, t: 1000 });
  const r2 = tr.add({ ...far, acc: 8, speed: 0, t: 2000 });
  const r3 = tr.add({ ...far, acc: 8, speed: 0, t: 3000 });
  check('लगातार 3 दूर की रीडिंग पर नई जगह मानी गई', !r1.accepted && !r2.accepted && r3.accepted && distM(tr.filtered(), far) < 1);
}

// 3. कमज़ोर सटीकता (±120 मीटर): गति के लिए रखी, दुर्घटना की जगह के लिए नहीं
{
  const tr = new LocationTracker();
  const good = move(BASE, 0, 0);
  tr.add({ ...good, acc: 8, speed: 10, t: 0 });
  let t = 1000;
  for (let i = 1; i <= 4; i++) { tr.add({ ...move(BASE, i * 10 + 15, 20), acc: 120, speed: 10, t }); t += 1000; }
  const cl = tr.crashLocation(t);
  check('कमज़ोर रीडिंग मानी गई (गति के लिए)', tr.count === 5 && tr.speedKmh(t - 1000) != null, `गति ${tr.speedKmh(t - 1000)} km/h`);
  check('दुर्घटना की जगह: केवल सटीक रीडिंग से', cl && cl.acc === 8 && distM(cl, good) < 0.01 && cl.method === 'best');
}

// 4. केवल कमज़ोर रीडिंग हों: जगह फिर भी मिले, पर "कमज़ोर" निशान के साथ
{
  const tr = new LocationTracker();
  tr.add({ ...BASE, acc: 300, speed: null, t: 0 });
  tr.add({ ...move(BASE, 20, 0), acc: 90, speed: null, t: 1000 });
  const cl = tr.crashLocation(1500);
  check('केवल कमज़ोर रीडिंग: "कमज़ोर" जगह, सबसे कम अनिश्चितता वाली', cl && cl.method === 'weak' && cl.acc === 90 && cl.fresh === false);
}

// 5. रुकी गाड़ी: पिछली 5 रीडिंग का 1/accuracy² वज़न वाला औसत
{
  const tr = new LocationTracker();
  const r = rng(7);
  const accs = [12, 15, 3, 10, 14, 4];
  let t = 0, worst = 0;
  for (const a of accs) {
    const p = move(BASE, gauss(r) * a, gauss(r) * a);
    worst = Math.max(worst, distM(p, BASE));
    tr.add({ ...p, acc: a, speed: 0, t }); t += 1000;
  }
  const cl = tr.crashLocation(t - 500);
  const err = distM(cl, BASE);
  check('रुकी गाड़ी: 5 रीडिंग का वज़न वाला औसत', cl.method === 'avg' && cl.n === 5);
  check('औसत सबसे खराब रीडिंग से बेहतर', err < worst, `औसत की गलती ${err.toFixed(1)} मीटर, सबसे खराब ${worst.toFixed(1)} मीटर`);
  check('औसत की सटीकता फोन से बेहतर नहीं बताई गई', cl.acc === 3);
}

// 6. चलती गाड़ी: पिछले 10 सेकंड की सबसे सटीक रीडिंग
{
  const tr = new LocationTracker();
  let t = 0;
  const accs = [20, 9, 4, 11, 13, 7, 30];
  accs.forEach((a, i) => { tr.add({ ...move(BASE, i * 8.3, 0), acc: a, speed: 8.3, t }); t += 1000; });
  const cl = tr.crashLocation(t - 1000);
  check('चलती गाड़ी: 10 सेकंड की सबसे सटीक रीडिंग', cl.method === 'best' && cl.acc === 4 && cl.fresh === true);
}

// 7. पुरानी लोकेशन: आखिरी सटीक रीडिंग 30 सेकंड पुरानी
{
  const tr = new LocationTracker();
  tr.add({ ...BASE, acc: 6, speed: 0, t: 0 });
  const cl = tr.crashLocation(30000);
  check('ताज़ा न हो तो "आखिरी ज्ञात लोकेशन" और उसकी उम्र', cl.fresh === false && cl.method === 'last' && Math.round(cl.ageS) === 30);
  check('3 सेकंड से पुरानी गति इंजन को नहीं दी जाती', tr.speedKmh(30000) === null);
}

// 8. Kalman: खड़े फोन की शोर वाली रीडिंग को चिकना करना
{
  const tr = new LocationTracker();
  const r = rng(42);
  let rawErr = 0, n = 30;
  for (let i = 0; i < n; i++) {
    const p = move(BASE, gauss(r) * 10, gauss(r) * 10);
    rawErr += distM(p, BASE);
    tr.add({ ...p, acc: 10, speed: 0, t: i * 1000 });
  }
  const fErr = distM(tr.filtered(), BASE);
  check('Kalman: चिकनी लोकेशन कच्ची रीडिंग से बेहतर', fErr < rawErr / n, `फ़िल्टर ${fErr.toFixed(1)} मीटर, कच्ची औसत ${(rawErr / n).toFixed(1)} मीटर`);
}

// 9. गति: coords.speed न हो तो फ़िल्टर की हुई लोकेशन से (36 km/h = 10 m/s)
{
  const tr = new LocationTracker();
  for (let i = 0; i < 8; i++) tr.add({ ...move(BASE, i * 10, 0), acc: 5, speed: null, t: i * 1000 });
  const v = tr.speedKmh(7000);
  check('गति लोकेशन से निकाली गई', v != null && Math.abs(v - 36) < 6, `${v == null ? '-' : v.toFixed(1)} km/h`);
}

// 10. गति: आखिरी 3 का मध्यमान एक गलत उछाल को हटा देता है
{
  const tr = new LocationTracker();
  [40, 40, 200].forEach((kmh, i) => tr.add({ ...move(BASE, i * 11, 0), acc: 5, speed: kmh / 3.6, t: i * 1000 }));
  const v = tr.speedKmh(2000);
  check('मध्यमान: 200 km/h का अकेला उछाल हटा', Math.abs(v - 40) < 0.01, `${v.toFixed(1)} km/h`);
}

// 11. दोहराई गई रीडिंग (एक ही समय) छोड़ी जाती है
{
  const tr = new LocationTracker();
  tr.add({ ...BASE, acc: 5, speed: 0, t: 1000 });
  const r = tr.add({ ...BASE, acc: 5, speed: 0, t: 1000 });
  check('एक ही समय की दोहराई रीडिंग छोड़ी गई', r.accepted === false && tr.count === 1);
}

// 12. गुणवत्ता के नाम
check('गुणवत्ता: 5/15/50 मीटर की सीमाएँ',
  quality(4) === 'बहुत अच्छी' && quality(5) === 'बहुत अच्छी' && quality(12) === 'अच्छी' && quality(40) === 'ठीक' && quality(51) === 'कमज़ोर');

console.log(`\nलोकेशन-परीक्षण सही: ${pass}/${total}`);
if (pass !== total) process.exitCode = 1;
