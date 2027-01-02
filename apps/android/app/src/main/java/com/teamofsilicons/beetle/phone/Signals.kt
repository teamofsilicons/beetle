package com.teamofsilicons.beetle.phone

import android.Manifest
import android.annotation.SuppressLint
import android.app.Application
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import androidx.core.content.ContextCompat
import com.google.android.gms.location.ActivityRecognition
import com.google.android.gms.location.ActivityTransition
import com.google.android.gms.location.ActivityTransitionRequest
import com.google.android.gms.location.ActivityTransitionResult
import com.google.android.gms.location.DetectedActivity
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.Seat.Companion.forSeat
import com.teamofsilicons.beetle.data.BeetleJson
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import java.time.LocalDate
import java.time.ZoneId
import java.util.Locale
import kotlin.coroutines.resume
import kotlin.math.abs
import kotlin.math.round

/** The step counter counts from the phone's last start, never from midnight: what it read as the day began, and what came before a restart. */
@Serializable
data class StepsKept(val day: String = "", val base: Long = 0, val last: Long = 0, val before: Long = 0) {
    val steps: Long get() = before + last - base

    companion object {
        /** The counter read [counter] on [day]: a new day starts from the last reading, a restart from nothing. */
        fun next(k: StepsKept?, counter: Long, day: String): StepsKept = when {
            k == null -> StepsKept(day, counter, counter)
            k.day != day -> StepsKept(day, if (counter >= k.last) k.last else 0, counter)
            counter >= k.last -> k.copy(last = counter)
            else -> StepsKept(day, 0, counter, k.steps)
        }
    }
}

/**
 * What this phone tells of itself (`signals`): only what Android gives any app without asking, and,
 * once the carbon allowed `sensors` or `apps`, those. What can't be told is left out.
 */
class Signals(private val app: Application, private val seat: Seat) {
    private val kept get() = seat.shared("beetle-phone")

    // ---------- the battery ----------

    private fun batteryNow(): Intent? = ContextCompat.registerReceiver(app, null, IntentFilter(Intent.ACTION_BATTERY_CHANGED), ContextCompat.RECEIVER_NOT_EXPORTED)

    /** 0 to 1. */
    fun battery(): Double? = batteryNow()?.let { i ->
        val level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
        if (level < 0 || scale <= 0) null else level.toDouble() / scale
    }

    fun charging(): Boolean? = batteryNow()?.getIntExtra(BatteryManager.EXTRA_STATUS, -1)?.takeIf { it > 0 }
        ?.let { it == BatteryManager.BATTERY_STATUS_CHARGING || it == BatteryManager.BATTERY_STATUS_FULL }

    // ---------- the sound ----------

    private val audio get() = app.getSystemService(AudioManager::class.java)

    /** What the carbon hears through, by the name on it; false for the phone's own speaker. */
    fun headphones(): JsonPrimitive {
        val on = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).firstOrNull { it.type in HEADPHONES } ?: return JsonPrimitive(false)
        val name = on.productName?.toString()?.trim().orEmpty()
        // A cable has no name of its own: Android gives the phone's.
        return if (on.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES || on.type == AudioDeviceInfo.TYPE_WIRED_HEADSET || name.isEmpty() || name == Build.MODEL) JsonPrimitive(true) else JsonPrimitive(name)
    }

    /** The Bluetooth devices sound goes to now. Android tells an app of no others, but of each as it connects ([Phone.onBluetooth]). */
    fun bluetoothAudio(): List<String> = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        .filter { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP || it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || (Build.VERSION.SDK_INT >= 31 && it.type == AudioDeviceInfo.TYPE_BLE_HEADSET) }
        .mapNotNull { it.productName?.toString()?.trim()?.takeIf(String::isNotEmpty) }.distinct()

    fun volume(stream: Int = AudioManager.STREAM_MUSIC): Double = audio.getStreamVolume(stream).toDouble() / audio.getStreamMaxVolume(stream).coerceAtLeast(1)

    // ---------- the rest ----------

    fun network(): String {
        val m = app.getSystemService(ConnectivityManager::class.java)
        val caps = runCatching { m.getNetworkCapabilities(m.activeNetwork) }.getOrNull() ?: return "none"
        return when {
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
            else -> "other"
        }
    }

    fun dnd(): Boolean? = when (app.getSystemService(NotificationManager::class.java).currentInterruptionFilter) {
        NotificationManager.INTERRUPTION_FILTER_ALL -> false
        NotificationManager.INTERRUPTION_FILTER_UNKNOWN -> null
        else -> true
    }

    /** What any app may know. [wifi] is the network's name, "" on none, null when it may not be read. */
    fun plain(wifi: String?): Map<String, JsonElement> {
        val power = app.getSystemService(PowerManager::class.java)
        return listOfNotNull(
            "tz" to JsonPrimitive(ZoneId.systemDefault().id),
            "locale" to JsonPrimitive(Locale.getDefault().toLanguageTag()),
            battery()?.let { "battery" to JsonPrimitive(hundredths(it)) },
            charging()?.let { "charging" to JsonPrimitive(it) },
            "low_power" to JsonPrimitive(power.isPowerSaveMode),
            wifi?.let { "wifi" to JsonPrimitive(it) },
            "network" to JsonPrimitive(network()),
            "os" to JsonPrimitive("Android ${Build.VERSION.RELEASE}"),
            "model" to JsonPrimitive(Build.MODEL),
            "dark" to JsonPrimitive(app.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES),
            "screen_on" to JsonPrimitive(power.isInteractive),
            "headphones" to headphones(),
            "volume" to JsonPrimitive(hundredths(volume())),
            dnd()?.let { "dnd" to JsonPrimitive(it) },
        ).toMap()
    }

    /** The apps with a place on the home screen, by the name under their icon (<queries> in the manifest lets Beetle see those). */
    fun apps(): List<String> {
        val pm = app.packageManager
        val main = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val found = if (Build.VERSION.SDK_INT >= 33) pm.queryIntentActivities(main, PackageManager.ResolveInfoFlags.of(0)) else @Suppress("DEPRECATION") pm.queryIntentActivities(main, 0)
        return found.map { it.activityInfo.applicationInfo.loadLabel(pm).toString().trim() }.filter { it.isNotEmpty() }.distinctBy { it.lowercase() }.sortedBy { it.lowercase() }
    }

    // ---------- the sensors ----------

    private val sensors get() = app.getSystemService(SensorManager::class.java)
    val hasSensors: Boolean get() = listOf(Sensor.TYPE_STEP_COUNTER, Sensor.TYPE_LIGHT, Sensor.TYPE_PRESSURE, Sensor.TYPE_ACCELEROMETER).any { sensors.getDefaultSensor(it) != null }

    /** Steps and movement: Android asks the carbon for these. The light, the air and how the phone is held it does not. */
    val movement: Boolean get() = Build.VERSION.SDK_INT < 29 || ContextCompat.checkSelfPermission(app, Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED

    suspend fun sense(): Map<String, JsonElement> = coroutineScope {
        val steps = async { stepsToday() }
        val light = async { once(Sensor.TYPE_LIGHT)?.firstOrNull() }
        val air = async { once(Sensor.TYPE_PRESSURE)?.firstOrNull() }
        val held = async { once(Sensor.TYPE_ACCELEROMETER)?.let { facing(it[0], it[1], it[2]) } }
        listOfNotNull(
            steps.await()?.let { "steps" to JsonPrimitive(it) },
            motion()?.let { "motion" to JsonPrimitive(it) },
            light.await()?.let { "light" to JsonPrimitive(it.toInt()) },
            air.await()?.let { "pressure" to JsonPrimitive(round(it * 10.0) / 10) },
            held.await()?.let { "orientation" to JsonPrimitive(it) },
        ).toMap()
    }

    /** The next thing a sensor says, or null when there is none, or it says nothing for a moment. */
    private suspend fun once(type: Int): FloatArray? {
        val s = sensors.getDefaultSensor(type) ?: return null
        return withTimeoutOrNull(1_500) {
            suspendCancellableCoroutine { c ->
                val listener = object : SensorEventListener {
                    override fun onSensorChanged(e: SensorEvent) { sensors.unregisterListener(this); if (c.isActive) c.resume(e.values.copyOf()) }
                    override fun onAccuracyChanged(s: Sensor?, a: Int) {}
                }
                c.invokeOnCancellation { sensors.unregisterListener(listener) }
                if (!sensors.registerListener(listener, s, SensorManager.SENSOR_DELAY_NORMAL)) { if (c.isActive) c.resume(null) }
            }
        }
    }

    /** Steps since midnight, as far as Beetle saw the counter: its first reading of a phone is where it starts from. */
    private suspend fun stepsToday(): Long? {
        if (!movement) return null
        val counter = once(Sensor.TYPE_STEP_COUNTER)?.firstOrNull()?.toLong() ?: return null
        val was = kept.getString("steps", null)?.let { runCatching { BeetleJson.decodeFromString(StepsKept.serializer(), it) }.getOrNull() }
        val now = StepsKept.next(was, counter, LocalDate.now().toString())
        kept.edit().putString("steps", BeetleJson.encodeToString(StepsKept.serializer(), now)).apply()
        return now.steps
    }

    /** How the carbon moves, as Google's Play services last told it. */
    fun motion(): String? = if (movement) kept.getString("motion", null) else null

    private fun motionIntent(): PendingIntent = PendingIntent.getBroadcast(
        app, 4, Intent(app, MotionReceiver::class.java).setAction(MotionReceiver.ACTION).forSeat(seat),
        PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0),
    )

    private var watching = false

    /** Told as they start to walk, run, ride, drive or stay still: for silicons allowed the sensors, and nobody else. */
    @SuppressLint("MissingPermission")
    fun watchMotion(on: Boolean) {
        val want = on && movement
        if (want == watching) return
        watching = want
        val client = ActivityRecognition.getClient(app)
        if (want) runCatching {
            client.requestActivityTransitionUpdates(ActivityTransitionRequest(MOTION.keys.map {
                ActivityTransition.Builder().setActivityType(it).setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_ENTER).build()
            }), motionIntent())
        } else {
            runCatching { client.removeActivityTransitionUpdates(motionIntent()) }
            kept.edit().remove("motion").apply()
        }
    }

    fun moved(type: Int) { MOTION[type]?.let { kept.edit().putString("motion", it).apply() } }

    companion object {
        private val HEADPHONES = setOfNotNull(
            AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_HEARING_AID, if (Build.VERSION.SDK_INT >= 31) AudioDeviceInfo.TYPE_BLE_HEADSET else null,
        )
        private val MOTION = mapOf(
            DetectedActivity.IN_VEHICLE to "driving", DetectedActivity.ON_BICYCLE to "cycling", DetectedActivity.RUNNING to "running",
            DetectedActivity.WALKING to "walking", DetectedActivity.STILL to "still",
        )

        private fun hundredths(v: Double) = round(v * 100) / 100

        /** How the phone is held, from where down is: null while it is shaken or thrown about. */
        fun facing(x: Float, y: Float, z: Float): String? = when {
            z > 8.5f -> "face_up"
            z < -8.5f -> "face_down"
            abs(y) > 6.5f && abs(y) > abs(x) -> "portrait"
            abs(x) > 6.5f -> "landscape"
            else -> null
        }
    }
}

/** They started to walk, run, ride, drive, or came to rest. */
class MotionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val last = ActivityTransitionResult.extractResult(intent)?.transitionEvents?.lastOrNull() ?: return
        val seat = Seat.of(intent) ?: return
        seat.phone.signals.moved(last.activityType)
        later(seat) { Beetle.phone.weigh() }
    }

    companion object { const val ACTION = "com.teamofsilicons.beetle.phone.MOTION" }
}
