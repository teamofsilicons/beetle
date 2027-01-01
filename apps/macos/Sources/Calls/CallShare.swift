import AppKit
import LiveKit
import ScreenCaptureKit

/// This Mac's screen, or one window or app of it, for a call (Shared/Calls/CallsScreen.swift). macOS asks which, in its
/// own list, and shows that it is shared; nothing else is ever seen, and Beetle needs no permission to film the screen.
@MainActor
final class CallShare: NSObject {
    static let shared = CallShare()
    static let can = true
    var onStarted: (() -> Void)?
    /// It stopped by itself; `true`: it never began.
    var onEnded: ((Bool) -> Void)?

    private var stream: SCStream?
    private var film: Film?
    private var listens = false
    private var turn = 0

    nonisolated static let perSecond = 15

    func ask() {
        #if DEBUG
        if FakeCamera.sharesScreen { onStarted?(); return }
        #endif
        let p = SCContentSharingPicker.shared
        if !listens { listens = true; p.add(self) }
        var c = SCContentSharingPickerConfiguration()
        c.allowedPickerModes = [.singleDisplay, .singleWindow, .singleApplication]
        p.defaultConfiguration = c
        p.maximumStreamCount = 1
        p.isActive = true
        NSApp.activate(ignoringOtherApps: true)
        p.present()
    }

    /// For the room the call is in now. What is filmed goes into the newest one.
    func track() async throws -> LocalVideoTrack {
        #if DEBUG
        if FakeCamera.sharesScreen { return await FakeCamera.screen() }
        #endif
        guard let film else { throw LiveKitError(.invalidState) }
        let t = await LocalVideoTrack.createBufferTrack(options: BufferCaptureOptions(dimensions: .h1080_169, fps: Self.perSecond))
        film.feeds(t.capturer as? BufferCapturer)
        return t
    }

    func stop() {
        turn += 1
        let was = stream
        stream = nil
        film?.feeds(nil)
        film = nil
        if listens { SCContentSharingPicker.shared.isActive = false }
        if let was { Task { try? await was.stopCapture() } }
    }

    /// Chosen in the system's list, for the first time or something else while it is shown.
    private func chose(_ filter: SCContentFilter) async {
        let size = filter.contentRect.size
        if let stream {
            try? await stream.updateConfiguration(Self.configuration(size, filter.pointPixelScale))
            try? await stream.updateContentFilter(filter)
            return
        }
        turn += 1
        let mine = turn, film = Film()
        film.onSize = { [weak self, weak film] size, scale in
            Task { @MainActor in
                guard let self, let film, self.film === film else { return }
                try? await self.stream?.updateConfiguration(Self.configuration(size, scale))
            }
        }
        film.onStopped = { [weak self, weak film] in
            Task { @MainActor in
                guard let self, let film, self.film === film else { return }
                self.stop()
                self.onEnded?(false)
            }
        }
        let s = SCStream(filter: filter, configuration: Self.configuration(size, filter.pointPixelScale), delegate: film)
        do {
            try s.addStreamOutput(film, type: .screen, sampleHandlerQueue: film.queue)
            try await s.startCapture()
        } catch {
            callLog("the screen could not be filmed: \(error)")
            if mine == turn { stop(); onEnded?(true) }
            return
        }
        // Another was chosen, or the call ended, while it started.
        guard mine == turn else { try? await s.stopCapture(); return }
        stream = s
        self.film = film
        onStarted?()
    }

    nonisolated static func configuration(_ size: CGSize, _ scale: Float) -> SCStreamConfiguration {
        let c = SCStreamConfiguration(), to = CallTiles.screen(size, CGFloat(scale))
        c.width = Int(to.width)
        c.height = Int(to.height)
        c.scalesToFit = true
        c.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(perSecond))
        c.queueDepth = 5
        c.pixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
        c.showsCursor = true
        c.capturesAudio = false
        return c
    }
}

extension CallShare: SCContentSharingPickerObserver {
    nonisolated func contentSharingPicker(_ picker: SCContentSharingPicker, didUpdateWith filter: SCContentFilter, for stream: SCStream?) {
        Task { @MainActor in await chose(filter) }
    }

    nonisolated func contentSharingPicker(_ picker: SCContentSharingPicker, didCancelFor stream: SCStream?) {
        Task { @MainActor in if self.stream == nil { SCContentSharingPicker.shared.isActive = false } }
    }

    nonisolated func contentSharingPickerStartDidFailWithError(_ error: any Error) {
        callLog("the list of screens did not open: \(error)")
        Task { @MainActor in if self.stream == nil { SCContentSharingPicker.shared.isActive = false; onEnded?(true) } }
    }
}

/// What macOS films, on its way into the call. It gives a picture only where something changed, so the last one is
/// sent again every second: for whoever comes on later, and for one who missed it.
private final class Film: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    let queue = DispatchQueue(label: "com.teamofsilicons.beetle.screen")
    var onSize: ((CGSize, Float) -> Void)?
    var onStopped: (() -> Void)?
    // (These only on the queue.)
    private var into: BufferCapturer?
    private var last: CVPixelBuffer?
    private var size = CGSize.zero
    private lazy var again: DispatchSourceTimer = {
        let t = DispatchSource.makeTimerSource(queue: queue)
        t.setEventHandler { [weak self] in self?.send() }
        return t
    }()

    func feeds(_ c: BufferCapturer?) {
        queue.async {
            let ran = self.into != nil
            self.into = c
            if c == nil { if ran { self.again.cancel() } } else if !ran {
                self.again.schedule(deadline: .now(), repeating: 1)
                self.again.activate()
            }
        }
    }

    private func send() {
        guard let last, let into, into.captureState == .started else { return }
        into.capture(last)
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, sample.isValid, let picture = sample.imageBuffer,
              let about = (CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]])?.first,
              let status = about[.status] as? Int, SCFrameStatus(rawValue: status) == .complete else { return }
        last = picture
        send()
        // A window that was made larger or smaller: filmed in its new shape.
        guard let r = about[.contentRect], let rect = CGRect(dictionaryRepresentation: r as! CFDictionary),
              let shrunk = about[.contentScale] as? CGFloat, let scale = about[.scaleFactor] as? CGFloat, shrunk > 0 else { return }
        let now = CGSize(width: rect.width / shrunk, height: rect.height / shrunk)
        if size != .zero, abs(now.width - size.width) > 2 || abs(now.height - size.height) > 2 { onSize?(now, Float(scale)) }
        size = now
    }

    func stream(_ stream: SCStream, didStopWithError error: any Error) { onStopped?() }
}
