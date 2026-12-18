package `in`.tylo.rakshak.core

/**
 * तेज़ गति की चेतावनी: src/speed.js का हूबहू Kotlin अनुवाद (SpeedTest उन्हीं मामलों पर जाँचता है जो tools/test_speed.js में हैं)।
 * गति सीमा से ऊपर लगातार 10 सेकंड रहे, तो एक चेतावनी; उसके बाद 2 मिनट तक दोबारा नहीं।
 * सीमाएँ: बाइक 60, कार 80, राष्ट्रीय राजमार्ग पर कार 100 km/h (बदली जा सकती हैं)। पहचान-इंजन के नियम इससे नहीं बदलते।
 */
data class SpeedCfg(val on: Boolean = true, val bike: Int = 60, val car: Int = 80, val carNh: Int = 100)

object Speed {
    const val MIN = 20
    const val MAX = 150
    const val OVER_MS = 10_000.0
    const val QUIET_MS = 120_000.0
    val DEFAULTS = SpeedCfg()

    private fun clampLim(v: Any?, d: Int): Int {
        val n = when (v) {
            is Number -> v.toDouble()
            is String -> v.trim().toDoubleOrNull()
            else -> null
        } ?: return d
        if (n.isNaN() || n.isInfinite()) return d
        val r = Math.round(n).toInt()
        return if (r in MIN..MAX) r else d
    }

    /** सेटिंग को साफ़ करना: गलत या खाली मान पर पहले से तय सीमा (speed.js का normalize) */
    fun normalize(on: Any?, bike: Any?, car: Any?, carNh: Any?) = SpeedCfg(
        on = on != false,
        bike = clampLim(bike, DEFAULTS.bike),
        car = clampLim(car, DEFAULTS.car),
        carNh = clampLim(carNh, DEFAULTS.carNh),
    )

    fun limitFor(cfg: SpeedCfg?, vehicle: String, roadCls: String?): Int {
        val c = cfg ?: DEFAULTS
        if (vehicle == "car") return if (roadCls == "nh") c.carNh else c.car
        return c.bike
    }

    /** रात: 22:00 से 05:59 तक */
    fun isNight(hour: Int) = hour >= 22 || hour < 6
}

class SpeedWarner {
    var overSince: Double? = null
    var lastWarn: Double? = null

    fun reset() { overSince = null; lastWarn = null }

    /** चेतावनी देनी हो तो गति (पूरे अंक में) लौटाता है, नहीं तो null */
    fun push(tMs: Double, kmh: Double?, limit: Int): Long? {
        if (kmh == null || !(kmh > limit)) { overSince = null; return null }
        val since = overSince ?: tMs.also { overSince = it }
        if (tMs - since < Speed.OVER_MS) return null
        val lw = lastWarn
        if (lw != null && tMs - lw < Speed.QUIET_MS) return null
        lastWarn = tMs
        return JsMath.round(kmh)
    }
}
