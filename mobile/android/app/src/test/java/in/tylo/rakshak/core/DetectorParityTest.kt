package `in`.tylo.rakshak.core

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * detector.js और उसके Kotlin अनुवाद का मिलान: data/traces के वही 11 नमूने,
 * हर घटना (armed, candidate, rejected, crash) का प्रकार, समय और हर अंक हूबहू वही होना चाहिए।
 * साथ में tools/run_tests.js जैसा नतीजा: 10/11 सही, और bike_low_g_fall ज्ञात कमी।
 */
class DetectorParityTest {
    private val root = File(System.getProperty("rakshak.root") ?: "../../..")
    private val js = JSONObject(File(System.getProperty("rakshak.jsResults")!!).readText())

    private fun traces(): List<JSONObject> =
        File(root, "data/traces").listFiles { f -> f.name.endsWith(".json") }!!.sortedBy { it.name }
            .map { JSONObject(it.readText()) }

    private fun samples(tr: JSONObject): List<Sample> {
        val a = tr.getJSONArray("samples")
        return (0 until a.length()).map { i ->
            val s = a.getJSONObject(i)
            Sample(
                s.getDouble("t"), s.getDouble("ax"), s.getDouble("ay"), s.getDouble("az"),
                if (s.isNull("speed")) null else s.getDouble("speed"),
            )
        }
    }

    private fun num(o: JSONObject, k: String): Double? = if (!o.has(k) || o.isNull(k)) null else o.getDouble(k)

    /** एक Kotlin घटना को JS घटना से मिलाना; फ़र्क हो तो उसका वर्णन */
    private fun diff(k: DetEvent, j: JSONObject): String? {
        val type = when (k) {
            is DetEvent.Armed -> "armed"; is DetEvent.Disarmed -> "disarmed"; is DetEvent.Candidate -> "candidate"
            is DetEvent.Rejected -> "rejected"; is DetEvent.Crash -> "crash"
        }
        if (type != j.getString("type")) return "प्रकार $type ≠ ${j.getString("type")}"
        if (k.t != j.getDouble("t")) return "समय ${k.t} ≠ ${j.getDouble("t")}"
        when (k) {
            is DetEvent.Candidate -> if (k.peak != j.getDouble("peak")) return "peak ${k.peak} ≠ ${j.getDouble("peak")}"
            is DetEvent.Rejected -> {
                if (k.peakG != j.getDouble("peakG")) return "peakG"
                if (k.reason != j.getString("reason")) return "कारण '${k.reason}' ≠ '${j.getString("reason")}'"
            }
            is DetEvent.Crash -> {
                val checks = listOf(
                    "impactT" to (k.impactT == j.getDouble("impactT")),
                    "vehicle" to (k.vehicle == j.getString("vehicle")),
                    "peakG" to (k.peakG == j.getDouble("peakG")),
                    "freefall" to (k.freefall == j.getBoolean("freefall")),
                    "tiltDeg" to (k.tiltDeg == j.getLong("tiltDeg")),
                    "speedBefore" to (k.speedBefore == num(j, "speedBefore")),
                    "speedAfter" to (k.speedAfter == num(j, "speedAfter")),
                    "still" to (k.still == j.getBoolean("still")),
                    "severity" to (k.severity == j.getLong("severity")),
                    "severityLabel" to (k.severityLabel == j.getString("severityLabel")),
                    "countdown" to (k.countdown == j.getInt("countdown")),
                    "capped" to (k.capped == j.getBoolean("capped")),
                )
                checks.firstOrNull { !it.second }?.let { return "${it.first} अलग" }
            }
            else -> {}
        }
        return null
    }

    @Test
    fun kotlinMatchesJsOnAllTraces() {
        var pass = 0
        var total = 0
        var events = 0
        val mismatches = mutableListOf<String>()
        for (tr in traces()) {
            total++
            val name = tr.getString("name")
            val det = CrashDetector(tr.getString("vehicle"))
            val got = mutableListOf<DetEvent>()
            for (s in samples(tr)) got.addAll(det.push(s))
            val want: JSONArray = js.getJSONObject(name).getJSONArray("events")
            if (got.size != want.length()) mismatches.add("$name: घटनाएँ ${got.size} ≠ ${want.length()}")
            for (i in 0 until Math.min(got.size, want.length())) {
                diff(got[i], want.getJSONObject(i))?.let { mismatches.add("$name, घटना ${i + 1}: $it") }
            }
            events += got.size
            val crash = got.firstOrNull { it is DetEvent.Crash }
            val result = if (crash != null) "crash" else "no_alert"
            val ok = result == tr.getString("expected")
            if (ok) pass++
            println("${if (ok) "PASS" else "FAIL"}  ${name.padEnd(26)} अपेक्षित=${tr.getString("expected").padEnd(8)} मिला=$result")
        }
        println("Kotlin पहचान-परीक्षण सही: $pass/$total · JS से मिलान: ${events} घटनाएँ, फ़र्क ${mismatches.size}")
        assertTrue("JS और Kotlin में फ़र्क:\n" + mismatches.joinToString("\n"), mismatches.isEmpty())
        assertEquals("tools/run_tests.js जैसा नतीजा: 10/11", 10, pass)
        assertEquals(11, total)
    }

    @Test
    fun knownWeaknessIsBikeLowGFall() {
        val tr = traces().first { it.getString("name") == "bike_low_g_fall" }
        val det = CrashDetector(tr.getString("vehicle"))
        val got = samples(tr).flatMap { det.push(it) }
        assertTrue("ज्ञात कमी: bike_low_g_fall पर अलार्म नहीं बजता", got.none { it is DetEvent.Crash })
    }
}
