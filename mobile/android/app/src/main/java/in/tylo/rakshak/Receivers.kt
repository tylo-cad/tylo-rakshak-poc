package `in`.tylo.rakshak

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.google.android.gms.location.ActivityRecognition
import com.google.android.gms.location.ActivityTransition
import com.google.android.gms.location.ActivityTransitionRequest
import com.google.android.gms.location.ActivityTransitionResult
import com.google.android.gms.location.DetectedActivity

/** सूचना के बटन और SMS की स्थिति */
class ActionReceiver : BroadcastReceiver() {
    companion object {
        const val STOP_GUARD = "in.tylo.rakshak.STOP_GUARD"
        const val ALARM_CANCEL = "in.tylo.rakshak.ALARM_CANCEL"
        const val ALARM_SEND = "in.tylo.rakshak.ALARM_SEND"
    }

    override fun onReceive(c: Context, i: Intent) {
        when (i.action) {
            STOP_GUARD -> GuardService.stop(c)
            ALARM_CANCEL -> Alarm.cancel(c, kv("how_btn"))
            ALARM_SEND -> Alarm.finish(c, "user_send")
            SmsSender.SENT -> SmsSender.onSent(c, i.getIntExtra("job", -1), i.getIntExtra("try", 0), resultCode)
            SmsSender.DELIV -> SmsSender.onDelivered(c, i.getIntExtra("job", -1))
        }
    }
}

/** शारीरिक गतिविधि: "गाड़ी में है" का संकेत मिलते ही पहरा जल्दी चालू। गति वाला नियम (15 km/h, 12 सेकंड) वही रहता है। */
class TransitionReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        if (!ActivityTransitionResult.hasResult(i)) return
        val r = ActivityTransitionResult.extractResult(i) ?: return
        for (e in r.transitionEvents) {
            if (e.activityType != DetectedActivity.IN_VEHICLE) continue
            if (e.transitionType == ActivityTransition.ACTIVITY_TRANSITION_ENTER) {
                if (!Store.autoGuard(c) || !Perms.requiredOk(c) || GuardService.running) continue
                NLog.add(c, "vehicle", "ev_n_vehicle")
                GuardService.start(c, "vehicle")
            } else if (e.transitionType == ActivityTransition.ACTIVITY_TRANSITION_EXIT) {
                val g = GuardService.inst ?: continue
                if (g.autoStarted && g.mode == "DORMANT" && !Alarm.active) GuardService.stop(c)
            }
        }
    }
}

/** फोन दोबारा चालू होने पर "अपने-आप पहरा" का संकेत फिर से जोड़ना */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        if (i.action == Intent.ACTION_BOOT_COMPLETED || i.action == Intent.ACTION_MY_PACKAGE_REPLACED) Transitions.sync(c)
    }
}

object Transitions {
    private fun pi(c: Context): PendingIntent {
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
        return PendingIntent.getBroadcast(c, 21, Intent(c, TransitionReceiver::class.java).setAction("in.tylo.rakshak.TRANSITION"), flags)
    }

    /** "अपने-आप पहरा" चालू और अनुमति हो तो जोड़ना, वरना हटाना */
    @SuppressLint("MissingPermission")
    fun sync(c: Context) {
        val client = runCatching { ActivityRecognition.getClient(c) }.getOrNull() ?: return
        if (Store.autoGuard(c) && Perms.hasAct(c)) {
            val req = ActivityTransitionRequest(listOf(
                ActivityTransition.Builder().setActivityType(DetectedActivity.IN_VEHICLE).setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_ENTER).build(),
                ActivityTransition.Builder().setActivityType(DetectedActivity.IN_VEHICLE).setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_EXIT).build(),
            ))
            runCatching { client.requestActivityTransitionUpdates(req, pi(c)) }
        } else runCatching { client.removeActivityTransitionUpdates(pi(c)) }
    }
}

/**
 * फोन कंपनी के हिसाब से Auto-start और बैटरी सेटिंग। हर कंपनी की स्क्रीन का पता अलग है और बदलता रहता है,
 * इसलिए एक-एक करके कोशिश; कोई न खुले तो ऐप की अपनी सेटिंग।
 */
object Oem {
    private val AUTO = mapOf(
        "xiaomi" to listOf("com.miui.securitycenter/com.miui.permcenter.autostart.AutoStartManagementActivity"),
        "redmi" to listOf("com.miui.securitycenter/com.miui.permcenter.autostart.AutoStartManagementActivity"),
        "poco" to listOf("com.miui.securitycenter/com.miui.permcenter.autostart.AutoStartManagementActivity"),
        "oppo" to listOf("com.coloros.safecenter/.permission.startup.StartupAppListActivity", "com.coloros.safecenter/.startupapp.StartupAppListActivity",
            "com.oppo.safe/.permission.startup.StartupAppListActivity"),
        "realme" to listOf("com.coloros.safecenter/.permission.startup.StartupAppListActivity", "com.coloros.safecenter/.startupapp.StartupAppListActivity"),
        "vivo" to listOf("com.vivo.permissionmanager/.activity.BgStartUpManagerActivity", "com.iqoo.secure/.ui.phoneoptimize.AddWhiteListActivity"),
        "iqoo" to listOf("com.vivo.permissionmanager/.activity.BgStartUpManagerActivity", "com.iqoo.secure/.ui.phoneoptimize.AddWhiteListActivity"),
        "samsung" to listOf("com.samsung.android.lool/com.samsung.android.sm.battery.ui.BatteryActivity"),
        "oneplus" to listOf("com.oneplus.security/.chainlaunch.view.ChainLaunchAppListActivity"),
    )

    fun brand(): String = Build.MANUFACTURER.lowercase()

    /** what: auto (Auto-start) या batt (बैटरी)। खुल जाए तो true */
    fun open(c: Context, what: String): Boolean {
        val tries = mutableListOf<Intent>()
        if (what == "auto") {
            val b = brand()
            AUTO.entries.firstOrNull { b.contains(it.key) }?.value?.forEach { cn ->
                ComponentName.unflattenFromString(cn)?.let { tries.add(Intent().setComponent(it)) }
            }
        } else if (what == "bt") {
            tries.add(Intent(Settings.ACTION_BLUETOOTH_SETTINGS))
        } else {
            // छूट पहले से मिली हो तो Android माँगने वाला पॉप-अप तुरंत बंद कर देता है (कुछ नहीं दिखता): तब सीधे बैटरी की सूची
            val pm = c.getSystemService(Context.POWER_SERVICE) as android.os.PowerManager
            if (!pm.isIgnoringBatteryOptimizations(c.packageName))
                tries.add(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${c.packageName}")))
            tries.add(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        }
        tries.add(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${c.packageName}")))
        for (it in tries) {
            try { c.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return it.action != Settings.ACTION_APPLICATION_DETAILS_SETTINGS } catch (_: Exception) { }
        }
        return false
    }
}
