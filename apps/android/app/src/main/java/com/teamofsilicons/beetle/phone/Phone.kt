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
import androidx.work.workDataOf
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofenceStatusCodes
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import com.google.android.gms.tasks.Task
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.Seat.Companion.forSeat
import com.teamofsilicons.beetle.BuildConfig
import com.teamofsilicons.beetle.data.Attention
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.NearAnswer
import com.teamofsilicons.beetle.data.NearPlace
import com.teamofsilicons.beetle.data.PhoneCap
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
import com.teamofsilicons.beetle.notify.Arrivals
import com.teamofsilicons.beetle.notify.Notifier
import com.teamofsilicons.beetle.notify.ShownItem
import com.teamofsilicons.beetle.notify.SyncWorker
import com.teamofsilicons.beetle.notify.Tellings
import com.teamofsilicons.beetle.push.Push
import com.teamofsilicons.beetle.widget.Design
import com.teamofsilicons.beetle.widget.SiliconWidgets
import android.content.BroadcastReceiver
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import com.teamofsilicons.beetle.data.InboxItem
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.withContext
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import java.io.File
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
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

/** What this phone is called on the carbon's other devices: "Google Pixel 9". */
val phoneName: String get() = listOf(Build.MANUFACTURER.replaceFirstChar { it.uppercase() }, Build.MODEL).distinct().joinToString(" ")

/**
 * The phone tools: what this phone does for the carbon's silicons. It tells Beetle the app is here
 * (and what it may do), shows what silicons send (notices; questions answered with a tap; requests
 * for a photo; alarms and timers to set; widgets for the home screen), answers "where are you?", and keeps the rules silicons
 * set: places entered or left (geofences), times (alarms), Bluetooth devices connecting (the
 * car, headphones) and Wi-Fi networks joined or left. A rule that fires shows its notification here
 * at once and goes to its silicon as a ting. Which silicon may use which part is the carbon's to
 * say: a silicon asks, and the carbon answers here (the requests). Each account has its own of all this: what was
 * allowed in one is allowed in no other.
 */
class Phone(private val app: Application, private val api: Api, private val prefs: Prefs, private val scope: CoroutineScope, private val seat: Seat) {
    private val own = seat.shared("beetle-phone")
    private val _state = MutableStateFlow(prefs.phoneState?.let { runCatching { BeetleJson.decodeFromString(PhoneState.serializer(), it) }.getOrNull() } ?: PhoneState())
    val state: StateFlow<PhoneState> = _state.asStateFlow()
    private val lock = Mutex()
    private var lastCheckIn = 0L
    private var lastCan = ""

    val signals = Signals(app, seat)
    val parts = Parts(app, signals, own)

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
        if (!seat.open) return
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
    private fun canWords(): String = "${can()} ${wifiNow()} ${told()}"

    /** What it tells of itself that is worth telling at once: not how full the battery is, nor the light. */
    private fun told(): String = "${signals.network()} ${signals.charging()} ${signals.dnd()} ${signals.headphones()}"

    /** Any silicon may use this part here: what it needs is only read then. */
    private fun opened(cap: String): Boolean {
        val mode = _state.value.caps.firstOrNull { it.id == cap }?.mode ?: return false
        return _state.value.silicons.any { it.allowed && may(mode, it.access[cap]) }
    }

    private suspend fun register(can: String = canWords()) {
        lastCheckIn = System.currentTimeMillis()
        lastCan = can
        try {
            // The other accounts' sign-ins go with it: one phone has one push token, and it is taken from whoever is not named.
            val got = api.request("PUT", "/api/phone/devices/${Api.enc(prefs.deviceId)}", device(), beside = true).decode<PhoneState>()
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
            "name" to phoneName,
            "platform" to "android",
            "os" to Build.VERSION.RELEASE,
            "app" to BuildConfig.VERSION_NAME,
            "app_code" to BuildConfig.VERSION_CODE,
            "tz" to java.time.ZoneId.systemDefault().id,
            "push" to prefs.pushToken?.takeIf { Push.enabled },
            // It shows a push marked `quiet` without a sound: what comes while they use another device.
            "hushes" to true,
            // What Beetle locks the words in a push with, for this phone alone to read (notify/Sealed.kt).
            "words_key" to (if (Push.enabled) seat.store.wordsKey() else null),
            "can" to JsonObject(
                json("notify" to Notifier.allowed(app), "location" to locationLevel(), "exact_alarms" to exactAlarms(), "places" to _placesWork.value, "bluetooth" to bluetooth(), "wifi" to can().wifi) +
                    parts.states().mapValues { (_, s) -> JsonPrimitive(s == "on") } +
                    // It knows Always allow, Ask each time and Deny, and asks before each thing (the "permit" item).
                    ("choices" to JsonPrimitive(true)) +
                    // It knows what a push about an organization is, and one about an account that is gone.
                    ("orgs" to JsonPrimitive(true)),
            ),
            // The kinds of condition a rule may be made of here, and what the phone tells of itself.
            "conditions" to JsonArray(Conditions.KINDS.map { JsonPrimitive(it) }),
            "signals" to signalsNow(),
            "model" to Build.MODEL,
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

    /** Everything it may tell of itself now: the sensors and the apps only once some silicon was allowed them. */
    private suspend fun signalsNow(): JsonObject = JsonObject(buildMap {
        putAll(signals.plain(if (can().wifi) wifiNow().orEmpty() else null))
        if (opened("sensors")) putAll(signals.sense())
        if (opened("apps")) put("apps", Parts.strings(signals.apps()))
    })

    private fun spotsJson(): JsonArray = JsonArray(SiliconWidgets.spots(app).map { json("id" to it.id, "size" to it.size, "pin" to it.pin) })

    // ---------- the Beetle widgets on the home screen ----------

    private var spotsTold = ""
    private var spotsToldAt = 0L

    /** The home screen's widgets may have changed (one added, gone or resized): Beetle hears, unless it knows already. */
    fun spotsChanged() {
        if (!seat.open) return
        val now = spotsJson().toString()
        if (now == spotsTold && System.currentTimeMillis() - spotsToldAt < 6 * 3600_000L) return
        scope.launch { tellSpots() }
    }

    /**
     * Tells Beetle the home screen's widgets as they are now, and takes what it says each shows.
     * The widgets call this themselves: they are put on the home screen while the app sleeps.
     */
    suspend fun tellSpots() {
        if (!seat.open) return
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
        parts = parts.states(),
        photosChosen = parts.pictures.chosen,
    )

    private fun granted(p: String) = ContextCompat.checkSelfPermission(app, p) == PackageManager.PERMISSION_GRANTED
    private fun hasLocation() = granted(Manifest.permission.ACCESS_FINE_LOCATION) || granted(Manifest.permission.ACCESS_COARSE_LOCATION)

    /** Reads everything again: what silicons set, and what they sent. */
    suspend fun sync() {
        if (!seat.open) return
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
        changing { api.put("/api/phone/silicons/${Api.enc(handle)}", json("allowed" to on)).decode<PhoneState>() }
    }

    /** Who may use what, as Beetle last said it: what this phone shows goes back to it when a change doesn't get there. */
    private var confirmed = _state.value

    private fun back() { _state.value = undone(_state.value, confirmed) }

    /** A change of who may use what, shown already: back to how it was, with a word why, when Beetle did not take it. */
    private suspend fun changing(send: suspend () -> PhoneState) {
        try { answered(send()) } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            back()
            android.widget.Toast.makeText(app, (e as? ApiError)?.saying ?: "Beetle could not save that.", android.widget.Toast.LENGTH_LONG).show()
            sync()
        }
    }

    // ---------- who may use what ----------

    /** That page is the one they use: a silicon's request shows over it, not as a notification. Under a bubble or Ask, nobody would see it. */
    private val asksThere get() = Beetle.front.window.value is com.teamofsilicons.beetle.MainActivity && Beetle.accounts.now.value === seat

    // A change made where Android's steps follow at once (ui/PhoneSetup.kt) names this phone ([here]);
    // without the name, Beetle sends the carbon's phones a notice to turn on what is still off.

    /** A part of the phone is open to the allow list ("list"), to all ("all"), or off for everyone ("off"). */
    suspend fun setMode(cap: String, mode: String, here: Boolean = true) {
        fun List<PhoneCap>.open() = map { if (it.id == cap) it.copy(mode = mode) else it }
        _state.value = _state.value.copy(caps = _state.value.caps.open(), allCaps = _state.value.allCaps.open())
        changing { api.put("/api/phone/access/caps/${Api.enc(cap)}", json("mode" to mode, "from" to prefs.deviceId.takeIf { here })).decode<PhoneState>() }
    }

    /** One silicon and one part: "yes" (allowed), "no" (blocked) or "ask". */
    suspend fun setAccess(handle: String, cap: String, value: String, here: Boolean = true, target: String? = null) {
        if (here && target == null && _state.value.here == null) sync()     // what Beetle calls this phone (accessBody)
        // With a [target] it is said of that device alone.
        _state.value = if (target == null) _state.value.copy(silicons = _state.value.silicons.map { if (it.handle == handle) it.copy(access = it.access + (cap to value)) else it })
        else _state.value.copy(devices = _state.value.devices.map { if (it.id == target) saidOn(it, handle, cap, value) else it })
        changing { api.put("/api/phone/access/silicons/${Api.enc(handle)}", accessBody(cap, value, prefs.deviceId.takeIf { here }, _state.value.here, target)).decode<PhoneState>() }
    }

    /** One silicon and one part of this phone, or of the device [target]: [ALWAYS], [EACH] or [DENY]. */
    suspend fun setChoice(handle: String, cap: String, choice: String, here: Boolean = true, target: String? = null) {
        if (target == null && _state.value.here == null) sync()
        val s = _state.value
        _state.value = s.copy(
            silicons = if (target == null || target == s.here) s.silicons.map { if (it.handle == handle) choseOf(it, cap, choice) else it } else s.silicons,
            devices = s.devices.map { if (it.id == (target ?: s.here)) choseOn(it, handle, cap, choice) else it },
        )
        changing { api.put("/api/phone/access/silicons/${Api.enc(handle)}", choiceBody(cap, choice, prefs.deviceId.takeIf { here }, s.here, target)).decode<PhoneState>() }
    }

    /** Everything on a device of theirs on or off, for every silicon at once. Gives what went wrong. */
    suspend fun setDevice(id: String, on: Boolean): String? {
        _state.value = _state.value.copy(devices = _state.value.devices.map { if (it.id == id) it.copy(off = !on) else it })
        return try { answered(api.put("/api/phone/access/devices/${Api.enc(id)}", json("on" to on, "from" to prefs.deviceId)).decode<PhoneState>()); null } catch (e: ApiError) { back(); sync(); e.saying }
    }

    /**
     * The carbon's answer to what a silicon asked for: "always", "each" or "deny"; "later" (not now: it
     * may ask again); and for a Beetle before the three choices "allow" or "never" (don't ask again). Gives the parts to set up on this phone now (none unless
     * allowed), or null when Beetle didn't take the answer, with [problem] told why. [shown] are the parts
     * they saw when they answered: a silicon can ask for more meanwhile, and the answer is not to that.
     */
    suspend fun answerRequest(id: String, answer: String, shown: List<String>? = null, problem: (String) -> Unit = {}): List<String>? {
        val asked = _state.value.requests.firstOrNull { it.id == id }
        val parts = shown ?: asked?.caps
        val yes = answer == "allow" || PermitAnswer.of(answer)?.yes == true
        seat.notifier.cancelAccess(id)
        return try {
            val got = api.post("/api/phone/requests/${Api.enc(id)}", answerBody(answer, prefs.deviceId, parts))
            answered(got.decode<PhoneState>())
            if (yes) parts ?: got.jsonObject.obj("answered")?.arr("caps")?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty() else emptyList()
        } catch (e: ApiError) {
            if (e.status != 404) { problem(e.saying); return null }
            // Answered somewhere else already (the web, another phone): what was allowed there is set up here.
            sync()
            val s = _state.value.silicons.firstOrNull { it.handle == asked?.handle }
            if (yes && s != null) parts.orEmpty().filter { s.access[it] == "yes" } else emptyList()
        }
    }

    // ---------- what a silicon wants now, and they answer each time ----------

    private val _permits = MutableStateFlow(items("permits"))
    /** Things silicons want to do that wait for the carbon's answer, oldest first: kept until they are answered, here or anywhere. */
    val permits: StateFlow<List<InboxItem>> = _permits.asStateFlow()

    private fun items(key: String): List<InboxItem> = own.getString(key, null)
        ?.let { runCatching { BeetleJson.decodeFromString(ListSerializer(InboxItem.serializer()), it) }.getOrNull() }.orEmpty()

    private fun keepPermits(change: (List<InboxItem>) -> List<InboxItem>) = synchronized(_permits) {
        val next = change(_permits.value)
        if (next == _permits.value) return@synchronized
        _permits.value = next
        own.edit().putString("permits", BeetleJson.encodeToString(ListSerializer(InboxItem.serializer()), next)).apply()
    }

    /**
     * Parts Android is being asked for right now. What a silicon sent for one of them that comes meanwhile
     * waits for the end of it (at most [ANDROID_WAIT]): then it is done, or the silicon hears that it is off.
     */
    private val turningOn = MutableStateFlow(emptySet<String>())
    fun turningOn(caps: Collection<String>) { turningOn.value = caps.toSet() }

    private suspend fun onceAndroidSaid(part: String?, work: suspend () -> Unit) {
        if (part == null || part !in turningOn.value) return work()
        // By itself, so that whatever else came is shown meanwhile.
        scope.launch {
            // The window that asked may be gone: nothing after this one waits for it again.
            withTimeoutOrNull(ANDROID_WAIT) { turningOn.first { part !in it } } ?: turningOn(emptySet())
            work()
        }
    }

    /**
     * The carbon's answer to one thing a silicon wants. Gives the parts Android still has to be asked for,
     * or null when Beetle didn't take the answer, with [problem] told why: it can be given again.
     */
    suspend fun answerPermit(id: String, answer: PermitAnswer, problem: (String) -> Unit = {}): List<String>? {
        val part = _permits.value.firstOrNull { it.id == id }?.part
        val off = if (answer.yes) lacking(listOfNotNull(part), can()) else emptyList()
        // Said before Beetle hears the yes: what the silicon wanted can be back here before Android was asked.
        if (off.isNotEmpty()) turningOn(off)
        return try {
            val got = api.post("/api/phone/permits/${Api.enc(id)}", json("answer" to answer.id, "from" to prefs.deviceId))
            permitGone(id)
            if ((got as? JsonObject)?.containsKey("silicons") == true) answered(got.decode<PhoneState>()) else scope.launch { sync() }
            off
        } catch (e: ApiError) {
            if (off.isNotEmpty()) turningOn(emptySet())
            if (e.status != 404) { problem(e.saying); return null }
            // Answered somewhere else already, or gone.
            permitGone(id)
            scope.launch { sync() }
            emptyList()
        }
    }

    private fun permitGone(id: String) {
        keepPermits { list -> list.filterNot { it.id == id } }
        seat.notifier.cancelPermit(id)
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
        _owed.value?.notes?.forEach { seat.notifier.cancelSetup(it) }
        owe(null)
    }

    /** What is on by now is owed no more. */
    private fun settleOwed() {
        val o = _owed.value ?: return
        if (lacking(o.caps, can()).isEmpty()) owedDone()
    }

    suspend fun removeRule(id: String) {
        runCatching { answered(api.delete("/api/phone/rules/${Api.enc(id)}").decode<PhoneState>()) }
    }

    suspend fun pauseRule(id: String, paused: Boolean) {
        runCatching { answered(api.patch("/api/phone/rules/${Api.enc(id)}", json("paused" to paused)).decode<PhoneState>()) }
    }

    suspend fun removePlace(name: String) {
        runCatching { answered(api.delete("/api/phone/places/${Api.enc(name)}").decode<PhoneState>()) }
    }

    /** Saves where the phone is now as the place [name] (home, office…). */
    suspend fun placeHere(name: String): String? {
        val here = locate() ?: return "Beetle couldn’t tell where this phone is. Turn location on and try again."
        return try {
            answered(api.put("/api/phone/places/${Api.enc(name)}", json("lat" to here.latitude, "lng" to here.longitude, "radius" to 150)).decode<PhoneState>())
            null
        } catch (e: ApiError) { e.saying }
    }

    /** Ticks Beetle has not heard yet stay as the carbon left them. */
    private fun withTicks(widgets: List<SiliconWidget>): List<SiliconWidget> {
        val ticks = pending().filter { it.kind == "widget" && it.row != null && it.checked != null }
        return if (ticks.isEmpty()) widgets else widgets.map { w -> ticks.filter { it.widget == w.key }.fold(w) { x, t -> ticked(x, t.row!!, t.checked!!) } }
    }

    /**
     * Beetle's answer to a change made here. It is told of a device of this sign-in, and with two of
     * those (a new phone set up from the old one) that may be the other one: then this phone's is read.
     */
    private suspend fun answered(got: PhoneState) { if (aboutHere(got, _state.value.here)) adopt(got) else sync() }

    private suspend fun adopt(got: PhoneState) = lock.withLock {
        val s = got.copy(widgets = withTicks(got.widgets))
        val before = _state.value
        _state.value = s
        confirmed = s
        prefs.phoneState = BeetleJson.encodeToString(PhoneState.serializer(), s)
        if (before.places != s.places || before.rules != s.rules || !fencesSet) fences()
        if (Near.wanted(before.rules) != Near.wanted(s.rules) || !nearSet) { nearSet = true; scope.launch { nearLook() } }
        alarms()
        signals.watchMotion(opened("sensors"))
        scope.launch { weigh() }
        if (before.widgets != s.widgets || before.spots != s.spots) SiliconWidgets.redraw(app)
        // A request answered (here or anywhere) is no longer asked in the shade.
        before.requests.filter { q -> s.requests.none { it.id == q.id } }.forEach { seat.notifier.cancelAccess(it.id) }
    }.also { wifi() }

    /** Whether their phones stay quiet while they use another device: said for all of them. Shown at once; what went wrong, or null. */
    suspend fun setQuiet(on: Boolean): String? {
        val was = _state.value.attention
        _state.value = _state.value.copy(attention = Attention(if (on) "waits" else "always"))
        return try {
            answered(api.put("/api/phone/attention", json("phone" to if (on) "waits" else "always")).decode<PhoneState>())
            null
        } catch (e: ApiError) {
            _state.value = _state.value.copy(attention = was)
            e.saying
        }
    }

    // ---------- what silicons send ----------

    /**
     * A push said a silicon sent this phone something ([item], when it named it), to be heard or not ([hush]). One
     * that went up without a sound before is heard once Beetle says so.
     */
    suspend fun pushed(item: String?, hush: Boolean) {
        // Kept until it is shown: Beetle may be out of reach for now, and it is still to be heard then.
        if (item != null && !hush) loud(loud() + item)
        if (item != null && hush) quiet.add(item)
        sync()
        if (item == null || hush) return
        val up = seat.notifier.itemsUp().firstOrNull { it.item == item && it.hushed } ?: return
        if (up.kind == "access") _state.value.requests.firstOrNull { it.id == item }?.let { seat.notifier.accessAsk(it, hush = false) }
        else read(up.seq - 1)?.items?.firstOrNull { it.id == item }?.takeIf { it.answered == null }?.let { aloud(it) }
        loud(loud() - item)
    }

    /** One that is up without a sound, once more to be heard. What a silicon wanted done is not done again. */
    private suspend fun aloud(item: InboxItem) {
        if (item.kind == "locate") return
        if (item.kind != "action") return show(item, hush = false)
        val w = _waiting.value.firstOrNull { it.item.id == item.id } ?: return
        Need.entries.firstOrNull { it.name == w.need }?.let { seat.notifier.actionAsk(item, it, hush = false) }
    }

    private val quiet = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    private fun loud(): Set<String> = own.getStringSet("loud", null).orEmpty()
    private fun loud(ids: Set<String>) = own.edit().putStringSet("loud", ids.toList().takeLast(50).toSet()).apply()
    private fun hushed(item: InboxItem): Boolean = when (item.id) { in loud() -> false; in quiet -> true; else -> Arrivals.hushed() }

    private suspend fun read(after: Long): PhoneInbox? =
        try { api.get("/api/phone/inbox?after=$after&device=${Api.enc(prefs.deviceId)}").decode<PhoneInbox>() } catch (_: ApiError) { null }

    /** What is up in the shade and was answered on another device, or is gone from Beetle, goes here too. */
    private suspend fun settleShown() {
        val up = seat.notifier.itemsUp() + _permits.value.map { ShownItem(Notifier.idOf("permit:${it.id}"), it.id, it.kind, it.seq, hushed = false) }
        if (up.isEmpty()) return
        val from = up.filter { it.seq > 0 }.minOfOrNull { it.seq }
        val got = if (from == null) PhoneInbox() else read(from - 1) ?: PhoneInbox()
        val gone = Tellings.settled(up, got.items, got.seq, _state.value.requests.map { it.id }.toSet())
        seat.notifier.settle(gone)
        keepPermits { list -> list.filterNot { p -> gone.any { it.item == p.id } } }
    }

    /** What a look here is showing (false) or has shown: two at once, since the feed and a push both said there is something, take each once. */
    private val taken = java.util.concurrent.ConcurrentHashMap<Long, Boolean>()

    private suspend fun inbox() {
        settleShown()
        val got = read(prefs.inboxSeq) ?: return
        var waits = false
        for (item in got.items.sortedBy { it.seq }) {
            val was = taken.putIfAbsent(item.seq, false)
            if (was == null) try {
                // Answered or done on another device before this phone looked: nothing to tell.
                val hush = hushed(item)
                if (item.answered == null) show(item, hush)
                // A push said meanwhile that it is to be heard.
                if (item.id in loud()) { if (hush && item.answered == null) aloud(item); loud(loud() - item.id) }
                taken[item.seq] = true
            } catch (e: Throwable) { taken.remove(item.seq); throw e }
            // The other look is still at it: should that one be cut short, the next look has it again.
            else if (!was) waits = true
            if (!waits) prefs.inboxSeq = maxOf(prefs.inboxSeq, item.seq)
        }
        if (!waits && got.seq > prefs.inboxSeq) prefs.inboxSeq = got.seq
    }

    private suspend fun show(item: InboxItem, hush: Boolean) {
        when (item.kind) {
            "notify" -> onceAndroidSaid("notify") { seat.notifier.notice(item.id, item.silicon, item.title, item.text, item.link, item.chat ?: item.silicon?.let { chatOf(it) }, item.seq, hush) }
            "ask" -> onceAndroidSaid("notify") { seat.notifier.question(item.copy(chat = item.chat ?: item.silicon?.let { chatOf(it) }), hush) }
            "photo" -> onceAndroidSaid("notify") { seat.notifier.photoAsk(item.copy(chat = item.chat ?: item.silicon?.let { chatOf(it) }), hush) }
            "alarm" -> if (item.alarm != null) onceAndroidSaid("notify") { seat.notifier.clockOffer(item.copy(chat = item.chat ?: item.silicon?.let { chatOf(it) }), hush) }
            "widget" -> seat.notifier.widgetOffer(item.copy(chat = item.chat ?: item.silicon?.let { chatOf(it) }), hush)
            // A silicon asks to use parts of the phone: with Beetle open the request shows there (ui/Access.kt).
            "access" -> _state.value.requests.firstOrNull { it.id == item.id }?.let { q ->
                if (!asksThere) seat.notifier.accessAsk(q, hush)
            }
            // Allowed somewhere else (the web, another phone): this phone's own settings may still be off.
            // Asked over the page (ui/Access.kt), now or when Beetle is next opened; in the shade
            // too while it is out of sight.
            "setup" -> if (item.device != prefs.deviceId) {
                val off = lacking(item.caps, can())
                if (off.isNotEmpty()) {
                    val note = item.handle ?: item.silicon?.id ?: "all"
                    owe((_owed.value ?: PhoneOwed()).adding(off, item.silicon, note))
                    if (!asksThere) seat.notifier.setupAsk(item, off, capWords(off, _state.value.caps), note, hush)
                }
            }
            // Asked before each thing: with Beetle open over the page (ui/Access.kt), else in the shade.
            "permit" -> {
                keepPermits { list -> list.filterNot { it.id == item.id } + item }
                if (!asksThere) seat.notifier.permitAsk(item, hush)
            }
            "action" -> onceAndroidSaid(item.part) { act(item, hush) }
            // A command on one of their computers waits for a yes, and that computer lets this phone give it.
            "computer" -> { seat.computers.changed(); if (!asksThere) seat.notifier.commandAsk(item, hush) }
            "locate" -> onceAndroidSaid("location") {
                // A push has a few seconds: rather where it last was than nothing at all.
                val here = locate(6_000)
                queue(PhoneEvent(id = "ev-" + item.id, kind = "location", at = Instant.now().toString(), answer = item.id, lat = here?.latitude, lng = here?.longitude, accuracy = here?.accuracy?.toDouble(), inside = here?.let { insideOf(it) }))
            }
        }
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
    private fun chatOf(who: Who): String? = seat.repo.rail.value.items.firstOrNull { it.isSilicon && (it.id == who.id) }?.key

    // ---------- where the phone is ----------

    /** Where the phone is now, or where it last was when that takes longer than [wait]. */
    @SuppressLint("MissingPermission")
    suspend fun locate(wait: Long = 12_000): Location? {
        if (!hasLocation()) return null
        val client = LocationServices.getFusedLocationProviderClient(app)
        val token = CancellationTokenSource()
        val fresh = withTimeoutOrNull(wait) { client.getCurrentLocation(Priority.PRIORITY_BALANCED_POWER_ACCURACY, token.token).await() }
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
        app, 1, Intent(app, GeofenceReceiver::class.java).setAction(GeofenceReceiver.ACTION).forSeat(seat),
        PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0),
    )

    /** Every place gets a geofence (entering and leaving), so silicons know whether the carbon is there. */
    @SuppressLint("MissingPermission")
    fun fences() {
        val client = LocationServices.getGeofencingClient(app)
        client.removeGeofences(fenceIntent())
        fencesSet = true
        if (locationLevel() != "always") return
        // Android watches a hundred for the whole app: several accounts share them.
        val places = _state.value.places.take(90 / Beetle.accounts.all.value.size.coerceAtLeast(1))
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
        val fired = _state.value.rules.filter { r -> !r.paused && r.whenOf.group == null && r.whenOf.kind == "place" && r.whenOf.place == name && (r.whenOf.event ?: "enter") == event }
        queue(PhoneEvent(id = "pl-${System.currentTimeMillis()}-$name-$event", kind = "place", at = at, place = name, event = event), send = fired.isEmpty())
        fired.forEach { fire(it, place = name, event = event) }
        placed(name, entered)
        weigh()
    }

    // ---------- rules: near a kind of place ----------

    private var nearSet = false
    private val nearLock = Mutex()

    private fun nearKept(): NearKept? = own.getString("near", null)
        ?.let { runCatching { BeetleJson.decodeFromString(NearKept.serializer(), it) }.getOrNull() }

    private fun keepNear(k: NearKept?) = own.edit()
        .apply { if (k == null) remove("near") else putString("near", BeetleJson.encodeToString(NearKept.serializer(), k)) }.apply()

    // Its own PendingIntent, so these come and go without touching the geofences of the carbon's places.
    private fun nearIntent(): PendingIntent = PendingIntent.getBroadcast(
        app, 3, Intent(app, GeofenceReceiver::class.java).setAction(GeofenceReceiver.NEAR).forSeat(seat),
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
        if (!seat.open || rules.isEmpty() || locationLevel() != "always") {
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
            NearWorker.later(app, seat)
            return@withLock
        }
        val got = try {
            api.post("/api/phone/near", json("lat" to here.latitude, "lng" to here.longitude, "rules" to JsonArray(rules.map { JsonPrimitive(it.id) }))).decode<NearAnswer>()
        } catch (e: ApiError) {
            Log.i(TAG, "Places nearby: ${e.saying}")
            if (kept != null) nearFences(kept, rules)
            NearWorker.later(app, seat)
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
        if (!got.ok) NearWorker.later(app, seat)
    }.also { weigh() }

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
        if (id == Near.AREA) { if (!entered) NearWorker.now(app, seat); return }
        val (ruleId, i) = Near.parse(id) ?: return
        val now = Instant.now()
        // One of several conditions: where the phone is changed, and the rule is looked at as a whole.
        if ('#' in ruleId) {
            nearLock.withLock {
                val k = nearKept() ?: return
                val place = k.found[ruleId]?.getOrNull(i) ?: return
                val key = Near.key(ruleId, place)
                val meters = where?.let { Near.meters(it.latitude, it.longitude, place.lat, place.lng) }
                val found = if (meters == null) k.found else k.found + (ruleId to k.found[ruleId].orEmpty().map { if (it == place) it.copy(meters = Math.round(meters).toDouble()) else it })
                keepNear(k.copy(found = found, inside = if (entered) k.inside + key else k.inside - key))
            }
            weigh()
            return
        }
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

    /** The rules' conditions that wait on this kind, alone or among others. */
    private fun waitsOn(kind: String): Boolean = _state.value.rules.any { r -> !r.paused && Conditions.leaves(r.whenOf).any { it.kind == kind } }

    /** Whether any rule waits on a Bluetooth device, so a connection is worth looking at. */
    val watchesBluetooth: Boolean get() = waitsOn("bluetooth")

    /** The devices connected, as they were told of one by one since the phone started; and what sound goes to now, which Android does say. */
    private fun linked(): Set<String> = own.getStringSet("linked", null).orEmpty()

    /**
     * A paired device connected or disconnected. A device can drop and come back within seconds
     * (a car starting, a headset waking): a rule fires at most once in a few minutes.
     */
    suspend fun onBluetooth(name: String, connected: Boolean) {
        own.edit().putStringSet("linked", if (connected) linked() + name else linked() - name).apply()
        bluetoothFires(_state.value.rules, name, connected, Instant.now())
            .forEach { fire(it, device = name, event = if (connected) "connect" else "disconnect") }
        weigh()
    }

    // ---------- rules: Wi-Fi ----------

    /** Whether any rule waits on a Wi-Fi network, so the network is worth watching. */
    val watchesWifi: Boolean get() = waitsOn("wifi")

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
        app, 2, Intent(app, WifiReceiver::class.java).setAction(WifiReceiver.ACTION).forSeat(seat),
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
        if (!seat.open || !watchesWifi || !can().wifi) {
            wifiWatch?.let { runCatching { connectivity.unregisterNetworkCallback(it) } }
            wifiWatch = null
            if (wifiSeen) {
                runCatching { connectivity.unregisterNetworkCallback(wifiIntent()) }
                WifiLeftWorker.cancel(app, seat)
                leaveWaits = false
                // Not watching: the network last seen says nothing about what happens from here.
                own.edit().remove("wifi").remove("wifi_seen").apply()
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

    private val wifiSeen: Boolean get() = own.getBoolean("wifi_seen", false)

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
                WifiLeftWorker.wait(app, seat)
            }
            val p = own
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
        weigh()
    }

    // ---------- rules: several conditions, and the newer ones ----------

    private val weighing = Mutex()
    private val weighed: List<Rule> get() = _state.value.rules.filter { !it.paused && Conditions.weighed(it.whenOf) }

    /**
     * What of them holds now, against what held when the phone last looked: one that began to hold
     * fires (Conditions.look). Looked at whenever something in one may have changed: a place, a
     * device, a network, a minute that was waited for, the charger; and every quarter of an hour
     * for what Android tells nobody ([LookWorker]).
     */
    suspend fun weigh() {
        if (!seat.open) return
        val store = own
        val fired = weighing.withLock {
            val rules = weighed
            looks(rules)
            if (rules.isEmpty()) { store.edit().remove("held").apply(); return }
            val facts = facts(rules)
            val before = store.getString("held", null)?.let { runCatching { BeetleJson.decodeFromString(HELD, it) }.getOrNull() }.orEmpty()
            val held = HashMap<String, Boolean>()
            val out = rules.filter { r ->
                val key = Conditions.heldKey(r)
                val look = Conditions.look(r, before[key], facts)
                look.held?.let { held[key] = it }
                look.fires
            }
            store.edit().putString("held", BeetleJson.encodeToString(HELD, held)).apply()
            out
        }
        fired.forEach { fire(it, event = "began", near = Conditions.reached(it, nearKept())) }
        if (fired.any { it.once && Conditions.nears(listOf(it)).isNotEmpty() }) scope.launch { nearLook() }
    }

    /** When the geofence of each place last told, above zero for arriving and below for leaving. */
    private fun placeNews(): Map<String, Long> = own.getString("placed", null)
        ?.let { runCatching { BeetleJson.decodeFromString(NEWS, it) }.getOrNull() }.orEmpty()

    private fun placed(name: String, entered: Boolean) = own.edit()
        .putString("placed", BeetleJson.encodeToString(NEWS, placeNews() + (name to System.currentTimeMillis() * (if (entered) 1 else -1)))).apply()

    private suspend fun facts(rules: List<Rule>): Facts {
        val leaves = rules.flatMap { Conditions.leaves(it.whenOf) }
        val kinds = leaves.map { it.kind }.toSet()
        val names = leaves.filter { it.kind == "signal" }.mapNotNull { it.name }.toSet()
        val inside = if ("place" !in kinds || !hasLocation()) null else {
            val last = withTimeoutOrNull(3_000) { LocationServices.getFusedLocationProviderClient(app).lastKnown() }
            // A geofence that told since then knows better than where the phone last was.
            Conditions.insideNow(last?.let { insideOf(it).toSet() }, last?.time ?: 0, placeNews())
        }
        val near = if ("near" !in kinds) emptyMap() else nearKept()?.let { k ->
            Near.rules(rules).associate { r -> Conditions.nearKey(r.whenOf) to k.inside.any { it.startsWith(r.id + " ") } }
        }.orEmpty()
        val wifi = if (can().wifi) wifiNow().orEmpty() else null
        return Facts(
            inside = inside, near = near,
            bluetooth = if (bluetooth()) (linked() + signals.bluetoothAudio()).toList() else null,
            wifi = wifi, wifiKnown = wifi != null, battery = signals.battery(), charging = signals.charging(),
            apps = if ("app" in kinds && opened("apps")) signals.apps().map { it.lowercase() }.toSet() else null,
            signals = if (names.isEmpty()) emptyMap() else signals.plain(wifi) + (if (names.any { it in SENSED } && opened("sensors")) signals.sense() else emptyMap()),
        )
    }

    private var lookOn: BroadcastReceiver? = null
    private var ticking: Job? = null

    /** What wakes the phone to look: the next minute one of [rules] waits for; while Beetle runs, what Android tells a running app; else its quarter-hour. */
    private fun looks(rules: List<Rule>) {
        val manager = app.getSystemService(AlarmManager::class.java)
        val next = rules.mapNotNull { Conditions.nextLook(it.whenOf, Instant.now()) }.minOrNull()
        if (next == null) manager.cancel(alarmIntent(LOOK))
        else if (exactAlarms()) manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.toEpochMilli() + 500, alarmIntent(LOOK))
        else manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.toEpochMilli() + 500, alarmIntent(LOOK))
        val kinds = rules.flatMap { Conditions.leaves(it.whenOf) }.map { it.kind }.toSet()
        val told = kinds.any { it in setOf("battery", "charging", "app", "signal", "bluetooth") }
        LookWorker.schedule(app, seat, quarter = told, charging = "charging" in kinds || "battery" in kinds)
        if (told && lookOn == null) {
            val r = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { scope.launch { weigh() } } }
            val f = IntentFilter().apply { LOOK_ON.forEach(::addAction) }
            ContextCompat.registerReceiver(app, r, f, ContextCompat.RECEIVER_NOT_EXPORTED)
            ContextCompat.registerReceiver(app, r, IntentFilter().apply { addAction(Intent.ACTION_PACKAGE_ADDED); addAction(Intent.ACTION_PACKAGE_REMOVED); addDataScheme("package") }, ContextCompat.RECEIVER_NOT_EXPORTED)
            lookOn = r
        } else if (!told) lookOn?.let { runCatching { app.unregisterReceiver(it) }; lookOn = null }
        // On screen, what nobody tells of (steps, the light) is looked at every half minute.
        if (told && Beetle.inApp) { if (ticking?.isActive != true) ticking = scope.launch { while (Beetle.inApp) { delay(30_000); weigh() } } }
    }

    // ---------- what a silicon wants done with a part of the phone ----------

    private val _waiting = MutableStateFlow(prefsWaiting())
    /** Actions that take the carbon: Beetle open, a photo picked, Android's leave for one thing (ui/Actions.kt asks). */
    val waiting: StateFlow<List<Waiting>> = _waiting.asStateFlow()

    private fun prefsWaiting(): List<Waiting> = own.getString("waiting", null)
        ?.let { runCatching { BeetleJson.decodeFromString(ListSerializer(Waiting.serializer()), it) }.getOrNull() }.orEmpty()

    private fun keepWaiting(list: List<Waiting>) {
        _waiting.value = list
        own.edit().putString("waiting", BeetleJson.encodeToString(ListSerializer(Waiting.serializer()), list)).apply()
    }

    /** Does what a silicon asked, or asks the carbon when it takes them. Beetle checked who may; the phone looks again for itself. */
    suspend fun act(item: InboxItem, hush: Boolean = false) {
        val part = item.part ?: return
        val action = item.action ?: return
        val mode = _state.value.caps.firstOrNull { it.id == part }?.mode
        val s = _state.value.silicons.firstOrNull { it.handle == item.handle || it.id == item.silicon?.id }
        if (s == null || mode == null || !s.allowed || !may(mode, s.access[part])) return acted(item.id, "refused", error = "They have not allowed you ${capLabel(part, _state.value.caps).lowercase()} on this phone.")
        try {
            val done = withTimeoutOrNull(20_000) { parts.act(part, action, Args(item.args ?: JsonObject(emptyMap())), Beetle.inFront) } ?: throw PartProblem("The phone took too long.")
            acted(item.id, "done", result = done)
        } catch (e: PartWaits) {
            keepWaiting(_waiting.value.filterNot { it.item.id == item.id || it.old } + Waiting(item, e.need.name, System.currentTimeMillis()))
            acted(item.id, "waiting")
            if (!asksThere) seat.notifier.actionAsk(item, e.need, hush)
        } catch (e: PartProblem) {
            acted(item.id, e.state, error = e.words)
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            Log.w(TAG, "$part $action", e)
            acted(item.id, "failed", error = "The phone could not do it: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    /** Beetle has the carbon's attention: what waited only for that goes on. The rest is asked over the page (ui/Actions.kt). */
    suspend fun here() = _waiting.value.filter { it.need == Need.Open.name }.forEach { goOn(it.item.id) }

    /** The carbon is here now: what waited for them is tried again. */
    suspend fun goOn(id: String) {
        val w = _waiting.value.firstOrNull { it.item.id == id } ?: return
        keepWaiting(_waiting.value - w)
        seat.notifier.cancelAction(id)
        if (!w.old) act(w.item)
    }

    /** They did it themselves (picked photos: [result]), or would rather not. */
    suspend fun settle(id: String, result: JsonObject?) {
        keepWaiting(_waiting.value.filterNot { it.item.id == id })
        seat.notifier.cancelAction(id)
        if (result != null) acted(id, "done", result = result) else acted(id, "refused", error = "They did not want to.")
    }

    /** What came of an action; with no network, told once there is one. */
    private suspend fun acted(id: String, state: String, result: JsonObject? = null, error: String? = null) {
        val body = json("state" to state, "result" to result, "error" to error)
        if (!tell(id, body) && state != "waiting") {
            withContext(Dispatchers.IO) { File(outbox, "$id.json").writeText(body.toString()) }
            EventWorker.later(app)
        }
    }

    private val outbox: File get() = File(app.filesDir, seat.named("actions")).apply { mkdirs() }

    /** False when Beetle can't be reached now. */
    private suspend fun tell(id: String, body: JsonObject): Boolean = try {
        api.post("/api/phone/devices/${Api.enc(prefs.deviceId)}/actions/${Api.enc(id)}", body)
        true
    } catch (e: ApiError) {
        Log.i(TAG, "Action $id: ${e.saying}")
        !(e.offline || e.status >= 500)
    }

    private suspend fun flushActed() {
        for (f in withContext(Dispatchers.IO) { outbox.listFiles().orEmpty().toList() }) {
            val body = runCatching { BeetleJson.parseToJsonElement(f.readText()).jsonObject }.getOrNull()
            // Beetle drops what nobody waits for any more after a day.
            if (body != null && System.currentTimeMillis() - f.lastModified() < 24 * 3600_000L && !tell(f.name.removeSuffix(".json"), body)) { EventWorker.later(app); return }
            f.delete()
        }
    }

    // ---------- rules: times ----------

    private fun alarmIntent(rule: String): PendingIntent = PendingIntent.getBroadcast(
        app, Notifier.idOf("rule:$rule"), Intent(app, AlarmReceiver::class.java).setAction(AlarmReceiver.ACTION).putExtra("rule", rule).forSeat(seat),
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
        if (id == LOOK) { weigh(); return }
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
            seat.notifier.notice("rule:${r.id}:${System.currentTimeMillis() / 60_000}", who, n.title, n.text, null, r.handle?.let { "s:$it" })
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

    private fun pending(): List<PhoneEvent> = own.getString("events", null)
        ?.let { runCatching { BeetleJson.decodeFromString(events, it) }.getOrNull() } ?: emptyList()

    private fun keep(list: List<PhoneEvent>) = own.edit()
        .putString("events", BeetleJson.encodeToString(events, list.takeLast(200))).apply()

    private suspend fun queue(e: PhoneEvent, send: Boolean = true) {
        lock.withLock { keep(pending() + e) }
        if (send) flush()
    }

    /** Sends what Beetle has not heard yet; anything that fails waits for the network (EventWorker). */
    suspend fun flush() {
        flushActed()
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
        NearWorker.cancel(app, seat)
        val manager = app.getSystemService(AlarmManager::class.java)
        _state.value.rules.forEach { manager.cancel(alarmIntent(it.id)) }
        manager.cancel(alarmIntent(LOOK))
        LookWorker.schedule(app, seat, quarter = false, charging = false)
        lookOn?.let { runCatching { app.unregisterReceiver(it) }; lookOn = null }
        signals.watchMotion(false)
        parts.pictures.forget()
        _waiting.value.forEach { seat.notifier.cancelAction(it.item.id) }
        _waiting.value = emptyList()
        _permits.value.forEach { seat.notifier.cancelPermit(it.id) }
        _permits.value = emptyList()
        turningOn(emptySet())
        taken.clear()
        quiet.clear()
        outbox.listFiles()?.forEach { it.delete() }
        alarmed = emptySet()
        wifiWatch?.let { runCatching { connectivity.unregisterNetworkCallback(it) } }
        wifiWatch = null
        runCatching { connectivity.unregisterNetworkCallback(wifiIntent()) }
        WifiLeftWorker.cancel(app, seat)
        leaveWaits = false
        _state.value = PhoneState()
        confirmed = PhoneState()
        own.edit().clear().apply()
        SiliconWidgets.forget(app)
        if (Beetle.accounts.only) SyncWorker.cancel(app)
    }

    /** Nothing of this account's silicons is watched for while its organization doesn't let Beetle in. What they set stays, and goes on afterwards ([restore]). */
    fun rest() {
        runCatching { LocationServices.getGeofencingClient(app).removeGeofences(fenceIntent()) }
        NearWorker.cancel(app, seat)
        val manager = app.getSystemService(AlarmManager::class.java)
        _state.value.rules.forEach { manager.cancel(alarmIntent(it.id)) }
        alarmed = emptySet()
        LookWorker.schedule(app, seat, quarter = false, charging = false)
        signals.watchMotion(false)
        turningOn(emptySet())
        scope.launch { nearLook() }
        scope.launch { wifi() }
    }

    /** After a restart or an update: geofences and alarms are set again, and the Wi-Fi network watched. */
    fun restore() {
        if (!seat.open) return
        fences()
        alarms()
        nearSet = true
        scope.launch { nearLook() }
        scope.launch { wifi() }
        // Nothing is connected to a phone that just started, or not told of yet.
        own.edit().remove("linked").apply()
        scope.launch { weigh() }
        // A countdown ticks from the time since boot: after a restart it is set again.
        SiliconWidgets.redraw(app)
    }

    companion object {
        private const val TAG = "BeetlePhone"
        /** How long a silicon's action waits while Android is asked for its part. */
        private const val ANDROID_WAIT = 120_000L
        /** The alarm for the next minute a rule made of several conditions waits for. */
        const val LOOK = "*look*"
        private val HELD = MapSerializer(String.serializer(), Boolean.serializer())
        private val NEWS = MapSerializer(String.serializer(), Long.serializer())
        private val SENSED = setOf("altitude", "steps", "motion", "orientation", "light", "pressure")
        /** What Android tells a running app of the moment it changes. */
        private val LOOK_ON = listOf(
            Intent.ACTION_POWER_CONNECTED, Intent.ACTION_POWER_DISCONNECTED, Intent.ACTION_BATTERY_LOW, Intent.ACTION_BATTERY_OKAY, Intent.ACTION_HEADSET_PLUG,
            Intent.ACTION_SCREEN_ON, Intent.ACTION_SCREEN_OFF, android.os.PowerManager.ACTION_POWER_SAVE_MODE_CHANGED, android.app.NotificationManager.ACTION_INTERRUPTION_FILTER_CHANGED,
        )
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

/** Something a silicon asked of the phone that takes the carbon, and what it takes ([Need]). */
@Serializable
data class Waiting(val item: InboxItem, val need: String, val at: Long) {
    /** Beetle dropped it by now: what changes something at that moment (the clipboard, the torch) is worth doing for a quarter of an hour, the rest for a day. */
    val old: Boolean get() = System.currentTimeMillis() - at > if (item.part in setOf("media", "clipboard", "device")) 15 * 60_000L else 24 * 3600_000L
}

private const val SLOT = "slot"
/** A job says which account it is for by that one's place on the phone. */
internal fun Seat.asInput() = workDataOf(SLOT to slot)
/** The account this job is for, while it is here. One from before there were several says nothing: it is the first's. */
internal val CoroutineWorker.seat: Seat? get() = (inputData.getString(SLOT) ?: "").let { slot -> Beetle.accounts.all.value.firstOrNull { it.slot == slot && it.open } }

/** Looks at the rules made of several conditions: every quarter of an hour, and as the phone starts to charge. */
class LookWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        seat?.run { within { phone.weigh() } }
        return Result.success()
    }

    companion object {
        /** What was asked of Android last, for each account. */
        private val asked = java.util.concurrent.ConcurrentHashMap<String, String>()

        /** Android runs no app more often than this by itself. */
        fun schedule(context: Context, seat: Seat, quarter: Boolean, charging: Boolean) {
            val m = WorkManager.getInstance(context)
            // Asked at every look: only what changed goes to Android.
            val now = "$quarter $charging ${seat.phone.signals.charging()}"
            if (asked.put(seat.slot, now) == now) return
            val quarterly = seat.named("beetle-look")
            val plugged = seat.named("beetle-look-charging")
            if (quarter) m.enqueueUniquePeriodicWork(quarterly, ExistingPeriodicWorkPolicy.KEEP, PeriodicWorkRequestBuilder<LookWorker>(15, java.util.concurrent.TimeUnit.MINUTES).setInputData(seat.asInput()).build())
            else m.cancelUniqueWork(quarterly)
            if (charging && seat.phone.signals.charging() == false) m.enqueueUniqueWork(
                plugged, ExistingWorkPolicy.KEEP,
                OneTimeWorkRequestBuilder<LookWorker>().setConstraints(Constraints.Builder().setRequiresCharging(true).build()).setInputData(seat.asInput()).build(),
            ) else if (!charging) m.cancelUniqueWork(plugged)
        }
    }
}

/** Google Play services' last known place, awaited: null when it has none. */
@SuppressLint("MissingPermission")
private suspend fun com.google.android.gms.location.FusedLocationProviderClient.lastKnown(): Location? = lastLocation.await()

/** Waits for the network, then sends the phone's events Beetle has not heard yet. */
class EventWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        Beetle.accounts.all.value.filter { it.open }.forEach { s -> s.within { s.phone.flush() } }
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
        seat?.run { within { phone.nearLook(force = true) } }
        return Result.success()
    }

    companion object {
        private const val NAME = "beetle-near"
        private fun work(seat: Seat, delayMinutes: Long) = OneTimeWorkRequestBuilder<NearWorker>().setInputData(seat.asInput())
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setInitialDelay(delayMinutes, java.util.concurrent.TimeUnit.MINUTES)
            .build()

        /** The phone left the area it asked about. */
        fun now(context: Context, seat: Seat) { WorkManager.getInstance(context).enqueueUniqueWork(seat.named(NAME), ExistingWorkPolicy.REPLACE, work(seat, 0)) }

        /** The last asking failed (no fix, no network, or the map did not answer): again in a while. */
        fun later(context: Context, seat: Seat) { WorkManager.getInstance(context).enqueueUniqueWork(seat.named(NAME), ExistingWorkPolicy.KEEP, work(seat, 15)) }

        fun cancel(context: Context, seat: Seat) = WorkManager.getInstance(context).cancelUniqueWork(seat.named(NAME))
    }
}

/**
 * Waits for mobile data, then looks at the Wi-Fi network: with Beetle asleep in the background,
 * Android has no other way to tell it the phone left Wi-Fi.
 */
class WifiLeftWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val seat = seat ?: return Result.success()
        // Android can wake it too early: the phone only just joined, or its Wi-Fi has no internet. It waits on.
        return if (seat.within { seat.phone.wifiLeft() }) Result.success() else Result.retry()
    }

    companion object {
        private const val NAME = "beetle-wifi-left"

        fun wait(context: Context, seat: Seat) {
            val work = OneTimeWorkRequestBuilder<WifiLeftWorker>().setInputData(seat.asInput())
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.METERED).build())
                .build()
            // Keep: one wait at a time, and one that is waiting on after an early wake stays.
            WorkManager.getInstance(context).enqueueUniqueWork(seat.named(NAME), ExistingWorkPolicy.KEEP, work)
        }

        fun cancel(context: Context, seat: Seat) = WorkManager.getInstance(context).cancelUniqueWork(seat.named(NAME))
    }
}

/** Google Play services' tasks, awaited without another library. */
suspend fun <T> Task<T>.await(): T? = suspendCancellableCoroutine { c ->
    addOnSuccessListener { c.resume(it) }
    addOnFailureListener { c.resume(null) }
    addOnCanceledListener { c.resume(null) }
}
