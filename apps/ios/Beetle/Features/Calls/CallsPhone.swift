import AVFoundation
import Intents
import SwiftUI
import UIKit

// What of a call is the iPhone's and the iPad's own: every call is also the system's (CallKit) with its
// incoming-call screen, the green pill and Recents, it can come by a push, and video goes on in picture in picture.

typealias CallSystem = CallKitCenter

/// What the calls keep here.
@MainActor
final class CallsOwn {
    var followers: [String: Task<Void, Never>] = [:]
    /// The feed was opened only to follow a ring that came while the app was not on screen.
    var feedForRing = false
    nonisolated init() {}
}

/// What a call says this phone is called.
extension Device { @MainActor static var name: String { EverywhereDevice.name } }

extension Calls {
    static let platform = "ios"
    static let settings = "Settings"
    /// Beetle is in front.
    static var front: Bool { UIApplication.shared.applicationState == .active }
    /// iOS gives a camera only to an app on screen: one answered on the lock screen gets it once Beetle is open.
    static var mayFilm: Bool { UIApplication.shared.applicationState != .background }

    static func openSystem(camera: Bool) { if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) } }

    /// Silicon Ring's own app is on this phone: a call can be handed to it.
    static var ringInstalled: Bool {
        URL(string: "com.teamofsilicons.ring://").map { UIApplication.shared.canOpenURL($0) } ?? false
    }

    /// CallKit, PushKit, and what happens around the app while a call is on.
    func prepare() {
        CallMedia.prepareAudio()
        CallMedia.microphoneChanged = { CallAudioRoute.shared.sessionReconfigured() }
        kit.install(self)
        CallStage.follow(self)
        let nc = NotificationCenter.default
        nc.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { Beetle.calls.leftScreen() }
        }
        nc.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { Beetle.calls.cameOnScreen() }
        }
        nc.addObserver(forName: AVCaptureSession.wasInterruptedNotification, object: nil, queue: .main) { n in
            let why = (n.userInfo?[AVCaptureSessionInterruptionReasonKey] as? NSNumber).flatMap { AVCaptureSession.InterruptionReason(rawValue: $0.intValue) }
            MainActor.assumeIsolated { Beetle.calls.cameraInterrupted(why) }
        }
        nc.addObserver(forName: SessionStore.changed, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated {
                if SessionStore.shared.signIns.now != nil { Beetle.calls.takesRings() }
            }
        }
    }

    /// (The call's window follows by itself: CallStage.)
    func looks() {}
    func feedCame() {}
    func pictured() { CallPiP.shared.follow(self) }
    func stopsRinging(_ ringid: String) { own.followers.removeValue(forKey: ringid)?.cancel() }
    func idle() { quietIfIdle() }

    /// A call starts to ring.
    func rings(_ r: Ringing) {
        let uuid = Calls.uuid(for: r.ringid)
        if kit.isRinging(uuid) { return }
        if UIApplication.shared.applicationState == .active, !busy, incoming == nil, card == nil {
            // In front and free: Beetle's own screen rings.
            callLog("call \(uuid) rings on Beetle's screen")
            incoming = r
            tones.startRingtone()
            Feel.ting()
        } else {
            // Behind, or on another call: the system rings (and offers "End & Accept").
            callLog("call \(uuid) rings on the system's screen")
            kit.ring(uuid, r)
            follow(r)
        }
    }

    func showWaiting() {
        guard ringsHere, UIApplication.shared.applicationState == .active, !busy, incoming == nil, card == nil else { return }
        guard let r = ringing.last(where: { !kit.isRinging(Calls.uuid(for: $0.ringid)) }) else { return }
        callLog("call \(Calls.uuid(for: r.ringid)) rings on Beetle's screen")
        incoming = r
        tones.startRingtone()
    }

    /// PushKit's token for this install reaches Beetle with the phone's registration, and only while
    /// calls ring here: without it Beetle sends this phone no call pushes.
    func publishToken() {
        let want = ringsHere ? kit.token : nil
        guard Beetle.prefs.voipToken != want else { return }
        Beetle.prefs.voipToken = want
        AppHooks.signed { Beetle.phones.of($0).checkIn(force: true) }
    }

    func cameOnScreen() {
        takesRings()
        Beetle.notifier.offerGone()
        guard busy else { return }
        CallPiP.shared.close()
        cameraReturns()
        if held {
            if card == nil { card = .notice(.answered) }
            expanded = true
        } else if now?.micOff == true {
            Task { await restoreMicrophone(asking: true) }
        }
    }

    func leftScreen() {
        // A call ringing on Beetle's own screen keeps ringing through the system once the app leaves.
        if let r = incoming {
            incoming = nil
            tones.stopRingtone()
            if case .notice(.answer) = card { card = nil }
            if case .microphone(.answer) = card { card = nil }
            kit.ring(Calls.uuid(for: r.ringid), r)
            follow(r)
        }
        if case .place = card?.ask { card = nil }
        cameraLeaves()
    }

    /// CallKit would not show a call that rings here (a Focus, a simulator): Beetle's own screen
    /// does, once Beetle is in front.
    func systemRefused(_ uuid: UUID) { showWaiting() }

    /// The system's call screen rings for `r` now (a VoIP push reported it): Beetle's own steps aside.
    func systemRings(_ r: Ringing) {
        if !ringing.contains(where: { $0.ringid == r.ringid }) { ringing.append(r) }
        if incoming?.ringid == r.ringid {
            incoming = nil
            tones.stopRingtone()
            if case .answer(let a, _) = card?.ask, a.ringid == r.ringid { card = nil }
        }
        expire(r)
        follow(r)
    }

    #if DEBUG
    /// A made-up call on the system's own screen.
    func ringsThere(_ r: Ringing) {
        systemRings(r)
        kit.ring(Calls.uuid(for: r.ringid), r)
    }
    #endif

    /// A ring the system shows is followed here until it stops: the feed says when (it is opened if
    /// the app was woken for this ring), and Ring is asked every few seconds too, because nothing
    /// else is sure to reach a phone whose app is not on screen.
    func follow(_ r: Ringing) {
        guard own.followers[r.ringid] == nil, !Calls.isPretend(r.ringid) else { return }
        if Beetle.repo.signedIn, !Beetle.foreground {
            own.feedForRing = true
            Beetle.repo.startFeed()
        }
        own.followers[r.ringid] = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(3))
                guard let self, !Task.isCancelled, self.ringing.contains(where: { $0.ringid == r.ringid }) else { return }
                do {
                    let c = RingCall(try await Api.of(r.owner ?? Accounts.shared.now).get("/api/calls/\(r.ringid.enc)")["call"])
                    if Task.isCancelled || c.ringid.isBlank { continue }
                    if c.state != "ringing" && c.state != "active" {
                        self.gone(r.ringid, reason: c.endReason ?? "cancelled")
                    } else if let inv = c.invitations.first(where: { $0.invitationId == r.invitation }), !inv.state.isBlank, inv.state != "ringing" {
                        self.gone(r.ringid, reason: inv.state)
                    }
                } catch let e as ApiError where e.status == 404 || e.status == 403 || e.status == 410 {
                    self.gone(r.ringid, reason: "cancelled")
                } catch {}
            }
        }
    }

    /// Nothing rings and no call is on, behind the screen: the feed opened for a ring is let go.
    func quietIfIdle() {
        guard own.feedForRing, ringing.isEmpty, !busy else { return }
        own.feedForRing = false
        if !Beetle.foreground { Beetle.repo.stopFeed() }
    }

    /// The system's call screen (or its "End & Accept") ended the call.
    func systemEnded(_ uuid: UUID) {
        guard let ui = now, ui.uuid == uuid, !ui.over else { return }
        callLog("the system ended call \(uuid)")
        hangUp()
    }

    /// CallKit lost everything it knew: nothing can be on.
    func systemReset() {
        callLog("CallKit was reset")
        if busy { hangUp() }
    }

    /// The system's call screen answered a call ringing there. False when there is nothing to answer.
    func systemAnswered(_ uuid: UUID) -> Bool {
        if let n = now, n.uuid == uuid, !n.over { return true }         // answered on Beetle's screen; CallKit catches up
        guard let r = ringing.first(where: { Calls.uuid(for: $0.ringid) == uuid }) else { return false }
        beginAnswer(r, viaSystem: true)
        return true
    }

    /// Declined on the system's call screen.
    func systemDeclined(_ uuid: UUID) {
        guard let r = ringing.first(where: { Calls.uuid(for: $0.ringid) == uuid }) else { return }
        decline(r)
    }

    /// Something to tell Ring that must still go out if the app is put away right after (a decline
    /// from the lock screen, a hang-up as the app leaves).
    func background(_ work: @escaping @Sendable () async -> Void) {
        var id = UIBackgroundTaskIdentifier.invalid
        id = UIApplication.shared.beginBackgroundTask(withName: "beetle.call") {
            UIApplication.shared.endBackgroundTask(id)
            id = .invalid
        }
        Task {
            await work()
            if id != .invalid { UIApplication.shared.endBackgroundTask(id) }
        }
    }

    // ---------- Recents ----------

    /// A Beetle call tapped in the Phone app's Recents: its handle is the chat's key, or who called.
    /// True when this was such a hand-off.
    @discardableResult
    func continued(_ activity: NSUserActivity) -> Bool {
        guard let intent = activity.interaction?.intent as? INStartCallIntent,
              let said = intent.contacts?.first?.personHandle?.value, !said.isBlank else { return false }
        let video = intent.callCapability == .videoCall
        // The camera button on the system's own call screen.
        if video, busy { expanded = true; setCamera(true); return true }
        // The account it was in, which the system keeps with it; one from before there could be several doesn't say.
        let named = NamedChat(said), handle = named.key
        func find(_ items: [RailItem]) -> RailItem? {
            items.first { $0.key == handle } ?? items.first { !$0.isGroup && ($0.accountId == handle || ($0.handle.map { "si:\($0)" } == handle)) }
        }
        let who = named.owner.flatMap { Beetle.store.has($0) ? $0 : nil } ?? Accounts.shared.now
        let item = find(Beetle.repos.of(who).items)
        Accounts.shared.during(who) {}
        if let item, !item.unfinished {
            place(key: item.key, title: item.name, who: item.who, group: item.isGroup, video: video)
        } else if handle.hasPrefix("si:") {
            let h = String(handle.dropFirst(3))
            place(key: "s:\(h)", title: intent.contacts?.first?.displayName ?? h, who: Who(id: handle, name: intent.contacts?.first?.displayName ?? h, kind: "silicon"), group: false, video: video)
        }
        return true
    }

    // ---------- a call sent here, from a notification ----------

    func offerNoticeGone(_ ringid: String? = nil) { if let ringid { Beetle.notifier.offerGone(ringid) } else { Beetle.notifier.offerGone() } }
    static func open(_ url: URL) { UIApplication.shared.open(url) }

    /// The notification was opened, or Beetle came to the front: what is asked of this device now.
    func askOffers() async {
        Beetle.notifier.offerGone()
        for s in Beetle.store.all {
            guard let j = try? await Api.of(s.owner).get("/api/calls") else { continue }
            j.list("offers", CallOffer.init).forEach { offerCame($0.of(s.owner), here: true) }
        }
    }

    /// "Take" on the notification. The offer may be over by then: the call can still come here while it goes on.
    func take(ringid: String, of who: Owner?) async {
        Beetle.notifier.offerGone(ringid)
        if busy, now?.ringid == ringid { expanded = true; return }
        if let o = offered, o.ringid == ringid { takeOffer(); return }
        let who = who ?? Accounts.shared.now
        let j = try? await Api.of(who).get("/api/calls")
        if let o = j?.list("offers", CallOffer.init).first(where: { $0.ringid == ringid }) { take(o.of(who)); return }
        if var c = j?.list("calls", OnCall.init).first(where: { $0.ringid == ringid && $0.state == "active" }) {
            guard card == nil, incoming == nil, !busy else { return }
            c.owner = who
            Accounts.shared.during(who) { proceed(.move(CallElsewhere(c))) }
        } else {
            Toast.show(j == nil ? "Beetle can’t be reached now." : "That call is over.")
        }
    }

    // ---------- the camera ----------

    func flipCamera() { Feel.tick(); Task { await media.flipCamera() } }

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

    /// Beetle left the screen: iOS stops the camera there, unless picture in picture shows and this device lets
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
