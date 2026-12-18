package `in`.tylo.rakshak.core

/*
 * TYLO रक्षक — दुर्घटना-पहचान इंजन: src/detector.js का हूबहू Kotlin अनुवाद।
 *
 * नियम यहाँ नहीं बदलते। detector.js बदले, तो यह फ़ाइल भी उसी तरह बदलें, और
 * DetectorParityTest (data/traces के वही 11 नमूने) चलाकर देखें कि नतीजे JS से अंक-दर-अंक मिलते हैं।
 * JS के हिसाब (toFixed, Math.round, Math.hypot) भी हूबहू रखे गए हैं, ताकि सीमा के पास भी नतीजा न बदले।
 *
 * इनपुट: हर सेंसर-नमूना t (मिलीसेकंड), ax, ay, az (m/s², गुरुत्व सहित), speed (km/h या null)
 * आउटपुट: push() हर नमूने पर घटनाओं की सूची: armed, disarmed, candidate, rejected, crash
 */

data class Sample(val t: Double, val ax: Double, val ay: Double, val az: Double, val speed: Double?)

sealed class DetEvent {
    abstract val t: Double
    data class Armed(override val t: Double) : DetEvent()
    data class Disarmed(override val t: Double) : DetEvent()
    data class Candidate(override val t: Double, val peak: Double) : DetEvent()
    data class Rejected(override val t: Double, val peakG: Double, val reason: String) : DetEvent()
    data class Crash(
        override val t: Double,
        val impactT: Double,
        val vehicle: String,
        val peakG: Double,
        val freefall: Boolean,
        val tiltDeg: Long,
        val speedBefore: Double?,
        val speedAfter: Double?,
        val still: Boolean,
        val severity: Long,
        val severityLabel: String,
        val countdown: Int,
        val capped: Boolean,
    ) : DetEvent()
}

/** detector.js के DEFAULTS (बदलना मना) */
object DetectorDefaults {
    const val ARM_SPEED = 15.0
    const val ARM_SECONDS = 12.0
    const val DISARM_SPEED = 5.0
    const val DISARM_SECONDS = 240.0
    const val FREEFALL_G = 0.4
    const val FREEFALL_MIN_MS = 80.0
    const val FREEFALL_WINDOW_MS = 1000.0
    const val IMPACT_G_BIKE = 6.0
    const val IMPACT_G_CAR = 4.0
    const val TILT_DEG = 65.0
    const val TILT_HOLD_MS = 1500.0
    const val EVAL_MIN_MS = 2500.0
    const val EVAL_MAX_MS = 8000.0
    const val STILL_STD_G = 0.06
    const val STILL_WINDOW_MS = 2000.0
    const val CAR_MIN_SPEED_BEFORE = 20.0
    const val SPEED_DROP_RATIO = 0.3
    const val SPEED_DROP_ABS = 5.0
    const val COUNTDOWN_BIKE = 15
    const val COUNTDOWN_CAR = 20
    const val COUNTDOWN_STILL = 10
    const val MAX_ALERTS_PER_TRIP = 2
}

object JsMath {
    /** JS का Number.prototype.toFixed: सटीक दशमलव मान पर, बराबरी में बड़ा अंक */
    fun toFixed(x: Double, digits: Int): Double =
        java.math.BigDecimal(x).setScale(digits, java.math.RoundingMode.HALF_UP).toDouble()

    fun toFixedStr(x: Double, digits: Int): String =
        java.math.BigDecimal(x).setScale(digits, java.math.RoundingMode.HALF_UP).toPlainString()

    /** JS का Math.round: .5 हो तो ऊपर (+∞ की ओर) */
    fun round(x: Double): Long = Math.floor(x + 0.5).toLong()

    /** V8 का Math.hypot (Kahan जोड़ के साथ), ताकि झुकाव का कोण JS जैसा ही आए */
    fun hypot(vararg v: Double): Double {
        var max = 0.0
        for (x in v) { val a = Math.abs(x); if (a.isNaN()) return Double.NaN; if (a > max) max = a }
        if (max == 0.0) return 0.0
        if (max == Double.POSITIVE_INFINITY) return max
        var sum = 0.0
        var comp = 0.0
        for (x in v) {
            val n = Math.abs(x) / max
            val summand = n * n - comp
            val prelim = sum + summand
            comp = (prelim - sum) - summand
            sum = prelim
        }
        return Math.sqrt(sum) * max
    }
}

class CrashDetector(vehicle: String?) {
    val vehicle: String = if (vehicle == "car") "car" else "bike"

    private data class TV(val t: Double, val v: Double)
    private data class TG(val t: Double, val g: DoubleArray)
    private class Cand(
        val t0: Double, var peak: Double, val ref: DoubleArray, val freefall: Boolean, val speedBefore: Double?,
        var tiltSince: Double? = null, var tiltMax: Double = 0.0, var tiltOk: Boolean = false,
    )

    var mode = "DORMANT"; private set
    private var fastStart: Double? = null
    private var slowStart: Double? = null
    private val speedHist = ArrayDeque<TV>()
    private val magHist = ArrayDeque<TV>()
    private var gSlow: DoubleArray? = null
    private var gFast: DoubleArray? = null
    private val gSlowHist = ArrayDeque<TG>()
    private var ffStart: Double? = null
    private var lastFreefallEnd = Double.NEGATIVE_INFINITY
    private var cand: Cand? = null
    private var alerts = 0
    var lastT: Double? = null; private set

    /** अभी कोई संभावित झटका जाँच में है? (आवाज़-जाँच शुरू करने के लिए) */
    val evaluating: Boolean get() = cand != null

    fun reset() {
        mode = "DORMANT"; fastStart = null; slowStart = null
        speedHist.clear(); magHist.clear(); gSlow = null; gFast = null; gSlowHist.clear()
        ffStart = null; lastFreefallEnd = Double.NEGATIVE_INFINITY; cand = null; alerts = 0; lastT = null
    }

    private fun speedEvents(t: Double, v: Double?, out: MutableList<DetEvent>) {
        if (v == null || v.isNaN()) return
        speedHist.addLast(TV(t, v))
        while (speedHist.isNotEmpty() && speedHist.first().t < t - 20000) speedHist.removeFirst()
        if (mode == "DORMANT") {
            if (v > DetectorDefaults.ARM_SPEED) {
                if (fastStart == null) fastStart = t
                if (t - fastStart!! >= DetectorDefaults.ARM_SECONDS * 1000) {
                    mode = "ARMED"; slowStart = null; alerts = 0
                    out.add(DetEvent.Armed(t))
                }
            } else fastStart = null
        } else if (cand == null) {
            if (v < DetectorDefaults.DISARM_SPEED) {
                if (slowStart == null) slowStart = t
                if (t - slowStart!! >= DetectorDefaults.DISARM_SECONDS * 1000) {
                    mode = "DORMANT"; fastStart = null
                    out.add(DetEvent.Disarmed(t))
                }
            } else slowStart = null
        }
    }

    private fun maxSpeed(t0: Double, t1: Double): Double? {
        var m: Double? = null
        for (s in speedHist) if (s.t >= t0 && s.t <= t1) m = if (m == null) s.v else Math.max(m, s.v)
        return m
    }

    private fun latestSpeedAfter(t0: Double): TV? {
        var r: TV? = null
        for (s in speedHist) if (s.t >= t0) r = s
        return r
    }

    private fun stillness(t: Double): Boolean? {
        val w = magHist.filter { it.t >= t - DetectorDefaults.STILL_WINDOW_MS }
        if (w.size < 10) return null
        var sum = 0.0
        for (x in w) sum += x.v
        val mean = sum / w.size
        var sq = 0.0
        for (x in w) sq += (x.v - mean) * (x.v - mean)
        val sd = Math.sqrt(sq / w.size)
        return sd < DetectorDefaults.STILL_STD_G && Math.abs(mean - 1) < 0.15
    }

    private fun newCandidate(t: Double, m: Double, out: MutableList<DetEvent>) {
        val ref = if (gSlowHist.isNotEmpty()) gSlowHist.first().g else gSlow!!.copyOf()
        cand = Cand(
            t0 = t, peak = m, ref = ref,
            freefall = t - lastFreefallEnd <= DetectorDefaults.FREEFALL_WINDOW_MS,
            speedBefore = maxSpeed(t - 5000, t),
        )
        out.add(DetEvent.Candidate(t, JsMath.toFixed(m, 2)))
    }

    fun push(s: Sample): List<DetEvent> {
        val out = mutableListOf<DetEvent>()
        val t = s.t
        val m = magnitudeG(s)
        val vec = doubleArrayOf(s.ax, s.ay, s.az)
        gSlow = gSlow?.let { g -> DoubleArray(3) { i -> g[i] + 0.01 * (vec[i] - g[i]) } } ?: vec.copyOf()
        gFast = gFast?.let { g -> DoubleArray(3) { i -> g[i] + 0.15 * (vec[i] - g[i]) } } ?: vec.copyOf()
        gSlowHist.addLast(TG(t, gSlow!!.copyOf()))
        while (gSlowHist.isNotEmpty() && gSlowHist.first().t < t - 3000) gSlowHist.removeFirst()
        magHist.addLast(TV(t, m))
        while (magHist.isNotEmpty() && magHist.first().t < t - 10000) magHist.removeFirst()

        // गिरना (free-fall)
        if (m < DetectorDefaults.FREEFALL_G) {
            if (ffStart == null) ffStart = t
        } else {
            if (ffStart != null && t - ffStart!! >= DetectorDefaults.FREEFALL_MIN_MS) lastFreefallEnd = t
            ffStart = null
        }

        speedEvents(t, s.speed, out)
        lastT = t
        if (mode != "ARMED") return out

        val imp = if (vehicle == "car") DetectorDefaults.IMPACT_G_CAR else DetectorDefaults.IMPACT_G_BIKE

        // नया संभावित झटका
        if (cand == null && m >= Math.min(3.0, imp)) {
            newCandidate(t, m, out)
            return out
        }
        val c = cand ?: return out

        if (t - c.t0 < 400) c.peak = Math.max(c.peak, m)
        else if (m >= imp && m > c.peak) {
            // छोटे झटके की जाँच के बीच असली बड़ा झटका आया: उसी से नई जाँच
            cand = null
            newCandidate(t, m, out)
            return out
        }
        val tilt = angleDeg(c.ref, gFast!!)
        c.tiltMax = Math.max(c.tiltMax, tilt)
        if (tilt >= DetectorDefaults.TILT_DEG) {
            if (c.tiltSince == null) c.tiltSince = t
            if (t - c.tiltSince!! >= DetectorDefaults.TILT_HOLD_MS) c.tiltOk = true
        } else c.tiltSince = null

        val dt = t - c.t0
        if (dt < DetectorDefaults.EVAL_MIN_MS) return out

        val still = stillness(t) == true
        val after = latestSpeedAfter(c.t0 + 1000)
        var speedDrop: Boolean? = null
        if (c.speedBefore != null && after != null) {
            speedDrop = after.v <= Math.max(DetectorDefaults.SPEED_DROP_ABS, c.speedBefore * DetectorDefaults.SPEED_DROP_RATIO)
        }

        var ok = false
        var reason = ""
        if (c.peak < imp) {
            reason = "झटका ${JsMath.toFixedStr(c.peak, 1)}g, सीमा ${fmtNum(imp)}g से कम (गड्ढा या स्पीड-ब्रेकर)"
        } else if (vehicle == "bike") {
            val sig1 = c.freefall || c.tiltOk
            val sig2 = speedDrop == true || still
            ok = sig1 && sig2
            if (!ok) reason = if (!sig1) "झटका है, पर न गिरना, न झुकाव" else "झटका और गिरना है, पर गति बनी रही और हलचल जारी"
        } else {
            ok = c.speedBefore != null && c.speedBefore >= DetectorDefaults.CAR_MIN_SPEED_BEFORE && speedDrop == true
            if (!ok) reason = if (c.speedBefore == null) "GPS गति उपलब्ध नहीं" else "झटका है, पर गति अचानक नहीं गिरी"
        }

        if (ok) {
            val sev = Math.min(100L, JsMath.round(c.peak * 5 + (if (still) 30 else 0) + (if (c.tiltOk) 15 else 0) + Math.min(20.0, (c.speedBefore ?: 0.0) / 3)))
            val countdown = if (still) DetectorDefaults.COUNTDOWN_STILL else if (vehicle == "car") DetectorDefaults.COUNTDOWN_CAR else DetectorDefaults.COUNTDOWN_BIKE
            alerts += 1
            val capped = alerts > DetectorDefaults.MAX_ALERTS_PER_TRIP
            out.add(
                DetEvent.Crash(
                    t = t, impactT = c.t0, vehicle = vehicle,
                    peakG = JsMath.toFixed(c.peak, 2), freefall = c.freefall, tiltDeg = JsMath.round(c.tiltMax),
                    speedBefore = c.speedBefore, speedAfter = after?.v, still = still,
                    severity = sev, severityLabel = if (sev >= 70) "गंभीर" else if (sev >= 40) "मध्यम" else "हल्की",
                    countdown = countdown, capped = capped,
                )
            )
            cand = null
            return out
        }
        if (dt >= DetectorDefaults.EVAL_MAX_MS) {
            out.add(DetEvent.Rejected(t, JsMath.toFixed(c.peak, 2), reason))
            cand = null
        }
        return out
    }

    companion object {
        const val G = 9.80665

        fun magnitudeG(s: Sample): Double = Math.sqrt(s.ax * s.ax + s.ay * s.ay + s.az * s.az) / G

        fun angleDeg(a: DoubleArray, b: DoubleArray): Double {
            val na = JsMath.hypot(a[0], a[1], a[2])
            val nb = JsMath.hypot(b[0], b[1], b[2])
            if (na == 0.0 || nb == 0.0 || na.isNaN() || nb.isNaN()) return 0.0
            var c = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (na * nb)
            c = Math.max(-1.0, Math.min(1.0, c))
            return (StrictMath.acos(c) * 180) / Math.PI
        }

        /** JS में `${6}` = "6", `${4.5}` = "4.5" */
        fun fmtNum(x: Double): String = if (x == Math.floor(x) && !x.isInfinite()) x.toLong().toString() else x.toString()
    }
}
