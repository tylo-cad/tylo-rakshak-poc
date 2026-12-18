package `in`.tylo.rakshak

import android.content.Context
import `in`.tylo.rakshak.core.Facility
import `in`.tylo.rakshak.core.JsMath
import `in`.tylo.rakshak.core.MapplsAddr
import `in`.tylo.rakshak.core.Road
import `in`.tylo.rakshak.core.RoadInfo
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit

/**
 * सड़क, पता, अस्पताल और थाने।
 * OpenStreetMap Nominatim: 1.1 सेकंड में अधिकतम एक अनुरोध, cache, दोहरा अनुरोध नहीं (उपयोग-नीति)। © OpenStreetMap contributors (ODbL)।
 * Mappls: केवल तभी, जब local.properties में MAPPLS_KEY हो (BuildConfig में आता है, कोड में कभी नहीं)। न हो तो केवल OpenStreetMap।
 * यहाँ केवल लोकेशन (अक्षांश, देशांतर) जाती है; नाम, नंबर या चिकित्सा जानकारी कभी नहीं।
 */
object Lookup {
    const val UA = "TYLO-Rakshak-Android/0.6 (+https://github.com/tylo-cad/tylo-rakshak-poc)"
    private const val NOMINATIM = "https://nominatim.openstreetmap.org/reverse"
    private const val OVERPASS = "https://overpass-api.de/api/interpreter"
    private const val MAPPLS = "https://search.mappls.com/search/address/rev-geocode"

    data class Look(val road: RoadInfo?, val addr: String, val mappls: MapplsAddr?)
    data class Places(val hosp: List<Facility>, val police: List<Facility>)

    private val ex = Executors.newFixedThreadPool(2)
    private val nomLock = Any()
    private var lastNom = 0L
    private val roads = ConcurrentHashMap<String, Future<Look?>>()
    private val places = ConcurrentHashMap<String, Future<Places?>>()

    private fun cell(lat: Double, lon: Double, step: Double) = "${Math.round(lat / step)},${Math.round(lon / step)}"

    fun hasMappls() = BuildConfig.MAPPLS_KEY.isNotBlank()

    fun prefetch(c: Context, lat: Double, lon: Double, lang: String) {
        roadAsync(c.applicationContext, lat, lon, lang)
        placesAsync(c.applicationContext, lat, lon, lang)
    }

    private fun roadAsync(c: Context, lat: Double, lon: Double, lang: String): Future<Look?> {
        val key = cell(lat, lon, 0.001) + ":" + lang
        return roads.computeIfAbsent(key) { ex.submit<Look?> { fetchRoad(c, lat, lon, lang) } }
    }

    /** केवल सड़क पहले से पूछ लेना (जैसे अंग्रेज़ी पैराग्राफ के लिए अंग्रेज़ी में) */
    fun prefetchRoad(c: Context, lat: Double, lon: Double, lang: String) { roadAsync(c.applicationContext, lat, lon, lang) }

    private fun placesAsync(c: Context, lat: Double, lon: Double, lang: String): Future<Places?> {
        val key = cell(lat, lon, 0.005) + ":" + lang
        return places.computeIfAbsent(key) { ex.submit<Places?> { fetchPlaces(lat, lon, lang) } }
    }

    /** सड़क और पता; waitMs तक इंतज़ार, फिर जो है (या null) */
    fun road(c: Context, lat: Double, lon: Double, lang: String, waitMs: Long): Look? =
        runCatching { roadAsync(c.applicationContext, lat, lon, lang).get(waitMs, TimeUnit.MILLISECONDS) }.getOrNull()

    fun places(c: Context, lat: Double, lon: Double, lang: String, waitMs: Long): Places? =
        runCatching { placesAsync(c.applicationContext, lat, lon, lang).get(waitMs, TimeUnit.MILLISECONDS) }.getOrNull()

    private fun fetchRoad(c: Context, lat: Double, lon: Double, lang: String): Look? {
        val osm = nominatim(lat, lon, lang)
        val mp = if (hasMappls()) mappls(lat, lon, lang) else null
        if (osm == null && mp == null) {
            // गलती हो तो अगली बार दोबारा कोशिश हो सके
            roads.remove(cell(lat, lon, 0.001) + ":" + lang)
            return null
        }
        return Look(Road.merge(osm, mp), Road.addressLine(mp, Lang.i18n(c), lang), mp)
    }

    private fun nominatim(lat: Double, lon: Double, lang: String): RoadInfo? {
        val body = synchronized(nomLock) {
            val wait = lastNom + 1100 - System.currentTimeMillis()
            if (wait > 0) Thread.sleep(wait)
            lastNom = System.currentTimeMillis()
            http("$NOMINATIM?format=jsonv2&lat=${JsMath.toFixedStr(lat, 6)}&lon=${JsMath.toFixedStr(lon, 6)}&zoom=17&addressdetails=1&extratags=1&namedetails=1&accept-language=${enc(lang)}", null, 8000)
        } ?: return null
        return runCatching { Road.parseNominatim(JSONObject(body)) }.getOrNull()
    }

    private fun mappls(lat: Double, lon: Double, lang: String): MapplsAddr? {
        val url = "$MAPPLS?lat=${JsMath.toFixedStr(lat, 6)}&lng=${JsMath.toFixedStr(lon, 6)}&region=IND" + (if (lang == "hi") "&lang=hi" else "") +
            "&access_token=" + enc(BuildConfig.MAPPLS_KEY.trim())
        val body = http(url, null, 8000) ?: return null
        return runCatching { Road.parseMappls(JSONObject(body)) }.getOrNull()
    }

    private fun fetchPlaces(lat: Double, lon: Double, lang: String): Places? {
        val body = http(OVERPASS, "data=" + enc(Road.overpassQuery(lat, lon, 5000)), 9000) ?: run {
            places.remove(cell(lat, lon, 0.005) + ":" + lang); return null
        }
        val j = runCatching { JSONObject(body) }.getOrNull() ?: return null
        return Places(Road.parseHospitals(j, lat, lon, lang, 3), Road.parsePolice(j, lat, lon, lang, 2))
    }

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    private fun http(url: String, post: String?, timeoutMs: Int): String? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = timeoutMs; readTimeout = timeoutMs
                setRequestProperty("User-Agent", UA)
                setRequestProperty("Accept", "application/json")
                if (post != null) {
                    requestMethod = "POST"; doOutput = true
                    setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                    outputStream.use { it.write(post.toByteArray(Charsets.UTF_8)) }
                }
            }
            if (conn.responseCode !in 200..299) null else conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }
}
