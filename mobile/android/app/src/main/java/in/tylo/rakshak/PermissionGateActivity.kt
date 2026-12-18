package `in`.tylo.rakshak

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.ScrollView

/**
 * अनुमति-द्वार: ऐप यहीं से खुलता है। एक बार में एक अनुमति, एक पंक्ति के कारण के साथ, और केवल "अनुमति दें" बटन।
 * ज़रूरी: सटीक लोकेशन, हर समय लोकेशन, गति-सेंसर। इनके बिना रक्षक आगे नहीं बढ़ता।
 * बाकी वैकल्पिक: न मिलें तो होम पर पीली चेतावनी, साथ में "अभी चालू करें"।
 * सेटिंग का "अनुमतियाँ जाँचें" इसे दोबारा खोलता है (reopen), और होम की चेतावनी किसी एक अनुमति (k) के लिए।
 */
class PermissionGateActivity : Activity() {

    private class Step(
        val k: String,
        val required: Boolean,
        val perms: List<String>,
        val applies: (Context) -> Boolean,
        val granted: (Context) -> Boolean,
    )

    private val steps = listOf(
        Step("loc", true, listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), { true }, Perms::hasLoc),
        Step("bg", true, if (Build.VERSION.SDK_INT >= 29) listOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION) else emptyList(), { Build.VERSION.SDK_INT >= 29 }, Perms::hasBg),
        Step("sens", true, emptyList(), { true }, Perms::hasSensor),
        Step("act", false, if (Build.VERSION.SDK_INT >= 29) listOf(Manifest.permission.ACTIVITY_RECOGNITION) else emptyList(), { Build.VERSION.SDK_INT >= 29 }, Perms::hasAct),
        Step("mic", false, listOf(Manifest.permission.RECORD_AUDIO), { true }, Perms::hasMic),
        Step("notif", false, if (Build.VERSION.SDK_INT >= 33) listOf(Manifest.permission.POST_NOTIFICATIONS) else emptyList(), { true }, Perms::hasNotif),
        Step("sms", false, listOf(Manifest.permission.SEND_SMS), Perms::hasTelephony, Perms::hasSms),
        Step("phone", false, listOf(Manifest.permission.CALL_PHONE, Manifest.permission.READ_PHONE_STATE, Manifest.permission.READ_CALL_LOG), Perms::hasTelephony,
            { c -> Perms.hasCall(c) && Perms.hasPhoneState(c) }),
        Step("bt", false, if (Build.VERSION.SDK_INT >= 31) listOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_ADVERTISE, Manifest.permission.BLUETOOTH_CONNECT) else emptyList(),
            { Build.VERSION.SDK_INT >= 31 }, Perms::hasBt),
        Step("fsi", false, emptyList(), { Build.VERSION.SDK_INT >= 34 }, Perms::hasFsi),
        Step("batt", false, emptyList(), { true }, Perms::hasBatt),
    )

    private var queue = listOf<Step>()
    private var i = 0
    private var denied = false
    private var waitingSettings = false
    private var reopen = false
    private var asked = false
    private lateinit var root: LinearLayout

    private fun t(k: String, v: Map<String, Any?>? = null) = Lang.t(this, k, v)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Notif.channels(this)
        reopen = intent.getBooleanExtra("reopen", false)
        val only = intent.getStringExtra("k")
        queue = if (only != null) steps.filter { it.k == only && it.applies(this) }
        else steps.filter { it.applies(this) && !it.granted(this) && (it.required || reopen || !Store.asked(this, it.k)) }
        if (queue.isEmpty() && !reopen) { openApp(); return }
        val sv = ScrollView(this).apply { setBackgroundColor(Ui.BG); isFillViewport = true }
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_VERTICAL
            setPadding(Ui.dp(context, 20), Ui.dp(context, 28), Ui.dp(context, 20), Ui.dp(context, 28))
        }
        sv.addView(root)
        setContentView(sv); Ui.edge(sv)
        render()
    }

    override fun onResume() {
        super.onResume()
        if (waitingSettings) { waitingSettings = false; afterAsk() }
        else if (::root.isInitialized && i < queue.size && denied && queue[i].granted(this)) next()
    }

    private fun render() {
        root.removeAllViews()
        root.addView(Ui.text(this, t("g_title"), 24f, Ui.DARK, bold = true))
        if (i >= queue.size) { renderSummary(); return }
        val s = queue[i]
        if (i == 0 && !denied) root.addView(Ui.text(this, t("g_sub"), 16f, Ui.SOFT))
        val card = Ui.card(this)
        card.addView(Ui.text(this, t("g_step", mapOf("i" to i + 1, "n" to queue.size)) + " · " + t(if (s.required) "g_required" else "g_optional"), 14f,
            if (s.required) Ui.ACCENT else Ui.SOFT, bold = true))
        card.addView(Ui.text(this, t("g_${s.k}_h"), 22f, Ui.DARK, bold = true))
        card.addView(Ui.text(this, t("g_${s.k}_why"), 17f, Ui.DARK))
        if (s.k == "sens" && !s.granted(this)) {
            card.addView(Ui.text(this, t("g_sens_na"), 17f, Ui.ACCENT, bold = true))
        } else if (denied) {
            card.addView(Ui.text(this, t(if (s.required) "g_need_req" else "g_denied"), 16f, Ui.YELLOW_INK, bold = true).apply {
                background = Ui.round(Ui.YELLOW_BG, 10, context); setPadding(Ui.dp(context, 10), Ui.dp(context, 8), Ui.dp(context, 10), Ui.dp(context, 8))
            })
            card.addView(Ui.button(this, t("g_allow"), Ui.ACCENT, Ui.ON_ACCENT) { ask() })
            card.addView(Ui.button(this, t("g_settings"), Ui.CARD, Ui.DARK, Ui.LINE) { openAppSettings() })
        } else {
            card.addView(Ui.button(this, t("g_allow"), Ui.ACCENT, Ui.ON_ACCENT, big = true) { ask() })
        }
        root.addView(card)
    }

    /** अंत में: हर अनुमति की स्थिति, और "ऐप खोलें" */
    private fun renderSummary() {
        val card = Ui.card(this)
        card.addView(Ui.text(this, t("g_summary"), 20f, Ui.DARK, bold = true))
        for (s in steps) {
            if (!s.applies(this)) continue
            val ok = s.granted(this)
            card.addView(Ui.text(this, (if (ok) "✓ " else "✗ ") + t("g_${s.k}_h") + " · " + t(if (ok) "g_ok" else "g_no") +
                (if (s.required) " · " + t("g_required") else ""), 16f, if (ok) Ui.OK else Ui.ACCENT, bold = !ok))
        }
        root.addView(card)
        root.addView(Ui.button(this, t("g_open_app"), Ui.DARK, Ui.BG, big = true) { openApp() })
    }

    private fun ask() {
        val s = queue[i]
        Store.setAsked(this, s.k)
        asked = true
        when {
            s.k == "sens" -> return
            s.k == "fsi" && Build.VERSION.SDK_INT >= 34 -> openSettings(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:$packageName")))
            s.k == "batt" -> openSettings(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")),
                Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            s.k == "notif" && Build.VERSION.SDK_INT < 33 -> openSettings(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
            s.perms.isNotEmpty() -> {
                // पहले से नामंज़ूर ("फिर मत पूछो") हो, तो Android खिड़की नहीं दिखाता: तब सीधे सेटिंग
                val blocked = denied && s.perms.none { shouldShowRequestPermissionRationale(it) }
                if (blocked) openAppSettings() else requestPermissions(s.perms.toTypedArray(), 7)
            }
            else -> next()
        }
    }

    private fun openSettings(vararg intents: Intent) {
        for (it in intents) {
            try { startActivity(it); waitingSettings = true; return } catch (_: Exception) { }
        }
        afterAsk()
    }

    private fun openAppSettings() {
        openSettings(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        afterAsk()
    }

    private fun afterAsk() {
        if (i >= queue.size) { render(); return }
        val s = queue[i]
        if (s.granted(this)) {
            NLog.add(this, "perm", "ev_perm_ok", jo("p" to kv("g_${s.k}_h")))
            next()
        } else if (s.required) { denied = true; render() }
        else next() // वैकल्पिक: होम पर पीली चेतावनी रहेगी
    }

    private fun next() {
        i++; denied = false
        if (i >= queue.size && !asked && !reopen) { openApp(); return }
        render()
    }

    private fun openApp() {
        if (reopen) { finish(); return }
        startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP))
        Transitions.sync(this)
        finish()
    }
}
