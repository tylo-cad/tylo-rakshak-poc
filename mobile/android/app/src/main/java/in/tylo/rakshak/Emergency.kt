package `in`.tylo.rakshak

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.CallLog
import android.telecom.TelecomManager
import android.telephony.PhoneStateListener
import android.telephony.SmsManager
import android.telephony.SubscriptionManager
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import `in`.tylo.rakshak.core.AudioCues
import `in`.tylo.rakshak.core.DetEvent
import `in`.tylo.rakshak.core.Helplines
import `in`.tylo.rakshak.core.JsMath
import `in`.tylo.rakshak.core.Message
import `in`.tylo.rakshak.core.MsgInput
import `in`.tylo.rakshak.core.SmsParts
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * गिनती पूरी होने (या "अभी मदद भेजें") के बाद: जगह, संदेश, राहवीर स्क्रीन, एक गाड़ी के कई फोन में अगुआ,
 * फिर संपर्कों को अपने-आप SMS और बारी-बारी कॉल। बिना नेटवर्क के Bluetooth पर SOS संकेत।
 * 112, 108 और दूसरे आपात नंबर कभी अपने-आप डायल नहीं होते (केवल एक-टैप, इंसान दबाए)।
 */
object Emergency {
    @Volatile var crashAtSec = 0L
    private val ex = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    fun dispatch(c: Context, e: DetEvent.Crash?, src: JSONObject?, kind: String, bonus: Int) {
        val app = c.applicationContext
        ex.execute { runCatching { run(app, e, kind, bonus) }.onFailure { android.util.Log.e("Rakshak", "dispatch", it) } }
    }

    private fun run(c: Context, e: DetEvent.Crash?, kind: String, bonus: Int) {
        val test = Store.testMode(c)
        val P = Store.profile(c)
        val lang = Store.lang(c)
        val I = Lang.i18n(c)
        val now = System.currentTimeMillis()
        val cl = GuardService.inst?.crashLoc(now.toDouble())
        var note: Pair<String, Map<String, Any?>?>? = null
        if (cl == null) NLog.add(c, "gps", "ev_n_no_loc")
        else {
            val s = JsMath.round(cl.ageS)
            if (cl.method == "weak") note = "msg_weak" to mapOf("s" to s) else if (!cl.fresh) note = "msg_stale" to mapOf("s" to s)
        }
        if (cl != null && lang != "en") Lookup.prefetchRoad(c, cl.lat, cl.lon, "en") // अंग्रेज़ी पैराग्राफ के लिए सड़क अंग्रेज़ी में
        val look = cl?.let { Lookup.road(c, it.lat, it.lon, lang, 6000) }
        val lookEn = if (cl != null && lang != "en") Lookup.road(c, cl.lat, cl.lon, "en", 2500) else null
        val sevEngine = e?.severity ?: 0L
        val sev = AudioCues.adjust(sevEngine, bonus)
        if (e != null) NLog.add(c, "sev", "ev_n_sev", jo("a" to sevEngine, "b" to bonus, "c" to sev))
        val msg = Message.compose(I, MsgInput(
            lang = lang, kind = kind, test = test, smsPrefix = test,
            name = P.name, vehicle = e?.vehicle ?: P.vehicle, people = P.people, fuel = P.fuel, blood = P.blood, med = P.med,
            countdown = e?.countdown ?: 15, lat = cl?.lat, lon = cl?.lon, acc = cl?.acc, note = note,
            place = look?.road?.place ?: "", addr = look?.addr ?: "", time = Message.fmtDateTime(now),
            placeEn = lookEn?.road?.place ?: "",
        ))
        val help = jo(
            "kind" to kind, "msg" to msg, "at" to NLog.iso(now), "test" to test, "sev" to sev,
            "lat" to cl?.lat, "lon" to cl?.lon, "acc" to cl?.acc, "place" to (look?.road?.place ?: ""), "short" to (look?.road?.short ?: ""),
            "addr" to (look?.addr ?: ""), "cls" to (look?.road?.cls ?: "unknown"), "hosp" to null, "police" to null,
        )
        Store.setLastHelp(c, help)
        Bus.emit("help", help)
        main.post { Rahveer.open(c) }

        // अस्पताल और थाने: राहवीर स्क्रीन के लिए (संदेश रुकता नहीं)
        if (cl != null) ex.execute {
            val pl = Lookup.places(c, cl.lat, cl.lon, lang, 12_000)
            val h = Store.lastHelp(c) ?: return@execute
            if (h.optString("at") != help.optString("at")) return@execute
            h.put("hosp", pl?.let { facilities(it.hosp) } ?: JSONObject.NULL).put("police", pl?.let { facilities(it.police) } ?: JSONObject.NULL)
                .put("placesFailed", pl == null)
            Store.setLastHelp(c, h)
            Bus.emit("help", h)
        }

        // एक गाड़ी में कई रक्षक फोन: केवल अगुआ भेजे; पुष्टि न आए तो अगला
        val send = Ble.awaitTurn(c, crashAtSec, sev.toInt(), cl?.lat, cl?.lon)
        if (send) {
            Ble.markSent(c)
            val smsTo = P.active.filter { it.sms && !Helplines.isEmergencyNumber(it.p) }
            if (!Perms.hasSms(c) || smsTo.isEmpty()) NLog.add(c, "sms", "ev_n_sms_off") else SmsSender.start(c, smsTo, msg)
            val callTo = P.active.filter { it.call && !Helplines.isEmergencyNumber(it.p) }
            if (!Perms.hasCall(c) || callTo.isEmpty()) NLog.add(c, "call", "ev_n_call_off")
            else {
                val voice = Lang.t(c, if (test) "call_voice_test" else "call_voice", mapOf("name" to P.name.ifEmpty { I.t(lang, "msg_user") }))
                main.postDelayed({ CallChain.start(c, callTo, voice) }, 8000) // पहले SMS निकल जाएँ
            }
        }
        if (!Net.online(c)) {
            NLog.add(c, "ble", "ev_n_relay")
            Ble.startSos(c, crashAtSec, sev.toInt(), cl?.lat, cl?.lon)
        }
    }

    private fun facilities(l: List<`in`.tylo.rakshak.core.Facility>) = JSONArray().apply {
        l.forEach { put(jo("name" to it.name, "lat" to it.lat, "lon" to it.lon, "dist" to it.dist, "phone" to it.phone, "er" to it.emergency)) }
    }
}

/**
 * अपने-आप SMS: SmsManager के कई हिस्से (multipart), हर हिस्से का "गया" और "पहुँचा" लॉग में।
 * न जाए तो हर 30 सेकंड फिर कोशिश, 10 मिनट तक। दो SIM हों तो पहले SMS वाला (default) SIM, फिर दूसरा।
 */
object SmsSender {
    const val SENT = "in.tylo.rakshak.SMS_SENT"
    const val DELIV = "in.tylo.rakshak.SMS_DELIV"
    private const val RETRY_MS = 30_000L
    private const val GIVE_UP_MS = 10 * 60_000L

    private class Job(val id: Int, val to: Contact, val text: String, val startMs: Long) {
        var attempt = 0
        var parts = 0
        var ok = 0
        var failed = false
        var done = false
        var delivered = 0
        var retryPending = false
    }

    private val jobs = HashMap<Int, Job>()
    private val main = Handler(Looper.getMainLooper())
    private var nextId = 1

    fun start(c: Context, to: List<Contact>, text: String) = main.post {
        for (ct in to) {
            val j = Job(nextId++, ct, text, System.currentTimeMillis())
            jobs[j.id] = j
            send(c, j)
        }
    }

    @SuppressLint("MissingPermission")
    private fun subIds(c: Context): List<Int> {
        val def = SubscriptionManager.getDefaultSmsSubscriptionId()
        val active = runCatching {
            if (!Perms.hasPhoneState(c)) emptyList()
            else c.getSystemService(SubscriptionManager::class.java).activeSubscriptionInfoList?.map { it.subscriptionId } ?: emptyList()
        }.getOrDefault(emptyList())
        return (listOf(def).filter { it != SubscriptionManager.INVALID_SUBSCRIPTION_ID } + active).distinct()
    }

    private fun manager(c: Context, attempt: Int): SmsManager {
        val ids = subIds(c)
        val base = if (Build.VERSION.SDK_INT >= 31) c.getSystemService(SmsManager::class.java) else @Suppress("DEPRECATION") SmsManager.getDefault()
        if (ids.isEmpty()) return base
        val id = ids[attempt % ids.size]
        return if (Build.VERSION.SDK_INT >= 31) base.createForSubscriptionId(id) else @Suppress("DEPRECATION") SmsManager.getSmsManagerForSubscriptionId(id)
    }

    private fun send(c: Context, j: Job) {
        j.ok = 0; j.failed = false; j.retryPending = false
        val tm = c.getSystemService(TelephonyManager::class.java)
        if (tm.simState != TelephonyManager.SIM_STATE_READY) { fail(c, j, kv("sms_e_nosim")); return }
        try {
            val sm = manager(c, j.attempt)
            val parts = sm.divideMessage(j.text)
            j.parts = parts.size
            val sent = ArrayList<PendingIntent>(); val deliv = ArrayList<PendingIntent>()
            for (i in parts.indices) {
                val rq = j.id * 1000 + j.attempt * 50 + i
                sent.add(PendingIntent.getBroadcast(c, rq, Intent(c, ActionReceiver::class.java).setAction(SENT).putExtra("job", j.id).putExtra("try", j.attempt),
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
                deliv.add(PendingIntent.getBroadcast(c, 500_000 + rq, Intent(c, ActionReceiver::class.java).setAction(DELIV).putExtra("job", j.id),
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            }
            sm.sendMultipartTextMessage(j.to.tel, null, parts, sent, deliv)
        } catch (ex: Exception) {
            fail(c, j, kv("sms_e_other", jo("c" to (ex.javaClass.simpleName))))
        }
    }

    /** ActionReceiver से: हर हिस्से का नतीजा */
    fun onSent(c: Context, id: Int, attempt: Int, result: Int) = main.post {
        val j = jobs[id] ?: return@post
        if (j.done || attempt != j.attempt) return@post
        if (result == android.app.Activity.RESULT_OK) {
            j.ok++
            if (j.ok >= j.parts) {
                j.done = true
                NLog.add(c, "sms", "ev_n_sms_sent", jo("n" to j.to.label, "p" to SmsParts.count(j.text)))
            }
        } else if (!j.failed) {
            j.failed = true
            val e = when (result) {
                SmsManager.RESULT_ERROR_NO_SERVICE -> kv("sms_e_nosvc")
                SmsManager.RESULT_ERROR_RADIO_OFF -> kv("sms_e_radio")
                else -> kv("sms_e_other", jo("c" to result))
            }
            fail(c, j, e)
        }
    }

    fun onDelivered(c: Context, id: Int) = main.post {
        val j = jobs[id] ?: return@post
        j.delivered++
        if (j.delivered == 1) NLog.add(c, "sms", "ev_n_sms_deliv", jo("n" to j.to.label))
    }

    private fun fail(c: Context, j: Job, e: JSONObject) {
        if (j.retryPending || j.done) return
        if (System.currentTimeMillis() - j.startMs + RETRY_MS > GIVE_UP_MS) {
            j.done = true
            NLog.add(c, "sms", "ev_n_sms_giveup", jo("n" to j.to.label))
            return
        }
        NLog.add(c, "sms", "ev_n_sms_fail", jo("n" to j.to.label, "e" to e))
        j.retryPending = true
        main.postDelayed({ if (!j.done) { j.attempt++; send(c, j) } }, RETRY_MS)
    }
}

/**
 * SMS के बाद संपर्कों को बारी-बारी कॉल (CALL_PHONE), स्पीकर चालू। कोई उठा ले तो क्रम रुकता है।
 * Android में कोई साधारण ऐप चलती कॉल में "उठी या नहीं" उसी पल नहीं जान सकता। इसलिए: कॉल खत्म होने पर
 * कॉल-लॉग की अवधि देखी जाती है (0 से ज़्यादा = उठी)। कॉल 2 मिनट से लंबी चले तो उठी मानी जाती है।
 * कॉल बीच में काटी नहीं जाती (उठी हुई कॉल कट न जाए)। ईमानदार सीमा: ऐप चलती कॉल के अंदर आवाज़ नहीं डाल सकता,
 * इसलिए बोला गया संदेश फोन के स्पीकर पर बजता है।
 */
object CallChain {
    private val main = Handler(Looper.getMainLooper())
    private var queue = listOf<Contact>()
    private var idx = 0
    private var cur: Contact? = null
    private var placedAt = 0L
    private var offAt = 0L
    private var sawOff = false
    private var running = false
    private var voice = ""
    private var stateCb: Any? = null

    fun start(c: Context, to: List<Contact>, voiceText: String) {
        if (running) return
        running = true; queue = to; idx = 0; voice = voiceText
        listen(c)
        next(c)
    }

    private fun stop(c: Context) {
        running = false; cur = null
        main.removeCallbacksAndMessages(null)
        unlisten(c)
        speaker(c, false)
    }

    @SuppressLint("MissingPermission")
    private fun next(c: Context) {
        main.removeCallbacksAndMessages(null)
        if (!running) return
        if (idx >= queue.size) { NLog.add(c, "call", "ev_n_call_done"); stop(c); return }
        val ct = queue[idx++]
        if (Helplines.isEmergencyNumber(ct.p)) { next(c); return }
        cur = ct; sawOff = false; placedAt = System.currentTimeMillis()
        NLog.add(c, "call", "ev_n_call", jo("n" to ct.label))
        try {
            val extras = Bundle().apply { putBoolean(TelecomManager.EXTRA_START_CALL_WITH_SPEAKERPHONE, true) }
            c.getSystemService(TelecomManager::class.java).placeCall(Uri.fromParts("tel", ct.tel, null), extras)
        } catch (_: Exception) {
            NLog.add(c, "call", "ev_n_call_no", jo("n" to ct.label)); main.postDelayed({ next(c) }, 2000); return
        }
        // 20 सेकंड में कॉल शुरू ही न हो (नेटवर्क नहीं), तो अगला
        main.postDelayed({ if (running && cur === ct && !sawOff) { NLog.add(c, "call", "ev_n_call_no", jo("n" to ct.label)); next(c) } }, 20_000)
    }

    private fun onState(c: Context, state: Int) = main.post {
        val ct = cur ?: return@post
        if (!running) return@post
        when (state) {
            TelephonyManager.CALL_STATE_OFFHOOK -> if (!sawOff) {
                sawOff = true; offAt = System.currentTimeMillis()
                speaker(c, true)
                // बोला गया संदेश: 8 सेकंड बाद, फिर हर 15 सेकंड (फोन के स्पीकर पर)
                val say = object : Runnable {
                    override fun run() { if (running && cur === ct && sawOff) { Tts.say(c, voice, AudioAttributes.USAGE_VOICE_COMMUNICATION); main.postDelayed(this, 15_000) } }
                }
                main.postDelayed(say, 8000)
                main.postDelayed({ if (running && cur === ct) { NLog.add(c, "call", "ev_n_call_long", jo("n" to ct.label)); stop(c) } }, 120_000)
            }
            TelephonyManager.CALL_STATE_IDLE -> if (sawOff) {
                sawOff = false
                Tts.stop()
                main.removeCallbacksAndMessages(null)
                main.postDelayed({ judge(c, ct) }, 1500) // कॉल-लॉग लिखे जाने का समय
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun judge(c: Context, ct: Contact) {
        if (!running || cur !== ct) return
        if (!Perms.hasCallLog(c)) { NLog.add(c, "call", "ev_n_call_unk", jo("n" to ct.label)); main.postDelayed({ next(c) }, 3000); return }
        val dur = runCatching {
            c.contentResolver.query(CallLog.Calls.CONTENT_URI, arrayOf(CallLog.Calls.NUMBER, CallLog.Calls.DURATION, CallLog.Calls.DATE),
                "${CallLog.Calls.TYPE}=? AND ${CallLog.Calls.DATE}>=?", arrayOf(CallLog.Calls.OUTGOING_TYPE.toString(), (placedAt - 5000).toString()),
                "${CallLog.Calls.DATE} DESC")?.use { cur ->
                var d: Long? = null
                while (cur.moveToNext()) {
                    val num = cur.getString(0)?.filter { it.isDigit() } ?: ""
                    if (num.endsWith(ct.p)) { d = cur.getLong(1); break }
                }
                d
            }
        }.getOrNull()
        if (dur != null && dur > 0) { NLog.add(c, "call", "ev_n_call_ans", jo("n" to ct.label)); stop(c) }
        else { NLog.add(c, "call", "ev_n_call_no", jo("n" to ct.label)); main.postDelayed({ next(c) }, 3000) }
    }

    @Suppress("DEPRECATION")
    private fun listen(c: Context) {
        val tm = c.getSystemService(TelephonyManager::class.java)
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                if (!Perms.hasPhoneState(c)) return
                val cb = object : TelephonyCallback(), TelephonyCallback.CallStateListener {
                    override fun onCallStateChanged(state: Int) { onState(c, state) }
                }
                tm.registerTelephonyCallback(c.mainExecutor, cb); stateCb = cb
            } else {
                val l = object : PhoneStateListener() { override fun onCallStateChanged(state: Int, phoneNumber: String?) { onState(c, state) } }
                tm.listen(l, PhoneStateListener.LISTEN_CALL_STATE); stateCb = l
            }
        } catch (_: Exception) { }
    }

    @Suppress("DEPRECATION")
    private fun unlisten(c: Context) {
        val tm = c.getSystemService(TelephonyManager::class.java)
        runCatching {
            val s = stateCb
            if (Build.VERSION.SDK_INT >= 31 && s is TelephonyCallback) tm.unregisterTelephonyCallback(s)
            else if (s is PhoneStateListener) tm.listen(s, PhoneStateListener.LISTEN_NONE)
        }
        stateCb = null
    }

    /** स्पीकर: जहाँ Android अनुमति दे */
    @Suppress("DEPRECATION")
    private fun speaker(c: Context, on: Boolean) = runCatching {
        val am = c.getSystemService(AudioManager::class.java)
        if (Build.VERSION.SDK_INT >= 31) {
            if (on) am.availableCommunicationDevices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }?.let { am.setCommunicationDevice(it) }
            else am.clearCommunicationDevice()
        } else am.isSpeakerphoneOn = on
    }
}
