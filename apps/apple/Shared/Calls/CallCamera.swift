import AVFoundation
import LiveKit
import SwiftUI

/// Someone's camera that is on, or their screen in place of it. Its picture follows once this device has it.
struct CameraFeed {
    var track: (any VideoTrack)?
    /// It is their screen: there to be read, so all of it is shown.
    var screen = false
}

/// This device's own camera while it runs.
struct OwnCamera {
    var track: LocalVideoTrack
    /// Shown as in a mirror to the carbon themself: every camera but the one on the back.
    var mirrored: Bool
    /// There is a front and a back one.
    var flips: Bool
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

#if DEBUG
/// `-beetle_fake_camera 1`: a camera that draws its picture, for a simulator, which has none (after Silicon
/// Ring's own DevCamera). It moves and says which camera it stands for, so that a picture that stands still, a
/// mirrored one and the other camera can be told apart. Not in release builds.
@MainActor
enum FakeCamera {
    /// Set by tests too.
    static var forced = false
    static var used: Bool { forced || UserDefaults.standard.bool(forKey: "beetle_fake_camera") }
    /// What a real one can fail with: `-beetle_camera_trouble refused|none|busy|unplugged`.
    static let trouble = UserDefaults.standard.string(forKey: "beetle_camera_trouble").flatMap(CameraTrouble.init(rawValue:))
    /// A Mac chooses between two.
    static let names = ["Camera one", "Camera two"]
    static var chosen = 0
    private static var backs: Set<ObjectIdentifier> = []
    private static let made = NSHashTable<BufferCapturer>.weakObjects()
    /// How many run right now, and how many were ever made: a real one's light is on for each that runs.
    static var running: Int { made.allObjects.filter { $0.captureState == .started }.count }
    private(set) static var opened = 0

    static func track() async throws -> LocalVideoTrack {
        if trouble == .missing { throw LiveKitError(.deviceNotFound) }
        if trouble == .busy { throw LiveKitError(.captureFormatNotFound) }
        let track = await LocalVideoTrack.createBufferTrack(name: "camera", source: .camera, options: BufferCaptureOptions(dimensions: .h720_169, fps: 15))
        if let camera = track.capturer as? BufferCapturer { made.add(camera); opened += 1; film(camera) }
        return track
    }

    /// A screen that moves, for a simulator, which can't show its own: `-beetle_fake_screen 1`.
    static var sharesScreen: Bool { forced || UserDefaults.standard.bool(forKey: "beetle_fake_screen") }

    static func screen() async -> LocalVideoTrack {
        let track = await LocalVideoTrack.createBufferTrack(options: BufferCaptureOptions(dimensions: .h1080_169, fps: 15))
        if let c = track.capturer as? BufferCapturer {
            Task { @MainActor [weak c] in
                var step = 0
                while let running = c {
                    if running.captureState == .started, let picture = draw(step, first: true, CGSize(width: 1920, height: 1080), "Shared screen") { running.capture(picture); step += 1 }
                    try? await Task.sleep(for: .milliseconds(100))
                }
            }
        }
        return track
    }

    static func isFront(_ c: BufferCapturer) -> Bool { !backs.contains(ObjectIdentifier(c)) }
    static func flip(_ c: BufferCapturer) { if backs.remove(ObjectIdentifier(c)) == nil { backs.insert(ObjectIdentifier(c)) } }

    private static func film(_ camera: BufferCapturer) {
        let id = ObjectIdentifier(camera)
        Task { @MainActor [weak camera] in
            var step = 0
            while let running = camera {
                if running.captureState == .started, let picture = draw(step, first: Device.roomy ? chosen == 0 : isFront(running)) { running.capture(picture); step += 1 }
                try? await Task.sleep(for: .milliseconds(66))
            }
            backs.remove(id)
        }
    }

    private static func draw(_ step: Int, first: Bool, _ wanted: CGSize? = nil, _ words: String? = nil) -> CVPixelBuffer? {
        let size = wanted ?? (Device.noun == "phone" ? CGSize(width: 720, height: 1280) : CGSize(width: 1280, height: 720))
        var buffer: CVPixelBuffer?
        CVPixelBufferCreate(nil, Int(size.width), Int(size.height), kCVPixelFormatType_32BGRA, [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &buffer)
        guard let buffer else { return nil }
        CVPixelBufferLockBaseAddress(buffer, [])
        defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
        guard let c = CGContext(data: CVPixelBufferGetBaseAddress(buffer), width: Int(size.width), height: Int(size.height), bitsPerComponent: 8,
                                bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) else { return nil }
        c.setFillColor(first ? CGColor(red: 0.16, green: 0.42, blue: 0.50, alpha: 1) : CGColor(red: 0.55, green: 0.33, blue: 0.16, alpha: 1))
        c.fill(CGRect(origin: .zero, size: size))
        let angle = Double(step) / 15
        c.setFillColor(CGColor(red: 0.96, green: 0.94, blue: 0.9, alpha: 1))
        c.fillEllipse(in: CGRect(x: size.width * (0.5 + 0.28 * cos(angle)) - 70, y: size.height * (0.5 + 0.28 * sin(angle)) - 70, width: 140, height: 140))
        let text = NSAttributedString(string: words ?? (Device.roomy ? names[first ? 0 : 1] : first ? "Front camera" : "Back camera"), attributes: [
            NSAttributedString.Key(kCTFontAttributeName as String): CTFontCreateWithName("Helvetica" as CFString, 84, nil),
            NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(red: 1, green: 1, blue: 1, alpha: 1),
        ])
        c.textPosition = CGPoint(x: size.width / 2 - 250, y: size.height / 2)
        CTLineDraw(CTLineCreateWithAttributedString(text), c)
        return buffer
    }
}
#endif
