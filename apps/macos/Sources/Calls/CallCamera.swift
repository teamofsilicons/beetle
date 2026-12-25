import AVFoundation
import LiveKit
import SwiftUI

/// Someone's camera that is on. Its picture follows once this Mac has it.
struct CameraFeed {
    var track: (any VideoTrack)?
}

/// This Mac's own camera while it runs.
struct OwnCamera {
    var track: LocalVideoTrack
}

/// Why the camera is not on although the carbon wants it, in a line. The call goes on with its sound.
enum CameraTrouble: String, Equatable, Sendable {
    /// (`missing` and not `none`, which an optional would take for nil.)
    case refused, missing = "none", busy, unplugged

    var words: String {
        switch self {
        case .refused: return "Beetle can’t use your camera."
        case .missing: return "No camera was found."
        case .busy: return "The camera didn’t start. Another app may be using it."
        case .unplugged: return "The camera was unplugged."
        }
    }

    init(_ error: Error) {
        switch (error as? LiveKitError)?.type {
        case .deviceNotFound: self = .missing
        case .deviceAccessDenied: self = .refused
        default: self = .busy
        }
    }
}

@MainActor
enum CameraAccess {
    /// Asked by the system the first time, at the carbon's own press.
    static func ask() async -> Bool {
        #if DEBUG
        if FakeCamera.used { return FakeCamera.trouble != .refused }
        #endif
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: return true
        case .notDetermined: return await AVCaptureDevice.requestAccess(for: .video)
        default: return false
        }
    }
}

/// The cameras of this Mac: its own, one that is plugged in, an iPhone nearby. Which one Beetle uses is
/// kept by the system, as for every app.
@MainActor
enum CallCameras {
    struct One: Identifiable, Hashable { var id: String; var name: String }

    static var all: [One] {
        #if DEBUG
        if FakeCamera.used { return FakeCamera.names.enumerated().map { One(id: "\($0)", name: $1) } }
        #endif
        return AVCaptureDevice.DiscoverySession(deviceTypes: [.builtInWideAngleCamera, .external, .continuityCamera], mediaType: .video, position: .unspecified)
            .devices.filter { !$0.isSuspended }.map { One(id: $0.uniqueID, name: $0.localizedName) }
    }

    static var device: AVCaptureDevice? { AVCaptureDevice.systemPreferredCamera }

    static var chosen: String? {
        #if DEBUG
        if FakeCamera.used { return "\(FakeCamera.chosen)" }
        #endif
        return device?.uniqueID
    }

    static func choose(_ id: String) {
        #if DEBUG
        if FakeCamera.used { FakeCamera.chosen = Int(id) ?? 0; return }
        #endif
        if let d = AVCaptureDevice(uniqueID: id) { AVCaptureDevice.userPreferredCamera = d }
    }
}

#if DEBUG
/// `-beetle_fake_camera 1`: a camera that draws its picture, so that calls can be tried without turning on a real
/// one (after Silicon Ring's own DevCamera). It moves and says which camera it stands for, so that a picture that
/// stands still, a mirrored one and the other camera can be told apart. `-beetle_camera_trouble refused|none|busy|unplugged`:
/// what a real one can fail with. Not in release builds.
@MainActor
enum FakeCamera {
    static let used = UserDefaults.standard.bool(forKey: "beetle_fake_camera")
    static let trouble = UserDefaults.standard.string(forKey: "beetle_camera_trouble").flatMap(CameraTrouble.init(rawValue:))
    static let names = ["Camera one", "Camera two"]
    static var chosen = 0
    private static let made = NSHashTable<BufferCapturer>.weakObjects()
    /// How many run right now: a real one's light is on for each.
    static var running: Int { made.allObjects.filter { $0.captureState == .started }.count }
    private static var said = 0

    static func track() async throws -> LocalVideoTrack {
        if trouble == .missing { throw LiveKitError(.deviceNotFound) }
        if trouble == .busy { throw LiveKitError(.captureFormatNotFound) }
        let track = await LocalVideoTrack.createBufferTrack(name: "camera", source: .camera, options: BufferCaptureOptions(dimensions: .h720_169, fps: 15))
        if let camera = track.capturer as? BufferCapturer { made.add(camera); film(camera) }
        look()
        return track
    }

    private static var looking = false
    /// Says in the log how many are on, each time that changes, for as long as Beetle runs.
    private static func look() {
        guard !looking else { return }
        looking = true
        Task { @MainActor in
            while true {
                if running != said { said = running; callLog("made-up cameras on: \(said)") }
                try? await Task.sleep(for: .milliseconds(50))
            }
        }
    }

    private static func film(_ camera: BufferCapturer) {
        Task { @MainActor [weak camera] in
            var step = 0
            while let running = camera {
                if running.captureState == .started, let picture = draw(step) { running.capture(picture); step += 1 }
                try? await Task.sleep(for: .milliseconds(66))
            }
        }
    }

    private static func draw(_ step: Int) -> CVPixelBuffer? {
        let size = CGSize(width: 1280, height: 720)
        var buffer: CVPixelBuffer?
        CVPixelBufferCreate(nil, Int(size.width), Int(size.height), kCVPixelFormatType_32BGRA, [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &buffer)
        guard let buffer else { return nil }
        CVPixelBufferLockBaseAddress(buffer, [])
        defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
        guard let c = CGContext(data: CVPixelBufferGetBaseAddress(buffer), width: Int(size.width), height: Int(size.height), bitsPerComponent: 8,
                                bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) else { return nil }
        c.setFillColor(chosen == 0 ? CGColor(red: 0.16, green: 0.42, blue: 0.50, alpha: 1) : CGColor(red: 0.55, green: 0.33, blue: 0.16, alpha: 1))
        c.fill(CGRect(origin: .zero, size: size))
        let angle = Double(step) / 15
        c.setFillColor(CGColor(red: 0.96, green: 0.94, blue: 0.9, alpha: 1))
        c.fillEllipse(in: CGRect(x: size.width * (0.5 + 0.28 * cos(angle)) - 70, y: size.height * (0.5 + 0.28 * sin(angle)) - 70, width: 140, height: 140))
        let text = NSAttributedString(string: names[min(chosen, 1)], attributes: [
            NSAttributedString.Key(kCTFontAttributeName as String): CTFontCreateWithName("Helvetica" as CFString, 84, nil),
            NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(red: 1, green: 1, blue: 1, alpha: 1),
        ])
        c.textPosition = CGPoint(x: size.width / 2 - 220, y: size.height / 2)
        CTLineDraw(CTLineCreateWithAttributedString(text), c)
        return buffer
    }
}
#endif
