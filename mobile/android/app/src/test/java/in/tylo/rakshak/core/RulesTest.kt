package `in`.tylo.rakshak.core

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Android ऐप के अपने नियम: अगुआ चुनना, BLE संकेत, SMS के हिस्से, आवाज़ के संकेत, Mappls मिलान, आपात नंबर */
class RulesTest {
    private val I = I18n(File(System.getProperty("rakshak.i18n")!!).readText())

    // ---------- अगुआ चुनना ----------
    private fun p(id: Long, bat: Int, net: Boolean, crashAt: Long = 1000, sent: Boolean = false, cancelled: Boolean = false, seen: Long = 100_000) =
        Leader.Peer(id, bat, net, crashAt, sent, cancelled, seen)

    @Test
    fun leaderIsNetworkThenBatteryThenId() {
        val me = p(50, 40, true)
        val peers = listOf(p(10, 90, false), p(30, 80, true), p(20, 80, true))
        val g = Leader.group(me, peers, 100_000)
        assertEquals(listOf(20L, 30L, 50L, 10L), g.map { it.id })
        assertEquals(Leader.Action.WAIT, Leader.decide(me, peers, 100_000, 100_000))
        // तीसरा फोन: 2×20 सेकंड तक इंतज़ार, फिर खुद भेजे
        assertEquals(Leader.Action.WAIT, Leader.decide(me, peers.map { it.copy(seenAtMs = 139_000) }, 100_000, 139_000))
        assertEquals(Leader.Action.SEND, Leader.decide(me, peers.map { it.copy(seenAtMs = 140_000) }, 100_000, 140_000))
    }

    @Test
    fun leaderSendsImmediatelyAndOthersStopOnConfirmation() {
        val me = p(5, 60, true)
        assertEquals(Leader.Action.SEND, Leader.decide(me, listOf(p(9, 99, false)), 0, 100_000))
        assertEquals(Leader.Action.SEND, Leader.decide(me, emptyList(), 0, 100_000))
        val other = listOf(p(1, 99, true, sent = true))
        assertEquals(Leader.Action.DONE, Leader.decide(me, other, 100_000, 100_000))
    }

    @Test
    fun cancelledStaleOrDifferentCrashPhonesAreIgnored() {
        val me = p(5, 10, false)
        val peers = listOf(
            p(1, 99, true, cancelled = true),
            p(2, 99, true, seen = 50_000),
            p(3, 99, true, crashAt = 1000 + 31),
        )
        assertEquals(listOf(5L), Leader.group(me, peers, 100_000).map { it.id })
        assertEquals(Leader.Action.SEND, Leader.decide(me, peers, 100_000, 100_000))
        // बराबर नेटवर्क और बैटरी: छोटी पहचान अगुआ
        assertEquals(4L, Leader.group(p(7, 50, true), listOf(p(4, 50, true)), 100_000).first().id)
    }

    // ---------- BLE संकेत ----------
    @Test
    fun blePayloadRoundTripAndNoPersonalData() {
        val b = Beacon(Beacon.SOS, 0xDEADBEEFL, 73, false, false, false, 25.476212, 80.335901, 1797580000L, 88)
        val bytes = BlePayload.encode(b)
        assertEquals(22, bytes.size)
        val d = BlePayload.decode(bytes)!!
        assertEquals(b.copy(lat = d.lat, lon = d.lon), d)
        assertTrue(Math.abs(d.lat!! - 25.476212) < 1e-6 && Math.abs(d.lon!! - 80.335901) < 1e-6)
        val presence = BlePayload.decode(BlePayload.encode(Beacon(Beacon.PRESENCE, 7, 100, true, true, true, null, null, 0, 0)))!!
        assertNull(presence.lat); assertTrue(presence.network && presence.sent && presence.cancelled)
        assertNull(BlePayload.decode(byteArrayOf(1, 2, 3)))
        assertNull(BlePayload.decode(ByteArray(22)))
        // 22 बाइट में नाम या 10 अंकों का नंबर आ ही नहीं सकता: केवल ऊपर लिखे खाने
        assertTrue(String(bytes, Charsets.ISO_8859_1).startsWith("RK"))
    }

    // ---------- SMS के हिस्से ----------
    @Test
    fun smsPartsGsmAndUnicode() {
        assertEquals(1, SmsParts.count("a".repeat(160)))
        assertEquals(2, SmsParts.count("a".repeat(161)))
        assertEquals(1, SmsParts.count("क".repeat(70)))
        assertEquals(2, SmsParts.count("क".repeat(71)))
        assertEquals(3, SmsParts.count("क".repeat(134 + 1)))
        assertFalse(SmsParts.isGsm7("मदद"))
        val msg = Message.compose(I, MsgInput("hi", "crash_auto", false, true, "आशीष", "bike", 1, "", "B+", "", 15, 25.4762, 80.3359, 7.0, null, "NH 35, बाँदा", "", "18-12-2026, 09:05:07"))
        val parts = SmsParts.count(msg)
        println("हिंदी आपात संदेश: ${msg.length} अक्षर, ${parts} SMS हिस्से")
        assertTrue(parts in 5..12)
    }

    // ---------- आवाज़ के संकेत ----------
    @Test
    fun audioCuesLoudAndSilence() {
        val sr = 16000
        val pcm = ShortArray(sr * 5)
        for (i in 0 until sr / 2) pcm[i] = (if (i % 2 == 0) 30000 else -30000).toShort() // शुरू में तेज़ आवाज़
        val c = AudioCues.analyze(pcm, pcm.size, sr)
        assertTrue(c.loud); assertTrue(c.longSilence); assertEquals(100, c.silencePct)
        assertEquals(15, AudioCues.bonus(c, false))
        assertEquals(100L, AudioCues.adjust(95, AudioCues.bonus(c, true)))
        AudioCues.wipe(pcm)
        assertTrue("आवाज़ मिटा दी गई", pcm.all { it.toInt() == 0 })
        val noisy = ShortArray(sr * 5) { (if (it % 3 == 0) 3000 else -3000).toShort() }
        val c2 = AudioCues.analyze(noisy, noisy.size, sr)
        assertFalse(c2.loud); assertFalse(c2.longSilence)
        assertEquals(listOf("बचाओ"), AudioCues.findHelpWords("अरे बचाओ कोई", I.t("hi", "help_words").split('|')))
        assertEquals(listOf("help"), AudioCues.findHelpWords("please HELP", I.t("en", "help_words").split('|')))
    }

    // ---------- Mappls ----------
    private val mapplsNh = JSONObject("""{"responseCode":200,"version":"270.191","results":[{"houseNumber":"","houseName":"","poi":"Kotwali","poi_dist":"120","street":"National Highway 35","street_dist":"7","subSubLocality":"","subLocality":"Civil Lines","locality":"","village":"","district":"Banda District","subDistrict":"Banda","city":"Banda","state":"Uttar Pradesh","pincode":"210001","lat":"25.4762","lng":"80.3359","area":"India","formatted_address":"National Highway 35, Civil Lines, Banda, Uttar Pradesh. 120 m from Kotwali pin-210001 (India)"}]}""")
    private val mapplsUnnamed = JSONObject("""{"responseCode":200,"results":[{"poi":"Panchayat Headquarter","poi_dist":"508","street":"Unnamed Road","subSubLocality":"","subLocality":"","locality":"","village":"Basopatti","district":"Madhubani District","city":"","state":"Bihar","pincode":"847225"}]}""")

    @Test
    fun mapplsAddressAndMerge() {
        val a = Road.parseMappls(mapplsNh)!!
        assertEquals(listOf("NH 35"), Road.mapplsRefs(a))
        assertEquals("National Highway 35, Civil Lines, Banda, पिन 210001, Kotwali से 120 मीटर", Road.addressLine(a, I, "hi"))
        // OSM में ref नहीं (सामान्य सड़क) → Mappls का साफ़ लिखा NH मान्य
        val osmPlain = Road.parseNominatim(JSONObject("""{"category":"highway","type":"primary","address":{"road":"Jhansi Road","city":"Banda"}}"""))
        val m1 = Road.merge(osmPlain, a)!!
        assertEquals("nh", m1.cls); assertEquals("mappls", m1.refSource)
        // OSM में पक्की ref (SH 92) हो, तो वही रहे
        val osmSh = Road.parseNominatim(JSONObject("""{"category":"highway","type":"primary","address":{"road":"Station Road","city":"Banda"},"extratags":{"ref":"SH-92"}}"""))
        val m2 = Road.merge(osmSh, a)!!
        assertEquals("sh", m2.cls); assertEquals("osm", m2.refSource); assertEquals("SH 92", m2.ref)
        // OSM कुछ न दे: Mappls से
        val m3 = Road.merge(null, Road.parseMappls(mapplsUnnamed))!!
        assertEquals("", m3.road); assertEquals("Basopatti", m3.city); assertEquals("unknown", m3.cls)
        assertEquals("Basopatti, Madhubani District, पिन 847225, Panchayat Headquarter से 508 मीटर", Road.addressLine(Road.parseMappls(mapplsUnnamed), I, "hi"))
        // key न हो या गलती: OSM वैसा ही
        assertEquals(osmSh, Road.merge(osmSh, null))
        assertNull(Road.parseMappls(JSONObject("""{"responseCode":401}""")))
        // Mappls में ref न हो: OSM जैसा का तैसा (केवल नाम जुड़ता है)
        assertEquals("normal", Road.merge(osmPlain, Road.parseMappls(mapplsUnnamed))!!.cls)
    }

    @Test
    fun emergencyNumbersAreNeverAutoDialled() {
        for (n in listOf("112", "108", "+91 112", "0108", "1033", "100")) assertTrue(n, Helplines.isEmergencyNumber(n))
        for (n in listOf("8887883871", "+918887883871", "09000000002")) assertFalse(n, Helplines.isEmergencyNumber(n))
    }

    @Test
    fun policeAndHospitalsAreSeparated() {
        val j = JSONObject("""{"elements":[{"type":"node","lat":25.48,"lon":80.34,"tags":{"amenity":"police","name":"Kotwali","phone":"05192-224100"}},{"type":"node","lat":25.481,"lon":80.341,"tags":{"amenity":"hospital","name":"District Hospital"}}]}""")
        assertEquals(listOf("District Hospital"), Road.parseHospitals(j, 25.4762, 80.3359, "hi").map { it.name })
        assertEquals(listOf("Kotwali"), Road.parsePolice(j, 25.4762, 80.3359, "hi").map { it.name })
        assertTrue(Road.overpassQuery(25.4762, 80.3359).contains("\"amenity\"=\"police\""))
    }
}
