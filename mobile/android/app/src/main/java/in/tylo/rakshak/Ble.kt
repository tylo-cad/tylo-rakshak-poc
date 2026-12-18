package `in`.tylo.rakshak

import android.annotation.SuppressLint
import android.app.NotificationManager
import android.app.PendingIntent
import android.bluetooth.BluetoothManager
import android.bluetooth.le.AdvertiseCallback
import android.bluetooth.le.AdvertiseData
import android.bluetooth.le.AdvertiseSettings
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.BatteryManager
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import androidx.core.app.NotificationCompat
import `in`.tylo.rakshak.core.Beacon
import `in`.tylo.rakshak.core.BlePayload
import `in`.tylo.rakshak.core.GeoMath
import `in`.tylo.rakshak.core.JsMath
import `in`.tylo.rakshak.core.Leader
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * Bluetooth Low Energy: एक गाड़ी के कई रक्षक फोन में अगुआ चुनना, और बिना नेटवर्क के पास के फोन तक SOS।
 * संकेत में केवल: अस्थायी पहचान (हर बार नई), बैटरी, नेटवर्क है या नहीं, दुर्घटना का समय, गंभीरता, और (SOS में) जगह।
 * कोई नाम या फोन नंबर कभी नहीं। दूरी: खुली जगह में कुछ दस मीटर।
 */
object Ble {
    val SERVICE: ParcelUuid = ParcelUuid(UUID.fromString("5d3a0001-7e1c-4b8a-9a52-524b53484b31"))
    private val MAGIC = byteArrayOf('R'.code.toByte(), 'K'.code.toByte())
    val myId: Long = SecureRandom().nextInt().toLong() and 0xFFFFFFFFL

    private val main = Handler(Looper.getMainLooper())
    private val peers = ConcurrentHashMap<Long, Leader.Peer>()
    private val sosSeen = ConcurrentHashMap<Long, Long>()
    @Volatile private var mine: Beacon? = null
    private var adv: AdvertiseCallback? = null
    private var scan: ScanCallback? = null
    private var scanFast = false
    private var appCtx: Context? = null

    private fun adapter(c: Context) = (c.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
    fun usable(c: Context) = Perms.hasBt(c) && Perms.btOn(c)

    fun battery(c: Context): Int = runCatching { c.getSystemService(BatteryManager::class.java).getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) }.getOrDefault(50).coerceIn(0, 100)

    // ---------- सुनना ----------
    @SuppressLint("MissingPermission")
    fun startScan(c0: Context, lowPower: Boolean) {
        val c = c0.applicationContext; appCtx = c
        if (!usable(c)) return
        if (scan != null && (scanFast || lowPower)) return
        stopScan(c)
        val sc = adapter(c)?.bluetoothLeScanner ?: return
        val filter = ScanFilter.Builder().setManufacturerData(Beacon.COMPANY_ID, MAGIC, byteArrayOf(-1, -1)).build()
        val settings = ScanSettings.Builder().setScanMode(if (lowPower) ScanSettings.SCAN_MODE_LOW_POWER else ScanSettings.SCAN_MODE_LOW_LATENCY).build()
        val cb = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) = onResult(c, result)
            override fun onBatchScanResults(results: MutableList<ScanResult>) = results.forEach { onResult(c, it) }
        }
        runCatching { sc.startScan(listOf(filter), settings, cb); scan = cb; scanFast = !lowPower }
    }

    @SuppressLint("MissingPermission")
    fun stopScan(c: Context) {
        val cb = scan ?: return
        scan = null
        runCatching { adapter(c)?.bluetoothLeScanner?.stopScan(cb) }
    }

    private fun onResult(c: Context, r: ScanResult) {
        val b = BlePayload.decode(r.scanRecord?.getManufacturerSpecificData(Beacon.COMPANY_ID)) ?: return
        if (b.id == myId) return
        val now = System.currentTimeMillis()
        peers[b.id] = Leader.Peer(b.id, b.battery, b.network, b.crashAt, b.sent, b.cancelled, now)
        if (b.type == Beacon.SOS) nearSos(c, b)
    }

    // ---------- बोलना ----------
    @SuppressLint("MissingPermission")
    private fun advertise(c: Context, b: Beacon) {
        mine = b
        if (!usable(c)) return
        val ad = adapter(c)?.bluetoothLeAdvertiser ?: return
        stopAdvertise(c)
        val settings = AdvertiseSettings.Builder().setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
            .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH).setConnectable(false).setTimeout(0).build()
        val data = AdvertiseData.Builder().setIncludeDeviceName(false).setIncludeTxPowerLevel(false)
            .addManufacturerData(Beacon.COMPANY_ID, BlePayload.encode(b)).build()
        val resp = AdvertiseData.Builder().setIncludeDeviceName(false).addServiceUuid(SERVICE).build()
        val cb = object : AdvertiseCallback() {}
        runCatching { ad.startAdvertising(settings, data, resp, cb); adv = cb }
    }

    @SuppressLint("MissingPermission")
    fun stopAdvertise(c: Context) {
        val cb = adv ?: return
        adv = null
        runCatching { adapter(c)?.bluetoothLeAdvertiser?.stopAdvertising(cb) }
    }

    /** अलार्म शुरू होते ही: "यहाँ दुर्घटना पहचानी गई" (गिनती के दौरान ही दूसरे फोन एक-दूसरे को देख लें) */
    fun crashStart(c: Context, crashAtSec: Long, sev: Int, lat: Double?, lon: Double?) {
        main.removeCallbacksAndMessages(null)
        startScan(c, lowPower = false)
        advertise(c, Beacon(Beacon.CRASH, myId, battery(c), Net.online(c), false, false, lat, lon, crashAtSec, sev.coerceIn(0, 255)))
    }

    /** "मैं ठीक हूँ": दूसरे फोन इस फोन को अगुआ नहीं मानेंगे; 30 सेकंड बाद संकेत बंद */
    fun crashCancel(c: Context) {
        val m = mine ?: return
        advertise(c, m.copy(cancelled = true))
        main.postDelayed({ stopAdvertise(c); mine = null; if (GuardService.running) startScan(c, true) else stopScan(c) }, 30_000)
    }

    fun markSent(c: Context) { mine?.let { advertise(c, it.copy(sent = true, network = Net.online(c))) } }

    /**
     * कौन भेजे: नेटवर्क वाला, फिर ज़्यादा बैटरी, फिर छोटी पहचान (core/Mesh.kt Leader)।
     * अगुआ 20 सेकंड में भेजने की पुष्टि न करे, तो अगला फोन भेजता है। Bluetooth न हो तो यही फोन भेजता है।
     */
    fun awaitTurn(c: Context, crashAtSec: Long, sev: Int, lat: Double?, lon: Double?): Boolean {
        if (!usable(c)) return true
        if (mine == null) crashStart(c, crashAtSec, sev, lat, lon)
        val start = System.currentTimeMillis()
        var logged = false
        var waited = false
        while (true) {
            val now = System.currentTimeMillis()
            val self = Leader.Peer(myId, battery(c), Net.online(c), crashAtSec, false, false, now)
            val list = peers.values.toList()
            val g = Leader.group(self, list, now)
            if (!logged) {
                logged = true
                NLog.add(c, "leader", "ev_n_leader", jo("c" to g.size, "who" to kv(if (g.firstOrNull()?.id == myId) "ev_n_leader_me" else "ev_n_leader_other")))
            }
            when (Leader.decide(self, list, start, now)) {
                Leader.Action.SEND -> { if (waited) NLog.add(c, "leader", "ev_n_leader_took"); return true }
                Leader.Action.DONE -> { NLog.add(c, "leader", "ev_n_leader_ok"); return false }
                Leader.Action.WAIT -> if (!waited) {
                    waited = true
                    val rank = g.indexOfFirst { it.id == myId }
                    NLog.add(c, "leader", "ev_n_leader_wait", jo("s" to rank * Leader.WAIT_PER_RANK_MS / 1000))
                }
            }
            if (now - start > 120_000) return true
            Thread.sleep(1000)
        }
    }

    /** नेटवर्क नहीं: 10 मिनट तक बार-बार SOS (जगह, समय, गंभीरता) */
    fun startSos(c: Context, crashAtSec: Long, sev: Int, lat: Double?, lon: Double?) {
        main.post {
            advertise(c, Beacon(Beacon.SOS, myId, battery(c), false, mine?.sent ?: false, false, lat, lon, crashAtSec, sev.coerceIn(0, 255)))
            main.postDelayed({ stopAdvertise(c); mine = null }, 10 * 60_000L)
        }
    }

    /** पास के किसी रक्षक फोन से SOS मिला: तेज़ सूचना, नक्शा, 108, और 112 को बताने का एक-टैप */
    private fun nearSos(c: Context, b: Beacon) {
        val now = System.currentTimeMillis()
        if (Math.abs(b.crashAt - Emergency.crashAtSec) <= Leader.GROUP_WINDOW_S && now / 1000 - Emergency.crashAtSec < 900) return // अपनी ही गाड़ी
        val last = sosSeen[b.id]
        if (last != null && now - last < 10 * 60_000L) return
        sosSeen[b.id] = now
        val me = GuardService.inst?.filtered()
        val d = if (me != null && b.lat != null && b.lon != null) JsMath.round(GeoMath.distM(me.lat, me.lon, b.lat!!, b.lon!!)) else null
        NLog.add(c, "ble", "ev_n_ble_sos", jo("d" to (d ?: "?")))
        val time = SimpleDateFormat("HH:mm", Locale.US).format(Date(b.crashAt * 1000))
        val text = if (d != null) Lang.t(c, "n_near_text", mapOf("d" to d, "t" to time)) else Lang.t(c, "n_near_text_na", mapOf("t" to time))
        fun act(rq: Int, i: Intent) = PendingIntent.getActivity(c, rq, i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val map = if (b.lat != null && b.lon != null) act(61, Intent(Intent.ACTION_VIEW, Uri.parse(`in`.tylo.rakshak.core.Message.mapUrl(b.lat!!, b.lon!!)))) else null
        val n = NotificationCompat.Builder(c, Notif.CH_NEAR)
            .setSmallIcon(R.drawable.ic_stat_rakshak)
            .setContentTitle(Lang.t(c, "n_near_title"))
            .setContentText(text)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .apply { if (map != null) { setContentIntent(map); addAction(0, Lang.t(c, "n_map"), map) } }
            .addAction(0, Lang.t(c, "hl_108"), act(62, Intent(Intent.ACTION_DIAL, Uri.parse("tel:108"))))
            .addAction(0, Lang.t(c, "n_tell112"), act(63, Intent(Intent.ACTION_DIAL, Uri.parse("tel:112"))))
            .build()
        runCatching { c.getSystemService(NotificationManager::class.java).notify(Notif.ID_NEAR, n) }
    }
}
