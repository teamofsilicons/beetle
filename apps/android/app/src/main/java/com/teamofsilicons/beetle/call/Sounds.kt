package com.teamofsilicons.beetle.call

import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.media.ToneGenerator
import android.os.Build
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log

private const val TAG = "BeetleSounds"

/** The caller's side: the ringback tone while it rings, and a short tone when a call ends. */
class Tones {
    private var ringback: ToneGenerator? = null

    fun ringback(on: Boolean) {
        if (on == (ringback != null)) return
        if (on) {
            ringback = runCatching { ToneGenerator(AudioManager.STREAM_VOICE_CALL, 70) }.getOrNull()?.also { it.startTone(ToneGenerator.TONE_SUP_RINGTONE) }
        } else {
            ringback?.let { runCatching { it.stopTone() }; it.release() }
            ringback = null
        }
    }

    fun ended() {
        val t = runCatching { ToneGenerator(AudioManager.STREAM_VOICE_CALL, 60) }.getOrNull() ?: return
        t.startTone(ToneGenerator.TONE_PROP_PROMPT, 220)
        android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ t.release() }, 400)
    }
}

/** Rings for a call coming in while Beetle is open: the phone's ringtone and vibration, as its settings allow. */
class Ringer(private val context: Context) {
    private var player: MediaPlayer? = null
    private var vibrating = false
    private val attributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

    fun ring() {
        if (player != null || vibrating) return
        val audio = context.getSystemService(AudioManager::class.java)
        val notifications = context.getSystemService(NotificationManager::class.java)
        val quiet = notifications.currentInterruptionFilter !in setOf(NotificationManager.INTERRUPTION_FILTER_ALL, NotificationManager.INTERRUPTION_FILTER_UNKNOWN)
        if (quiet) return
        when (audio.ringerMode) {
            AudioManager.RINGER_MODE_SILENT -> Unit
            AudioManager.RINGER_MODE_VIBRATE -> vibrate()
            else -> { play(); vibrate() }
        }
    }

    fun stop() {
        player?.let { runCatching { it.stop() }; it.release() }
        player = null
        if (vibrating) vibrator()?.cancel()
        vibrating = false
    }

    private fun play() {
        val uri = RingtoneManager.getActualDefaultRingtoneUri(context, RingtoneManager.TYPE_RINGTONE) ?: return
        val p = MediaPlayer()
        try {
            p.setAudioAttributes(attributes)
            p.setDataSource(context, uri)
            p.isLooping = true
            p.setOnPreparedListener { if (player === it) it.start() }
            p.setOnErrorListener { failed, _, _ -> if (player === failed) { failed.release(); player = null }; true }
            player = p
            p.prepareAsync()
        } catch (e: Exception) {
            Log.w(TAG, "No ringtone", e)
            p.release()
            player = null
        }
    }

    private fun vibrate() {
        val v = vibrator() ?: return
        if (!v.hasVibrator()) return
        val effect = VibrationEffect.createWaveform(longArrayOf(0, 700, 400, 700, 1400), 0)
        if (Build.VERSION.SDK_INT >= 33) v.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_RINGTONE))
        else {
            @Suppress("DEPRECATION")
            v.vibrate(effect, attributes)
        }
        vibrating = true
    }

    private fun vibrator(): Vibrator? = if (Build.VERSION.SDK_INT >= 31) context.getSystemService(VibratorManager::class.java)?.defaultVibrator
    else {
        @Suppress("DEPRECATION")
        context.getSystemService(Vibrator::class.java)
    }
}
