package com.teamofsilicons.beetle.phone

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.BuildConfig
import com.teamofsilicons.beetle.accounts.Seat
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Runs [work] for [seat] past the receiver's return. The system hears that it is done after a few seconds at most, as
 * it wants; the work itself goes on while Beetle lives, so what became of it is still told.
 */
internal fun BroadcastReceiver.later(seat: Seat, work: suspend () -> Unit) {
    val done = goAsync()
    val job = seat.scope.launch { work() }
    Beetle.always.launch { try { withTimeoutOrNull(9_000) { job.join() } } finally { done.finish() } }
}

/** The phone arrived at one of the carbon's places, or left it. */
class GeofenceReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val seat = Seat.of(intent) ?: return
        // A debug build can be told by hand (adb) that the phone came near a place: an emulator
        // whose Google location accuracy is off has no geofencing to say so.
        if (BuildConfig.DEBUG) intent.getStringExtra("near")?.let { id ->
            val entered = intent.getBooleanExtra("entered", true)
            later(seat) { Beetle.phone.onNear(id, entered, null) }
            return
        }
        val event = GeofencingEvent.fromIntent(intent) ?: return
        if (event.hasError()) { Log.w("BeetlePhone", "Geofence error ${event.errorCode}"); return }
        val entered = when (event.geofenceTransition) {
            Geofence.GEOFENCE_TRANSITION_ENTER -> true
            Geofence.GEOFENCE_TRANSITION_EXIT -> false
            else -> return
        }
        val names = event.triggeringGeofences?.map { it.requestId }.orEmpty()
        val where = event.triggeringLocation
        later(seat) {
            names.forEach {
                // A place of a kind a rule waits for ("near a flower shop"), or one of the carbon's own places.
                if (it.startsWith("near|")) Beetle.phone.onNear(it, entered, where) else Beetle.phone.onPlace(it, entered)
            }
        }
    }

    companion object {
        const val ACTION = "com.teamofsilicons.beetle.phone.GEOFENCE"
        const val NEAR = "com.teamofsilicons.beetle.phone.NEAR"
    }
}

/** A time rule's moment came. */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val rule = intent.getStringExtra("rule") ?: return
        later(Seat.of(intent) ?: return) { Beetle.phone.onAlarm(rule) }
    }

    companion object { const val ACTION = "com.teamofsilicons.beetle.phone.ALARM" }
}

/**
 * A Bluetooth device connected to the phone, or went (the car, headphones): the rules waiting on
 * it fire. Android still delivers these to an app that isn't running, so this needs nothing kept on.
 */
class BluetoothReceiver : BroadcastReceiver() {
    @SuppressLint("MissingPermission")
    override fun onReceive(context: Context, intent: Intent) {
        val connected = when (intent.action) {
            BluetoothDevice.ACTION_ACL_CONNECTED -> true
            BluetoothDevice.ACTION_ACL_DISCONNECTED -> false
            else -> return
        }
        // Each account whose silicons may know of it, for itself.
        val told = Beetle.accounts.all.value.filter { s -> s.signedIn && s.inside { s.phone.watchesBluetooth && s.phone.bluetooth() } }
        if (told.isEmpty()) return
        val device = (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
            else @Suppress("DEPRECATION") intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)) ?: return
        val name = runCatching { (if (Build.VERSION.SDK_INT >= 30) device.alias else null) ?: device.name }.getOrNull()?.takeIf { it.isNotBlank() } ?: return
        val done = goAsync()
        val jobs = told.map { s -> s.scope.launch { s.phone.onBluetooth(name, connected) } }
        Beetle.always.launch { try { withTimeoutOrNull(9_000) { jobs.joinAll() } } finally { done.finish() } }
    }
}

/**
 * The phone got on Wi-Fi while a rule waits on a network. Android sends this once per asking, to
 * the app even when it isn't running (Phone.wifi asks again whenever the phone is off Wi-Fi).
 */
class WifiReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION) return
        later(Seat.of(intent)?.takeIf { it.signedIn } ?: return) { Beetle.phone.wifiWoke() }
    }

    companion object { const val ACTION = "com.teamofsilicons.beetle.phone.WIFI" }
}

/**
 * "Not now" or "Deny", tapped in the notification of what a silicon asked to use. (A yes
 * opens Beetle instead, where Android's own questions can follow.)
 */
class AccessReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val seat = Seat.of(intent) ?: return
        val id = intent.getStringExtra(ID) ?: return
        seat.notifier.cancelAccess(id)
        val answer = intent.getStringExtra(ANSWER) ?: "later"
        later(seat) { Beetle.phone.answerRequest(id, answer) }
    }

    companion object {
        private const val ID = "id"
        private const val ANSWER = "answer"
        fun intent(context: Context, id: String, answer: String): Intent = Intent(context, AccessReceiver::class.java)
            .setAction("com.teamofsilicons.beetle.phone.ACCESS_${answer.uppercase()}.$id").putExtra(ID, id).putExtra(ANSWER, answer)
    }
}

/** After a restart or an update the system forgets geofences and alarms: they are set again. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED, "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED" -> Beetle.accounts.each { it.phone.restore() }
        }
    }
}
