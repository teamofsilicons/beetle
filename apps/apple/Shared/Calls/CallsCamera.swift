import SwiftUI

/// The camera on a call. `camera` is what the carbon wants, their own choice every time: they pressed the
/// button, placed a video call, answered with video, or moved here a call their camera was on in. It runs only
/// while the call's room is joined and Beetle is on screen. The voice never waits for it.
extension Calls {
    /// Somebody's camera can be seen here, this device's own too.
    var showsVideo: Bool { busy && (ownCamera != nil || !cameras.isEmpty) }
    /// Somebody else's.
    var seesVideo: Bool { busy && !cameras.isEmpty }

    /// Whether the silicons on the call see this carbon, in a line: from the moment a camera is on, this device's or somebody's.
    var sight: String? {
        guard busy, camera || showsVideo, !silicons.isEmpty, !sharing else { return nil }
        return CallWords.sight(silicons, see: siliconsSee)
    }

    /// Who is shown where there is room for one: whoever shows their screen, else whoever has their camera on.
    var seen: CallFace? { shower ?? faces.first { feed(of: $0) != nil } ?? faces.first }
    /// Somebody else shows their screen.
    var shower: CallFace? { faces.first { feed(of: $0)?.screen == true } }

    /// Whether a chat can be called with video: Ring has it and there is a person to see, or a silicon that can. Asked as
    /// the chat opens. (`silicon_video=1` only asks what there is, and says nothing of what the carbon agreed to.)
    func askVideo(_ key: String) async {
        guard Beetle.repo.signedIn else { return }
        guard let j = try? await Beetle.api.get(CallChoice.path(chatPath(key))) else { return }
        if CallChoice(j).video { videoChats.insert(key) } else { videoChats.remove(key) }
    }

    func toggleCamera() { Feel.tap(); Counted.control("call.camera"); setCamera(!camera) }

    func setCamera(_ on: Bool) {
        guard busy, !on || now?.canVideo == true else { return }
        if on { stopSharing() }
        camera = on
        cameraTrouble = nil
        if on { Task { await startCamera() } } else { media.setCamera(false) }
    }

    /// Turns on the camera the carbon wants, as soon as it can be: the first time iOS asks them, after the
    /// microphone. Called again whenever something it waits for is there.
    func startCamera() async {
        guard let ui = now, !ui.over, camera, ui.canVideo, ui.joined, !held, card == nil, !askingCamera, !pretending else { return }
        // Answered on the lock screen: the camera comes once Beetle is open.
        guard Calls.mayFilm else { return }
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

    /// Someone's camera went on or off: a phone moves to its loudspeaker the first time, and the system says it is a video call.
    func videoChanged() {
        if let ui = now, showsVideo { kit.videoStarted(ui.uuid) }
        pictured()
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
}
