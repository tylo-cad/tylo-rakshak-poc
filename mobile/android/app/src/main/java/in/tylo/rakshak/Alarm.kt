package `in`.tylo.rakshak

import android.app.Activity
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.media.ToneGenerator
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.view.Gravity
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.app.NotificationCompat
import `in`.tylo.rakshak.core.AudioCues
import `in`.tylo.rakshak.core.DetEvent
import `in`.tylo.rakshak.core.I18n
import org.json.JSONObject
import java.util.Locale

/**
 * अलार्म: गिनती service में चलती है (स्क्रीन न खुले तब भी पूरी होती है)।
 * गिनती पहचान-इंजन से: 15 सेकंड, कार में 20, बिल्कुल बेहलचल हो तो 10।
 * लॉक-स्क्रीन पर पूरी स्क्रीन (full-screen intent), ALARM stream पूरी आवाज़ पर, लगातार कंपन, बोलकर चेतावनी।
 */
object Alarm {
    @Volatile var active = false; private set
    @Volatile var startedAt = 0L; private set
    @Volatile var left = 0; private set
    var e: DetEvent.Crash? = null; private set
    private var src: JSONObject? = null
    private var impactWall = 0L
    private val helpWords = LinkedHashSet<String>()
    private val main = Handler(Looper.getMainLooper())
    private var fsiLogged = false
    private val tick = object : Runnable {
        override fun run() {
            val c = appCtx ?: return
            if (!active) return
            left -= 1
            if (left <= 0) { finish(c, "timeout"); return }
            Sound.beepOnce()
            postNotif(c)
            Bus.emit("alarm", state())
            main.postDelayed(this, 1000)
        }
    }
    private var appCtx: Context? = null

    fun state(): JSONObject = jo("active" to active, "left" to left, "total" to (e?.countdown ?: 0))

    fun start(c0: Context, ev: DetEvent.Crash, from: JSONObject) {
        if (active) return
        val c = c0.applicationContext
        appCtx = c
        active = true; e = ev; src = from; left = ev.countdown
        startedAt = System.currentTimeMillis()
        impactWall = startedAt - (ev.t - ev.impactT).toLong()
        synchronized(helpWords) { helpWords.clear() }
        fsiLogged = false
        Emergency.crashAtSec = impactWall / 1000
        Sound.start(c)
        Tts.say(c, Lang.t(c, "alarm_speak", mapOf("n" to left)))
        val loc = GuardService.inst?.crashLoc(System.currentTimeMillis().toDouble())
        Ble.crashStart(c, Emergency.crashAtSec, ev.severity.toInt(), loc?.lat, loc?.lon)
        postNotif(c, first = true)
        try { c.startActivity(Intent(c, AlarmActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { }
        NLog.add(c, "alarm", "ev_n_alarm")
        Bus.emit("alarm", state())
        main.postDelayed(tick, 1000)
    }

    private fun stopAll(c: Context) {
        main.removeCallbacks(tick)
        Sound.stop(c)
        Tts.stop()
        c.getSystemService(NotificationManager::class.java).cancel(Notif.ID_ALARM)
    }

    fun cancel(c0: Context, how: JSONObject) {
        if (!active) return
        val c = c0.applicationContext
        stopAll(c)
        active = false
        AudioCheck.discard()
        Ble.crashCancel(c)
        GuardService.inst?.resetDetector()
        NLog.add(c, "cancel", "ev_cancel", jo("how" to how))
        Bus.emit("alarm", state())
    }

    fun finish(c0: Context, why: String) {
        if (!active) return
        val c = c0.applicationContext
        stopAll(c)
        active = false
        val secs = JsMath1.fixed1((System.currentTimeMillis() - impactWall) / 1000.0)
        NLog.add(c, "alert", if (why == "timeout") "ev_alert_to" else "ev_alert_user", jo("s" to secs))
        val words = synchronized(helpWords) { helpWords.toList() }
        val bonus = AudioCues.bonus(AudioCheck.cues, words.isNotEmpty())
        GuardService.inst?.resetDetector()
        Bus.emit("alarm", state())
        Emergency.dispatch(c, e, src, if (why == "timeout") "crash_auto" else "crash_now", bonus)
    }

    /** अलार्म के दौरान सुने गए मदद के शब्द ("बचाओ", "help", "मदद"): केवल गंभीरता में जुड़ते हैं */
    fun addHelpWords(c: Context, words: List<String>) {
        val fresh = synchronized(helpWords) { words.filter { helpWords.add(it) } }
        if (fresh.isNotEmpty()) NLog.add(c, "words", "ev_n_words", jo("w" to fresh.joinToString(", ")))
    }

    private fun postNotif(c: Context, first: Boolean = false) {
        val full = PendingIntent.getActivity(c, 31, Intent(c, AlarmActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val cancel = PendingIntent.getBroadcast(c, 32, Intent(c, ActionReceiver::class.java).setAction(ActionReceiver.ALARM_CANCEL),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val send = PendingIntent.getBroadcast(c, 33, Intent(c, ActionReceiver::class.java).setAction(ActionReceiver.ALARM_SEND),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val b = NotificationCompat.Builder(c, Notif.CH_ALARM)
            .setSmallIcon(R.drawable.ic_stat_rakshak)
            .setContentTitle(Lang.t(c, "alarm_h") + " · " + left)
            .setContentText(Lang.t(c, "notif_alarm", mapOf("n" to left)))
            .setStyle(NotificationCompat.BigTextStyle().bigText(Lang.t(c, "notif_alarm", mapOf("n" to left))))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true).setOnlyAlertOnce(!first).setAutoCancel(false)
            .setContentIntent(full)
            .addAction(0, Lang.t(c, "alarm_cancel"), cancel)
            .addAction(0, Lang.t(c, "send_now"), send)
        if (Perms.hasFsi(c)) b.setFullScreenIntent(full, true)
        else if (!fsiLogged) { fsiLogged = true; NLog.add(c, "alarm", "ev_n_fsi_na") }
        runCatching { c.getSystemService(NotificationManager::class.java).notify(Notif.ID_ALARM, b.build()) }
    }
}

private object JsMath1 {
    fun fixed1(x: Double) = `in`.tylo.rakshak.core.JsMath.toFixedStr(x, 1)
}

/** अलार्म की आवाज़ (ALARM stream, पूरी आवाज़) और कंपन; राहवीर स्क्रीन की हर 5 सेकंड वाली छोटी आवाज़ */
object Sound {
    private var player: MediaPlayer? = null
    private var oldVol = -1
    private var tone: ToneGenerator? = null
    private val alarmAttrs = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()

    private fun vibrator(c: Context): Vibrator? = if (Build.VERSION.SDK_INT >= 31)
        c.getSystemService(VibratorManager::class.java)?.defaultVibrator
    else @Suppress("DEPRECATION") (c.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator)

    private fun ensureTone() {
        if (tone == null) tone = runCatching { ToneGenerator(AudioManager.STREAM_ALARM, ToneGenerator.MAX_VOLUME) }.getOrNull()
    }

    fun start(c: Context) {
        stop(c)
        val am = c.getSystemService(AudioManager::class.java)
        // ALARM stream पूरी आवाज़ पर (साइलेंट मोड में भी, जहाँ Android अनुमति दे); अलार्म के बाद पुरानी आवाज़ वापस
        runCatching { oldVol = am.getStreamVolume(AudioManager.STREAM_ALARM); am.setStreamVolume(AudioManager.STREAM_ALARM, am.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0) }
        val uri = RingtoneManager.getActualDefaultRingtoneUri(c, RingtoneManager.TYPE_ALARM) ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
        player = runCatching {
            MediaPlayer().apply { setAudioAttributes(alarmAttrs); setDataSource(c, uri); isLooping = true; prepare(); start() }
        }.getOrNull()
        if (player == null) ensureTone() // अलार्म-धुन न हो (जैसे emulator), तो हर सेकंड तेज़ बीप
        runCatching {
            @Suppress("DEPRECATION")
            vibrator(c)?.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 800, 400), 0), alarmAttrs)
        }
    }

    fun beepOnce() { if (player == null) { ensureTone(); runCatching { tone?.startTone(ToneGenerator.TONE_CDMA_EMERGENCY_RINGBACK, 600) } } }

    fun stop(c: Context) {
        runCatching { player?.stop() }; runCatching { player?.release() }; player = null
        runCatching { tone?.release() }; tone = null
        runCatching { vibrator(c)?.cancel() }
        if (oldVol >= 0) { runCatching { c.getSystemService(AudioManager::class.java).setStreamVolume(AudioManager.STREAM_ALARM, oldVol, 0) }; oldVol = -1 }
    }

    /** राहवीर: छोटी तेज़ आवाज़ और कंपन */
    /** छोटा कंपन (गति-चेतावनी, रात की सलाह) */
    fun buzz(c: Context, pattern: LongArray) { runCatching { vibrator(c)?.vibrate(VibrationEffect.createWaveform(pattern, -1)) } }

    fun pulse(c: Context) {
        ensureTone()
        runCatching { tone?.startTone(ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD, 500) }
        runCatching {
            @Suppress("DEPRECATION")
            vibrator(c)?.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 300, 120, 300), -1), alarmAttrs)
        }
    }
}

/** बोलकर चेतावनी: चुनी भाषा की आवाज़ फोन में न हो, तो चुपचाप छोड़ देना (वेब-ऐप जैसा) */
object Tts {
    private var tts: TextToSpeech? = null
    private var ready = false
    private var pending: Pair<String, Int>? = null
    private var langOk = false

    fun say(c: Context, text: String, usage: Int = AudioAttributes.USAGE_ALARM) {
        val e = tts
        if (e == null) {
            pending = text to usage
            tts = TextToSpeech(c.applicationContext) { st ->
                ready = st == TextToSpeech.SUCCESS
                if (ready) {
                    setLang(c)
                    pending?.let { speak(it.first, it.second) }
                }
                pending = null
            }
        } else if (ready) { setLang(c); speak(text, usage) } else pending = text to usage
    }

    private var curLang: String? = null
    private fun setLang(c: Context) {
        val l = Store.lang(c)
        if (l == curLang) return
        val r = runCatching { tts?.setLanguage(Locale(l, "IN")) ?: TextToSpeech.LANG_NOT_SUPPORTED }.getOrDefault(TextToSpeech.LANG_NOT_SUPPORTED)
        langOk = r != TextToSpeech.LANG_MISSING_DATA && r != TextToSpeech.LANG_NOT_SUPPORTED
        curLang = l
    }

    private fun speak(text: String, usage: Int) {
        if (!langOk) return
        runCatching {
            tts?.setAudioAttributes(AudioAttributes.Builder().setUsage(usage).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "rk")
        }
    }

    fun stop() { runCatching { tts?.stop() } }
}

/** "मैं ठीक हूँ" पहचानने का नियम: वेब-ऐप (app.js cancelRegex) वाला ही */
object VoiceRules {
    fun cancelRegex(I: I18n, lang: String): Regex {
        val words = (I.t(lang, "cancel_words").split('|') + I.t("hi", "cancel_words").split('|'))
            .map { it.trim() }.filter { it.isNotEmpty() }.map { Regex.escape(it) }
        val common = I.commonCancel.joinToString("|")
        return Regex("(${words.joinToString("|")})|\\b($common)\\b", RegexOption.IGNORE_CASE)
    }

    fun helpWords(I: I18n, lang: String): List<String> =
        (I.t(lang, "help_words").split('|') + I.t("en", "help_words").split('|') + I.t("hi", "help_words").split('|')).map { it.trim() }.filter { it.isNotEmpty() }.distinct()
}

/** लॉक-स्क्रीन पर पूरी स्क्रीन वाला अलार्म */
class AlarmActivity : Activity() {
    private val h = Handler(Looper.getMainLooper())
    private lateinit var count: TextView
    private lateinit var listen: TextView
    private var sr: SpeechRecognizer? = null
    private var stopped = false
    private fun t(k: String, v: Map<String, Any?>? = null) = Lang.t(this, k, v)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setShowWhenLocked(true); setTurnScreenOn(true)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (!Alarm.active) { finish(); return }
        val e = Alarm.e
        val sv = ScrollView(this).apply { setBackgroundColor(Ui.ACCENT); isFillViewport = true }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER
            setPadding(Ui.dp(context, 20), Ui.dp(context, 24), Ui.dp(context, 20), Ui.dp(context, 24))
        }
        sv.addView(root)
        root.addView(Ui.text(this, t("alarm_h"), 28f, Ui.ON_ACCENT, bold = true, center = true))
        if (e != null) {
            val parts = mutableListOf(t(if (e.vehicle == "car") "veh_car" else "veh_bike"), t("why_g", mapOf("g" to e.peakG)), t("why_tilt", mapOf("d" to e.tiltDeg)),
                t("why_sev", mapOf("s" to TK1(GuardService.SEV[e.severityLabel] ?: "sev_mid"))))
            if (e.still) parts.add(t("why_still"))
            root.addView(Ui.text(this, parts.joinToString(" · "), 16f, Ui.ON_ACCENT, center = true))
        }
        count = Ui.text(this, Alarm.left.toString(), 110f, Ui.ON_ACCENT, bold = true, center = true)
        root.addView(count)
        root.addView(Ui.text(this, t("alarm_sub"), 18f, Ui.ON_ACCENT, center = true))
        root.addView(Ui.button(this, t("alarm_cancel"), Ui.ON_ACCENT, Ui.ACCENT, big = true) { Alarm.cancel(this, kv("how_btn")); finish() })
        listen = Ui.text(this, t("listen_say"), 16f, Ui.ON_ACCENT, center = true)
        root.addView(listen)
        root.addView(Ui.button(this, t("send_now"), Ui.DARK, Ui.ON_ACCENT) { Alarm.finish(this, "user_send"); finish() })
        setContentView(sv); Ui.edge(sv)
        h.post(ui)
        startListening()
    }

    private val ui = object : Runnable {
        override fun run() {
            if (!Alarm.active) { finish(); return }
            count.text = maxOf(0, Alarm.left).toString()
            h.postDelayed(this, 250)
        }
    }

    // आवाज़ से रद्द: चुनी भाषा में (हो सके तो बिना इंटरनेट)। साथ में मदद के शब्द, जो केवल गंभीरता में जुड़ते हैं।
    private fun startListening() {
        if (!Perms.hasMic(this) || !SpeechRecognizer.isRecognitionAvailable(this)) { listen.text = t("listen_na"); return }
        val I = Lang.i18n(this); val lang = Store.lang(this)
        val re = VoiceRules.cancelRegex(I, lang)
        val help = VoiceRules.helpWords(I, lang)
        val r = runCatching { SpeechRecognizer.createSpeechRecognizer(this) }.getOrNull() ?: run { listen.text = t("listen_na"); return }
        sr = r
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, I.speechTag(lang))
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
        fun heard(b: Bundle?) {
            val txt = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.joinToString(" ")?.trim().orEmpty()
            if (txt.isEmpty()) return
            listen.text = t("listen_heard", mapOf("t" to txt))
            AudioCues.findHelpWords(txt, help).takeIf { it.isNotEmpty() }?.let { Alarm.addHelpWords(this, it) }
            if (re.containsMatchIn(txt)) { Alarm.cancel(this, kv("how_voice", jo("t" to txt))); finish() }
        }
        r.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) { listen.text = t("listen_on") }
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onError(error: Int) { again() }
            override fun onResults(results: Bundle?) { heard(results); again() }
            override fun onPartialResults(partialResults: Bundle?) { heard(partialResults) }
            override fun onEvent(eventType: Int, params: Bundle?) {}
            fun again() { if (!stopped && Alarm.active) h.postDelayed({ if (!stopped && Alarm.active) runCatching { r.startListening(intent) } }, 400) }
        })
        runCatching { r.startListening(intent) }.onFailure { listen.text = t("listen_na") }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { /* अलार्म केवल बटन या आवाज़ से रुकता है */ }

    override fun onDestroy() {
        stopped = true
        h.removeCallbacksAndMessages(null)
        runCatching { sr?.destroy() }
        super.onDestroy()
    }
}

/** अनुवाद के अंदर अनुवाद ({k: कुंजी}) */
private fun TK1(k: String) = `in`.tylo.rakshak.core.TK(k)
