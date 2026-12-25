package com.teamofsilicons.beetle.call

import android.app.Application
import android.net.Uri
import android.telecom.DisconnectCause
import android.util.Log
import androidx.core.telecom.CallAttributesCompat
import androidx.core.telecom.CallControlResult
import androidx.core.telecom.CallControlScope
import androidx.core.telecom.CallEndpointCompat
import androidx.core.telecom.CallsManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.ConcurrentHashMap

/**
 * Android is told of every call in Beetle, so the whole phone treats it as one: the buttons of a
 * headset, a car or a watch answer it and hang up, another call puts it on hold instead of talking over
 * it, and Android picks where its sound goes. Beetle draws the screens itself, as every calling app
 * but the phone's own does. On a device that has no calling at all, Beetle looks after the sound too
 * (CallMedia), and nothing else changes.
 */
class SystemPhone(private val app: Application, private val scope: CoroutineScope, private val on: Told) {
    /** What the phone, or something connected to it, did with a call. */
    interface Told {
        fun answered(id: String)
        fun ended(id: String)
        fun held(id: String, held: Boolean)
        fun muted(id: String, muted: Boolean)
        fun speaker(id: String, on: Boolean)
    }

    private sealed interface Say {
        data class Answer(val video: Boolean) : Say
        data object Active : Say
        data class Speaker(val on: Boolean) : Say
        data object Loud : Say
        data class End(val cause: Int) : Say
    }

    private class Line {
        val say = Channel<Say>(Channel.UNLIMITED)
        val taken = CompletableDeferred<Boolean>()
        @Volatile var active = false
    }

    private val lines = ConcurrentHashMap<String, Line>()

    private val manager: CallsManager? by lazy {
        runCatching { CallsManager(app).apply { registerAppWithTelecom(CallsManager.CAPABILITY_BASELINE or CallsManager.CAPABILITY_SUPPORTS_VIDEO_CALLING) } }
            .onFailure { Log.i(TAG, "This device has no calling of its own", it) }.getOrNull()
    }

    /** A call is ringing here ([incoming]), or being placed. */
    fun begin(id: String, name: String, incoming: Boolean, video: Boolean = false) {
        val m = manager ?: return
        val line = Line()
        if (lines.putIfAbsent(id, line) != null) return
        val direction = if (incoming) CallAttributesCompat.DIRECTION_INCOMING else CallAttributesCompat.DIRECTION_OUTGOING
        val type = if (video) CallAttributesCompat.CALL_TYPE_VIDEO_CALL else CallAttributesCompat.CALL_TYPE_AUDIO_CALL
        val call = CallAttributesCompat(name.ifBlank { "Beetle" }, Uri.fromParts("beetle", id, null), direction, type, CallAttributesCompat.SUPPORTS_SET_INACTIVE, null)
        scope.launch {
            try {
                m.addCall(
                    call,
                    onAnswer = { line.active = true; on.answered(id) },
                    onDisconnect = { if (lines.remove(id, line)) on.ended(id) },
                    onSetActive = { on.held(id, false) },
                    onSetInactive = { on.held(id, true) },
                ) { run(id, line) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.i(TAG, "Android did not take the call", e)
            } finally {
                line.taken.complete(false)
                lines.remove(id, line)
            }
        }
    }

    private fun CallControlScope.run(id: String, line: Line) {
        line.taken.complete(true)
        var places = emptyList<CallEndpointCompat>()
        var at: CallEndpointCompat? = null
        var muted = false
        var chose = false
        launch { availableEndpoints.collect { places = it } }
        launch { currentCallEndpoint.collect { at = it; on.speaker(id, it.type == CallEndpointCompat.TYPE_SPEAKER) } }
        launch { isMuted.collect { if (it != muted) { muted = it; on.muted(id, it) } } }
        launch {
            for (say in line.say) when (say) {
                is Say.Answer -> if (!line.active) line.active = answer(if (say.video) CallAttributesCompat.CALL_TYPE_VIDEO_CALL else CallAttributesCompat.CALL_TYPE_AUDIO_CALL) is CallControlResult.Success
                Say.Active -> if (setActive() is CallControlResult.Success) { line.active = true; on.held(id, false) }
                is Say.Speaker -> { chose = true; (if (say.on) places.firstOrNull { it.type == CallEndpointCompat.TYPE_SPEAKER } else quiet(places))?.let { requestEndpointChange(it) } }
                // By itself, from the ear alone: a headset keeps the call. Android may refuse while the call is not up yet, so once more.
                Say.Loud -> launch {
                    repeat(2) { round ->
                        if (round > 0) delay(1_000)
                        val loud = places.firstOrNull { it.type == CallEndpointCompat.TYPE_SPEAKER }
                        if (loud != null && !chose && at?.type == CallEndpointCompat.TYPE_EARPIECE && quiet(places)?.type == CallEndpointCompat.TYPE_EARPIECE) requestEndpointChange(loud)
                    }
                }
                is Say.End -> { disconnect(DisconnectCause(say.cause)); break }
            }
        }
    }

    /** Whether Android has the call, and with it the sound. */
    suspend fun has(id: String): Boolean = lines[id]?.let { withTimeoutOrNull(3_000) { it.taken.await() } } ?: false

    fun answer(id: String, video: Boolean = false) { lines[id]?.say?.trySend(Say.Answer(video)) }

    /** It is a call now (picked up at the other end), or goes on after another call held it. */
    fun active(id: String, again: Boolean = false) { lines[id]?.let { if (again || !it.active) it.say.trySend(Say.Active) } }

    fun speaker(id: String, on: Boolean) { lines[id]?.say?.trySend(Say.Speaker(on)) }

    /** A call with a picture: heard through the loudspeaker, unless there is a headset. */
    fun loud(id: String) { lines[id]?.say?.trySend(Say.Loud) }

    fun end(id: String, cause: Int = DisconnectCause.LOCAL) { lines.remove(id)?.say?.trySend(Say.End(cause)) }

    companion object {
        private const val TAG = "BeetleSystemPhone"

        /** Where the sound goes with the loudspeaker off: a headset if there is one, else the ear. */
        fun quiet(places: List<CallEndpointCompat>): CallEndpointCompat? =
            listOf(CallEndpointCompat.TYPE_BLUETOOTH, CallEndpointCompat.TYPE_WIRED_HEADSET, CallEndpointCompat.TYPE_EARPIECE).firstNotNullOfOrNull { t -> places.firstOrNull { it.type == t } }
    }
}
