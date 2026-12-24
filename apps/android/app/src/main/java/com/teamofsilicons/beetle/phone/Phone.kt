package com.teamofsilicons.beetle.phone

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Application
import android.app.PendingIntent
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofenceStatusCodes
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import com.google.android.gms.tasks.Task
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.BuildConfig
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.NearAnswer
import com.teamofsilicons.beetle.data.NearPlace
import com.teamofsilicons.beetle.data.PhoneInbox
import com.teamofsilicons.beetle.data.PhoneState
import com.teamofsilicons.beetle.data.Place
import com.teamofsilicons.beetle.data.Prefs
import com.teamofsilicons.beetle.data.Rule
import com.teamofsilicons.beetle.data.SiliconWidget
import com.teamofsilicons.beetle.data.SpotsAnswer
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.notify.Notifier
import com.teamofsilicons.beetle.notify.SyncWorker
import com.teamofsilicons.beetle.push.Push
import com.teamofsilicons.beetle.widget.Design
import com.teamofsilicons.beetle.widget.SiliconWidgets
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlin.coroutines.resume

/** Something that happened on this phone for Beetle to hear, kept until Beetle has it. */
@Serializable
data class PhoneEvent(
    val id: String,
    val kind: String,
    val at: String,
    val rule: String? = null,
    val place: String? = null,
    val event: String? = null,
    val answer: String? = null,
    /** The answer the carbon tapped or typed, for what a silicon asked ([answer] is its id). */
    val choice: String? = null,
    val typed: Boolean? = null,
    val dismissed: Boolean? = null,
    /** The Bluetooth device a rule fired for. */
    val device: String? = null,
    /** The Wi-Fi network a rule fired for. */
    val network: String? = null,
    val lat: Double? = null,
    val lng: Double? = null,
    val accuracy: Double? = null,
    val inside: List<String>? = null,
    /** A silicon's widget (handle/id): its [button] tapped, or its tick box [row] [checked] or not. */
    val widget: String? = null,
    val button: String? = null,
    val row: String? = null,
    val checked: Boolean? = null,
    /** For a rule on a kind of place: the place the phone came near, and how far it was. */
    val near: NearPlace? = null,
)

/**
 * The phone tools: what this phone does for the carbon's silicons. It tells Beetle the app is here
 * (and what it may do), shows what silicons send (notices; questions answered with a tap; requests
 * for a photo; alarms and timers to set; widgets for the home screen), answers "where are you?", and keeps the rules silicons
 * set: places entered or left (geofences), times (alarms), Bluetooth devices connecting (the
 * car, headphones) and Wi-Fi networks joined or left. A rule that fires shows its notification here
 * at once and goes to its silicon as a ting. Which silicon may use which part is the carbon's to
 * say: a silicon asks, and the carbon answers here (the requests).
 */
class Phone(private val app: Application, private val api: Api, private val prefs: Prefs, private val scope: CoroutineScope) {
    private val _state = MutableStateFlow(prefs.phoneState?.let { runCatching { BeetleJson.decodeFromString(PhoneState.serializer(), it) }.getOrNull() } ?: PhoneState())
    val state: StateFlow<PhoneState> = _state.asStateFlow()
    private val lock = Mutex()
    private var lastCheckIn = 0L
    private var lastCan = ""

    private val _placesWork = MutableStateFlow(true)
    /** False while Android can't watch places (Google Location Accuracy off, say): silicons are told, and Phone tools offers the fix. */
    val placesWork: StateFlow<Boolean> = _placesWork.asStateFlow()

    /** Beetle can push to this phone: new messages need no look in the background. */
    val pushes: Boolean get() = _state.value.push && prefs.pushToken != null

    // ---------- telling Beetle the app is here ----------

    /**
     * Registers this phone with Beetle, then syncs: at most every few minutes, unless [force] or
     * what the phone allows changed (in Android's settings, say), which silicons should know at once.
     */
    fun checkIn(force: Boolean = false) {
        if (!Beetle.repo.signedIn) return
        val now = System.currentTimeMillis()
        val can = canWords()
        settleOwed()
        if (!force && can == lastCan && now - lastCheckIn < 5 * 60_000) {
            // Told Beetle of this phone a moment ago: only what waits for it is read (a silicon may
            // have asked for something while Beetle was closed).
            scope.launch { sync() }
            return
        }
        lastCheckIn = now
        lastCan = can
        Push.refresh()
        SyncWorker.schedule(app)
        scope.launch { register(can) }
    }

    /** What the phone allows and the network it is on, as words: a change in them is worth telling Beetle at once. */
    private fun canWords(): String = "${can()} ${wifiNow()}"

    private suspend fun register(can: String = canWords()) {
        lastCheckIn = System.currentTimeMillis()
        lastCan = can
        try {
            val got = api.put("/api/phone/devices/${Api.enc(prefs.deviceId)}", device()).decode<PhoneState>()
            adopt(got)
            inbox()
            flush()
        } catch (e: ApiError) {
            Log.i(TAG, "Check-in: ${e.saying}")
        }
    }

    private suspend fun device(): JsonObject {
        val battery = app.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = battery?.let { it.getIntExtra(BatteryManager.EXTRA_LEVEL, -1).toDouble() / it.getIntExtra(BatteryManager.EXTRA_SCALE, 100).coerceAtLeast(1) }
        val charging = battery?.getIntExtra(BatteryManager.EXTRA_STATUS, -1)?.let { it == BatteryManager.BATTERY_STATUS_CHARGING || it == BatteryManager.BATTERY_STATUS_FULL }
        return json(
            "name" to listOf(Build.MANUFACTURER.replaceFirstChar { it.uppercase() }, Build.MODEL).distinct().joinToString(" "),
            "platform" to "android",
            "os" to Build.VERSION.RELEASE,
            "app" to BuildConfig.VERSION_NAME,
            "app_code" to BuildConfig.VERSION_CODE,
            "tz" to java.time.ZoneId.systemDefault().id,
            "push" to prefs.pushToken?.takeIf { Push.enabled },
            "can" to json("notify" to Notifier.allowed(app), "location" to locationLevel(), "exact_alarms" to exactAlarms(), "places" to _placesWork.value, "bluetooth" to bluetooth(), "wifi" to can().wifi),
            // The Wi-Fi network the phone is on, by name, when Android lets Beetle see it.
            "wifi" to wifiNow(),
            // The names of the devices paired with this phone, so a silicon can pick one for a rule.
            "bluetooth" to (if (bluetooth()) JsonArray(paired().map { kotlinx.serialization.json.JsonPrimitive(it) }) else null),
            "battery" to level?.takeIf { it >= 0 },
            "charging" to charging,
            "inside" to (if (hasLocation()) JsonArray(insideNow().map { kotlinx.serialization.json.JsonPrimitive(it) }) else null),
            // Each Beetle widget on the home screen is a spot: Beetle says what each shows, and tells a
            // silicon when its widget goes on.
            "spots" to spotsJson(),
        )
    }

    private fun spotsJson(): JsonArray = JsonArray(SiliconWidgets.spots(app).map { json("id" to it.id, "size" to it.size, "pin" to it.pin) })

    // ---------- the Beetle widgets on the home screen ----------

    private var spotsTold = ""
    private var spotsToldAt = 0L

    /** The home screen's widgets may have changed (one added, gone or resized): Beetle hears, unless it knows already. */
    fun spotsChanged() {
        if (!Beetle.repo.signedIn) return
        val now = spotsJson().toString()
        if (now == spotsTold && System.currentTimeMillis() - spotsToldAt < 6 * 3600_000L) return
        scope.launch { tellSpots() }
    }

    /**
     * Tells Beetle the home screen's widgets as they are now, and takes what it says each shows.
     * The widgets call this themselves: they are put on the home screen while the app sleeps.
     */
    suspend fun tellSpots() {
        if (!Beetle.repo.signedIn) return
        val body = spotsJson()
        try {
            val got = api.put("/api/phone/devices/${Api.enc(prefs.deviceId)}/spots", json("spots" to body)).decode<SpotsAnswer>()
            spotsTold = body.toString()
            spotsToldAt = System.currentTimeMillis()
            lock.withLock {
                val next = _state.value.copy(spots = got.spots, widgets = withTicks(got.widgets))
                _state.value = next
                prefs.phoneState = BeetleJson.encodeToString(PhoneState.serializer(), next)
            }
            SiliconWidgets.redraw(app)
        } catch (e: ApiError) {
            // Beetle doesn't know this phone yet: it does once the phone has checked in (with its spots).
            if (e.status == 404) register() else Log.i(TAG, "Spots: ${e.saying}")
        }
    }

    /** Off, while the app is open, or always (geofences need always). */
    fun locationLevel(): String = when {
        !granted(Manifest.permission.ACCESS_FINE_LOCATION) && !granted(Manifest.permission.ACCESS_COARSE_LOCATION) -> "off"
        Build.VERSION.SDK_INT >= 29 && !granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION) -> "foreground"
        else -> "always"
    }

    fun exactAlarms(): Boolean = Build.VERSION.SDK_INT < 31 || app.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    /** Beetle may see Bluetooth connections (Android 12+ asks for "Nearby devices"). */
    fun bluetooth(): Boolean = app.getSystemService(BluetoothManager::class.java)?.adapter != null &&
        (Build.VERSION.SDK_INT < 31 || granted(Manifest.permission.BLUETOOTH_CONNECT))

    /** The devices paired with this phone, by the names the carbon sees. */
    @SuppressLint("MissingPermission")
    fun paired(): List<String> = if (!bluetooth()) emptyList() else runCatching {
        app.getSystemService(BluetoothManager::class.java).adapter.bondedDevices.orEmpty()
            .mapNotNull { d -> (if (Build.VERSION.SDK_INT >= 30) d.alias else null) ?: d.name }
            .filter { it.isNotBlank() }.distinct().sorted().take(30)
    }.getOrDefault(emptyList())

    /** What this phone lets Beetle do now: what a part of the phone still needs comes from this (stepsFor). */
    fun can(): PhoneCan = PhoneCan(
        notify = Notifier.allowed(app),
        location = locationLevel(),
        precise = granted(Manifest.permission.ACCESS_FINE_LOCATION),
        locationOn = app.getSystemService(LocationManager::class.java)?.let { LocationManagerCompat.isLocationEnabled(it) } ?: false,
        places = _placesWork.value,
        hasBluetooth = app.getSystemService(BluetoothManager::class.java)?.adapter != null,
        bluetooth = bluetooth(),
        hasWifi = app.packageManager.hasSystemFeature(PackageManager.FEATURE_WIFI),
        exactAlarms = exactAlarms(),
        sdk = Build.VERSION.SDK_INT,
    )

    private fun granted(p: String) = ContextCompat.checkSelfPermission(app, p) == PackageManager.PERMISSION_GRANTED
    private fun hasLocation() = granted(Manifest.permission.ACCESS_FINE_LOCATION) || granted(Manifest.permission.ACCESS_COARSE_LOCATION)

    /** Reads everything again: what silicons set, and what they sent. */
    suspend fun sync() {
        if (!Beetle.repo.signedIn) return
        // What the phone allows changed since Beetle last heard (or this is a new start): it hears now.
        if (canWords() != lastCan) return register()
        try {
            adopt(api.get("/api/phone?device=${Api.enc(prefs.deviceId)}").decode<PhoneState>())
            inbox()
            flush()
        } catch (e: ApiError) {
            Log.i(TAG, "Sync: ${e.saying}")
        }
    }

    /** The carbon lets a silicon of theirs use this phone, or stops it. */
    suspend fun allow(handle: String, on: Boolean) {
        _state.value = _state.value.copy(silicons = _state.value.silicons.map { if (it.handle == handle) it.copy(allowed = on) else it })
        runCatching { adopt(api.put("/api/phone/silicons/${Api.enc(handle)}", json("allowed" to on)).decode<PhoneState>()) }.onFailure { sync() }
    }

    // ---------- who may use what ----------

    /** Whether Beetle's own page is on screen: a silicon's request shows there, not as a notification. */
    @Volatile var inApp = false

    // A change made where Android's steps follow at once (ui/PhoneSetup.kt) names this phone ([here]);
    // without the name, Beetle sends the carbon's phones a notice to turn on what is still off.

    /** A part of the phone is open to the allow list ("list"), to all ("all"), or off for everyone ("off"). */
    suspend fun setMode(cap: String, mode: String, here: Boolean = true) {
        _state.value = _state.value.copy(caps = _state.value.caps.map { if (it.id == cap) it.copy(mode = mode) else it })
        runCatching { adopt(api.put("/api/phone/access/caps/${Api.enc(cap)}", json("mode" to mode, "device" to prefs.deviceId.takeIf { here })).decode<PhoneState>()) }.onFailure { sync() }
    }

    /** One silicon and one part: "yes" (allowed), "no" (blocked) or "ask". */
    suspend fun setAccess(handle: String, cap: String, value: String, here: Boolean = true) {
        _state.value = _state.value.copy(silicons = _state.value.silicons.map { if (it.handle == handle) it.copy(access = it.access + (cap to value)) else it })
        runCatching { adopt(api.put("/api/phone/access/silicons/${Api.enc(handle)}", json(cap to value, "device" to prefs.deviceId.takeIf { here })).decode<PhoneState>()) }.onFailure { sync() }
    }

    /**
     * The carbon's answer to what a silicon asked for: "allow", "later" (not now: it may ask again)
     * or "never" (don't ask again). Gives the parts to set up on this phone now (none unless
     * allowed), or null when Beetle didn't take the answer, with [problem] told why.
     */
    suspend fun answerRequest(id: String, answer: String, problem: (String) -> Unit = {}): List<String>? {
        val asked = _state.value.requests.firstOrNull { it.id == id }
        Beetle.notifier.cancelAccess(id)
        return try {
            val got = api.post("/api/phone/requests/${Api.enc(id)}", json("answer" to answer, "device" to prefs.deviceId))
            adopt(got.decode<PhoneState>())
            if (answer == "allow") asked?.caps ?: got.jsonObject.obj("answered")?.arr("caps")?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty() else emptyList()
        } catch (e: ApiError) {
            if (e.status != 404) { problem(e.saying); return null }
            // Answered somewhere else already (the web, another phone): what was allowed there is set up here.
            sync()
            val s = _state.value.silicons.firstOrNull { it.handle == asked?.handle }
            if (answer == "allow" && s != null) asked?.caps.orEmpty().filter { s.access[it] == "yes" } else emptyList()
        }
    }

    private val _owed = MutableStateFlow(prefs.phoneOwed?.let { runCatching { BeetleJson.decodeFromString(PhoneOwed.serializer(), it) }.getOrNull() })
    /**
     * What this phone is asked to turn on, until the carbon answers. Kept, so it is still asked when
     * Beetle is next opened: a notification alone is lost with notifications off.
     */
    val owed: StateFlow<PhoneOwed?> = _owed.asStateFlow()

    private fun owe(o: PhoneOwed?) {
        _owed.value = o
        prefs.phoneOwed = o?.let { BeetleJson.encodeToString(PhoneOwed.serializer(), it) }
    }

    /** The carbon answered (turn on, or not now), here or from the notification: not asked again until a silicon asks again. */
    fun owedDone() {
        _owed.value?.notes?.forEach { Beetle.notifier.cancelSetup(it) }
        owe(null)
    }

    /** What is on by now is owed no more. */
    private fun settleOwed() {
        val o = _owed.value ?: return
        if (lacking(o.caps, can()).isEmpty()) owedDone()
    }

    suspend fun removeRule(id: String) {
        runCatching { adopt(api.delete("/api/phone/rules/${Api.enc(id)}").decode<PhoneState>()) }
    }

    suspend fun pauseRule(id: String, paused: Boolean) {
        runCatching { adopt(api.patch("/api/phone/rules/${Api.enc(id)}", json("paused" to paused)).decode<PhoneState>()) }
    }

    suspend fun removePlace(name: String) {
        runCatching { adopt(api.delete("/api/phone/places/${Api.enc(name)}").decode<PhoneState>()) }
    }

    /** Saves where the phone is now as the place [name] (home, office…). */
    suspend fun placeHere(name: String): String? {
        val here = locate() ?: return "Beetle couldn’t tell where this phone is. Turn location on and try again."
        return try {
            adopt(api.put("/api/phone/places/${Api.enc(name)}", json("lat" to here.latitude, "lng" to here.longitude, "radius" to 150)).decode<PhoneState>())
            null
        } catch (e: ApiError) { e.saying }
    }

    /** Ticks Beetle has not heard yet stay as the carbon left them. */
    private fun withTicks(widgets: List<SiliconWidget>): List<SiliconWidget> {
        val ticks = pending().filter { it.kind == "widget" && it.row != null && it.checked != null }
        return if (ticks.isEmpty()) widgets else widgets.map { w -> ticks.filter { it.widget == w.key }.fold(w) { x, t -> ticked(x, t.row!!, t.checked!!) } }
    }

    private suspend fun adopt(got: PhoneState) = lock.withLock {
        val s = got.copy(widgets = withTicks(got.widgets))
        val before = _state.value
        _state.value = s
        prefs.phoneState = BeetleJson.encodeToString(PhoneState.serializer(), s)
        if (before.places != s.places || before.rules != s.rules || !fencesSet) fences()
        if (Near.wanted(before.rules) != Near.wanted(s.rules) || !nearSet) { nearSet = true; scope.launch { nearLook() } }
        alarms()
        if (before.widgets != s.widgets || before.spots != s.spots) SiliconWidgets.redraw(app)
        // A request answered (here or anywhere) is no longer asked in the shade.
        before.requests.filter { q -> s.requests.none { it.id == q.id } }.forEach { Beetle.notifier.cancelAccess(it.id) }
    }.also { wifi() }

    // ---------- what silicons send ----------

    private suspend fun inbox() {
        val got = try { api.get("/api/phone/inbox?after=${prefs.inboxSeq}").decode<PhoneInbox>() } catch (_: ApiError) { return }
        for (item in got.items.sortedBy { it.seq }) {
            when (item.kind) {
                "notify" -> Beetle.notifier.notice(item.id, item.silicon, item.title, item.text, item.link, item.chat ?: item.silicon?.let { chatOf(it) })
                "ask" -> Beetle.notifier.question(item.copy(chat = item.chat ?: item.silicon?.let { chatOf(it) }))
                "photo" -> Beetle.notifier.photoAsk(item.copy(chat = item.chat ?: item.silicon?.let { chatOf(it) }))
                "alarm" -> if (item.alarm != null) Beetle.notifier.clockOffer(item.copy(chat = item.chat ?: item.silicon?.let { chatOf(it) }))
                "widget" -> Beetle.notifier.widgetOffer(item.copy(chat = item.chat ?: item.silicon?.let { chatOf(it) }))
                // A silicon asks to use parts of the phone: with Beetle open the request shows there (ui/Access.kt).
                "access" -> _state.value.requests.firstOrNull { it.id == item.id }?.let { q ->
                    if (!inApp) Beetle.notifier.accessAsk(q, capWords(q.caps, _state.value.caps))
                }
                // Allowed somewhere else (the web, another phone): this phone's own settings may still be off.
                // Asked over the page (ui/Access.kt), now or when Beetle is next opened; in the shade
                // too while it is out of sight.
                "setup" -> if (item.device != prefs.deviceId) {
                    val off = lacking(item.caps, can())
                    if (off.isNotEmpty()) {
                        val note = item.handle ?: item.silicon?.id ?: "all"
                        owe((_owed.value ?: PhoneOwed()).adding(off, item.silicon, note))
                        if (!inApp) Beetle.notifier.setupAsk(item, off, capWords(off, _state.value.caps), note)
                    }
                }
                "locate" -> {
                    val here = locate()
                    queue(PhoneEvent(id = "ev-" + item.id, kind = "location", at = Instant.now().toString(), answer = item.id, lat = here?.latitude, lng = here?.longitude, accuracy = here?.accuracy?.toDouble(), inside = here?.let { insideOf(it) }))
                }
            }
            prefs.inboxSeq = maxOf(prefs.inboxSeq, item.seq)
        }
        if (got.seq > prefs.inboxSeq) prefs.inboxSeq = got.seq
    }

    /**
     * The carbon answered something a silicon asked on this phone: a button, words they typed, the
     * clock set; or they swiped it away. Its silicon hears of it.
     */
    suspend fun answer(id: String, choice: String?, typed: Boolean = false, dismissed: Boolean = false) {
        queue(PhoneEvent(id = "an-$id", kind = "answer", at = Instant.now().toString(), answer = id, choice = choice, typed = typed.takeIf { it }, dismissed = dismissed.takeIf { it }))
    }

    // ---------- the silicons' widgets on the home screen ----------

    /** A button on a silicon's widget was tapped: its silicon hears of it. */
    suspend fun widgetTap(key: String, button: String) {
        queue(PhoneEvent(id = "wt-${System.currentTimeMillis()}-$button", kind = "widget", at = Instant.now().toString(), widget = key, button = button))
    }

    /** A tick box on a silicon's widget, ticked or not: the widget shows it at once, and its silicon hears of it. */
    suspend fun widgetTick(key: String, row: String, checked: Boolean) {
        lock.withLock {
            val s = _state.value
            val next = s.copy(widgets = s.widgets.map { if (it.key == key) ticked(it, row, checked) else it })
            _state.value = next
            prefs.phoneState = BeetleJson.encodeToString(PhoneState.serializer(), next)
        }
        SiliconWidgets.redraw(app)
        queue(PhoneEvent(id = "wk-${System.currentTimeMillis()}-$row", kind = "widget", at = Instant.now().toString(), widget = key, row = row, checked = checked))
    }

    /** A row's tick box, or one of the widget's own design. */
    private fun ticked(w: SiliconWidget, row: String, checked: Boolean) =
        Design.ticked(w.copy(rows = w.rows.map { if (it.id == row && it.check != null) it.copy(check = checked) else it }), row, checked)

    /** The chat with a silicon of this Beetle, by its handle (si:<id> is shown as s:<handle> in the list). */
    private fun chatOf(who: Who): String? = Beetle.repo.rail.value.items.firstOrNull { it.isSilicon && (it.id == who.id) }?.key

    // ---------- where the phone is ----------

    @SuppressLint("MissingPermission")
    suspend fun locate(): Location? {
        if (!hasLocation()) return null
        val client = LocationServices.getFusedLocationProviderClient(app)
        val token = CancellationTokenSource()
        val fresh = withTimeoutOrNull(12_000) { client.getCurrentLocation(Priority.PRIORITY_BALANCED_POWER_ACCURACY, token.token).await() }
        if (fresh == null) token.cancel()
        return fresh ?: withTimeoutOrNull(3_000) { client.lastLocation.await() }
    }

    @SuppressLint("MissingPermission")
    private suspend fun insideNow(): List<String> {
        val last = withTimeoutOrNull(3_000) { LocationServices.getFusedLocationProviderClient(app).lastLocation.await() } ?: return emptyList()
        return insideOf(last)
    }

    private fun insideOf(l: Location): List<String> = _state.value.places.filter { p ->
        val d = FloatArray(1)
        Location.distanceBetween(l.latitude, l.longitude, p.lat, p.lng, d)
        d[0] <= p.radius
    }.map { it.name }

    // ---------- rules: places ----------

    private var fencesSet = false

    private fun fenceIntent(): PendingIntent = PendingIntent.getBroadcast(
        app, 1, Intent(app, GeofenceReceiver::class.java).setAction(GeofenceReceiver.ACTION),
        PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0),
    )

    /** Every place gets a geofence (entering and leaving), so silicons know whether the carbon is there. */
    @SuppressLint("MissingPermission")
    fun fences() {
        val client = LocationServices.getGeofencingClient(app)
        client.removeGeofences(fenceIntent())
        fencesSet = true
        if (locationLevel() != "always") return
        val places = _state.value.places.take(90)
        if (places.isEmpty()) return
        val list = places.map {
            Geofence.Builder().setRequestId(it.name)
                .setCircularRegion(it.lat, it.lng, it.radius.toFloat().coerceIn(100f, 5_000f))
                .setExpirationDuration(Geofence.NEVER_EXPIRE)
                .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER or Geofence.GEOFENCE_TRANSITION_EXIT)
                .setNotificationResponsiveness(60_000)
                .build()
        }
        // No trigger for where the phone already is: rules fire on arriving or leaving, not on a re-sync.
        val request = GeofencingRequest.Builder().setInitialTrigger(0).addGeofences(list).build()
        client.addGeofences(request, fenceIntent())
            .addOnSuccessListener { placesCan(true) }
            .addOnFailureListener {
                Log.w(TAG, "Geofences not set", it)
                if ((it as? ApiException)?.statusCode == GeofenceStatusCodes.GEOFENCE_NOT_AVAILABLE) placesCan(false)
            }
    }

    private fun placesCan(ok: Boolean) {
        if (_placesWork.value == ok) return
        _placesWork.value = ok
        checkIn()      // what the phone can do changed, so this goes now
    }

    /** The phone arrived at a place or left it. */
    suspend fun onPlace(name: String, entered: Boolean) {
        val event = if (entered) "enter" else "exit"
        val at = Instant.now().toString()
        val fired = _state.value.rules.filter { r -> !r.paused && r.whenOf.kind == "place" && r.whenOf.place == name && (r.whenOf.event ?: "enter") == event }
        queue(PhoneEvent(id = "pl-${System.currentTimeMillis()}-$name-$event", kind = "place", at = at, place = name, event = event), send = fired.isEmpty())
        fired.forEach { fire(it, place = name, event = event) }
    }

    // ---------- rules: near a kind of place ----------

    private var nearSet = false
    private val nearLock = Mutex()

    private fun nearKept(): NearKept? = app.getSharedPreferences("beetle-phone", Context.MODE_PRIVATE).getString("near", null)
        ?.let { runCatching { BeetleJson.decodeFromString(NearKept.serializer(), it) }.getOrNull() }

    private fun keepNear(k: NearKept?) = app.getSharedPreferences("beetle-phone", Context.MODE_PRIVATE).edit()
        .apply { if (k == null) remove("near") else putString("near", BeetleJson.encodeToString(NearKept.serializer(), k)) }.apply()

    // Its own PendingIntent, so these come and go without touching the geofences of the carbon's places.
    private fun nearIntent(): PendingIntent = PendingIntent.getBroadcast(
        app, 3, Intent(app, GeofenceReceiver::class.java).setAction(GeofenceReceiver.NEAR),
        PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0),
    )

    /**
     * Rules on a kind of place ("near a flower shop"): the phone asks Beetle which such places are
     * around it, and watches a geofence around each. Asked again when the rules change, when the
     * phone has left the area it asked about ([force]), or after a day; otherwise the geofences are
     * only set again (the system forgets them over a restart).
     */
    @SuppressLint("MissingPermission")
    suspend fun nearLook(force: Boolean = false) = nearLock.withLock {
        val rules = Near.rules(_state.value.rules)
        if (!Beetle.repo.signedIn || rules.isEmpty() || locationLevel() != "always") {
            runCatching { LocationServices.getGeofencingClient(app).removeGeofences(nearIntent()) }
            if (rules.isEmpty()) keepNear(null)
            return@withLock
        }
        val wanted = Near.wanted(rules)
        val kept = nearKept()
        val last = withTimeoutOrNull(3_000) { LocationServices.getFusedLocationProviderClient(app).lastLocation.await() }
        if (!force && kept != null && Near.fresh(kept, wanted, last?.latitude, last?.longitude, System.currentTimeMillis())) { nearFences(kept, rules); return@withLock }
        val here = locate()
        if (here == null) {
            // No fix: what it knew stays watched, and it asks again when the phone can say where it is.
            if (kept != null) nearFences(kept, rules)
            NearWorker.later(app)
            return@withLock
        }
        val got = try {
            api.post("/api/phone/near", json("lat" to here.latitude, "lng" to here.longitude, "rules" to JsonArray(rules.map { JsonPrimitive(it.id) }))).decode<NearAnswer>()
        } catch (e: ApiError) {
            Log.i(TAG, "Places nearby: ${e.saying}")
            if (kept != null) nearFences(kept, rules)
            NearWorker.later(app)
            return@withLock
        }
        // A rule Beetle could not look up this time keeps the places it had while they are still around.
        val moved = kept == null || Near.meters(here.latitude, here.longitude, kept.lat, kept.lng) >= Near.AREA_RADIUS
        val ids = rules.map { it.id }.toSet()
        val found = (if (moved) emptyMap() else kept?.found.orEmpty().filterKeys { it in ids && it !in got.found }) + got.found.filterKeys { it in ids }
        val keys = found.flatMap { (rule, places) -> places.map { Near.key(rule, it) } }.toSet()
        val next = NearKept(here.latitude, here.longitude, System.currentTimeMillis(), wanted, found, kept?.inside.orEmpty().filter { it in keys }.toSet(), kept?.fired.orEmpty().filterKeys { it in ids })
        keepNear(next)
        nearFences(next, rules)
        if (!got.ok) NearWorker.later(app)
    }

    @SuppressLint("MissingPermission")
    private fun nearFences(k: NearKept, rules: List<Rule>) {
        val client = LocationServices.getGeofencingClient(app)
        client.removeGeofences(nearIntent())
        val room = (98 - _state.value.places.size.coerceAtMost(90)).coerceIn(2, Near.MOST)
        val list = Near.fences(rules, k.found, room).map {
            Geofence.Builder().setRequestId(it.id)
                .setCircularRegion(it.place.lat, it.place.lng, it.radius)
                .setExpirationDuration(Geofence.NEVER_EXPIRE)
                .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER or Geofence.GEOFENCE_TRANSITION_EXIT)
                .setNotificationResponsiveness(30_000)
                .build()
        } + Geofence.Builder().setRequestId(Near.AREA)
            .setCircularRegion(k.lat, k.lng, Near.AREA_RADIUS)
            .setExpirationDuration(Geofence.NEVER_EXPIRE)
            .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_EXIT)
            .setNotificationResponsiveness(60_000)
            .build()
        // Already near one when it is set: that counts as coming near (once: `inside` remembers it).
        val request = GeofencingRequest.Builder().setInitialTrigger(GeofencingRequest.INITIAL_TRIGGER_ENTER).addGeofences(list).build()
        client.addGeofences(request, nearIntent())
            .addOnSuccessListener { Log.i(TAG, "Watching ${list.size - 1} places nearby") }
            .addOnFailureListener { Log.w(TAG, "Places nearby not watched", it) }
    }

    /**
     * The phone came near a place a rule waits for (or left it), or left the area it had asked
     * about. A rule fires on coming near, once, and not again until its `again` minutes have passed.
     */
    suspend fun onNear(id: String, entered: Boolean, where: Location?) {
        if (id == Near.AREA) { if (!entered) NearWorker.now(app); return }
        val (ruleId, i) = Near.parse(id) ?: return
        val now = Instant.now()
        val hit = nearLock.withLock {
            val k = nearKept() ?: return
            val place = k.found[ruleId]?.getOrNull(i) ?: return
            val key = Near.key(ruleId, place)
            if (!entered) { keepNear(k.copy(inside = k.inside - key)); return }
            if (key in k.inside) return
            val rule = Near.rules(_state.value.rules).firstOrNull { it.id == ruleId }
            val last = listOfNotNull(k.fired[ruleId]?.let { Instant.ofEpochMilli(it) }, rule?.firedAt?.let { runCatching { Instant.parse(it) }.getOrNull() }).maxOrNull()
            val fires = rule != null && Near.mayFire(rule, last, now)
            keepNear(k.copy(inside = k.inside + key, fired = if (fires) k.fired + (ruleId to now.toEpochMilli()) else k.fired))
            if (fires) rule!! to place else null
        } ?: return
        val (rule, place) = hit
        val meters = where?.let { Near.meters(it.latitude, it.longitude, place.lat, place.lng) } ?: place.meters
        fire(rule, near = place.copy(meters = meters?.let { Math.round(it).toDouble() }))
        // A one-time rule is gone now: so are its geofences.
        if (rule.once) scope.launch { nearLook() }
    }

    // ---------- rules: Bluetooth ----------

    /** Whether any rule waits on a Bluetooth device, so a connection is worth looking at. */
    val watchesBluetooth: Boolean get() = _state.value.rules.any { !it.paused && it.whenOf.kind == "bluetooth" }

    /**
     * A paired device connected or disconnected. A device can drop and come back within seconds
     * (a car starting, a headset waking): a rule fires at most once in a few minutes.
     */
    suspend fun onBluetooth(name: String, connected: Boolean) {
        bluetoothFires(_state.value.rules, name, connected, Instant.now())
            .forEach { fire(it, device = name, event = if (connected) "connect" else "disconnect") }
    }

    // ---------- rules: Wi-Fi ----------

    /** Whether any rule waits on a Wi-Fi network, so the network is worth watching. */
    val watchesWifi: Boolean get() = _state.value.rules.any { !it.paused && it.whenOf.kind == "wifi" }

    private val connectivity get() = app.getSystemService(ConnectivityManager::class.java)
    private val onWifiOnly: NetworkRequest get() = NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build()
    private var wifiWatch: ConnectivityManager.NetworkCallback? = null

    @Suppress("DEPRECATION")
    private fun wifiUp(without: Network? = null): Boolean = runCatching {
        connectivity.allNetworks.any { it != without && connectivity.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true }
    }.getOrDefault(false)

    /**
     * The name of the Wi-Fi network the phone is on, when it is on one and Android lets Beetle see
     * it. Asked of WifiManager, which also answers a look from the background.
     */
    @Suppress("DEPRECATION")
    fun wifiNow(): String? {
        if (!can().wifi || !wifiUp()) return null
        return runCatching { wifiName(app.getSystemService(WifiManager::class.java)?.connectionInfo?.ssid) }.getOrNull()
    }

    private fun wifiIntent(): PendingIntent = PendingIntent.getBroadcast(
        app, 2, Intent(app, WifiReceiver::class.java).setAction(WifiReceiver.ACTION),
        PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0),
    )

    /**
     * Watches the Wi-Fi network while a rule waits on one and Android lets Beetle see its name.
     * With Beetle open, Android tells of every change at once. Out of sight, Android puts the app
     * to sleep within seconds and keeps what it had to tell for later, so two things wake it:
     * getting on Wi-Fi (once per asking, so it is asked again each time the phone is off Wi-Fi),
     * and getting on mobile data, which is what leaving Wi-Fi mostly looks like ([WifiLeftWorker]).
     * A phone with no mobile data notices that it left at Beetle's next look in the background.
     */
    suspend fun wifi() {
        if (!Beetle.repo.signedIn || !watchesWifi || !can().wifi) {
            wifiWatch?.let { runCatching { connectivity.unregisterNetworkCallback(it) } }
            wifiWatch = null
            if (wifiSeen) {
                runCatching { connectivity.unregisterNetworkCallback(wifiIntent()) }
                WifiLeftWorker.cancel(app)
                leaveWaits = false
                // Not watching: the network last seen says nothing about what happens from here.
                app.getSharedPreferences("beetle-phone", Context.MODE_PRIVATE).edit().remove("wifi").remove("wifi_seen").apply()
            }
            return
        }
        if (wifiWatch == null) {
            val watch = object : ConnectivityManager.NetworkCallback() {
                override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) { scope.launch { wifiLook() } }
                override fun onLost(network: Network) { scope.launch { wifiLook(lost = network) } }
            }
            if (runCatching { connectivity.registerNetworkCallback(onWifiOnly, watch) }.isSuccess) wifiWatch = watch
        }
        wifiLook()
    }

    private val wifiSeen: Boolean get() = app.getSharedPreferences("beetle-phone", Context.MODE_PRIVATE).getBoolean("wifi_seen", false)

    /** The network now against the one last seen: the rules for leaving the one and joining the other fire. */
    private suspend fun wifiLook(lost: Network? = null) {
        val changes = lock.withLock {
            if (!watchesWifi || !can().wifi) return
            val up = wifiUp(without = lost)
            val now = if (up) wifiNow() else null
            if (up && now == null) return               // on Wi-Fi, and Android doesn't say which
            if (!up) {
                runCatching { connectivity.registerNetworkCallback(onWifiOnly, wifiIntent()) }
                // The phone just started: its Wi-Fi may still be on its way.
                if (SystemClock.elapsedRealtime() < 2 * 60_000) return
            } else if (!leaveWaits && wifiCarries()) {
                // Once per stay on Wi-Fi, and only once Wi-Fi carries the internet: until then the wait would be over at once.
                leaveWaits = true
                WifiLeftWorker.wait(app)
            }
            val p = app.getSharedPreferences("beetle-phone", Context.MODE_PRIVATE)
            val seen = p.getBoolean("wifi_seen", false)
            val before = p.getString("wifi", null)
            p.edit().putBoolean("wifi_seen", true).putString("wifi", now).apply()
            // The first look after watching began: where the phone already is, is not news.
            if (seen) wifiChanges(before, now) else emptyList()
        }
        changes.forEach { (name, connected) -> onWifi(name, connected) }
        if (changes.isNotEmpty()) checkIn()
    }

    /** A wait for mobile data is set, so the app wakes when the phone leaves Wi-Fi. */
    private var leaveWaits = false

    /** The phone's internet comes over Wi-Fi now, and not Wi-Fi that counts as mobile data (a hotspot). */
    private fun wifiCarries(): Boolean = runCatching {
        val caps = connectivity.getNetworkCapabilities(connectivity.activeNetwork)
        caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
    }.getOrDefault(false)

    /**
     * Android woke Beetle because the phone got on mobile data: it may have left its Wi-Fi network.
     * False when it is still on Wi-Fi, so the wait goes on.
     */
    suspend fun wifiLeft(): Boolean {
        wifi()
        if (watchesWifi && can().wifi && wifiUp()) return false
        leaveWaits = false
        return true
    }

    /** Android woke Beetle because the phone got on Wi-Fi: the network's name can take a moment to be told. */
    suspend fun wifiWoke() {
        wifi()
        repeat(3) {
            if (!watchesWifi || !wifiUp() || wifiNow() != null) return
            delay(1_500)
            wifiLook()
        }
    }

    /** The phone joined a Wi-Fi network or left it. A network can drop and come back in seconds: a rule fires at most once in a few minutes. */
    suspend fun onWifi(name: String, connected: Boolean) {
        wifiFires(_state.value.rules, name, connected, Instant.now())
            .forEach { fire(it, network = name, event = if (connected) "connect" else "disconnect") }
    }

    // ---------- rules: times ----------

    private fun alarmIntent(rule: String): PendingIntent = PendingIntent.getBroadcast(
        app, Notifier.idOf("rule:$rule"), Intent(app, AlarmReceiver::class.java).setAction(AlarmReceiver.ACTION).putExtra("rule", rule),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    private var alarmed = emptySet<String>()

    @SuppressLint("MissingPermission")
    fun alarms() {
        val manager = app.getSystemService(AlarmManager::class.java)
        val now = ZonedDateTime.now()
        val want = HashSet<String>()
        for (r in _state.value.rules) {
            if (r.paused || r.whenOf.kind != "time") continue
            val next = nextTime(r, now) ?: continue
            want.add(r.id)
            val at = next.toInstant().toEpochMilli()
            if (exactAlarms()) manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarmIntent(r.id))
            else manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarmIntent(r.id))
        }
        for (gone in alarmed - want) manager.cancel(alarmIntent(gone))
        alarmed = want
    }

    suspend fun onAlarm(id: String) {
        val r = _state.value.rules.firstOrNull { it.id == id } ?: return
        if (r.paused) return
        fire(r)
        alarms()
    }

    /** A rule fired: its notification shows here now, and its silicon hears of it. */
    private suspend fun fire(r: Rule, place: String? = null, event: String? = null, device: String? = null, network: String? = null, near: NearPlace? = null) {
        val n = r.notify
        if (n != null && (n.title.isNotBlank() || n.text.isNotBlank())) {
            val who = _state.value.silicons.firstOrNull { it.id == r.silicon || it.handle == r.handle }?.who
            Beetle.notifier.notice("rule:${r.id}:${System.currentTimeMillis() / 60_000}", who, n.title, n.text, null, r.handle?.let { "s:$it" })
        }
        // Marked here at once, so a one-time rule is not set again for the moment that just passed.
        val at = Instant.now().toString()
        lock.withLock {
            val rules = _state.value.rules
            val next = _state.value.copy(rules = if (r.once) rules.filterNot { it.id == r.id } else rules.map { if (it.id == r.id) it.copy(firedAt = at) else it })
            _state.value = next
            prefs.phoneState = BeetleJson.encodeToString(PhoneState.serializer(), next)
        }
        queue(PhoneEvent(id = "ru-${r.id}-${System.currentTimeMillis()}", kind = "rule", at = at, rule = r.id, place = place, event = event, device = device, network = network, near = near))
    }

    // ---------- events, until Beetle has them ----------

    private val events = BeetleJson.let { ListSerializer(PhoneEvent.serializer()) }

    private fun pending(): List<PhoneEvent> = app.getSharedPreferences("beetle-phone", Context.MODE_PRIVATE).getString("events", null)
        ?.let { runCatching { BeetleJson.decodeFromString(events, it) }.getOrNull() } ?: emptyList()

    private fun keep(list: List<PhoneEvent>) = app.getSharedPreferences("beetle-phone", Context.MODE_PRIVATE).edit()
        .putString("events", BeetleJson.encodeToString(events, list.takeLast(200))).apply()

    private suspend fun queue(e: PhoneEvent, send: Boolean = true) {
        lock.withLock { keep(pending() + e) }
        if (send) flush()
    }

    /** Sends what Beetle has not heard yet; anything that fails waits for the network (EventWorker). */
    suspend fun flush() {
        val list = lock.withLock { pending() }
        if (list.isEmpty()) return
        try {
            api.post("/api/phone/events", json("device" to prefs.deviceId, "events" to JsonArray(list.map { BeetleJson.encodeToJsonElement(PhoneEvent.serializer(), it) })))
            lock.withLock { keep(pending().filterNot { e -> list.any { it.id == e.id } }) }
        } catch (e: ApiError) {
            if (e.offline || e.status >= 500) EventWorker.later(app)
            else if (e.status in 400..499 && e.status != 401) lock.withLock { keep(pending().filterNot { p -> list.any { it.id == p.id } }) }
        }
    }

    /** Signed out: nothing more is kept or watched for this carbon. */
    fun forget() {
        owedDone()
        runCatching { LocationServices.getGeofencingClient(app).removeGeofences(fenceIntent()) }
        runCatching { LocationServices.getGeofencingClient(app).removeGeofences(nearIntent()) }
        NearWorker.cancel(app)
        val manager = app.getSystemService(AlarmManager::class.java)
        _state.value.rules.forEach { manager.cancel(alarmIntent(it.id)) }
        alarmed = emptySet()
        wifiWatch?.let { runCatching { connectivity.unregisterNetworkCallback(it) } }
        wifiWatch = null
        runCatching { connectivity.unregisterNetworkCallback(wifiIntent()) }
        WifiLeftWorker.cancel(app)
        leaveWaits = false
        _state.value = PhoneState()
        app.getSharedPreferences("beetle-phone", Context.MODE_PRIVATE).edit().clear().apply()
        SiliconWidgets.forget(app)
        SyncWorker.cancel(app)
    }

    /** After a restart or an update: geofences and alarms are set again, and the Wi-Fi network watched. */
    fun restore() {
        if (!Beetle.repo.signedIn) return
        fences()
        alarms()
        nearSet = true
        scope.launch { nearLook() }
        scope.launch { wifi() }
        // A countdown ticks from the time since boot: after a restart it is set again.
        SiliconWidgets.redraw(app)
    }

    companion object {
        private const val TAG = "BeetlePhone"
        private val DAYS = mapOf("mon" to DayOfWeek.MONDAY, "tue" to DayOfWeek.TUESDAY, "wed" to DayOfWeek.WEDNESDAY, "thu" to DayOfWeek.THURSDAY, "fri" to DayOfWeek.FRIDAY, "sat" to DayOfWeek.SATURDAY, "sun" to DayOfWeek.SUNDAY)

        /** The next time a time rule fires after [now]: once at `at`, or at `time` on `days` (every day when none) in `tz`. */
        fun nextTime(r: Rule, now: ZonedDateTime): ZonedDateTime? {
            val w = r.whenOf
            w.at?.let { at ->
                val t = runCatching { Instant.parse(at) }.getOrNull() ?: return null
                if (r.firedAt != null) return null
                // Up to half an hour late (the phone was off): a reminder still worth showing.
                return if (t.isAfter(now.toInstant().minusSeconds(30 * 60))) t.atZone(now.zone) else null
            }
            val time = w.time?.let { runCatching { LocalTime.parse(it) }.getOrNull() } ?: return null
            val zone = w.tz?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: now.zone
            val days = w.days.mapNotNull { DAYS[it.lowercase().take(3)] }.toSet().ifEmpty { DayOfWeek.entries.toSet() }
            val start = now.withZoneSameInstant(zone)
            for (i in 0..7) {
                val d = start.toLocalDate().plusDays(i.toLong())
                if (d.dayOfWeek !in days) continue
                val at = d.atTime(time).atZone(zone)
                if (at.isAfter(start)) return at
            }
            return null
        }
    }
}

/** Waits for the network, then sends the phone's events Beetle has not heard yet. */
class EventWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        if (!Beetle.repo.signedIn) return Result.success()
        Beetle.phone.flush()
        return Result.success()
    }

    companion object {
        fun later(context: Context) {
            val work = OneTimeWorkRequestBuilder<EventWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork("beetle-phone-events", ExistingWorkPolicy.REPLACE, work)
        }
    }
}

/** Asks Beetle for the places around the phone again (it moved on, or the last asking failed), once there is a network. */
class NearWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        if (!Beetle.repo.signedIn) return Result.success()
        Beetle.phone.nearLook(force = true)
        return Result.success()
    }

    companion object {
        private const val NAME = "beetle-near"
        private fun work(delayMinutes: Long) = OneTimeWorkRequestBuilder<NearWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setInitialDelay(delayMinutes, java.util.concurrent.TimeUnit.MINUTES)
            .build()

        /** The phone left the area it asked about. */
        fun now(context: Context) { WorkManager.getInstance(context).enqueueUniqueWork(NAME, ExistingWorkPolicy.REPLACE, work(0)) }

        /** The last asking failed (no fix, no network, or the map did not answer): again in a while. */
        fun later(context: Context) { WorkManager.getInstance(context).enqueueUniqueWork(NAME, ExistingWorkPolicy.KEEP, work(15)) }

        fun cancel(context: Context) = WorkManager.getInstance(context).cancelUniqueWork(NAME)
    }
}

/**
 * Waits for mobile data, then looks at the Wi-Fi network: with Beetle asleep in the background,
 * Android has no other way to tell it the phone left Wi-Fi.
 */
class WifiLeftWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        if (!Beetle.repo.signedIn) return Result.success()
        // Android can wake it too early: the phone only just joined, or its Wi-Fi has no internet. It waits on.
        return if (Beetle.phone.wifiLeft()) Result.success() else Result.retry()
    }

    companion object {
        private const val NAME = "beetle-wifi-left"

        fun wait(context: Context) {
            val work = OneTimeWorkRequestBuilder<WifiLeftWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.METERED).build())
                .build()
            // Keep: one wait at a time, and one that is waiting on after an early wake stays.
            WorkManager.getInstance(context).enqueueUniqueWork(NAME, ExistingWorkPolicy.KEEP, work)
        }

        fun cancel(context: Context) = WorkManager.getInstance(context).cancelUniqueWork(NAME)
    }
}

/** Google Play services' tasks, awaited without another library. */
suspend fun <T> Task<T>.await(): T? = suspendCancellableCoroutine { c ->
    addOnSuccessListener { c.resume(it) }
    addOnFailureListener { c.resume(null) }
    addOnCanceledListener { c.resume(null) }
}
