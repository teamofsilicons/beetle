import AVFoundation
import LiveKit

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

    static func make() async throws -> LocalVideoTrack {
        #if DEBUG
        if FakeCamera.used { return try await FakeCamera.track() }
        #endif
        guard let device else { throw LiveKitError(.deviceNotFound) }
        return await LocalVideoTrack.createCameraTrack(options: options(device))
    }

    static var usual: CameraCaptureOptions { options(device) }
    static func options(_ d: AVCaptureDevice?) -> CameraCaptureOptions { CameraCaptureOptions(device: d, position: .front, dimensions: .h720_169, fps: 30) }

    /// How its picture is shown to the carbon themself: as in a mirror.
    static func own(_ track: LocalVideoTrack) async -> OwnCamera { OwnCamera(track: track, mirrored: true, flips: false) }
}
