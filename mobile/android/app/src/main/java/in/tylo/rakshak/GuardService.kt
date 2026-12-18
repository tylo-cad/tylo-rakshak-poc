package `in`.tylo.rakshak

import android.annotation.SuppressLint
import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.GnssStatus
import android.location.Location
import android.media.AudioAttributes
import android.location.LocationListener
import android.location.LocationManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import `in`.tylo.rakshak.core.AudioCues
import `in`.tylo.rakshak.core.CrashDetector
import `in`.tylo.rakshak.core.CrashLoc
import `in`.tylo.rakshak.core.DetEvent
import `in`.tylo.rakshak.core.Filtered
import `in`.tylo.rakshak.core.Fix
import `in`.tylo.rakshak.core.JsMath
import `in`.tylo.rakshak.core.LocationTracker
import `in`.tylo.rakshak.core.Sample
import `in`.tylo.rakshak.core.Speed
import `in`.tylo.rakshak.core.SpeedWarner
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedWriter
import java.io.File
import java.io.FileWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * पहरा: foreground service (location), स्क्रीन बंद होने पर भी।
 * accelerometer और gyroscope 100 Hz, वायुदाब केवल लॉग के लिए, Fused Location (PRIORITY_HIGH_ACCURACY),
 * उपग्रहों की गिनती (GPS, NavIC, Galileo, GLONASS, BeiDou), और पहचान-इंजन का Kotlin अनुवाद (core/Detector.kt)।
 * पहचान के नियम वही हैं जो src/detector.js में; यहाँ कोई नियम नहीं बदला जाता।
 */
class GuardService : Service(), SensorEventListener {

    companion object {
        const val ACT_START = "in.tylo.rakshak.GUARD_START"
        const val ACT_SIM = "in.tylo.rakshak.GUARD_SIM"
        const val ACT_REC_START = "in.tylo.rakshak.REC_START"
        const val ACT_REC_STOP = "in.tylo.rakshak.REC_STOP"
        const val ACT_REC_LABEL = "in.tylo.rakshak.REC_LABEL"
        private val SIM_TOKEN = Any()

        @Volatile var inst: GuardService? = null
        val running: Boolean get() = inst != null

        fun start(c: Context, reason: String, action: String = ACT_START, extras: Bundle? = null): Boolean {
            val i = Intent(c, GuardService::class.java).setAction(action).putExtra("reason", reason)
            if (extras != null) i.putExtras(extras)
            return try { ContextCompat.startForegroundService(c, i); true } catch (_: Exception) { false }
        }

        fun stop(c: Context) { c.stopService(Intent(c, GuardService::class.java)) }

        /** पहचान-इंजन के हिंदी कारण को अनुवाद-कुंजी में (वेब-ऐप app.js का reasonOf) */
        fun reasonOf(reason: String): JSONObject {
            Regex("^झटका ([\\d.]+)g, सीमा ([\\d.]+)g से कम").find(reason)?.let {
                return kv("rej_low", jo("g" to it.groupValues[1], "lim" to it.groupValues[2]))
            }
            val fixed = mapOf(
                "झटका है, पर न गिरना, न झुकाव" to "rej_nosig",
                "झटका और गिरना है, पर गति बनी रही और हलचल जारी" to "rej_moving",
                "GPS गति उपलब्ध नहीं" to "rej_nogps",
                "झटका है, पर गति अचानक नहीं गिरी" to "rej_nodrop",
            )
            return kv(fixed[reason] ?: "no_suspect")
        }

        val SEV = mapOf("गंभीर" to "sev_high", "मध्यम" to "sev_mid", "हल्की" to "sev_low")
    }

    private val main = Handler(Looper.getMainLooper())
    private lateinit var workThread: HandlerThread
    private lateinit var work: Handler
    private var fg = false
    private var det = CrashDetector("bike")
    private val trk = LocationTracker()
    private var sm: SensorManager? = null
    private var lm: LocationManager? = null
    private var fused: FusedLocationProviderClient? = null
    private var fusedCb: LocationCallback? = null
    private var lmListener: LocationListener? = null
    private var gnssCb: GnssStatus.Callback? = null
    private var bootWall = 0.0
    private var hzCount = 0
    private var lastNotifAt = 0L
    private val gyro = FloatArray(3)

    @Volatile var micType = false; private set
    @Volatile var autoStarted = false; private set
    @Volatile var hz = 0; private set
    @Volatile var lastG = 0.0; private set
    @Volatile var satsUsed = -1; private set
    @Volatile var satsSeen = -1; private set
    @Volatile var satsList = ""; private set
    @Volatile var pressure: Float? = null; private set
    @Volatile var simOn = false; private set
    private var rec: Recorder? = null
    @Volatile var lastRecFile: File? = null; private set

    val mode: String get() = det.mode

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        Notif.channels(this)
        workThread = HandlerThread("rakshak-guard").apply { start() }
        work = Handler(workThread.looper)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action ?: ACT_START
        if (!fg) {
            if (!startFg()) { stopSelf(); return START_NOT_STICKY }
            fg = true
            inst = this
            autoStarted = intent?.getStringExtra("reason") == "vehicle"
            setup()
            NLog.add(this, "guard", "ev_n_guard_on")
            nightCheck()
        }
        when (action) {
            ACT_SIM -> work.post { startSim() }
            ACT_REC_START -> work.post { recStart() }
            ACT_REC_STOP -> work.post { recStop() }
            ACT_REC_LABEL -> intent?.getStringExtra("label")?.let { l -> work.post { recLabel(l) } }
        }
        return START_STICKY
    }

    private fun startFg(): Boolean {
        val n = guardNotif()
        val loc = ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
        // माइक-प्रकार केवल तब, जब माइक की अनुमति हो (आवाज़-जाँच के लिए); पीछे से शुरू होने पर Android इसे रोक सकता है
        if (Perms.hasMic(this)) {
            try { ServiceCompat.startForeground(this, Notif.ID_GUARD, n, loc or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE); micType = true; return true } catch (_: Exception) { }
        }
        return try { ServiceCompat.startForeground(this, Notif.ID_GUARD, n, loc); micType = false; true } catch (_: Exception) { false }
    }

    @SuppressLint("MissingPermission")
    private fun setup() {
        det = CrashDetector(Store.profile(this).vehicle)
        bootWall = System.currentTimeMillis() - SystemClock.elapsedRealtime().toDouble()
        val s = getSystemService(Context.SENSOR_SERVICE) as SensorManager
        sm = s
        s.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)?.let { s.registerListener(this, it, 10_000, work) }
        s.getDefaultSensor(Sensor.TYPE_GYROSCOPE)?.let { s.registerListener(this, it, 10_000, work) }
        s.getDefaultSensor(Sensor.TYPE_PRESSURE)?.let { s.registerListener(this, it, SensorManager.SENSOR_DELAY_NORMAL, work) }
        val l = getSystemService(Context.LOCATION_SERVICE) as LocationManager
        lm = l
        if (Perms.hasLoc(this)) {
            startLocation(l)
            val cb = object : GnssStatus.Callback() {
                override fun onSatelliteStatusChanged(status: GnssStatus) = onGnss(status)
            }
            try { l.registerGnssStatusCallback(cb, work); gnssCb = cb } catch (_: Exception) { }
        }
        Ble.startScan(this, lowPower = true)
        main.post(ticker)
    }

    @SuppressLint("MissingPermission")
    private fun startLocation(l: LocationManager) {
        try {
            val f = LocationServices.getFusedLocationProviderClient(this)
            val req = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000).setMinUpdateIntervalMillis(500).build()
            val cb = object : LocationCallback() {
                override fun onLocationResult(r: LocationResult) { r.locations.forEach { onLoc(it) } }
            }
            f.requestLocationUpdates(req, cb, workThread.looper).addOnFailureListener { work.post { startLm(l) } }
            fused = f; fusedCb = cb
        } catch (_: Exception) {
            startLm(l) // Google Play services न हो तो सीधे GPS
        }
    }

    @SuppressLint("MissingPermission")
    private fun startLm(l: LocationManager) {
        if (lmListener != null) return
        val li = LocationListener { onLoc(it) }
        try { l.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, li, workThread.looper); lmListener = li } catch (_: Exception) { }
    }

    override fun onDestroy() {
        main.removeCallbacks(ticker)
        try { sm?.unregisterListener(this) } catch (_: Exception) { }
        try { fusedCb?.let { fused?.removeLocationUpdates(it) } } catch (_: Exception) { }
        try { lmListener?.let { lm?.removeUpdates(it) } } catch (_: Exception) { }
        try { gnssCb?.let { lm?.unregisterGnssStatusCallback(it) } } catch (_: Exception) { }
        Ble.stopScan(this)
        work.removeCallbacksAndMessages(null)
        val r = rec
        if (r != null) { rec = null; runCatching { lastRecFile = r.finish(); NLog.add(this, "rec", "ev_n_rec", jo("f" to lastRecFile?.name)) } }
        workThread.quitSafely()
        if (fg) NLog.add(this, "guard", "ev_n_guard_off")
        inst = null
        Bus.emit("status", jo("guard" to false))
        super.onDestroy()
    }

    // ---------- सेंसर (work thread) ----------
    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}

    override fun onSensorChanged(ev: SensorEvent) {
        val t = bootWall + ev.timestamp / 1e6
        when (ev.sensor.type) {
            Sensor.TYPE_ACCELEROMETER -> {
                hzCount++
                val x = ev.values[0].toDouble(); val y = ev.values[1].toDouble(); val z = ev.values[2].toDouble()
                val speed = synchronized(trk) { trk.speedKmh(System.currentTimeMillis().toDouble()) }
                val s = Sample(t, x, y, z, speed)
                lastG = CrashDetector.magnitudeG(s)
                rec?.sample(t, x, y, z, gyro, speed)
                if (!simOn && !Alarm.active) handle(det.push(s), kv("src_real"))
            }
            Sensor.TYPE_GYROSCOPE -> { gyro[0] = ev.values[0]; gyro[1] = ev.values[1]; gyro[2] = ev.values[2] }
            Sensor.TYPE_PRESSURE -> { pressure = ev.values[0]; rec?.baro(t, ev.values[0]) }
        }
    }

    private fun onLoc(l: Location) {
        val now = System.currentTimeMillis().toDouble()
        val r = synchronized(trk) {
            trk.add(Fix(l.latitude, l.longitude, if (l.hasAccuracy()) l.accuracy.toDouble() else null, if (l.hasSpeed()) l.speed.toDouble() else null, now))
        }
        if (!r.accepted && r.reason == "छलांग") NLog.add(this, "gps", "ev_gps_jump", jo("v" to r.impliedKmh))
        rec?.gps(now, l)
        speedCheck(now)
    }

    // ---------- तेज़ गति की चेतावनी (core/Speed.kt, वेब का src/speed.js जैसा; पहचान-इंजन से अलग) ----------
    private val speedW = SpeedWarner()
    @Volatile private var roadCls = "unknown"
    private var roadAt = 0.0

    private fun speedCheck(now: Double) {
        val cfg = Store.speed(this)
        if (!cfg.on || simOn || Alarm.active) { speedW.overSince = null; return }
        val prof = Store.profile(this)
        val v = speedNow()
        // कार: राष्ट्रीय राजमार्ग पर सीमा अलग, इसलिए तेज़ चलने पर सड़क का वर्ग (Nominatim, अधिकतम 1 मिनट में एक बार)
        if (prof.vehicle == "car" && v != null && v > cfg.car && now - roadAt > 60_000) {
            roadAt = now
            filtered()?.let { f -> Thread { Lookup.road(this, f.lat, f.lon, Store.lang(this), 8000)?.road?.cls?.let { roadCls = it } }.start() }
        }
        val lim = Speed.limitFor(cfg, prof.vehicle, roadCls)
        val w = speedW.push(now, v, lim) ?: return
        main.post {
            Tts.say(this, Lang.t(this, "speed_speak", mapOf("v" to w)), AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
            Sound.buzz(this, longArrayOf(0, 300, 150, 300, 150, 300))
            NLog.add(this, "speed", "ev_speed", jo("v" to w, "lim" to lim))
            Bus.emit("speed", jo("v" to w, "lim" to lim))
        }
    }

    /** रात 10 से सुबह 6 के बीच यात्रा (पहरा) शुरू हो, तो एक बार सलाह */
    private fun nightCheck() {
        if (!Store.speed(this).on || !Speed.isNight(java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY))) return
        main.postDelayed({
            Tts.say(this, Lang.t(this, "night_warn"), AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
            Sound.buzz(this, longArrayOf(0, 200, 100, 200))
            NLog.add(this, "night", "ev_night")
            Bus.emit("night", jo())
        }, 1500)
    }

    private fun onGnss(s: GnssStatus) {
        val seen = IntArray(8); val used = IntArray(8)
        for (i in 0 until s.satelliteCount) {
            val ty = s.getConstellationType(i).coerceIn(0, 7)
            seen[ty]++; if (s.usedInFix(i)) used[ty]++
        }
        // 1 GPS, 7 NavIC (IRNSS), 6 Galileo, 3 GLONASS, 5 BeiDou, 4 QZSS, 2 SBAS
        val order = listOf(1 to "GPS", 7 to "NavIC", 6 to "Galileo", 3 to "GLONASS", 5 to "BeiDou", 4 to "QZSS", 2 to "SBAS")
        satsList = order.filter { seen[it.first] > 0 }.joinToString(", ") { "${it.second} ${used[it.first]}/${seen[it.first]}" }
        satsUsed = used.sum(); satsSeen = seen.sum()
    }

    fun crashLoc(now: Double): CrashLoc? = synchronized(trk) { trk.crashLocation(now) }
    fun filtered(): Filtered? = synchronized(trk) { trk.filtered() }
    fun speedNow(): Double? = synchronized(trk) { trk.speedKmh(System.currentTimeMillis().toDouble()) }
    fun accNow(): Double? = synchronized(trk) { trk.stats(System.currentTimeMillis().toDouble()).acc }

    fun resetDetector() { work.post { det = CrashDetector(Store.profile(this).vehicle) } }

    // ---------- पहचान की घटनाएँ ----------
    private var candAt = 0L

    private fun handle(evts: List<DetEvent>, src: JSONObject) {
        for (e in evts) when (e) {
            is DetEvent.Armed -> NLog.add(this, "armed", "ev_armed", jo("src" to src))
            is DetEvent.Disarmed -> NLog.add(this, "disarmed", "ev_disarmed")
            is DetEvent.Candidate -> { candAt = System.currentTimeMillis(); AudioCheck.start(this) }
            is DetEvent.Rejected -> {
                AudioCheck.discard()
                NLog.add(this, "rejected", "ev_rejected", jo("g" to e.peakG, "why" to reasonOf(e.reason), "src" to src))
            }
            is DetEvent.Crash -> onCrash(e, src)
        }
    }

    private fun onCrash(e: DetEvent.Crash, src: JSONObject) {
        NLog.add(this, "crash", "ev_crash", jo("src" to src, "g" to e.peakG, "d" to e.tiltDeg, "n" to e.severity, "sev" to kv(SEV[e.severityLabel] ?: "sev_mid")))
        val now = System.currentTimeMillis().toDouble()
        crashLoc(now)?.let {
            val lang = Store.lang(this)
            Lookup.prefetch(this, it.lat, it.lon, lang)
            if (lang != "en") Lookup.prefetchRoad(this, it.lat, it.lon, "en")
        }
        // वायुदाब: झटके के समय और 10 सेकंड बाद (केवल संकेत, फ़ैसले में नहीं)
        val p0 = pressure
        if (p0 != null) main.postDelayed({
            val p1 = pressure
            if (p1 != null) NLog.add(this, "baro", "ev_n_baro", jo("p" to JsMath.toFixedStr(p0.toDouble(), 1), "q" to JsMath.toFixedStr(p1.toDouble(), 1)))
        }, 10_000)
        if (simOn) stopSim()
        if (!e.capped) main.post { Alarm.start(this, e, src) }
    }

    // ---------- परीक्षण: दुर्घटना-नमूना (केवल परीक्षण मोड) ----------
    private fun startSim() {
        if (!Store.testMode(this) || simOn || Alarm.active) return
        val tr = JSONObject(assets.open("sim_trace.json").bufferedReader().use { it.readText() })
        val samples = tr.getJSONArray("samples")
        val d = CrashDetector(tr.optString("vehicle", "bike"))
        simOn = true
        NLog.add(this, "sim", "ev_n_sim")
        val base = SystemClock.uptimeMillis() + 300
        val wall0 = System.currentTimeMillis() + 300.0
        var lastT = 0L
        for (i in 0 until samples.length()) {
            val o = samples.getJSONObject(i)
            val t = o.getDouble("t")
            lastT = t.toLong()
            work.postAtTime({
                if (simOn) {
                    val sp = if (o.isNull("speed")) null else o.getDouble("speed")
                    handle(d.push(Sample(wall0 + t, o.getDouble("ax"), o.getDouble("ay"), o.getDouble("az"), sp)), kv("lbl_crash"))
                }
            }, SIM_TOKEN, base + t.toLong())
        }
        work.postAtTime({ simOn = false }, SIM_TOKEN, base + lastT + 200)
    }

    private fun stopSim() { work.removeCallbacksAndMessages(SIM_TOKEN); simOn = false }

    // ---------- यात्रा रिकॉर्ड ----------
    private fun recStart() {
        if (rec != null) return
        rec = Recorder(this, Store.profile(this).vehicle)
    }

    private fun recStop() {
        val r = rec ?: return
        rec = null
        val f = r.finish()
        lastRecFile = f
        NLog.add(this, "rec", "ev_n_rec", jo("f" to f.name))
        Bus.emit("rec", jo("saved" to f.name))
    }

    private fun recLabel(l: String) { rec?.label(System.currentTimeMillis().toDouble(), l) }

    // ---------- हर सेकंड: स्थिति वेब-ऐप तक, हर 5 सेकंड सूचना ----------
    private val ticker = object : Runnable {
        override fun run() {
            hz = hzCount; hzCount = 0
            Bus.emit("status", statusJson())
            val now = System.currentTimeMillis()
            if (now - lastNotifAt >= 5000) {
                lastNotifAt = now
                runCatching { getSystemService(android.app.NotificationManager::class.java).notify(Notif.ID_GUARD, guardNotif()) }
            }
            main.postDelayed(this, 1000)
        }
    }

    fun statusJson(): JSONObject = jo(
        "guard" to true, "mode" to det.mode, "speed" to speedNow(), "acc" to accNow(), "g" to lastG, "hz" to hz,
        "sats" to jo("u" to satsUsed, "s" to satsSeen, "list" to satsList), "baro" to pressure?.toDouble(),
        "sim" to simOn, "auto" to autoStarted, "mic" to micType, "rec" to rec?.status(),
        "lastRec" to lastRecFile?.name,
    )

    private fun guardNotif(): Notification {
        val open = PendingIntent.getActivity(this, 41, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val stop = PendingIntent.getBroadcast(this, 42, Intent(this, ActionReceiver::class.java).setAction(ActionReceiver.STOP_GUARD),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val sp = if (fg) speedNow() else null
        val text = if (satsUsed >= 0 || sp != null)
            Lang.t(this, "n_guard_text", mapOf("u" to (if (satsUsed >= 0) satsUsed else "–"), "v" to (sp?.let { JsMath.round(it) } ?: "–")))
        else Lang.t(this, "n_guard_wait")
        return NotificationCompat.Builder(this, Notif.CH_GUARD)
            .setSmallIcon(R.drawable.ic_stat_rakshak)
            .setContentTitle(Lang.t(this, "n_guard_title"))
            .setContentText(text)
            .setOngoing(true).setOnlyAlertOnce(true).setSilent(true)
            .setContentIntent(open)
            .addAction(0, Lang.t(this, "n_stop"), stop)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }
}

/**
 * यात्रा रिकॉर्ड: data/traces वाले ढाँचे में (samples: t, ax, ay, az, speed), साथ में gyroscope, GPS, वायुदाब और निशान।
 * samples सीधे फ़ाइल में लिखे जाते हैं (लंबी यात्रा में भी memory कम)। फ़ाइल ऐप के अपने फ़ोल्डर में (trips/)।
 */
class Recorder(c: Context, vehicle: String) {
    private val t0 = System.currentTimeMillis().toDouble()
    val file: File
    private val tmp: File
    private val w: BufferedWriter
    private var n = 0
    private val gps = JSONArray()
    private val baro = JSONArray()
    private val labels = JSONArray()
    private var lastBaro = -1e18

    init {
        val dir = File(c.getExternalFilesDir(null) ?: c.filesDir, "trips").apply { mkdirs() }
        val stamp = SimpleDateFormat("yyyy-MM-dd-HH-mm", Locale.US).format(Date())
        file = File(dir, "tylo-trip-$stamp.json")
        tmp = File(dir, "tylo-trip-$stamp.part")
        w = BufferedWriter(FileWriter(tmp))
        val head = JSONObject().put("name", "field_$stamp").put("description", "real trip, Android ${Build.VERSION.RELEASE}")
            .put("vehicle", vehicle).put("synthetic", false).put("expected", "no_alert").put("hz", 100)
            .put("device", Build.MANUFACTURER + " " + Build.MODEL).put("app", BuildConfig.VERSION_NAME)
        val h = head.toString()
        w.write(h.substring(0, h.length - 1) + ",\"samples\":[")
    }

    private fun f3(x: Double) = String.format(Locale.US, "%.3f", x)

    fun sample(t: Double, ax: Double, ay: Double, az: Double, g: FloatArray, speed: Double?) {
        if (n > 0) w.write(",")
        w.write("{\"t\":${Math.round(t - t0)},\"ax\":${f3(ax)},\"ay\":${f3(ay)},\"az\":${f3(az)},\"gx\":${f3(g[0].toDouble())},\"gy\":${f3(g[1].toDouble())},\"gz\":${f3(g[2].toDouble())},\"speed\":${speed?.let { String.format(Locale.US, "%.1f", it) } ?: "null"}}")
        n++
    }

    fun gps(t: Double, l: Location) {
        gps.put(JSONObject().put("t", Math.round(t - t0)).put("lat", l.latitude).put("lon", l.longitude)
            .put("acc", if (l.hasAccuracy()) l.accuracy.toDouble() else JSONObject.NULL).put("speed", if (l.hasSpeed()) l.speed * 3.6 else JSONObject.NULL))
    }

    fun baro(t: Double, p: Float) {
        if (t - lastBaro < 1000) return
        lastBaro = t
        baro.put(JSONObject().put("t", Math.round(t - t0)).put("p", String.format(Locale.US, "%.2f", p).toDouble()))
    }

    fun label(t: Double, l: String) { labels.put(JSONObject().put("t", Math.round(t - t0)).put("label", l)) }

    fun status(): JSONObject = jo("s" to Math.round((System.currentTimeMillis() - t0) / 1000), "n" to n, "l" to labels.length())

    fun finish(): File {
        w.write("],\"gps\":$gps,\"baro\":$baro,\"labels\":$labels}")
        w.close()
        tmp.renameTo(file)
        return file
    }
}

/**
 * झटके के बाद 5 सेकंड की आवाज़-जाँच: केवल memory में। कोई फ़ाइल नहीं बनती, आवाज़ तुरंत मिटा दी जाती है,
 * और लॉग में केवल संकेत (सबसे तेज़ आवाज़, चुप्पी) जाते हैं। ये संकेत केवल गंभीरता में जुड़ते हैं; फ़ैसला पहचान-इंजन का।
 */
object AudioCheck {
    @Volatile var cues: AudioCues.Cues? = null; private set
    @Volatile private var token = 0

    fun discard() { token++; cues = null }

    @SuppressLint("MissingPermission")
    fun start(c: Context) {
        val my = ++token
        cues = null
        if (!Perms.hasMic(c) || GuardService.inst?.micType != true) { NLog.add(c, "audio", "ev_n_audio_na"); return }
        Thread {
            val sr = 16000
            val pcm = ShortArray(sr * 5)
            var n = 0
            var ar: AudioRecord? = null
            try {
                val min = AudioRecord.getMinBufferSize(sr, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
                ar = AudioRecord(MediaRecorder.AudioSource.MIC, sr, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min, sr))
                ar.startRecording()
                val t0 = System.currentTimeMillis()
                while (n < pcm.size && token == my) {
                    // अलार्म बजना शुरू हो तो उसके बाद की आवाज़ नहीं गिनी जाती
                    val a = Alarm.startedAt
                    if (Alarm.active && a >= t0) { n = minOf(n, ((a - t0) * sr / 1000).toInt().coerceAtLeast(0)); break }
                    val r = ar.read(pcm, n, minOf(1600, pcm.size - n))
                    if (r <= 0) break
                    n += r
                }
            } catch (_: Exception) {
                n = 0
            } finally {
                runCatching { ar?.stop() }; runCatching { ar?.release() }
            }
            val silentDevice = (0 until n).all { pcm[it].toInt() == 0 } // पीछे से माइक बंद हो तो Android केवल शून्य देता है
            val cu = if (n >= sr && !silentDevice) AudioCues.analyze(pcm, n, sr) else null
            AudioCues.wipe(pcm)
            if (token != my) return@Thread
            cues = cu
            if (cu == null) NLog.add(c, "audio", "ev_n_audio_na")
            else NLog.add(c, "audio", "ev_n_audio", jo("db" to JsMath.toFixedStr(cu.peakDbfs, 1), "sil" to cu.silencePct))
        }.start()
    }
}
