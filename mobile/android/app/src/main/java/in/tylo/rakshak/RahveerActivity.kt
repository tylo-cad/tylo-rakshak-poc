package `in`.tylo.rakshak

import android.annotation.SuppressLint
import android.app.Activity
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.telecom.TelecomManager
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.ScrollView
import androidx.core.app.NotificationCompat
import `in`.tylo.rakshak.core.Helplines
import `in`.tylo.rakshak.core.JsMath
import `in`.tylo.rakshak.core.Road
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** राहवीर स्क्रीन खोलना: full-screen intent वाली सूचना (लॉक-स्क्रीन पर), और ऐप सामने हो तो सीधे */
object Rahveer {
    fun open(c: Context) {
        val P = Store.profile(c)
        val full = PendingIntent.getActivity(c, 51, Intent(c, RahveerActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val body = Lang.t(c, "rv_notif_body", mapOf("name" to P.name.ifEmpty { Lang.t(c, "rv_no_name") }, "b" to P.blood.ifEmpty { Lang.t(c, "rv_unknown") }))
        val b = NotificationCompat.Builder(c, Notif.CH_ALARM)
            .setSmallIcon(R.drawable.ic_stat_rakshak)
            .setContentTitle(Lang.t(c, "rv_notif_title"))
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(full)
            .setOngoing(true)
        if (Perms.hasFsi(c)) b.setFullScreenIntent(full, true)
        runCatching { c.getSystemService(NotificationManager::class.java).notify(Notif.ID_RV, b.build()) }
        try { c.startActivity(Intent(c, RahveerActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { }
        NLog.add(c, "rv", "ev_rv_open")
    }
}

/**
 * लॉक-स्क्रीन पर राहवीर स्क्रीन: स्क्रीन जगी रहती है, हर 5 सेकंड आवाज़ और कंपन, जब तक कोई "मैं मदद कर रहा/रही हूँ" न दबाए।
 * केवल इसी स्क्रीन के बटन काम करते हैं; फोन का बाकी हिस्सा लॉक रहता है (keyguard हटाया नहीं जाता)।
 */
class RahveerActivity : Activity() {
    private val h = Handler(Looper.getMainLooper())
    private var acked: Long? = null
    private lateinit var root: LinearLayout
    private val onBus: (String, JSONObject) -> Unit = { ev, _ -> if (ev == "help") h.post { render() } }
    private fun t(k: String, v: Map<String, Any?>? = null) = Lang.t(this, k, v)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setShowWhenLocked(true); setTurnScreenOn(true)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val sv = ScrollView(this).apply { setBackgroundColor(Ui.BG) }
        root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(Ui.dp(context, 16), Ui.dp(context, 18), Ui.dp(context, 16), Ui.dp(context, 24)) }
        sv.addView(root)
        setContentView(sv); Ui.edge(sv)
        render()
        Bus.on(onBus)
        Tts.say(this, t("rv_speak"))
        h.post(pulse)
    }

    private val pulse = object : Runnable {
        override fun run() { if (acked == null) { Sound.pulse(this@RahveerActivity); h.postDelayed(this, 5000) } }
    }

    private fun section(title: String): LinearLayout = Ui.card(this).also { it.addView(Ui.text(this, title, 19f, Ui.DARK, bold = true)); root.addView(it) }

    private fun render() {
        root.removeAllViews()
        val P = Store.profile(this)
        val help = Store.lastHelp(this)
        root.addView(Ui.text(this, t("rv_alert_h"), 22f, Ui.ACCENT, bold = true))
        root.addView(Ui.text(this, t("rv_locked"), 14f, Ui.SOFT))
        root.addView(Ui.text(this, P.name.ifEmpty { t("rv_no_name") }, 28f, Ui.DARK, bold = true))
        root.addView(Ui.text(this, t("rv_blood") + " " + P.blood.ifEmpty { t("rv_unknown") }, 19f, Ui.DARK, bold = true))
        root.addView(Ui.text(this, t("rv_med") + " " + P.med.ifEmpty { t("rv_none") }, 17f, Ui.DARK))
        val a = acked
        if (a == null) root.addView(Ui.button(this, t("rv_ack"), Ui.AMBER, Ui.DARK, big = true) { ack() })
        else root.addView(Ui.text(this, t("rv_ack_done", mapOf("t" to SimpleDateFormat("HH:mm:ss", Locale.US).format(Date(a)))), 17f, Ui.OK, bold = true))

        // परिवार के पहले 2 संपर्क
        for (ct in P.active.take(2)) root.addView(Ui.button(this, t("rv_family", mapOf("n" to ct.label)), Ui.CARD, Ui.DARK, Ui.LINE) { call(ct.tel) })

        // आपात नंबर: सड़क के हिसाब से (राष्ट्रीय राजमार्ग पर 1033 सबसे ऊपर); केवल एक-टैप डायल
        val cls = help?.optString("cls", "unknown") ?: "unknown"
        val hl = section(t("hl_h"))
        for (id in Helplines.forRoadClass(cls)) {
            val line = Helplines.ALL.getValue(id)
            hl.addView(Ui.button(this, t(line.key), if (id == "1033") Ui.AMBER else if (id == "108") Ui.ACCENT else Ui.DARK,
                if (id == "1033") Ui.DARK else Ui.ON_ACCENT) { dial(line.num) })
            if (id == "112") hl.addView(Ui.text(this, t("els_note"), 13f, Ui.SOFT))
        }
        if (cls == "expressway") hl.addView(Ui.text(this, t("expwy_note"), 14f, Ui.SOFT))

        places(help, "hosp", t("hosp_h"), "hosp_none")
        places(help, "police", t("pol_h"), "pol_none")

        val rv = section(t("rv_helper_h"))
        listOf("rv_p1", "rv_p2", "rv_p3").forEach { rv.addView(Ui.text(this, t(it), 15f, Ui.SOFT)) }
        rv.addView(Ui.button(this, t("rv_blood_need") + " " + t("rv_rakt"), Ui.CARD, Ui.DARK, Ui.LINE) { open(Helplines.ERAKTKOSH) })
        rv.addView(Ui.text(this, t("rv_src"), 13f, Ui.SOFT))
        root.addView(Ui.text(this, t("osm_credit"), 13f, Ui.SOFT))
        root.addView(Ui.button(this, t("rv_exit"), Ui.CARD, Ui.DARK, Ui.LINE) { exit() })
    }

    private fun places(help: JSONObject?, key: String, title: String, noneKey: String) {
        val box = section(title)
        val arr: JSONArray? = help?.optJSONArray(key)
        when {
            help == null || help.isNull("lat") -> box.addView(Ui.text(this, t("msg_loc_na"), 15f, Ui.SOFT))
            arr == null && help.optBoolean("placesFailed") -> box.addView(Ui.text(this, t(if (key == "hosp") "hosp_fail" else "pol_fail"), 15f, Ui.SOFT))
            arr == null -> box.addView(Ui.text(this, t(if (key == "hosp") "hosp_wait" else "pol_wait"), 15f, Ui.SOFT))
            arr.length() == 0 -> box.addView(Ui.text(this, t(noneKey), 15f, Ui.SOFT))
            else -> for (i in 0 until arr.length()) {
                val f = arr.getJSONObject(i)
                val name = f.optString("name").ifEmpty { t("hosp_noname") }
                val km = JsMath.toFixedStr(f.optDouble("dist") / 1000, 1)
                box.addView(Ui.text(this, name + " · " + t("hosp_dist", mapOf("d" to km)) + (if (f.optBoolean("er")) " · " + t("hosp_er") else ""), 16f, Ui.DARK, bold = true))
                val tel = Road.telHref(f.optString("phone"))
                if (tel.isNotEmpty()) box.addView(Ui.button(this, t("hosp_call"), Ui.DARK, Ui.ON_ACCENT) { dial(tel.removePrefix("tel:")) })
                val lat = f.optDouble("lat"); val lon = f.optDouble("lon")
                box.addView(Ui.button(this, t("hosp_route"), Ui.CARD, Ui.DARK, Ui.LINE) {
                    open("https://www.google.com/maps/dir/?api=1&destination=${JsMath.toFixedStr(lat, 6)},${JsMath.toFixedStr(lon, 6)}")
                })
            }
        }
        if (key == "hosp") box.addView(Ui.text(this, t("hosp_note"), 13f, Ui.SOFT))
    }

    private fun ack() {
        if (acked != null) return
        acked = System.currentTimeMillis()
        h.removeCallbacks(pulse)
        Tts.stop()
        NLog.add(this, "rv_ack", "ev_rv_ack", jo("t" to SimpleDateFormat("HH:mm:ss", Locale.US).format(Date(acked!!))))
        render()
    }

    /** परिवार को: सीधी कॉल (एक इंसान ने दबाया); अनुमति न हो तो डायलर */
    @SuppressLint("MissingPermission")
    private fun call(tel: String) {
        if (Perms.hasCall(this)) runCatching { getSystemService(TelecomManager::class.java).placeCall(Uri.fromParts("tel", tel, null), Bundle()); return }
        dial(tel)
    }

    /** 112, 108, 1033 और अस्पताल: केवल डायलर में नंबर भरता है, कॉल इंसान खुद दबाए */
    private fun dial(num: String) = runCatching { startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$num"))) }

    private fun open(url: String) = runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }

    private fun exit() {
        h.removeCallbacks(pulse)
        getSystemService(NotificationManager::class.java).cancel(Notif.ID_RV)
        finish()
    }

    @Deprecated("Deprecated in Java")
    override fun onResume() { super.onResume(); LiteSend.onOurScreen(this) }
    override fun onPause() { LiteSend.onOurScreenGone(this); super.onPause() }
    override fun onStop() { LiteSend.onOurScreenHidden(); super.onStop() }

    override fun onBackPressed() { /* लॉक-स्क्रीन पर गलती से बंद न हो; "राहवीर मोड बंद करें" से बंद होता है */ }

    override fun onDestroy() {
        Bus.off(onBus)
        h.removeCallbacksAndMessages(null)
        super.onDestroy()
    }
}
