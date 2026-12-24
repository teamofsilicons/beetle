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
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.notify.Notifier

/**
 * Keeps Beetle running while a call is on, with the call's notification (hang up from it, or tap
 * it to go back to the call). The call itself lives in [Calls].
 */
class CallService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        running = this
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val ui = Beetle.calls.now.value
        val notification = Beetle.notifier.ongoingCall(ui ?: CallUi(key = null, title = "Beetle", who = Who(), group = false, phase = Phase.Over, words = "Call ended"))
        val mic = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        val types = buildList {
            if (Build.VERSION.SDK_INT >= 30 && mic) add(ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL)
            if (Build.VERSION.SDK_INT >= 30 && mic) add(ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
            if (Build.VERSION.SDK_INT >= 29) add(ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL)
            add(0)
        }
        // The microphone type needs Beetle on screen when the service starts; a phone call's is enough otherwise.
        val started = types.any { type ->
            runCatching { ServiceCompat.startForeground(this, Notifier.CALL_ID, notification, type); true }
                .onFailure { Log.i(TAG, "Foreground type $type refused", it) }.getOrDefault(false)
        }
        if (!started || ui == null || ui.over) {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        if (running === this) running = null
        super.onDestroy()
    }

    companion object {
        private const val TAG = "BeetleCallService"
        @Volatile private var running: CallService? = null

        fun start(context: Context) {
            runCatching { ContextCompat.startForegroundService(context, Intent(context, CallService::class.java)) }
                .onFailure { Log.w(TAG, "Could not start the call service", it) }
        }

        /** The call's notification says what changed. */
        fun update(context: Context) {
            if (running == null) return
            val ui = Beetle.calls.now.value ?: return
            if (!Notifier.allowed(context)) return
            @Suppress("MissingPermission")
            runCatching { NotificationManagerCompat.from(context).notify(Notifier.CALL_ID, Beetle.notifier.ongoingCall(ui)) }
        }

        fun stop(context: Context) {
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

/** The buttons of a call's notifications: hang up, and decline a call ringing here. */
class CallActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Beetle.init(context.applicationContext as android.app.Application)
        when (intent.action) {
            HANG_UP -> Beetle.calls.end()
            DECLINE -> intent.getStringExtra("ringid")?.let { Beetle.calls.decline(it, intent.getStringExtra("invitation")) }
        }
    }

    companion object {
        const val HANG_UP = "com.teamofsilicons.beetle.call.HANG_UP"
        const val DECLINE = "com.teamofsilicons.beetle.call.DECLINE"

        fun intent(context: Context, action: String, ringid: String? = null, invitation: String? = null): Intent =
            Intent(context, CallActionReceiver::class.java).setAction(action).putExtra("ringid", ringid).putExtra("invitation", invitation)
    }
}
