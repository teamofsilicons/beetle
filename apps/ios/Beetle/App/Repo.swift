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
    static let here = Here()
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
    private(set) var hidden: [RailItem] = []
    private var pendingPreviews: [String: String] = [:]
    @ObservationIgnored private var railRead = 0
    @ObservationIgnored private var railRevision = 0
    private(set) var railLoaded = false
    private(set) var railDM = false
    var railError: String?
    private(set) var invitations: [Invitation] = []
    private(set) var home: HomeView?
    private(set) var features = Features()
    /// Beetle has said what it can do here (before that, nothing extra is offered).
    private(set) var featuresKnown = false
    /// Beetle was asked for all this since the app started, or this carbon signed in.
    @ObservationIgnored private(set) var asked = false
    private(set) var silicons: [SiliconSpec] = []

    /// This app's name for its feed, which Beetle uses to know which chat is on screen.
    let tab = "ios-" + UUID().uuidString.lowercased().prefix(8)
    @ObservationIgnored private var feed: Task<Void, Never>?
    @ObservationIgnored private var listeners: [UUID: AsyncStream<JSON>.Continuation] = [:]
    @ObservationIgnored private var onScreenCid: String?
    private(set) var focusedKey: String?
    /// The chats on screen, the last one looked at last: more than one only with more windows (iPad).
    @ObservationIgnored private var onScreen: [(key: String, cid: String?)] = []
    func showing(_ key: String) -> Bool { focusedKey == key || onScreen.contains { $0.key == key } }
    /// It is on screen, with somebody there: what comes in it is read. (Not one left open on a desk.)
    func seeing(_ key: String) -> Bool { Beetle.foreground && showing(key) && Beetle.here.attended }

    var signedIn: Bool { signIn != nil }
    private var api: Api { Beetle.api }
    private var prefs: Prefs { Beetle.prefs }

    init() {
        // What was known last time shows at once; Beetle's answer replaces it a moment later.
        if signIn != nil {
            if let j = prefs.string("me_cache").flatMap(JSON.parse) { me = Me(j) }
            if let j = prefs.string("rail_cache").flatMap(JSON.parse) {
                let r = Beetle.drafts.restoringPreviews(in: Rail(j))
                items = r.items
                hidden = r.hidden
                railDM = r.dm
            }
        }
    }

    /// Reads everything the app opens on: who this is, their chats, Home and silicons.
    @discardableResult
    func load() async -> Bool {
        asked = true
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
        Task { if let f = try? await api.get("/api/chat/features") { features = Features(f) }; featuresKnown = true }
        if me.member { Task { await loadHome() } }
        return true
    }

    /// `missed`: the feed was cut off and is back. What came meanwhile is told of, where no push does it.
    func loadRail(missed: Bool = false) async {
        guard let owner = signIn else { return }
        railRead += 1
        let read = railRead
        do {
            var version = railRevision
            var asked = Date()
            var j = try await api.get("/api/rail")
            // A feed event overtook this snapshot. Retry once to include both changes.
            if read == railRead && version != railRevision {
                version = railRevision
                asked = Date()
                j = try await api.get("/api/rail")
            }
            guard owner == signIn, read == railRead, version == railRevision || !railLoaded else { return }
            let r = Rail(j)
            if r.stale {
                let previous = Dictionary((items + hidden).map { ($0.key, $0) }, uniquingKeysWith: { first, _ in first })
                setItems(r.items.map { $0.keepingPreview(of: previous[$0.key]) }.sorted(by: RailItem.precedes))
                hidden = r.hidden.map { $0.keepingPreview(of: previous[$0.key]) }
            } else {
                let news = missed && railLoaded && !Beetle.phone.pushes ? Self.news(in: r.items, since: items) : []
                setItems(r.items)
                hidden = r.hidden
                Beetle.notifier.sweep(items + hidden, asked: asked)
                if !news.isEmpty { Task { for i in news { await Beetle.notifier.tell(i) } } }
                prefs.set(Rail.cache(j).text, "rail_cache")
                ChatModel.refreshDrafts(in: items + hidden)
            }
            if let list = r.invitations { invitations = list; asksWithRail = true }
            saveMuted()
            railLoaded = true
            railDM = r.dm
            railError = nil
        } catch {
            guard read == railRead else { return }
            // Never blank a list on a failed refresh: what was there stays.
            railLoaded = true
            if !(error is CancellationError) { railError = error.saying }
        }
    }

    /// The chats with a message that is new and unread since the list was `old`.
    static func news(in list: [RailItem], since old: [RailItem]) -> [RailItem] {
        let was = Dictionary(old.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a })
        return list.filter { i in
            guard let last = i.last, i.unread > 0, !last.mine, !i.muted, !i.request else { return false }
            return (last.at ?? "") > (was[i.key]?.last?.at ?? "")
        }
    }

    /// The list of chats brings what waits for an answer with it: then `/api/inbox`, which has only
    /// what Silicon DM itself holds back, is not asked.
    @ObservationIgnored private var asksWithRail = false
    func loadInbox() async {
        if !asksWithRail, let j = try? await api.get("/api/inbox"), !asksWithRail { invitations = j.list("invitations", Invitation.init) }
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

    /// The Home has an AI account in it, signed in or not: it is past its first setup, and its own
    /// page (in a sheet) is where accounts are added, signed in again, renamed and removed.
    var homeHasAccounts: Bool { home?.providers.contains { !$0.accounts.isEmpty } == true }

    /// A chat of the list, or the chat of someone who waits for an answer.
    func item(_ key: String) -> RailItem? { items.first { $0.key == key } ?? request(key)?.item }
    /// Who asked to talk in this chat and has no answer yet: it is read without telling them.
    func request(_ key: String) -> Invitation? { key.hasPrefix("c:") ? invitations.first { $0.kind == "request" && $0.cid == String(key.dropFirst(2)) } : nil }

    func draftPreview(for item: RailItem) -> String? {
        if let local = pendingPreviews[item.key] { return local.nilIfBlank }
        return item.draftPreview
    }

    /// Local changes win over snapshots until DM acknowledges them. An acknowledged
    /// change also updates the list immediately, even if the feed has disconnected.
    func draftChanged(_ key: String, state: DraftState) {
        pendingPreviews[key] = state.pendingPreview
        guard state.change == nil else { return }
        let preview = state.draft?.preview
        func update(_ list: inout [RailItem]) {
            guard let index = list.firstIndex(where: { $0.key == key }),
                  list[index].draftVersion != state.version || list[index].draftPreview != preview else { return }
            list[index].draftPreview = preview
            list[index].draftVersion = state.version
            railRevision += 1
        }
        update(&items)
        update(&hidden)
    }

    /// One of the silicons the carbon can open, as Beetle last described it.
    func silicon(_ handle: String) -> SiliconSpec? { silicons.first { $0.handle == handle } }

    /// Beetle's newest word on a silicon (read again, or its answer to a change).
    func took(_ s: SiliconSpec) {
        guard !s.handle.isEmpty else { return }
        if let i = silicons.firstIndex(where: { $0.handle == s.handle }) { if silicons[i] != s { silicons[i] = s } } else { silicons.append(s) }
    }

    /// What a silicon's state will be once Beetle has done what was asked (paused, starting): shown
    /// before it answers, on its page and in the list. Beetle's answer, or `took` with what was
    /// there, replaces it.
    func expect(_ handle: String, state: String?) {
        if let i = silicons.firstIndex(where: { $0.handle == handle }) {
            var s = silicons[i]
            var status = s.status ?? SiliconStatus(.null)
            status.state = state
            s.status = status
            silicons[i] = s
        }
        if items.contains(where: { $0.handle == handle && $0.state != state }) {
            items = items.map { var i = $0; if i.handle == handle { i.state = state }; return i }
        }
    }

    /// A silicon was removed: it leaves the list of chats with everything kept of it.
    func dropped(silicon handle: String) {
        silicons.removeAll { $0.handle == handle }
        withAnimation(.snappy(duration: 0.25)) { items.removeAll { $0.key == "s:\(handle)" } }
        saveMuted()
    }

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
        guard feed == nil, let owner = signIn else { return }
        feed = Task { [weak self] in
            guard let self else { return }
            var disconnected = false
            for await ev in api.stream("/api/feed?tab=\(tab)&says=1") {
                if Task.isCancelled || owner != signIn { break }
                if ev.type == "_disconnected" { disconnected = true; cutOff = true }
                if ev.type == "_open" && disconnected {
                    disconnected = false
                    ChatModel.resumeDrafts()
                }
                await onFeed(ev)
            }
        }
    }

    func stopFeed() {
        feed?.cancel()
        feed = nil
        cutOff = false
        Beetle.here.closed()
    }

    /// The feed was lost with Beetle open, and what came meanwhile is not known yet.
    @ObservationIgnored private var cutOff = false

    private func onFeed(_ ev: JSON) async {
        switch ev.type {
        case "hello":
            // Who is there first, then what they look at: a chat left open at an empty desk is not read.
            Beetle.here.opened()
            if onScreenCid != nil { tellFocus() }
            let missed = cutOff
            cutOff = false
            Task { await loadRail(missed: missed) }
            Task { await loadInbox() }
        case "attention": Beetle.here.heard(ev)
        case "doings": AtWork.shared.whole(ev["doings"])
        case "doing":
            if let handle = ev.so("handle") { AtWork.shared.heard(handle, ev["doing"]) }
        case "computer":
            // Something changed in what silicons do on the carbon's computers.
            Task { await Computers.shared.load() }
        case "phone":
            // A silicon sent this phone something, or changed its places or rules.
            Task { await Beetle.phone.sync() }
        case "rail":
            railRevision += 1
            if ev["item"].isObject {
                let next = RailItem(ev["item"])
                upsert(ev.b("stale") ? next.keepingPreview(of: item(next.key)) : next)
                if !ev.b("stale") {
                    ChatModel.refreshDrafts(in: [next])
                    if next.unread == 0 { Beetle.notifier.clearChat(next.key) }
                }
            }
        case "rail.gone":
            railRevision += 1
            if let k = ev.so("key") { items.removeAll { $0.key == k }; Beetle.notifier.clearChat(k) }
        case "rail.hidden":
            railRevision += 1
            hidden = ev.list("items", RailItem.init)
            ChatModel.refreshDrafts(in: hidden)
            saveMuted()
        case "invitations":
            if let list = ev["items"].arrayOrNil { invitations = list.map(Invitation.init) }
        case "status":
            if let handle = ev.so("handle") {
                let state = ev["status"].so("state")
                AtWork.shared.heard(handle, status: ev["status"])
                if items.contains(where: { $0.handle == handle && $0.state != state }) {
                    items = items.map { var i = $0; if i.handle == handle { i.state = state }; return i }
                }
                // Its own page reads the same word: "Starting" becomes "Running" there too, unasked.
                if ev["status"].isObject, let i = silicons.firstIndex(where: { $0.handle == handle }) {
                    var s = silicons[i]
                    s.status = SiliconStatus(ev["status"])
                    s.raw = s.raw.merging(["status": ev["status"]])
                    if silicons[i] != s { silicons[i] = s }
                }
            }
        case "message":
            // The list's own item arrives as `rail` too; until then the newest line moves the chat up.
            if let key = ev.so("key"), ev["entry"].isObject {
                let entry = Entry(ev["entry"])
                if entry.bubbly, !entry.changed, let i = items.firstIndex(where: { $0.key == key }),
                   (entry.at ?? "") >= (items[i].last?.at ?? "") {
                    railRevision += 1
                    var item = items[i]
                    // Beetle says which were seen; an older one doesn't.
                    let seen = ev.b("seen") || !Beetle.here.knows && seeing(key)
                    if !(entry.mine || seen) && !entry.changed { item.unread += 1 }
                    item.last = Last(text: entry.text.isBlank ? entry.label : entry.text, at: entry.at, from: entry.from, mine: entry.mine)
                    item.at = entry.at ?? item.at
                    upsert(item)
                    // Its chat is open here with nobody at it: a push tells of it, or else this does.
                    if !(entry.mine || seen), Beetle.foreground, showing(key), !Beetle.phone.pushes { Task { await Beetle.notifier.tell(item) } }
                }
            }
        default: break
        }
        for l in listeners.values { l.yield(ev) }
    }

    // ---------- a chat that listed itself ----------

    /// "Accept": the chat is kept, and Beetle answers its item, no longer a request.
    func keep(_ item: RailItem) async throws {
        guard let cid = item.cid else { return }
        upsert(ChatAsked.kept(try await api.post("/api/rail", .of(["cid": cid])), was: item))
    }

    /// "Decline": the chat leaves the list, and does not list itself again.
    func remove(chat key: String) async throws {
        try await api.request("DELETE", "/api/rail/\(key.enc)", .of([:]))
        withAnimation(.snappy(duration: 0.3)) { items.removeAll { $0.key == key } }
    }

    /// A chat taken off the list the moment it is removed or left, before Beetle has answered;
    /// `put(back:)` when Beetle would not.
    func hide(_ key: String) {
        withAnimation(.snappy(duration: 0.3)) { items.removeAll { $0.key == key } }
    }

    func put(back item: RailItem) { upsert(item) }

    func pin(_ item: RailItem, _ on: Bool, target: RailItem? = nil) {
        if let target, let from = items.firstIndex(where: { $0.key == item.key }),
           let to = items.firstIndex(where: { $0.key == target.key }) {
            var list = items
            list.insert(list.remove(at: from), at: to)
            for i in list.indices where list[i].pin != nil { list[i].pin = i + 1 }
            items = list
        }
        change(item, "pin", .of(["pinned": on, "target": target?.key]))
    }

    func setHidden(_ item: RailItem, _ on: Bool) {
        change(item, "hidden", .of(["hidden": on]))
    }

    private func change(_ item: RailItem, _ setting: String, _ value: JSON) {
        Task {
            do {
                try await api.put("/api/rail/\(item.key.enc)/\(setting)", value)
            } catch { Feel.warn(); Toast.show(error.saying) }
            await loadRail()
        }
    }

    // ---------- mute ----------

    /// Mutes a chat, or lets it be heard again: shown at once, and put back if Beetle would not.
    /// After that the list's own news of the chat (`rail`) is what holds.
    func mute(_ key: String, _ on: Bool) {
        guard let i = items.firstIndex(where: { $0.key == key }), items[i].muted != on else { return }
        withAnimation(.snappy(duration: 0.2)) { items[i].muted = on }
        saveMuted()
        if on { Beetle.notifier.clearChat(key); Working.answered(key: key) }
        Task {
            do { try await api.put("/api/rail/\(key.enc)/mute", .of(["muted": on])) } catch {
                if let i = items.firstIndex(where: { $0.key == key }) { withAnimation(.snappy(duration: 0.2)) { items[i].muted = !on } }
                saveMuted()
                Feel.warn()
                Toast.show(error.saying)
            }
        }
    }

    func muted(_ key: String) -> Bool { item(key)?.muted == true }

    /// Which chats are muted, where what shows a notification can read it without the app
    /// (the notification extension): nothing is shown or sounded for those.
    private func saveMuted() { MutedChats.save(items.filter(\.muted).map(\.key) + hidden.map(\.key)) }

    /// An invitation was answered: it leaves the list at once. Beetle's refusal puts it back.
    func answer(_ inv: Invitation, _ how: String, then: (() -> Void)? = nil) {
        guard let at = invitations.firstIndex(where: { $0.id == inv.id }) else { return }
        let owner = signIn
        withAnimation(.snappy(duration: 0.22)) { invitations.remove(at: at) }
        Task {
            guard owner == signIn else { return }
            do {
                let got = try await api.post("/api/chat-invitations/\(inv.kind)/\(inv.invitationId.enc)/\(how)")
                guard owner == signIn else { return }
                await loadInbox()
                await loadRail()
                then?()
                // Someone who isn't saved yet: they may be, under their own name.
                if how == "accept", features.contacts, let who = got.opt("contact", Who.init) { Contacts.shared.offer(who) }
            } catch {
                guard owner == signIn else { return }
                if !invitations.contains(where: { $0.id == inv.id }) {
                    withAnimation(.snappy(duration: 0.22)) { invitations.insert(inv, at: min(at, invitations.count)) }
                }
                Feel.warn()
                Toast.show(error.saying, again: { self.answer(inv, how, then: then) })
            }
        }
    }

    /// A message went out in `key`'s chat: writing in a chat that listed itself keeps it, and answers a request.
    func wrote(in key: String) {
        if let inv = request(key) {
            withAnimation(.snappy(duration: 0.22)) { invitations.removeAll { $0.id == inv.id } }
            Task { await loadInbox(); await loadRail() }
        }
        if let i = items.firstIndex(where: { $0.key == key }), items[i].request { items[i].request = false }
    }

    private func upsert(_ item: RailItem) {
        var rest = items.filter { $0.key != item.key }
        rest.append(item)
        rest.sort(by: RailItem.precedes)
        withAnimation(.snappy(duration: 0.3)) { items = rest }
        saveMuted()
    }

    /// Which chat is on screen: Beetle marks what arrives there read, and the phone shows no notification for it.
    func focus(_ key: String?, cid: String?) {
        if let key { onScreen.removeAll { $0.key == key }; onScreen.append((key, cid)) } else { onScreen = [] }
        focusedKey = key
        onScreenCid = cid
        if let key { readHere(key) }
        tellFocus()
    }

    /// That chat is no longer on screen: the one still in another window, if any, is what is looked at.
    func left(_ key: String) {
        onScreen.removeAll { $0.key == key }
        guard focusedKey == key else { return }
        if let other = onScreen.last { focus(other.key, cid: other.cid) } else { focus(nil, cid: nil) }
    }

    /// A silicon with the face its chat has here. Ring names it with neither the picture nor the seed Beetle draws it from.
    func faced(_ who: Who) -> Who { Self.faced(who, in: items) }
    nonisolated static func faced(_ who: Who, in items: [RailItem]) -> Who {
        guard who.isSilicon, let own = items.first(where: { !$0.isGroup && $0.accountId == who.id })?.who else { return who }
        var w = who
        w.pfp = own.pfp; w.seed = own.seed; w.uuid = own.uuid ?? who.uuid
        return w
    }

    /// Read from outside the chat (a notification's "Mark as read"): the list stops counting it.
    func readHere(_ key: String) {
        guard let i = items.firstIndex(where: { $0.key == key }), items[i].unread != 0 else { return }
        items[i].unread = 0
    }

    /// How many unread messages there are, for the app's badge. A muted chat's are not counted.
    var unread: Int { items.reduce(0) { $0 + ($1.muted ? 0 : $1.unread) } }

    /// Tells Beetle which chat is looked at: none while another app is in front, or the phone is locked.
    func tellFocus() { focusing.say() }
    func focusTold() async { await focusing.said() }
    @ObservationIgnored private lazy var focusing = Latest { [weak self] in
        guard let self else { return }
        await Beetle.here.told()
        _ = try? await api.post("/api/feed/\(tab)/focus", .of(["cid": Beetle.foreground ? onScreenCid : nil]))
    }

    // ---------- signing in and out ----------

    /// Takes the one-time code Beetle handed back after Silicon Accounts, with this phone's secret half.
    func redeem(code: String, verifier: String) async throws -> Bool {
        let r = try await api.post("/api/auth/app/redeem", .of(["code": code, "verifier": verifier]))
        guard let sid = r.so("sid") else { return false }
        let s = SignIn(base: Endpoints.backend, sid: sid, accountId: r["account"].s("id"))
        let old = signIn
        // Somebody else: what the phone holds of the last one goes first, as when signing out.
        if let old, old.owner != s.owner { await signOut() }
        Beetle.store.save(s)
        signIn = s
        guard await load() else { return false }
        // The same carbon, signed in again: everything open stays as it is, drafts and all, and goes
        // on under the new session. The old one is ended.
        if let old, old.owner == s.owner {
            stopFeed()
            AppHooks.again()
            if old.sid != s.sid { Task { await api.leave(old) } }
        }
        return true
    }

    #if DEBUG
    /// A sign-in that was not redeemed from a code (a development Beetle has none).
    func adopt(_ s: SignIn) { if signIn != s { stopFeed() }; Beetle.store.save(s); signIn = s }
    #endif

    func signOut() async {
        _ = try? await api.delete("/api/phone/devices/\(prefs.deviceId.enc)")
        _ = try? await api.post("/api/auth/logout")
        Beetle.phone.forget()
        Beetle.drafts.clearAll()
        forget()
    }

    /// Forgets everything of the sign-in on this phone (it ended, or the carbon signed out).
    func forget() {
        stopFeed()
        Beetle.store.clear()
        signIn = nil
        asked = false
        prefs.clearForSignOut()
        me = nil
        railRead += 1
        items = []
        hidden = []
        pendingPreviews = [:]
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
    case newChat, newGroup
    /// Making a silicon; with `resume`, finishing one that was made and never deployed.
    case newSilicon(resume: String?)
    case usage
    case settings
    case phoneTools
    /// The carbon's computers, a terminal or job on one of them (by its id), and what silicons did there.
    case computers
    case terminal(String)
    case computerLog
    /// Another device's own page in Phone tools (by its id among the devices).
    case device(String)
    case homeSetup
    case info(String)
    /// A chat's files, links and audio; what is pinned in it; and finding a message in it.
    case shared(String)
    case pins(String)
    case search(String)
    /// A silicon's logs, and the parts of its settings (by its handle).
    case logs(String)
    case siliconModels(String)
    case siliconApps(String)
    case siliconDetails(String)
    case siliconMinds(String)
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

    /// A chat at one of its messages: from a search, a pin or a list of files.
    func openChat(_ key: String, at e: Entry) {
        ChatModel.of(key).goal = ChatGoal(id: e.id, entry: e)
        if let at = path.firstIndex(of: .chat(key)) { path.removeSubrange((at + 1)...) } else { path = [.chat(key)] }
    }

    /// A silicon's chat, or the page that finishes one that was never deployed.
    func openSilicon(_ key: String, unfinished: Bool) {
        // In place of what is open: beside the list (iPad) a chat would otherwise pile up on the one before.
        if unfinished { let s = Screen.newSilicon(resume: String(key.dropFirst(2))); if path != [s] { path = [s] } } else { openChat(key) }
    }

    func back() { if !path.isEmpty { path.removeLast() } }

    /// The search box over the chats has the keyboard.
    var finding = false
    /// To the list, with the keyboard in its search box.
    func find() { if !wide { path = [] }; finding = true }
    /// The list is beside what is open, not under it.
    var wide = false

    /// The chat after (or before) the one open, going round at the ends; the first when none is.
    nonisolated static func beside(_ now: Screen?, in keys: [String], by: Int) -> String? {
        guard !keys.isEmpty else { return nil }
        guard case .chat(let k)? = now, let i = keys.firstIndex(of: k) else { return by > 0 ? keys.first : keys.last }
        return keys[((i + by) % keys.count + keys.count) % keys.count]
    }

    /// A page that is no more (its chat was removed) goes, with whatever was opened from it.
    func close(_ s: Screen) { if let at = path.firstIndex(of: s) { path.removeSubrange(at...) } }
    func reset() { path = [] }
}

/// A line that comes up from the bottom for a moment: what Android says with a toast.
@MainActor
@Observable
final class Toast {
    static let shared = Toast()
    private(set) var text: String?
    /// A button beside the words: "Try again" when what failed can simply be done again, "Undo" after a change.
    private(set) var again: (() -> Void)?
    private(set) var label = "Try again"
    @ObservationIgnored private var hide: Task<Void, Never>?

    static func show(_ text: String) { shared.show(text) }
    static func show(_ text: String, again: (() -> Void)?) { shared.show(text, again: again) }
    static func show(_ text: String, label: String, run: @escaping () -> Void) { shared.show(text, label: label, again: run) }

    func show(_ text: String, label: String = "Try again", again: (() -> Void)? = nil) {
        hide?.cancel()
        self.label = label
        withAnimation(.snappy(duration: 0.25)) { self.text = text; self.again = again }
        hide = Task {
            try? await Task.sleep(nanoseconds: UInt64((min(5.0, 2.0 + Double(text.count) * 0.04) + (again == nil ? 0 : 4)) * 1_000_000_000))
            if !Task.isCancelled { put() }
        }
    }

    /// "Try again" was pressed.
    func retry() {
        let run = again
        hide?.cancel()
        put()
        run?()
    }

    private func put() { withAnimation(.easeOut(duration: 0.25)) { text = nil; again = nil } }
}
