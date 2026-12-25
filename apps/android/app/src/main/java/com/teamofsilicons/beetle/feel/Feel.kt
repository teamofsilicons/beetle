package com.teamofsilicons.beetle.feel

import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.RingtoneManager
import android.media.ToneGenerator
import android.os.Build
import android.os.Handler
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import com.teamofsilicons.beetle.Beetle

internal class VoiceCue(val tone: Int?, val pulses: LongArray)

internal fun voiceCue(start: Boolean, ringerMode: Int, interruptionFilter: Int): VoiceCue? {
    if (interruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL && interruptionFilter != NotificationManager.INTERRUPTION_FILTER_UNKNOWN) return null
    if (ringerMode == AudioManager.RINGER_MODE_SILENT) return null
    val tone = if (start) ToneGenerator.TONE_DTMF_9 else ToneGenerator.TONE_DTMF_1
    val pulses = if (start) longArrayOf(0, 45) else longArrayOf(0, 35, 65, 45)
    return VoiceCue(tone.takeIf { ringerMode == AudioManager.RINGER_MODE_NORMAL }, pulses)
}

/**
 * How Beetle feels in the hand: small haptic shapes made of the vibrator's own primitives (crisp on
 * phones that have them, a plain tick on others), played as touch feedback, so the phone's
 * "Vibration and haptics" setting turns them down or off.
 */
object Feel {
    private class Beat(val primitive: Int, val scale: Float, val delay: Int = 0)

    private fun vibrator(context: Context): Vibrator? =
        if (Build.VERSION.SDK_INT >= 31) context.getSystemService(VibratorManager::class.java)?.defaultVibrator
        else @Suppress("DEPRECATION") context.getSystemService(Vibrator::class.java)

    // Each Beat supplies a platform primitive. Lint cannot follow the mapped vararg array.
    @android.annotation.SuppressLint("WrongConstant")
    private fun play(context: Context, beats: List<Beat>, fallback: Int) {
        val v = vibrator(context) ?: return
        if (!v.hasVibrator()) return
        val effect = when {
            Build.VERSION.SDK_INT >= 30 && v.areAllPrimitivesSupported(*beats.map { it.primitive }.toIntArray()) ->
                VibrationEffect.startComposition().apply { beats.forEach { addPrimitive(it.primitive, it.scale, it.delay) } }.compose()
            Build.VERSION.SDK_INT >= 29 -> VibrationEffect.createPredefined(fallback)
            else -> VibrationEffect.createOneShot(12, VibrationEffect.DEFAULT_AMPLITUDE)
        }
        runCatching {
            if (Build.VERSION.SDK_INT >= 33) v.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH))
            else @Suppress("DEPRECATION") v.vibrate(effect)
        }
    }

    private val click = if (Build.VERSION.SDK_INT >= 29) VibrationEffect.EFFECT_CLICK else 0
    private val tick = if (Build.VERSION.SDK_INT >= 29) VibrationEffect.EFFECT_TICK else 0
    private val heavy = if (Build.VERSION.SDK_INT >= 29) VibrationEffect.EFFECT_HEAVY_CLICK else 0

    /** One pulse to start, two to finish. Notification usage also works on a locked phone. */
    fun voice(start: Boolean) {
        val context = Beetle.app
        val mode = context.getSystemService(AudioManager::class.java).ringerMode
        val filter = context.getSystemService(NotificationManager::class.java).currentInterruptionFilter
        val cue = voiceCue(start, mode, filter) ?: return
        if (cue.tone != null) runCatching {
            val player = ToneGenerator(AudioManager.STREAM_MUSIC, 35)
            Handler(context.mainLooper).postDelayed({ player.release() }, 200)
            player.startTone(cue.tone, 110)
        }
        val v = vibrator(context) ?: return
        runCatching {
            val effect = VibrationEffect.createWaveform(cue.pulses, -1)
            if (Build.VERSION.SDK_INT >= 33) v.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_NOTIFICATION))
            else @Suppress("DEPRECATION") v.vibrate(effect, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build())
        }
    }

    /** A message leaves: a short rise into a click. */
    fun send(context: Context = Beetle.app) {
        if (Build.VERSION.SDK_INT >= 30) play(context, listOf(Beat(VibrationEffect.Composition.PRIMITIVE_QUICK_RISE, 0.3f), Beat(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.8f, 20)), click)
        else play(context, emptyList(), click)
    }

    /** A reply lands in the chat on screen: two soft ticks. */
    fun receive(context: Context = Beetle.app) {
        if (Build.VERSION.SDK_INT >= 30) play(context, listOf(Beat(VibrationEffect.Composition.PRIMITIVE_TICK, 0.45f), Beat(VibrationEffect.Composition.PRIMITIVE_TICK, 0.3f, 70)), tick)
        else play(context, emptyList(), tick)
    }

    /** A message in a chat that lies open with nobody at it: the phone's own notification sound, softly, when it may sound at all. */
    fun unseen(context: Context = Beetle.app) {
        val filter = context.getSystemService(NotificationManager::class.java).currentInterruptionFilter
        if (voiceCue(true, context.getSystemService(AudioManager::class.java).ringerMode, filter)?.tone == null) return
        runCatching {
            RingtoneManager.getRingtone(context, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION) ?: return).apply {
                audioAttributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
                if (Build.VERSION.SDK_INT >= 28) volume = 0.4f
            }.play()
        }
    }

    /** Someone named the carbon (@-mention): a low thud. */
    fun mention(context: Context = Beetle.app) {
        if (Build.VERSION.SDK_INT >= 31) play(context, listOf(Beat(VibrationEffect.Composition.PRIMITIVE_THUD, 0.7f), Beat(VibrationEffect.Composition.PRIMITIVE_TICK, 0.4f, 60)), heavy)
        else play(context, emptyList(), heavy)
    }

    /** A silicon starts on it, or news from the phone tools: a small spin. */
    fun ting(context: Context = Beetle.app) {
        if (Build.VERSION.SDK_INT >= 31) play(context, listOf(Beat(VibrationEffect.Composition.PRIMITIVE_SPIN, 0.35f)), tick)
        else play(context, emptyList(), tick)
    }

    /** A plain press: a button that does something at once. */
    fun tap(context: Context = Beetle.app) {
        if (Build.VERSION.SDK_INT >= 30) play(context, listOf(Beat(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.55f)), click)
        else play(context, emptyList(), click)
    }

    /** Moving through choices ("/" and "@" lists, a picker): the lightest tick. */
    fun tick(context: Context = Beetle.app) {
        if (Build.VERSION.SDK_INT >= 31) play(context, listOf(Beat(VibrationEffect.Composition.PRIMITIVE_LOW_TICK, 0.7f)), tick)
        else play(context, emptyList(), tick)
    }
}
