import SwiftUI
import Observation

/// The app's parts, made once per process.
@MainActor
enum Beetle {
    static let store = SessionStore.shared
    static let prefs = Prefs.shared
    static let drafts = Drafts.shared
    static let api = Api.shared
    static let repo = Repo()
    static let nav = Nav()
    static let notifier = Notifier()
    static let phone = Phone()
    static let calls = Calls()
    /// Whether the app is on screen now.
    static var foreground = false
}

/// Everything the app shows that is not one chat: who is signed in, their list of chats, what waits
/// for their answer, their Home, and Beetle's live feed while the app is open (server/feed.js).
@MainActor
@Observable
final class Repo {
    private(set) var signIn: SignIn? = SessionStore.shared.current
    private(set) var me: Me?
    private(set) var items: [RailItem] = []
    private(set) var railLoaded = false
    private(set) var railDM = false
    var railError: String?
    private(set) var invitations: [Invitation] = []
    private(set) var home: HomeView?
    private(set) var features = Features()
    private(set) var silicons: [SiliconSpec] = []

    /// This app's name for its feed, which Beetle uses to know which chat is on screen.
    let tab = "ios-" + UUID().uuidString.lowercased().prefix(8)
    @ObservationIgnored private var feed: Task<Void, Never>?
    @ObservationIgnored private var listeners: [UUID: AsyncStream<JSON>.Continuation] = [:]
    @ObservationIgnored private var onScreenCid: String?
    private(set) var focusedKey: String?

    var signedIn: Bool { signIn != nil }
    private var api: Api { Beetle.api }
    private var prefs: Prefs { Beetle.prefs }

    init() {
        // What was known last time shows at once; Beetle's answer replaces it a moment later.
        if signIn != nil {
            if let j = prefs.string("me_cache").flatMap(JSON.parse) { me = Me(j) }
            if let j = prefs.string("rail_cache").flatMap(JSON.parse) { items = Rail(j).items }
        }
    }

    /// Reads everything the app opens on: who this is, their chats, Home and silicons.
    @discardableResult
    func load() async -> Bool {
        let j: JSON
        do { j = try await api.get("/api/me") } catch {
            railError = error.saying
            return false
        }
        let me = Me(j)
        guard me.account != nil else { return false }
        self.me = me
        prefs.set(j.text, "me_cache")
        Task { await loadRail() }
        Task { await loadInbox() }
        Task { await loadSilicons() }
        Task { if let f = try? await api.get("/api/chat/features") { features = Features(f) } }
        if me.member { Task { await loadHome() } }
        return true
    }

    func loadRail() async {
        do {
            let j = try await api.get("/api/rail")
            let r = Rail(j)
            setItems(r.items)
            railLoaded = true
            railDM = r.dm
            railError = nil
            prefs.set(j.text, "rail_cache")
        } catch {
            // Never blank a list on a failed refresh: what was there stays.
            railLoaded = true
            if !(error is CancellationError) { railError = error.saying }
        }
    }

    func loadInbox() async {
        if let j = try? await api.get("/api/inbox") { invitations = j.list("invitations", Invitation.init) }
    }

    @discardableResult
    func loadHome() async -> HomeView? {
        guard let j = try? await api.get("/api/home") else { return nil }
        let h = HomeView(j)
        home = h
        return h
    }

    func loadSilicons() async {
        if let j = try? await api.get("/api/silicons") { silicons = j.list("items", SiliconSpec.init) }
    }

    /// The carbon still has to set up their Home (the same test the desktop makes).
    var needsHome: Bool {
        guard let me, let home else { return false }
        let own = silicons.contains { $0.owner == me.account?.id }
        return me.member && !home.ready && !own
    }

    func item(_ key: String) -> RailItem? { items.first { $0.key == key } }

    private func setItems(_ new: [RailItem]) {
        if new != items { items = new }
    }

    // ---------- the live feed ----------

    /// Every event of the feed, for whoever wants it (an open chat, calls), for as long as it is read.
    func events() -> AsyncStream<JSON> {
        AsyncStream { c in
            let id = UUID()
            listeners[id] = c
            c.onTermination = { _ in Task { @MainActor in self.listeners[id] = nil } }
        }
    }

    /// Follows the feed while the app is on screen; `stopFeed` when it leaves.
    func startFeed() {
        guard feed == nil, signedIn else { return }
        feed = Task { [weak self] in
            guard let self else { return }
            for await ev in api.stream("/api/feed?tab=\(tab)") {
                if Task.isCancelled { break }
                await onFeed(ev)
            }
        }
    }

    func stopFeed() {
        feed?.cancel()
        feed = nil
    }

    private func onFeed(_ ev: JSON) async {
        switch ev.type {
        case "_open":
            if let cid = onScreenCid { await focusNow(cid) }
        case "hello":
            Task { await loadRail() }
            Task { await loadInbox() }
        case "phone":
            // A silicon sent this phone something, or changed its places or rules.
            Task { await Beetle.phone.sync() }
        case "rail":
            if ev["item"].isObject { upsert(RailItem(ev["item"])) }
        case "rail.gone":
            if let k = ev.so("key") { items.removeAll { $0.key == k } }
        case "invitations":
            if let list = ev["items"].arrayOrNil { invitations = list.map(Invitation.init) }
        case "status":
            if let handle = ev.so("handle") {
                let state = ev["status"].so("state")
                items = items.map { var i = $0; if i.handle == handle { i.state = state }; return i }
            }
        case "message":
            // The list's own item arrives as `rail` too; until then the newest line moves the chat up.
            if let key = ev.so("key"), ev["entry"].isObject {
                let entry = Entry(ev["entry"])
                if entry.bubbly, let i = items.firstIndex(where: { $0.key == key }) {
                    var item = items[i]
                    if !(entry.mine || key == focusedKey) && !entry.changed { item.unread += 1 }
                    item.last = Last(text: entry.text.isBlank ? entry.label : entry.text, at: entry.at, from: entry.from, mine: entry.mine)
                    item.at = entry.at ?? item.at
                    var rest = items
                    rest.remove(at: i)
                    withAnimation(.snappy(duration: 0.3)) { items = [item] + rest }
                }
            }
        default: break
        }
        for l in listeners.values { l.yield(ev) }
    }

    private func upsert(_ item: RailItem) {
        var rest = items.filter { $0.key != item.key }
        rest.append(item)
        rest.sort { ($0.at ?? "") > ($1.at ?? "") }
        withAnimation(.snappy(duration: 0.3)) { items = rest }
    }

    /// Which chat is on screen: Beetle marks what arrives there read, and the phone shows no notification for it.
    func focus(_ key: String?, cid: String?) {
        focusedKey = key
        onScreenCid = cid
        if let key { readHere(key) }
        Task { await focusNow(cid) }
    }

    /// Read from outside the chat (a notification's "Mark as read"): the list stops counting it.
    func readHere(_ key: String) {
        guard let i = items.firstIndex(where: { $0.key == key }), items[i].unread != 0 else { return }
        items[i].unread = 0
    }

    /// How many chats' worth of unread messages there are, for the app's badge.
    var unread: Int { items.reduce(0) { $0 + $1.unread } }

    private func focusNow(_ cid: String?) async {
        _ = try? await api.post("/api/feed/\(tab)/focus", .of(["cid": cid]))
    }

    // ---------- signing in and out ----------

    /// Takes the one-time code Beetle handed back after Silicon Accounts, with this phone's secret half.
    func redeem(code: String, verifier: String) async throws -> Bool {
        let r = try await api.post("/api/auth/app/redeem", .of(["code": code, "verifier": verifier]))
        guard let sid = r.so("sid") else { return false }
        let s = SignIn(base: Config.baseURL, sid: sid, accountId: r["account"].s("id"))
        Beetle.store.save(s)
        signIn = s
        return await load()
    }

    #if DEBUG
    /// A sign-in that was not redeemed from a code (a development Beetle has none).
    func adopt(_ s: SignIn) { Beetle.store.save(s); signIn = s }
    #endif

    func signOut() async {
        _ = try? await api.delete("/api/phone/devices/\(prefs.deviceId.enc)")
        _ = try? await api.post("/api/auth/logout")
        Beetle.phone.forget()
        forget()
    }

    /// Forgets everything of the sign-in on this phone (it ended, or the carbon signed out).
    func forget() {
        stopFeed()
        Beetle.store.clear()
        signIn = nil
        prefs.clearForSignOut()
        Beetle.drafts.clearAll()
        me = nil
        items = []
        railLoaded = false
        railError = nil
        invitations = []
        home = nil
        silicons = []
        Beetle.nav.reset()
        AppHooks.signedOut()
    }
}

/// Where the carbon is in the app.
enum Screen: Hashable {
    case chat(String)
    case newChat
    /// Making a silicon; with `resume`, finishing one that was made and never deployed.
    case newSilicon(resume: String?)
    case usage
    case settings
    case phoneTools
    case homeSetup
    case info(String)
    /// What another app shared, waiting for the chat it goes to.
    case shareTo
}

/// A plain back stack on top of the list of chats: each page on top of the one it was opened from.
@MainActor
@Observable
final class Nav {
    var path: [Screen] = []

    var top: Screen? { path.last }

    func go(_ s: Screen) {
        if path.last == s { return }
        // Opening a page that is already open somewhere below goes back to it.
        if let at = path.firstIndex(of: s) { path.removeSubrange((at + 1)...); return }
        path.append(s)
    }

    /// Opens a chat on top of the list, whatever was open.
    func openChat(_ key: String) {
        if path == [.chat(key)] { return }
        path = [.chat(key)]
    }

    /// A silicon's chat, or the page that finishes one that was never deployed.
    func openSilicon(_ key: String, unfinished: Bool) {
        if unfinished { go(.newSilicon(resume: String(key.dropFirst(2)))) } else { go(.chat(key)) }
    }

    func back() { if !path.isEmpty { path.removeLast() } }
    func reset() { path = [] }
}

/// A line that comes up from the bottom for a moment: what Android says with a toast.
@MainActor
@Observable
final class Toast {
    static let shared = Toast()
    private(set) var text: String?
    @ObservationIgnored private var hide: Task<Void, Never>?

    static func show(_ text: String) { shared.show(text) }

    func show(_ text: String) {
        hide?.cancel()
        withAnimation(.snappy(duration: 0.25)) { self.text = text }
        hide = Task {
            try? await Task.sleep(nanoseconds: UInt64(min(5.0, 2.0 + Double(text.count) * 0.04) * 1_000_000_000))
            if !Task.isCancelled { withAnimation(.easeOut(duration: 0.25)) { self.text = nil } }
        }
    }
}
