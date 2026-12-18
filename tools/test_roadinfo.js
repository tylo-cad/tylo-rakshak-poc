/*
 * जाँच: src/roadinfo.js (सड़क का वर्ग, नंबर, जगह की पंक्ति, अस्पताल) और src/helplines.js (नंबरों का क्रम)।
 * सब नकली (बनाए हुए) Nominatim और Overpass जवाबों पर; इंटरनेट की ज़रूरत नहीं।
 * चलाएँ:  node tools/test_roadinfo.js
 */
const R = require('../src/roadinfo.js');
const H = require('../src/helplines.js');

let pass = 0, total = 0;
function check(name, cond, got) {
  total++;
  if (cond) { pass++; console.log('PASS  ' + name); }
  else console.log('FAIL  ' + name + (got !== undefined ? '  →  मिला: ' + JSON.stringify(got) : ''));
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- नकली Nominatim जवाब ----------
const NH35 = {
  category: 'highway', type: 'trunk', name: 'बाँदा-कानपुर मार्ग',
  address: { road: 'बाँदा-कानपुर मार्ग', suburb: 'अतर्रा चुंगी', city: 'बाँदा', state_district: 'बाँदा', state: 'उत्तर प्रदेश' },
  namedetails: { name: 'बाँदा-कानपुर मार्ग', ref: 'NH35' }, extratags: {},
};
const SH92 = {
  category: 'highway', type: 'primary', name: 'Sample State Road',
  address: { road: 'Sample State Road', village: 'Sample Village', county: 'Sample District', state: 'Sample State' },
  namedetails: { ref: 'SH-92' }, extratags: {},
};
const EXPWY = {
  category: 'highway', type: 'motorway', name: 'Bundelkhand Expressway',
  address: { road: 'Bundelkhand Expressway', state_district: 'Banda', state: 'Uttar Pradesh' },
  namedetails: { name: 'बुंदेलखंड एक्सप्रेसवे', 'name:en': 'Bundelkhand Expressway' }, extratags: {},
};
const EXPWY_NH_REF = { // एक्सप्रेसवे पर NH नंबर भी हो, तब भी 1033 नहीं
  category: 'highway', type: 'motorway', name: 'Sample Expressway',
  address: { road: 'Sample Expressway', state_district: 'Sample District' },
  namedetails: { ref: 'NH 19' }, extratags: {},
};
const LANE = {
  category: 'highway', type: 'residential', name: 'गली नंबर 4',
  address: { road: 'गली नंबर 4', neighbourhood: 'सिविल लाइंस', city: 'बाँदा', state_district: 'बाँदा' },
  namedetails: { name: 'गली नंबर 4' }, extratags: {},
};
const BUILDING = { // सबसे पास कोई इमारत, पर पता सड़क बताता है
  category: 'building', type: 'yes', name: '',
  address: { road: 'सदर बाज़ार रोड', town: 'अतर्रा', county: 'बाँदा' }, namedetails: {}, extratags: {},
};
const EMPTY = {};
const ERROR = { error: 'Unable to geocode' };
const TRUNK_NOREF = { category: 'highway', type: 'trunk', name: '', address: { road: 'Some Highway', state_district: 'X' }, namedetails: {}, extratags: {} };

const cls = (j) => R.classify(R.parseNominatim(j));

console.log('— सड़क का वर्ग —');
check('NH 35 (ref "NH35", trunk) → राष्ट्रीय राजमार्ग', cls(NH35) === 'nh', cls(NH35));
check('SH 92 (ref "SH-92", primary) → राज्य राजमार्ग', cls(SH92) === 'sh', cls(SH92));
check('बुंदेलखंड एक्सप्रेसवे (motorway) → एक्सप्रेसवे', cls(EXPWY) === 'expressway', cls(EXPWY));
check('एक्सप्रेसवे पर NH नंबर हो, तब भी → एक्सप्रेसवे', cls(EXPWY_NH_REF) === 'expressway', cls(EXPWY_NH_REF));
check('गली (residential) → सामान्य सड़क', cls(LANE) === 'normal', cls(LANE));
check('इमारत, पर पते में सड़क → सामान्य सड़क', cls(BUILDING) === 'normal', cls(BUILDING));
check('बिना नंबर का trunk → राष्ट्रीय राजमार्ग', cls(TRUNK_NOREF) === 'nh', cls(TRUNK_NOREF));
check('खाली जवाब → कुछ नहीं (unknown)', R.parseNominatim(EMPTY) === null && cls(EMPTY) === 'unknown');
check('Nominatim की गलती वाला जवाब → कुछ नहीं', R.parseNominatim(ERROR) === null && cls(ERROR) === 'unknown');
check('null जवाब → कुछ नहीं', R.parseNominatim(null) === null && cls(null) === 'unknown');

console.log('— सड़क का नंबर —');
check('"NH35" → "NH 35"', R.normRef('NH35') === 'NH 35', R.normRef('NH35'));
check('"nh-35" → "NH 35"', R.normRef('nh-35') === 'NH 35', R.normRef('nh-35'));
check('"SH 92" → "SH 92"', R.normRef('SH 92') === 'SH 92');
check('"NH 27;SH 5" → दोनों नंबर', eq(R.splitRefs('NH 27;SH 5'), ['NH 27', 'SH 5']), R.splitRefs('NH 27;SH 5'));

console.log('— जगह की पंक्ति —');
const nh = R.parseNominatim(NH35);
check('संदेश की पंक्ति: नंबर, नाम, इलाका, शहर (ज़िला दोहराया नहीं)', R.placeLine(nh) === 'NH 35, बाँदा-कानपुर मार्ग, अतर्रा चुंगी, बाँदा', R.placeLine(nh));
check('पहरा की छोटी पंक्ति: "NH 35, बाँदा"', R.shortLine(nh) === 'NH 35, बाँदा', R.shortLine(nh));
check('गली की छोटी पंक्ति: "गली नंबर 4, बाँदा"', R.shortLine(R.parseNominatim(LANE)) === 'गली नंबर 4, बाँदा', R.shortLine(R.parseNominatim(LANE)));
check('कुछ न मिले तो खाली पंक्ति', R.placeLine(null) === '' && R.shortLine(null) === '');

console.log('— नंबरों का क्रम (src/helplines.js) —');
check('राष्ट्रीय राजमार्ग: 1033 सबसे ऊपर, फिर 112, 108', eq(H.forRoadClass('nh'), ['1033', '112', '108']), H.forRoadClass('nh'));
check('एक्सप्रेसवे: केवल 112 और 108 (1033 नहीं)', eq(H.forRoadClass('expressway'), ['112', '108']), H.forRoadClass('expressway'));
check('राज्य राजमार्ग: 112 सबसे ऊपर', H.forRoadClass('sh')[0] === '112' && !H.forRoadClass('sh').includes('1033'), H.forRoadClass('sh'));
check('गली या पता नहीं: 112 और 108', eq(H.forRoadClass('normal'), ['112', '108']) && eq(H.forRoadClass('unknown'), ['112', '108']));
check('हर नंबर का स्रोत और सरकारी/समाचार कड़ी दर्ज', Object.values(H.HELPLINES).every((h) => h.source && /^https:\/\//.test(h.url) && /^\d+$/.test(h.num)));
check('e-RaktKosh का पता सरकारी (mohfw.gov.in)', /^https:\/\/eraktkosh\.mohfw\.gov\.in\//.test(H.LINKS.eraktkosh.url));

console.log('— अस्पताल (नकली Overpass जवाब) —');
const here = { lat: 25.4762, lon: 80.3359 };
const OVP = { elements: [
  { type: 'node', lat: 25.4900, lon: 80.3359, tags: { amenity: 'hospital', name: 'दूर अस्पताल' } },
  { type: 'way', center: { lat: 25.4790, lon: 80.3359 }, tags: { amenity: 'hospital', name: 'पास अस्पताल', phone: '+91 5192 123456', emergency: 'yes' } },
  { type: 'node', lat: 25.4820, lon: 80.3359, tags: { amenity: 'hospital', 'name:en': 'Middle Hospital' } },
  { type: 'node', lat: 25.4850, lon: 80.3359, tags: { amenity: 'hospital' } },
  { type: 'node', tags: { amenity: 'hospital', name: 'बिना जगह' } },
] };
const hs = R.parseHospitals(OVP, here.lat, here.lon, 'hi', 3);
check('सबसे पास के 3, दूरी के क्रम में', hs.length === 3 && hs[0].name === 'पास अस्पताल' && hs[1].name === 'Middle Hospital' && hs[0].dist < hs[1].dist && hs[1].dist < hs[2].dist, hs.map((h) => h.name));
check('पहले अस्पताल की दूरी लगभग 311 मीटर', Math.abs(hs[0].dist - 311) < 5, Math.round(hs[0].dist));
check('फोन नंबर से tel: कड़ी', R.telHref(hs[0].phone) === 'tel:+915192123456', R.telHref(hs[0].phone));
check('बिना नंबर वाले अस्पताल पर कॉल-कड़ी नहीं', R.telHref(hs[1].phone) === '');
check('खाली या टूटा जवाब → खाली सूची', R.parseHospitals({}, 0, 0).length === 0 && R.parseHospitals(null, 0, 0).length === 0);
check('Overpass क्वेरी: 5 किमी, amenity=hospital और emergency=yes', /around:5000/.test(R.overpassQuery(here.lat, here.lon, 5000)) && /"amenity"="hospital"/.test(R.overpassQuery(1, 2)) && /"emergency"="yes"/.test(R.overpassQuery(1, 2)));

// ---------- इंटरनेट वाला हिस्सा, नकली fetch और नकली घड़ी से ----------
(async () => {
  console.log('— Nominatim की उपयोग-नीति (नकली fetch) —');
  let clock = 0; const calls = [];
  const fakeFetch = (url) => { calls.push({ url, at: clock }); return Promise.resolve({ ok: true, json: () => Promise.resolve(NH35) }); };
  const c = R.createClient({ fetch: fakeFetch, now: () => clock, sleep: (ms) => { clock += ms; return Promise.resolve(); } });
  const a = await c.road(25.47621, 80.33591, 'hi');
  check('जवाब से वर्ग और पंक्तियाँ बनीं', a && a.cls === 'nh' && a.short === 'NH 35, बाँदा', a && a.short);
  await c.road(25.47640, 80.33570, 'hi'); // लगभग 30 मीटर दूर: cache से
  check('लगभग उसी जगह (100 मीटर के भीतर) दोबारा अनुरोध नहीं', calls.length === 1 && c.stats.roadCacheHits === 1, calls.length);
  await Promise.all([c.road(25.50, 80.30, 'hi'), c.road(25.60, 80.20, 'hi')]);
  const gaps = calls.slice(1).map((x, i) => x.at - calls[i].at);
  check('अनुरोधों के बीच कम से कम 1 सेकंड', calls.length === 3 && gaps.every((g) => g >= 1000), gaps);
  check('अनुरोध में zoom=17, addressdetails, extratags और चुनी भाषा', /zoom=17/.test(calls[0].url) && /addressdetails=1/.test(calls[0].url) && /extratags=1/.test(calls[0].url) && /accept-language=hi/.test(calls[0].url));
  const p1 = c.road(26.0, 81.0, 'en'), p2 = c.road(26.0, 81.0, 'en');
  await Promise.all([p1, p2]);
  check('एक ही जगह का एक साथ दोहरा अनुरोध नहीं', calls.length === 4, calls.length);

  console.log('— इंटरनेट न हो —');
  const off = R.createClient({ fetch: () => Promise.reject(new Error('offline')), sleep: () => Promise.resolve() });
  check('Nominatim न मिले → null (ऐप रुकता नहीं)', (await off.road(25, 80, 'hi')) === null);
  check('Overpass न मिले → null', (await off.hospitals(25, 80, 'hi')) === null);
  const slow = R.createClient({ fetch: () => new Promise(() => {}), hospitalTimeoutMs: 200, timeoutMs: 200, sleep: () => Promise.resolve() });
  const t0 = Date.now(); const sr = await slow.hospitals(25, 80, 'hi');
  check('जवाब न आए तो समय-सीमा के बाद छोड़ देना (8 सेकंड, यहाँ जाँच में 0.2)', sr === null && Date.now() - t0 < 1500, Date.now() - t0);

  console.log(`\nसड़क-जाँच सही: ${pass}/${total}`);
  if (pass !== total) process.exitCode = 1;
})();
