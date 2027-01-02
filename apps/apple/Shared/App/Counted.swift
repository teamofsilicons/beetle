import SwiftUI
import Network
import MetricKit

/// How Beetle is used, counted for Beetle's team where somebody lets it be (docs/analytics.md, "Asking" and "What each app needs").
/// The server decides whether a card is shown, which one, and its words, and whether anything may be told. Until it says so nothing is
/// kept here, and nothing of it is ever written to this device. It is about the account in use: another one starts anew.
@MainActor
@Observable
final class Counted {
    static let shared = Counted()

    private(set) var state: CountingState?
    /// What is said after an answer, in the card's place for a moment.
    private(set) var said: String?
    private(set) var busy = false

    @ObservationIgnored private var did: [JSON] = []
    /// What happened in the moment before Beetle said how it stands.
    @ObservationIgnored private var early: [JSON] = []
    /// These couldn't be sent once: they go along one more time.
    @ObservationIgnored private var again = 0
    /// Goes up as another account takes over: what was asked for before is not listened to any more.
    @ObservationIgnored private var turn = 0
    @ObservationIgnored private var session = UUID().uuidString.lowercased()
    @ObservationIgnored private var asked = Date.distantPast
    @ObservationIgnored private var page: String?
    @ObservationIgnored private var stage: String?
    /// Since when Beetle is in front, and how long it was before that since the last sending.
    @ObservationIgnored private var since: Date?
    @ObservationIgnored private var stayed: TimeInterval = 0
    @ObservationIgnored private var away: Date?
    @ObservationIgnored private var sending: Task<Void, Never>?
    @ObservationIgnored private var saying: Task<Void, Never>?
    @ObservationIgnored private var started = false
    @ObservationIgnored private let line = NWPathMonitor()
    @ObservationIgnored private var crashes: Crashes?
    /// When Beetle was opened by hand: one the system had started before for something else says nothing of how long that takes.
    private static let opened: Date? = {
        var info = kinfo_proc(), size = MemoryLayout<kinfo_proc>.stride, at: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
        guard sysctl(&at, 4, &info, &size, nil, 0) == 0 else { return nil }
        let t = info.kp_proc.p_starttime, d = Date(timeIntervalSince1970: Double(t.tv_sec) + Double(t.tv_usec) / 1e6)
        return Date().timeIntervalSince(d) < 30 ? d : nil
    }()
    nonisolated static let most = 200, every: Duration = .seconds(60), before: TimeInterval = 60

    private var api: Api { Api.shared }
    private var zone: String { TimeZone.current.identifier }

    // ---------- the app's life ----------

    /// Beetle came to the front, or everything was read after a start or a sign-in.
    func front() {
        if !started {
            started = true
            line.start(queue: .global(qos: .utility))
            crashes = Crashes()
            if let opened = Self.opened { Self.shared.tell(.of(["time": "start", "ms": Int(Date().timeIntervalSince(opened) * 1000)])) }
            Api.ended = { who, method, path, body, status, code, ms in
                let got = CountedRequest.of(method, path, body, ok: (200..<300).contains(status))
                guard !got.features.isEmpty || !got.settings.isEmpty else { return }
                Task { @MainActor in
                    guard who == SessionStore.shared.owner else { return }
                    for (name, size) in got.features { Self.feature(name, result: (200..<300).contains(status) ? "done" : "failed", ms: ms, size: size, code: code) }
                    for (name, value) in got.settings { Self.setting(name, value) }
                }
            }
        }
        if let away, Date().timeIntervalSince(away) > 1800 { session = UUID().uuidString.lowercased() }
        away = nil
        if since == nil { since = Date() }
        // Where a yes has to come first the card is there only after a silicon's first answer: this is how the app finds out.
        if Date().timeIntervalSince(asked) > Self.before || state == nil { Task { try? await read() } }
        beat()
    }

    /// Beetle went to the back.
    func back() {
        guard since != nil else { return }
        pause()
        away = Date()
        sending?.cancel(); sending = nil
        send()
    }

    /// Another account is about to show: what was collected goes out for this one, and nothing of it stays.
    func leave() {
        let here = since != nil
        pause()
        send()
        turn += 1
        state = nil; page = nil; stage = nil; early = []; did = []; stayed = 0; again = 0; asked = .distantPast; busy = false
        session = UUID().uuidString.lowercased()
        saying?.cancel(); said = nil
        if here { since = Date() }
    }

    private func pause() { if let since { stayed += Date().timeIntervalSince(since) }; since = nil }
    private func beat() {
        guard sending == nil, state?.counting == true, since != nil else { return }
        sending = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: Self.every, tolerance: .seconds(5))
                guard !Task.isCancelled, let self else { return }
                self.send()
            }
        }
    }

    // ---------- asking Beetle ----------

    private func took(_ j: JSON, _ mine: Int) {
        guard mine == turn, let next = CountingState(j) else { return }
        let was = state
        if state != next { state = next }
        if next.counting, was?.counting != true {
            // From now on. What they did before is not told, only where they are.
            did = was == nil ? early : [page.map { .of(["screen": $0]) }, stage.map { .of(["step": $0]) }].compactMap { $0 }
            stayed = 0
            if since != nil { since = Date() }
            beat()
        }
        if !next.counting { did = []; sending?.cancel(); sending = nil }
        early = []
    }

    func read() async throws {
        guard api.signIn != nil else { return }
        let mine = turn
        asked = Date()
        took(try await api.get("/api/measure?zone=\(zone.enc)"), mine)
    }
    private func put(_ body: [String: JSON]) async throws {
        let mine = turn
        took(try await api.put("/api/measure", .object(body.merging(["zone": .string(zone)]) { a, _ in a })), mine)
    }

    /// The card that tells was in front of them for four seconds.
    func shown() async { guard let s = state, s.card == "tell", !s.counting else { return }; try? await put(["shown": .number(Double(s.words))]) }

    /// On the card. It stays when the answer can't be sent.
    func answer(_ yes: Bool) async {
        guard let s = state, !busy else { return }
        let words = s.text["card"]["said"].so(yes ? "yes" : "no"), mine = turn
        busy = true
        do {
            try await put(["answer": .string(yes ? "yes" : "no"), "words": .number(Double(s.words))])
            // (A yes to words that have changed meanwhile is none: the new card is up instead.)
            if mine == turn, state?.card == nil, !yes || state?.on == true { say(words) }
        } catch { if mine == turn { Toast.show(error.saying) } }
        if mine == turn { busy = false }
    }
    private func say(_ words: String?) {
        saying?.cancel()
        said = words
        guard let words else { return }
        Speak.calmly(words)
        saying = Task { [weak self] in
            try? await Task.sleep(for: .seconds(7))
            if !Task.isCancelled { self?.said = nil }
        }
    }

    /// In Settings. What can't be done throws, with words to show.
    func turn(on: Bool) async throws { try await put(["answer": .string(on ? "yes" : "no"), "words": .number(Double(state?.words ?? 1))]) }
    func remove() async throws { let mine = turn; took(try await api.delete("/api/measure?zone=\(zone.enc)"), mine) }
    /// The copy, as a file to be kept somewhere.
    func copy() async throws -> URL {
        let j = try await api.get("/api/measure/copy"), to = FileManager.default.temporaryDirectory.appendingPathComponent("what-beetle-counted.json")
        try j.data.write(to: to, options: .atomic)
        return to
    }

    // ---------- telling ----------

    private func tell(_ record: JSON) {
        guard let state else { if early.count < Self.most { early.append(record) }; return }
        if state.counting, did.count < Self.most { did.append(record) }
    }

    private func send() {
        if let since { stayed += Date().timeIntervalSince(since); self.since = Date() }
        guard state?.counting == true, !did.isEmpty || stayed >= 5 else { return }
        let now = did, old = again, mine = turn, front = Int(stayed), api = api
        did = []; again = 0; stayed = 0
        let body = JSON.of(["session": session, "front": front, "about": about, "did": JSON.array(now)])
        let hold = Hold.begin()
        Task {
            defer { hold.end() }
            do {
                let a = try await api.post("/api/measure", body)
                guard mine == turn, a["counting"].boolOrNil == false else { return }
                state?.counting = false
                did = []
                try? await read()
            } catch {
                guard mine == turn, state?.counting == true else { return }
                let back = Array(now.dropFirst(old))
                did = Array((back + did).prefix(Self.most))
                again = min(back.count, did.count)
            }
        }
    }

    private var about: JSON {
        #if os(macOS)
        let device = "computer", system = "macos"
        #else
        let device = Device.isPad ? "tablet" : "phone", system = Device.isPad ? "ipados" : "ios"
        #endif
        let v = ProcessInfo.processInfo.operatingSystemVersion, path = line.currentPath, wide = CountedWindow.width
        let over = path.status != .satisfied ? nil : path.usesInterfaceType(.wifi) ? "wifi" : path.usesInterfaceType(.wiredEthernet) ? "wired" : path.usesInterfaceType(.cellular) ? "cellular" : "other"
        return .of(["device": device, "system": system, "system_version": "\(v.majorVersion).\(v.minorVersion)", "language": Locale.preferredLanguages.first, "zone": zone,
                    "window": wide.map { $0 < 600 ? "compact" : $0 < 1024 ? "medium" : "wide" }, "connection": over, "look": CountedWindow.dark ? "dark" : "light"])
    }

    // ---------- for the app ----------

    static func screen(_ name: String) { let c = shared; if c.page != name { c.page = name; c.tell(.of(["screen": name])) } }
    static func step(_ name: String) { let c = shared; if c.stage != name { c.stage = name; c.tell(.of(["step": name])) } }
    static func control(_ name: String) { shared.tell(.of(["control": name])) }
    static func feature(_ name: String, result: String = "done", ms: Int? = nil, size: Int? = nil, code: String? = nil) { shared.tell(.of(["feature": name, "result": result, "ms": ms, "size": size, "code": code])) }
    static func setting(_ name: String, _ value: String) { shared.tell(.of(["setting": name, "value": value])) }
    static func time(_ name: String, since: Date) { shared.tell(.of(["time": name, "ms": max(0, Int(Date().timeIntervalSince(since) * 1000))])) }
    static func notification(_ name: String, _ was: String) { shared.tell(.of(["notification": name, "was": was])) }
    static func call(video: Bool, seconds: Double, ended: String, people: Int, why: String? = nil) {
        shared.tell(.of(["call": video ? "video" : "audio", "ms": Int(seconds * 1000), "quality": "unknown", "ended": ended, "people": people, "why": why]))
    }
    static func crashed(starting: Bool, build: String?) { shared.tell(.of(["broke": "crash", "place": starting ? "start" : "running", "build": build])) }

    #if DEBUG
    /// For the tests: what would go out now.
    var waiting: [JSON] { did }
    #endif
}

// ---------- the card ----------

/// The one small card that asks, or tells. It is a part of the list and covers nothing; nothing moves the focus to it.
struct CountedCard: View {
    /// Whether it is really in front of them: nothing over it, and no call.
    var seen: Bool
    private var c = Counted.shared
    init(seen: Bool) { self.seen = seen }

    var body: some View {
        if let s = c.state, s.card != nil, s.text["card"].isObject {
            let t = s.text["card"]
            VStack(alignment: .leading, spacing: 10) {
                Text(verbatim: t.s("title")).type(Txt.label).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: t.s("text")).type(Txt.small).fixedSize(horizontal: false, vertical: true)
                    CountedMore(link: t["more"], spoken: t["spoken"].so("more"))
                }
                // The same size, the same weight and the same colour.
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 8) { button(t, false); button(t, true) }
                    VStack(spacing: 8) { button(t, false); button(t, true) }
                }
                .disabled(c.busy)
            }
            .padding(14).frame(maxWidth: .infinity, alignment: .leading)
            .background(Ui.raised, in: Shapes.container)
            .overlay { Shapes.container.strokeBorder(Ui.border) }
            .padding(.horizontal, 10).padding(.vertical, 8)
            .accessibilityElement(children: .contain)
            .task(id: "\(s.card ?? "")\(seen)\(s.counting)") {
                guard s.card == "tell", seen, !s.counting else { return }
                try? await Task.sleep(for: .seconds(4))
                if !Task.isCancelled { await c.shown() }
            }
        } else if let said = c.said {
            Text(verbatim: said).type(Txt.small).fixedSize(horizontal: false, vertical: true)
                .padding(14).frame(maxWidth: .infinity, alignment: .leading)
                .transition(.opacity)
        }
    }

    private func button(_ t: JSON, _ yes: Bool) -> some View {
        Button { Task { await c.answer(yes) } } label: {
            Text(verbatim: t.s(yes ? "yes" : "no")).type(Txt.label).lineLimit(1).fixedSize()
                .padding(.horizontal, 10).frame(maxWidth: .infinity).frame(height: Fit.pointer ? 32 : 44)
                .background(Ui.muted, in: Shapes.control).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(t["spoken"].so(yes ? "yes" : "no") ?? t.s(yes ? "yes" : "no"))
    }
}

/// "What we'd see": a page of the same Beetle, in the browser.
struct CountedMore: View {
    var link: JSON
    var spoken: String?
    @Environment(\.openURL) private var open
    var body: some View {
        if let words = link.so("text"), let at = link.so("link"), at.hasPrefix("/"), let url = URL(string: Api.shared.base + at) {
            Button { open(url) } label: { Text(verbatim: words).type(Txt.small.color(Ui.accentStrong)).padding(.vertical, Fit.pointer ? 0 : 6).contentShape(Rectangle()) }
                .buttonStyle(.plain).accessibilityLabel(spoken ?? words).accessibilityAddTraits(.isLink)
        }
    }
}

// ---------- Settings → Privacy ----------

/// The three rows about counting, in the server's words; nothing where nothing is counted.
struct CountedPart: View {
    private var c = Counted.shared
    @State private var asking = false
    @State private var busy = false
    #if os(iOS)
    @State private var file: CountedFile?
    #endif
    init() {}

    /// The section is there when there is something in it, and while that isn't known.
    static var has: Bool { Counted.shared.state?.rows != nil }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let s = c.state, let t = s.rows {
                Card {
                    VStack(alignment: .leading, spacing: 0) {
                        ListRow(t.s("title"), detail: t.s("about") + (s.byOrg ? "\n" + t.s("organization") : ""), divider: false, trailing: {
                            Toggler(t.s("title"), on: Binding(get: { s.on && !s.byOrg }, set: { on in set(on, t) })).disabled(s.byOrg || busy)
                        })
                        CountedMore(link: t["more"]).padding(.horizontal, 14).padding(.bottom, 10)
                        Ui.borderSubtle.frame(height: 1).padding(.leading, 14)
                        ListRow(t["copy"].s("title"), detail: t["copy"].so("about"), action: { copy() })
                        ListRow(t["remove"].s("title"), detail: t["remove"].so("about"), divider: false, action: { asking = true })
                    }
                }
                .padding(.top, 16)
                .alert(t["remove"].s("ask"), isPresented: $asking) {
                    Button(t["remove"].s("no"), role: .cancel) {}
                    Button(t["remove"].s("yes"), role: .destructive) { remove(t["remove"].s("done")) }
                }
            }
        }
        .task { try? await c.read() }
        #if os(iOS)
        .sheet(item: $file) { f in ChatShare(items: [f.url]).presentationDetents([.medium, .large]) }
        #endif
    }

    private func set(_ on: Bool, _ t: JSON) {
        busy = true
        Task {
            do { try await c.turn(on: on); if let words = t.so(on ? "on" : "off") { Toast.show(words) } } catch { Toast.show(error.saying) }
            busy = false
        }
    }
    private func copy() {
        guard !busy else { return }
        busy = true
        Task {
            do {
                let url = try await c.copy()
                #if os(macOS)
                try await Keep.file(url, as: url.lastPathComponent)
                #else
                file = CountedFile(url: url)
                #endif
            } catch { Toast.show(error.saying) }
            busy = false
        }
    }
    private func remove(_ done: String) {
        Task { do { try await c.remove(); Toast.show(done) } catch { Toast.show(error.saying) } }
    }
}
#if os(iOS)
private struct CountedFile: Identifiable { let url: URL; var id: String { url.path } }
#endif

/// Among an organization's pages, for its owners alone: whether people there may share how they use Beetle.
struct CountedTeam: View {
    @State private var now: JSON?
    var body: some View {
        // (Not a Group: with nothing in it yet, it would never ask.)
        VStack(spacing: 0) {
            if let n = now, n.b("here") {
                Card {
                    VStack(alignment: .leading, spacing: 0) {
                        ListRow(n["text"].s("title"), detail: n["text"].so("about"), divider: false, trailing: {
                            Toggler(n["text"].s("title"), on: Binding(get: { n.b("on") }, set: { on in
                                Task { do { now = try await Api.shared.put("/api/measure/organization", .of(["on": on])); Toast.show(n["text"].s(on ? "on" : "off")) } catch { Toast.show(error.saying) } }
                            }))
                        })
                        CountedMore(link: n["text"]["more"]).padding(.horizontal, 14).padding(.bottom, 10)
                    }
                }
                .padding(.top, 20)
            }
        }
        .task { if Beetle.repo.me?.org?.role == .owner { now = try? await Api.shared.get("/api/measure/organization") } }
    }
}

// ---------- what differs between a Mac and a phone ----------

enum CountedWindow {
    @MainActor static var width: CGFloat? {
        #if os(macOS)
        Windows.mainWindow?.frame.width
        #else
        Windows.keyWindow?.bounds.width
        #endif
    }
    @MainActor static var dark: Bool {
        #if os(macOS)
        NSApp.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
        #else
        Windows.keyWindow?.traitCollection.userInterfaceStyle == .dark
        #endif
    }
}

/// Keeps iOS from stopping Beetle before the last of it went out.
@MainActor
private final class Hold {
    #if os(iOS)
    private var id = UIBackgroundTaskIdentifier.invalid
    static func begin() -> Hold { let h = Hold(); h.id = UIApplication.shared.beginBackgroundTask(withName: "beetle.counted") { MainActor.assumeIsolated { h.end() } }; return h }
    func end() { if id != .invalid { UIApplication.shared.endBackgroundTask(id); id = .invalid } }
    #else
    static func begin() -> Hold { Hold() }
    func end() {}
    #endif
}

/// Read out once, after what is being said, and the focus stays where it is.
private enum Speak {
    @MainActor static func calmly(_ words: String) {
        var s = AttributedString(words)
        s.accessibilitySpeechAnnouncementPriority = .low
        AccessibilityNotification.Announcement(s).post()
    }
}

/// That Beetle ended by itself the last time, as the system tells at the next start. Only that it did, and which Beetle it was.
private final class Crashes: NSObject, MXMetricManagerSubscriber {
    override init() { super.init(); MXMetricManager.shared.add(self) }
    func didReceive(_ payloads: [MXDiagnosticPayload]) {
        let builds = payloads.flatMap { $0.crashDiagnostics ?? [] }.map { $0.metaData.applicationBuildVersion }
        Task { @MainActor in for b in builds.prefix(5) { Counted.crashed(starting: false, build: b) } }
    }
    #if os(iOS)
    func didReceive(_ payloads: [MXMetricPayload]) {}
    #endif
}

// ---------- names (server/measure-names.json) ----------

extension Counted {
    /// A chat, by what it is with.
    static func screen(chat key: String) { screen(key.hasPrefix("s:") ? "chat" : Beetle.repo.item(key)?.isGroup == true ? "chat_group" : "chat_person") }
    static func name(_ r: OrgRoute) -> String {
        switch r.section {
        case .overview: "organization"
        case .members: r.at == nil ? "org_people" : "org_person"
        case .teams: r.at == nil ? "org_teams" : "org_team"
        case .silicons: "org_silicons"
        case .home: "org_home"
        case .invites: "org_invites"
        case .activity: "org_activity"
        case .profile, .guests, .security, .owners, .leave: "org_settings"
        }
    }
    static func name(_ p: BeginPage) -> String {
        switch p {
        case .choose, .orgs, .add, .welcome: "start"
        case .make: "org_new"
        case .invited: "invite"
        case .join: "join"
        }
    }
    static func control(_ a: ChatAct) {
        switch a {
        case .reply: control("message.reply")
        case .copy: control("message.copy")
        case .forward: control("message.forward")
        case .edit: control("message.edit")
        case .pin, .unpin: control("message.pin")
        case .select: control("message.select")
        case .info, .inspect, .edits: control("message.info")
        case .delete: control("message.delete")
        case .reactions, .react: control("message.react")
        case .pack: control("composer.sticker")
        }
    }
}
