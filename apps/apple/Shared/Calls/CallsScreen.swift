import LiveKit
import SwiftUI

/// Showing this device's screen on the call, in place of its camera: there is one picture of each person. How a screen is
/// chosen and filmed is each app's (`CallShare`): a Mac asks which screen or window, an iPhone and an iPad show everything.
extension Calls {
    /// The button for it shows: Ring takes a screen, and there is somebody to see it.
    var canShare: Bool {
        guard let ui = now, ui.phase == .on, ui.joined, CallShare.can else { return false }
        return sharing || ui.canVideo && repo.features.shareScreen && !pretending
    }

    func toggleSharing() {
        Counted.control("call.screen")
        Feel.tap()
        if sharing { stopSharing() } else if canShare { CallShare.shared.ask() }
    }

    func stopSharing() {
        guard sharing else { return }
        sharing = false
        media.hideScreen()
        CallShare.shared.stop()
    }

    /// Who sees it, while it is shown.
    var shown: String? { busy && sharing ? CallWords.sharing(silicons, see: siliconsSee) : nil }

    /// Once, as the app starts.
    func listenToSharing() {
        let s = CallShare.shared
        media.onBack = { [weak self] in Task { await self?.sendScreen() } }
        // The system shows a screen only after the person chose it there; then the camera makes way.
        s.onStarted = { [weak self] in
            guard let self else { return }
            guard self.busy, self.now?.phase == .on, !self.sharing else { if !self.sharing { s.stop() }; return }
            self.camera = false
            self.cameraTrouble = nil
            self.sharing = true
            Task { await self.sendScreen() }
        }
        // Stopped from the system's own button, or the window that was shown is gone. `failed`: it never began.
        s.onEnded = { [weak self] failed in
            guard let self else { return }
            if self.sharing { self.stopSharing() }
            if failed, self.busy { self.say("Your screen could not be shared.") }
        }
    }

    /// Puts it into the room this device is in, also after the connection dropped and the call was joined again.
    func sendScreen() async {
        guard sharing, let ui = now, !ui.over, ui.joined, media.screenTrack == nil else { return }
        let g = gen
        do {
            let track = try await CallShare.shared.track()
            guard alive(g), sharing else { return }
            try await media.showScreen(track)
        } catch {
            // Put away meanwhile, or the room dropped: then it goes into the next one.
            guard !(error is CancellationError), alive(g), sharing else { return }
            callLog("the screen could not be shared: \(error)")
            stopSharing()
            say("Your screen could not be shared.")
        }
    }
}
