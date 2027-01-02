import SwiftUI
import Observation

/// Everything the app shows of one account that is not one chat: who they are, their list of chats, what waits
/// for their answer, their Home, and Beetle's live feed while the app is open (server/feed.js). There is one for each account
/// signed in here (`Each`); the one in use is `Beetle.repo`, and only that one follows the feed.
@MainActor
@Observable
final class Repo {
    let owner = SessionStore.shared.owner
    var signIn: SignIn? { SessionStore.shared.of(owner) }
    private(set) var me: Me?
    private(set) var items: [RailItem] = []
    private(set) var hidden: [RailItem] = []
    private var pendingPreviews: [String: String] = [:]
    @ObservationIgnored private var railRead = 0
    @ObservationIgnored private var railRevision = 0
    private(set) var railLoaded = false
    private(set) var railDM = false
    var railError: String?
    private(set) var invitations: [Invitation] = [] {
        // Someone whose chat is open turns out to wait in Requests: it is read without telling them.
        didSet { if onScreenCid != nil, let key = focusedKey, request(key) != nil { onScreenCid = nil; tellFocus() } }
    }
    private(set) var home: HomeView?
    private(set) var features = Features()
    /// Beetle has said what it can do here (before that, nothing extra is offered).
    private(set) var featuresKnown = false
    /// Beetle was asked for all this since the app started, or this carbon signed in.
    @ObservationIgnored private(set) var asked = false
    /// Beetle has answered who this is and what it can do here; until then both are asked again.
    @ObservationIgnored private(set) var settled = false
    private(set) var silicons: [SiliconSpec] = []
    /// Beetle has said which there are since this account was opened.
    private(set) var siliconsKnown = false

    /// This app's name for its feed, which Beetle uses to know which chat is on screen.
    /// The same one whichever account shows: it is this app that is looked at.
    static let tab = Device.tag + UUID().uuidString.lowercased().prefix(8)
    var tab: String { Self.tab }
    @ObservationIgnored private var feed: Task<Void, Never>?
    @ObservationIgnored private var feedID: UUID?
    @ObservationIgnored private var listeners: [UUID: AsyncStream<JSON>.Continuation] = [:]
    @ObservationIgnored private var onScreenCid: String?
    private(set) var focusedKey: String?
    /// The chats on screen, the last one looked at last: more than one only with more windows.
    @ObservationIgnored private var onScreen: [(key: String, cid: String?)] = []
    func showing(_ key: String) -> Bool { focusedKey == key || onScreen.contains { $0.key == key } }
    /// It is on screen, with somebody there: what comes in it is read. (Not one left open on a desk.)
    func seeing(_ key: String) -> Bool { Beetle.watched && showing(key) && Beetle.here.attended }

    var signedIn: Bool { signIn != nil }
    /// It is the one the windows show.
    var shows: Bool { owner == Accounts.shared.now }
    @ObservationIgnored let api: Api
    @ObservationIgnored private let prefs: Prefs
    @ObservationIgnored private let drafts: Drafts

    init() {
        api = Api.of(owner); prefs = Prefs(of: owner); drafts = Drafts(of: owner)
        recall()
    }

    /// What was known last time shows at once; Beetle's answer replaces it a moment later.
    private func recall() {
        if signIn != nil {
            if let j = prefs.string("me_cache").flatMap(JSON.parse) { me = Me(j) }
            if let j = prefs.string("features_cache").flatMap(JSON.parse) { features = Features(j) }
            if let j = prefs.string("rail_cache").flatMap(JSON.parse) {
                let r = drafts.restoringPreviews(in: Rail(j))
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
        guard took(me: j) else { return false }
        Task { await loadRail() }
        Task { await loadInbox() }
        Task { await loadSilicons() }
        Task {
            do {
                let j = try await api.get("/api/chat/features")
                features = Features(j); settled = true
                prefs.set(j.text, "features_cache")
            } catch {
                // A Beetle that has no such answer won't have one later either.
                if let e = error as? ApiError, !e.offline, e.status < 500 { settled = true }
            }
            featuresKnown = true
        }
        if me?.can.home == true { Task { await loadHome() } }
        return true
    }

    /// Beetle's answer to who this is and what they may do here.
    @discardableResult
    func took(me j: JSON) -> Bool {
        let me = Me(j)
        guard me.account != nil, signedIn else { return false }
        self.me = me
        prefs.set(j.text, "me_cache")
        met(j)
        Accounts.shared.met(me, owner)
        return true
    }

    /// Their role, their rights or the organization changed.
    func loadMe() async {
        guard let j = try? await api.get("/api/me") else { return }
        let could = me?.can
        took(me: j)
        guard could != me?.can else { return }
        if me?.can.home == true { await loadHome() } else { home = nil }
        await loadSilicons()
    }

    /// `missed`: the feed was cut off and is back. What came meanwhile is told of, once, where no push does it.
    func loadRail(missed: Bool = false) async {
        guard let owner, signedIn else { return }
        if missed, feedID != nil { feedID = UUID() }
        let connection = feedID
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
            guard signedIn, read == railRead, version == railRevision || !railLoaded else { return }
            let r = Rail(j)
            if r.stale {
                let previous = Dictionary((items + hidden).map { ($0.key, $0) }, uniquingKeysWith: { first, _ in first })
                setItems(r.items.map { $0.keepingPreview(of: previous[$0.key]) }.sorted(by: RailItem.precedes))
                hidden = r.hidden.map { $0.keepingPreview(of: previous[$0.key]) }
            } else {
                let news = (missed || cutOff) && railLoaded ? RailItem.news(in: r.items, since: items) : []
                setItems(r.items)
                hidden = r.hidden
                let id = cutOff || connection != feedID ? nil : connection
                if shows { ChatWrites.send { await ChatBackfill.shared.list(r.items,r.hidden,for: owner,feed: id) } }
                Beetle.notifier.sweep(items + hidden, asked: asked, of: owner)
                if !news.isEmpty { self.missed(news) }
                prefs.set(Rail.cache(j).text, "rail_cache")
                ChatModel.refreshDrafts(in: items + hidden, of: owner)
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

    /// The list of chats brings what waits for an answer with it: then `/api/inbox`, which has only
    /// what Silicon DM itself holds back, is not asked.
    @ObservationIgnored private var asksWithRail = false
    func loadInbox() async {
        if !asksWithRail, let j = try? await api.get("/api/inbox"), !asksWithRail { invitations = j.list("invitations", Invitation.init) }
    }

    @discardableResult
    func loadHome() async -> HomeView? { try? await readHome() }

    /// The Home as Beetle last saw it is shown at once; when it is being read anew, that is waited for.
    func readHome(refresh: Bool = false) async throws -> HomeView {
        var h = HomeView(try await api.get(refresh ? "/api/home?refresh=1" : "/api/home"))
        home = h
        if h.refreshing { h = HomeView(try await api.get("/api/home?wait=1")); home = h }
        return h
    }

    func loadSilicons() async {
        if let j = try? await api.get("/api/silicons") { silicons = j.list("items", SiliconSpec.init); siliconsKnown = true }
    }

    /// The carbon still has to set up their Home (the same test the desktop makes). Only who may set it up is asked to.
    var needsHome: Bool {
        guard let me, let home else { return false }
        let own = silicons.contains { $0.org != nil || $0.owner == me.account?.id }
        return me.can.configure && me.start == nil && !home.ready && !own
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
        guard feed == nil, shows, let at = signIn else { return }
        feed = Task { [weak self] in
            guard let self else { return }
            var disconnected = false
            for await ev in api.stream("/api/feed?tab=\(tab)&says=1&beside=1") {
                if Task.isCancelled || at != signIn { break }
                if ev.type == "_disconnected" { disconnected = true; cutOff = true; feedID = nil }
                if ev.type == "_open" && disconnected {
                    disconnected = false
                    ChatModel.resumeDrafts()
                }
                // Of another account on this device: nothing of it is this one's.
                if let other = ev.so("for"), other != owner?.accountId { Accounts.shared.other(ev, of: other); continue }
                await onFeed(ev)
            }
        }
    }

    func stopFeed() {
        feed?.cancel()
        feed = nil
        feedID = nil
        cutOff = false
        Beetle.here.closed()
    }

    /// The device slept: the feed is opened anew, and what came meanwhile is told of.
    func refeed() {
        stopFeed()
        cutOff = true
        startFeed()
    }

    /// The feed was lost with Beetle open, and what came meanwhile is not known yet.
    @ObservationIgnored private var cutOff = false

    /// What the feed of another account on this device says for this one: its list goes on, unseen.
    func heardBeside(_ ev: JSON) {
        switch ev.type {
        case "invitations": if let list = ev["items"].arrayOrNil { invitations = list.map(Invitation.init) }
        case "message": line(ev, seen: ev.b("seen"))
        default: break
        }
    }

    /// A silicon of their organization they were talking to left the list. When that is because who can use it was changed, it says so.
    private func taken(_ key: String, _ name: String, _ org: String) async {
        do { _ = try await Api.of(owner).get("/api/silicons/\(key.dropFirst(2).description.enc)") } catch {
            guard (error as? ApiError)?.code == "no_right", owner == Accounts.shared.now else { return }
            Accounts.shared.asking = .taken(name: name, org: org)
        }
    }

    private func onFeed(_ ev: JSON) async {
        if let who = owner, let key = ev.so("key") {
            switch ev.type {
            case "message" where ev["entry"].isObject:
                ChatWrites.send { [feedID] in await ChatBackfill.shared.message(key,ev,owner: who,feed: feedID) }
            case "message.gone":
                ChatWrites.send { await ChatArchive.shared.event(key,ev,owner: who) }
            case "rail.gone":
                ChatWrites.send { await ChatBackfill.shared.removed(key); await ChatArchive.shared.heard(key,owner: who,forget: true) }
            default: break
            }
        }
        switch ev.type {
        case "hello":
            feedID = UUID()
            // Who is there first, then what they look at: a chat left open at an empty desk is not read.
            Beetle.here.opened()
            if onScreenCid != nil { tellFocus() }
            let missed = cutOff
            cutOff = false
            Task { await loadRail(missed: missed) }
            Task { await loadInbox() }
            // Beetle answers (again): what waits to be sent goes now, not at its next try.
            Outbox.later()
        case "attention": Beetle.here.heard(ev)
        case "me": Task { await loadMe() }; OrgBook.of(owner).heard()
        case "org":
            OrgBook.of(owner).heard()
            if ["silicons", "settings", "teams"].contains(ev.s("change")) { Task { await loadSilicons() } }
        case "doings": AtWork.shared.whole(ev["doings"])
        case "doing":
            if let handle = ev.so("handle") { AtWork.shared.heard(handle, ev["doing"]) }
        case "rail":
            railRevision += 1
            if ev["item"].isObject {
                let next = RailItem(ev["item"])
                let added = !items.contains { $0.key == next.key }
                upsert(ev.b("stale") ? next.keepingPreview(of: item(next.key)) : next)
                if !ev.b("stale") {
                    if added, let who = owner {
                        ChatWrites.send { [items,hidden,feedID] in
                            await ChatBackfill.shared.list(items,hidden,for: who,feed: feedID)
                        }
                    }
                    ChatModel.refreshDrafts(in: [next], of: owner)
                    if next.unread == 0 { Beetle.notifier.clearChat(next.key, of: owner) }
                }
            }
        case "rail.gone":
            railRevision += 1
            if let k = ev.so("key") {
                if !ev.b("hidden"), k.hasPrefix("s:"), let org = me?.org, let name = item(k)?.name, owner == Accounts.shared.now, Beetle.nav.shows(k) { Task { await taken(k, name, org.name) } }
                items.removeAll { $0.key == k }
                Beetle.notifier.clearChat(k, of: owner)
            }
        case "rail.hidden":
            railRevision += 1
            hidden = ev.list("items", RailItem.init)
            ChatModel.refreshDrafts(in: hidden, of: owner)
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
            // Beetle says which were seen; an older one doesn't.
            if let key = ev.so("key") { line(ev, seen: ev.b("seen") || !Beetle.here.knows && seeing(key)) }
        case "call.log":
            if let key = ev.so("key"), let who = owner {
                ChatWrites.send { await ChatArchive.shared.call(key, ChatCall(ev["call"]), owner: who) }
            }
        default: break
        }
        SiliconAsks.shared.heard(ev)
        own(ev)
        for l in listeners.values { l.yield(ev) }
        Accounts.shared.heard(ev)
        Accounts.shared.own(ev, of: owner)
    }

    /// The newest line of a chat moves it up, and counts when nobody saw it.
    private func line(_ ev: JSON, seen: Bool) {
        guard let key = ev.so("key"), ev["entry"].isObject else { return }
        let entry = Entry(ev["entry"])
        guard entry.bubbly, !entry.changed, let i = items.firstIndex(where: { $0.key == key }), (entry.at ?? "") >= (items[i].last?.at ?? "") else { return }
        railRevision += 1
        var item = items[i]
        if !(entry.mine || seen) { item.unread += 1 }
        item.last = Last(text: entry.text.isBlank ? entry.label : entry.text, at: entry.at, from: entry.from, mine: entry.mine)
        item.at = entry.at ?? item.at
        upsert(item)
        if shows, !(entry.mine || seen) { unseen(item) }
    }

    // ---------- a chat that listed itself ----------

    /// "Accept": the chat is kept, and Beetle answers its item, no longer a request.
    func keep(_ item: RailItem) async throws {
        guard let cid = item.cid else { return }
        upsert(ChatAsked.kept(try await api.post("/api/rail", .of(["cid": cid])), was: item))
    }

    /// "Decline": the chat leaves the list, and does not list itself again.
    func remove(chat key: String) async throws {
        let who = owner
        try await api.request("DELETE", "/api/rail/\(key.enc)", .of([:]))
        if let who {
            ChatWrites.send {
                await ChatBackfill.shared.removed(key)
                await ChatArchive.shared.heard(key, owner: who, forget: true)
            }
        }
        withAnimation(.snappy(duration: 0.3)) { items.removeAll { $0.key == key } }
    }

    /// A chat taken off the list the moment it is removed or left, before Beetle has answered;
    /// `put(back:)` when Beetle would not.
    func hide(_ key: String) {
        withAnimation(.snappy(duration: 0.3)) { items.removeAll { $0.key == key } }
    }

    func put(back item: RailItem) { upsert(item) }

    func pin(_ item: RailItem, _ on: Bool, target: RailItem? = nil) {
        Counted.control(target == nil ? "list.pin" : "list.move")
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
        Counted.control("list.hide")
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
        Counted.control("list.mute")
        guard let i = items.firstIndex(where: { $0.key == key }), items[i].muted != on else { return }
        withAnimation(.snappy(duration: 0.2)) { items[i].muted = on }
        saveMuted()
        if on { Beetle.notifier.clearChat(key, of: owner); Working.answered(key: key, of: owner) }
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

    /// What is muted or unread changed.
    private func saveMuted() { counted(); if railLoaded { Accounts.shared.counted(unread, owner) } }

    /// An invitation was answered: it leaves the list at once. Beetle's refusal puts it back.
    func answer(_ inv: Invitation, _ how: String, then: (() -> Void)? = nil) {
        Counted.control(how == "accept" ? "list.accept" : "list.refuse")
        guard let at = invitations.firstIndex(where: { $0.id == inv.id }) else { return }
        withAnimation(.snappy(duration: 0.22)) { invitations.remove(at: at) }
        Task {
            guard signedIn else { return }
            do {
                let got = try await api.post("/api/chat-invitations/\(inv.kind)/\(inv.invitationId.enc)/\(how)")
                guard signedIn else { return }
                await loadInbox()
                await loadRail()
                then?()
                // Someone who isn't saved yet: they may be, under their own name.
                if how == "accept", features.contacts, let who = got.opt("contact", Who.init) { Contacts.shared.offer(who) }
            } catch {
                guard signedIn else { return }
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
        items = rest
        saveMuted()
    }

    /// Which chat is on screen: while somebody is there, Beetle marks what arrives read, and no notification shows for it.
    func focus(_ key: String?, cid: String?) {
        if let key { onScreen.removeAll { $0.key == key }; onScreen.append((key, cid)) } else { onScreen = [] }
        focusedKey = key
        onScreenCid = cid
        if let key { readHere(key) }
        lookedAt = Beetle.watched ? key : nil
        tellFocus()
    }

    /// The app came to the front or left it, or the screen was locked: a chat behind another app is not being read.
    func looking() {
        let now = Beetle.watched ? focusedKey : nil
        guard now != lookedAt else { return }
        lookedAt = now
        if let now { readHere(now); Beetle.notifier.clearChat(now, of: owner) }
        tellFocus()
    }
    @ObservationIgnored private var lookedAt: String?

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
        if railLoaded { Accounts.shared.counted(unread, owner) }
    }

    /// How many unread messages there are, for the app's badge. A muted chat's are not counted.
    var unread: Int { items.reduce(0) { $0 + ($1.muted ? 0 : $1.unread) } }

    /// Tells Beetle which chat is looked at: none while another app is in front, or the screen is locked.
    func tellFocus() { focusing.say() }
    func focusTold() async { await focusing.said() }
    @ObservationIgnored private lazy var focusing = Latest { [weak self] in
        guard let self else { return }
        await Beetle.here.told()
        _ = try? await api.post("/api/feed/\(tab)/focus", .of(["cid": Beetle.watched ? onScreenCid : nil]))
    }

    /// Another account shows now: this one stays as it is, and nothing in it is being looked at.
    func rests() {
        stopFeed()
        onScreen = []
        focusedKey = nil
        onScreenCid = nil
        lookedAt = nil
    }
}
