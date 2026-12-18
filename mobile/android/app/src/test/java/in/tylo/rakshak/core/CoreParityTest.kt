package `in`.tylo.rakshak.core

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * वेब-ऐप के JS नियमों (mobile/scripts/js-fixtures.js के नतीजे) से Kotlin अनुवाद का मिलान:
 * संदेश (पाँचों भाषाएँ), DIGIPIN, सड़क-वर्ग और जगह, अस्पताल, लोकेशन-फ़िल्टर।
 */
class CoreParityTest {
    private val fx = JSONObject(File(System.getProperty("rakshak.jsFixtures")!!).readText())
    private val I = I18n(File(System.getProperty("rakshak.i18n")!!).readText())

    private fun JSONObject.dn(k: String): Double? = if (!has(k) || isNull(k)) null else getDouble(k)
    private fun close(a: Double?, b: Double?, what: String) {
        if (a == null || b == null) { assertEquals(what, a, b); return }
        assertTrue("$what: $a ≠ $b", Math.abs(a - b) <= 1e-9 * Math.max(1.0, Math.abs(b)))
    }

    private fun jmap(o: JSONObject?): Map<String, Any?>? = o?.let { j -> j.keys().asSequence().associateWith { k -> j.get(k) } }

    @Test
    fun messagesMatchJs() {
        val arr = fx.getJSONArray("messages")
        for (i in 0 until arr.length()) {
            val c = arr.getJSONObject(i)
            val o = c.getJSONObject("input")
            val note = o.optJSONArray("note")?.let { Pair(it.getString(0), jmap(it.optJSONObject(1))) }
            val inp = MsgInput(
                lang = o.getString("lang"), kind = o.getString("kind"), test = o.getBoolean("test"), smsPrefix = o.getBoolean("smsPrefix"),
                name = o.getString("name"), vehicle = o.getString("vehicle"), people = o.getInt("people"), fuel = o.getString("fuel"),
                blood = o.getString("blood"), med = o.getString("med"), countdown = o.getInt("countdown"),
                lat = o.getDouble("lat"), lon = o.getDouble("lon"), acc = o.dn("acc"), note = note,
                place = o.getString("place"), addr = o.getString("addr"), time = o.getString("time"), placeEn = o.optString("placeEn", ""),
            )
            assertEquals("संदेश ${i + 1} (${inp.lang}, ${inp.kind})", c.getString("output"), Message.compose(I, inp))
        }
        println("संदेश: ${arr.length()} JS से हूबहू मिले (पाँचों भाषाएँ)")
    }

    @Test
    fun smsPrefixAndNoFakeLocation() {
        val base = MsgInput("hi", "crash_auto", false, true, "आशीष", "bike", 1, "", "B+", "", 15, null, null, null, null, "", "", "18-12-2026, 09:05:07")
        val m = Message.compose(I, base)
        assertTrue(m.startsWith("[परीक्षण, असली दुर्घटना नहीं]"))
        assertTrue("जगह न हो तो साफ़ सूचना", m.contains(I.t("hi", "msg_loc_na")))
        assertTrue("नकली नक्शा-लिंक नहीं", !m.contains("maps.google.com"))
        assertTrue(m.contains("15 सेकंड"))
    }

    @Test
    fun digipinMatchesJs() {
        val a = fx.getJSONArray("digipin")
        for (i in 0 until a.length()) {
            val c = a.getJSONObject(i)
            val want = if (c.isNull("code")) null else c.getString("code")
            assertEquals(want, Digipin.encode(c.getDouble("lat"), c.getDouble("lon")))
        }
        assertEquals("39J-49L-L8T4", Digipin.encode(28.622788, 77.213033))
    }

    @Test
    fun roadMatchesJs() {
        val a = fx.getJSONArray("road")
        for (i in 0 until a.length()) {
            val c = a.getJSONObject(i)
            val got = Road.parseNominatim(c.getJSONObject("input"))
            if (c.isNull("info")) { assertNull("सड़क ${i + 1}", got); continue }
            val w = c.getJSONObject("info")
            assertTrue("सड़क ${i + 1}", got != null)
            got!!
            assertEquals(w.getString("road"), got.road)
            assertEquals(w.getString("ref"), got.ref)
            assertEquals((0 until w.getJSONArray("refs").length()).map { w.getJSONArray("refs").getString(it) }, got.refs)
            assertEquals(w.getString("area"), got.area)
            assertEquals(w.getString("city"), got.city)
            assertEquals(w.getString("district"), got.district)
            assertEquals(w.getString("type"), got.type)
            assertEquals("वर्ग ${i + 1}", w.getString("cls"), got.cls)
            assertEquals(w.getString("place"), got.place)
            assertEquals(w.getString("short"), got.short)
        }
        val r = fx.getJSONArray("refs")
        for (i in 0 until r.length()) assertEquals(r.getJSONObject(i).getString("out"), Road.normRef(r.getJSONObject(i).getString("in")))
        assertEquals(listOf("1033", "112", "108"), Helplines.forRoadClass("nh"))
        assertEquals(listOf("112", "108"), Helplines.forRoadClass("expressway"))
    }

    @Test
    fun hospitalsMatchJs() {
        val a = fx.getJSONArray("hospitals")
        // वही Overpass जवाब, जो js-fixtures.js में है
        val els = JSONObject("""{"elements":[
          {"type":"node","lat":25.48,"lon":80.34,"tags":{"name":"District Hospital","name:hi":"ज़िला अस्पताल","phone":"+91 5192 222222; 112","emergency":"yes"}},
          {"type":"way","center":{"lat":25.4765,"lon":80.336},"tags":{"name":"City Care","contact:phone":"05192-111111"}},
          {"type":"node","lat":25.5,"lon":80.4,"tags":{}},
          {"type":"node","lat":25.48,"lon":80.34,"tags":{"name":"District Hospital","name:hi":"ज़िला अस्पताल"}},
          {"type":"relation","tags":{"name":"No coords"}}]}""")
        for (i in 0 until a.length()) {
            val c = a.getJSONObject(i)
            val want: JSONArray = c.getJSONArray("out")
            val got = Road.parseHospitals(els, 25.4762, 80.3359, c.getString("lang"), 3)
            assertEquals(want.length(), got.size)
            for (k in 0 until want.length()) {
                val w = want.getJSONObject(k)
                assertEquals(w.getString("name"), got[k].name)
                assertEquals(w.getString("phone"), got[k].phone)
                assertEquals(w.getBoolean("emergency"), got[k].emergency)
                close(got[k].dist, w.getDouble("dist"), "दूरी")
            }
        }
        val t = fx.getJSONArray("tel")
        for (i in 0 until t.length()) assertEquals(t.getJSONObject(i).getString("out"), Road.telHref(t.getJSONObject(i).getString("in")))
    }

    @Test
    fun locationTrackerMatchesJs() {
        val cases = fx.getJSONArray("location")
        for (ci in 0 until cases.length()) {
            val c = cases.getJSONObject(ci)
            val fixes = c.getJSONArray("fixes")
            val steps = c.getJSONArray("steps")
            val L = LocationTracker()
            for (i in 0 until fixes.length()) {
                val f = fixes.getJSONObject(i)
                val r = L.add(Fix(f.getDouble("lat"), f.getDouble("lon"), f.dn("acc"), f.dn("speed"), f.getDouble("t")))
                val s = steps.getJSONObject(i)
                val wr = s.getJSONObject("r")
                assertEquals("केस $ci रीडिंग $i", wr.getBoolean("accepted"), r.accepted)
                if (wr.has("reason")) assertEquals(wr.getString("reason"), r.reason)
                close(L.speedKmh(f.getDouble("t")), s.dn("speed"), "गति $ci/$i")
                val wf = s.optJSONObject("filtered")
                val gf = L.filtered()
                if (wf == null) assertNull(gf) else { close(gf!!.lat, wf.getDouble("lat"), "lat"); close(gf.lon, wf.getDouble("lon"), "lon"); close(gf.sd, wf.getDouble("sd"), "sd") }
            }
        }
        println("लोकेशन-फ़िल्टर: ${cases.length()} केस JS से मिले")
    }

    @Test
    fun crashLocationMatchesJs() {
        val cases = fx.getJSONArray("location")
        val asks = listOf(21500.0, 7500.0, 5500.0, 60000.0)
        for (ci in 0 until cases.length()) {
            val c = cases.getJSONObject(ci)
            val fixes = c.getJSONArray("fixes")
            val L = LocationTracker()
            for (i in 0 until fixes.length()) {
                val f = fixes.getJSONObject(i)
                L.add(Fix(f.getDouble("lat"), f.getDouble("lon"), f.dn("acc"), f.dn("speed"), f.getDouble("t")))
            }
            val now = 1797580000000.0 + asks[ci]
            val got = L.crashLocation(now)
            val w = c.optJSONObject("crash")
            if (w == null) { assertNull(got); continue }
            got!!
            assertEquals("केस $ci तरीका", w.getString("method"), got.method)
            close(got.lat, w.getDouble("lat"), "lat"); close(got.lon, w.getDouble("lon"), "lon")
            close(got.acc, w.getDouble("acc"), "acc"); close(got.ageS, w.getDouble("ageS"), "ageS")
            assertEquals(w.getBoolean("fresh"), got.fresh)
            val st = c.getJSONObject("stats")
            assertEquals(st.getInt("count"), L.stats(now).count)
            assertEquals(st.getInt("rejected"), L.stats(now).rejected)
        }
    }
}
