package `in`.tylo.rakshak.core

import java.util.Calendar

/**
 * मदद-संदेश: src/message.js का हूबहू Kotlin अनुवाद (MessageParityTest से मिलान)।
 * smsPrefix: परीक्षण मोड में हर SMS "[परीक्षण, असली दुर्घटना नहीं]" से शुरू।
 * lat/lon न हों (GPS से जगह न मिली), तो जगह वाली पंक्तियों की जगह साफ़ सूचना जाती है; नकली जगह कभी नहीं।
 */
data class MsgInput(
    val lang: String,
    val kind: String, // crash_auto | crash_now | sos
    val test: Boolean,
    val smsPrefix: Boolean,
    val name: String,
    val vehicle: String,
    val people: Int,
    val fuel: String,
    val blood: String,
    val med: String,
    val countdown: Int,
    val lat: Double?,
    val lon: Double?,
    val acc: Double?,
    val note: Pair<String, Map<String, Any?>?>?,
    val place: String,
    val addr: String,
    val time: String,
    /** अंग्रेज़ी पैराग्राफ के लिए सड़क अंग्रेज़ी में (वैकल्पिक; message.js का placeEn) */
    val placeEn: String = "",
)

object Message {
    private val FUEL = mapOf("petrol" to K("fuel_petrol"), "diesel" to K("fuel_diesel"), "cng" to K("fuel_cng"), "ev" to K("fuel_ev"))
    private fun vehKey(v: String) = if (v == "car") K("veh_car") else K("veh_bike")

    fun mapUrl(lat: Double, lon: Double) = "https://maps.google.com/?q=${JsMath.toFixedStr(lat, 6)},${JsMath.toFixedStr(lon, 6)}"

    /** app.js का fmtDateTime: 18-12-2026, 09:05:07 */
    fun fmtDateTime(ms: Long): String {
        val c = Calendar.getInstance().apply { timeInMillis = ms }
        fun p(n: Int) = n.toString().padStart(2, '0')
        return "${p(c.get(Calendar.DAY_OF_MONTH))}-${p(c.get(Calendar.MONTH) + 1)}-${c.get(Calendar.YEAR)}, ${p(c.get(Calendar.HOUR_OF_DAY))}:${p(c.get(Calendar.MINUTE))}:${p(c.get(Calendar.SECOND))}"
    }

    fun compose(I: I18n, o: MsgInput): String {
        fun t(k: String, v: Map<String, Any?>? = null) = I.t(o.lang, k, v)
        val hasLoc = o.lat != null && o.lon != null
        val dp = if (hasLoc) Digipin.encode(o.lat!!, o.lon!!) ?: "–" else "–"
        val url = if (hasLoc) mapUrl(o.lat!!, o.lon!!) else ""
        val name = o.name.ifEmpty { t("msg_user") }
        val place = o.place
        val lines = mutableListOf<String>()
        if (o.smsPrefix) lines.add(t("sms_test_prefix"))
        else if (o.test) lines.add(t("msg_test_hdr"))
        when (o.kind) {
            "sos" -> lines.add(t("msg_sos_open", mapOf("name" to name)))
            "crash_now" -> lines.add(t("msg_crash_now", mapOf("name" to name)))
            else -> lines.add(t("msg_crash", mapOf("name" to name, "n" to (if (o.countdown != 0) o.countdown else 15))))
        }
        lines.add(t("msg_where", mapOf("p" to place.ifEmpty { t("msg_where_na") })))
        if (o.addr.isNotEmpty()) lines.add(t("msg_addr", mapOf("a" to o.addr)))
        if (hasLoc) {
            lines.add(t("msg_map", mapOf("url" to url)))
            o.note?.let { lines.add(t(it.first, it.second)) }
            lines.add(if (o.acc != null) t("msg_dp", mapOf("dp" to dp, "m" to JsMath.round(o.acc))) else t("msg_dp_na", mapOf("dp" to dp)))
        } else {
            lines.add(t("msg_loc_na"))
        }
        lines.add(t("msg_time", mapOf("t" to o.time)))
        val v = TK(vehKey(o.vehicle))
        val people = if (o.people != 0) o.people else 1
        val fk = FUEL[o.fuel]
        lines.add(if (o.fuel.isNotEmpty() && fk != null) t("msg_veh_f", mapOf("v" to v, "p" to people, "f" to TK(fk))) else t("msg_veh", mapOf("v" to v, "p" to people)))
        lines.add(t("msg_med", mapOf("b" to o.blood.ifEmpty { t("msg_unknown") }, "m" to o.med.ifEmpty { t("rv_none") })))
        lines.add(if (o.kind == "sos") t("msg_ask_sos") else t("msg_ask"))
        if (o.lang != "en") {
            val enPlace = listOf(o.placeEn.ifEmpty { place }, o.addr).filter { it.isNotEmpty() }.joinToString("; ")
            val en = I.fill(
                I.enMsg(o.kind),
                mapOf("name" to o.name.ifEmpty { I.t("en", "msg_user") }, "place" to enPlace.ifEmpty { I.enMsg("place_na") }, "url" to url.ifEmpty { "-" }, "dp" to dp),
                "en",
            )
            lines.add("")
            lines.add((if (o.test || o.smsPrefix) I.enMsg("test") + " " else "") + en)
        }
        return lines.joinToString("\n")
    }
}
