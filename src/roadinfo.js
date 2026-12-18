/*
 * TYLO रक्षक: सड़क की पहचान (OpenStreetMap Nominatim) और नज़दीकी अस्पताल (Overpass API)।
 *
 * मानचित्र डेटा © OpenStreetMap contributors (ODbL)। https://www.openstreetmap.org/copyright
 * Nominatim की उपयोग-नीति (https://operations.osmfoundation.org/policies/nominatim/) मानी गई है:
 *   - 1 सेकंड में 1 से ज़्यादा अनुरोध नहीं (क़तार, हर अनुरोध के बीच कम से कम 1.1 सेकंड)
 *   - नतीजे का cache: लगभग 100 मीटर के भीतर की जगह के लिए दोबारा अनुरोध नहीं
 *   - एक ही जगह का एक साथ दोहरा अनुरोध नहीं
 *   - ऐप खुद यात्रा में 60 सेकंड में अधिकतम एक बार पूछता है (src/app.js)
 * इंटरनेट न हो या जवाब न आए, तो null मिलता है; ऐप नक्शा-लिंक और DIGIPIN से चलता रहता है।
 * ब्राउज़र और Node.js, दोनों में चलता है (Node में नकली fetch देकर जाँच: tools/test_roadinfo.js)।
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TyloRoad = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const NOMINATIM = 'https://nominatim.openstreetmap.org/reverse';
  const OVERPASS = 'https://overpass-api.de/api/interpreter';

  // ---------- सड़क का नंबर ----------
  /** "NH35", "NH-35", "nh 35" → "NH 35"; "SH92" → "SH 92"। दूसरे नंबर जैसे के तैसे। */
  function normRef(r) {
    const s = String(r || '').trim();
    const m = /^(NH|SH|NE|MDR|ODR)\s*[-.]?\s*(\d+[A-Z]?)$/i.exec(s);
    return m ? m[1].toUpperCase() + ' ' + m[2].toUpperCase() : s;
  }
  function splitRefs(r) {
    return String(r || '').split(/[;,]/).map(normRef).filter(Boolean);
  }

  // ---------- Nominatim का जवाब पढ़ना ----------
  /**
   * Nominatim reverse (format=jsonv2) से ज़रूरी बातें।
   * लौटाता है { road, refs, ref, area, city, district, state, type, names } या null (कुछ न मिले तो)।
   */
  function parseNominatim(j) {
    if (!j || typeof j !== 'object' || j.error) return null;
    const a = j.address || {};
    const nd = j.namedetails || {};
    const ex = j.extratags || {};
    const isRoad = j.category === 'highway' || j.class === 'highway';
    const type = isRoad ? String(j.type || '') : '';
    const road = a.road || (isRoad ? j.name : '') || '';
    const refs = splitRefs(nd.ref || ex.ref || '');
    const area = a.neighbourhood || a.suburb || a.quarter || a.hamlet || a.village || '';
    const city = a.city || a.town || a.municipality || a.village || '';
    const district = a.state_district || a.county || '';
    const names = [road, j.name, j.display_name].concat(Object.values(nd)).filter((x) => typeof x === 'string' && x);
    if (!road && !refs.length && !city && !district) return null;
    return { road, refs, ref: refs[0] || '', area: area === city ? '' : area, city, district, state: a.state || '', type, names };
  }

  // ---------- सड़क का वर्ग ----------
  const EXPRESSWAY = /expressway|express\s*way|एक्सप्रेस\s*-?\s*वे|এক্সপ্রেসওয়ে|எக்ஸ்பிரஸ்|द्रुतगती/i;
  /**
   * 'expressway' | 'nh' | 'sh' | 'normal' | 'unknown'
   * एक्सप्रेसवे पहले जाँचा जाता है, क्योंकि OSM में एक्सप्रेसवे अक्सर motorway होते हैं
   * और उन पर 1033 नहीं दिखाना है।
   */
  function classify(info) {
    if (!info) return 'unknown';
    if (info.names.some((n) => EXPRESSWAY.test(n)) || info.refs.some((r) => /^NE /.test(r))) return 'expressway';
    if (info.refs.some((r) => /^NH /.test(r)) || /^(trunk|motorway)(_link)?$/.test(info.type)) return 'nh';
    if (info.refs.some((r) => /^SH /.test(r))) return 'sh';
    if (info.road || info.type) return 'normal';
    return 'unknown';
  }

  /** संदेश के लिए पूरी जगह: "NH 35, सड़क का नाम, इलाका, शहर, ज़िला" (दोहराव हटाकर) */
  function placeLine(info) {
    if (!info) return '';
    const parts = [];
    const add = (x) => { x = String(x || '').trim(); if (x && !parts.some((p) => p.toLowerCase() === x.toLowerCase())) parts.push(x); };
    if (info.ref) add(info.ref);
    if (info.road && normRef(info.road) !== info.ref) add(info.road);
    add(info.area); add(info.city); add(info.district);
    return parts.join(', ');
  }
  /** पहरा स्क्रीन के लिए छोटी पंक्ति: "NH 35, बाँदा" */
  function shortLine(info) {
    if (!info) return '';
    const first = info.ref || info.road;
    const where = info.city || info.district;
    return [first, where].filter(Boolean).join(', ');
  }

  // ---------- अस्पताल (Overpass) ----------
  function distM(lat1, lon1, lat2, lon2) {
    const R = 6371000, toR = Math.PI / 180;
    const dLat = (lat2 - lat1) * toR, dLon = (lon2 - lon1) * toR;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  /** 5 किमी के अंदर अस्पताल: amenity=hospital, और healthcare=hospital के साथ emergency=yes */
  function overpassQuery(lat, lon, radiusM) {
    const r = Math.round(radiusM || 5000), p = `${lat.toFixed(5)},${lon.toFixed(5)}`;
    return `[out:json][timeout:8];(nwr(around:${r},${p})["amenity"="hospital"];nwr(around:${r},${p})["healthcare"="hospital"]["emergency"="yes"];);out center tags 40;`;
  }
  /** सबसे पास के n अस्पताल, दूरी के साथ। आपात सेवा (emergency=yes) दर्ज हो तो बराबर दूरी पर पहले। */
  function parseHospitals(j, lat, lon, lang, n) {
    if (!j || !Array.isArray(j.elements)) return [];
    const seen = new Set();
    const list = [];
    for (const e of j.elements) {
      const la = e.lat != null ? e.lat : e.center && e.center.lat;
      const lo = e.lon != null ? e.lon : e.center && e.center.lon;
      if (la == null || lo == null) continue;
      const tg = e.tags || {};
      const name = (lang && tg['name:' + lang]) || tg.name || tg['name:en'] || '';
      const key = (name || '') + '|' + la.toFixed(3) + '|' + lo.toFixed(3);
      if (seen.has(key)) continue; seen.add(key);
      const phone = String(tg.phone || tg['contact:phone'] || tg['contact:mobile'] || '').split(/[;,]/)[0].trim();
      list.push({ name, lat: la, lon: lo, dist: distM(lat, lon, la, lo), phone, emergency: tg.emergency === 'yes' });
    }
    list.sort((a, b) => a.dist - b.dist || (b.emergency - a.emergency));
    return list.slice(0, n || 3);
  }
  /** फोन नंबर को tel: लायक बनाना (केवल अंक और आगे का +) */
  function telHref(phone) {
    const s = String(phone || '').replace(/[^\d+]/g, '');
    return s.length >= 6 ? 'tel:' + s : '';
  }

  // ---------- इंटरनेट से पूछने वाला हिस्सा ----------
  /**
   * opts: { fetch, now, minGapMs (Nominatim के अनुरोधों के बीच कम से कम), timeoutMs, hospitalTimeoutMs }
   * road(lat, lon, lang) और hospitals(lat, lon, lang) दोनों Promise लौटाते हैं; गड़बड़ी पर null।
   */
  function createClient(opts) {
    const o = Object.assign({ minGapMs: 1100, timeoutMs: 10000, hospitalTimeoutMs: 8000 }, opts || {});
    const doFetch = o.fetch || (typeof fetch === 'function' ? fetch.bind(typeof self !== 'undefined' ? self : globalThis) : null);
    const now = o.now || (() => Date.now());
    const sleep = o.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    const roadCache = new Map(), roadBusy = new Map(), hospCache = new Map(), hospBusy = new Map();
    let lastReq = -Infinity, queue = Promise.resolve();
    const stats = { roadRequests: 0, roadCacheHits: 0, hospitalRequests: 0 };

    function withTimeout(url, init, ms) {
      if (!doFetch) return Promise.reject(new Error('no fetch'));
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = setTimeout(() => ctl && ctl.abort(), ms);
      const p = doFetch(url, Object.assign({}, init, ctl ? { signal: ctl.signal } : {}));
      return Promise.race([
        p,
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms + 50)),
      ]).finally(() => clearTimeout(timer));
    }
    // लगभग 100 मीटर का खाना (0.001 डिग्री), भाषा के साथ
    const cell = (lat, lon, step) => `${Math.round(lat / step)}:${Math.round(lon / step)}`;

    function road(lat, lon, lang) {
      const key = cell(lat, lon, 0.001) + ':' + (lang || 'hi');
      if (roadCache.has(key)) { stats.roadCacheHits++; return Promise.resolve(roadCache.get(key)); }
      if (roadBusy.has(key)) return roadBusy.get(key);
      const p = (queue = queue.then(async () => {
        const wait = lastReq + o.minGapMs - now();
        if (wait > 0) await sleep(wait);
        lastReq = now();
        stats.roadRequests++;
        const url = `${NOMINATIM}?format=jsonv2&lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&zoom=17&addressdetails=1&extratags=1&namedetails=1&accept-language=${encodeURIComponent(lang || 'hi')}`;
        try {
          const res = await withTimeout(url, { headers: { Accept: 'application/json' } }, o.timeoutMs);
          if (!res || !res.ok) return null;
          const info = parseNominatim(await res.json());
          const out = info ? Object.assign(info, { cls: classify(info), place: placeLine(info), short: shortLine(info) }) : null;
          roadCache.set(key, out);
          return out;
        } catch (e) { return null; }
      })).finally(() => roadBusy.delete(key));
      roadBusy.set(key, p);
      return p;
    }

    function hospitals(lat, lon, lang) {
      const key = cell(lat, lon, 0.005) + ':' + (lang || 'hi'); // लगभग 500 मीटर
      if (hospCache.has(key)) return Promise.resolve(hospCache.get(key));
      if (hospBusy.has(key)) return hospBusy.get(key);
      stats.hospitalRequests++;
      const body = 'data=' + encodeURIComponent(overpassQuery(lat, lon, 5000));
      const p = withTimeout(OVERPASS, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body }, o.hospitalTimeoutMs)
        .then((res) => (res && res.ok ? res.json() : null))
        .then((j) => { if (!j) return null; const l = parseHospitals(j, lat, lon, lang, 3); hospCache.set(key, l); return l; })
        .catch(() => null)
        .finally(() => hospBusy.delete(key));
      hospBusy.set(key, p);
      return p;
    }
    return { road, hospitals, stats };
  }

  return { normRef, splitRefs, parseNominatim, classify, placeLine, shortLine, distM, overpassQuery, parseHospitals, telHref, createClient, NOMINATIM, OVERPASS };
});
