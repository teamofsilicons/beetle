package com.teamofsilicons.beetle.ui.chat

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.lifecycle.LifecycleService
import androidx.lifecycle.lifecycleScope
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.R
import com.teamofsilicons.beetle.accounts.Seat.Companion.forSeat
import com.teamofsilicons.beetle.notify.Notifier
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch

/** An intent can stop its own note, never start a recorder or resume one after process death. */
class VoiceService : LifecycleService() {
    private var shown: Session? = null

    override fun onCreate() {
        super.onCreate()
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, "Voice notes", NotificationManager.IMPORTANCE_LOW)
        )
        lifecycleScope.launch {
            Beetle.calls.now.combine(Beetle.accounts.all) { call, seats ->
                active?.takeIf { call?.over == false || seats.none { s -> s.store.current == it.owner } }
            }.collect { if (it != null && active === it) it.stop() }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        val note = active
        when {
            note == null -> stopSelf(startId)
            intent?.action == STOP -> if (intent.getLongExtra("id", -1) == note.id) note.stop()
            shown !== note -> {
                shown = note
                val type = when {
                    note.recording && Build.VERSION.SDK_INT >= 30 -> ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                    !note.recording && Build.VERSION.SDK_INT >= 29 -> ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                    else -> 0
                }
                try {
                    ServiceCompat.startForeground(this, Notifier.idOf(CHANNEL), notification(note), type)
                } catch (e: Exception) {
                    Log.w("BeetleVoice", "Cannot continue the voice note in the background", e)
                    note.stop()
                }
            }
        }
        return START_NOT_STICKY
    }

    private fun notification(note: Session): android.app.Notification {
        val open = PendingIntent.getActivity(this, 0, MainActivity.chatIntent(this, null).forSeat(Beetle.accounts.of(note.owner?.accountId) ?: Beetle.accounts.now.value), PendingIntent.FLAG_IMMUTABLE)
        val intent = Intent(this, VoiceService::class.java).setAction(STOP).putExtra("id", note.id)
        val stop = PendingIntent.getService(this, note.id.hashCode(), intent, PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setContentTitle(note.saying ?: if (note.recording) "Recording voice note" else "Playing voice note")
            .setContentIntent(open)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setSilent(true)
            .setUsesChronometer(note.recording)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(0, if (note.recording) "Stop and save draft" else "Stop playback", stop)
            .build()
    }

    override fun onDestroy() {
        shown?.takeIf { it === active }?.stop()
        super.onDestroy()
    }

    private class Session(val recording: Boolean, val stop: () -> Unit, val saying: String?) {
        val id = SystemClock.elapsedRealtimeNanos()
        val owner = Beetle.store.current
        val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(AudioAttributes.Builder().setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setOnAudioFocusChangeListener { change ->
                if (active === this && (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT)) stop()
            }.build()
    }

    companion object {
        private const val CHANNEL = "voice-notes"
        private const val STOP = "stop"
        private var active: Session? = null
        private val audio get() = Beetle.app.getSystemService(AudioManager::class.java)

        /** Called from the visible chat only. Promote in onStartCommand as soon as Android creates it. */
        fun begin(recording: Boolean, stop: () -> Unit, saying: String? = null): Boolean {
            if (active != null || !Beetle.foreground || Beetle.calls.busy || Beetle.store.current == null) return false
            val note = Session(recording, stop, saying)
            active = note
            try {
                if (audio.requestAudioFocus(note.focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED &&
                    Beetle.app.startService(Intent(Beetle.app, VoiceService::class.java)) != null) return true
            } catch (e: Exception) {
                Log.w("BeetleVoice", "Cannot start voice note", e)
            }
            finish(recording)
            return false
        }

        fun finish(recording: Boolean) {
            val note = active?.takeIf { it.recording == recording } ?: return
            active = null
            runCatching { audio.abandonAudioFocusRequest(note.focus) }
            Beetle.app.stopService(Intent(Beetle.app, VoiceService::class.java))
        }
    }
}
