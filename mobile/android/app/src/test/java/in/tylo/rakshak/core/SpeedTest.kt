package `in`.tylo.rakshak.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** तेज़ गति की चेतावनी: वही मामले जो tools/test_speed.js में हैं (src/speed.js) */
class SpeedTest {
    private fun rep(v: Double?, n: Int) = List(n) { v }

    /** हर सेकंड एक रीडिंग; लौटाता है [सेकंड, गति] जिन पर चेतावनी आई */
    private fun run(speeds: List<Double?>, limit: Int): List<Pair<Int, Long>> {
        val w = SpeedWarner()
        val out = mutableListOf<Pair<Int, Long>>()
        speeds.forEachIndexed { i, v -> w.push(i * 1000.0, v, limit)?.let { out.add(i to it) } }
        return out
    }

    @Test fun limits() {
        assertEquals(60, Speed.limitFor(null, "bike", "normal"))
        assertEquals(60, Speed.limitFor(null, "bike", "nh"))
        assertEquals(80, Speed.limitFor(null, "car", "normal"))
        assertEquals(100, Speed.limitFor(null, "car", "nh"))
        assertEquals(80, Speed.limitFor(null, "car", "unknown"))
        assertEquals(90, Speed.limitFor(Speed.normalize(true, 50, 70, 90), "car", "nh"))
        assertEquals(50, Speed.limitFor(Speed.normalize(true, 50, null, null), "bike", "sh"))
        // गलत सीमा पर पहले से तय सीमा
        assertEquals(SpeedCfg(true, 60, 80, 100), Speed.normalize(null, 10, 500, ""))
        assertEquals(60, Speed.normalize(true, "abc", null, null).bike)
        assertFalse(Speed.normalize(false, null, null, null).on)
        assertTrue(Speed.normalize(null, null, null, null).on)
    }

    @Test fun warnings() {
        assertEquals(emptyList<Pair<Int, Long>>(), run(rep(65.0, 9), 60))
        assertEquals(listOf(10 to 65L), run(rep(65.0, 12), 60))
        assertEquals(emptyList<Pair<Int, Long>>(), run(rep(60.0, 30), 60))
        assertEquals(emptyList<Pair<Int, Long>>(), run(rep(72.6, 5) + listOf(55.0) + rep(72.6, 9), 60))
        assertEquals(emptyList<Pair<Int, Long>>(), run(rep(70.0, 5) + listOf(null) + rep(70.0, 9), 60))
        assertEquals(listOf(10 to 90L, 130 to 90L), run(rep(90.0, 200), 80))
        assertEquals(1, run(rep(90.0, 15) + rep(50.0, 20) + rep(90.0, 30), 80).size)
        assertEquals(listOf(10 to 73L), run(rep(72.6, 11), 60))
        println("Kotlin गति-परीक्षण: सीमाएँ, 10 सेकंड, 2 मिनट की चुप्पी, रात: सब speed.js जैसे")
    }

    @Test fun night() {
        assertTrue(listOf(22, 23, 0, 5).all { Speed.isNight(it) })
        assertFalse(listOf(6, 12, 21).any { Speed.isNight(it) })
    }
}
