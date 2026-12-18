package `in`.tylo.rakshak.core

/*
 * DIGIPIN (src/digipin.js) और लोकेशन-फ़िल्टर (src/location.js) का हूबहू Kotlin अनुवाद।
 * त्रिकोणमिति के लिए StrictMath (fdlibm) इस्तेमाल होता है, जो V8 (JavaScript) जैसा ही नतीजा देता है।
 */
object Digipin {
    private val GRID = arrayOf(
        charArrayOf('F', 'C', '9', '8'),
        charArrayOf('J', '3', '2', '7'),
        charArrayOf('K', '4', '5', '6'),
        charArrayOf('L', 'M', 'P', 'T'),
    )

    fun encode(lat: Double, lon: Double): String? {
        if (lat < 2.5 || lat > 38.5 || lon < 63.5 || lon > 99.5) return null
        var minLat = 2.5; var maxLat = 38.5; var minLon = 63.5; var maxLon = 99.5
        val sb = StringBuilder()
        for (level in 1..10) {
            val latDiv = (maxLat - minLat) / 4
            val lonDiv = (maxLon - minLon) / 4
            var row = 3 - Math.floor((lat - minLat) / latDiv).toInt()
            var col = Math.floor((lon - minLon) / lonDiv).toInt()
            row = Math.max(0, Math.min(row, 3))
            col = Math.max(0, Math.min(col, 3))
            sb.append(GRID[row][col])
            if (level == 3 || level == 6) sb.append('-')
            maxLat = minLat + latDiv * (4 - row)
            minLat = minLat + latDiv * (3 - row)
            minLon = minLon + lonDiv * col
            maxLon = minLon + lonDiv
        }
        return sb.toString()
    }
}

object GeoMath {
    /** location.js का distM (Math.min(1, …) के साथ) */
    fun distM(aLat: Double, aLon: Double, bLat: Double, bLon: Double): Double {
        val R = 6371000.0
        val toR = { x: Double -> (x * Math.PI) / 180 }
        val dLat = toR(bLat - aLat); val dLon = toR(bLon - aLon)
        val s1 = StrictMath.sin(dLat / 2); val s2 = StrictMath.sin(dLon / 2)
        val h = s1 * s1 + StrictMath.cos(toR(aLat)) * StrictMath.cos(toR(bLat)) * s2 * s2
        return 2 * R * StrictMath.asin(Math.min(1.0, Math.sqrt(h)))
    }

    /** roadinfo.js का distM (अस्पताल की दूरी) */
    fun distRoad(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val R = 6371000.0; val toR = Math.PI / 180
        val dLat = (lat2 - lat1) * toR; val dLon = (lon2 - lon1) * toR
        val s1 = StrictMath.sin(dLat / 2); val s2 = StrictMath.sin(dLon / 2)
        val h = s1 * s1 + StrictMath.cos(lat1 * toR) * StrictMath.cos(lat2 * toR) * s2 * s2
        return 2 * R * StrictMath.asin(Math.sqrt(h))
    }

    fun median(arr: List<Double>): Double? {
        if (arr.isEmpty()) return null
        val s = arr.sorted(); val m = s.size shr 1
        return if (s.size % 2 == 1) s[m] else (s[m - 1] + s[m]) / 2
    }

    fun qualityLevel(acc: Double?): String? {
        if (acc == null || acc.isNaN() || acc.isInfinite()) return null
        return if (acc <= 5) "vgood" else if (acc <= 15) "good" else if (acc <= 50) "ok" else "weak"
    }
}

data class Fix(val lat: Double, val lon: Double, val acc: Double?, val speed: Double?, val t: Double)
data class AddResult(val accepted: Boolean, val reason: String? = null, val weak: Boolean? = null, val impliedKmh: Long? = null)
data class Filtered(val lat: Double, val lon: Double, val sd: Double, val t: Double)
data class CrashLoc(val lat: Double, val lon: Double, val acc: Double, val t: Double, val ageS: Double, val fresh: Boolean, val method: String, val n: Int)
data class LocStats(val acc: Double?, val level: String?, val ageS: Double?, val count: Int, val rejected: Int)

/** src/location.js का LocationTracker */
class LocationTracker {
    private data class H(val lat: Double, val lon: Double, val acc: Double, val t: Double, val weak: Boolean)
    private data class KF(var lat: Double, var lon: Double, var v: Double, var t: Double)
    private data class P(val lat: Double, val lon: Double, val t: Double)

    var count = 0; private set
    var rejected = 0; private set
    private val hist = ArrayList<H>()
    private var kf: KF? = null
    private var last: H? = null
    private var prevF: P? = null
    private val speeds = ArrayList<Double>()
    private var rejectRun = 0

    private fun restart() { kf = null; last = null; prevF = null; speeds.clear(); rejectRun = 0 }

    fun add(r: Fix): AddResult {
        if (r.lat.isNaN() || r.lon.isNaN() || r.t.isNaN() || r.lat.isInfinite() || r.lon.isInfinite()) return AddResult(false, "अधूरी रीडिंग")
        val acc = if (r.acc != null && !r.acc.isNaN() && !r.acc.isInfinite() && r.acc > 0) r.acc else 9999.0
        last?.let { L ->
            val dt = (r.t - L.t) / 1000
            if (dt <= 0) return AddResult(false, "दोहराई गई या पुरानी रीडिंग")
            val impliedKmh = (GeoMath.distM(L.lat, L.lon, r.lat, r.lon) / Math.max(dt, 1.0)) * 3.6
            if (impliedKmh > 250) {
                rejectRun++
                if (rejectRun < 3) {
                    rejected++
                    return AddResult(false, "छलांग", impliedKmh = JsMath.round(impliedKmh))
                }
                restart()
            }
        }
        rejectRun = 0
        count++
        val weak = acc > 50
        val dtS = last?.let { (r.t - it.t) / 1000 } ?: 0.0
        val k = kf
        if (k == null) {
            kf = KF(r.lat, r.lon, acc * acc, r.t)
        } else {
            val sp = GeoMath.median(speeds)
            val q = Math.max(3.0, if (sp == null) 0.0 else sp / 3.6)
            k.v += dtS * q * q
            val K = k.v / (k.v + acc * acc)
            k.lat += K * (r.lat - k.lat)
            k.lon += K * (r.lon - k.lon)
            k.v = (1 - K) * k.v
            k.t = r.t
        }
        val f = kf!!
        var v: Double? = null
        if (r.speed != null && !r.speed.isNaN() && !r.speed.isInfinite() && r.speed >= 0) v = r.speed * 3.6
        else prevF?.let { p -> if (dtS > 0) v = (GeoMath.distM(p.lat, p.lon, f.lat, f.lon) / dtS) * 3.6 }
        v?.let { speeds.add(it); if (speeds.size > 3) speeds.removeAt(0) }
        prevF = P(f.lat, f.lon, r.t)
        val h = H(r.lat, r.lon, acc, r.t, weak)
        last = h
        hist.add(h)
        if (hist.size > 60) hist.removeAt(0)
        return AddResult(true, weak = weak)
    }

    fun filtered(): Filtered? = kf?.let { Filtered(it.lat, it.lon, Math.sqrt(it.v), it.t) }

    fun speedKmh(now: Double): Double? {
        val L = last ?: return null
        if (now - L.t > 3000) return null
        return GeoMath.median(speeds)
    }

    fun crashLocation(now: Double): CrashLoc? {
        val good = hist.filter { !it.weak }
        val recent = good.filter { it.t >= now - 10000 && it.t <= now }
        val sp = GeoMath.median(speeds)
        val stopped = sp != null && sp < 3
        val age = { t: Double -> Math.max(0.0, (now - t) / 1000) }
        if (recent.isNotEmpty()) {
            if (stopped && recent.size >= 2) {
                val use = recent.takeLast(5)
                var W = 0.0; var lat = 0.0; var lon = 0.0
                for (h in use) { val w = 1 / (h.acc * h.acc); W += w; lat += w * h.lat; lon += w * h.lon }
                val t = use.last().t
                val acc = use.minOf { it.acc }
                return CrashLoc(lat / W, lon / W, acc, t, age(t), true, "avg", use.size)
            }
            var best = recent[0]
            for (h in recent) if (h.acc < best.acc || (h.acc == best.acc && h.t > best.t)) best = h
            return CrashLoc(best.lat, best.lon, best.acc, best.t, age(best.t), true, "best", 1)
        }
        if (good.isNotEmpty()) {
            val g = good.last()
            return CrashLoc(g.lat, g.lon, g.acc, g.t, age(g.t), false, "last", 1)
        }
        if (hist.isNotEmpty()) {
            var w = hist[0]
            for (h in hist) if (h.acc <= w.acc) w = h
            return CrashLoc(w.lat, w.lon, w.acc, w.t, age(w.t), false, "weak", 1)
        }
        return null
    }

    fun stats(now: Double): LocStats {
        val L = last
        return LocStats(L?.acc, L?.let { GeoMath.qualityLevel(it.acc) }, L?.let { Math.max(0.0, (now - it.t) / 1000) }, count, rejected)
    }
}
