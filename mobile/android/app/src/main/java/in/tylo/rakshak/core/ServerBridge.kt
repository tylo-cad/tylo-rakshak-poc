package `in`.tylo.rakshak.core

/*
 * सर्वर के बाद (अभी खाली जगह): ये सुविधाएँ फोन अकेले नहीं कर सकता, इन्हें सर्वर या सरकारी साझेदारी चाहिए।
 * अभी हर एक का "NoServer" रूप है, जो साफ़ बताता है कि सुविधा उपलब्ध नहीं। README में "सर्वर के बाद" देखें।
 * कोई token, key या पासवर्ड इस ऐप में नहीं रखा जाता।
 */

/** नतीजा: उपलब्ध नहीं (सर्वर नहीं), या सर्वर का जवाब */
sealed class ServerResult {
    object NotAvailable : ServerResult()
    data class Ok(val detail: String) : ServerResult()
    data class Failed(val reason: String) : ServerResult()
}

/** 500 मीटर रक्षक नेटवर्क: पास के पंजीकृत रक्षकों (स्वयंसेवकों) को दुर्घटना की सूचना */
interface ResponderNetwork {
    fun alertNearby(lat: Double, lon: Double, severity: Int, radiusM: Int = 500): ServerResult
}

/** मिसिंग बीट: यात्रा में फोन हर कुछ मिनट संकेत भेजे; संकेत रुकें तो सर्वर परिवार को अलर्ट करे */
interface MissingBeat {
    fun beat(tripId: String, lat: Double?, lon: Double?, battery: Int): ServerResult
    fun endTrip(tripId: String): ServerResult
}

/** WhatsApp Business Cloud API: बिना बटन दबाए WhatsApp संदेश (Meta की व्यवसाय-जाँच, मंज़ूर टेम्पलेट और सर्वर चाहिए) */
interface WhatsAppCloud {
    fun sendTemplate(phone: String, template: String, params: List<String>): ServerResult
}

/** ERSS (112) से सीधा जुड़ाव: केवल सरकारी साझेदारी के बाद */
interface Erss112 {
    fun pushIncident(lat: Double, lon: Double, digipin: String, severity: Int, summary: String): ServerResult
}

/** नज़दीकी अस्पताल में खाली बिस्तर और खून की जानकारी */
interface HospitalCapacity {
    fun nearby(lat: Double, lon: Double): ServerResult
}

/** अभी का रूप: कोई सर्वर नहीं */
object NoServer : ResponderNetwork, MissingBeat, WhatsAppCloud, Erss112, HospitalCapacity {
    override fun alertNearby(lat: Double, lon: Double, severity: Int, radiusM: Int) = ServerResult.NotAvailable
    override fun beat(tripId: String, lat: Double?, lon: Double?, battery: Int) = ServerResult.NotAvailable
    override fun endTrip(tripId: String) = ServerResult.NotAvailable
    override fun sendTemplate(phone: String, template: String, params: List<String>) = ServerResult.NotAvailable
    override fun pushIncident(lat: Double, lon: Double, digipin: String, severity: Int, summary: String) = ServerResult.NotAvailable
    override fun nearby(lat: Double, lon: Double) = ServerResult.NotAvailable
}
