#!/usr/bin/env node
/*
 * src/speed.js (तेज़ गति की चेतावनी) की जाँच, नकली गति-रीडिंग से।
 * Android का core/Speed.kt इन्हीं मामलों पर SpeedTest.kt में जाँचा जाता है।
 * चलाएँ: node tools/test_speed.js
 */
const S = require('../src/speed.js');

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('PASS  ' + name); } else { fail++; console.log('FAIL  ' + name + (detail ? '  (' + detail + ')' : '')); }
}
/** हर सेकंड एक रीडिंग: [गति, ...]; लौटाता है जिन सेकंडों पर चेतावनी आई: [[सेकंड, गति]] */
function run(speeds, limit, w) {
  const out = [];
  w = w || new S.SpeedWarner();
  speeds.forEach((v, i) => { const r = w.push(i * 1000, v, limit); if (r != null) out.push([i, r]); });
  return out;
}
const rep = (v, n) => Array(n).fill(v);

check('सीमाएँ: बाइक 60, कार 80, राष्ट्रीय राजमार्ग पर कार 100',
  S.limitFor(null, 'bike', 'normal') === 60 && S.limitFor(null, 'bike', 'nh') === 60 && S.limitFor(null, 'car', 'normal') === 80 && S.limitFor(null, 'car', 'nh') === 100 && S.limitFor(null, 'car', 'unknown') === 80);
check('बदली हुई सीमा मानी जाती है', S.limitFor({ bike: 50, car: 70, carNh: 90 }, 'car', 'nh') === 90 && S.limitFor({ bike: 50 }, 'bike', 'sh') === 50);
check('गलत सीमा (10, 500, खाली, अक्षर) पर पहले से तय सीमा', S.limitFor({ bike: 10 }, 'bike') === 60 && S.limitFor({ car: 500 }, 'car') === 80 && S.limitFor({ carNh: '' }, 'car', 'nh') === 100 && S.limitFor({ bike: 'abc' }, 'bike') === 60);
check('सीमा की जाँच: 20 से 150 तक के पूरे अंक', S.validLimit(20) && S.validLimit(150) && S.validLimit('60') && !S.validLimit(19) && !S.validLimit(151) && !S.validLimit(60.5) && !S.validLimit(''));
check('चेतावनी बंद करना normalize में बचा रहता है', S.normalize({ on: false }).on === false && S.normalize({}).on === true);

let r = run(rep(65, 9), 60);
check('सीमा से ऊपर 9 सेकंड: चेतावनी नहीं', r.length === 0, JSON.stringify(r));
r = run(rep(65, 12), 60);
check('सीमा से ऊपर 10 सेकंड पूरे होने पर एक चेतावनी, गति 65', r.length === 1 && r[0][0] === 10 && r[0][1] === 65, JSON.stringify(r));
r = run(rep(60, 30), 60);
check('ठीक सीमा पर (60 पर 60): चेतावनी नहीं', r.length === 0, JSON.stringify(r));
r = run(rep(72.6, 5).concat([55], rep(72.6, 9)), 60);
check('बीच में गति घटी तो गिनती फिर से शुरू', r.length === 0, JSON.stringify(r));
r = run(rep(70, 5).concat([null], rep(70, 9)), 60);
check('GPS गति न मिले (null) तो भी गिनती फिर से', r.length === 0, JSON.stringify(r));
r = run(rep(90, 200), 80);
check('लगातार तेज़: 10वें सेकंड पर, फिर 2 मिनट बाद (130वें सेकंड पर)', r.length === 2 && r[0][0] === 10 && r[1][0] === 130, JSON.stringify(r));
r = run(rep(72.6, 11), 60);
check('गति पूरे अंक में (72.6 पर 73)', r.length === 1 && r[0][1] === 73, JSON.stringify(r));
r = run(rep(90, 15).concat(rep(50, 20), rep(90, 30)), 80);
check('2 मिनट के अंदर दोबारा तेज़ होने पर चुप', r.length === 1, JSON.stringify(r));
check('रात: 22, 23, 0, 5 बजे हाँ; 6, 12, 21 बजे नहीं', [22, 23, 0, 5].every(S.isNight) && ![6, 12, 21].some(S.isNight));

console.log('\nगति-परीक्षण सही: ' + pass + '/' + (pass + fail));
process.exitCode = fail ? 1 : 0;
