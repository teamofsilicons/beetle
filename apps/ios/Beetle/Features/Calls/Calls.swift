import SwiftUI
import Observation
import AVFoundation
import CryptoKit
import Intents
import UIKit

/// Where a call is, as its screen says it.
enum CallPhase: Sendable { case starting, ringing, joining, on, voicemail, over }

/// Someone else on a call of several: on it, or still being rung.
struct CallFace: Hashable, Identifiable, Sendable {
    var who: Who
    var on: Bool
    /// Who they are in the call's room.
    var media: String?
    var id: String { who.uuid ?? who.id }
}

/// The call on this phone, as its screen and the system show it.
struct CallUi: Equatable, Sendable {
    /// The call's name to CallKit.
    var uuid: UUID
    var key: String?
    var title: String
    var who: Who
    var group: Bool
    var incoming = false
    var ringid: String?
    var phase: CallPhase = .starting
    var words = "Calling…"
    var answeredAt: Date?
    var joined = false
    /// The carbon muted themself.
    var muted = false
    /// The microphone is not on the call at all: no access yet, or the recording notice still waits.
    var micOff = false
    var note: String?
    var heard: String?
    var people: [CallFace] = []
    /// It rang, or was placed, as a video call.
    var video = false
    /// A camera has somebody to be seen by: the button for it shows.
    var canVideo = false

    var over: Bool { phase == .over }
    /// Nobody hears this phone now.
    var silent: Bool { muted || micOff }
}

/// A call the carbon is on somewhere else (another phone, a computer, Silicon Ring's own app), which
/// can be moved to this phone.
struct CallElsewhere: Equatable, Sendable {
    var ringid: String
    var who: Who
    var title: String
    var group = false
    var key: String?
    /// Where it is, when Ring says ("Mac").
    var device: String?
    /// On this phone itself, from before Beetle was started again.
    var here = false
}

/// What a call waits to do until the carbon has agreed to the recording notice and the microphone.
enum CallAsk: Equatable, Sendable {
    case place(key: String, title: String, who: Who, group: Bool, video: Bool)
    /// `camera`: answered with video.
    case answer(Ringing, camera: Bool)
    /// A call on another device, moved here.
    case move(CallElsewhere)
    /// A call already on, answered from the system's call screen before this phone had agreed: it
    /// goes on with the microphone off until then.
    case answered
}

/// What stands in front of a call: the call notice, or the microphone being refused.
enum CallCard: Equatable, Sendable {
    case notice(CallAsk)
    case microphone(CallAsk)

    var ask: CallAsk {
        switch self {
        case .notice(let a), .microphone(let a): return a
        }
    }
}

/// Why a call this phone carried or rang for ended, as the system's call screen and Recents say it.
enum CallEndCause: Sendable { case remoteEnded, answeredElsewhere, declinedElsewhere, unanswered, failed }

/// Silicon Ring calls from Beetle (as the desktop's call screen makes them, web/tabhost.js): placing
/// one to a silicon, a person or a group, answering one, its audio, and ending it. Beetle passes each
/// request on to Ring; Ring says how the call goes, read every second and a half while it is on.
/// Every call is also the system's (CallKit): its incoming-call screen, the green pill, Recents.
@MainActor
@Observable
final class Calls {
    /// The call on this phone.
    private(set) var now: CallUi?
    /// Calls ringing this carbon now, newest last.
    private(set) var ringing: [Ringing] = []
    /// The call ringing on Beetle's own screen (while the app is in front; the system rings otherwise).
    private(set) var incoming: Ringing?
    /// The recording notice or the microphone, and the call that waits for it.
    private(set) var card: CallCard?
    /// The call's screen is open; else the call is a pill at the top of whatever page is open.
    var expanded = false
    /// A call the carbon is on elsewhere, offered here as "Move here" while it goes on.
    private(set) var elsewhere: CallElsewhere?
    /// Someone else on the call is speaking right now.
    private(set) var voice = false

    // (Sending it elsewhere: CallsMoves.swift. The camera: CallsCamera.swift.)
    /// Their other devices, while a call is on; the one asked to take it; and a call this phone is asked to take.
    var devices: [CallDevice] = []
    var sent: CallOffer?
    var offered: CallOffer?
    /// The carbon wants their camera on; it, while it runs; and everyone else's that is on, by who they are in the room.
    var camera = false
    var ownCamera: OwnCamera?
    var cameras: [String: CameraFeed] = [:]
    var cameraTrouble: CameraTrouble?
    /// Everyone else who is on the call, a call of two's one too.
    var faces: [CallFace] = []
    /// The chats that can be called with video.
    var videoChats: Set<String> = []
    @ObservationIgnored var askingCamera = false
    /// Silicons on the call see this phone's camera while it is on, as the newest grant for its sound says.
    private(set) var siliconsSee = false
    /// The silicons on the call, and those it still rings for: one that picks up sees at once, before this phone hears that it did.
    private(set) var silicons: [Who] = []

    /// A call is going on (ringing out, joining or on).
    var busy: Bool { now.map { !$0.over } ?? false }

    /// Whether calls coming in ring in Beetle: not when Silicon Ring's own app is here to ring, unless the carbon says so.
    var ringsHere: Bool { WhoRings.beetle(chosen: Beetle.prefs.ringHere, ringApp: Calls.ringInstalled, last: Beetle.prefs.whoRings) }
    /// The same, had the carbon chosen nothing.
    var ringsHereAnyway: Bool { WhoRings.beetle(chosen: nil, ringApp: Calls.ringInstalled, last: Beetle.prefs.whoRings) }

    /// This run of the app, told apart from the carbon's other Beetles (server/oncall.js).
    static let client = UUID().uuidString.lowercased()
    /// The carbon signed in said yes to the call notice as it reads today, on this phone.
    static var agreed: Bool { Beetle.prefs.agreedToCalls(Beetle.store.owner) }
    /// What goes with placing a call, answering one and asking for its audio. `silicon_video` is the promise that this
    /// carbon agreed to silicons seeing their camera: looked up for each request, and said nowhere else.
    static func from(_ more: KeyValuePairs<String, Any?> = [:]) -> JSON {
        JSON.of(["client": client, "name": EverywhereDevice.name, "silicon_video": agreed ? true : nil]).merging(JSON.of(more))
    }

    @ObservationIgnored let media = CallMedia()
    @ObservationIgnored private let tones = CallTones.shared
    @ObservationIgnored var kit: CallKitCenter { .shared }
    @ObservationIgnored var api: Api { Beetle.api }
    @ObservationIgnored private var started = false
    /// Each call placed or answered here is a generation; what an older one still does is dropped.
    @ObservationIgnored var gen = 0
    @ObservationIgnored private var call: RingCall?
    @ObservationIgnored private var seq = 0
    @ObservationIgnored private var me: RingAccount?
    @ObservationIgnored private var invitation: String?
    @ObservationIgnored private var rejoining = false
    @ObservationIgnored private var lost = false
    /// Somebody who can see has been on this call.
    @ObservationIgnored private var met = false
    @ObservationIgnored private var tries = 0
    @ObservationIgnored private var joinedAt = Date.distantPast
    @ObservationIgnored private var saidConnected = false
    /// The microphone stays off until the carbon agrees to the recording notice.
    @ObservationIgnored var held = false
    /// A call to a chat with people being placed (its stop route and key): hanging up before Beetle answers stops it ringing more.
    @ObservationIgnored private var placing: (stop: String, key: String)?
    @ObservationIgnored private var expiries: [String: Task<Void, Never>] = [:]
    @ObservationIgnored private var followers: [String: Task<Void, Never>] = [:]
    /// The feed was opened only to follow a ring that came while the app was not on screen.
    @ObservationIgnored private var feedForRing = false
    @ObservationIgnored var pretending = false
    /// The calls the carbon is on, wherever, as Beetle last said.
    @ObservationIgnored private var on: [OnCall] = []
    /// Not wanted here, or hung up here: not offered again.
    @ObservationIgnored var leftThere: Set<String> = []
    /// The call (by its generation) that went to another device: it goes on there, so it is never left from here.
    @ObservationIgnored private var letGo = 0
    @ObservationIgnored private var askedWho = Date.distantPast

    // ---------- starting ----------

    /// Once, as the app starts: CallKit, PushKit, and the feed's call events.
    func start() {
        guard !started else { return }
        started = true
        CallMedia.prepareAudio()
        CallMedia.microphoneChanged = { CallAudioRoute.shared.sessionReconfigured() }
        media.onLost = { [weak self] in
            guard let self else { return }
            let g = self.gen
            Task { await self.rejoin(g) }
        }
        media.onTaken = { [weak self] in
            guard let self else { return }
            let g = self.gen
            Task { await self.taken(g) }
        }
        media.onSpeakers = { [weak self] ids in
            guard let self else { return }
            let mine = self.media.localIdentity
            let heard = ids.contains { $0 != mine }
            if heard != self.voice { self.voice = heard }
        }
        media.onMicrophoneUnavailable = { [weak self] off in
            #if DEBUG
            if Calls.noMic { return }
            #endif
            self?.set { $0.micOff = off }
        }
        media.onCameras = { [weak self] on in self?.cameras = on; self?.videoChanged() }
        media.onOwnCamera = { [weak self] c in self?.ownCamera = c; self?.videoChanged() }
        media.onCameraFailed = { [weak self] why in self?.cameraFailed(why) }
        kit.install(self)
        CallStage.follow(self)
        Task { [weak self] in
            for await ev in Beetle.repo.events() { self?.onFeed(ev) }
        }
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
                if SessionStore.shared.current == nil { Beetle.calls.signedOut() } else { Task { await Beetle.calls.askWhoRings(force: true) } }
            }
        }
        Task { await askWhoRings(force: true) }
        #if DEBUG
        pretendFromLaunch()
        #endif
    }

    /// Silicon Ring's own app is on this phone (it rings for the carbon's calls itself).
    static var ringInstalled: Bool {
        URL(string: "com.teamofsilicons.ring://").map { UIApplication.shared.canOpenURL($0) } ?? false
    }

    /// Whether Silicon Ring's app, when it is here, would ring: signed in as the carbon, and not
    /// silenced. Asked as Beetle starts, after a sign-in and as it comes to the front; the last
    /// answer is kept, since a call that comes by push has to ring at once.
    func askWhoRings(force: Bool = false) async {
        guard Beetle.repo.signedIn else { return }
        if Calls.ringInstalled {
            guard force || Date().timeIntervalSince(askedWho) > 60 else { return }
            askedWho = Date()
            if let by = try? await api.get("/api/calls/rings?platform=ios&ring_app=true").so("by"), Beetle.repo.signedIn { Beetle.prefs.whoRings = by }
        } else { Beetle.prefs.whoRings = nil }
        publishToken()
        showWaiting()
    }

    /// PushKit's token for this install reaches Beetle with the phone's registration, and only while
    /// calls ring here: without it Beetle sends this phone no call pushes.
    func publishToken() {
        let want = ringsHere ? kit.token : nil
        guard Beetle.prefs.voipToken != want else { return }
        Beetle.prefs.voipToken = want
        if Beetle.repo.signedIn { Beetle.phone.checkIn(force: true) }
    }

    private func cameOnScreen() {
        publishToken()
        showWaiting()
        Beetle.notifier.offerGone()
        Task { await askWhoRings() }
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

    private func leftScreen() {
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

    private func signedOut() {
        if busy { hangUp() }
        for r in ringing { gone(r.ringid, reason: "cancelled") }
        card = nil
        on = []
        elsewhere = nil
        offered = nil
        videoChats = []
        leftThere = []
        Beetle.prefs.whoRings = nil
    }

    // ---------- calls coming in ----------

    private func onFeed(_ ev: JSON) {
        switch ev.type {
        case "calls":
            let list = ev.list("ringing", Ringing.init)
            let ids = Set(list.map(\.ringid))
            for r in ringing where !ids.contains(r.ringid) && !Calls.isPretend(r.ringid) { gone(r.ringid, reason: nil) }
            list.forEach(ringIn)
            heardOn(ev["on"])
            // What was asked of this phone while the feed was away, or is no longer.
            if ev["offers"].arrayOrNil != nil {
                let offers = ev.list("offers", CallOffer.init)
                if let o = offered, !offers.contains(where: { $0.ringid == o.ringid }) { offerGone(o.ringid, reason: nil, here: true) }
                offers.forEach { offerCame($0, here: true) }
            }
        case "call.on": heardOn(ev["on"])
        case "call.ring":
            if ev["call"].isObject { ringIn(Ringing(ev["call"])) }
        case "call.gone":
            if let id = ev.so("ringid") { gone(id, reason: ev.so("reason")) }
        case "call.moved":
            if let id = ev.so("ringid"), ev.so("client") != Calls.client, id == now?.ringid, busy { movedAway(ev["to"].isObject ? CallDevice(ev["to"]).label : ev.so("device")) }
        case "call.offer": offerCame(CallOffer(ev["offer"]), here: ev.b("here"))
        case "call.offer.gone":
            if let id = ev.so("ringid") { offerGone(id, reason: ev.so("reason"), here: ev.b("here")) }
        default: break
        }
    }

    /// A call is ringing for the carbon (from the feed, or a push that was not a VoIP one).
    func ringIn(_ r: Ringing) {
        guard !r.ringid.isBlank else { return }
        if let n = now, n.ringid == r.ringid, !n.over { return }
        let known = ringing.contains { $0.ringid == r.ringid }
        ringing.removeAll { $0.ringid == r.ringid }
        ringing.append(r)
        // A call that rings already became a video call.
        if known {
            if incoming?.ringid == r.ringid, incoming != r { incoming = r }
            kit.changed(Calls.uuid(for: r.ringid), r)
        }
        guard !known, ringsHere else { return }
        expire(r)
        let uuid = Calls.uuid(for: r.ringid)
        if kit.isRinging(uuid) { return }
        if UIApplication.shared.applicationState == .active, !busy, incoming == nil, card == nil {
            // In front and free: Beetle's own screen rings.
            callLog("call \(uuid) rings on Beetle's screen")
            incoming = r
            tones.startRingtone(overCall: false)
            Feel.ting()
        } else {
            // Behind, or on another call: the system rings (and offers "End & Accept").
            callLog("call \(uuid) rings on the system's screen")
            kit.ring(uuid, r)
            follow(r)
        }
    }

    /// CallKit would not show a call that rings here (a Focus, a simulator): Beetle's own screen
    /// does, once Beetle is in front.
    func systemRefused(_ uuid: UUID) { showWaiting() }

    // ---------- a call on another device ----------

    private func heardOn(_ list: JSON) {
        guard let list = list.arrayOrNil else { return }
        on = list.map(OnCall.init)
        // One put aside is offered again only as another call.
        leftThere.formIntersection(on.map(\.ringid))
        offer()
    }

    /// What of them can be moved here now: only while this phone is on no call itself.
    func offer() {
        let next = busy ? nil : OnCall.offered(on, client: Calls.client, left: leftThere).map(CallElsewhere.init)
        if next != elsewhere { withAnimation(.snappy) { elsewhere = next } }
    }

    /// The call here went to another of the carbon's devices. It goes on there: its audio is let go
    /// of here and nothing is told to Ring, for whom leaving it would end the carbon's part in it.
    private func movedAway(_ device: String?) {
        guard busy else { return }
        letGo = gen
        finish(device.map { "Moved to \($0)" } ?? "Moved to another device", cause: .answeredElsewhere)
    }

    /// The audio joined from somewhere else. Beetle says where, or Ring that the call is over.
    private func taken(_ g: Int) async {
        guard let c = call, alive(g) else { return }
        // (The word that says where it went may be on its way.)
        try? await Task.sleep(for: .milliseconds(700))
        guard alive(g) else { return }
        if let j = try? await api.get("/api/calls/\(c.ringid.enc)"), alive(g) {
            let got = RingCall(j["call"])
            if !got.ringid.isBlank, got.state != "active" { show(got); return }
        }
        let at = try? await api.get("/api/calls").list("calls", OnCall.init).first { $0.ringid == c.ringid }
        guard alive(g) else { return }
        // Still this phone's (its own older connection was put out): joined again.
        if let at, at.client == Calls.client { await rejoin(g) } else { movedAway(at?.device) }
    }

    /// "Move here": the call goes on with this phone's microphone and speaker, and leaves the other device.
    func moveHere() {
        guard let e = elsewhere, !busy, card == nil else { return }
        proceed(.move(e))
    }

    func leaveThere() {
        guard let e = elsewhere else { return }
        leftThere.insert(e.ringid)
        offer()
    }

    private func beginMove(_ e: CallElsewhere) {
        invitation = nil
        held = false
        var ui = CallUi(uuid: UUID(), key: e.key, title: e.title, who: e.who, group: e.group)
        ui.ringid = e.ringid
        ui.phase = .joining
        ui.words = "Moving the call here…"
        begin(ui, origin: .outgoing) { [api] in PlacedCall(try await api.post("/api/calls/\(e.ringid.enc)/media", Calls.from(["take": true]))) }
    }

    private func showWaiting() {
        guard ringsHere, UIApplication.shared.applicationState == .active, !busy, incoming == nil, card == nil else { return }
        guard let r = ringing.last(where: { !kit.isRinging(Calls.uuid(for: $0.ringid)) }) else { return }
        callLog("call \(Calls.uuid(for: r.ringid)) rings on Beetle's screen")
        incoming = r
        tones.startRingtone(overCall: false)
    }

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

    /// The ringing stopped: answered elsewhere, declined, or the caller gave up.
    func gone(_ ringid: String) { gone(ringid, reason: nil) }

    func gone(_ ringid: String, reason: String?) {
        expiries.removeValue(forKey: ringid)?.cancel()
        followers.removeValue(forKey: ringid)?.cancel()
        ringing.removeAll { $0.ringid == ringid }
        if incoming?.ringid == ringid {
            incoming = nil
            tones.stopRingtone()
        }
        if case .answer(let a, _) = card?.ask, a.ringid == ringid { card = nil }
        kit.stopRinging(Calls.uuid(for: ringid), cause: Calls.cause(reason))
        quietIfIdle()
    }

    /// Ring stops a ring after a minute and says so; it goes by itself too, in case that word is lost.
    private func expire(_ r: Ringing) {
        let left = min(r.expiresInMs.flatMap { $0 > 0 ? $0 : nil } ?? 60_000, 120_000)
        expiries[r.ringid]?.cancel()
        expiries[r.ringid] = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(left + 3_000))
            if !Task.isCancelled { self?.gone(r.ringid, reason: "missed") }
        }
    }

    /// A ring the system shows is followed here until it stops: the feed says when (it is opened if
    /// the app was woken for this ring), and Ring is asked every few seconds too, because nothing
    /// else is sure to reach a phone whose app is not on screen.
    private func follow(_ r: Ringing) {
        guard followers[r.ringid] == nil, !Calls.isPretend(r.ringid) else { return }
        if Beetle.repo.signedIn, !Beetle.foreground {
            feedForRing = true
            Beetle.repo.startFeed()
        }
        followers[r.ringid] = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(3))
                guard let self, !Task.isCancelled, self.ringing.contains(where: { $0.ringid == r.ringid }) else { return }
                do {
                    let c = RingCall(try await self.api.get("/api/calls/\(r.ringid.enc)")["call"])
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
    private func quietIfIdle() {
        guard feedForRing, ringing.isEmpty, !busy else { return }
        feedForRing = false
        if !Beetle.foreground { Beetle.repo.stopFeed() }
    }

    func decline(_ r: Ringing) { decline(ringid: r.ringid, invitation: r.invitation) }

    func decline(ringid: String, invitation: String? = nil) {
        let inv = invitation ?? ringing.first { $0.ringid == ringid }?.invitation
        gone(ringid, reason: "declined")
        guard !Calls.isPretend(ringid) else { return }
        background { [api] in _ = try? await api.post("/api/calls/\(ringid.enc)/decline", .of(["invitation": inv])) }
    }

    /// Answer, on Beetle's own incoming screen: the recording notice first if it was never agreed to, then the microphone.
    /// The camera opens only when it was answered with video.
    func answer(_ r: Ringing, camera: Bool = false) { proceed(.answer(r, camera: camera)) }

    /// Answers a call ringing here; a call on now ends, as "End & Accept" does on a phone. The system's screen
    /// has one button for it, which says nothing about a camera: that one stays off until it is pressed in Beetle.
    private func beginAnswer(_ r: Ringing, viaSystem: Bool, camera: Bool = false) {
        let inv = r.invitation ?? ringing.first { $0.ringid == r.ringid }?.invitation
        tones.stopRingtone()
        expiries.removeValue(forKey: r.ringid)?.cancel()
        followers.removeValue(forKey: r.ringid)?.cancel()
        ringing.removeAll { $0.ringid == r.ringid }
        if incoming?.ringid == r.ringid { incoming = nil }
        if busy { hangUp() }
        invitation = inv
        // Answered on the system's screen, where the notice can't be shown. Never agreed to: on, but unheard. Agreed to
        // before silicons could see: on with its sound, and no silicon sees (`from`). Beetle asks before the next call.
        held = viaSystem && !Calls.agreed && !Beetle.prefs.recordingConsent
        var ui = CallUi(uuid: Calls.uuid(for: r.ringid), key: nil, title: r.from.label, who: r.from, group: r.group)
        ui.incoming = true
        ui.video = r.video
        ui.ringid = r.ringid
        ui.phase = .joining
        ui.words = "Joining…"
        ui.micOff = held
        let pretend = Calls.isPretend(r.ringid)
        begin(ui, origin: viaSystem ? .answeredBySystem : .answeredHere(r), camera: camera) { [api] in
            if pretend { throw CallPretendSignal() }
            return PlacedCall(try await api.post("/api/calls/\(r.ringid.enc)/answer", Calls.from(["invitation": inv])))
        }
        if held { card = .notice(.answered) }
    }

    // ---------- calls placed ----------

    /// Calls the chat `key`: a silicon here (`s:`), or the people of a chat (`c:`), one or several.
    /// The first time it asks for Ring's recording notice, then for the microphone.
    func place(key: String, title: String, who: Who, group: Bool, video: Bool = false) {
        if busy {
            // One call at a time: the one that is on comes forward.
            expanded = true
            return
        }
        guard card == nil, incoming == nil else { return }
        proceed(.place(key: key, title: title, who: who, group: group, video: video))
    }

    /// The recording notice, the first time; then the microphone; then the call.
    func proceed(_ ask: CallAsk) {
        guard Calls.agreed else { card = .notice(ask); return }
        #if DEBUG
        if Calls.noMic { go(ask); return }
        #endif
        switch AVAudioApplication.shared.recordPermission {
        case .granted:
            go(ask)
        case .undetermined:
            Task {
                if await AVAudioApplication.requestRecordPermission() { go(ask) } else { card = .microphone(ask) }
            }
        default:
            Feel.warn()
            card = .microphone(ask)
        }
    }

    func go(_ ask: CallAsk) {
        switch ask {
        case .place(let key, let title, let who, let group, let video):
            guard !busy else { expanded = true; return }
            startPlacing(key: key, title: title, who: who, group: group, video: video)
        case .answer(let r, let camera):
            // It may have stopped ringing while the notice or the microphone was asked.
            guard ringing.contains(where: { $0.ringid == r.ringid }) else { return }
            beginAnswer(r, viaSystem: false, camera: camera)
        case .move(let e):
            guard !busy else { expanded = true; return }
            beginMove(e)
        case .answered:
            break
        }
    }

    /// "Agree" on the recording notice.
    func agree() {
        guard case .notice(let ask) = card else { return }
        Beetle.prefs.agreeToCalls(Beetle.store.owner)
        card = nil
        Feel.success()
        if ask == .answered {
            held = false
            media.releaseMicrophone()
            Task { await restoreMicrophone(asking: true); await startCamera() }
        } else {
            proceed(ask)
        }
    }

    /// "Not now" on the notice or the microphone: a call that waited for it is not made (one
    /// already on ends, since nobody can hear this phone on it).
    func notNow() {
        guard let c = card else { return }
        card = nil
        if case .notice(.answered) = c { end() }
    }

    /// The microphone was refused: iOS lets it be allowed only in Settings.
    func openSettings() {
        if case .microphone(let ask) = card, ask != .answered { card = nil }
        if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) }
    }

    private func startPlacing(key: String, title: String, who: Who, group: Bool, video: Bool) {
        let at = chatPath(key)
        let callKey = UUID().uuidString.lowercased()
        invitation = nil
        held = false
        let people = group && !key.hasPrefix("s:")
        var ui = CallUi(uuid: UUID(), key: key, title: title, who: who, group: group)
        ui.video = video
        // They are seen from the first ring on, as in a mirror, and can turn it off before anyone answers.
        ui.canVideo = video
        begin(ui, origin: .outgoing, camera: video) { [weak self, api] in
            let info = try await api.get("\(at)/call?silicon_video=1")
            if !info.b("available") {
                #if DEBUG
                if Beetle.repo.me?.host.dev == true { throw CallPretendSignal() }
                #endif
                let viaInterface = Beetle.repo.me?.host.viaInterface == true
                throw ApiError(status: 409, code: "ring_unavailable",
                               message: viaInterface ? "Calling needs Silicon Ring. Sign out and in again, and allow Silicon Ring when Silicon Accounts asks." : "Calling from Beetle isn’t set up here.", hint: nil)
            }
            // A group is rung one person after another while this waits (server/routes-chat.js), as on the desktop.
            if people { self?.placing = ("\(at)/call/stop", callKey) }
            defer { if self?.placing?.key == callKey { self?.placing = nil } }
            return PlacedCall(try await api.request("POST", "\(at)/call", Calls.from(["key": callKey, "video": video ? true : nil]), slow: people))
        }
    }

    func alive(_ g: Int) -> Bool { g == gen && busy }

    private enum Origin {
        case outgoing
        case answeredHere(Ringing)
        case answeredBySystem
    }

    private func begin(_ ui: CallUi, origin: Origin, camera wanted: Bool = false, ask: @escaping () async throws -> PlacedCall) {
        gen += 1
        let g = gen
        call = nil
        seq = 0
        me = nil
        rejoining = false
        lost = false
        tries = 0
        voice = false
        saidConnected = false
        pretending = false
        card = nil
        forgetExtras()
        camera = wanted
        now = ui
        if offered?.ringid == ui.ringid { offered = nil }
        offer()
        expanded = true
        callLog("call \(ui.uuid) begins (\(ui.incoming ? "answered" : "placed"))")
        switch origin {
        case .outgoing: kit.began(ui.uuid, handle: ui.key ?? ui.who.id, name: ui.title.isBlank ? ui.who.label : ui.title, video: ui.video)
        case .answeredHere(var r):
            r.video = wanted
            kit.answer(ui.uuid, ring: r)
        case .answeredBySystem: break
        }
        Task {
            let placed: PlacedCall
            do {
                placed = try await ask()
            } catch is CallPretendSignal {
                #if DEBUG
                if g == gen { await pretend(g) }
                #endif
                return
            } catch {
                if g == gen { finish(Calls.saying(error), cause: .failed) }
                return
            }
            // Hung up while Ring was asked: the call it made is left at once. (Not one that went to another device.)
            guard alive(g) else {
                let id = placed.call.ringid
                if !id.isBlank, letGo != g { _ = try? await api.post("/api/calls/\(id.enc)/leave", .object([:])) }
                return
            }
            // Moved here: as it was on the device it came from.
            if let h = placed.handoff {
                if h.muted { set { $0.muted = true }; if !kit.setMuted(ui.uuid, true) { applyMute(true) } }
                if h.camera { camera = true }
            }
            if let grant = placed.media { siliconsSee = grant.siliconVideo }
            show(placed.call)
            let missed = placed.notRung.map(\.label).filter { !$0.isBlank }
            if !missed.isEmpty { note("Couldn’t ring \(Calls.namesOf(missed)).") }
            Task {
                while alive(g) {
                    try? await Task.sleep(for: .milliseconds(1_500))
                    if alive(g) { await look(g) }
                }
            }
            Task {
                while alive(g) {
                    if now?.phase == .on { await askDevices() }
                    try? await Task.sleep(for: .seconds(now?.phase == .on ? 20 : 2))
                }
            }
            if let grant = placed.media { await join(g, grant) } else { await rejoin(g) }
        }
    }

    private func join(_ g: Int, _ grant: MediaGrant) async {
        var ok = true
        do {
            try await media.connect(grant, muted: now?.muted == true, held: held)
        } catch {
            ok = false
            callLog("could not join the call audio: \(error)")
        }
        guard alive(g) else {
            // Over while it joined (a newer call's own connect has already put this room away).
            if g == gen { await media.disconnect() }
            return
        }
        if ok {
            joinedAt = Date()
            set { $0.joined = true }
            if let call { show(call) }
            await restoreMicrophone(asking: UIApplication.shared.applicationState == .active)
            // The voice first; then the camera, if they want it.
            if alive(g) { await startCamera() }
        } else {
            await rejoin(g)
        }
    }

    /// A dropped connection is joined again with a new grant from Ring: three tries, then it says so.
    private func rejoin(_ g: Int) async {
        guard let c = call, alive(g), !rejoining else { return }
        if Date().timeIntervalSince(joinedAt) > 20 { tries = 0 }
        rejoining = true
        set { $0.joined = false }
        var ok = false
        while alive(g), !ok, tries < 3 {
            tries += 1
            note("The connection dropped. Joining again…")
            try? await Task.sleep(for: .milliseconds(800 * tries))
            if !alive(g) { break }
            let j: JSON
            do { j = try await api.post("/api/calls/\(c.ringid.enc)/media", Calls.from()) } catch let e as ApiError where e.code == "call_moved" {
                // Another device has it by now: not taken back.
                if g == gen { rejoining = false }
                if alive(g) { movedAway(e.device) }
                return
            } catch { continue }
            // Hung up, or on another call, while Ring answered: this one is not joined again.
            guard alive(g) else { break }
            guard j["media"].isObject else { continue }
            let grant = MediaGrant(j["media"])
            siliconsSee = grant.siliconVideo
            do {
                try await media.connect(grant, muted: now?.muted == true, held: held)
                ok = true
            } catch {
                callLog("could not rejoin: \(error)")
            }
        }
        // (A newer call may be joining again itself by now.)
        if g == gen { rejoining = false }
        guard alive(g) else {
            if g == gen { await media.disconnect() }
            return
        }
        if ok {
            joinedAt = Date()
            set { $0.joined = true; $0.note = nil }
            Task { await startCamera() }
        } else {
            lost = true
            note("The audio could not be joined. Hang up and call again.")
        }
        if let call { show(call) }
    }

    private func look(_ g: Int) async {
        guard let c = call, !pretending else { return }
        do {
            let j = try await api.get("/api/calls/\(c.ringid.enc)?after=\(seq)")
            guard alive(g) else { return }
            var heard: String?
            let page = j["transcript"]
            for e in page.list("items", TranscriptEntry.init) {
                seq = max(seq, e.seq)
                if e.kind == "speech", !e.text.isBlank {
                    heard = [e.actor?.name.nilIfBlank, e.text].compactMap { $0 }.joined(separator: ": ")
                }
            }
            if let next = page.io("next_after_seq") { seq = max(seq, next) }
            if let heard { set { $0.heard = heard } }
            let got = RingCall(j["call"])
            if !got.ringid.isBlank { show(got) }
        } catch let e as ApiError {
            if alive(g), e.status == 404 || e.status == 403 { finish("Call ended", cause: .remoteEnded) }
        } catch {}
    }

    private func show(_ c: RingCall) {
        call = c
        guard let ui = now, !ui.over else { return }
        let people = seat(c, ui)
        let there = others(on: c)
        if there != faces { faces = there; CallPiP.shared.follow(self) }
        if c.video == true, !ui.video { set { $0.video = true } }
        // Who is still rung, or picked up and is about to be on it.
        let called = c.invitations.filter { !["declined", "missed", "cancelled", "busy"].contains($0.state) }
        let rung = called.filter { $0.state == "ringing" }.compactMap { $0.to?.who }
        var known: Set<String> = []
        let list = (there.map(\.who) + rung).filter { $0.isSilicon && known.insert($0.uuid ?? $0.id).inserted }
        if list != silicons { silicons = list }
        // A person sees; a silicon does where the grant says so; voicemail takes sound only; a Ring without video says nothing of it.
        // Placed with video, the camera waits for the first who sees: a silicon that can't and picks up first does not end it.
        let person = c.state == "active" && there.contains { !$0.who.isSilicon }
        if person { met = true }
        let silicon = c.state == "active" && siliconsSee && there.contains(where: \.who.isSilicon)
        let awaited = !met && ["ringing", "active"].contains(c.state) && !ui.incoming && ui.video && called.contains { siliconsSee || $0.to?.who.isSilicon == false }
        videoMay(c.video != nil && (person || silicon || awaited))
        switch c.state {
        case "ringing":
            set { $0.ringid = c.ringid; $0.phase = .ringing; $0.words = "Ringing…"; $0.people = people }
        case "active":
            let at = When.parse(c.answeredAt) ?? ui.answeredAt ?? Date()
            // Nobody is told they are on the call before they can be heard on it.
            let phase: CallPhase = lost || ui.joined ? .on : .joining
            let words = lost ? "No audio" : ui.joined ? "On the call" : "Joining…"
            set { $0.ringid = c.ringid; $0.phase = phase; $0.words = words; $0.answeredAt = at; $0.people = people }
            kit.connected(ui.uuid)
            if phase == .on, !lost, !saidConnected {
                saidConnected = true
                tones.play(.connected)
                Feel.success()
            }
        case "voicemail":
            // Ring offers voicemail only on a call to one: from a group of two, that is the one it rang.
            let one = ui.group ? c.invitations.first?.to?.name : nil
            set {
                $0.ringid = c.ringid; $0.phase = .voicemail; $0.people = people
                $0.words = "\(one ?? ui.title) didn’t pick up. Leave a message after the tone, then hang up."
            }
            kit.connected(ui.uuid)
        default:
            finish(Calls.endOf(c), cause: c.answeredAt == nil && !ui.incoming ? .unanswered : .remoteEnded)
            return
        }
        ringback()
    }

    /// The caller hears it ring, once the system has handed the call its audio.
    func ringback() {
        if now?.phase == .ringing, kit.audioActive { tones.startRingback() } else { tones.stopRingback() }
    }

    private func keyOf(_ a: RingAccount?) -> String { a?.uuid ?? a?.id ?? "" }

    /// The carbon themself on `c`: by their account, else as whoever placed it or was rung here.
    private func whoIAm(_ c: RingCall, _ ui: CallUi) -> RingAccount? {
        let mine = SessionStore.shared.current?.accountId
        return ([c.createdBy] + c.invitations.map(\.to) + c.participants.map(\.account)).compactMap { $0 }.first { $0.id == mine }
            ?? (ui.incoming ? c.invitations.first { $0.invitationId == invitation }?.to : c.createdBy)
    }

    /// Everyone else who is on it now, each with who they are in its room.
    private func others(on c: RingCall) -> [CallFace] {
        guard let ui = now else { return [] }
        if me == nil { me = whoIAm(c, ui) }
        var seen: Set<String> = [keyOf(me)]
        return c.participants.filter { $0.state == "joined" && !keyOf($0.account).isEmpty && seen.insert(keyOf($0.account)).inserted }
            .map { CallFace(who: $0.account.who, on: true, media: $0.media) }
    }

    /// Their camera, when it is on. (A room's identity starts "carbon:<uuid>:": an older Ring says no more.)
    func feed(of f: CallFace) -> CameraFeed? {
        if let m = f.media { return cameras[m] }
        guard let u = f.who.uuid else { return nil }
        return cameras.first { $0.key.split(separator: ":").contains(Substring(u)) }?.value
    }

    /// Who else is on a call of several: joined, or still rung, in the order they were rung.
    private func seat(_ c: RingCall, _ ui: CallUi) -> [CallFace] {
        guard c.invitations.count >= 2 else { return [] }
        if me == nil { me = whoIAm(c, ui) }
        var seen: Set<String> = []
        var out: [CallFace] = []
        for a in [c.createdBy] + c.invitations.map(\.to) {
            let k = keyOf(a)
            guard let a, !k.isEmpty, k != keyOf(me), !seen.contains(k) else { continue }
            let on = c.participants.contains { $0.state == "joined" && keyOf($0.account) == k }
            let rung = c.invitations.contains { $0.state == "ringing" && keyOf($0.to) == k }
            if on || rung {
                seen.insert(k)
                out.append(CallFace(who: a.who, on: on))
            }
        }
        return out
    }

    // ---------- on the call ----------

    func setMuted(_ on: Bool) {
        guard let ui = now, !ui.over else { return }
        callLog("mute \(on) asked (microphone off: \(ui.micOff))")
        Feel.tap()
        if !on, ui.micOff {
            // Nothing to unmute yet: what keeps the microphone off is asked for instead.
            if held { card = .notice(.answered) } else { Task { await restoreMicrophone(asking: true) } }
            return
        }
        set { $0.muted = on }
        if !kit.setMuted(ui.uuid, on) { applyMute(on) }
    }

    /// The mute itself: from the button here, or the system's call screen.
    func applyMute(_ on: Bool) {
        set { $0.muted = on }
        Task { await media.setMuted(on) }
    }

    /// Publishes a microphone that had no access when the call was joined (answered from the lock
    /// screen, say): asks for access if that was never decided, and says so if it was refused.
    private func restoreMicrophone(asking: Bool) async {
        guard busy, !held else { return }
        #if DEBUG
        if Calls.noMic { return }
        #endif
        switch AVAudioApplication.shared.recordPermission {
        case .granted:
            await media.retryMicrophone()
        case .undetermined:
            guard asking else { return }
            if await AVAudioApplication.requestRecordPermission() { await media.retryMicrophone() } else if busy { card = .microphone(.answered) }
        default:
            if asking, now?.micOff == true { card = .microphone(.answered) }
        }
    }

    /// Hangs up while it is on; once it is over, puts it away.
    func end() {
        guard let ui = now else { return }
        if ui.over { now = nil; return }
        Feel.tap()
        hangUp()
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

    func hangUp() {
        guard let ui = now, !ui.over else { return }
        let ringid = call?.ringid ?? ui.ringid
        let wasPretend = pretending
        if let ringid { leftThere.insert(ringid) }
        finish("Call ended", cause: nil)
        if wasPretend { return }
        if let ringid, !Calls.isPretend(ringid) {
            background { [api] in _ = try? await api.post("/api/calls/\(ringid.enc)/leave", .object([:])) }
        } else if let p = placing {
            // Still being placed: nobody more is rung (the call it makes is then left, see begin()).
            placing = nil
            background { [api] in _ = try? await api.post(p.stop, .of(["key": p.key])) }
        }
    }

    /// The call is over: `cause` says why for the system's screen and Recents (nil: hung up here).
    private func finish(_ text: String, cause: CallEndCause?) {
        guard var ui = now, !ui.over else { return }
        callLog("call \(ui.uuid) over: \(text) (\(cause.map { "\($0)" } ?? "hung up here"))")
        tones.stopRingback()
        let wasOn = ui.joined
        Task { await media.disconnect() }
        if wasOn { tones.play(.ended) }
        if cause == .answeredElsewhere { Feel.tick() } else if cause != nil { Feel.warn() }
        ui.phase = .over
        ui.words = text
        ui.note = nil
        ui.joined = false
        now = ui
        voice = false
        held = false
        pretending = false
        forgetExtras()
        if case .answered = card?.ask { card = nil }
        kit.ended(ui.uuid, cause: cause)
        let uuid = ui.uuid
        Task {
            try? await Task.sleep(for: .seconds(cause == nil ? 1.4 : 3))
            if let n = now, n.uuid == uuid, n.over { now = nil }
            offer()
            quietIfIdle()
        }
    }

    private func note(_ text: String?) { set { $0.note = text } }

    /// A line on the call's screen that goes by itself.
    func say(_ text: String?) {
        guard let text else { return }
        note(text)
        Task {
            try? await Task.sleep(for: .seconds(5))
            if now?.note == text { note(nil) }
        }
    }

    /// What goes with one call and no other: its camera, who was asked to take it.
    private func forgetExtras() {
        met = false
        siliconsSee = false
        silicons = []
        camera = false
        ownCamera = nil
        cameras = [:]
        cameraTrouble = nil
        faces = []
        sent = nil
        devices = []
        CallPiP.shared.follow(self)
    }

    func set(_ change: (inout CallUi) -> Void) {
        guard var ui = now, !ui.over else { return }
        change(&ui)
        if ui != now { now = ui }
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
              let handle = intent.contacts?.first?.personHandle?.value, !handle.isBlank else { return false }
        let video = intent.callCapability == .videoCall
        // The camera button on the system's own call screen.
        if video, busy { expanded = true; setCamera(true); return true }
        let items = Beetle.repo.items
        let item = items.first { $0.key == handle }
            ?? items.first { !$0.isGroup && ($0.accountId == handle || ($0.handle.map { "si:\($0)" } == handle)) }
        if let item, !item.unfinished {
            place(key: item.key, title: item.name, who: item.who, group: item.isGroup, video: video)
        } else if handle.hasPrefix("si:") {
            let h = String(handle.dropFirst(3))
            place(key: "s:\(h)", title: intent.contacts?.first?.displayName ?? h, who: Who(id: handle, name: intent.contacts?.first?.displayName ?? h, kind: "silicon"), group: false, video: video)
        }
        return true
    }

    // ---------- words ----------

    private static let ended = [
        "completed": "Call ended", "cancelled": "Call cancelled", "declined": "Declined", "missed": "No answer",
        "busy": "Busy", "failed": "The call failed", "server_restart": "The call was cut off",
    ]

    /// Nobody picking up a call of several ends it as its last ring did: for several people, no one picked up.
    static func endOf(_ c: RingCall) -> String {
        if c.invitations.count > 1, c.answeredAt == nil, ["declined", "missed", "busy"].contains(c.endReason ?? "") { return "No one picked up" }
        return ended[c.endReason ?? ""] ?? "Call ended"
    }

    /// Names as a sentence lists them: "Bo", "Bo and Cy", "Bo, Cy and Dee", "Bo, Cy and 3 others".
    static func namesOf(_ names: [String]) -> String {
        switch names.count {
        case 0, 1: return names.joined()
        case 2, 3: return names.dropLast().joined(separator: ", ") + " and " + names[names.count - 1]
        default: return names.prefix(2).joined(separator: ", ") + " and \(names.count - 2) others"
        }
    }

    /// What an incoming call's screen says under the caller's name.
    static func wordsFor(_ r: Ringing) -> String {
        let others = r.others.map { o in o.id.hasPrefix("c:") ? (o.label.split(whereSeparator: \.isWhitespace).first.map(String.init) ?? o.label) : o.label }
        if !r.group { return r.from.isSilicon ? "Silicon calling…" : r.video ? "Video call" : "Calling…" }
        let kind = r.video ? "Group video call" : "Group call"
        return others.isEmpty ? kind : "\(kind) with \(namesOf(others))"
    }

    static func saying(_ error: Error) -> String {
        guard let e = error as? ApiError else { return error.saying }
        if e.code == "invitation_not_ringing" || e.code == "call_ended" { return "The call ended" }
        if e.code == "invitation_expired" || e.status == 410 { return "Missed call" }
        return e.saying
    }

    /// Why a ring stopped, for the system's call screen (and so for Recents: only a call nobody
    /// answered anywhere is a missed one).
    static func cause(_ reason: String?) -> CallEndCause {
        switch reason ?? "" {
        case "accepted_elsewhere", "accepted", "answered", "joined", "active": return .answeredElsewhere
        case "declined", "silenced", "busy": return .declinedElsewhere
        case "failed", "server_restart": return .failed
        case "missed", "expired", "cancelled", "completed": return .unanswered
        default: return .remoteEnded
        }
    }

    /// CallKit's name for a call: the same for a ring however it reached this phone (the feed, a
    /// push), so the system never shows one call twice.
    static func uuid(for ringid: String) -> UUID {
        if let u = UUID(uuidString: ringid) { return u }
        var b = Array(SHA256.hash(data: Data("beetle-call:\(ringid)".utf8)).prefix(16))
        b[6] = (b[6] & 0x0f) | 0x50
        b[8] = (b[8] & 0x3f) | 0x80
        return UUID(uuid: (b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]))
    }

    static func isPretend(_ ringid: String) -> Bool { ringid.hasPrefix("pretend-") }

    // ---------- pretend calls (development only) ----------

    #if DEBUG
    /// A development Beetle has no Silicon Ring: a call there plays itself out with nobody on it, so
    /// every state of the call screen can be looked at. Also from launch arguments:
    /// `-beetle_fake_ring app|group|system` (a call comes in a moment after launch) and
    /// `-beetle_call_consent 0|old|1` (the call notice not yet agreed to, before silicons could see, or as it is now). A pretend call shows one of
    /// the cards that come up during a call with `-beetle_call_card notice|microphone`. `-beetle_no_mic 1`: calls
    /// neither ask for nor use this device's microphone, and nobody hears it (a simulator's is the Mac's own).
    static var noMic = UserDefaults.standard.bool(forKey: "beetle_no_mic")

    private func pretendFromLaunch() {
        let d = UserDefaults.standard
        guard let kind = d.string(forKey: "beetle_fake_ring") else { return }
        Task {
            while UIApplication.shared.applicationState != .active { try? await Task.sleep(for: .milliseconds(300)) }
            try? await Task.sleep(for: .seconds(2))
            let group = kind == "group"
            let r = Ringing(.of([
                "ringid": "pretend-\(UUID().uuidString.lowercased())", "invitation": "pretend", "expires_in_ms": 45_000,
                "from": JSON.of(["id": "si:scout", "kind": "silicon", "name": "Scout", "uuid": "08e2060e-a138-457c-8d2d-a864a75eb9ac"]),
                "group": group,
                "others": group ? JSON.array([.of(["id": "c:maya", "name": "Maya Okafor"]), .of(["id": "c:jun", "name": "Jun Park"])]) : JSON.array([]),
            ]))
            if kind == "system" {
                systemRings(r)
                kit.ring(Calls.uuid(for: r.ringid), r)
            } else {
                ringIn(r)
            }
        }
    }

    private func pretend(_ g: Int) async {
        pretending = true
        func wait(_ s: Double) async -> Bool {
            try? await Task.sleep(for: .seconds(s))
            return alive(g)
        }
        guard let ui = now else { return }
        let group = ui.group
        let faces = [
            CallFace(who: Who(id: "c:maya", name: "Maya Okafor", uuid: "5f0e2a52-1111-4c1b-9a51-0d4a3a7c0001"), on: false),
            CallFace(who: Who(id: "si:scout", name: "Scout", kind: "silicon", uuid: "08e2060e-a138-457c-8d2d-a864a75eb9ac"), on: false),
            CallFace(who: Who(id: "c:jun", name: "Jun Park", uuid: "5f0e2a52-2222-4c1b-9a51-0d4a3a7c0002"), on: false),
        ]
        if !ui.incoming {
            set { $0.ringid = "pretend-out"; $0.phase = .ringing; $0.words = "Ringing…"; if group { $0.people = faces } }
            ringback()
            guard await wait(3.2) else { return }
        }
        tones.stopRingback()
        set { $0.phase = .joining; $0.words = "Joining…"; $0.answeredAt = Date() }
        kit.connected(ui.uuid)
        guard await wait(1.2) else { return }
        set {
            $0.joined = true; $0.phase = .on; $0.words = "On the call"
            if group { $0.people = faces.enumerated().map { CallFace(who: $1.who, on: $0 != 2) } }
        }
        tones.play(.connected)
        Feel.success()
        switch UserDefaults.standard.string(forKey: "beetle_call_card") {
        case "notice": card = .notice(.answered)
        case "microphone": card = .microphone(.answered)
        default: break
        }
        let name = ui.who.label.split(separator: " ").first.map(String.init) ?? "Scout"
        let lines = [
            "\(name): Hi! I can hear you.",
            "You: Good. What’s on for today?",
            "\(name): Two things: the build finished, and Maya asked about Friday.",
            "\(name): Want me to go through the build first?",
        ]
        var i = 0
        while await wait(2.6) {
            voice = i % 2 == 0
            let line = lines[i % lines.count]
            set { $0.heard = line }
            i += 1
        }
    }
    #endif
}

/// Thrown where a real call would be asked of Ring, to play a pretend one instead (development only).
struct CallPretendSignal: Error {}
