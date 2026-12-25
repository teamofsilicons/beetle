import SwiftUI

/// The camera on a call. `camera` is what the carbon wants, their own choice every time: they pressed the
/// button, placed a video call, answered with video, or moved here a call their camera was on in. It runs only
/// while the call's room is joined. The voice never waits for it.
extension Calls {
    /// Somebody's camera can be seen here, this Mac's own too.
    var showsVideo: Bool { busy && (ownCamera != nil || !cameras.isEmpty) }
    /// Somebody else's.
    var seesVideo: Bool { busy && !cameras.isEmpty }

    /// Whether a chat can be called with video: Ring has it and there is a person to see. Asked as the chat opens.
    func askVideo(_ key: String) async {
        guard !key.hasPrefix("s:"), Beetle.repo.signedIn else { return }
        guard let j = try? await api.get("\(chatPath(key))/call") else { return }
        if j.b("video"), j.b("available") { videoChats.insert(key) } else { videoChats.remove(key) }
    }

    func setCamera(_ on: Bool) {
        guard busy, !on || now?.canVideo == true else { return }
        camera = on
        cameraTrouble = nil
        if on { Task { await startCamera() } } else { media.setCamera(false) }
    }

    func chooseCamera(_ id: String) {
        guard id != CallCameras.chosen else { return }
        CallCameras.choose(id)
        Task { await media.changeCamera() }
    }

    /// Turns on the camera the carbon wants, as soon as it can be: the first time macOS asks them, after the
    /// microphone. Called again whenever something it waits for is there.
    func startCamera() async {
        guard let ui = now, !ui.over, camera, ui.canVideo, ui.joined, card == nil, !askingCamera, !pretending else { return }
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
        // Said long enough to be read; the button works again all along.
        Task {
            try? await Task.sleep(for: .seconds(8))
            if cameraTrouble == why { cameraTrouble = nil }
        }
    }

    /// Someone's camera went on or off: the display stays awake while there is something to see.
    func videoChanged() {
        if showsVideo, awake == nil {
            awake = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .idleDisplaySleepDisabled], reason: "A video call")
        } else if !showsVideo, let a = awake {
            ProcessInfo.processInfo.endActivity(a)
            awake = nil
        }
        CallWindow.shared.look()
    }

    /// There is somebody to see, or no longer (voicemail, everyone with eyes left).
    func videoMay(_ can: Bool) {
        guard let ui = now, !ui.over else { return }
        if ui.canVideo != can { set { $0.canVideo = can } }
        if can { if camera, ownCamera == nil { Task { await startCamera() } } } else if camera || ownCamera != nil, ui.phase != .joining {
            camera = false
            media.setCamera(false)
        }
    }

    /// Their camera, when it is on. (A room's identity starts "carbon:<uuid>:": an older Ring says no more.)
    func feed(of f: CallFace) -> CameraFeed? {
        if let m = f.media { return cameras[m] }
        guard let u = f.who.uuid else { return nil }
        return cameras.first { $0.key.split(separator: ":").contains(Substring(u)) }?.value
    }
}
