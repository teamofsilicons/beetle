import AVFoundation
import CryptoKit
import Observation
import SwiftUI

// What each app adds (CallsPhone.swift, CallsMac.swift): what of a call is the system's (`kit`), where a call that
// rings is shown (`rings`, `showWaiting`), and what follows from a call that starts, ends or is seen (`looks`, `idle`, `pictured`).

/// Where a call is, as its screen says it.
enum CallPhase: Sendable { case starting, ringing, joining, on, voicemail, over }

/// The call on this device, as its screen and the system show it.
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
    var people: [CallFace] = []
    /// It rang, or was placed, as a video call.
    var video = false
    /// A camera has somebody to be seen by: the button for it shows.
    var canVideo = false

    var over: Bool { phase == .over }
    /// Nobody hears this device now.
    var silent: Bool { muted || micOff }

    mutating func sit(_ s: (people: [CallFace], name: CallTitle?)) {
        people = s.people
        if let n = s.name { who = n.who; title = n.title; group = n.group }
    }
}

/// A call the carbon is on somewhere else (another phone, a computer, Silicon Ring's own app), which
/// can be moved to this device.
struct CallElsewhere: Equatable, Sendable {
    var ringid: String
    var who: Who
    var title: String
    var group = false
    var key: String?
    /// Where it is, when Ring says ("Mac").
    var device: String?
    /// On this device itself, from before Beetle was started again.
    var here = false
    var owner: Owner?
}

/// What a call waits to do until the carbon has agreed to the recording notice and the microphone.
enum CallAsk: Equatable, Sendable {
    case place(key: String, title: String, who: Who, group: Bool, video: Bool)
    /// `camera`: answered with video.
    case answer(Ringing, camera: Bool)
    /// A call on another device, moved here.
    case move(CallElsewhere)
    /// One that goes on in a group without them (`key`, its chat).
    case join(GroupCall, title: String, who: Who, video: Bool)
    /// A call already on, answered from the system's call screen before this device had agreed: it
    /// goes on with the microphone off until then.
    case answered

    /// The account it is in, where that isn't simply the one in use.
    var owner: Owner? {
        switch self {
        case .answer(let r, _): return r.owner
        case .move(let e): return e.owner
        default: return nil
        }
    }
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

/// Why a call this device carried or rang for ended, as the system's call screen and Recents say it.
enum CallEndCause: Sendable { case remoteEnded, answeredElsewhere, declinedElsewhere, unanswered, failed }

/// Silicon Ring calls from Beetle (as the desktop's call screen makes them, web/tabhost.js): placing
/// one to a silicon, a person or a group, answering one, its audio, and ending it. Beetle passes each
/// request on to Ring; Ring says how the call goes, read every second and a half while it is on.
/// Every call is also the system's (CallKit): its incoming-call screen, the green pill, Recents.
@MainActor
@Observable
final class Calls {
    /// The call on this device.
    private(set) var now: CallUi? { didSet { if now == nil { whose = nil }; if now?.phase != oldValue?.phase { looks() } } }
    /// The account it is in, for as long as it is on: another one may be used meanwhile.
    private(set) var whose: Owner?
    /// Calls ringing this carbon now, newest last.
    var ringing: [Ringing] = []
    /// The call ringing on Beetle's own screen (while the app is in front; the system rings otherwise).
    var incoming: Ringing? { didSet { if incoming != oldValue { looks() } } }
    /// The recording notice or the microphone, and the call that waits for it.
    var card: CallCard? { didSet { if card != nil { adding = false }; if card != oldValue { looks() } } }
    /// The call's screen is open; else the call is a pill at the top of whatever page is open.
    var expanded = false { didSet { if !expanded { adding = false }; if expanded != oldValue || expanded { looks() } } }
    /// A call the carbon is on elsewhere, offered here as "Move here" while it goes on.
    private(set) var elsewhere: CallElsewhere?
    /// Someone else on the call is speaking right now.
    private(set) var voice = false

    // (Sending it elsewhere: CallsMoves.swift. The camera: CallsCamera.swift. Adding people, taking them off and joining
    // one of a group: CallsAdding.swift. Showing this device's screen: CallsScreen.swift.)
    /// Their other devices, while a call is on; the one asked to take it; and a call this device is asked to take.
    var devices: [CallDevice] = []
    var sent: CallOffer?
    var offered: CallOffer? { didSet { if offered != oldValue { looks() } } }
    /// The carbon wants their camera on; it, while it runs; and everyone else's that is on, by who they are in the room.
    var camera = false
    var ownCamera: OwnCamera?
    var cameras: [String: CameraFeed] = [:]
    var cameraTrouble: CameraTrouble?
    /// This device's screen is shown to the others, or is about to be, in place of the camera.
    var sharing = false
    /// The calls that go on in the carbon's groups without them.
    var open: [GroupCall] = []
    /// Everyone else who is on the call, a call of two's one too.
    var faces: [CallFace] = []
    /// The chats that can be called with video.
    var videoChats: Set<String> = []
    @ObservationIgnored var askingCamera = false
    /// Silicons on the call see this device's camera while it is on, as the newest grant for its sound says.
    private(set) var siliconsSee = false
    /// The silicons on the call, and those it still rings for: one that picks up sees at once, before this device hears that it did.
    private(set) var silicons: [Who] = []

    /// The list of people to add is open; and who can't be picked there, being on the call or rung already.
    var adding = false { didSet { if adding != oldValue { looks() } } }
    private(set) var there: Set<String> = []
    /// Those Beetle was asked to ring and has not answered about; those rung from here, by invitation, until their ring is
    /// over; and how often Beetle has answered: what was read of the call before that is older.
    @ObservationIgnored var asking: [Who] = []
    @ObservationIgnored var added: [String: Who] = [:]
    @ObservationIgnored var answers = 0
    /// What the call went by as it began, unless it is a chat's own.
    @ObservationIgnored private var began: CallTitle?

    /// A call is going on (ringing out, joining or on).
    var busy: Bool { now.map { !$0.over } ?? false }

    /// Whether calls coming in ring in Beetle on this device: they do, unless the carbon turned that off here.
    var ringsHere: Bool { WhoRings.beetle(chosen: Beetle.prefs.ringHere) }

    /// This run of the app, told apart from the carbon's other Beetles (server/oncall.js).
    static let client = UUID().uuidString.lowercased()
    /// The carbon signed in said yes to the call notice as it reads today, on this device.
    static var agreed: Bool { agreed(Beetle.calls.whose) }
    static func agreed(_ who: Owner?) -> Bool { Beetle.prefs.agreedToCalls(who ?? Beetle.store.owner) }
    /// Placing a call, answering one and asking for its audio. Made for each request: what they agreed to is read then.
    static var ways: CallWays { CallWays(client: client, name: Device.name, agreed: agreed) }

    @ObservationIgnored let media = CallMedia()
    @ObservationIgnored let tones = CallTones.shared
    @ObservationIgnored var kit: CallSystem { .shared }
    /// What the app itself keeps of calls.
    @ObservationIgnored let own = CallsOwn()
    @ObservationIgnored var api: Api { Api.of(whose ?? Beetle.store.owner) }
    /// The chats and people of the account the call is in.
    var repo: Repo { whose.map(Beetle.repos.of) ?? Beetle.repo }
    @ObservationIgnored private var started = false
    /// Each call placed or answered here is a generation; what an older one still does is dropped.
    @ObservationIgnored var gen = 0
    @ObservationIgnored private(set) var call: RingCall?
    @ObservationIgnored private(set) var me: RingAccount?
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
    @ObservationIgnored var pretending = false
    /// The calls the carbon is on, wherever, as Beetle last said.
    @ObservationIgnored private var on: [OnCall] { onOf.values.flatMap { $0 } }
    @ObservationIgnored private var onOf: [Owner?: [OnCall]] = [:]
    /// Not wanted here, or hung up here: not offered again.
    @ObservationIgnored var leftThere: Set<String> = []
    /// The call (by its generation) that went to another device: it goes on there, so it is never left from here.
    @ObservationIgnored private var letGo = 0

    // ---------- starting ----------

    /// Once, as the app starts: what of it is the system's (`prepare`), and the feed's call events.
    func start() {
        guard !started else { return }
        started = true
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
        listenToSharing()
        prepare()
        Task { [weak self] in
            for await ev in Accounts.shared.events() { self?.onFeed(ev) }
        }
        takesRings()
        #if DEBUG
        pretendFromLaunch()
        #endif
    }

    /// Beetle knows that this device takes calls, and one that rings already rings here too. As the app starts, after a
    /// sign-in and as it comes to the front.
    func takesRings() {
        guard Beetle.repo.signedIn else { return }
        publishToken()
        showWaiting()
    }

    /// An account is signed in no more: nothing of it rings and nothing is on.
    func signedOut(_ who: Owner) {
        if busy, (whose ?? who) == who { hangUp() }
        for r in ringing where (r.owner ?? who) == who { gone(r.ringid, reason: "cancelled") }
        if let c = card, (c.ask.owner ?? who) == who { card = nil }
        onOf[who] = nil
        if offered?.owner == who { offered = nil }
        offer()
        switched()
    }

    /// Another account shows: what is known of its chats comes with its feed.
    func switched() {
        open = []
        videoChats = []
    }

    // ---------- calls coming in ----------

    private func onFeed(_ ev: JSON) {
        // Calls ring in every account here.
        let other = ev.so("for").flatMap { SessionStore.shared.named($0) }, who = other ?? Accounts.shared.now
        switch ev.type {
        case "calls":
            let list = ev.list("ringing", Ringing.init).map { $0.of(who) }
            let ids = Set(list.map(\.ringid))
            for r in ringing where r.owner == who && !ids.contains(r.ringid) && !Calls.isPretend(r.ringid) { gone(r.ringid, reason: nil) }
            list.forEach(ringIn)
            heardOn(ev["on"], who)
            if other == nil || other == Accounts.shared.now { heardOpen(ev["open"]) }
            // What was asked of this device while the feed was away, or is no longer.
            if ev["offers"].arrayOrNil != nil {
                let offers = ev.list("offers", CallOffer.init).map { $0.of(who) }
                if let o = offered, o.owner == who, !offers.contains(where: { $0.ringid == o.ringid }) { offerGone(o.ringid, reason: nil, here: true) }
                offers.forEach { offerCame($0, here: true) }
            }
            feedCame()
        case "call.on": heardOn(ev["on"], who)
        case "call.open": heardOpen(ev["open"])
        case "call.ring":
            if ev["call"].isObject { ringIn(Ringing(ev["call"]).of(who)) }
        case "call.gone":
            if let id = ev.so("ringid") { gone(id, reason: ev.so("reason")) }
        case "call.moved":
            if let id = ev.so("ringid"), ev.so("client") != Calls.client, id == now?.ringid, busy { movedAway(ev["to"].isObject ? CallDevice(ev["to"]).label : ev.so("device")) }
        case "call.offer": offerCame(CallOffer(ev["offer"]).of(who), here: ev.b("here"))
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
        rings(r)
    }

    // ---------- a call on another device ----------

    private func heardOn(_ list: JSON, _ who: Owner?) {
        guard let list = list.arrayOrNil else { return }
        onOf[who] = list.map { var c = OnCall($0); c.owner = who; return c }
        // One put aside is offered again only as another call.
        leftThere.formIntersection(on.map(\.ringid))
        offer()
    }

    /// What of them can be moved here now: only while this device is on no call itself.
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
            if !got.ringid.isBlank, got.state != "active" || got.wasRemoved(me: me?.key ?? "") { show(got); return }
        }
        let at = try? await api.get("/api/calls").list("calls", OnCall.init).first { $0.ringid == c.ringid }
        guard alive(g) else { return }
        // Still this device's (its own older connection was put out): joined again.
        if let at, at.client == Calls.client { await rejoin(g) } else { movedAway(at?.device) }
    }

    /// "Move here": the call goes on with this device's microphone and speaker, and leaves the other device.
    func moveHere() {
        guard let e = elsewhere, !busy, card == nil else { return }
        Accounts.shared.during(e.owner) { proceed(.move(e)) }
    }

    func leaveThere() {
        guard let e = elsewhere else { return }
        leftThere.insert(e.ringid)
        offer()
    }

    private func beginMove(_ e: CallElsewhere) {
        whose = e.owner ?? Beetle.store.owner
        invitation = nil
        held = false
        var ui = CallUi(uuid: UUID(), key: e.key, title: e.title, who: e.who, group: e.group)
        ui.ringid = e.ringid
        ui.phase = .joining
        ui.words = "Moving the call here…"
        let pretend = Calls.isPretend(e.ringid)
        begin(ui, origin: .outgoing) { [api] in
            if pretend { throw CallPretendSignal() }
            let ask = Calls.ways.media(e.ringid, take: true)
            return PlacedCall(try await api.post(ask.path, ask.body))
        }
    }

    /// A group's call that goes on without them: they come onto it as they are, and nobody is rung.
    private func beginJoin(_ c: GroupCall, title: String, who: Who, video: Bool) {
        whose = Beetle.store.owner
        invitation = nil
        held = false
        var ui = CallUi(uuid: UUID(), key: c.key, title: title, who: who, group: true)
        ui.ringid = c.ringid
        ui.phase = .joining
        ui.words = "Joining…"
        begin(ui, origin: .outgoing, camera: video) { [api] in
            let ask = Calls.ways.join(c.ringid)
            return PlacedCall(try await api.post(ask.path, ask.body))
        }
    }

    /// The ringing stopped: answered elsewhere, declined, or the caller gave up.
    func gone(_ ringid: String) { gone(ringid, reason: nil) }

    func gone(_ ringid: String, reason: String?) {
        expiries.removeValue(forKey: ringid)?.cancel()
        stopsRinging(ringid)
        ringing.removeAll { $0.ringid == ringid }
        if incoming?.ringid == ringid {
            incoming = nil
            tones.stopRingtone()
        }
        if case .answer(let a, _) = card?.ask, a.ringid == ringid { card = nil }
        kit.stopRinging(Calls.uuid(for: ringid), cause: Calls.cause(reason))
        idle()
    }

    /// Ring stops a ring after a minute and says so; it goes by itself too, in case that word is lost.
    func expire(_ r: Ringing) {
        let left = min(r.expiresInMs.flatMap { $0 > 0 ? $0 : nil } ?? 60_000, 120_000)
        expiries[r.ringid]?.cancel()
        expiries[r.ringid] = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(left + 3_000))
            if !Task.isCancelled { self?.gone(r.ringid, reason: "missed") }
        }
    }

    func decline(_ r: Ringing) { Counted.control("call.decline"); decline(ringid: r.ringid, invitation: r.invitation, of: r.owner) }

    func decline(ringid: String, invitation: String? = nil, of owner: Owner? = nil) {
        let r = ringing.first { $0.ringid == ringid }, inv = invitation ?? r?.invitation, api = Api.of(r?.owner ?? owner ?? Beetle.store.owner)
        gone(ringid, reason: "declined")
        guard !Calls.isPretend(ringid) else { return }
        background { [api] in _ = try? await api.post("/api/calls/\(ringid.enc)/decline", .of(["invitation": inv])) }
    }

    /// Answer, on Beetle's own incoming screen: the recording notice first if it was never agreed to, then the microphone.
    /// The camera opens only when it was answered with video.
    func answer(_ r: Ringing, camera: Bool = false) { Counted.control(camera ? "call.answer_video" : "call.answer"); Accounts.shared.during(r.owner) { proceed(.answer(r, camera: camera)) } }

    /// Answers a call ringing here; a call on now ends, as "End & Accept" does on a phone. The system's screen
    /// has one button for it, which says nothing about a camera: that one stays off until it is pressed in Beetle.
    func beginAnswer(_ r: Ringing, viaSystem: Bool, camera: Bool = false) {
        let inv = r.invitation ?? ringing.first { $0.ringid == r.ringid }?.invitation
        tones.stopRingtone()
        expiries.removeValue(forKey: r.ringid)?.cancel()
        stopsRinging(r.ringid)
        ringing.removeAll { $0.ringid == r.ringid }
        if incoming?.ringid == r.ringid { incoming = nil }
        if busy { hangUp() }
        // The account it rings for shows from now on: its chats are beside the call.
        Accounts.shared.during(r.owner) {}
        whose = r.owner ?? Beetle.store.owner
        invitation = inv
        // Answered on the system's screen, where the notice can't be shown. Never agreed to: on, but unheard. Agreed to
        // before silicons could see: on with its sound, and no silicon sees (`from`). Beetle asks before the next call.
        held = viaSystem && !Calls.agreed && !Beetle.prefs.agreedToOlderNotice(whose)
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
            let ask = Calls.ways.answer(r.ringid, invitation: inv)
            return PlacedCall(try await api.post(ask.path, ask.body))
        }
        if held { card = .notice(.answered) }
    }

    // ---------- calls placed ----------

    /// Calls the chat `key`: a silicon here (`s:`), or the people of a chat (`c:`), one or several.
    /// The first time it asks for Ring's recording notice, then for the microphone.
    func place(key: String, title: String, who: Who, group: Bool, video: Bool = false) {
        Counted.control(video ? "chat.video" : "chat.call")
        if busy {
            // One call at a time: the one that is on comes forward.
            expanded = true
            return
        }
        guard card == nil, incoming == nil else { return }
        // One goes on in this group already: they come onto that one, and nobody is rung again.
        if let c = going(key) { proceed(.join(c, title: title, who: who, video: video)); return }
        proceed(.place(key: key, title: title, who: who, group: group, video: video))
    }

    /// The recording notice, the first time; then the microphone; then the call.
    func proceed(_ ask: CallAsk) {
        guard Calls.agreed(ask.owner) else { card = .notice(ask); return }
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
        case .join(let c, let title, let who, let video):
            guard !busy else { expanded = true; return }
            beginJoin(c, title: title, who: who, video: video)
        case .answered:
            break
        }
    }

    /// "Agree" on the recording notice.
    func agree() {
        guard case .notice(let ask) = card else { return }
        Beetle.prefs.agreeToCalls(ask.owner ?? (ask == .answered ? whose : nil) ?? Beetle.store.owner)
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
    /// already on ends, since nobody can hear this device on it).
    func notNow() {
        guard let c = card else { return }
        card = nil
        if case .notice(.answered) = c { end() }
    }

    /// The microphone or the camera was refused: it can be allowed only in the system's settings.
    func openSettings(camera: Bool = false) {
        if case .microphone(let ask) = card, ask != .answered { card = nil }
        Calls.openSystem(camera: camera)
    }

    private func startPlacing(key: String, title: String, who: Who, group: Bool, video: Bool) {
        whose = Beetle.store.owner
        let at = chatPath(key)
        let callKey = UUID().uuidString.lowercased()
        invitation = nil
        held = false
        let people = group && !key.hasPrefix("s:")
        var ui = CallUi(uuid: UUID(), key: key, title: title, who: who, group: group)
        ui.video = video
        // They are seen from the first ring on, as in a mirror, and can turn it off before anyone answers.
        ui.canVideo = video
        begin(ui, origin: .outgoing, camera: video) { [weak self, api, repo] in
            let there = CallChoice(try await api.get(CallChoice.path(at)))
            if !there.available {
                #if DEBUG
                if repo.me?.host.dev == true { throw CallPretendSignal() }
                #endif
                let viaInterface = repo.me?.host.viaInterface == true
                throw ApiError(status: 409, code: "ring_unavailable",
                               message: viaInterface ? "Calling needs Silicon Ring. Sign out and in again, and allow Silicon Ring when Silicon Accounts asks." : "Calling from Beetle isn’t set up here.", hint: nil)
            }
            // A group is rung one person after another while this waits (server/routes-chat.js), as on the desktop.
            if people { self?.placing = ("\(at)/call/stop", callKey) }
            defer { if self?.placing?.key == callKey { self?.placing = nil } }
            let ask = Calls.ways.place(at, key: callKey, video: video)
            return PlacedCall(try await api.request("POST", ask.path, ask.body, slow: people))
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
        began = ui.group && ui.key != nil ? nil : CallTitle(who: ui.who, title: ui.title, group: ui.group)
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
        Task { [api] in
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
            await restoreMicrophone(asking: Calls.front)
            // The voice first; then the camera or the screen, if they want it.
            if alive(g) { await startCamera() }
            if alive(g) { await sendScreen() }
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
            do {
                // Hung up, or on another call, while Ring answered: this one is not joined again.
                let ask = Calls.ways.media(c.ringid)
                j = try await CallTurn.asked(while: { alive(g) }) { try await api.post(ask.path, ask.body) }
            } catch let e as ApiError where e.code == "call_moved" {
                // Another device has it by now: not taken back.
                if g == gen { rejoining = false }
                if alive(g) { movedAway(e.device) }
                return
            } catch { continue }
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
            Task { await startCamera(); if alive(g) { await sendScreen() } }
        } else {
            lost = true
            note("The audio could not be joined. Hang up and call again.")
        }
        if let call { show(call) }
    }

    func look(_ g: Int) async {
        guard let c = call, !pretending else { return }
        let n = answers
        do {
            let j = try await api.get("/api/calls/\(c.ringid.enc)")
            guard alive(g), n == answers else { return }
            let got = RingCall(j["call"])
            if !got.ringid.isBlank { show(got) }
        } catch let e as ApiError {
            if alive(g), e.status == 404 || e.status == 403 { finish("Call ended", cause: .remoteEnded) }
        } catch {}
    }

    func show(_ c: RingCall) {
        call = c
        guard let ui = now, !ui.over else { return }
        let there = others(on: c)
        // Not a hang-up of theirs, so it is said.
        if c.wasRemoved(me: me?.key ?? "") { finish("You were removed from the call", cause: .remoteEnded); return }
        if there != faces { faces = there; pictured() }
        let seats = c.seated(me: me?.key ?? "", asking: asking, began: began)
        let taken = c.there.union(asking.map(\.id))
        if taken != self.there { self.there = taken }
        if c.video == true, !ui.video { set { $0.video = true } }
        // (One being added too: it may see from the moment it picks up.)
        let list = c.silicons(on: there.map(\.who), asking: asking)
        if list != silicons { silicons = list }
        // Placed with video, the camera waits for the first who sees: a silicon that can't and picks up first does not end it.
        if c.state == "active", there.contains(where: { !$0.who.isSilicon }) { met = true }
        videoMay(c.hasEyes(on: there.map(\.who), calling: !met && !ui.incoming && ui.video, silicons: siliconsSee))
        switch c.state {
        case "ringing":
            set { $0.ringid = c.ringid; $0.phase = .ringing; $0.words = "Ringing…"; $0.sit(seats) }
        case "active":
            let at = When.parse(c.answeredAt) ?? ui.answeredAt ?? Date()
            // Nobody is told they are on the call before they can be heard on it.
            let phase: CallPhase = lost || ui.joined ? .on : .joining
            let words = lost ? "No audio" : ui.joined ? "On the call" : "Joining…"
            set { $0.ringid = c.ringid; $0.phase = phase; $0.words = words; $0.answeredAt = at; $0.sit(seats) }
            kit.connected(ui.uuid)
            if phase == .on, !lost, !saidConnected {
                saidConnected = true
                tones.play(.connected)
                Feel.success()
            }
        case "voicemail":
            // Ring offers voicemail only on a call to one: from a group of two, that is the one it rang.
            let one = ui.group ? c.invitations.first?.to?.name : nil
            adding = false
            stopSharing()
            set {
                $0.ringid = c.ringid; $0.phase = .voicemail; $0.sit(seats)
                $0.words = "\(one ?? ui.title) didn’t pick up. Leave a message after the tone, then hang up."
            }
            kit.connected(ui.uuid)
        default:
            finish(Calls.endOf(c), cause: c.answeredAt == nil && !ui.incoming ? .unanswered : .remoteEnded)
            return
        }
        if let title = now?.title, title != ui.title { kit.named(ui.uuid, title) }
        heardBack(c)
        ringback()
    }

    /// The caller hears it ring, once the system has handed the call its audio.
    func ringback() {
        if now?.phase == .ringing, kit.audioActive { tones.startRingback() } else { tones.stopRingback() }
    }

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
        var seen: Set<String> = [me?.key ?? ""]
        return c.participants.filter { $0.state == "joined" && !$0.account.key.isEmpty && seen.insert($0.account.key).inserted }
            .map { CallFace(who: $0.account.who, on: true, media: $0.media) }
    }

    /// Their camera, when it is on. (A room's identity starts "carbon:<uuid>:": an older Ring says no more.)
    func feed(of f: CallFace) -> CameraFeed? {
        if let m = f.media { return cameras[m] }
        guard let u = f.who.uuid else { return nil }
        return cameras.first { $0.key.split(separator: ":").contains(Substring(u)) }?.value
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
    func restoreMicrophone(asking: Bool) async {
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
        Counted.control("call.hang_up")
        hangUp()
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
    func finish(_ text: String, cause: CallEndCause?) {
        guard var ui = now, !ui.over else { return }
        callLog("call \(ui.uuid) over: \(text) (\(cause.map { "\($0)" } ?? "hung up here"))")
        tones.stopRingback()
        let wasOn = ui.joined
        Task { await media.disconnect() }
        if wasOn { tones.play(.ended) }
        if wasOn || cause == .failed {
            Counted.call(video: ui.video, seconds: wasOn ? ui.answeredAt.map { Date().timeIntervalSince($0) } ?? 0 : 0, ended: cause == nil ? "left" : cause == .failed ? (wasOn ? "lost" : "failed") : "over", people: ui.people.count)
        }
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
            idle()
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
        if sharing { sharing = false; CallShare.shared.stop() }
        faces = []
        sent = nil
        devices = []
        adding = false
        there = []
        asking = []
        added = [:]
        pictured()
    }

    func set(_ change: (inout CallUi) -> Void) {
        guard var ui = now, !ui.over else { return }
        change(&ui)
        if ui != now { now = ui }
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

    static func namesOf(_ names: [String]) -> String { CallWords.names(names) }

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

    /// CallKit's name for a call: the same for a ring however it reached this device (the feed, a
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
    /// `-beetle_fake_ring app|group|system|elsewhere` (a call comes in a moment after launch, or is on another device) and
    /// `-beetle_call_consent 0|old|1` (the call notice not yet agreed to, before silicons could see, or as it is now). A pretend call shows one of
    /// the cards that come up during a call with `-beetle_call_card notice|microphone`. `-beetle_no_mic 1`: calls
    /// neither ask for nor use this device's microphone, and nobody hears it (a simulator's is the Mac's own).
    static var noMic = UserDefaults.standard.bool(forKey: "beetle_no_mic")

    private func pretendFromLaunch() {
        let d = UserDefaults.standard
        guard let kind = d.string(forKey: "beetle_fake_ring") else { return }
        Task {
            while !Calls.front { try? await Task.sleep(for: .milliseconds(300)) }
            try? await Task.sleep(for: .seconds(2))
            if kind == "elsewhere" {
                heardOn(.array([JSON.of(["ringid": "pretend-elsewhere", "state": "active", "client": "another", "beetle": true, "device": JSON.of(["name": "iPhone 17"]),
                                         "with": JSON.of(["id": "si:scout", "kind": "silicon", "name": "Scout", "uuid": "08e2060e-a138-457c-8d2d-a864a75eb9ac"])])]), Accounts.shared.now)
                return
            }
            let group = kind == "group"
            let r = Ringing(.of([
                "ringid": "pretend-\(UUID().uuidString.lowercased())", "invitation": "pretend", "expires_in_ms": 45_000,
                "from": JSON.of(["id": "si:scout", "kind": "silicon", "name": "Scout", "uuid": "08e2060e-a138-457c-8d2d-a864a75eb9ac"]),
                "group": group,
                "others": group ? JSON.array([.of(["id": "c:maya", "name": "Maya Okafor"]), .of(["id": "c:jun", "name": "Jun Park"])]) : JSON.array([]),
            ]))
            if kind == "system" { ringsThere(r) } else { ringIn(r) }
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
        if !ui.incoming, ui.phase != .joining {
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
        show(pretendCall())
        while await wait(2.6) { voice.toggle() }
    }

    /// The pretended call as Ring would say it, so that adding to it goes the way a real one does.
    private func pretendCall() -> RingCall {
        func account(_ w: Who) -> JSON { .of(["id": w.id, "uuid": w.uuid, "kind": w.kind, "display_name": w.name, "pfp_url": w.pfp]) }
        let me = account(Who(id: SessionStore.shared.current?.accountId ?? "c:me", name: "You"))
        let ui = now
        let others = ui.map { $0.people.isEmpty ? [CallFace(who: $0.who, on: true)] : $0.people } ?? []
        return RingCall(.of([
            "ringid": ui?.ringid, "state": "active", "created_by": me, "video": ui?.video == true,
            "participants": JSON.array(([me] + others.filter(\.on).map { account($0.who) }).map { .of(["account": $0, "state": "joined"]) }),
            "invitations": JSON.array(others.map { .of(["invitation_id": $0.id, "to": account($0.who), "state": $0.on ? "accepted" : "ringing"]) }),
        ]))
    }

    func pretendRemoving(_ f: CallFace) -> RingCall {
        guard var c = call else { return pretendCall() }
        for i in c.participants.indices where c.participants[i].account.key == f.id { c.participants[i].state = "left"; c.participants[i].removed = true }
        for i in c.invitations.indices where c.invitations[i].to?.key == f.id && c.invitations[i].state == "ringing" { c.invitations[i].state = "cancelled" }
        return c
    }

    /// The first one picks up, the second is on another call, and the others don't pick up.
    func pretendAdding(_ who: [Who], _ g: Int) async throws -> CallAdded {
        try await Task.sleep(for: .seconds(1))
        guard var c = call else { throw CallPretendSignal() }
        let busy = who.count > 1 ? who[1] : nil
        let rung = who.filter { $0.id != busy?.id }.map { w in
            RingInvitation(.of(["invitation_id": UUID().uuidString, "to": JSON.of(["id": w.id, "uuid": w.uuid, "kind": w.kind, "display_name": w.name, "pfp_url": w.pfp]), "state": "ringing"]))
        }
        c.invitations += rung
        for (i, inv) in rung.enumerated() {
            Task {
                try? await Task.sleep(for: .seconds(i == 0 ? 4 : 7))
                guard alive(g), var c = call, let at = c.invitations.firstIndex(where: { $0.invitationId == inv.invitationId }) else { return }
                c.invitations[at].state = i == 0 ? "accepted" : "missed"
                if i == 0, let a = inv.to { c.participants.append(RingParticipant(.of(["account": JSON.of(["id": a.id, "uuid": a.uuid, "kind": a.kind, "display_name": a.displayName, "pfp_url": a.pfpUrl]), "state": "joined"]))) }
                show(c)
            }
        }
        var got = CallAdded(.null)
        got.call = c
        got.notRung = busy.map { [NotRung(.of(["id": $0.id, "name": $0.name, "code": "busy"]))] } ?? []
        return got
    }
    #endif
}

/// Thrown where a real call would be asked of Ring, to play a pretend one instead (development only).
struct CallPretendSignal: Error {}
