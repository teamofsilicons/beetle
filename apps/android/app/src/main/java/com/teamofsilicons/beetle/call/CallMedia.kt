package com.teamofsilicons.beetle.call

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.teamofsilicons.beetle.data.MediaGrant
import io.livekit.android.AudioOptions
import io.livekit.android.AudioType
import io.livekit.android.LiveKit
import io.livekit.android.LiveKitOverrides
import io.livekit.android.RoomOptions
import io.livekit.android.audio.NoAudioHandler
import io.livekit.android.events.DisconnectReason
import io.livekit.android.events.RoomEvent
import io.livekit.android.events.collect
import io.livekit.android.room.Room
import io.livekit.android.room.participant.AudioTrackPublishDefaults
import io.livekit.android.room.track.LocalAudioTrackOptions
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * The phone's audio on a call: a LiveKit room with one published microphone track that hears
 * everyone else (as Ring's own app does, call/CallMedia.kt there). Beetle does not register calls
 * with the system's phone service, so it holds the audio mode itself while a call is on, and picks
 * the earpiece or the loudspeaker (a headset, when one is plugged in or paired, wins by itself).
 */
class CallMedia(
    private val context: Context,
    private val scope: CoroutineScope,
    private val onLost: (DisconnectReason) -> Unit,
) {
    enum class Status { Idle, Connecting, Connected, Reconnecting, Disconnected }

    private val _status = MutableStateFlow(Status.Idle)
    val status: StateFlow<Status> = _status.asStateFlow()

    private val _speaker = MutableStateFlow(false)
    /** The call plays through the loudspeaker. */
    val speaker: StateFlow<Boolean> = _speaker.asStateFlow()

    /** LiveKit identities speaking right now, this phone's own included. */
    private val _speakers = MutableStateFlow<Set<String>>(emptySet())
    val speakers: StateFlow<Set<String>> = _speakers.asStateFlow()

    var identity: String? = null
        private set

    private var room: Room? = null
    private var events: Job? = null
    private var closing = false
    private var muted = false
    private var preroll: Preroll? = null
    private var focus: AudioFocusRequest? = null
    private val audio = context.getSystemService(AudioManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private val devices = object : AudioDeviceCallback() {
        // A headset coming or going moves the call to it, or back to where it was.
        override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>) = route()
        override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>) = route()
    }

    /** Joins the room in [grant]; false when that did not work. */
    suspend fun connect(grant: MediaGrant, startMuted: Boolean): Boolean {
        disconnectRoom()
        closing = false
        muted = startMuted
        identity = grant.identity
        takeAudio()
        val room = LiveKit.create(
            appContext = context.applicationContext,
            options = RoomOptions(
                adaptiveStream = false,
                dynacast = false,
                audioTrackCaptureDefaults = LocalAudioTrackOptions(
                    noiseSuppression = true,
                    echoCancellation = true,
                    autoGainControl = true,
                    highPassFilter = true,
                    typingNoiseDetection = true,
                ),
                // Mono Opus at 32 kbps with redundancy for loss; no DTX, which clips the start of words.
                audioTrackPublishDefaults = AudioTrackPublishDefaults(audioBitrate = 32_000, dtx = false, red = true),
            ),
            overrides = LiveKitOverrides(
                audioOptions = AudioOptions(
                    audioOutputType = AudioType.CallAudioType(),
                    audioHandler = NoAudioHandler(),
                    javaAudioDeviceModuleCustomizer = { builder ->
                        builder.setInputSampleRate(48_000)
                        builder.setUseStereoInput(false)
                    },
                ),
            ),
        )
        this.room = room
        _status.value = Status.Connecting
        events = scope.launch {
            room.events.collect { event ->
                when (event) {
                    is RoomEvent.ActiveSpeakersChanged -> _speakers.value = event.speakers.mapNotNull { it.identity?.value }.toSet()
                    is RoomEvent.Reconnecting -> _status.value = Status.Reconnecting
                    is RoomEvent.Reconnected -> _status.value = Status.Connected
                    is RoomEvent.Disconnected -> {
                        _status.value = Status.Disconnected
                        _speakers.value = emptySet()
                        if (!closing && event.reason != DisconnectReason.CLIENT_INITIATED) {
                            Log.i(TAG, "Call audio dropped: ${event.reason}")
                            onLost(event.reason)
                        }
                    }
                    else -> Unit
                }
            }
        }
        return try {
            // What the microphone hears while the audio connects goes ahead of the track (Preroll).
            val prerollTo = grant.prerollTo?.takeIf { !startMuted }
            val preroll = prerollTo?.let { Preroll.start(room, scope) }
            this.preroll = preroll
            room.connect(grant.url, grant.token)
            if (prerollTo != null) preroll?.open(room, prerollTo)
            try {
                room.localParticipant.setMicrophoneEnabled(true)
                if (muted) room.localParticipant.setMicrophoneEnabled(false)
            } catch (e: Exception) {
                Log.w(TAG, "No microphone; the call goes on without it", e)
            }
            preroll?.published(room)
            _status.value = Status.Connected
            true
        } catch (e: Exception) {
            Log.w(TAG, "Could not join the call audio", e)
            _status.value = Status.Disconnected
            disconnectRoom()
            false
        }
    }

    suspend fun setMuted(value: Boolean) {
        muted = value
        if (value) preroll?.stop()
        runCatching { room?.localParticipant?.setMicrophoneEnabled(!value) }.onFailure { Log.w(TAG, "Mute failed", it) }
    }

    fun setSpeaker(on: Boolean) {
        _speaker.value = on
        route()
    }

    fun disconnect() {
        closing = true
        disconnectRoom()
        releaseAudio()
        _status.value = Status.Idle
        _speaker.value = false
    }

    private fun disconnectRoom() {
        preroll?.stop()
        preroll = null
        events?.cancel()
        events = null
        room?.let {
            runCatching { it.disconnect() }
            runCatching { it.release() }
        }
        room = null
        _speakers.value = emptySet()
    }

    private fun takeAudio() {
        if (focus != null) return
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .build()
        audio.requestAudioFocus(request)
        audio.mode = AudioManager.MODE_IN_COMMUNICATION
        focus = request
        audio.registerAudioDeviceCallback(devices, main)
        route()
    }

    private fun releaseAudio() {
        val request = focus ?: return
        audio.unregisterAudioDeviceCallback(devices)
        if (Build.VERSION.SDK_INT >= 31) audio.clearCommunicationDevice() else {
            @Suppress("DEPRECATION")
            audio.isSpeakerphoneOn = false
        }
        audio.abandonAudioFocusRequest(request)
        audio.mode = AudioManager.MODE_NORMAL
        focus = null
    }

    /** A headset if there is one, else the loudspeaker or the earpiece, as [speaker] says. */
    private fun route() {
        if (focus == null) return
        if (Build.VERSION.SDK_INT >= 31) {
            val all = audio.availableCommunicationDevices
            val headset = all.firstOrNull { it.type in HEADSETS }
            val want = when {
                _speaker.value -> all.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
                headset != null -> headset
                else -> all.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }
            }
            if (want != null && audio.communicationDevice?.id != want.id) runCatching { audio.setCommunicationDevice(want) }
        } else {
            @Suppress("DEPRECATION")
            audio.isSpeakerphoneOn = _speaker.value
        }
    }

    private companion object {
        const val TAG = "BeetleCallMedia"
        val HEADSETS = setOf(
            AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET,
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_HEARING_AID,
        )
    }
}
