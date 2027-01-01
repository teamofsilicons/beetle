import LiveKit
import UIKit

/// The cameras of this phone: one on each side. Which one runs is LiveKit's to remember.
@MainActor
enum CallCameras {
    static let chosen: String? = nil
    static var usual: CameraCaptureOptions { CameraCaptureOptions(position: .front, dimensions: .h720_169, fps: 30) }

    static func make() async throws -> LocalVideoTrack {
        #if DEBUG
        if FakeCamera.used { return try await FakeCamera.track() }
        #endif
        let track = await LocalVideoTrack.createCameraTrack(options: usual)
        if let c = track.capturer as? CameraCapturer, c.isMultitaskingAccessSupported { c.isMultitaskingAccessEnabled = true }
        return track
    }

    /// How its picture is shown to the carbon themself.
    static func own(_ track: LocalVideoTrack) async -> OwnCamera {
        #if DEBUG
        if let c = track.capturer as? BufferCapturer { return OwnCamera(track: track, mirrored: FakeCamera.isFront(c), flips: true) }
        #endif
        let position = (track.capturer as? CameraCapturer)?.position
        let flips = (try? await CameraCapturer.canSwitchPosition()) ?? false
        return OwnCamera(track: track, mirrored: position != .back, flips: flips)
    }
}
