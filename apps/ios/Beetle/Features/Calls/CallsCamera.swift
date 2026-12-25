import AVFoundation
import UIKit

/// The camera on a call. `camera` is what the carbon wants, their own choice every time: they pressed the
/// button, placed a video call, answered with video, or moved here a call their camera was on in. It runs only
/// while the call's room is joined and Beetle is on screen. The voice never waits for it.
extension Calls {
    /// Somebody's camera can be seen here, this phone's own too.
    var showsVideo: Bool { busy && (ownCamera != nil || !cameras.isEmpty) }
    /// Somebody else's.
    var seesVideo: Bool { busy && !cameras.isEmpty }

    /// Whether the silicons on the call see this carbon, in a line: from the moment a camera is on, this phone's or somebody's.
    var sight: String? {
        guard busy, camera || showsVideo, !silicons.isEmpty else { return nil }
        return "\(Calls.namesOf(silicons.map(\.label))) \(siliconsSee ? "can see your video" : "can’t see your video")"
    }

    /// Whether a chat can be called with video: Ring has it and there is a person to see, or a silicon that can. Asked as
    /// the chat opens. (`silicon_video=1` only asks what there is, and says nothing of what the carbon agreed to.)
    func askVideo(_ key: String) async {
        guard Beetle.repo.signedIn else { return }
        guard let j = try? await api.get("\(chatPath(key))/call?silicon_video=1") else { return }
        if j.b("video"), j.b("available") { videoChats.insert(key) } else { videoChats.remove(key) }
    }

    func toggleCamera() { Feel.tap(); setCamera(!camera) }

    func setCamera(_ on: Bool) {
        guard busy, !on || now?.canVideo == true else { return }
        camera = on
        cameraTrouble = nil
        if on { Task { await startCamera() } } else { media.setCamera(false) }
    }

    func flipCamera() { Feel.tick(); Task { await media.flipCamera() } }

    /// Turns on the camera the carbon wants, as soon as it can be: the first time iOS asks them, after the
    /// microphone. Called again whenever something it waits for is there.
    func startCamera() async {
        guard let ui = now, !ui.over, camera, ui.canVideo, ui.joined, !held, card == nil, !askingCamera, !pretending else { return }
        // Answered on the lock screen: the camera comes once Beetle is open.
        guard UIApplication.shared.applicationState != .background else { return }
        let g = gen
        askingCamera = true
        let ok = await CameraAccess.ask()
        askingCamera = false
        guard alive(g), camera, now?.canVideo == true else { return }
        if ok { media.setCamera(true) } else { cameraFailed(.refused) }
    }

    func cameraFailed(_ why: CameraTrouble) {
        guard busy else { return }
        camera = false
        cameraTrouble = why
        Feel.warn()
        // Said long enough to be read; the button works again all along.
        Task {
            try? await Task.sleep(for: .seconds(8))
            if cameraTrouble == why { cameraTrouble = nil }
        }
    }

    /// iOS took the camera for something else (another app, or a second app beside Beetle on an iPad). It comes back by itself.
    func cameraInterrupted(_ why: AVCaptureSession.InterruptionReason?) {
        guard busy, ownCamera != nil else { return }
        switch why {
        case .videoDeviceInUseByAnotherClient: say("Another app is using the camera.")
        case .videoDeviceNotAvailableWithMultipleForegroundApps: say("The camera is paused while another app is open beside Beetle.")
        case .videoDeviceNotAvailableDueToSystemPressure: say("The camera is paused: this device is too warm.")
        default: break
        }
    }

    /// Someone's camera went on or off: a phone moves to its loudspeaker the first time, and the system says it is a video call.
    func videoChanged() {
        guard let ui = now else { return }
        if showsVideo {
            CallAudioRoute.shared.videoStarted()
            kit.videoStarted(ui.uuid)
        }
        CallPiP.shared.follow(self)
    }

    /// There is somebody to see, or no longer (voicemail, everyone with eyes left).
    func videoMay(_ can: Bool) {
        guard let ui = now, !ui.over else { return }
        if ui.canVideo != can { set { $0.canVideo = can } }
        if can { if camera, ownCamera == nil { Task { await startCamera() } } } else if camera || ownCamera != nil {
            camera = false
            media.setCamera(false)
        }
    }

    /// Beetle left the screen: iOS stops the camera there, unless picture in picture shows and this phone lets
    /// it go on. The sound goes on either way, and the camera comes back with Beetle if it is still wanted.
    func cameraLeaves() {
        guard camera || ownCamera != nil else { return }
        guard CallPiP.shared.mayShow, media.cameraGoesOnBehind else { media.pauseCamera(true); return }
        Task {
            try? await Task.sleep(for: .seconds(1.5))
            if UIApplication.shared.applicationState == .background, !CallPiP.shared.shows { media.pauseCamera(true) }
        }
    }

    func cameraReturns() {
        media.pauseCamera(false)
        Task { await startCamera() }
    }
}
