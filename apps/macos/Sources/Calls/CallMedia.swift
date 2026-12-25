import AVFoundation
import Foundation
import LiveKit
import os

private let callLogger = Logger(subsystem: "com.teamofsilicons.beetle", category: "calls")

/// A line in the log about a call (Console, under Beetle's subsystem).
func callLog(_ text: String) { callLogger.info("\(text, privacy: .public)") }

/// This Mac's part of a call's LiveKit room: one published microphone, the camera while the carbon wants
/// it on, and everyone else's sound and cameras, as Silicon Ring's own app does it.
@MainActor
final class CallMedia: NSObject {
    enum State: Equatable {
        case idle, connecting, connected, reconnecting, disconnected
    }

    var onState: ((State) -> Void)?
    /// LiveKit identities currently speaking, including this device's own.
    var onSpeakers: ((Set<String>) -> Void)?
    /// The room dropped and LiveKit gave up reconnecting.
    var onLost: (() -> Void)?
    /// The carbon joined the same call from somewhere else: its audio is there now.
    var onTaken: (() -> Void)?
    /// The microphone could not start for lack of access (true), or has started since (false).
    var onMicrophoneUnavailable: ((Bool) -> Void)?
    /// The cameras that are on, by LiveKit identity, without this Mac's own.
    var onCameras: (([String: CameraFeed]) -> Void)?
    /// This Mac's camera started; nil once it is off.
    var onOwnCamera: ((OwnCamera?) -> Void)?
    /// The camera could not start, or was unplugged, and is off again.
    var onCameraFailed: ((CameraTrouble) -> Void)?

    private(set) var state: State = .idle {
        didSet { if state != oldValue { onState?(state) } }
    }

    private var room: Room?
    private var generation = 0
    /// The microphone could not be published (no access yet, or denied): the call goes on without
    /// it, and `retryMicrophone` publishes it once access is granted.
    private var micFailed = false
    /// Which join counts, and whether they are muted.
    private let turns = CallTurn()
    private var muted: Bool { get { turns.muted } set { turns.muted = newValue } }
    /// What the microphone hears before its track is published (see `CallPreroll`), and where that
    /// goes, until the microphone is published.
    private var preroll: CallPreroll?
    private var prerollTo: String?
    /// The carbon wants the camera on; it runs, published and not muted.
    private var cameraWanted = false
    private var cameraRuns = false
    /// Published when the camera first starts, with the camera it shows. Off mutes it, which stops the camera itself too.
    private var cameraTrack: LocalVideoTrack?
    /// One that is still starting: its light is on already.
    private var cameraStarting: LocalVideoTrack?
    private var cameraID: String?
    private var cameraWork: Task<Void, Never>?

    override init() {
        super.init()
        NotificationCenter.default.addObserver(forName: AVCaptureDevice.wasDisconnectedNotification, object: nil, queue: .main) { [weak self] n in
            guard let id = (n.object as? AVCaptureDevice)?.uniqueID else { return }
            MainActor.assumeIsolated { self?.unplugged(id) }
        }
        NotificationCenter.default.addObserver(forName: AVCaptureSession.runtimeErrorNotification, object: nil, queue: .main) { [weak self] n in
            let s = (n.object as? AVCaptureSession).map(ObjectIdentifier.init)
            MainActor.assumeIsolated { self?.broke(s) }
        }
    }

    /// No microphone until access is decided: LiveKit would ask for it itself while the app is on
    /// screen, over the recording notice. Calls asks after the notice, then retries.
    private static var micUndecided: Bool {
        #if DEBUG
        if Calls.noMic { return true }
        #endif
        return AVAudioApplication.shared.recordPermission == .undetermined
    }

    var localIdentity: String? { room?.localParticipant.identity?.stringValue }

    /// This device's voice feeds the live transcript, the representative and the recording, so it is
    /// published for speech quality: the platform's echo cancellation, noise suppression and gain
    /// control (Apple's voice processing), Opus at 32 kbps rather than LiveKit's 24 kbps speech preset,
    /// redundant audio (RED) against packet loss, and no DTX, which clips the start of words.
    ///
    /// The camera goes out as VP8, which every client can show, in layers up to 1280x720 at 30. Adaptive stream
    /// asks for others at the size they are shown, and for nothing while they are not; dynacast stops the layers
    /// nobody watches. Where the line is thin the sound comes first.
    private static var roomOptions: RoomOptions {
        RoomOptions(
            defaultCameraCaptureOptions: cameraOptions,
            defaultAudioCaptureOptions: AudioCaptureOptions(echoCancellation: true, autoGainControl: true, noiseSuppression: true),
            defaultVideoPublishOptions: VideoPublishOptions(encoding: VideoEncoding(maxBitrate: 1_700_000, maxFps: 30, bitratePriority: .low, networkPriority: .low), simulcast: true, preferredCodec: .vp8),
            defaultAudioPublishOptions: AudioPublishOptions(encoding: AudioEncoding(maxBitrate: 32_000, bitratePriority: .high, networkPriority: .high), dtx: false, red: true),
            adaptiveStream: true, dynacast: true, suspendLocalVideoTracksInBackground: false)
    }
    private static var cameraOptions: CameraCaptureOptions { CameraCaptureOptions(device: CallCameras.device, position: .front, dimensions: .h720_169, fps: 30) }

    func connect(_ grant: MediaGrant, muted: Bool) async throws {
        // Throws when they hung up, or another call began, while the room before this one was let go of.
        // A press of Mute meanwhile stands: from here on only `self.muted` is right.
        try await turns.join(muted: muted) { await self.disconnect() }
        generation += 1
        let room = Room(delegate: self, connectOptions: ConnectOptions(autoSubscribe: true), roomOptions: Self.roomOptions)
        self.room = room
        state = .connecting
        prerollTo = self.muted ? nil : grant.prerollTo
        // The microphone starts while the room is joined rather than after: what it hears meanwhile
        // (often the first words after answering) is the pre-roll, which ring-media puts in front
        // of the published track. Joining does not wait for it.
        let starting = !Self.micUndecided ? Task { await self.startCallPreroll() } : nil
        do {
            try await room.connect(url: grant.url, token: grant.token)
            await starting?.value
            // The call ended, or another began, while the room joined: say so, so the caller leaves
            // alone the room this instance carries now.
            guard self.room === room else { throw CancellationError() }
            state = .connected
            lookForCameras()
            try await publishMicrophoneOrRemember(room, muted: self.muted)
            guard self.room === room else { throw CancellationError() }
        } catch {
            await starting?.value
            if self.room === room {
                self.room = nil
                state = .disconnected
                preroll?.discard()
                preroll = nil
            }
            await room.disconnect()
            throw error
        }
    }

    private func startCallPreroll() async {
        guard prerollTo != nil, preroll == nil else { return }
        let generation = generation
        let started = await CallPreroll.start(options: Self.roomOptions.defaultAudioCaptureOptions)
        // The call may have ended, or another begun, while the microphone started.
        guard generation == self.generation, prerollTo != nil else {
            started?.discard()
            return
        }
        preroll = started
    }

    /// Publishes exactly one microphone track; a muted participant keeps it published but muted.
    private func publishMicrophone(_ room: Room, muted: Bool) async throws {
        let muted = muted || self.muted
        if let preroll, let prerollTo, !muted {
            // The track the pre-roll was heard on, so ring-media can line the two up.
            self.prerollTo = nil
            await preroll.open(room, to: prerollTo)
            try await room.localParticipant.publish(audioTrack: preroll.track)
            preroll.published()
            // A mute tapped while the pre-roll stream opened or its track published must win.
            if self.muted { try await room.localParticipant.setMicrophone(enabled: false) }
        } else {
            preroll?.discard()
            preroll = nil
            try await room.localParticipant.setMicrophone(enabled: true)
            // Muting or unmuting while the track started decides, not the state on entry.
            if self.muted { try await room.localParticipant.setMicrophone(enabled: false) }
        }
    }

    /// Publishes the microphone. Without microphone access (not asked yet, or
    /// denied) the call goes on without it, and `retryMicrophone` publishes it once access is
    /// granted; any other failure is thrown.
    private func publishMicrophoneOrRemember(_ room: Room, muted: Bool) async throws {
        if Self.micUndecided {
            callLog("microphone waits for access")
            guard room === self.room else { return }
            preroll?.discard()
            preroll = nil
            markMicrophone(unavailable: true)
            return
        }
        do {
            try await publishMicrophone(room, muted: muted)
            if room === self.room {
                // Said every time, not only on a change: a rejoin starts from a fresh state but may
                // still carry the mute the app set while the microphone had no access.
                micFailed = false
                onMicrophoneUnavailable?(false)
            }
            callLog("microphone published")
        } catch {
            callLog("microphone publish failed: \(error)")
            // A room the call has left says nothing about this call's microphone.
            guard room === self.room else { return }
            preroll?.discard()
            preroll = nil
            let noAccess = (error as? LiveKitError)?.type == .deviceAccessDenied
                || AVAudioApplication.shared.recordPermission != .granted
            guard noAccess else { throw error }
            markMicrophone(unavailable: true)
        }
    }

    private func markMicrophone(unavailable: Bool) {
        guard micFailed != unavailable else { return }
        micFailed = unavailable
        onMicrophoneUnavailable?(unavailable)
    }

    /// Publishes the microphone that failed to start, once the app has microphone access.
    func retryMicrophone() async {
        guard micFailed, let room, state == .connected else { return }
        try? await publishMicrophoneOrRemember(room, muted: muted)
    }

    /// A retry that a reconnect held back.
    private func retryMicrophoneIfAllowed() {
        guard micFailed, AVAudioApplication.shared.recordPermission == .granted else { return }
        Task { await retryMicrophone() }
    }

    func setMuted(_ muted: Bool) async {
        self.muted = muted
        // Nothing more is heard once muted, pre-roll included.
        if muted { preroll?.stop() }
        guard let room else { return }
        // Unmuting a microphone that has no access yet can't be heard (and would make LiveKit ask
        // for access itself): the call shows muted again.
        if !muted, micFailed, Self.micUndecided {
            onMicrophoneUnavailable?(true)
            return
        }
        if (try? await room.localParticipant.setMicrophone(enabled: !muted)) != nil {
            if !muted { markMicrophone(unavailable: false) }
        } else if !muted, micFailed {
            onMicrophoneUnavailable?(true)
        }
    }

    func disconnect() async {
        turns.out()
        micFailed = false
        prerollTo = nil
        preroll?.discard()
        preroll = nil
        cameraWanted = false
        let lit = forgetCameras()
        guard let room else { await Self.stop(lit); return }
        self.room = nil
        generation += 1
        state = .idle
        // The camera's light goes out at once, whatever the room takes to close.
        async let dark: Void = Self.stop(lit)
        await room.disconnect()
        await dark
    }

    private static func stop(_ cameras: [LocalVideoTrack]) async { for c in cameras { _ = try? await c.stop() } }

    // ---------- the camera ----------

    /// Turns this Mac's camera on or off, once the room is joined. Access to it was given already.
    func setCamera(_ on: Bool) { cameraWanted = on; bringCamera() }

    /// Another camera was chosen: it takes over from the one that runs.
    func changeCamera() async {
        guard cameraRuns, let track = cameraTrack else { return }
        #if DEBUG
        if FakeCamera.used { cameraID = CallCameras.chosen; return }
        #endif
        do {
            _ = try await (track.capturer as? CameraCapturer)?.set(options: Self.cameraOptions)
            cameraID = CallCameras.chosen
        } catch {
            callLog("the camera could not be changed: \(error)")
            guard cameraTrack === track else { return }
            cameraWanted = false
            bringCamera()
            onCameraFailed?(CameraTrouble(error))
        }
        // Over, or off, while it was changed: whatever that started again is stopped.
        if cameraTrack !== track || !cameraRuns { try? await track.stop() }
    }

    private func unplugged(_ id: String) {
        guard cameraRuns, id == cameraID else { return }
        cameraWanted = false
        bringCamera()
        onCameraFailed?(.unplugged)
    }

    private func broke(_ session: ObjectIdentifier?) {
        guard cameraRuns, let session, (cameraTrack?.capturer as? CameraCapturer).map({ ObjectIdentifier($0.captureSession) }) == session else { return }
        cameraWanted = false
        bringCamera()
        onCameraFailed?(.busy)
    }

    /// Brings the camera to what is wanted, a step at a time: what changes while it starts or stops is seen when that is done.
    private func bringCamera() {
        guard cameraWork == nil else { return }
        cameraWork = Task {
            while let room, cameraRuns != cameraWanted {
                if cameraRuns {
                    cameraRuns = false
                    onOwnCamera?(nil)
                    do { try await cameraTrack?.mute() } catch { callLog("the camera could not be stopped: \(error)"); try? await cameraTrack?.stop() }
                } else {
                    // Nothing can be published while it reconnects: `handleConnection` comes back to it.
                    guard state == .connected else { break }
                    do {
                        try await startCamera(in: room)
                        callLog("camera on")
                    } catch {
                        callLog("the camera did not start: \(error)")
                        guard room === self.room else { continue }
                        cameraRuns = false
                        onOwnCamera?(nil)
                        // Turned off meanwhile: no failure.
                        guard cameraWanted, state == .connected else { continue }
                        cameraWanted = false
                        onCameraFailed?(CameraTrouble(error))
                    }
                }
            }
            cameraWork = nil
        }
    }

    /// The camera runs, and its first picture is there, before its track is published: LiveKit publishes one
    /// track at a time, and a mute pressed meanwhile must not wait for a camera.
    private func startCamera(in room: Room) async throws {
        if let track = cameraTrack, cameraID == CallCameras.chosen {
            try await track.unmute()
            guard room === self.room else { try? await track.stop(); return }
            cameraRuns = true
            onOwnCamera?(OwnCamera(track: track))
            return
        }
        // Another one was chosen, or plugged in, while it was off.
        if let old = cameraTrack {
            cameraTrack = nil
            if let p = room.localParticipant.localVideoTracks.first(where: { $0.track === old }) { try? await room.localParticipant.unpublish(publication: p) }
        }
        let id = CallCameras.chosen
        let track = try await Self.makeCamera()
        cameraStarting = track
        defer { if cameraStarting === track { cameraStarting = nil } }
        do {
            try await track.start()
            for _ in 0..<100 where track.capturer.dimensions == nil && room === self.room { try await Task.sleep(for: .milliseconds(50)) }
            guard room === self.room, cameraWanted else { throw CancellationError() }
            onOwnCamera?(OwnCamera(track: track))
            try await room.localParticipant.publish(videoTrack: track)
        } catch {
            try? await track.stop()
            throw error
        }
        // Over while it was published: this one belongs to nothing any more.
        guard room === self.room else { try? await track.stop(); return }
        cameraTrack = track
        cameraID = id
        cameraRuns = true
        #if DEBUG
        if FakeCamera.trouble == .unplugged { Task { try? await Task.sleep(for: .seconds(6)); if let id { unplugged(id) } } }
        #endif
    }

    private static func makeCamera() async throws -> LocalVideoTrack {
        #if DEBUG
        if FakeCamera.used { return try await FakeCamera.track() }
        #endif
        guard CallCameras.device != nil else { throw LiveKitError(.deviceNotFound) }
        return await LocalVideoTrack.createCameraTrack(options: cameraOptions)
    }

    /// Whose camera is on right now, read from the room itself: the order its events come in never matters.
    private func lookForCameras() {
        guard let room else { return }
        var on: [String: CameraFeed] = [:]
        for p in room.remoteParticipants.values {
            guard let id = p.identity?.stringValue, let t = p.videoTracks.first(where: { $0.source == .camera && !$0.isMuted }) else { continue }
            on[id] = CameraFeed(track: t.track as? VideoTrack)
        }
        onCameras?(on)
    }

    /// The room is gone, and every camera with it. Answers this Mac's own, still to be stopped.
    private func forgetCameras() -> [LocalVideoTrack] {
        let own = [cameraTrack, cameraStarting].compactMap { $0 }
        cameraTrack = nil
        cameraStarting = nil
        cameraRuns = false
        onOwnCamera?(nil)
        onCameras?([:])
        return own
    }

    private func handleConnection(_ connectionState: ConnectionState, room: Room) {
        guard room === self.room else { return }
        switch connectionState {
        case .connected:
            state = .connected
            retryMicrophoneIfAllowed()
            lookForCameras()
            bringCamera()
        case .reconnecting: state = .reconnecting
        case .connecting: state = .connecting
        case .disconnected, .disconnecting:
            if state == .connected || state == .reconnecting {
                self.room = nil
                state = .disconnected
                let lit = forgetCameras()
                Task { await Self.stop(lit) }
                switch room.disconnectError?.type {
                case .duplicateIdentity, .participantRemoved: onTaken?()
                default: onLost?()
                }
            }
        }
    }
}

extension CallMedia: RoomDelegate {
    nonisolated func room(_ room: Room, didUpdateSpeakingParticipants participants: [LiveKit.Participant]) {
        let identities = Set(participants.compactMap { $0.identity?.stringValue })
        Task { @MainActor [weak self] in
            guard let self, room === self.room else { return }
            self.onSpeakers?(identities)
        }
    }

    nonisolated func room(_ room: Room, didUpdateConnectionState connectionState: ConnectionState, from oldConnectionState: ConnectionState) {
        Task { @MainActor [weak self] in
            self?.handleConnection(connectionState, room: room)
        }
    }

    nonisolated func room(_ room: Room, participant: LocalParticipant, remoteDidSubscribeTrack publication: LocalTrackPublication) {
        Task { @MainActor [weak self] in
            guard let self, room === self.room else { return }
            self.preroll?.subscribed()
        }
    }

    // Any of these can turn somebody's camera on or off.
    nonisolated func room(_ room: Room, participant: RemoteParticipant, didPublishTrack publication: RemoteTrackPublication) { camerasChanged(room) }
    nonisolated func room(_ room: Room, participant: RemoteParticipant, didUnpublishTrack publication: RemoteTrackPublication) { camerasChanged(room) }
    nonisolated func room(_ room: Room, participant: RemoteParticipant, didSubscribeTrack publication: RemoteTrackPublication) { camerasChanged(room) }
    nonisolated func room(_ room: Room, participant: RemoteParticipant, didUnsubscribeTrack publication: RemoteTrackPublication) { camerasChanged(room) }
    nonisolated func room(_ room: Room, participant: LiveKit.Participant, trackPublication: TrackPublication, didUpdateIsMuted isMuted: Bool) { camerasChanged(room) }
    nonisolated func room(_ room: Room, participantDidDisconnect participant: RemoteParticipant) { camerasChanged(room) }

    private nonisolated func camerasChanged(_ room: Room) {
        Task { @MainActor [weak self] in
            guard let self, room === self.room else { return }
            self.lookForCameras()
        }
    }
}

/// The microphone's pre-roll: what it hears from the moment the call is answered, while the call's
/// audio connects and before the published track reaches anyone. It streams to ring-media
/// (`MediaGrant.prerollTo`) as LiveKit pre-connect audio (16-bit little-endian PCM), and ring-media
/// puts it in front of the live track, so the first words reach the recording, the transcript and
/// a silicon's representative.
@MainActor
private final class CallPreroll {
    /// LiveKit's topic for pre-connect audio, which ring-media reads.
    static let topic = "lk.agent.pre-connect-audio-buffer"
    /// Full speech bandwidth at half the bytes of 48 kHz, which matters on a mobile uplink.
    static let sampleRate = 24000
    /// After the track is first subscribed the pre-roll runs on this long, so it overlaps the live
    /// audio ring-media lines it up with.
    static let tail: Duration = .milliseconds(600)
    /// It ends this long after publishing in any case: LiveKit does not tell a publisher that the
    /// (hidden) recorder subscribed.
    static let limit: Duration = .seconds(4)
    /// The most kept while connecting (15 s), and roughly how much goes out at a time (0.1 s).
    static let maxBytes = sampleRate * 2 * 15
    static let sendBytes = sampleRate * 2 / 10

    let track: LocalAudioTrack
    private let recorder: LocalAudioTrackRecorder
    private var pending = Data()
    private var writer: ByteStreamWriter?
    private var sending: Task<Void, Never>?
    private var isPublished = false
    private var stopped = false

    private init(track: LocalAudioTrack, recorder: LocalAudioTrackRecorder) {
        self.track = track
        self.recorder = recorder
    }

    /// Starts a microphone track and listens to it; nil when the microphone cannot start.
    static func start(options: AudioCaptureOptions) async -> CallPreroll? {
        let track = await LocalAudioTrack.createTrack(options: options)
        let recorder = LocalAudioTrackRecorder(track: track, format: .pcmFormatInt16, sampleRate: sampleRate)
        let stream: LocalAudioTrackRecorder.Stream
        do {
            stream = try await recorder.start()
        } catch {
            callLog("pre-roll could not start: \(error)")
            try? await track.stop()
            return nil
        }
        let preroll = CallPreroll(track: track, recorder: recorder)
        Task { [weak preroll] in
            for await data in stream {
                preroll?.capture(data)
            }
        }
        return preroll
    }

    /// Opens the stream to `identity`. Done before the track is published, so ring-media expects the
    /// pre-roll by the time the track arrives.
    func open(_ room: Room, to identity: String) async {
        guard !stopped else { return }
        do {
            writer = try await room.localParticipant.streamBytes(options: StreamByteOptions(
                topic: Self.topic,
                attributes: ["sampleRate": "\(Self.sampleRate)", "channels": "1"],
                destinationIdentities: [LiveKit.Participant.Identity(from: identity)]))
        } catch {
            callLog("pre-roll could not open: \(error)")
            stop()
            return
        }
        send(closing: stopped)
    }

    /// The track went out: the pre-roll ends once it has been heard.
    func published() {
        isPublished = true
        Task { [weak self] in
            try? await Task.sleep(for: Self.limit)
            self?.stop()
        }
    }

    func subscribed() {
        Task { [weak self] in
            try? await Task.sleep(for: Self.tail)
            self?.stop()
        }
    }

    /// Stops listening; whatever was heard is still sent, then the stream closes.
    func stop() {
        guard !stopped else { return }
        stopped = true
        recorder.stop()
        send(closing: true)
    }

    /// Stops, and releases the microphone if its track was never published.
    func discard() {
        stop()
        guard !isPublished else { return }
        let track = track
        Task { try? await track.stop() }
    }

    private func capture(_ data: Data) {
        guard !stopped else { return }
        pending.append(data)
        if writer == nil {
            if pending.count > Self.maxBytes { pending.removeFirst(pending.count - Self.maxBytes) }
        } else if pending.count >= Self.sendBytes {
            send(closing: false)
        }
    }

    private func send(closing: Bool) {
        guard let writer else { return }
        let bytes = pending
        pending = Data()
        let previous = sending
        sending = Task {
            await previous?.value
            if !bytes.isEmpty { try? await writer.write(bytes) }
            if closing { try? await writer.close() }
        }
    }
}
