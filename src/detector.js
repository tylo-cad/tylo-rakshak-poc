/*
 * TYLO रक्षक — दुर्घटना-पहचान इंजन (बीटा)
 * एक ही कोड ब्राउज़र ऐप में भी चलता है और Node.js परीक्षण में भी।
 *
 * इनपुट: हर सेंसर-नमूना { t: मिलीसेकंड, ax, ay, az: m/s² (गुरुत्व सहित), speed: km/h या null }
 * आउटपुट: push() हर नमूने पर घटनाओं की सूची लौटाता है:
 *   { type: 'armed' | 'disarmed' | 'candidate' | 'rejected' | 'crash', ... }
 *
 * नियम (सभी अंक शुरुआती हैं, असली यात्रा-डेटा पर ठीक किए जाएँगे):
 *   1. यात्रा-पहरा: 12 सेकंड लगातार 15 km/h से ऊपर = पहरा चालू। 4 मिनट 5 km/h से नीचे = पहरा बंद।
 *   2. बाइक: झटका 6g या ज़्यादा, साथ में (झटके से पहले गिरना या बाद में 65° से ज़्यादा झुकाव),
 *      और साथ में (GPS गति का गिरना या टक्कर के बाद हलचल बंद)।
 *   3. कार: झटका 4g या ज़्यादा, पहले गति 20 km/h से ऊपर, और बाद में गति 30% से नीचे या 5 km/h से कम।
 *   4. गड्ढा या स्पीड-ब्रेकर: झटका आता है पर गति बनी रहती है और फोन नहीं झुकता, इसलिए छोड़ दिया जाता है।
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TyloDetector = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const G = 9.80665;

  const DEFAULTS = {
    armSpeed: 15,            // km/h
    armSeconds: 12,
    disarmSpeed: 5,
    disarmSeconds: 240,
    freefallG: 0.4,          // इससे कम = गिरना
    freefallMinMs: 80,
    freefallWindowMs: 1000,  // झटके से इतने पहले तक का गिरना गिना जाएगा
    impactG: { bike: 6, car: 4 },
    tiltDeg: 65,
    tiltHoldMs: 1500,
    evalMinMs: 2500,         // झटके के बाद कम से कम इतना देखकर ही फैसला
    evalMaxMs: 8000,         // इतने में शर्तें पूरी न हों तो रद्द
    stillStdG: 0.06,
    stillWindowMs: 2000,
    carMinSpeedBefore: 20,
    speedDropRatio: 0.3,
    speedDropAbs: 5,
    countdown: { bike: 15, car: 20, still: 10 },
    maxAlertsPerTrip: 2,
  };

  function mag(s) { return Math.sqrt(s.ax * s.ax + s.ay * s.ay + s.az * s.az) / G; }
  function angleDeg(a, b) {
    const na = Math.hypot(a[0], a[1], a[2]), nb = Math.hypot(b[0], b[1], b[2]);
    if (!na || !nb) return 0;
    let c = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (na * nb);
    c = Math.max(-1, Math.min(1, c));
    return (Math.acos(c) * 180) / Math.PI;
  }

  class CrashDetector {
    constructor(opts = {}) {
      this.o = Object.assign({}, DEFAULTS, opts);
      this.vehicle = opts.vehicle === 'car' ? 'car' : 'bike';
      this.reset();
    }

    reset() {
      this.mode = 'DORMANT';
      this.fastStart = null;   // कब से गति armSpeed से ऊपर
      this.slowStart = null;
      this.speedHist = [];     // {t, v}
      this.magHist = [];       // {t, m}
      this.gSlow = null;       // धीमा LPF: सवारी के समय फोन की दिशा
      this.gFast = null;       // तेज़ LPF: अभी की दिशा
      this.gSlowHist = [];     // {t, g}
      this.ffStart = null;
      this.lastFreefallEnd = -Infinity;
      this.cand = null;
      this.alerts = 0;
      this.lastT = null;
    }

    _speedEvents(t, v, out) {
      if (v == null || Number.isNaN(v)) return;
      this.speedHist.push({ t, v });
      while (this.speedHist.length && this.speedHist[0].t < t - 20000) this.speedHist.shift();
      if (this.mode === 'DORMANT') {
        if (v > this.o.armSpeed) {
          if (this.fastStart == null) this.fastStart = t;
          if (t - this.fastStart >= this.o.armSeconds * 1000) {
            this.mode = 'ARMED'; this.slowStart = null; this.alerts = 0;
            out.push({ type: 'armed', t });
          }
        } else this.fastStart = null;
      } else if (!this.cand) {
        if (v < this.o.disarmSpeed) {
          if (this.slowStart == null) this.slowStart = t;
          if (t - this.slowStart >= this.o.disarmSeconds * 1000) {
            this.mode = 'DORMANT'; this.fastStart = null;
            out.push({ type: 'disarmed', t });
          }
        } else this.slowStart = null;
      }
    }

    _maxSpeed(t0, t1) {
      let m = null;
      for (const s of this.speedHist) if (s.t >= t0 && s.t <= t1) m = m == null ? s.v : Math.max(m, s.v);
      return m;
    }
    _latestSpeedAfter(t0) {
      let r = null;
      for (const s of this.speedHist) if (s.t >= t0) r = s;
      return r;
    }
    _stillness(t) {
      const w = this.magHist.filter((x) => x.t >= t - this.o.stillWindowMs);
      if (w.length < 10) return null;
      const mean = w.reduce((a, x) => a + x.m, 0) / w.length;
      const sd = Math.sqrt(w.reduce((a, x) => a + (x.m - mean) * (x.m - mean), 0) / w.length);
      return { mean, sd, still: sd < this.o.stillStdG && Math.abs(mean - 1) < 0.15 };
    }

    _newCandidate(t, m, out) {
      const ref = this.gSlowHist.length ? this.gSlowHist[0].g : this.gSlow.slice();
      this.cand = {
        t0: t, peak: m, ref,
        freefall: t - this.lastFreefallEnd <= this.o.freefallWindowMs,
        speedBefore: this._maxSpeed(t - 5000, t),
        tiltSince: null, tiltMax: 0, tiltOk: false,
      };
      out.push({ type: 'candidate', t, peak: +m.toFixed(2) });
    }

    push(s) {
      const out = [];
      const t = s.t;
      const m = mag(s);
      const vec = [s.ax, s.ay, s.az];
      this.gSlow = this.gSlow ? this.gSlow.map((g, i) => g + 0.01 * (vec[i] - g)) : vec.slice();
      this.gFast = this.gFast ? this.gFast.map((g, i) => g + 0.15 * (vec[i] - g)) : vec.slice();
      this.gSlowHist.push({ t, g: this.gSlow.slice() });
      while (this.gSlowHist.length && this.gSlowHist[0].t < t - 3000) this.gSlowHist.shift();
      this.magHist.push({ t, m });
      while (this.magHist.length && this.magHist[0].t < t - 10000) this.magHist.shift();

      // गिरना (free-fall)
      if (m < this.o.freefallG) { if (this.ffStart == null) this.ffStart = t; }
      else {
        if (this.ffStart != null && t - this.ffStart >= this.o.freefallMinMs) this.lastFreefallEnd = t;
        this.ffStart = null;
      }

      this._speedEvents(t, s.speed, out);
      this.lastT = t;
      if (this.mode !== 'ARMED') return out;

      const imp = this.o.impactG[this.vehicle];

      // नया संभावित झटका
      if (!this.cand && m >= Math.min(3, imp)) {
        this._newCandidate(t, m, out);
        return out;
      }
      if (!this.cand) return out;

      let c = this.cand;
      if (t - c.t0 < 400) c.peak = Math.max(c.peak, m);
      else if (m >= imp && m > c.peak) {
        // छोटे झटके की जाँच के बीच असली बड़ा झटका आया: उसी से नई जाँच
        this.cand = null;
        this._newCandidate(t, m, out);
        return out;
      }
      const tilt = angleDeg(c.ref, this.gFast);
      c.tiltMax = Math.max(c.tiltMax, tilt);
      if (tilt >= this.o.tiltDeg) {
        if (c.tiltSince == null) c.tiltSince = t;
        if (t - c.tiltSince >= this.o.tiltHoldMs) c.tiltOk = true;
      } else c.tiltSince = null;

      const dt = t - c.t0;
      if (dt < this.o.evalMinMs) return out;

      const st = this._stillness(t);
      const still = !!(st && st.still);
      const after = this._latestSpeedAfter(c.t0 + 1000);
      let speedDrop = null;
      if (c.speedBefore != null && after) {
        speedDrop = after.v <= Math.max(this.o.speedDropAbs, c.speedBefore * this.o.speedDropRatio);
      }

      let ok = false, reason = '';
      if (c.peak < imp) reason = `झटका ${c.peak.toFixed(1)}g, सीमा ${imp}g से कम (गड्ढा या स्पीड-ब्रेकर)`;
      else if (this.vehicle === 'bike') {
        const sig1 = c.freefall || c.tiltOk;
        const sig2 = speedDrop === true || still;
        ok = sig1 && sig2;
        if (!ok) reason = !sig1 ? 'झटका है, पर न गिरना, न झुकाव' : 'झटका और गिरना है, पर गति बनी रही और हलचल जारी';
      } else {
        ok = c.speedBefore != null && c.speedBefore >= this.o.carMinSpeedBefore && speedDrop === true;
        if (!ok) reason = c.speedBefore == null ? 'GPS गति उपलब्ध नहीं' : 'झटका है, पर गति अचानक नहीं गिरी';
      }

      if (ok) {
        const sev = Math.min(100, Math.round(c.peak * 5 + (still ? 30 : 0) + (c.tiltOk ? 15 : 0) + Math.min(20, (c.speedBefore || 0) / 3)));
        const countdown = still ? this.o.countdown.still : this.o.countdown[this.vehicle];
        this.alerts += 1;
        const capped = this.alerts > this.o.maxAlertsPerTrip;
        out.push({
          type: 'crash', t, impactT: c.t0, vehicle: this.vehicle,
          peakG: +c.peak.toFixed(2), freefall: c.freefall, tiltDeg: Math.round(c.tiltMax),
          speedBefore: c.speedBefore, speedAfter: after ? after.v : null, still,
          severity: sev, severityLabel: sev >= 70 ? 'गंभीर' : sev >= 40 ? 'मध्यम' : 'हल्की',
          countdown, capped,
        });
        this.cand = null;
        return out;
      }
      if (dt >= this.o.evalMaxMs) {
        out.push({ type: 'rejected', t, peakG: +c.peak.toFixed(2), reason });
        this.cand = null;
      }
      return out;
    }
  }

  return { CrashDetector, DEFAULTS, magnitudeG: mag };
});
