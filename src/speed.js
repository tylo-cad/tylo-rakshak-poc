/*
 * TYLO रक्षक: तेज़ गति की चेतावनी (पहचान-इंजन से अलग; src/detector.js के नियम इससे नहीं बदलते)।
 * नियम: गति सीमा से ऊपर लगातार 10 सेकंड रहे, तो एक चेतावनी; उसके बाद 2 मिनट तक दोबारा नहीं।
 * सीमाएँ (बदली जा सकती हैं): बाइक 60 km/h, कार 80 km/h, राष्ट्रीय राजमार्ग पर कार 100 km/h।
 * रात 10 से सुबह 6 बजे के बीच यात्रा शुरू हो, तो एक बार सलाह।
 * Android ऐप का core/Speed.kt इसी का हूबहू अनुवाद है। ब्राउज़र और Node.js, दोनों में चलता है।
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TyloSpeed = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULTS = { on: true, bike: 60, car: 80, carNh: 100 };
  const MIN = 20, MAX = 150;
  const OVER_MS = 10000, QUIET_MS = 120000;

  const clampLim = (v, d) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n >= MIN && n <= MAX ? n : d;
  };
  /** सेटिंग को साफ़ करना: गलत या खाली मान पर पहले से तय सीमा */
  function normalize(cfg) {
    const c = cfg || {};
    return {
      on: c.on !== false,
      bike: clampLim(c.bike, DEFAULTS.bike),
      car: clampLim(c.car, DEFAULTS.car),
      carNh: clampLim(c.carNh, DEFAULTS.carNh),
    };
  }
  const validLimit = (v) => { const n = Number(v); return Number.isFinite(n) && Math.round(n) === n && n >= MIN && n <= MAX; };

  /** वाहन और सड़क के वर्ग से सीमा: कार राष्ट्रीय राजमार्ग (nh) पर carNh, बाकी car; बाइक हर जगह bike */
  function limitFor(cfg, vehicle, roadCls) {
    const c = normalize(cfg);
    if (vehicle === 'car') return roadCls === 'nh' ? c.carNh : c.car;
    return c.bike;
  }

  /** रात: 22:00 से 05:59 तक */
  function isNight(hour) { return hour >= 22 || hour < 6; }

  class SpeedWarner {
    constructor() { this.reset(); }
    reset() { this.overSince = null; this.lastWarn = null; }
    /**
     * हर गति-रीडिंग पर (tMs: समय, kmh: गति या null, limit: सीमा)।
     * चेतावनी देनी हो तो गति (पूरे अंक में) लौटाता है, नहीं तो null।
     */
    push(tMs, kmh, limit) {
      if (kmh == null || !(kmh > limit)) { this.overSince = null; return null; }
      if (this.overSince == null) this.overSince = tMs;
      if (tMs - this.overSince < OVER_MS) return null;
      if (this.lastWarn != null && tMs - this.lastWarn < QUIET_MS) return null;
      this.lastWarn = tMs;
      return Math.round(kmh);
    }
  }

  return { DEFAULTS, MIN, MAX, OVER_MS, QUIET_MS, normalize, validLimit, limitFor, isNight, SpeedWarner };
});
