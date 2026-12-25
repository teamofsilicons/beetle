package com.teamofsilicons.beetle.call

import android.content.Context
import android.hardware.camera2.CameraManager
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import com.teamofsilicons.beetle.BuildConfig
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
import io.livekit.android.renderer.TextureViewRenderer
import io.livekit.android.room.Room
import io.livekit.android.room.participant.AudioTrackPublishDefaults
import io.livekit.android.room.participant.VideoTrackPublishDefaults
import io.livekit.android.room.participant.VideoTrackPublishOptions
import io.livekit.android.room.track.CameraPosition
import io.livekit.android.room.track.LocalAudioTrackOptions
import io.livekit.android.room.track.LocalVideoTrack
import io.livekit.android.room.track.LocalVideoTrackOptions
import io.livekit.android.room.track.RemoteAudioTrack
import io.livekit.android.room.track.Track
import io.livekit.android.room.track.VideoCodec
import io.livekit.android.room.track.VideoPreset169
import io.livekit.android.room.track.VideoTrack
import io.livekit.android.util.LoggingLevel
import io.livekit.android.util.flow
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import livekit.org.webrtc.VideoSink
import kotlin.concurrent.thread

/** The carbon's own camera while it is on. The front one is shown mirrored, to them alone. */
class OwnCamera(val track: LocalVideoTrack, val mirrored: Boolean)

/** Somebody's camera in the call's room. [track] is null until its picture reaches this phone; [paused] while the connection is too poor for it. */
data class Feed(val track: VideoTrack?, val paused: Boolean)

/**
 * The phone's audio on a call: a LiveKit room with one published microphone track that hears
 * everyone else (as Ring's own app does, call/CallMedia.kt there). Android holds the audio mode and
 * picks where the sound goes while it has the call ([byPhone], SystemPhone). Where it has not, that
 * is done here: the earpiece or the loudspeaker (a headset, when there is one, wins by itself).
 */
class CallMedia(
    private val context: Context,
    private val scope: CoroutineScope,
    private val onLost: (DisconnectReason) -> Unit,
) {
    /** The camera, asked for, went off by itself or never came on. */
    var onCameraTrouble: (Trouble) -> Unit = {}

    enum class Status { Idle, Connecting, Connected, Reconnecting, Disconnected }

    private val _status = MutableStateFlow(Status.Idle)
    val status: StateFlow<Status> = _status.asStateFlow()

    private val _speaker = MutableStateFlow(false)
    /** The call plays through the loudspeaker. */
    val speaker: StateFlow<Boolean> = _speaker.asStateFlow()

    /** LiveKit identities speaking right now, this phone's own included. */
    private val _speakers = MutableStateFlow<Set<String>>(emptySet())
    val speakers: StateFlow<Set<String>> = _speakers.asStateFlow()

    /** Everybody else whose camera is on (in the room, of the kind camera, not muted), by LiveKit identity. */
    private val _cameras = MutableStateFlow<Map<String, Feed>>(emptyMap())
    val cameras: StateFlow<Map<String, Feed>> = _cameras.asStateFlow()

    private val _own = MutableStateFlow<OwnCamera?>(null)
    val own: StateFlow<OwnCamera?> = _own.asStateFlow()

    var identity: String? = null
        private set

    @Volatile private var room: Room? = null
    private var events: Job? = null
    private var closing = false
    private var muted = false
    private var held = false
    /** A muted microphone is on its way into the room: a change waits until it is there. */
    private var publishingMuted = false
    /** Android has the call, and its sound. */
    @Volatile var byPhone = false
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
        // What LiveKit does, for a developer: adb shell setprop log.tag.BeetleLiveKit DEBUG
        if (BuildConfig.DEBUG && Log.isLoggable("BeetleLiveKit", Log.DEBUG)) LiveKit.loggingLevel = LoggingLevel.VERBOSE
        val room = LiveKit.create(
            appContext = context.applicationContext,
            options = RoomOptions(
                // Of use to cameras alone: each comes no larger than it is drawn, and a size nobody watches is not sent.
                adaptiveStream = true,
                dynacast = true,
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
                    is RoomEvent.Reconnected -> { _status.value = Status.Connected; look(room); scope.launch { settle() } }
                    is RoomEvent.TrackSubscribed -> { if (held) hush(); look(room) }
                    is RoomEvent.TrackUnsubscribed, is RoomEvent.TrackPublished, is RoomEvent.TrackUnpublished, is RoomEvent.TrackMuted, is RoomEvent.TrackUnmuted,
                    is RoomEvent.TrackStreamStateChanged, is RoomEvent.ParticipantDisconnected,
                    -> look(room)
                    is RoomEvent.Disconnected -> {
                        _status.value = Status.Disconnected
                        _speakers.value = emptySet()
                        _cameras.value = emptyMap()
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
            microphone(room)
            preroll?.published(room)
            look(room)
            _status.value = Status.Connected
            // The voice is out: now the camera may follow, if it was on before the connection dropped.
            scope.launch { settle() }
            true
        } catch (e: Exception) {
            Log.w(TAG, "Could not join the call audio", e)
            _status.value = Status.Disconnected
            disconnectRoom()
            false
        }
    }

    /**
     * The microphone goes out muted too (a message left, or a call sent on, expects a track). A muted
     * one is silent before the room has it: a call that was muted on the device it came from lets no word through here.
     */
    private suspend fun microphone(room: Room) {
        try {
            if (muted || held) {
                val track = room.localParticipant.getOrCreateDefaultAudioTrack()
                track.enabled = false
                publishingMuted = true
                try { room.localParticipant.publishAudioTrack(track) } finally { publishingMuted = false }
                // Unmuted meanwhile: the room never heard of a mute then.
                if (muted || held) room.localParticipant.setMicrophoneEnabled(false) else track.enabled = true
            } else {
                room.localParticipant.setMicrophoneEnabled(true)
                if (muted || held) room.localParticipant.setMicrophoneEnabled(false)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "No microphone; the call goes on without it", e)
        }
    }

    // ---------- cameras ----------

    /** Whether the camera is to be on now: said by [setCamera] alone. */
    @Volatile private var filming = false
    private var back = false
    /** The camera, open. Every way out (off, hung up, moved away, an error halfway) stops it here, so its light goes off. */
    @Volatile private var eye: Eye? = null
    /** One change at a time; what is asked for meanwhile is done next. */
    private val turn = Mutex()
    private var following: Job? = null
    private var watching: Job? = null

    private class Eye(val room: Room, val track: LocalVideoTrack) {
        /** Not to be opened (again): another one is made then. */
        @Volatile var gone = false
        @Volatile var lastFrame = 0L
        val frames = VideoSink { lastFrame = SystemClock.elapsedRealtime() }

        @Synchronized fun open() { if (!gone) track.startCapture() }
        /** Waits for a camera that is still opening: not for the main thread. */
        @Synchronized fun close() {
            gone = true
            runCatching { track.stopCapture() }.onFailure { Log.w(TAG, "The camera did not stop", it) }
        }
    }

    /** The camera on or off in the room. Off stops it at once, whatever else is still on its way. */
    fun setCamera(on: Boolean) {
        filming = on
        if (!on) eye?.let { e -> e.gone = true; _own.value = null; scope.launch(Dispatchers.Default) { e.close() } }
        scope.launch { settle() }
    }

    private suspend fun settle() = turn.withLock {
        while (true) {
            val room = room
            val open = eye
            when {
                open != null && (!filming || open.gone || open.room !== room) -> putAway(open)
                open == null && filming && room != null && _status.value == Status.Connected -> if (!film(room)) return@withLock
                else -> return@withLock
            }
        }
    }

    /** Beetle opens the camera itself and hands it to the room, so one place holds it whatever becomes of the room. False when it could not. */
    private suspend fun film(room: Room): Boolean {
        fun wanted() = filming && this.room === room
        var trouble: Trouble? = null
        try {
            val made = withContext(Dispatchers.Default) {
                val how = LocalVideoTrackOptions(position = if (back) CameraPosition.BACK else CameraPosition.FRONT, captureParams = VideoPreset169.H720.capture)
                Eye(room, room.localParticipant.createVideoTrack(options = how)).also { e ->
                    eye = e
                    e.track.addRenderer(e.frames)
                    if (wanted()) e.open()
                }
            }
            if (wanted()) {
                follow(made)
                // At most 1280 by 720, in VP8, which every app of Ring's shows, in several sizes.
                val sent = room.localParticipant.publishVideoTrack(
                    made.track,
                    VideoTrackPublishOptions(
                        base = VideoTrackPublishDefaults(videoEncoding = VideoPreset169.H720.encoding, simulcast = true, videoCodec = VideoCodec.VP8.codecName, backupCodec = null),
                        source = Track.Source.CAMERA,
                    ),
                )
                if (!sent && wanted()) trouble = Trouble.Failed
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "The camera could not be started", e)
            trouble = when {
                e is SecurityException -> Trouble.Denied
                cameras(context) == 0 -> Trouble.None
                else -> Trouble.Failed
            }
        }
        // Off, or gone, while it started: no trouble of theirs.
        if (trouble != null && wanted()) { filming = false; onCameraTrouble(trouble) }
        return eye != null
    }

    /** Their own picture, before anyone else has it; and whether pictures come at all. */
    private fun follow(e: Eye) {
        following?.cancel()
        following = scope.launch { e.track::options.flow.collect { if (eye === e && filming) _own.value = OwnCamera(e.track, mirrored = it.position != CameraPosition.BACK) } }
        watching?.cancel()
        var began = SystemClock.elapsedRealtime()
        var looked = began
        watching = scope.launch {
            while (eye === e && filming) {
                delay(1_000)
                val now = SystemClock.elapsedRealtime()
                // The phone itself is out of breath: pictures may be late then as well.
                if (now - looked > 2_500) { began = maxOf(began, now); if (e.lastFrame > 0) e.lastFrame = now }
                looked = now
                val trouble = stalled(began, e.lastFrame, now)?.let { if (it == Trouble.Stopped && cameras(context) == 0) Trouble.Unplugged else it } ?: continue
                if (eye === e && filming) { Log.w(TAG, "No pictures from the camera: $trouble"); setCamera(false); onCameraTrouble(trouble) }
            }
        }
    }

    /** Taken out of the room, and let go of. */
    private suspend fun putAway(e: Eye) {
        following?.cancel()
        watching?.cancel()
        _own.value = null
        withContext(Dispatchers.Default) {
            e.close()
            // A room that is gone let go of it by itself.
            if (e.room === room) {
                runCatching { e.room.localParticipant.unpublishTrack(e.track, true) }
                runCatching { e.track.removeRenderer(e.frames); e.track.dispose() }
            }
        }
        if (eye === e) eye = null
    }

    /** Between the front camera and the back one. */
    fun flip() {
        back = !back
        val to = if (back) CameraPosition.BACK else CameraPosition.FRONT
        scope.launch {
            turn.withLock {
                val e = eye ?: return@withLock
                // It asks Android for its cameras first, which can take a while.
                withContext(Dispatchers.Default) { runCatching { e.track.switchCamera(position = to) }.onFailure { Log.w(TAG, "The camera could not be switched", it) } }
            }
        }
    }

    /** Makes [view] ready to draw this room's pictures; false when the room is gone. */
    fun prepare(view: TextureViewRenderer): Boolean {
        val room = room ?: return false
        return runCatching { room.initVideoRenderer(view) }.onFailure { Log.w(TAG, "No picture can be drawn", it) }.isSuccess
    }

    private fun look(room: Room) {
        if (room !== this.room) return
        _cameras.value = buildMap {
            room.remoteParticipants.forEach { (id, p) ->
                val cam = p.getTrackPublication(Track.Source.CAMERA) ?: return@forEach
                if (!cam.muted) put(id.value, (cam.track as? VideoTrack).let { Feed(it, it?.streamState == Track.StreamState.PAUSED) })
            }
        }
    }

    // ---------- sound ----------

    suspend fun setMuted(value: Boolean) {
        muted = value
        if (value) preroll?.stop()
        if (publishingMuted) return
        // Muted from a car or a watch, Android closed the microphone itself: opened again with the call's own button.
        if (!value && byPhone && audio.isMicrophoneMute) runCatching { audio.isMicrophoneMute = false }
        runCatching { room?.localParticipant?.setMicrophoneEnabled(!value && !held) }.onFailure { Log.w(TAG, "Mute failed", it) }
    }

    fun setSpeaker(on: Boolean) {
        _speaker.value = on
        route()
    }

    /** A headset is there to hear the call with. */
    val headset: Boolean get() = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { it.type in HEADSETS }

    /** Where Android sends the sound now. */
    fun speakerIs(on: Boolean) { _speaker.value = on }

    /** Another call has the phone: nothing is said or heard here until this one goes on. */
    suspend fun setHeld(on: Boolean) {
        held = on
        hush()
        if (publishingMuted) return
        runCatching { room?.localParticipant?.setMicrophoneEnabled(!on && !muted) }.onFailure { Log.w(TAG, "Hold failed", it) }
    }

    private fun hush() {
        room?.remoteParticipants?.values?.forEach { p -> p.audioTrackPublications.forEach { (_, track) -> (track as? RemoteAudioTrack)?.setVolume(if (held) 0.0 else 1.0) } }
    }

    fun disconnect() {
        closing = true
        held = false
        filming = false
        back = false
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
        following?.cancel()
        watching?.cancel()
        val was = room
        val e = eye
        room = null
        eye = null
        _speakers.value = emptySet()
        _cameras.value = emptyMap()
        _own.value = null
        if (was == null) return
        fun leave() {
            runCatching { was.disconnect() }
            runCatching { was.release() }
        }
        // The camera first, so its light is off whatever the room does; off the main thread, as it may still be opening.
        if (e == null) leave() else thread(name = "beetle-camera-off") {
            e.close()
            leave()
            runCatching { e.track.dispose() }
        }
    }

    private fun takeAudio() {
        if (byPhone || focus != null) return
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

    companion object {
        private const val TAG = "BeetleCallMedia"

        /** How many cameras this device has. */
        fun cameras(context: Context): Int = runCatching { context.getSystemService(CameraManager::class.java).cameraIdList.size }.getOrDefault(0)

        private val HEADSETS = setOf(
            AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET,
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_HEARING_AID,
        )
    }
}
