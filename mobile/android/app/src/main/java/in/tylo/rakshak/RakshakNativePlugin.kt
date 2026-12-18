package `in`.tylo.rakshak

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URLEncoder

/**
 * RakshakNative: वेब-ऐप (src/app.js) और Android के बीच का पुल। कोई npm पैकेज नहीं:
 * JavaScript से Capacitor.nativePromise('RakshakNative', 'method', {...}) और Capacitor.addListener(...)।
 * घटनाएँ: status (हर सेकंड), log, help, alarm, rec।
 */
@CapacitorPlugin(name = "RakshakNative")
class RakshakNativePlugin : Plugin() {

    override fun load() {
        Notif.channels(context)
        Bus.sink = { ev, data -> activity?.runOnUiThread { notifyListeners(ev, JSObject.fromJSONObject(data)) } }
    }

    private fun ok(call: PluginCall, j: JSONObject = JSONObject()) = call.resolve(JSObject.fromJSONObject(j))

    @PluginMethod
    fun status(call: PluginCall) {
        val c = context
        val g = GuardService.inst
        ok(call, jo(
            "native" to true, "debug" to BuildConfig.DEBUG, "lite" to BuildConfig.LITE, "version" to BuildConfig.VERSION_NAME, "sdk" to Build.VERSION.SDK_INT,
            "testMode" to Store.testMode(c), "autoGuard" to Store.autoGuard(c), "perms" to Perms.status(c),
            "brand" to Build.MANUFACTURER, "oem" to Oem.brand(), "mappls" to Lookup.hasMappls(),
            "hasTestContacts" to (BuildConfig.DEBUG && hasAsset("test-contacts.json")),
            "guard" to (g?.statusJson() ?: jo("guard" to false)), "alarm" to Alarm.state(),
            "baroSensor" to (c.getSystemService(android.hardware.SensorManager::class.java).getDefaultSensor(android.hardware.Sensor.TYPE_PRESSURE) != null),
        ))
    }

    private fun hasAsset(name: String) = runCatching { context.assets.open(name).close(); true }.getOrDefault(false)

    /** प्रोफ़ाइल और भाषा: केवल इसी फोन में (SharedPreferences), कभी किसी सर्वर पर नहीं */
    @PluginMethod
    fun setProfile(call: PluginCall) {
        call.getObject("profile")?.let { Store.setProfile(context, JSONObject(it.toString())) }
        call.getObject("speed")?.let { Store.setSpeed(context, JSONObject(it.toString())) }
        call.getString("lang")?.let { if (it in Lang.i18n(context).langs) { Store.setLang(context, it); Notif.channels(context) } }
        ok(call)
    }

    @PluginMethod
    fun openGate(call: PluginCall) {
        val i = Intent(context, PermissionGateActivity::class.java).putExtra("reopen", true)
        call.getString("k")?.let { i.putExtra("k", it) }
        activity.startActivity(i)
        ok(call)
    }

    /** परीक्षण मोड बंद करना: वेब-ऐप दो बार पक्का करवाता है, और यहाँ confirm=2 के बिना बंद नहीं होता */
    @PluginMethod
    fun setTestMode(call: PluginCall) {
        val on = call.getBoolean("on", true) ?: true
        if (!on && call.getInt("confirm", 0) != 2) { call.reject("confirm"); return }
        Store.setTestMode(context, on)
        NLog.add(context, "tm", if (on) "tm_on_done" else "tm_off_done")
        ok(call, jo("testMode" to on))
    }

    @PluginMethod
    fun setAutoGuard(call: PluginCall) {
        Store.setAutoGuard(context, call.getBoolean("on", false) ?: false)
        Transitions.sync(context)
        ok(call, jo("autoGuard" to Store.autoGuard(context)))
    }

    @PluginMethod
    fun startGuard(call: PluginCall) {
        if (!Perms.requiredOk(context)) { call.reject("perms"); return }
        ok(call, jo("started" to GuardService.start(context, "user")))
    }

    @PluginMethod
    fun stopGuard(call: PluginCall) { GuardService.stop(context); ok(call) }

    /** परीक्षण: बाइक-दुर्घटना का सिंथेटिक नमूना असली इंजन से (केवल परीक्षण मोड में) */
    @PluginMethod
    fun simulateCrash(call: PluginCall) {
        if (!Store.testMode(context)) { call.reject("ng_sim_off"); return }
        if (!Perms.requiredOk(context)) { call.reject("perms"); return }
        ok(call, jo("started" to GuardService.start(context, "user", GuardService.ACT_SIM)))
    }

    @PluginMethod
    fun oemOpen(call: PluginCall) { ok(call, jo("opened" to Oem.open(activity, call.getString("what") ?: "batt"))) }

    /** केवल debug APK: mobile/test-contacts.local.json से भरे परीक्षण संपर्क (release में यह फ़ाइल और बटन नहीं) */
    @PluginMethod
    fun fillTestContacts(call: PluginCall) {
        if (!BuildConfig.DEBUG) { call.reject("release"); return }
        val txt = runCatching { context.assets.open("test-contacts.json").bufferedReader().use { it.readText() } }.getOrNull()
        if (txt == null) { ok(call, jo("contacts" to null)); return }
        val j = runCatching { JSONObject(txt) }.getOrNull()
        val arr = j?.optJSONArray("contacts") ?: runCatching { JSONArray(txt) }.getOrNull()
        ok(call, jo("contacts" to arr))
    }

    /** यात्रा रिकॉर्ड: start, stop, label (pothole, breaker, brake, drop), share */
    @PluginMethod
    fun rec(call: PluginCall) {
        val cmd = call.getString("cmd") ?: ""
        when (cmd) {
            "start" -> { if (!Perms.requiredOk(context)) { call.reject("perms"); return }; GuardService.start(context, "user", GuardService.ACT_REC_START) }
            "stop" -> if (GuardService.running) GuardService.start(context, "user", GuardService.ACT_REC_STOP)
            "label" -> if (GuardService.running) GuardService.start(context, "user", GuardService.ACT_REC_LABEL, Bundle().apply { putString("label", call.getString("label") ?: "") })
            "share" -> {
                val f = latestTrip() ?: run { call.reject("nrec_none"); return }
                val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", f)
                val send = Intent(Intent.ACTION_SEND).setType("application/json").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                activity.startActivity(Intent.createChooser(send, f.name))
                ok(call, jo("file" to f.name)); return
            }
        }
        ok(call)
    }

    private fun latestTrip(): File? {
        val dir = File(context.getExternalFilesDir(null) ?: context.filesDir, "trips")
        return dir.listFiles { f -> f.name.endsWith(".json") }?.maxByOrNull { it.lastModified() }
    }

    /** WhatsApp या WhatsApp Business में संपर्क की चैट, संदेश भरा हुआ (भेजना इंसान दबाता है) */
    @PluginMethod
    fun whatsapp(call: PluginCall) {
        val phone = (call.getString("phone") ?: "").filter { it.isDigit() }.let { if (it.length == 10) "91$it" else it }
        val text = call.getString("text") ?: ""
        val url = "https://api.whatsapp.com/send?phone=$phone&text=" + URLEncoder.encode(text, "UTF-8")
        for (pkg in listOf("com.whatsapp", "com.whatsapp.w4b")) {
            try {
                activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(pkg))
                ok(call, jo("app" to pkg)); return
            } catch (_: Exception) { }
        }
        call.reject("wa_na")
    }

    /** एक-टैप डायल: डायलर में नंबर भरता है, कॉल इंसान खुद दबाता है (112 और 108 कभी अपने-आप नहीं) */
    @PluginMethod
    fun dial(call: PluginCall) {
        val num = (call.getString("num") ?: "").filter { it.isDigit() || it == '+' }
        runCatching { activity.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$num"))) }
        ok(call)
    }

    @PluginMethod
    fun getLog(call: PluginCall) = ok(call, jo("log" to NLog.all(context)))

    @PluginMethod
    fun clearLog(call: PluginCall) { NLog.clear(context); ok(call) }

    @PluginMethod
    fun lastHelp(call: PluginCall) = ok(call, jo("help" to Store.lastHelp(context)))

    @PluginMethod
    fun openRv(call: PluginCall) {
        activity.startActivity(Intent(context, RahveerActivity::class.java))
        ok(call)
    }
}
