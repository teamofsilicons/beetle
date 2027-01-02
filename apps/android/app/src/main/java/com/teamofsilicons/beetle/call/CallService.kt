package com.teamofsilicons.beetle.call

import android.Manifest
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.notify.Notifier

/**
 * Keeps Beetle running while a call is on, with the call's notification (hang up from it, or tap
 * it to go back to the call). The call itself lives in [Calls]. Android is told what the call uses,
 * again when the camera comes on or goes off, or the phone's screen is shown ([uses]).
 */
class CallService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        running = this
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (coming > 0) coming--
        val ui = Beetle.calls.now.value
        if (!show(ui) || ui == null || ui.over) {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
        return START_NOT_STICKY
    }

    /** In front, with the call's notification, saying what the call uses. */
    private fun show(ui: CallUi?): Boolean {
        val notification = Beetle.calls.seat.notifier.ongoingCall(ui ?: CallUi(key = null, title = "Beetle", who = Who(), group = false, phase = Phase.Over, words = "Call ended"))
        val mic = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        val film = Beetle.calls.camera.filming && CallCamera.granted(this)
        val cast = Beetle.calls.camera.casting
        val types = buildList {
            if (Build.VERSION.SDK_INT >= 30 && mic && cast) add(ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL)
            if (Build.VERSION.SDK_INT >= 29 && cast) add(ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION or ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL)
            if (Build.VERSION.SDK_INT >= 30 && mic && film) add(ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL)
            if (Build.VERSION.SDK_INT >= 30 && mic) add(ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL)
            if (Build.VERSION.SDK_INT >= 30 && mic) add(ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
            if (Build.VERSION.SDK_INT >= 29) add(ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL)
            add(0)
        }
        // The microphone type needs Beetle on screen when the service starts; a phone call's is enough otherwise.
        return types.any { type ->
            runCatching { ServiceCompat.startForeground(this, Notifier.CALL_ID, notification, type); true }
                .onFailure { Log.i(TAG, "Foreground type $type refused", it) }.getOrDefault(false)
        }
    }

    override fun onDestroy() {
        if (running === this) running = null
        super.onDestroy()
    }

    companion object {
        private const val TAG = "BeetleCallService"
        @Volatile private var running: CallService? = null
        /** Starts Android has yet to pass on: it takes a service that is stopped before that for a fault of the app. */
        private var coming = 0

        /**
         * Also once a call answered from a headset or a notification has its screen up: Android lets a
         * service begun in the background hear the microphone only when it is started again from there.
         */
        fun start(context: Context) {
            coming++
            runCatching { ContextCompat.startForegroundService(context, Intent(context, CallService::class.java)) }
                .onFailure { coming--; Log.w(TAG, "Could not start the call service", it) }
        }

        /** The camera came on, or went off; or the screen is shown, or no longer. */
        fun uses() {
            val ui = Beetle.calls.now.value?.takeIf { !it.over } ?: return
            running?.show(ui)
        }

        /** The call's notification says what changed. */
        fun update(context: Context) {
            if (running == null) return
            val ui = Beetle.calls.now.value ?: return
            if (!Notifier.allowed(context)) return
            @Suppress("MissingPermission")
            runCatching { NotificationManagerCompat.from(context).notify(Notifier.CALL_ID, Beetle.calls.seat.notifier.ongoingCall(ui)) }
        }

        fun stop(context: Context) {
            // It sees by itself that the call is over.
            if (coming > 0) return
            val s = running
            running = null
            NotificationManagerCompat.from(context).cancel(Notifier.CALL_ID)
            if (s != null) {
                ServiceCompat.stopForeground(s, ServiceCompat.STOP_FOREGROUND_REMOVE)
                s.stopSelf()
            } else {
                context.stopService(Intent(context, CallService::class.java))
            }
        }
    }
}

/** The buttons of a call's notifications: hang up, mute (from the small picture), decline a call ringing here, and turn down one sent here. */
class CallActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Beetle.init(context.applicationContext as android.app.Application)
        // For a call that was asked about, or rang, in one of the accounts here.
        val seat = Seat.of(intent) ?: return
        seat.inside { act(intent) }
    }

    private fun act(intent: Intent) {
        when (intent.action) {
            HANG_UP -> Beetle.calls.end()
            MUTE -> Beetle.calls.now.value?.let { Beetle.calls.setMuted(!it.muted) }
            NOT_HERE -> intent.getStringExtra("ringid")?.let { Beetle.calls.refuse(it) }
            DECLINE -> intent.getStringExtra("ringid")?.let { Beetle.calls.decline(it, intent.getStringExtra("invitation")) }
        }
    }

    companion object {
        const val HANG_UP = "com.teamofsilicons.beetle.call.HANG_UP"
        const val DECLINE = "com.teamofsilicons.beetle.call.DECLINE"
        const val MUTE = "com.teamofsilicons.beetle.call.MUTE"
        const val NOT_HERE = "com.teamofsilicons.beetle.call.NOT_HERE"

        fun intent(context: Context, action: String, ringid: String? = null, invitation: String? = null): Intent =
            Intent(context, CallActionReceiver::class.java).setAction(action).putExtra("ringid", ringid).putExtra("invitation", invitation)
    }
}
