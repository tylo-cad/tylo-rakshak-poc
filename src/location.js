/*
 * TYLO रक्षक — लोकेशन (GPS) की सफ़ाई और दुर्घटना की जगह (बीटा)
 * एक ही कोड ब्राउज़र ऐप में भी चलता है और Node.js परीक्षण (tools/test_location.js) में भी।
 *
 * इनपुट: add({ lat, lon, acc: मीटर, speed: m/s या null, t: मिलीसेकंड })
 *   (ब्राउज़र में यह watchPosition की हर रीडिंग से बनता है)
 * काम:
 *   1. छलांग हटाना: पिछली मानी गई रीडिंग से 250 km/h से तेज़ गति बने, तो रीडिंग छोड़ी जाती है।
 *      लगातार 3 ऐसी रीडिंग आएँ तो माना जाता है कि फोन सच में नई जगह है, और फ़िल्टर नए सिरे से शुरू होता है।
 *   2. 50 मीटर से ज़्यादा अनिश्चितता वाली रीडिंग: गति के लिए रखी जाती है, दुर्घटना की जगह के लिए नहीं।
 *   3. Kalman फ़िल्टर: हर रीडिंग की accuracy² को माप की अनिश्चितता (variance) माना जाता है।
 *   4. दुर्घटना की जगह: पिछले 10 सेकंड की सबसे सटीक रीडिंग; गाड़ी रुकी हो तो पिछली 5 रीडिंग का
 *      1/accuracy² वज़न वाला औसत।
 *   5. गति: coords.speed हो तो वही, न हो तो फ़िल्टर की हुई लोकेशन से; आखिरी 3 का मध्यमान।
 *
 * ईमानदार सूचना: सटीकता वही दिखाई जाती है जो फोन बताता है। यह फ़िल्टर फोन से ज़्यादा सटीकता का दावा नहीं करता।
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TyloLocation = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULTS = {
    maxJumpKmh: 250,        // इससे तेज़ "छलांग" वाली रीडिंग गलत मानी जाती है
    maxRejectsInRow: 3,     // इतनी लगातार छलांगें = फोन सच में नई जगह, फ़िल्टर फिर से शुरू
    weakAccM: 50,           // इससे ज़्यादा ±मीटर = कमज़ोर रीडिंग (केवल गति के लिए)
    crashWindowMs: 10000,   // दुर्घटना की जगह के लिए पिछले 10 सेकंड
    stillAvgN: 5,           // रुकी गाड़ी: पिछली 5 रीडिंग का औसत
    stillKmh: 3,            // इससे कम गति = गाड़ी रुकी हुई
    speedFreshMs: 3000,     // इससे पुरानी गति इंजन को नहीं दी जाती
    minProcessMs: 3,        // Kalman: लोकेशन कितनी तेज़ी से बदल सकती है (m/s, न्यूनतम)
    historyN: 60,
  };

  function distM(a, b) {
    const R = 6371000, toR = (x) => (x * Math.PI) / 180;
    const dLat = toR(b.lat - a.lat), dLon = toR(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function median(arr) {
    if (!arr.length) return null;
    const s = arr.slice().sort((x, y) => x - y), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  /** फोन की बताई सटीकता (±मीटर) से गुणवत्ता का स्तर: 'vgood' | 'good' | 'ok' | 'weak' (भाषा से अलग) */
  function qualityLevel(acc) {
    if (acc == null || !isFinite(acc)) return null;
    if (acc <= 5) return 'vgood';
    if (acc <= 15) return 'good';
    if (acc <= 50) return 'ok';
    return 'weak';
  }
  /** हिंदी नाम (परीक्षण और पुराने कोड के लिए) */
  function quality(acc) {
    const l = qualityLevel(acc);
    return l == null ? null : { vgood: 'बहुत अच्छी', good: 'अच्छी', ok: 'ठीक', weak: 'कमज़ोर' }[l];
  }
  const num = (x) => typeof x === 'number' && isFinite(x);

  class LocationTracker {
    constructor(opts) {
      this.o = Object.assign({}, DEFAULTS, opts || {});
      this.count = 0;      // मानी गई रीडिंग
      this.rejected = 0;   // छलांग के कारण हटाई गई रीडिंग
      this.hist = [];      // मानी गई कच्ची रीडिंग: { lat, lon, acc, t, weak }
      this.restart();
    }
    restart() {
      this.kf = null;      // { lat, lon, v: variance m², t }
      this.last = null;    // पिछली मानी गई कच्ची रीडिंग
      this.prevF = null;   // पिछली फ़िल्टर की हुई लोकेशन
      this.speeds = [];    // आखिरी 3 गति (km/h)
      this.rejectRun = 0;
    }

    /** एक रीडिंग जोड़ें। लौटाता है { accepted, reason?, weak?, impliedKmh? } */
    add(r) {
      if (!r || !num(r.lat) || !num(r.lon) || !num(r.t)) return { accepted: false, reason: 'अधूरी रीडिंग' };
      const acc = num(r.acc) && r.acc > 0 ? r.acc : 9999;
      if (this.last) {
        const dt = (r.t - this.last.t) / 1000;
        if (dt <= 0) return { accepted: false, reason: 'दोहराई गई या पुरानी रीडिंग' };
        // 1 सेकंड से कम के अंतर को 1 सेकंड मानें, ताकि दो बहुत पास की रीडिंग का छोटा शोर "छलांग" न लगे
        const impliedKmh = (distM(this.last, r) / Math.max(dt, 1)) * 3.6;
        if (impliedKmh > this.o.maxJumpKmh) {
          this.rejectRun++;
          if (this.rejectRun < this.o.maxRejectsInRow) {
            this.rejected++;
            return { accepted: false, reason: 'छलांग', impliedKmh: Math.round(impliedKmh) };
          }
          // लगातार छलांगें: फोन सच में दूसरी जगह है (जैसे सुरंग के बाद)। नए सिरे से शुरू।
          this.restart();
        }
      }
      this.rejectRun = 0;
      this.count++;
      const weak = acc > this.o.weakAccM;

      // ---- Kalman: स्थिति का अनुमान, माप-अनिश्चितता = acc² ----
      const dtS = this.last ? (r.t - this.last.t) / 1000 : 0;
      if (!this.kf) {
        this.kf = { lat: r.lat, lon: r.lon, v: acc * acc, t: r.t };
      } else {
        const sp = median(this.speeds);
        const q = Math.max(this.o.minProcessMs, sp == null ? 0 : sp / 3.6); // गाड़ी जितनी तेज़, लोकेशन उतनी तेज़ बदलती है
        this.kf.v += dtS * q * q;
        const K = this.kf.v / (this.kf.v + acc * acc);
        this.kf.lat += K * (r.lat - this.kf.lat);
        this.kf.lon += K * (r.lon - this.kf.lon);
        this.kf.v = (1 - K) * this.kf.v;
        this.kf.t = r.t;
      }

      // ---- गति ----
      let v = null;
      if (num(r.speed) && r.speed >= 0) v = r.speed * 3.6;
      else if (this.prevF && dtS > 0) v = (distM(this.prevF, this.kf) / dtS) * 3.6;
      if (v != null) { this.speeds.push(v); if (this.speeds.length > 3) this.speeds.shift(); }
      this.prevF = { lat: this.kf.lat, lon: this.kf.lon, t: r.t };

      this.last = { lat: r.lat, lon: r.lon, acc, t: r.t };
      this.hist.push({ lat: r.lat, lon: r.lon, acc, t: r.t, weak });
      if (this.hist.length > this.o.historyN) this.hist.shift();
      return { accepted: true, weak };
    }

    /** फ़िल्टर की हुई लोकेशन (Kalman) */
    filtered() {
      return this.kf ? { lat: this.kf.lat, lon: this.kf.lon, sd: Math.sqrt(this.kf.v), t: this.kf.t } : null;
    }

    /** आखिरी 3 गति का मध्यमान (km/h); रीडिंग 3 सेकंड से पुरानी हो तो null */
    speedKmh(now) {
      if (!this.last || now - this.last.t > this.o.speedFreshMs) return null;
      return median(this.speeds);
    }

    /**
     * दुर्घटना की जगह।
     * लौटाता है { lat, lon, acc, t, ageS, fresh, method: 'best'|'avg'|'last'|'weak', n } या null
     */
    crashLocation(now) {
      const good = this.hist.filter((h) => !h.weak);
      const recent = good.filter((h) => h.t >= now - this.o.crashWindowMs && h.t <= now);
      const sp = median(this.speeds);
      const stopped = sp != null && sp < this.o.stillKmh;
      const age = (t) => Math.max(0, (now - t) / 1000);
      if (recent.length) {
        if (stopped && recent.length >= 2) {
          const use = recent.slice(-this.o.stillAvgN);
          let W = 0, lat = 0, lon = 0;
          for (const h of use) { const w = 1 / (h.acc * h.acc); W += w; lat += w * h.lat; lon += w * h.lon; }
          const t = use[use.length - 1].t;
          // सटीकता: इस्तेमाल हुई रीडिंग में फोन की बताई सबसे अच्छी सटीकता (इससे बेहतर का दावा नहीं)
          const acc = Math.min(...use.map((h) => h.acc));
          return { lat: lat / W, lon: lon / W, acc, t, ageS: age(t), fresh: true, method: 'avg', n: use.length };
        }
        let best = recent[0];
        for (const h of recent) if (h.acc < best.acc || (h.acc === best.acc && h.t > best.t)) best = h;
        return { lat: best.lat, lon: best.lon, acc: best.acc, t: best.t, ageS: age(best.t), fresh: true, method: 'best', n: 1 };
      }
      if (good.length) {
        const g = good[good.length - 1];
        return { lat: g.lat, lon: g.lon, acc: g.acc, t: g.t, ageS: age(g.t), fresh: false, method: 'last', n: 1 };
      }
      if (this.hist.length) {
        // केवल कमज़ोर रीडिंग हैं: जगह न देने से बेहतर है कमज़ोर जगह, साफ़ चेतावनी के साथ
        let w = this.hist[0];
        for (const h of this.hist) if (h.acc <= w.acc) w = h;
        return { lat: w.lat, lon: w.lon, acc: w.acc, t: w.t, ageS: age(w.t), fresh: false, method: 'weak', n: 1 };
      }
      return null;
    }

    /** पहरा स्क्रीन के लिए: { acc, quality, ageS, count, rejected } */
    stats(now) {
      const L = this.last;
      return {
        acc: L ? L.acc : null,
        quality: L ? quality(L.acc) : null,
        level: L ? qualityLevel(L.acc) : null,
        ageS: L ? Math.max(0, (now - L.t) / 1000) : null,
        count: this.count,
        rejected: this.rejected,
      };
    }
  }

  return { LocationTracker, DEFAULTS, quality, qualityLevel, distM, median };
});
