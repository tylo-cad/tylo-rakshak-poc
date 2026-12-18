package `in`.tylo.rakshak.core

/*
 * एक गाड़ी में कई रक्षक फोन: Bluetooth Low Energy (BLE) के छोटे संकेत, अगुआ चुनना, और बिना नेटवर्क वाला SOS।
 * यह फ़ाइल केवल नियम है (Android के बिना जाँची जाती है); भेजना/सुनना ble/BleMesh.kt में।
 *
 * संकेत (manufacturer data, कंपनी-ID 0xFFFF, 22 बाइट), इसमें नाम या फोन नंबर कभी नहीं:
 *   0-1  'R','K'          पहचान
 *   2    प्रकार: 1 उपस्थिति, 2 दुर्घटना, 3 SOS (नेटवर्क नहीं)
 *   3-6  अस्थायी पहचान (हर पहरा-सत्र में नई, बेतरतीब)
 *   7    बैटरी %
 *   8    झंडे: bit0 नेटवर्क है, bit1 संदेश भेज दिया (अगुआ की पुष्टि), bit2 अलार्म रद्द
 *   9-12 अक्षांश × 1e6 (int32)     13-16 देशांतर × 1e6 (int32)   (प्रकार 2 और 3 में; 1 में 0)
 *   17-20 दुर्घटना का समय (Unix सेकंड, uint32)
 *   21   गंभीरता 0-100
 */
data class Beacon(
    val type: Int,
    val id: Long,
    val battery: Int,
    val network: Boolean,
    val sent: Boolean,
    val cancelled: Boolean,
    val lat: Double?,
    val lon: Double?,
    val crashAt: Long,
    val severity: Int,
) {
    companion object {
        const val PRESENCE = 1
        const val CRASH = 2
        const val SOS = 3
        const val COMPANY_ID = 0xFFFF
        const val SIZE = 22
    }
}

object BlePayload {
    fun encode(b: Beacon): ByteArray {
        val out = ByteArray(Beacon.SIZE)
        out[0] = 'R'.code.toByte(); out[1] = 'K'.code.toByte()
        out[2] = b.type.toByte()
        putU32(out, 3, b.id)
        out[7] = Math.max(0, Math.min(100, b.battery)).toByte()
        var f = 0
        if (b.network) f = f or 1
        if (b.sent) f = f or 2
        if (b.cancelled) f = f or 4
        out[8] = f.toByte()
        val hasLoc = b.lat != null && b.lon != null
        putI32(out, 9, if (hasLoc) Math.round(b.lat!! * 1e6).toInt() else Int.MIN_VALUE)
        putI32(out, 13, if (hasLoc) Math.round(b.lon!! * 1e6).toInt() else Int.MIN_VALUE)
        putU32(out, 17, b.crashAt)
        out[21] = Math.max(0, Math.min(100, b.severity)).toByte()
        return out
    }

    fun decode(d: ByteArray?): Beacon? {
        if (d == null || d.size < Beacon.SIZE || d[0] != 'R'.code.toByte() || d[1] != 'K'.code.toByte()) return null
        val type = d[2].toInt() and 0xFF
        if (type !in 1..3) return null
        val f = d[8].toInt() and 0xFF
        val la = getI32(d, 9); val lo = getI32(d, 13)
        val hasLoc = la != Int.MIN_VALUE && lo != Int.MIN_VALUE
        return Beacon(
            type, getU32(d, 3), d[7].toInt() and 0xFF, f and 1 != 0, f and 2 != 0, f and 4 != 0,
            if (hasLoc) la / 1e6 else null, if (hasLoc) lo / 1e6 else null, getU32(d, 17), d[21].toInt() and 0xFF,
        )
    }

    private fun putU32(b: ByteArray, o: Int, v: Long) { for (i in 0..3) b[o + i] = ((v shr (24 - 8 * i)) and 0xFF).toByte() }
    private fun putI32(b: ByteArray, o: Int, v: Int) = putU32(b, o, v.toLong() and 0xFFFFFFFFL)
    private fun getU32(b: ByteArray, o: Int): Long { var v = 0L; for (i in 0..3) v = (v shl 8) or (b[o + i].toLong() and 0xFF); return v }
    private fun getI32(b: ByteArray, o: Int): Int = getU32(b, o).toInt()
}

/**
 * अगुआ चुनना: दुर्घटना के समय पास के जिन रक्षक फोन ने भी (±30 सेकंड में) दुर्घटना पहचानी, वे एक समूह हैं।
 * क्रम: नेटवर्क वाला पहले, फिर ज़्यादा बैटरी, बराबरी हो तो छोटी अस्थायी पहचान।
 * पहला (अगुआ) तुरंत भेजता है। n-वाँ फोन n×20 सेकंड तक किसी ऊपर वाले की "भेज दिया" पुष्टि का इंतज़ार करता है,
 * न मिले तो खुद भेजता है। अलार्म रद्द करने वाला फोन समूह से बाहर। हर फोन अपना अलार्म और राहवीर स्क्रीन फिर भी दिखाता है।
 */
object Leader {
    const val GROUP_WINDOW_S = 30L
    const val SEEN_WINDOW_MS = 15000L
    const val WAIT_PER_RANK_MS = 20000L

    data class Peer(val id: Long, val battery: Int, val network: Boolean, val crashAt: Long, val sent: Boolean, val cancelled: Boolean, val seenAtMs: Long)

    fun group(self: Peer, peers: List<Peer>, nowMs: Long): List<Peer> {
        val others = peers.filter {
            it.id != self.id && !it.cancelled && it.crashAt > 0 &&
                Math.abs(it.crashAt - self.crashAt) <= GROUP_WINDOW_S && nowMs - it.seenAtMs <= SEEN_WINDOW_MS
        }
        return (others + self).sortedWith(compareByDescending<Peer> { it.network }.thenByDescending { it.battery }.thenBy { it.id })
    }

    enum class Action { SEND, WAIT, DONE }

    /**
     * startMs: इस फोन की गिनती पूरी होने का समय। लौटाता है: अभी भेजो, इंतज़ार करो, या कोई और भेज चुका।
     */
    fun decide(self: Peer, peers: List<Peer>, startMs: Long, nowMs: Long): Action {
        val g = group(self, peers, nowMs)
        val rank = g.indexOfFirst { it.id == self.id }
        if (g.take(rank).any { it.sent } || g.any { it.id != self.id && it.sent }) return Action.DONE
        if (rank <= 0) return Action.SEND
        return if (nowMs - startMs >= rank * WAIT_PER_RANK_MS) Action.SEND else Action.WAIT
    }
}

/** SMS कितने हिस्सों में जाएगा (लॉग और परीक्षण के लिए; असली बँटवारा Android का SmsManager.divideMessage करता है) */
object SmsParts {
    private const val GSM_BASIC = "@£\$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"
    private const val GSM_EXT = "^{}\\[~]|€\u000C"

    fun isGsm7(s: String) = s.all { GSM_BASIC.indexOf(it) >= 0 || GSM_EXT.indexOf(it) >= 0 }

    fun count(s: String): Int {
        if (s.isEmpty()) return 1
        return if (isGsm7(s)) {
            val septets = s.sumOf { if (GSM_EXT.indexOf(it) >= 0) 2 else 1 as Int }
            if (septets <= 160) 1 else Math.ceil(septets / 153.0).toInt()
        } else {
            val units = s.length
            if (units <= 70) 1 else Math.ceil(units / 67.0).toInt()
        }
    }
}

/**
 * झटके के बाद 5 सेकंड की आवाज़ (केवल memory में) से संकेत। पहचान का फ़ैसला detector ही करता है;
 * ये संकेत केवल गंभीरता-अंक में जुड़ते हैं। ऑडियो यहीं से मिटाया जाता है (ज़ीरो से भरकर)।
 */
object AudioCues {
    data class Cues(val peakDbfs: Double, val silencePct: Int, val loud: Boolean, val longSilence: Boolean)

    const val LOUD_DBFS = -6.0
    const val SILENT_DBFS = -45.0

    private fun dbfs(x: Double) = if (x <= 0) -120.0 else 20 * Math.log10(x / 32768.0)

    fun analyze(pcm: ShortArray, n: Int, sampleRate: Int): Cues {
        var peak = 0
        for (i in 0 until n) { val a = Math.abs(pcm[i].toInt()); if (a > peak) peak = a }
        val win = Math.max(1, sampleRate / 10)
        val startLast3 = Math.max(0, n - sampleRate * 3)
        var wins = 0; var silent = 0
        var i = startLast3
        while (i + win <= n) {
            var sq = 0.0
            for (k in i until i + win) { val v = pcm[k].toDouble(); sq += v * v }
            if (dbfs(Math.sqrt(sq / win)) < SILENT_DBFS) silent++
            wins++
            i += win
        }
        val pct = if (wins == 0) 0 else Math.round(100.0 * silent / wins).toInt()
        val p = dbfs(peak.toDouble())
        return Cues(Math.round(p * 10) / 10.0, pct, p >= LOUD_DBFS, wins > 0 && pct >= 80)
    }

    /** आवाज़ मिटाना: memory में भी कुछ न बचे */
    fun wipe(pcm: ShortArray) = java.util.Arrays.fill(pcm, 0.toShort())

    /** गंभीरता में जोड़: तेज़ टक्कर +5, लंबी चुप्पी +10, मदद के शब्द +15; कुल 100 से ज़्यादा नहीं */
    fun bonus(c: Cues?, helpWords: Boolean): Int = (if (c?.loud == true) 5 else 0) + (if (c?.longSilence == true) 10 else 0) + (if (helpWords) 15 else 0)

    fun adjust(engine: Long, bonus: Int): Long = Math.min(100L, engine + bonus)

    /** सुने गए वाक्य में मदद के शब्द (help_words कुंजी, हर भाषा के, और अंग्रेज़ी) */
    fun findHelpWords(heard: String, words: List<String>): List<String> {
        val h = heard.lowercase()
        return words.map { it.trim().lowercase() }.filter { it.isNotEmpty() && h.contains(it) }.distinct()
    }
}
