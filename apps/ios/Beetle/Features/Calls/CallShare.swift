import Combine
import LiveKit
import UIKit

/// This iPhone's or iPad's screen for a call (Shared/Calls/CallsScreen.swift). iOS films all of it, whatever app is open,
/// and hands it to a small part of Beetle that runs beside it (ScreenShare/), from where it comes here. The person starts
/// it on a sheet of the system's own, and the system shows that it goes on.
@MainActor
final class CallShare {
    static let shared = CallShare()
    var onStarted: (() -> Void)?
    /// It stopped by itself; `true`: it never began.
    var onEnded: ((Bool) -> Void)?

    private var heard: AnyCancellable?
    private var on = false
    private var steady: Steady?

    static var can: Bool {
        #if DEBUG
        if FakeCamera.sharesScreen { return true }
        #endif
        #if targetEnvironment(simulator)
        return false
        #else
        return Bundle.main.infoDictionary?["RTCScreenSharingExtension"] != nil
        #endif
    }

    private init() {
        // Beetle puts it into the room itself: the camera makes way first.
        BroadcastManager.shared.shouldPublishTrack = false
        heard = BroadcastManager.shared.isBroadcastingPublisher.receive(on: DispatchQueue.main).sink { [weak self] now in
            MainActor.assumeIsolated { self?.turned(now) }
        }
    }

    private func turned(_ now: Bool) {
        guard on != now else { return }
        on = now
        steady = nil
        if now { onStarted?() } else { onEnded?(false) }
    }

    func ask() {
        #if DEBUG
        if FakeCamera.sharesScreen { onStarted?(); return }
        #endif
        BroadcastManager.shared.requestActivation()
    }

    /// For the room the call is in. What is filmed comes to one of these only: with the room, it is over too.
    func track() async throws -> LocalVideoTrack {
        #if DEBUG
        if FakeCamera.sharesScreen { return await FakeCamera.screen() }
        #endif
        guard on else { throw LiveKitError(.invalidState) }
        let track = await LocalVideoTrack.createBroadcastScreenCapturerTrack(options: ScreenShareCaptureOptions(dimensions: .h1080_169, fps: 15, useBroadcastExtension: true))
        steady = Steady(track)
        return track
    }

    func stop() { if on { BroadcastManager.shared.requestStop() } }
}

/// iOS hands over a picture only when something on the screen changes, and whoever joins while nothing does would see
/// nothing until it does. So the last one is sent again each second, for as long as this is kept.
final class Steady: NSObject, VideoRenderer, @unchecked Sendable {
    @MainActor var isAdaptiveStreamEnabled: Bool { false }
    @MainActor var adaptiveStreamSize: CGSize { .zero }

    private let lock = NSLock()
    private var last: (picture: CVPixelBuffer, rotation: VideoRotation, at: ContinuousClock.Instant)?
    private var beat: Task<Void, Never>?

    init(_ track: LocalVideoTrack, every: Duration = .seconds(1)) {
        super.init()
        track.add(videoRenderer: self)
        beat = Task.detached { [weak self, weak camera = track.capturer as? BufferCapturer] in
            while !Task.isCancelled, let camera {
                try? await Task.sleep(for: every / 4)
                guard let still = self?.still(every) else { continue }
                camera.capture(still.picture, rotation: still.rotation)
            }
        }
    }

    deinit { beat?.cancel() }

    func render(frame: VideoFrame) {
        guard let picture = frame.toCVPixelBuffer() else { return }
        lock.withLock { last = (picture, frame.rotation, .now) }
    }

    private func still(_ every: Duration) -> (picture: CVPixelBuffer, rotation: VideoRotation)? {
        lock.withLock { last.flatMap { .now - $0.at >= every ? ($0.picture, $0.rotation) : nil } }
    }
}
