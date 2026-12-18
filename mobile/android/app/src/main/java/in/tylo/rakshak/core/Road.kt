package `in`.tylo.rakshak.core

import org.json.JSONObject

/*
 * सड़क की पहचान: src/roadinfo.js (OpenStreetMap Nominatim, Overpass) का Kotlin अनुवाद,
 * और Mappls (MapmyIndia) के reverse geocode से गली, इलाका, पिनकोड और पास का लैंडमार्क।
 * मानचित्र डेटा © OpenStreetMap contributors (ODbL)।
 * दोनों स्रोत मिलाने का नियम: NH या SH का फ़ैसला उसी स्रोत से, जिसके पास पक्की ref हो।
 * OpenStreetMap की ref (namedetails/extratags) पक्की मानी जाती है; Mappls केवल सड़क का नाम देता है,
 * इसलिए उसके नाम में साफ़ लिखा "NH 35" या "National Highway 35" तभी इस्तेमाल होता है जब OSM में ref न हो।
 */
data class RoadInfo(
    val road: String,
    val refs: List<String>,
    val ref: String,
    val area: String,
    val city: String,
    val district: String,
    val state: String,
    val type: String,
    val names: List<String>,
    val refSource: String = "osm",
) {
    val cls: String get() = Road.classify(this)
    val place: String get() = Road.placeLine(this)
    val short: String get() = Road.shortLine(this)
}

data class Facility(val name: String, val lat: Double, val lon: Double, val dist: Double, val phone: String, val emergency: Boolean)

data class MapplsAddr(
    val street: String, val subSubLocality: String, val subLocality: String, val locality: String, val village: String,
    val city: String, val district: String, val state: String, val pincode: String, val poi: String, val poiDist: String,
    val formatted: String,
)

object Road {
    private val REF = Regex("^(NH|SH|NE|MDR|ODR)\\s*[-.]?\\s*(\\d+[A-Z]?)$", RegexOption.IGNORE_CASE)
    private val EXPRESSWAY = Regex("expressway|express\\s*way|एक्सप्रेस\\s*-?\\s*वे|এক্সপ্রেসওয়ে|எக்ஸ்பிரஸ்|द्रुतगती", RegexOption.IGNORE_CASE)
    private val TRUNK = Regex("^(trunk|motorway)(_link)?$")

    fun normRef(r: String?): String {
        val s = (r ?: "").trim()
        val m = REF.find(s) ?: return s
        return m.groupValues[1].uppercase() + " " + m.groupValues[2].uppercase()
    }

    fun splitRefs(r: String?): List<String> = (r ?: "").split(';', ',').map { normRef(it) }.filter { it.isNotEmpty() }

    private fun JSONObject?.s(k: String): String {
        if (this == null || !has(k) || isNull(k)) return ""
        val v = opt(k)
        return if (v is String) v else ""
    }

    /** Nominatim reverse (format=jsonv2) से ज़रूरी बातें; कुछ न मिले तो null */
    fun parseNominatim(j: JSONObject?): RoadInfo? {
        if (j == null || j.has("error")) return null
        val a = j.optJSONObject("address")
        val nd = j.optJSONObject("namedetails")
        val ex = j.optJSONObject("extratags")
        val isRoad = j.s("category") == "highway" || j.s("class") == "highway"
        val type = if (isRoad) j.s("type") else ""
        val road = a.s("road").ifEmpty { if (isRoad) j.s("name") else "" }
        val refs = splitRefs(nd.s("ref").ifEmpty { ex.s("ref") })
        val area = listOf("neighbourhood", "suburb", "quarter", "hamlet", "village").map { a.s(it) }.firstOrNull { it.isNotEmpty() } ?: ""
        val city = listOf("city", "town", "municipality", "village").map { a.s(it) }.firstOrNull { it.isNotEmpty() } ?: ""
        val district = a.s("state_district").ifEmpty { a.s("county") }
        val names = mutableListOf(road, j.s("name"), j.s("display_name"))
        nd?.keys()?.forEach { k -> names.add(nd.s(k)) }
        if (road.isEmpty() && refs.isEmpty() && city.isEmpty() && district.isEmpty()) return null
        return RoadInfo(road, refs, refs.firstOrNull() ?: "", if (area == city) "" else area, city, district, a.s("state"), type, names.filter { it.isNotEmpty() })
    }

    /** 'expressway' | 'nh' | 'sh' | 'normal' | 'unknown' (roadinfo.js जैसा) */
    fun classify(info: RoadInfo?): String {
        if (info == null) return "unknown"
        if (info.names.any { EXPRESSWAY.containsMatchIn(it) } || info.refs.any { it.startsWith("NE ") }) return "expressway"
        if (info.refs.any { it.startsWith("NH ") } || TRUNK.matches(info.type)) return "nh"
        if (info.refs.any { it.startsWith("SH ") }) return "sh"
        if (info.road.isNotEmpty() || info.type.isNotEmpty()) return "normal"
        return "unknown"
    }

    fun placeLine(info: RoadInfo?): String {
        if (info == null) return ""
        val parts = mutableListOf<String>()
        fun add(x0: String?) {
            val x = (x0 ?: "").trim()
            if (x.isNotEmpty() && parts.none { it.lowercase() == x.lowercase() }) parts.add(x)
        }
        if (info.ref.isNotEmpty()) add(info.ref)
        if (info.road.isNotEmpty() && normRef(info.road) != info.ref) add(info.road)
        add(info.area); add(info.city); add(info.district)
        return parts.joinToString(", ")
    }

    fun shortLine(info: RoadInfo?): String {
        if (info == null) return ""
        val first = info.ref.ifEmpty { info.road }
        val where = info.city.ifEmpty { info.district }
        return listOf(first, where).filter { it.isNotEmpty() }.joinToString(", ")
    }

    // ---------- अस्पताल और थाने (Overpass) ----------
    private fun f5(x: Double) = JsMath.toFixedStr(x, 5)

    /** 5 किमी के अंदर अस्पताल (roadinfo.js वाला ही नियम) और थाने (amenity=police) */
    fun overpassQuery(lat: Double, lon: Double, radiusM: Int = 5000): String {
        val p = "${f5(lat)},${f5(lon)}"
        return "[out:json][timeout:8];(nwr(around:$radiusM,$p)[\"amenity\"=\"hospital\"];nwr(around:$radiusM,$p)[\"healthcare\"=\"hospital\"][\"emergency\"=\"yes\"];nwr(around:$radiusM,$p)[\"amenity\"=\"police\"];);out center tags 60;"
    }

    private fun parseList(j: JSONObject?, lat: Double, lon: Double, lang: String?, n: Int, keep: (JSONObject) -> Boolean): List<Facility> {
        val els = j?.optJSONArray("elements") ?: return emptyList()
        val seen = HashSet<String>()
        val list = mutableListOf<Facility>()
        for (i in 0 until els.length()) {
            val e = els.optJSONObject(i) ?: continue
            val c = e.optJSONObject("center")
            val la = if (e.has("lat") && !e.isNull("lat")) e.getDouble("lat") else if (c != null && c.has("lat")) c.getDouble("lat") else null
            val lo = if (e.has("lon") && !e.isNull("lon")) e.getDouble("lon") else if (c != null && c.has("lon")) c.getDouble("lon") else null
            if (la == null || lo == null) continue
            val tg = e.optJSONObject("tags") ?: JSONObject()
            if (!keep(tg)) continue
            val name = (if (!lang.isNullOrEmpty()) tg.s("name:$lang") else "").ifEmpty { tg.s("name") }.ifEmpty { tg.s("name:en") }
            val key = name + "|" + JsMath.toFixedStr(la, 3) + "|" + JsMath.toFixedStr(lo, 3)
            if (!seen.add(key)) continue
            val phone = tg.s("phone").ifEmpty { tg.s("contact:phone") }.ifEmpty { tg.s("contact:mobile") }.split(';', ',')[0].trim()
            list.add(Facility(name, la, lo, GeoMath.distRoad(lat, lon, la, lo), phone, tg.s("emergency") == "yes"))
        }
        return list.sortedWith(compareBy<Facility> { it.dist }.thenByDescending { it.emergency }).take(n)
    }

    private fun isPolice(t: JSONObject) = t.s("amenity") == "police"

    /** roadinfo.js का parseHospitals (थाने हटाकर) */
    fun parseHospitals(j: JSONObject?, lat: Double, lon: Double, lang: String?, n: Int = 3) = parseList(j, lat, lon, lang, n) { !isPolice(it) }

    fun parsePolice(j: JSONObject?, lat: Double, lon: Double, lang: String?, n: Int = 2) = parseList(j, lat, lon, lang, n) { isPolice(it) }

    fun telHref(phone: String?): String {
        val s = (phone ?: "").replace(Regex("[^\\d+]"), "")
        return if (s.length >= 6) "tel:$s" else ""
    }

    // ---------- Mappls ----------
    /** Mappls rev-geocode (https://search.mappls.com/search/address/rev-geocode) का पहला नतीजा */
    fun parseMappls(j: JSONObject?): MapplsAddr? {
        if (j == null) return null
        if (j.has("responseCode") && j.optInt("responseCode", 200) != 200) return null
        val r = j.optJSONArray("results")?.optJSONObject(0) ?: return null
        fun g(k: String) = r.opt(k)?.let { if (it == JSONObject.NULL) "" else it.toString().trim() } ?: ""
        val a = MapplsAddr(
            g("street"), g("subSubLocality"), g("subLocality"), g("locality"), g("village"), g("city"), g("district"),
            g("state"), g("pincode"), g("poi"), g("poi_dist"), g("formatted_address"),
        )
        if (listOf(a.street, a.locality, a.village, a.city, a.district, a.pincode).all { it.isEmpty() }) return null
        return a
    }

    private val UNNAMED = Regex("^(unnamed( road)?|अनाम सड़क|बिना नाम की सड़क)$", RegexOption.IGNORE_CASE)
    private val NH_TXT = Regex("\\b(?:NH|National\\s+Highway)\\s*[-.]?\\s*(\\d+[A-Z]?)\\b", RegexOption.IGNORE_CASE)
    private val SH_TXT = Regex("\\b(?:SH|State\\s+Highway)\\s*[-.]?\\s*(\\d+[A-Z]?)\\b", RegexOption.IGNORE_CASE)

    fun namedStreet(a: MapplsAddr): String = if (UNNAMED.matches(a.street)) "" else a.street

    /** Mappls के सड़क-नाम में साफ़ लिखा NH/SH नंबर */
    fun mapplsRefs(a: MapplsAddr): List<String> {
        val s = namedStreet(a)
        val out = mutableListOf<String>()
        NH_TXT.findAll(s).forEach { out.add("NH " + it.groupValues[1].uppercase()) }
        SH_TXT.findAll(s).forEach { out.add("SH " + it.groupValues[1].uppercase()) }
        return out.distinct()
    }

    /** संदेश की "पता:" पंक्ति: गली, इलाका, शहर/गाँव, पिन, और पास का लैंडमार्क */
    fun addressLine(a: MapplsAddr?, i18n: I18n, lang: String): String {
        if (a == null) return ""
        val parts = mutableListOf<String>()
        fun add(x0: String) {
            val x = x0.trim()
            if (x.isNotEmpty() && parts.none { it.lowercase() == x.lowercase() }) parts.add(x)
        }
        add(namedStreet(a)); add(a.subSubLocality); add(a.subLocality); add(a.locality); add(a.village)
        add(a.city.ifEmpty { a.district })
        if (a.pincode.isNotEmpty()) add(i18n.t(lang, "addr_pin", mapOf("p" to a.pincode)))
        val d = a.poiDist.toDoubleOrNull()
        if (a.poi.isNotEmpty() && d != null && d <= 1000) add(i18n.t(lang, "addr_near", mapOf("p" to a.poi, "d" to JsMath.round(d))))
        return parts.joinToString(", ")
    }

    /**
     * दोनों स्रोत मिलाना। OSM की ref हो तो वही (पक्की)। न हो, और Mappls के नाम में साफ़ NH/SH हो, तो वह।
     * OSM कुछ न दे, तो Mappls से सड़क-जानकारी बनती है।
     */
    fun merge(osm: RoadInfo?, mp: MapplsAddr?): RoadInfo? {
        if (mp == null) return osm
        val mRefs = mapplsRefs(mp)
        val street = namedStreet(mp)
        if (osm != null) {
            if (osm.refs.isNotEmpty() || mRefs.isEmpty()) return osm.copy(names = osm.names + listOf(street).filter { it.isNotEmpty() })
            return osm.copy(refs = mRefs, ref = mRefs[0], names = osm.names + street, refSource = "mappls")
        }
        val city = mp.city.ifEmpty { mp.village }
        val area = mp.subLocality.ifEmpty { mp.locality }
        if (street.isEmpty() && mRefs.isEmpty() && city.isEmpty() && mp.district.isEmpty()) return null
        return RoadInfo(
            road = street, refs = mRefs, ref = mRefs.firstOrNull() ?: "", area = if (area == city) "" else area, city = city,
            district = mp.district, state = mp.state, type = "", names = listOf(street).filter { it.isNotEmpty() },
            refSource = if (mRefs.isEmpty()) "" else "mappls",
        )
    }
}

/** src/helplines.js: आपात नंबर, हर एक का स्रोत (वहीं लिखा है), और सड़क के हिसाब से क्रम */
object Helplines {
    data class Line(val num: String, val key: String)

    val ALL = mapOf(
        "112" to Line("112", K("hl_112")),
        "108" to Line("108", K("hl_108")),
        "1033" to Line("1033", K("hl_1033")),
    )
    const val ERAKTKOSH = "https://eraktkosh.mohfw.gov.in/"

    fun forRoadClass(cls: String?): List<String> = if (cls == "nh") listOf("1033", "112", "108") else listOf("112", "108")

    /** ये नंबर कभी अपने-आप डायल नहीं होते (Android नियम, और परीक्षण मोड की सुरक्षा) */
    private val NEVER_AUTO = setOf("100", "101", "102", "108", "112", "1033", "1073", "1091", "1098", "181")

    fun isEmergencyNumber(raw: String): Boolean {
        val d = raw.replace(Regex("[^\\d]"), "").removePrefix("91").removePrefix("0")
        return NEVER_AUTO.contains(d) || d.length < 6
    }
}
