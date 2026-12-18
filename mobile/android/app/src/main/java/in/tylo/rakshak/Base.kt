package `in`.tylo.rakshak

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.hardware.Sensor
import android.hardware.SensorManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.PowerManager
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import `in`.tylo.rakshak.core.I18n
import `in`.tylo.rakshak.core.Speed
import `in`.tylo.rakshak.core.SpeedCfg
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/*
 * Android ऐप का साझा आधार: भंडारण (केवल फोन में), लॉग, भाषा, अनुमतियों की स्थिति, सूचना-चैनल, और स्क्रीन के रंग।
 * नाम, संपर्क और चिकित्सा जानकारी केवल इसी फोन की SharedPreferences में रहती है, किसी सर्वर पर नहीं जाती।
 */

data class Contact(val n: String, val p: String, val r: String, val sms: Boolean, val call: Boolean) {
    /** संपर्क के नंबर वेब-ऐप में 10 अंकों में सहेजे जाते हैं (6-9 से शुरू) */
    val tel: String get() = "+91$p"
    val label: String get() = n.ifEmpty { p }
}

data class Profile(
    val name: String, val vehicle: String, val blood: String, val med: String,
    val people: Int, val fuel: String, val contacts: List<Contact>,
) {
    val active: List<Contact> get() = contacts.filter { it.p.isNotEmpty() }

    companion object {
        fun parse(j: JSONObject?): Profile {
            val o = j ?: JSONObject()
            val cs = o.optJSONArray("contacts") ?: JSONArray()
            val list = (0 until cs.length()).mapNotNull { i ->
                val c = cs.optJSONObject(i) ?: return@mapNotNull null
                Contact(c.optString("n").trim(), c.optString("p").trim(), c.optString("r").trim(), c.optBoolean("sms", true), c.optBoolean("call", true))
            }
            return Profile(
                o.optString("name").trim(), if (o.optString("vehicle") == "car") "car" else "bike", o.optString("blood"), o.optString("med").trim(),
                o.optInt("people", 1).coerceIn(1, 8), o.optString("fuel"), list,
            )
        }
    }
}

object Store {
    private fun p(c: Context) = c.applicationContext.getSharedPreferences("rakshak", Context.MODE_PRIVATE)

    /** परीक्षण मोड शुरू से चालू; बंद करना केवल दो बार पक्का करने के बाद (setTestMode में confirm=2) */
    fun testMode(c: Context) = p(c).getBoolean("testMode", true)
    fun setTestMode(c: Context, on: Boolean) = p(c).edit().putBoolean("testMode", on).apply()
    fun autoGuard(c: Context) = p(c).getBoolean("autoGuard", false)
    fun setAutoGuard(c: Context, on: Boolean) = p(c).edit().putBoolean("autoGuard", on).apply()

    /** चुनी भाषा; न चुनी हो तो फोन की भाषा (हमारी 5 में से), वरना हिंदी */
    fun lang(c: Context): String {
        val l = p(c).getString("lang", null)
        val codes = Lang.i18n(c).langs
        if (l != null && l in codes) return l
        return I18n.fromLocale(Locale.getDefault().toLanguageTag(), codes) ?: "hi"
    }
    fun setLang(c: Context, l: String) = p(c).edit().putString("lang", l).apply()

    fun profile(c: Context): Profile = Profile.parse(p(c).getString("profile", null)?.let { runCatching { JSONObject(it) }.getOrNull() })
    fun setProfile(c: Context, j: JSONObject) = p(c).edit().putString("profile", j.toString()).apply()

    /** तेज़ गति की चेतावनी की सेटिंग (वेब-ऐप की सेटिंग से आती है; न हो तो बाइक 60, कार 80, राजमार्ग पर कार 100) */
    fun speed(c: Context): SpeedCfg {
        val j = p(c).getString("speed", null)?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return Speed.DEFAULTS
        return Speed.normalize(j.opt("on"), j.opt("bike"), j.opt("car"), j.opt("carNh"))
    }
    fun setSpeed(c: Context, j: JSONObject) = p(c).edit().putString("speed", j.toString()).apply()

    fun asked(c: Context, k: String) = p(c).getBoolean("asked_$k", false)
    fun setAsked(c: Context, k: String) = p(c).edit().putBoolean("asked_$k", true).apply()

    fun lastHelp(c: Context): JSONObject? = p(c).getString("lastHelp", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
    fun setLastHelp(c: Context, j: JSONObject) = p(c).edit().putString("lastHelp", j.toString()).apply()

    internal fun raw(c: Context) = p(c)
}

/** ऐप से वेब-ऐप तक घटनाएँ (RakshakNativePlugin इन्हें JavaScript तक भेजता है) */
object Bus {
    @Volatile var sink: ((String, JSONObject) -> Unit)? = null
    private val local = mutableListOf<(String, JSONObject) -> Unit>()

    fun emit(ev: String, data: JSONObject) {
        try { sink?.invoke(ev, data) } catch (_: Exception) { }
        val ls = synchronized(local) { local.toList() }
        ls.forEach { runCatching { it(ev, data) } }
    }
    fun on(f: (String, JSONObject) -> Unit) = synchronized(local) { local.add(f) }
    fun off(f: (String, JSONObject) -> Unit) = synchronized(local) { local.remove(f) }
}

/** लॉग: वेब-ऐप वाले ढाँचे में ({at, type, k, v}), ताकि लॉग-स्क्रीन उसे चुनी भाषा में दिखा सके */
object NLog {
    private const val MAX = 300
    private val lock = Any()

    fun iso(ms: Long = System.currentTimeMillis()): String =
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date(ms))

    fun add(c: Context, type: String, key: String, v: JSONObject? = null) {
        val e = JSONObject().put("at", iso()).put("type", type).put("k", key).put("v", v ?: JSONObject.NULL).put("src", "android")
        synchronized(lock) {
            val old = all(c)
            val out = JSONArray().put(e)
            for (i in 0 until minOf(old.length(), MAX - 1)) out.put(old.get(i))
            Store.raw(c).edit().putString("log", out.toString()).apply()
        }
        Bus.emit("log", e)
    }

    fun all(c: Context): JSONArray = Store.raw(c).getString("log", null)?.let { runCatching { JSONArray(it) }.getOrNull() } ?: JSONArray()
    fun clear(c: Context) = synchronized(lock) { Store.raw(c).edit().remove("log").apply() }
}

/** वेब-ऐप के vars का ढाँचा: {k: कुंजी, v: मान} (अनुवाद दिखाते समय होता है) */
fun kv(key: String, v: JSONObject? = null): JSONObject = JSONObject().put("k", key).apply { if (v != null) put("v", v) }
fun jo(vararg p: Pair<String, Any?>): JSONObject = JSONObject().apply { p.forEach { put(it.first, it.second ?: JSONObject.NULL) } }

object Lang {
    @Volatile private var inst: I18n? = null

    /** ऐप के शब्द: src/i18n.js से बनी i18n.json (build के समय assets में) */
    fun i18n(c: Context): I18n = inst ?: synchronized(this) {
        inst ?: I18n(c.assets.open("i18n.json").bufferedReader(Charsets.UTF_8).use { it.readText() }).also { inst = it }
    }

    fun t(c: Context, key: String, vars: Map<String, Any?>? = null): String = i18n(c).t(Store.lang(c), key, vars)
}

object Perms {
    fun has(c: Context, p: String) = ContextCompat.checkSelfPermission(c, p) == PackageManager.PERMISSION_GRANTED

    fun hasLoc(c: Context) = has(c, Manifest.permission.ACCESS_FINE_LOCATION)
    fun hasBg(c: Context) = if (Build.VERSION.SDK_INT >= 29) has(c, Manifest.permission.ACCESS_BACKGROUND_LOCATION) else hasLoc(c)
    fun hasSensor(c: Context) = (c.getSystemService(Context.SENSOR_SERVICE) as SensorManager).getDefaultSensor(Sensor.TYPE_ACCELEROMETER) != null
    fun hasAct(c: Context) = if (Build.VERSION.SDK_INT >= 29) has(c, Manifest.permission.ACTIVITY_RECOGNITION) else true
    fun hasMic(c: Context) = has(c, Manifest.permission.RECORD_AUDIO)
    fun hasNotif(c: Context) = NotificationManagerCompat.from(c).areNotificationsEnabled() &&
        (Build.VERSION.SDK_INT < 33 || has(c, Manifest.permission.POST_NOTIFICATIONS))
    fun hasSms(c: Context) = has(c, Manifest.permission.SEND_SMS)
    fun hasCall(c: Context) = has(c, Manifest.permission.CALL_PHONE)
    fun hasPhoneState(c: Context) = has(c, Manifest.permission.READ_PHONE_STATE)
    fun hasBt(c: Context) = if (Build.VERSION.SDK_INT >= 31)
        has(c, Manifest.permission.BLUETOOTH_SCAN) && has(c, Manifest.permission.BLUETOOTH_ADVERTISE) && has(c, Manifest.permission.BLUETOOTH_CONNECT)
    else hasLoc(c)
    fun btOn(c: Context): Boolean = runCatching { (c.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter?.isEnabled == true }.getOrDefault(false)
    fun hasFsi(c: Context) = if (Build.VERSION.SDK_INT >= 34) (c.getSystemService(NotificationManager::class.java)).canUseFullScreenIntent() else true
    fun hasBatt(c: Context) = (c.getSystemService(Context.POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(c.packageName)
    /** अपने-आप SMS और कॉल लागू हैं या नहीं: फोन में SIM-सुविधा हो, और यह full संस्करण हो (lite में SMS और कॉल की अनुमति ही नहीं) */
    fun hasTelephony(c: Context) = !BuildConfig.LITE && c.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)

    /** हर अनुमति: ok (मिली), no (नहीं), na (इस फोन या Android में लागू नहीं) */
    fun status(c: Context): JSONObject {
        fun s(ok: Boolean, applies: Boolean = true) = if (!applies) "na" else if (ok) "ok" else "no"
        return jo(
            "loc" to s(hasLoc(c)),
            "bg" to s(hasBg(c), Build.VERSION.SDK_INT >= 29),
            "sens" to s(hasSensor(c)),
            "act" to s(hasAct(c), Build.VERSION.SDK_INT >= 29),
            "mic" to s(hasMic(c)),
            "notif" to s(hasNotif(c)),
            "sms" to s(hasSms(c), hasTelephony(c)),
            "phone" to s(hasCall(c) && hasPhoneState(c), hasTelephony(c)),
            "bt" to s(hasBt(c), Build.VERSION.SDK_INT >= 31),
            "btOn" to s(btOn(c)),
            "fsi" to s(hasFsi(c), Build.VERSION.SDK_INT >= 34),
            "batt" to s(hasBatt(c)),
        )
    }

    fun requiredOk(c: Context) = hasLoc(c) && hasBg(c) && hasSensor(c)
}

object Net {
    fun online(c: Context): Boolean = runCatching {
        val cm = c.getSystemService(ConnectivityManager::class.java)
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }.getOrDefault(false)
}

object Notif {
    const val CH_GUARD = "guard"
    const val CH_ALARM = "alarm2"
    const val CH_NEAR = "near"
    const val ID_GUARD = 11
    const val ID_ALARM = 12
    const val ID_RV = 13
    const val ID_NEAR = 14
    const val ID_LITE = 15

    fun channels(c: Context) {
        val nm = c.getSystemService(NotificationManager::class.java)
        val alarmAttrs = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
        nm.createNotificationChannel(NotificationChannel(CH_GUARD, Lang.t(c, "n_ch_guard"), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        nm.createNotificationChannel(NotificationChannel(CH_ALARM, Lang.t(c, "n_ch_alarm"), NotificationManager.IMPORTANCE_HIGH).apply {
            setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), alarmAttrs)
            enableVibration(true); vibrationPattern = longArrayOf(0, 600, 300, 600)
            lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
        })
        nm.createNotificationChannel(NotificationChannel(CH_NEAR, Lang.t(c, "n_ch_near"), NotificationManager.IMPORTANCE_HIGH).apply {
            setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION), alarmAttrs)
            enableVibration(true); vibrationPattern = longArrayOf(0, 500, 200, 500, 200, 500)
            lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
        })
    }
}

/** स्क्रीन के रंग: वेब-ऐप (index.html :root) वाले ही */
object Ui {
    /** Android 15 (SDK 35) में ऐप स्क्रीन के किनारे तक बनता है: ऊपर-नीचे की पट्टियों जितनी जगह छोड़ो, ताकि लिखावट उनके नीचे न छिपे */
    fun edge(v: View) {
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(v) { view, ins ->
            val b = ins.getInsets(androidx.core.view.WindowInsetsCompat.Type.systemBars() or androidx.core.view.WindowInsetsCompat.Type.displayCutout())
            view.setPadding(b.left, b.top, b.right, b.bottom)
            androidx.core.view.WindowInsetsCompat.CONSUMED
        }
    }

    val BG = Color.parseColor("#F7F1E3")
    val CARD = Color.parseColor("#FFFBF2")
    val LINE = Color.parseColor("#E6DCC8")
    val DARK = Color.parseColor("#13202B")
    val SOFT = Color.parseColor("#4A5561")
    val ACCENT = Color.parseColor("#B83A0B")
    val ON_ACCENT = Color.parseColor("#FFF8F2")
    val AMBER = Color.parseColor("#F2B33D")
    val OK = Color.parseColor("#1F6B45")
    val OK_BG = Color.parseColor("#DCEFE2")
    val YELLOW_BG = Color.parseColor("#FDEFC4")
    val YELLOW_INK = Color.parseColor("#5A3E00")
    val WARN_BG = Color.parseColor("#FBE3D6")

    fun dp(c: Context, v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), c.resources.displayMetrics).toInt()

    fun text(c: Context, s: String, sp: Float = 17f, color: Int = DARK, bold: Boolean = false, center: Boolean = false): TextView = TextView(c).apply {
        text = s; setTextSize(TypedValue.COMPLEX_UNIT_SP, sp); setTextColor(color)
        if (bold) setTypeface(typeface, Typeface.BOLD)
        if (center) gravity = Gravity.CENTER
        setLineSpacing(0f, 1.2f)
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(c, 8) }
    }

    fun round(color: Int, radiusDp: Int, c: Context, stroke: Int? = null) = GradientDrawable().apply {
        setColor(color); cornerRadius = dp(c, radiusDp).toFloat(); if (stroke != null) setStroke(dp(c, 2), stroke)
    }

    /** हर बटन कम से कम 56dp ऊँचा (48 पिक्सल के नियम से ऊपर) */
    fun button(c: Context, s: String, bg: Int, fg: Int, stroke: Int? = null, big: Boolean = false, onClick: (View) -> Unit): Button = Button(c).apply {
        text = s; isAllCaps = false; setTextColor(fg); setTextSize(TypedValue.COMPLEX_UNIT_SP, if (big) 21f else 18f)
        setTypeface(typeface, Typeface.BOLD)
        background = round(bg, 14, c, stroke)
        minHeight = dp(c, if (big) 72 else 56); minimumHeight = minHeight
        setPadding(dp(c, 14), dp(c, 10), dp(c, 14), dp(c, 10))
        stateListAnimator = null
        setOnClickListener(onClick)
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(c, 6); bottomMargin = dp(c, 6) }
    }

    fun card(c: Context, bg: Int = CARD): LinearLayout = LinearLayout(c).apply {
        orientation = LinearLayout.VERTICAL
        background = round(bg, 16, c, LINE)
        setPadding(dp(c, 16), dp(c, 14), dp(c, 16), dp(c, 10))
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(c, 12) }
    }
}
