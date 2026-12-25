import SwiftUI
import Observation
import AVFAudio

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

/// The call on this Mac, as its screen and the system show it.
struct CallUi: Equatable, Sendable {
    var id = UUID()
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
    /// The microphone is not on the call at all: no access yet, or it was refused.
    var micOff = false
    var note: String?
    var heard: String?
    var people: [CallFace] = []
    /// It rang, or was placed, as a video call.
    var video = false
    /// A camera has somebody to be seen by: the button for it shows.
    var canVideo = false
    /// Silicons on the call can see this Mac's camera, as the newest way into its room says.
    var siliconsSee = false

    var over: Bool { phase == .over }
    /// Nobody hears this Mac now.
    var silent: Bool { muted || micOff }
}

/// A call the carbon is on in another of their Beetles, or in Silicon Ring's own app.
struct CallElsewhere: Equatable, Sendable {
    var ringid: String
    var who: Who
    var title: String
    var group = false
    var key: String?
    /// Where it is, when that is known ("iPhone 17").
    var device: String?
    /// On this Mac itself, from before Beetle was started again.
    var here = false
}

/// What a call waits to do until the carbon has agreed to the recording notice and the microphone.
enum CallAsk: Equatable, Sendable {
    case place(key: String, title: String, who: Who, group: Bool, video: Bool)
    /// `camera`: answered with video.
    case answer(Ringing, camera: Bool)
    /// A call on another device, moved here.
    case move(CallElsewhere)
    /// A call already on, whose microphone was refused.
    case answered
}

/// What stands in front of a call: Ring's recording notice, or the microphone being refused.
enum CallCard: Equatable, Sendable {
    case notice(CallAsk)
    case microphone(CallAsk)

    var ask: CallAsk {
        switch self {
        case .notice(let a), .microphone(let a): return a
        }
    }
}

/// Silicon Ring calls from Beetle (as the desktop's call screen makes them, web/tabhost.js): placing
/// one to a silicon, a person or a group, answering one, its audio, and ending it. Beetle passes each
/// request on to Ring; Ring says how the call goes, read every second and a half while it is on.
/// A call has a small window of its own; with it closed the call goes on, as a pill in Beetle's window.
@MainActor
@Observable
final class Calls {
    /// The call on this Mac.
    private(set) var now: CallUi?
    /// Calls ringing this carbon now, newest last.
    private(set) var ringing: [Ringing] = []
    /// The call that rings now.
    private(set) var incoming: Ringing?
    /// The recording notice or the microphone, and the call that waits for it.
    private(set) var card: CallCard?
    /// The call's window is open; else the call is a pill at the top of Beetle's.
    var expanded = false { didSet { if expanded != oldValue || expanded { CallWindow.shared.look() } } }
    /// A call the carbon is on elsewhere, offered here as "Move here" while it goes on.
    private(set) var elsewhere: CallElsewhere?
    /// Someone else on the call is speaking right now.
    private(set) var voice = false
    // (Sending it elsewhere: CallsMoves.swift. The camera: CallsCamera.swift.)
    /// Their other devices, while a call is on; the one asked to take it; and a call this Mac is asked to take.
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
    /// The silicons on it, or still rung.
    var silicons: [Who] = []
    /// The chats that can be called with video.
    var videoChats: Set<String> = []
    /// What of the call is on screen (CallWindow): its window, or the small picture above the other apps.
    var small = false
    @ObservationIgnored var askingCamera = false
    @ObservationIgnored var awake: (any NSObjectProtocol)?

    /// A call is going on (ringing out, joining or on).
    var busy: Bool { now.map { !$0.over } ?? false }

    /// Whether calls coming in ring in Beetle: not when Silicon Ring's own app is here to ring, unless the carbon says so.
    var ringsHere: Bool { WhoRings.beetle(chosen: Beetle.prefs.ringHere, ringApp: Calls.ringInstalled, last: Beetle.prefs.whoRings) }

    /// This run of the app, told apart from the carbon's other Beetles (server/oncall.js).
    static let client = UUID().uuidString.lowercased()
    /// Placing a call, answering one and asking for its audio. Made for each request: what they agreed to is read then.
    private static var ways: CallWays { CallWays(client: client, name: Device.name, notice: Beetle.prefs.callNotice) }
    static let ringApp = "com.teamofsilicons.ring"
    static var ringInstalled: Bool { NSWorkspace.shared.urlForApplication(withBundleIdentifier: ringApp) != nil }

    @ObservationIgnored let media = CallMedia()
    @ObservationIgnored private let tones = CallTones.shared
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
    @ObservationIgnored private var tries = 0
    @ObservationIgnored private var joinedAt = Date.distantPast
    @ObservationIgnored private var saidConnected = false
    /// A call to a chat with people being placed (its stop route and key): hanging up before Beetle answers stops it ringing more.
    @ObservationIgnored private var placing: (stop: String, key: String)?
    @ObservationIgnored private var expiries: [String: Task<Void, Never>] = [:]
    @ObservationIgnored var pretending = false
    /// The calls the carbon is on, wherever, and those they chose to leave where they are.
    @ObservationIgnored private var on: [OnCall] = []
    @ObservationIgnored var leftThere: Set<String> = []
    /// The call (by its generation) that went to another device: it goes on there, so it is never left from here.
    @ObservationIgnored private var letGo = 0
    @ObservationIgnored private var askedWho = Date.distantPast

    // ---------- starting ----------

    /// Once, as the app starts: the feed's call events.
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
        Task { [weak self] in
            for await ev in Beetle.repo.events() { self?.onFeed(ev) }
        }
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
        pretendFromLaunch()
        #endif
    }

    /// The person signed out: nothing rings and nothing is on.
    func forget() {
        if busy { hangUp() }
        for r in ringing { gone(r.ringid) }
        card = nil
        on = []
        elsewhere = nil
        offered = nil
        CallAsked.shared.look()
        videoChats = []
        leftThere = []
        Beetle.prefs.whoRings = nil
        askedWho = .distantPast
    }

    /// Whether Silicon Ring's app, when it is here, would ring: signed in as the carbon, and not silenced.
    /// The last answer is kept, since a call that comes has to ring at once.
    func askWhoRings(force: Bool = false) async {
        guard Beetle.repo.signedIn else { return }
        guard Calls.ringInstalled else { Beetle.prefs.whoRings = nil; showWaiting(); return }
        guard force || Date().timeIntervalSince(askedWho) > 60 else { return }
        askedWho = Date()
        if let by = try? await api.get("/api/calls/rings?platform=macos&ring_app=true").so("by"), Beetle.repo.signedIn { Beetle.prefs.whoRings = by }
        showWaiting()
    }

    // ---------- calls coming in ----------

    private func onFeed(_ ev: JSON) {
        switch ev.type {
        case "calls":
            let list = ev.list("ringing", Ringing.init)
            let ids = Set(list.map(\.ringid))
            for r in ringing where !ids.contains(r.ringid) && !Calls.isPretend(r.ringid) { gone(r.ringid) }
            list.forEach(ringIn)
            heardOn(ev["on"])
            if ev["offers"].arrayOrNil != nil { offersNow(ev.list("offers", CallOffer.init)) }
            Task { await askWhoRings() }
        case "call.on": heardOn(ev["on"])
        case "call.ring":
            if ev["call"].isObject { ringIn(Ringing(ev["call"])) }
        case "call.gone":
            if let id = ev.so("ringid") { gone(id) }
        case "call.moved":
            if let id = ev.so("ringid"), ev.so("client") != Calls.client, id == now?.ringid, busy { movedAway(ev["to"].isObject ? CallDevice(ev["to"]).label : ev.so("device")) }
        case "call.offer": offerCame(CallOffer(ev["offer"]), here: ev.b("here"))
        case "call.offer.gone": if let id = ev.so("ringid") { offerGone(id, reason: ev.so("reason"), here: ev.b("here")) }
        default: break
        }
    }

    // ---------- on several devices ----------

    private func heardOn(_ list: JSON) {
        guard let list = list.arrayOrNil else { return }
        on = list.map(OnCall.init)
        // One put aside is offered again only as another call.
        leftThere.formIntersection(on.map(\.ringid))
        offer()
    }

    /// What of them can be moved here now: only while this Mac is on no call itself.
    func offer() {
        let next = busy ? nil : OnCall.offered(on, client: Calls.client, left: leftThere).map(CallElsewhere.init)
        if next != elsewhere { elsewhere = next }
    }

    /// The call here went to another of the carbon's devices. It goes on there: its audio is let go of
    /// here and nothing is told to Ring, for whom leaving it would end the carbon's part in it.
    private func movedAway(_ device: String?) {
        guard busy else { return }
        letGo = gen
        finish(device.map { "Moved to \($0)" } ?? "Moved to another device")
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
        // Still this Mac's (its own older connection was put out): joined again.
        if let at, at.client == Calls.client { await rejoin(g) } else { movedAway(at?.device) }
    }

    /// "Move here": the call goes on with this Mac's microphone and speakers, and leaves the other device.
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
        var ui = CallUi(key: e.key, title: e.title, who: e.who, group: e.group)
        ui.ringid = e.ringid
        ui.phase = .joining
        ui.words = "Moving the call here…"
        let pretend = Calls.isPretend(e.ringid)
        begin(ui) { [api] in
            if pretend { throw CallPretendSignal() }
            let ask = Calls.ways.media(e.ringid, take: true)
            return PlacedCall(try await api.post(ask.path, ask.body))
        }
        elsewhere = nil
    }

    /// A call is ringing for the carbon: its window comes up without taking the keyboard, with a
    /// notification beside it when Beetle is not in front.
    func ringIn(_ r: Ringing) {
        guard !r.ringid.isBlank else { return }
        if let n = now, n.ringid == r.ringid, !n.over { return }
        let known = ringing.contains { $0.ringid == r.ringid }
        // (It comes again when it becomes a video call.)
        if incoming?.ringid == r.ringid, incoming != r { incoming = r }
        ringing.removeAll { $0.ringid == r.ringid }
        ringing.append(r)
        guard !known, ringsHere else { return }
        expire(r)
        callLog("call \(r.ringid) rings")
        if !Beetle.here.looking || busy || incoming != nil { Beetle.notifier.ringing(r, words: Calls.wordsFor(r)) }
        guard !busy, incoming == nil, card == nil else { return }
        incoming = r
        tones.startRingtone()
        CallWindow.shared.look()
    }

    private func showWaiting() {
        guard ringsHere, !busy, incoming == nil, card == nil, let r = ringing.last else { return }
        incoming = r
        tones.startRingtone()
        CallWindow.shared.look()
    }

    /// The ringing stopped: answered elsewhere, declined, or the caller gave up.
    func gone(_ ringid: String) {
        expiries.removeValue(forKey: ringid)?.cancel()
        ringing.removeAll { $0.ringid == ringid }
        Beetle.notifier.take(back: "ring:\(ringid)")
        if incoming?.ringid == ringid {
            incoming = nil
            tones.stopRingtone()
        }
        if case .answer(let a, _) = card?.ask, a.ringid == ringid { card = nil }
        showWaiting()
        CallWindow.shared.look()
    }

    /// Ring stops a ring after a minute and says so; it goes by itself too, in case that word is lost.
    private func expire(_ r: Ringing) {
        let left = min(r.expiresInMs.flatMap { $0 > 0 ? $0 : nil } ?? 60_000, 120_000)
        expiries[r.ringid]?.cancel()
        expiries[r.ringid] = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(left + 3_000))
            if !Task.isCancelled { self?.gone(r.ringid) }
        }
    }

    /// Its window was closed: no more ringing here, but it can still be answered from its notification.
    func silence(_ r: Ringing) {
        guard incoming?.ringid == r.ringid else { return }
        incoming = nil
        tones.stopRingtone()
        Beetle.notifier.ringing(r, words: Calls.wordsFor(r))
    }

    func decline(_ r: Ringing) { decline(ringid: r.ringid, invitation: r.invitation) }

    func decline(ringid: String, invitation: String? = nil) {
        let inv = invitation ?? ringing.first { $0.ringid == ringid }?.invitation
        gone(ringid)
        guard !Calls.isPretend(ringid) else { return }
        background { [api] in _ = try? await api.post("/api/calls/\(ringid.enc)/decline", .of(["invitation": inv])) }
    }

    /// Answer: the notice first if today's was never agreed to, then the microphone.
    /// The camera opens only when it was answered with video.
    func answer(_ r: Ringing, camera: Bool = false) { proceed(.answer(r, camera: camera)) }
    func answer(ringid: String, camera: Bool = false) { if let r = ringing.first(where: { $0.ringid == ringid }) { answer(r, camera: camera) } }

    /// Answers a call ringing here; a call on now ends, as answering another does on a phone.
    private func beginAnswer(_ r: Ringing, camera: Bool) {
        let inv = r.invitation ?? ringing.first { $0.ringid == r.ringid }?.invitation
        tones.stopRingtone()
        expiries.removeValue(forKey: r.ringid)?.cancel()
        Beetle.notifier.take(back: "ring:\(r.ringid)")
        ringing.removeAll { $0.ringid == r.ringid }
        if incoming?.ringid == r.ringid { incoming = nil }
        if busy { hangUp() }
        invitation = inv
        var ui = CallUi(key: nil, title: r.from.label, who: r.from, group: r.group)
        ui.incoming = true
        ui.ringid = r.ringid
        ui.phase = .joining
        ui.words = "Joining…"
        ui.video = r.video
        let pretend = Calls.isPretend(r.ringid)
        begin(ui, camera: camera) { [api] in
            if pretend { throw CallPretendSignal() }
            let ask = Calls.ways.answer(r.ringid, invitation: inv)
            return PlacedCall(try await api.post(ask.path, ask.body))
        }
    }

    // ---------- calls placed ----------

    /// Calls the chat `key`: a silicon here (`s:`), or the people of a chat (`c:`), one or several.
    /// The first time it asks for a yes to the notice, then for the microphone.
    func place(key: String, title: String, who: Who, group: Bool, video: Bool = false) {
        if busy {
            // One call at a time: the one that is on comes forward.
            expanded = true
            return
        }
        guard card == nil, incoming == nil else { return }
        proceed(.place(key: key, title: title, who: who, group: group, video: video))
    }

    /// The notice, until today's is agreed to; then the microphone; then the call.
    func proceed(_ ask: CallAsk) {
        guard Beetle.prefs.callNotice.agreed else { card = .notice(ask); CallWindow.shared.look(); return }
        listen(ask)
    }

    private func listen(_ ask: CallAsk) {
        #if DEBUG
        if Calls.noMic { go(ask); return }
        #endif
        switch AVAudioApplication.shared.recordPermission {
        case .granted:
            go(ask)
        case .undetermined:
            Task {
                if await AVAudioApplication.requestRecordPermission() { go(ask) } else { card = .microphone(ask); CallWindow.shared.look() }
            }
        default:
            card = .microphone(ask)
            CallWindow.shared.look()
        }
    }

    private func go(_ ask: CallAsk) {
        switch ask {
        case .place(let key, let title, let who, let group, let video):
            guard !busy else { expanded = true; return }
            startPlacing(key: key, title: title, who: who, group: group, video: video)
        case .answer(let r, let camera):
            // It may have stopped ringing while the notice or the microphone was asked.
            guard ringing.contains(where: { $0.ringid == r.ringid }) else { return }
            beginAnswer(r, camera: camera)
        case .move(let e):
            guard !busy else { expanded = true; return }
            beginMove(e)
        case .answered:
            break
        }
    }

    /// "Agree" on the notice.
    func agree() {
        guard case .notice(let ask) = card else { return }
        Beetle.prefs.callNotice.agree()
        card = nil
        listen(ask)
    }

    /// "Not now" on the notice or the microphone: a call that waited for it is not made.
    func notNow() {
        guard card != nil else { return }
        card = nil
        CallWindow.shared.look()
    }

    /// The microphone or the camera was refused: macOS lets it be allowed only in System Settings.
    func openSettings(camera: Bool = false) {
        if case .microphone(let ask) = card, ask != .answered { card = nil }
        NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_\(camera ? "Camera" : "Microphone")")!)
        CallWindow.shared.look()
    }

    private func startPlacing(key: String, title: String, who: Who, group: Bool, video: Bool) {
        let at = chatPath(key)
        let callKey = UUID().uuidString.lowercased()
        invitation = nil
        let people = group && !key.hasPrefix("s:")
        var ui = CallUi(key: key, title: title, who: who, group: group)
        ui.video = video
        // They see themselves from the first ring on, as in a mirror, and can turn it off before anyone answers.
        ui.canVideo = video
        begin(ui, camera: video) { [weak self, api] in
            let there = CallChoice(try await api.get(CallChoice.path(at)))
            if !there.available {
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
            let ask = Calls.ways.place(at, key: callKey, video: video)
            return PlacedCall(try await api.request("POST", ask.path, ask.body, slow: people))
        }
    }

    func alive(_ g: Int) -> Bool { g == gen && busy }

    private func begin(_ ui: CallUi, camera wanted: Bool = false, ask: @escaping () async throws -> PlacedCall) {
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
        if offered?.ringid == ui.ringid { offered = nil; CallAsked.shared.look() }
        now = ui
        expanded = true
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
                if g == gen { finish(Calls.saying(error)) }
                return
            }
            // Hung up while Ring was asked: the call it made is left at once (not one that went to another device).
            guard alive(g) else {
                if letGo == g { return }
                let id = placed.call.ringid
                if !id.isBlank { _ = try? await api.post("/api/calls/\(id.enc)/leave", .object([:])) }
                return
            }
            // Moved here: as it was on the device it came from.
            if let h = placed.handoff {
                if h.muted { set { $0.muted = true } }
                if h.camera { camera = true }
            }
            if let grant = placed.media { took(grant) }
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

    /// Whether silicons can see is decided with each way into the room: the newest one is right.
    private func took(_ grant: MediaGrant) { set { $0.siliconsSee = grant.siliconVideo } }

    private func join(_ g: Int, _ grant: MediaGrant) async {
        guard alive(g) else { return }
        var ok = true
        do {
            try await media.connect(grant, muted: now?.muted == true)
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
            await restoreMicrophone(asking: true)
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
            do {
                // Hung up, or on another call, while Ring answered: this one is not joined again.
                let ask = Calls.ways.media(c.ringid)
                j = try await CallTurn.asked(while: { alive(g) }) { try await api.post(ask.path, ask.body) }
            } catch let e as ApiError where e.code == "call_moved" {
                // It is on another of their devices now: it is not taken back by joining again.
                guard g == gen else { return }
                rejoining = false
                if alive(g) { movedAway(e.device) }
                return
            } catch { continue }
            guard j["media"].isObject else { continue }
            let grant = MediaGrant(j["media"])
            took(grant)
            do {
                try await media.connect(grant, muted: now?.muted == true)
                ok = true
            } catch {
                callLog("could not rejoin: \(error)")
            }
        }
        // Another call is on: what is joined again now is that one's.
        guard g == gen else { return }
        rejoining = false
        guard alive(g) else { await media.disconnect(); return }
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
            if alive(g), e.status == 404 || e.status == 403 { finish("Call ended", here: false) }
        } catch {}
    }

    private func show(_ c: RingCall) {
        call = c
        guard let ui = now, !ui.over else { return }
        let people = seat(c, ui)
        let there = others(on: c, ui)
        if there != faces { faces = there }
        let watching = c.silicons(on: there.map(\.who))
        if watching != silicons { silicons = watching }
        if c.video == true, !ui.video { set { $0.video = true } }
        defer { videoMay(c.hasEyes(on: there.map(\.who), calling: !ui.incoming && ui.video, silicons: ui.siliconsSee)) }
        switch c.state {
        case "ringing":
            set { $0.ringid = c.ringid; $0.phase = .ringing; $0.words = "Ringing…"; $0.people = people }
        case "active":
            let at = When.parse(c.answeredAt) ?? ui.answeredAt ?? Date()
            // Nobody is told they are on the call before they can be heard on it.
            let phase: CallPhase = lost || ui.joined ? .on : .joining
            let words = lost ? "No audio" : ui.joined ? "On the call" : "Joining…"
            set { $0.ringid = c.ringid; $0.phase = phase; $0.words = words; $0.answeredAt = at; $0.people = people }
            if phase == .on, !lost, !saidConnected {
                saidConnected = true
                tones.play(.connected)
            }
        case "voicemail":
            // Ring offers voicemail only on a call to one: from a group of two, that is the one it rang.
            let one = ui.group ? c.invitations.first?.to?.name : nil
            set {
                $0.ringid = c.ringid; $0.phase = .voicemail; $0.people = people
                $0.words = "\(one ?? ui.title) didn’t pick up. Leave a message after the tone, then hang up."
            }
        default:
            finish(Calls.endOf(c), here: false)
            return
        }
        ringback()
    }

    /// The caller hears it ring.
    func ringback() {
        if now?.phase == .ringing { tones.startRingback() } else { tones.stopRingback() }
    }

    /// Who else is on a call of several: joined, or still rung, in the order they were rung.
    private func seat(_ c: RingCall, _ ui: CallUi) -> [CallFace] {
        if me == nil { me = whoIAm(c, ui) }
        guard c.invitations.count >= 2 else { return [] }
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

    private func keyOf(_ a: RingAccount?) -> String { a?.uuid ?? a?.id ?? "" }

    /// The carbon themself on `c`: by their account, else as whoever placed it or was rung here.
    private func whoIAm(_ c: RingCall, _ ui: CallUi) -> RingAccount? {
        let mine = Beetle.repo.me?.account?.id
        return ([c.createdBy] + c.invitations.map(\.to) + c.participants.map(\.account)).compactMap { $0 }.first { $0.id == mine }
            ?? (ui.incoming ? c.invitations.first { $0.invitationId == invitation }?.to : c.createdBy)
    }

    /// Everyone else who is on it now, each with who they are in its room.
    private func others(on c: RingCall, _ ui: CallUi) -> [CallFace] {
        var seen: Set<String> = [keyOf(me)]
        return c.participants.filter { $0.state == "joined" && !keyOf($0.account).isEmpty && seen.insert(keyOf($0.account)).inserted }
            .map { CallFace(who: $0.account.who, on: true, media: $0.media) }
    }

    // ---------- on the call ----------

    func setMuted(_ on: Bool) {
        guard let ui = now, !ui.over else { return }
        // Nothing to unmute yet: what keeps the microphone off is asked for instead.
        if !on, ui.micOff { Task { await restoreMicrophone(asking: true) }; return }
        set { $0.muted = on }
        Task { await media.setMuted(on) }
    }

    /// Publishes a microphone that had no access when the call was joined : asks for access if that was never decided, and says so if it was refused.
    fileprivate func restoreMicrophone(asking: Bool) async {
        guard busy else { return }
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
        if ui.over { now = nil; CallWindow.shared.look(); return }
        hangUp()
    }

    /// Beetle quits: Ring is told before it does, for as long as that takes a moment.
    func leaveForGood() async {
        guard busy else { return }
        let ringid = call?.ringid ?? now?.ringid, asked = !pretending
        gen += 1
        finish("Call ended", here: true)
        await withTaskGroup(of: Void.self) { t in
            t.addTask { [api] in if asked, let ringid { _ = try? await api.post("/api/calls/\(ringid.enc)/leave", .object([:])) } }
            t.addTask { try? await Task.sleep(for: .seconds(2)) }
            await t.next()
            t.cancelAll()
        }
    }

    func hangUp() {
        guard let ui = now, !ui.over else { return }
        let ringid = call?.ringid ?? ui.ringid
        let wasPretend = pretending
        if let ringid { leftThere.insert(ringid) }
        finish("Call ended", here: true)
        if wasPretend { return }
        if let ringid, !Calls.isPretend(ringid) {
            background { [api] in _ = try? await api.post("/api/calls/\(ringid.enc)/leave", .object([:])) }
        } else if let p = placing {
            // Still being placed: nobody more is rung (the call it makes is then left, see begin()).
            placing = nil
            background { [api] in _ = try? await api.post(p.stop, .of(["key": p.key])) }
        }
    }

    /// The call is over, hung up here or elsewhere.
    private func finish(_ text: String, here: Bool = false) {
        guard var ui = now, !ui.over else { return }
        callLog("call over: \(text)")
        tones.stopRingback()
        let wasOn = ui.joined
        Task { await media.disconnect() }
        if wasOn { tones.play(.ended) }
        ui.phase = .over
        ui.words = text
        ui.note = nil
        ui.joined = false
        now = ui
        voice = false
        pretending = false
        forgetExtras()
        if case .answered = card?.ask { card = nil }
        let id = ui.id
        offer()
        Task {
            try? await Task.sleep(for: .seconds(here ? 1.2 : 3))
            if let n = now, n.id == id, n.over { now = nil }
            showWaiting()
            CallWindow.shared.look()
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
        camera = false
        ownCamera = nil
        cameras = [:]
        cameraTrouble = nil
        faces = []
        silicons = []
        sent = nil
        devices = []
        videoChanged()
    }

    func set(_ change: (inout CallUi) -> Void) {
        guard var ui = now, !ui.over else { return }
        change(&ui)
        if ui != now { now = ui }
    }

    func background(_ work: @escaping @Sendable () async -> Void) { Task { await work() } }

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

    static func isPretend(_ ringid: String) -> Bool { ringid.hasPrefix("pretend-") }

    // ---------- pretend calls (development only) ----------

    #if DEBUG
    /// A development Beetle has no Silicon Ring: a call there plays itself out with nobody on it, so
    /// every state of the call screen can be looked at. Also from launch arguments:
    /// `-beetle_fake_ring app|group|elsewhere` (a call comes in a moment after launch, or is on another device) and
    /// `-beetle_call_consent 0|1|2` (no notice agreed to yet, only the one before silicons could see, today's).
    /// `-beetle_no_mic 1`: calls neither ask for nor use this Mac's microphone, and nobody hears it.
    static let noMic = UserDefaults.standard.bool(forKey: "beetle_no_mic")

    private func pretendFromLaunch() {
        let d = UserDefaults.standard
        // (Once the development sign-in is there: a yes belongs to an account.)
        if let c = d.string(forKey: "beetle_call_consent") {
            Task {
                Beetle.prefs.d.set(c != "0", forKey: CallNotice.before)
                if c == "2" { Beetle.prefs.callNotice.agree() } else { Beetle.prefs.d.removeObject(forKey: CallNotice.key) }
            }
        }
        guard let kind = d.string(forKey: "beetle_fake_ring") else { return }
        Task {
            try? await Task.sleep(for: .seconds(2))
            if kind == "elsewhere" {
                heardOn(.array([JSON.of(["ringid": "pretend-elsewhere", "state": "active", "client": "another", "beetle": true, "device": JSON.of(["name": "iPhone 17"]),
                                         "with": JSON.of(["id": "si:scout", "kind": "silicon", "name": "Scout", "uuid": "08e2060e-a138-457c-8d2d-a864a75eb9ac"])])]))
                return
            }
            let group = kind == "group"
            let r = Ringing(.of([
                "ringid": "pretend-\(UUID().uuidString.lowercased())", "invitation": "pretend", "expires_in_ms": 45_000,
                "from": JSON.of(["id": "si:scout", "kind": "silicon", "name": "Scout", "uuid": "08e2060e-a138-457c-8d2d-a864a75eb9ac"]),
                "group": group,
                "others": group ? JSON.array([.of(["id": "c:maya", "name": "Maya Okafor"]), .of(["id": "c:jun", "name": "Jun Park"])]) : JSON.array([]),
            ]))
            ringIn(r)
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
        guard await wait(1.2) else { return }
        set {
            $0.joined = true; $0.phase = .on; $0.words = "On the call"
            if group { $0.people = faces.enumerated().map { CallFace(who: $1.who, on: $0 != 2) } }
        }
        tones.play(.connected)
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
