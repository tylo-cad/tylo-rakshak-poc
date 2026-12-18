package `in`.tylo.rakshak.core

import org.json.JSONObject

/**
 * ऐप के शब्द: src/i18n.js का ही JSON (mobile/scripts/export-i18n.js से बना i18n.json)।
 * t() और fill() i18n.js जैसे ही चलते हैं: चुनी भाषा में न मिले तो हिंदी, वह भी न मिले तो कुंजी।
 * {खाने} में मान TK(कुंजी, मान) हो, तो उसका भी अनुवाद होता है।
 */
data class TK(val k: String, val v: Map<String, Any?>? = null)

/** कुंजी का निशान: tools/check_i18n.js इसे पकड़कर देखता है कि कुंजी पाँचों भाषाओं में है */
fun K(key: String): String = key

class I18n(json: String) {
    private val root = JSONObject(json)
    private val str = root.getJSONObject("STR")
    private val en = root.getJSONObject("EN_MSG")
    val langs: List<String> = root.getJSONArray("LANGS").let { a -> (0 until a.length()).map { a.getJSONObject(it).getString("code") } }
    val commonCancel: List<String> = root.getJSONArray("COMMON_CANCEL").let { a -> (0 until a.length()).map { a.getString(it) } }

    /** आवाज़-पहचान और बोलने की भाषा (hi-IN, en-IN …) */
    fun speechTag(lang: String): String {
        val a = root.getJSONArray("LANGS")
        for (i in 0 until a.length()) {
            val o = a.getJSONObject(i)
            if (o.getString("code") == lang) return o.getString("sr")
        }
        return "hi-IN"
    }

    fun raw(lang: String, key: String): String? {
        val l = str.optJSONObject(lang)
        val s = l?.optString(key, "")?.takeIf { it.isNotEmpty() } ?: str.getJSONObject("hi").optString(key, "").takeIf { it.isNotEmpty() }
        return s
    }

    fun t(lang: String, key: String, vars: Map<String, Any?>? = null): String {
        val s = raw(lang, key) ?: return key
        return fill(s, vars, lang)
    }

    fun enMsg(key: String): String = en.getString(key)

    fun fill(s: String, vars: Map<String, Any?>?, lang: String): String =
        PH.replace(s) { m ->
            val name = m.groupValues[1]
            if (vars == null || !vars.containsKey(name)) m.value
            else when (val x = vars[name]) {
                null -> ""
                is TK -> t(lang, x.k, x.v)
                else -> jsString(x)
            }
        }

    companion object {
        private val PH = Regex("\\{(\\w+)\\}")

        /** JS का String(x) */
        fun jsString(x: Any): String = when (x) {
            is Double -> if (x == Math.floor(x) && !x.isInfinite() && Math.abs(x) < 1e21) x.toLong().toString() else x.toString()
            is Float -> jsString(x.toDouble())
            else -> x.toString()
        }

        /** फोन की भाषा से हमारी भाषा (न मिले तो null) */
        fun fromLocale(tag: String?, codes: List<String>): String? {
            val c = (tag ?: "").lowercase().split('-', '_')[0]
            return if (codes.contains(c)) c else null
        }
    }
}
