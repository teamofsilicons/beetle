import AppKit
import SwiftUI

// What of a call is the Mac's own: its window (CallWindow), which comes up by itself and never takes the keyboard, the
// small picture above the other apps, a notification that can be answered, and no call screen of the system's.

/// The iPhone tells the system about every call (CallKit). A Mac has nothing to tell.
@MainActor
final class CallSystem {
    static let shared = CallSystem()
    let audioActive = true
    func changed(_ uuid: UUID, _ r: Ringing) {}
    func stopRinging(_ uuid: UUID, cause: CallEndCause) {}
    func began(_ uuid: UUID, handle: String, name: String, video: Bool) {}
    func answer(_ uuid: UUID, ring: Ringing) {}
    func connected(_ uuid: UUID) {}
    func named(_ uuid: UUID, _ name: String) {}
    func videoStarted(_ uuid: UUID) {}
    func ended(_ uuid: UUID, cause: CallEndCause?) {}
    /// Whether the system mutes it.
    func setMuted(_ uuid: UUID, _ on: Bool) -> Bool { false }
}

/// What the calls keep here.
@MainActor
@Observable
final class CallsOwn {
    /// What of the call is on screen (CallWindow): its window, or the small picture above the other apps.
    var small = false
    /// The display stays awake while there is something to see.
    @ObservationIgnored var awake: (any NSObjectProtocol)?
    nonisolated init() {}
}

extension Calls {
    static let platform = "macos"
    static let settings = "System Settings"
    /// A Mac films and asks behind other apps too.
    static let front = true, mayFilm = true
    static let ringApp = "com.teamofsilicons.ring"
    static var ringInstalled: Bool { NSWorkspace.shared.urlForApplication(withBundleIdentifier: ringApp) != nil }

    static func open(_ url: URL) { NSWorkspace.shared.open(url) }
    static func openSystem(camera: Bool) { open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_\(camera ? "Camera" : "Microphone")")!) }

    var small: Bool { get { own.small } set { own.small = newValue } }

    /// What happens around the app.
    func prepare() {
        let nc = NotificationCenter.default
        nc.addObserver(forName: NSApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            // Back from System Settings, perhaps with the microphone allowed.
            Task { @MainActor in
                CallWindow.shared.look()
                if Beetle.calls.now?.micOff == true { await Beetle.calls.restoreMicrophone(asking: false) }
                await Beetle.calls.askWhoRings()
            }
        }
        // Behind other apps a video call goes small.
        nc.addObserver(forName: NSApplication.didResignActiveNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in CallWindow.shared.look() }
        }
        for n in [NSWorkspace.didLaunchApplicationNotification, NSWorkspace.didTerminateApplicationNotification] {
            NSWorkspace.shared.notificationCenter.addObserver(forName: n, object: nil, queue: .main) { note in
                guard (note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication)?.bundleIdentifier == Calls.ringApp else { return }
                // (Ring takes a moment to say it is there, or gone.)
                Task { @MainActor in try? await Task.sleep(for: .seconds(4)); await Beetle.calls.askWhoRings(force: true) }
            }
        }
        #if DEBUG
        // `-beetle_call_consent 0|old|1`, once the development sign-in is there: a yes belongs to an account.
        if let c = UserDefaults.standard.string(forKey: "beetle_call_consent") {
            Task { Beetle.prefs.recordingConsent = c == "old"; Beetle.prefs.agreeToCalls(Beetle.store.owner, c == "1") }
        }
        #endif
    }

    func looks() {
        CallWindow.shared.look()
        CallAsked.shared.look()
    }

    func feedCame() { Task { await askWhoRings() } }
    /// (Calls come here over the feed, not by a push.)
    func publishToken() {}
    func idle() { showWaiting() }

    /// Someone's picture came or went.
    func pictured() {
        if showsVideo, own.awake == nil {
            own.awake = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .idleDisplaySleepDisabled], reason: "A video call")
        } else if !showsVideo, let a = own.awake {
            ProcessInfo.processInfo.endActivity(a)
            own.awake = nil
        }
        CallWindow.shared.look()
    }

    // ---------- calls coming in ----------

    /// A call starts to ring: its window comes up without taking the keyboard, with a notification beside it when Beetle is not in front.
    func rings(_ r: Ringing) {
        callLog("call \(r.ringid) rings")
        if !Beetle.here.looking || busy || incoming != nil { Beetle.notifier.ringing(r, words: Calls.wordsFor(r)) }
        guard !busy, incoming == nil, card == nil else { return }
        incoming = r
        tones.startRingtone()
    }

    func showWaiting() {
        guard ringsHere, !busy, incoming == nil, card == nil, let r = ringing.last else { return }
        incoming = r
        tones.startRingtone()
    }

    func stopsRinging(_ ringid: String) { Beetle.notifier.take(back: "ring:\(ringid)") }

    /// Its window was closed: no more ringing here, but it can still be answered from its notification.
    func silence(_ r: Ringing) {
        guard incoming?.ringid == r.ringid else { return }
        incoming = nil
        tones.stopRingtone()
        Beetle.notifier.ringing(r, words: Calls.wordsFor(r))
    }

    /// From its notification.
    func answer(ringid: String, camera: Bool = false) { if let r = ringing.first(where: { $0.ringid == ringid }) { answer(r, camera: camera) } }

    /// (What is asked of this Mac shows in a small window of its own: CallAsked.)
    func offerNoticeGone(_ ringid: String? = nil) {}

    #if DEBUG
    func ringsThere(_ r: Ringing) { ringIn(r) }
    #endif

    // ---------- on the call ----------

    func chooseCamera(_ id: String) {
        guard id != CallCameras.chosen else { return }
        CallCameras.choose(id)
        Task { await media.changeCamera() }
    }

    func background(_ work: @escaping @Sendable () async -> Void) { Task { await work() } }

    /// Beetle quits: Ring is told before it does, for as long as that takes a moment.
    func leaveForGood() async {
        guard busy else { return }
        let ringid = call?.ringid ?? now?.ringid, asked = !pretending
        gen += 1
        finish("Call ended", cause: nil)
        await withTaskGroup(of: Void.self) { t in
            t.addTask { [api] in if asked, let ringid { _ = try? await api.post("/api/calls/\(ringid.enc)/leave", .object([:])) } }
            t.addTask { try? await Task.sleep(for: .seconds(2)) }
            await t.next()
            t.cancelAll()
        }
    }
}
