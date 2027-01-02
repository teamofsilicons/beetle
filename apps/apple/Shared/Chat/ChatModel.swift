import SwiftUI
import Observation
import AVFoundation
import UniformTypeIdentifiers

/// A "/" command of the composer, as the web's (web/tab/tab.js COMMANDS).
struct ChatCommand: Hashable {
    var name: String
    var icon: String
    var hint: String
    var words = false
}

/// What the list above the composer offers: a command, someone to mention, an emoji (its `id` is what
/// goes into the message; one of the carbon's own has its picture).
struct ChatSuggestion: Hashable, Identifiable {
    var kind: String
    var id: String
    var title: String
    var detail = ""
    var icon: String?
    var who: Who?
    var image: String?
}

/// Who is typing in a chat, in the order they started. Beetle says so again every few seconds for
/// as long as it lasts, so dots not heard about for ten seconds go by themselves: the word that
/// they stopped may never have come (web/tab/tab.js setTyping).
struct ChatTypers: Equatable {
    struct One: Equatable {
        var id: String
        var name: String
        var until: Date
    }

    static let patience: TimeInterval = 10
    private(set) var all: [One] = []

    var isEmpty: Bool { all.isEmpty }
    var names: [String] { all.map(\.name) }
    /// When the first of them goes, unless Beetle says they are still at it.
    var next: Date? { all.map(\.until).min() }

    mutating func heard(id: String, name: String, on: Bool, now: Date = Date()) {
        let at = all.firstIndex { $0.id == id }
        guard on else { if let at { all.remove(at: at) }; return }
        let one = One(id: id, name: name, until: now.addingTimeInterval(Self.patience))
        if let at { all[at] = one } else { all.append(one) }
    }

    /// A message from someone ends their typing.
    mutating func stopped(_ id: String) { all.removeAll { $0.id == id } }

    mutating func clear() { all = [] }

    mutating func expire(now: Date = Date()) { all.removeAll { $0.until <= now } }

    /// The dots to draw. In a chat with a silicon only it can be typing, and while it works its own
    /// row shows the dots (web/tab/tab.js typingRow).
    func shown(silicon: Bool, working: Bool) -> [String] { silicon && working ? [] : names }
}

/// A thread read a page at a time: the newest first, the pages before it as the reader goes up.
enum ChatPages {
    /// What stays above the newest page, read again: the messages held from the pages before it.
    /// None when nothing of the page is held (so much came in between that what lies between is
    /// not known), and none that the page's own stretch of time lacks (deleted since).
    static func above(held: [Entry], page: [Entry]) -> [Entry] {
        guard let first = page.first else { return [] }
        let ids = Set(page.map(\.id))
        guard let cut = held.firstIndex(where: { ids.contains($0.id) }) else { return [] }
        let from = first.at ?? ""
        return held[..<cut].filter { ($0.at ?? "") <= from }
    }

    /// The page before, put above what is held: oldest first, and none twice (what is held stays as it is).
    static func older(_ page: [Entry], above held: [Entry]) -> [Entry] {
        var seen = Set(held.map(\.id))
        return page.filter { seen.insert($0.id).inserted } + held
    }

    /// The thread from its newest page on: what a chat opened again starts from. All of it when
    /// that page's first message is not held.
    static func newest(_ held: [Entry], from first: String?) -> [Entry] {
        guard let first, let i = held.firstIndex(where: { $0.id == first }), i > 0 else { return held }
        return Array(held[i...])
    }
}

/// One file on its way to Beetle: how much of it has gone, by its request's own count.
@MainActor @Observable
final class ChatUpload {
    private(set) var size: Int
    private(set) var sent = 0
    let began = Date()
    @ObservationIgnored var task: Task<Void, Never>?

    init(size: Int) { self.size = size }

    func told(sent n: Int, of all: Int) {
        if size <= 0, all > 0 { size = all }
        if n > sent { sent = n }
    }

    /// 0 to 1.
    var part: Double { size > 0 ? min(1, Double(sent) / Double(size)) : 0 }
    var words: String { ChatActs.uploadWords(sent: sent, size: size, took: Date().timeIntervalSince(began)) }
}

/// One page of a chat, for as long as it is there.
final class ChatPageMark {
    /// Its window is behind.
    var behind: Bool
    init(behind: Bool = false) { self.behind = behind }
}

/// One chat on screen: a silicon's (`s:<handle>`) or any Silicon DM chat (`c:<conversation>`). It reads
/// the thread, follows its stream (server/routes-chat.js), and sends what the carbon writes with a
/// nonce, so a send tried again arrives once. What is typed and what is not sent yet is kept on the
/// device as it changes (`Drafts`), and the thread as it was last read, so it opens at once.
@MainActor
@Observable
final class ChatModel {
    // ---------- the chats that were open lately stay in memory: going back to one shows it at once ----------

    /// A chat of an account: the same one can be in two accounts of this device, and is another chat in each.
    private struct Place: Hashable { var who: Owner?; var key: String }
    private static var known: [Place: ChatModel] = [:]
    private static var recent: [Place] = []
    #if os(macOS)
    private static let most = 8
    #else
    private static let most = 4
    #endif

    /// Still kept: who holds on to something of its page may go on doing so.
    static func isHeld(_ m: ChatModel) -> Bool { known[Place(who: m.owner, key: m.key)] === m && SessionStore.shared.still(m.owner) }

    /// The chat in an account that may not be the one in use.
    static func of(_ key: String, of who: Owner) -> ChatModel { Acting.on(who) { of(key) } }

    static func of(_ key: String) -> ChatModel {
        let place = Place(who: SessionStore.shared.owner, key: key)
        recent.removeAll { $0 == place }
        recent.append(place)
        if let m = known[place] { return m }
        let m = ChatModel(key: key)
        known[place] = m
        while recent.filter({ $0.who == place.who }).count > most, let at = recent.firstIndex(where: { $0.who == place.who }) {
            let old = recent.remove(at: at)
            if let m = known[old], m.visible || m.syncing || m.draftDelay != nil || !m.uploads.isEmpty || !m.sending.isEmpty { recent.append(old); break }
            known[old] = nil
        }
        return m
    }

    /// Signed out: nothing of that account's chats stays.
    static func forget(_ who: Owner?) {
        for (place, m) in known where place.who == who { m.pages = []; m.stop(); known[place] = nil }
        recent.removeAll { $0.who == who }
    }

    /// A window was closed: chats only it showed are followed no more.
    static func windowClosed() {
        for m in known.values where m.visible && !m.pages.contains(where: { $0.mark != nil }) { m.stop() }
    }

    /// What waits to be sent in a chat was changed from outside its page (a notification's reply, what went
    /// in the background): the chat kept in memory goes by the storage, or its next save would undo it.
    static func outboxChanged(_ key: String, of who: Owner?) {
        guard let m = known[Place(who: who, key: key)] else { return }
        m.outbox = m.drafts.outbox(key)
    }

    let key: String
    let silicon: Bool
    let handle: String?
    private let cidOfKey: String?
    let base: String

    /// Whose chat it is. All it asks, sends and keeps is as that account, also once another one shows.
    let owner = SessionStore.shared.owner
    @ObservationIgnored let repo = Beetle.repo
    @ObservationIgnored let api = Beetle.api
    @ObservationIgnored let drafts = Drafts(of: SessionStore.shared.owner)
    /// Still signed in to: what is under way goes on.
    private var here: Bool { SessionStore.shared.still(owner) }

    /// What a silicon added to this chat: buttons, panels, colours.
    @ObservationIgnored private(set) lazy var standard: ChatStandard = {
        let s = ChatStandard(base: base)
        s.named = { [weak self] id in self?.name(id)?.label }
        return s
    }()

    /// Its calls, among the messages.
    @ObservationIgnored private(set) lazy var calls = ChatCalls(key: key, base: base, of: repo)

    var item: RailItem?
    /// The chat was removed from Beetle (here or on another device): its page closes.
    private(set) var gone = false
    /// "Accept" or "Decline" is on its way to Beetle.
    private(set) var answering = false
    var spec: SiliconSpec?
    var info: ChatInfo?
    private(set) var entries: [Entry] = [] { didSet { edition &+= 1 } }
    @ObservationIgnored private var edition = 0
    /// What asks Beetle for the messages before the oldest held (nil at the chat's start), once
    /// `topKnown`: a thread shown from what was kept here has not been told yet.
    private(set) var older: String?
    private(set) var topKnown = false
    /// Whether there is more of the chat before what is held.
    var hasOlder: Bool { topKnown && older != nil }
    /// The page before is being fetched (one at a time).
    private(set) var loadingOlder = false
    /// Goes up when a fetch of it failed and may be tried again.
    private(set) var olderTry = 0
    /// The oldest message of the newest page, as last read: where a chat opened again starts from.
    @ObservationIgnored private var pageFirst: String?
    private(set) var outbox: [Outgoing] = []
    var live: Live? {
        didSet {
            if answers != (live != nil) { answers = live != nil }
            writing = live?.text.isEmpty == false
        }
    }
    /// It is answering. (What it says changes many times a second; that it does, twice.)
    private(set) var answers = false
    /// There are words of its answer yet. Looked up, never waited for.
    @ObservationIgnored private(set) var writing = false
    /// The silicon can't think now (its provider is signed out, or at its limit); nil when it can.
    var blocked: Blocked?
    /// The stream has said whether it can: it is trusted over a later read of the first page.
    @ObservationIgnored private var blockedSaid = false
    var state: String?
    private(set) var typing = ChatTypers()
    @ObservationIgnored private var typingWatch: Task<Void, Never>?
    private(set) var loading = true {
        didSet {
            if !loading { endWait() }
            else if wait == nil, entries.isEmpty, outbox.isEmpty {
                wait = Task { [weak self] in
                    try? await Task.sleep(for: .milliseconds(200))
                    if !Task.isCancelled { self?.showLoading = true }
                }
            }
        }
    }
    private(set) var showLoading = false
    @ObservationIgnored private var wait: Task<Void,Never>?
    @ObservationIgnored private var reading: Task<Void,Never>?

    private func endWait() {
        wait?.cancel()
        wait = nil
        showLoading = false
    }
    var problem: String?
    private(set) var disconnected = false
    private(set) var needsRefresh = false
    @ObservationIgnored private var readVersion = 0
    @ObservationIgnored private var retryRead: Task<Void, Never>?
    private(set) var via: String?
    /// The carbon wrote to a silicon here and it answered: time to offer notifications (once).
    var offerNotifications = false

    var input = ""
    /// Where the caret is in `input` (UTF-16, as the text view counts).
    var cursor = 0
    private(set) var reply: Reply?
    private(set) var attachments: [Attachment] = []
    /// How each of them still on its way to Beetle is going, by its place on this device.
    private(set) var uploads: [String: ChatUpload] = [:]
    /// Whether any of them is still on its way.
    var uploading: Bool { attachments.contains { $0.ref == nil && $0.gif == nil } }
    /// How a file of a message on its way is going (nil once it is with Beetle, or when it is not going).
    func upload(of a: Attachment) -> ChatUpload? { a.ref == nil ? a.local.flatMap { uploads[$0] } : nil }
    var model: String?
    private(set) var suggestions: [ChatSuggestion] = []
    /// The one of them Return takes; nil when it takes none.
    private(set) var suggestionAt: ChatSuggestion?
    /// The last words came from a real keyboard: that one is lit.
    private(set) var keyed = false
    /// What the list is for: its kind and the word looked for.
    @ObservationIgnored private var listOf = ""
    /// The list closed with Esc: its kind and where its word begins. It stays closed until that word is left.
    @ObservationIgnored private var shut: String?
    @ObservationIgnored private var composing = false
    @ObservationIgnored private var found: [Who] = []

    @ObservationIgnored private var sentHere = false
    /// The newest message sent from this screen, by its nonce (the Ask sheet finds the answer to it).
    private(set) var lastSent: String?
    @ObservationIgnored private var early: [String: (String, String?)] = [:]
    @ObservationIgnored private var lastTyping = Date.distantPast
    @ObservationIgnored private var tasks: [Task<Void, Never>] = []
    @ObservationIgnored private var sending: [String: Task<Void, Never>] = [:]
    @ObservationIgnored private var looking: Task<Void, Never>?
    @ObservationIgnored private var watchers: [NSObjectProtocol] = []
    @ObservationIgnored private(set) var visible = false
    /// The pages that show it: the list's, a sheet over it, a window of its own. One whose window was closed
    /// is gone from here by itself: iOS need not say that its page went.
    @ObservationIgnored private var pages: [Page] = []
    private struct Page { weak var mark: ChatPageMark? }
    /// One of them is in a window in front: only then is the chat looked at.
    private var looked: Bool { pages.contains { $0.mark?.behind == false } }

    /// A command picked or typed; the screen runs it (some open a sheet or the call).
    @ObservationIgnored var onCommand: ((ChatCommand, String) -> Void)?

    var cid: String? { item?.cid ?? cidOfKey }
    var title: String {
        if let t = item?.title, !t.isBlank { return t }
        if let t = info?.title, !t.isBlank { return t }
        return spec?.name ?? String(key.dropFirst(2))
    }
    var group: Bool { item?.isGroup == true || info?.kind == "group" }
    var who: Who { item?.who ?? spec?.who ?? Who(id: String(key.dropFirst(2)), name: title) }
    var guest: Bool { (item?.role ?? spec?.role) == "guest" }
    private var me: String? { repo.me?.account?.id }

    private init(key: String) {
        self.key = key
        silicon = key.hasPrefix("s:")
        handle = silicon ? String(key.dropFirst(2)) : nil
        cidOfKey = silicon ? nil : String(key.dropFirst(2))
        base = chatPath(key)
        item = repo.item(key)
        state = item?.state
        restoreDraft(drafts.state(key))
        outbox = drafts.outbox(key)
        #if os(macOS)
        // A page can be made ready under the pointer without opening the chat.
        readLocal()
        #endif
    }

    @ObservationIgnored private var opening: Date?
    private func showed() { if let opening { Counted.time("open_chat", since: opening) }; opening = nil }

    private func readLocal() {
        guard reading == nil, entries.isEmpty, !topKnown, let owner else { return }
        reading = Task { [weak self,key] in
            let (kept,known) = await ChatCache.read(key,owner: owner)
            guard let self else { return }
            reading = nil
            guard here, entries.isEmpty, !topKnown, !kept.entries.isEmpty else { return }
            entries = kept.entries
            showed()
            pageFirst = entries.first?.id
            topKnown = known
            older = kept.older
            endWait()
            reachCalls(ask: false)
        }
    }

    // ---------- on screen, and off it ----------

    /// The chat is on screen: read it, follow it, and send what was on its way when the app last closed.
    func start(_ page: ChatPageMark) {
        pages.removeAll { $0.mark == nil || $0.mark === page }
        pages.append(Page(mark: page))
        visible = true
        gone = false
        if looked {
            look()
            Beetle.notifier.clearChat(key, of: owner)
        }
        item = repo.item(key) ?? item
        guard tasks.isEmpty else { return }
        recoverVoice()
        syncDraft()
        loading = true
        // (Until there is something to see: from this device, or from Beetle.)
        opening = entries.isEmpty ? Date() : nil
        if entries.isEmpty == false { Counted.time("open_chat", since: Date()) }
        readLocal()
        tasks.append(Task { [weak self] in
            guard let self else { return }
            await reading?.value
            guard !Task.isCancelled, here else { return }
            await load(looking: looked)
        })
        tasks.append(Task { [weak self] in await self?.standard.load() })
        tasks.append(Task { [weak self] in
            // What this Beetle can do may still be on its way when a chat is the first thing opened.
            for _ in 0..<50 where self?.repo.featuresKnown == false { try? await Task.sleep(nanoseconds: 100_000_000) }
            if !Task.isCancelled { await self?.loadPins() }
        })
        tasks.append(Task { [weak self] in
            guard let events = self.map({ $0.api.stream("\($0.base)/events") }) else { return }
            for await ev in events {
                guard let self, !Task.isCancelled else { break }
                await self.onEvent(ev)
            }
        })
        tasks.append(Task { [weak self] in
            guard let feed = self?.repo.events() else { return }
            for await ev in feed {
                guard let self, !Task.isCancelled else { break }
                self.onFeed(ev)
            }
        })
        tasks.append(Task { [weak self] in
            guard let self else { return }
            if self.silicon { await self.loadSpec() } else { await self.loadInfo() }
        })
        // What waited for a connection and went in the background is in the thread now.
        watchers.append(NotificationCenter.default.addObserver(forName: Outbox.sent, object: nil, queue: .main) { [weak self] n in
            let k = n.userInfo?["key"] as? String, nonce = n.userInfo?["nonce"] as? String, who = n.userInfo?["for"] as? Owner
            Task { @MainActor in
                guard let self, k == self.key, who == self.owner, let nonce else { return }
                let had = self.outbox.count
                self.outbox.removeAll { $0.nonce == nonce }
                if self.outbox.count != had { self.saveOutbox() }
                await self.load()
            }
        })
        // What was on its way when the app last closed goes now (the nonce keeps it from arriving twice).
        for o in outbox where !o.failed { deliver(o) }
    }

    /// The chat left the screen (another page is over it, or it was closed).
    func stop(_ page: ChatPageMark? = nil) {
        pages.removeAll { $0.mark == nil || $0.mark === page }
        // Still on another page: a sheet over it, or a window of its own.
        if !pages.isEmpty {
            flushDraft()
            if !looked { repo.left(key) }
            return
        }
        visible = false
        endWait()
        flushDraft()
        readVersion += 1
        retryRead?.cancel()
        repo.left(key)
        tasks.forEach { $0.cancel() }
        tasks = []
        watchers.forEach { NotificationCenter.default.removeObserver($0) }
        watchers = []
        looking?.cancel()
        calls.stop()
        typingWatch?.cancel()
        typing.clear()
        suggestions = []
    }

    /// Back on screen with this chat open: what came for it while away is read here, not in a notification.
    func resumed(_ page: ChatPageMark) {
        page.behind = false
        // (Not a page with another one over it.)
        guard pages.contains(where: { $0.mark === page }) else { return }
        reread()
    }

    /// They are looking at it: what is new in it is read.
    private func reread() {
        guard looked else { return }
        syncDraft()
        Beetle.notifier.clearChat(key, of: owner)
        look()
        if !loading || needsRefresh { Task { await load(looking: true) } }
    }

    /// The page's window went behind (another of Beetle's windows on an iPad, or another app): nobody sees the chat
    /// there. It stays looked at while it is open in a window still in front.
    func hid(_ page: ChatPageMark) {
        page.behind = true
        if visible && !looked { repo.left(key) }
    }

    /// Only for whoever it was read as: another may be signed in by the time it leaves the screen.
    private func keep(_ e: Entry) {
        guard let owner else { return }
        ChatWrites.send { [key] in await ChatArchive.shared.heard(key, owner: owner, entry: e) }
    }

    /// On screen: Beetle marks what comes read. Not for someone still waiting in Requests, who is not
    /// told their message was opened until they are accepted.
    private func look() { if looked { repo.focus(key, cid: repo.request(key) == nil ? cid : nil) } }

    // ---------- reading ----------

    /// `looking`: the carbon opened the chat, or came back to it, and reads it. Any other read of it marks nothing read:
    /// what came for a chat left open is read once they are there (`Repo.tellFocus`, `Here`).
    func load(looking: Bool = false) async {
        loading = true
        retryRead?.cancel()
        retryRead = nil
        readVersion += 1
        let version = readVersion
        let held = await Self.ids(entries)
        guard version == readVersion, !Task.isCancelled, here else { return }
        do {
            let h = await ChatCache.history(try await api.get("\(base)/chat" + (looking && Beetle.foreground && repo.request(key) == nil ? "" : "?peek=1")))
            guard version == readVersion, !Task.isCancelled, here else { return }
            via = h.via
            guard await takeHistory(h.entries, older: .some(h.older), held: held) else { return }
            needsRefresh = false
            if silicon { live = h.live }
            if silicon, !blockedSaid, blocked != h.blocked { blocked = h.blocked }
            problem = nil
        } catch {
            guard version == readVersion, !Task.isCancelled, !(error is CancellationError) else { return }
            if entries.isEmpty { problem = error.saying }
            if let e = error as? ApiError, e.offline || e.status >= 500 {
                needsRefresh = true
                retryHistory()
            }
        }
        loading = false
    }

    private func retryHistory() {
        retryRead?.cancel()
        retryRead = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(4)) } catch { return }
            guard let self, visible else { return }
            retryRead = nil
            if Beetle.foreground { await load() }
        }
    }

    private func loadSpec() async {
        guard let handle else { return }
        if let j = try? await api.get("/api/silicons/\(handle.enc)") {
            let s = SiliconSpec(j)
            spec = s
            state = s.status?.state ?? state
        }
        if model == nil { model = models().def }
        if item?.cid != nil { await loadInfo() }
    }

    func loadInfo() async {
        guard let c = cid else { return }
        if let j = try? await api.get("/api/chats/\(c.enc)") { info = ChatInfo(j) }
    }

    /// The chat's newest page, read again. `fresh`: what asks for the page before it, when Beetle said
    /// (the event that tells of a changed thread does not).
    private func takeHistory(_ list: [Entry], older fresh: String??, held: Set<String>) async -> Bool {
        let version = readVersion
        let wasFirst = entries.first?.id
        var result: Combined
        while true {
            let was = edition
            result = await Self.combined(entries,list,held: held,above: topKnown && fresh != .some(nil),partial: fresh == nil,receipts: early)
            guard version == readVersion, !Task.isCancelled, let owner, here else { return false }
            if edition != was { continue }
            let date = item?.wrote.nilIfBlank ?? result.page.last?.at ?? ""
            ChatWrites.send { [key, page = result.page] in
                if let fresh { await ChatArchive.shared.page(key,page,older: fresh,owner: owner,checked: date) }
                else { await ChatArchive.shared.received(key,page,owner: owner) }
            }
            break
        }
        early = result.remaining
        if let next = result.next { entries = next }
        showed()
        pageFirst = result.page.first?.id
        if result.noHead {
            if let fresh {
                older = fresh
                topKnown = true
            } else if entries.first?.id != wasFirst {
                topKnown = false
                older = nil
            }
        }
        let had = outbox.count
        outbox.removeAll { result.nonces.contains($0.nonce) }
        if outbox.count != had { saveOutbox() }
        reachCalls(fresh: true)
        return true
    }

    struct Combined {
        let next: [Entry]?
        let page: [Entry]
        let noHead: Bool
        let nonces: Set<String>
        let remaining: [String:(String,String?)]
    }

    nonisolated private static func ids(_ entries: [Entry]) async -> Set<String> { Set(entries.map(\.id)) }

    nonisolated static func combined(_ entries: [Entry], _ incoming: [Entry], held: Set<String>, above: Bool,
                                     partial: Bool, receipts: [String:(String,String?)]) async -> Combined {
        var early = receipts
        // The request may also have been overtaken by a deletion.
        let current = Set(entries.map(\.id))
        let list = incoming.filter { !held.contains($0.id) || current.contains($0.id) }
        let ids = Set(list.map(\.id))
        // The pages read before this one stay above it.
        let head = above ? ChatPages.above(held: entries, page: list) : []
        let kept = Set(head.map(\.id))
        // A fresh page settles only what was here when we asked, even for messages with the same time.
        let newest = list.map { $0.at ?? "" }.max() ?? ""
        let extra = entries.filter {
            !ids.contains($0.id) && !kept.contains($0.id) && (!held.contains($0.id) || (partial && ($0.at ?? "") > newest))
        }
        // A send's own name stays with its entry, also when a later read comes without it.
        var named: [String: String] = [:]
        for e in entries { if let n = e.nonce { named[e.id] = n } }
        var page = [Entry]()
        page.reserveCapacity(list.count + extra.count)
        for var e in list {
            if e.nonce == nil, let n = named[e.id] { e.nonce = n }
            if let (s,at) = early.removeValue(forKey: e.id) { e = bump(e,s,at) }
            page.append(e)
        }
        page += extra
        let next = head + page
        return Combined(next: next == entries ? nil : next,page: page,noHead: head.isEmpty,
                        nonces: Set(page.compactMap(\.nonce)),remaining: early)
    }

    private func onEvent(_ ev: JSON) async {
        if ChatModel.elsewhere(ev) { return }
        switch ev.type {
        case "_disconnected":
            disconnected = true
        case "_open":
            if disconnected { needsRefresh = true; syncDraft(); Task { await standard.load() } }
            disconnected = false
            if !loading || needsRefresh { Task { await load() } }
        case "status":
            if let s = ev["status"].so("state") { state = s }
            if let handle { AtWork.shared.heard(handle, status: ev["status"]) }
        case "doing":
            if let handle { AtWork.shared.heard(handle, ev["doing"]) }
        case "custom", "storage": standard.heard(ev)
        case "message":
            guard ev["entry"].isObject else { return }
            let e = Entry(ev["entry"])
            take(e)
            // A new session: whatever it was working on is over.
            if e.role == "divider" { live = nil }
        case "message.gone":
            if let id = ev.so("id") {
                drop(id)
                if let owner { ChatWrites.send { [key] in await ChatArchive.shared.heard(key,owner: owner,gone: [id]) } }
            }
        case "reaction":
            setReactions(ev.s("id"), ev.list("reactions", Reaction.init))
        case "history":
            if ev["entries"].arrayOrNil != nil {
                readVersion += 1
                retryRead?.cancel()
                needsRefresh = false
                let version = readVersion
                let held = await Self.ids(entries)
                let h = await ChatCache.history(ev)
                guard version == readVersion,
                      await takeHistory(h.entries, older: ev.object?["older"] == nil ? nil : .some(h.older), held: held) else { return }
                loading = false
            }
            if silicon, ev.object?["live"] != nil { live = ev.opt("live", Live.init) }
            if silicon, ev.object?["blocked"] != nil { blocked = ev.opt("blocked", Blocked.init) }
            problem = nil
        case "blocked":
            // Whether the silicon can think: null when it can. Said when the stream opens and whenever it changes.
            guard silicon else { return }
            blockedSaid = true
            let now = ev.opt("blocked", Blocked.init)
            if now != blocked { withAnimation(.snappy(duration: 0.22)) { blocked = now } }
        case "receipt":
            receipt(ev.s("id"), ev.s("status"), ev.so("at"))
        case "unavailable":
            problem = ev.so("message")
        case "turn.start":
            live = Live(.of(["id": ev["turn"].s("id"), "startedAt": ev["turn"].so("startedAt")]))
        case "turn.step":
            guard ev["step"].isObject else { return }
            let step = Step(ev["step"])
            var l = live ?? Live(.of(["id": ev.s("turnId"), "startedAt": When.iso()]))
            if let i = l.steps.firstIndex(where: { $0.id == step.id }) { l.steps[i] = step } else { l.steps.append(step) }
            live = l
        case "turn.text":
            var l = live ?? Live(.of(["id": ev.s("turnId"), "startedAt": When.iso()]))
            l.text += ev.s("delta")
            live = l
        case "turn.end":
            live = nil
            if silicon { typing.clear() }
            Working.answered(key: key, of: owner)
            if ev["entry"].isObject { take(Entry(ev["entry"])) }
        default: break
        }
    }

    private func onFeed(_ ev: JSON) {
        // The list's own news of this chat: its item as it is now (kept on another device, it is
        // no longer a request), or that it was removed.
        if ev.type == "rail" || ev.type == "rail.gone" {
            let heard = ChatAsked.heard(ev, key: key, item: item)
            if heard.item != item { item = heard.item }
            if heard.gone { gone = true }
            return
        }
        guard ev.so("key") == key else { return }
        switch ev.type {
        case "typing":
            guard let id = ev.so("who") ?? ev["who"].so("id"), id != me else { return }
            let name = ev["who"].so("name") ?? info?.members.first { $0.id == id }?.label ?? String(id.split(separator: ":", maxSplits: 1).last ?? Substring(id))
            typing.heard(id: id, name: name, on: ev.b("on"))
            watchTyping()
        case "call.log": calls.told(ev["call"])
        case "conversation":
            Task { await loadInfo() }
        default: break
        }
    }

    /// Dots Beetle has stopped vouching for go when their ten seconds are up.
    private func watchTyping() {
        typingWatch?.cancel()
        guard let next = typing.next else { return }
        typingWatch = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(max(0.05, next.timeIntervalSinceNow) * 1_000_000_000))
            guard let self, !Task.isCancelled else { return }
            self.typing.expire()
            self.watchTyping()
        }
    }

    nonisolated private static let rank = ["sending": -1, "sent": 0, "delivered": 1, "read": 2]
    nonisolated private static func higher(_ a: String?, _ b: String?) -> String? {
        (b.flatMap { Self.rank[$0] } ?? -2) > (a.flatMap { Self.rank[$0] } ?? -2) ? b : a
    }

    /// A receipt on one of the carbon's own: how far it got, and when (web/tab/tab.js bump).
    nonisolated private static func bump(_ e: Entry, _ status: String?, _ at: String?) -> Entry {
        var e = e
        e.status = higher(e.status, status)
        if e.deliveredAt == nil, status == "delivered" || status == "read" { e.deliveredAt = at }
        if e.readAt == nil, status == "read" { e.readAt = at }
        return e
    }

    private func receipt(_ id: String, _ status: String, _ at: String?) {
        if let i = entries.firstIndex(where: { $0.id == id }) {
            if entries[i].mine { entries[i] = Self.bump(entries[i], status, at); keep(entries[i]) }
        } else {
            early[id] = (status, at)
            edition &+= 1
        }
    }

    private func take(_ e0: Entry) {
        // A pin set or taken out by anyone comes as the message itself, held here or not.
        if repo.features.pins, e0.pinned != nil || pins.contains(where: { $0.id == e0.id }) {
            let next = Pins.took(e0, pins)
            if next != pins { withAnimation(.snappy(duration: 0.25)) { pins = next } }
        }
        // A message that changed (edited, reacted to) and is not held here is from before what this
        // device read: not a new one, so not put in the thread and not an arrival.
        if e0.changed && !entries.contains(where: { $0.id == e0.id }) { keep(e0); return }
        var e = e0
        if let (s, at) = early.removeValue(forKey: e.id) { e = Self.bump(e, s, at) }
        if e.mine, let n = e.nonce {
            // What it was sent from is still here: its pictures stay as they are (nothing blinks).
            if let o = outbox.first(where: { $0.nonce == n }) { e.attachments = Self.settled(e.attachments, from: o.attachments) }
            let had = outbox.count
            outbox.removeAll { $0.nonce == n }
            if outbox.count != had { saveOutbox() }
        }
        if let from = e.from?.id { typing.stopped(from) }
        // In a silicon's own chat only it can be typing: its words end that, whoever they name.
        if silicon && e.role == "silicon" { typing.clear() }
        if let i = entries.firstIndex(where: { $0.id == e.id }) {
            let was = entries[i]
            e.status = Self.higher(was.status, e.status)
            e.changed = false
            e.nonce = e.nonce ?? was.nonce
            e.deliveredAt = e.deliveredAt ?? was.deliveredAt
            e.readAt = e.readAt ?? was.readAt
            // Only a message that changed comes with its reactions again.
            if e.reactions.isEmpty && !e0.changed { e.reactions = was.reactions }
            entries[i] = e
        } else {
            insert(e)
            if !e.mine && e.bubbly {
                if silicon { Working.answered(key: key, of: owner) }
                if looked && Beetle.foreground {
                    if let me, e.text.contains("@\(me)") { Feel.mention() } else { Feel.receive() }
                }
            }
            if !e.mine && e.bubbly && silicon && sentHere {
                Prefs(of: owner).talkedToSilicon = true
                if !Beetle.prefs.notifyAsked { offerNotifications = true }
            }
        }
        keep(e)
    }

    // ---------- pinned messages ----------

    /// What is pinned here, newest pin first.
    private(set) var pins: [Entry] = []
    /// More were pinned before these.
    private(set) var pinsOlder: String?
    var canPin: Bool { repo.features.pins }

    func loadPins(more: Bool = false) async {
        guard repo.features.pins, !more || pinsOlder != nil else { return }
        guard let j = try? await api.get(FindPaths.pins(base, before: more ? pinsOlder : nil)) else { return }
        let page = EntryPage(j)
        let next = more ? EntryPage(items: pins, older: pinsOlder).adding(page) : page
        withAnimation(.snappy(duration: 0.25)) { pins = Pins.sorted(next.items) }
        pinsOlder = next.older
    }

    /// Pins a message for everyone in the chat, or takes the pin out: shown at once.
    func pin(_ e: Entry, _ on: Bool) {
        guard let code = e.code else { return }
        let was = entries.first { $0.id == e.id }?.pinned ?? pins.first { $0.id == e.id }?.pinned
        let mark = on ? PinMark(by: repo.me?.account?.who, at: When.iso()) : nil
        let path = FindPaths.pin(base, code)
        change({ $0.setPin(e, mark) }, back: { $0.setPin(e, was) }) { m in
            let j = try await (on ? m.api.put(path, .object([:])) : m.api.delete(path))
            guard j["entry"].isObject else { return }
            let got = Entry(j["entry"])
            if got.id == e.id { m.setPin(got, got.pinned) }
        }
    }

    private func setPin(_ e: Entry, _ mark: PinMark?) {
        withAnimation(.snappy(duration: 0.25)) {
            if let i = entries.firstIndex(where: { $0.id == e.id }) { entries[i].pinned = mark }
            var now = entries.first { $0.id == e.id } ?? e
            now.pinned = mark
            pins = Pins.took(now, pins)
        }
        if let updated = entries.first(where: { $0.id == e.id }) { keep(updated) }
    }

    /// Something the carbon did to what is already here: shown at once (`show`), and asked of
    /// Beetle quietly until it answers. Only a real failure undoes it and says so; one that was
    /// the connection's is offered again.
    private func change(_ show: @escaping @MainActor (ChatModel) -> Void, back: @escaping @MainActor (ChatModel) -> Void,
                        _ ask: @escaping @MainActor (ChatModel) async throws -> Void) {
        show(self)
        let mine = owner
        Task {
            do { try await Api.settling { try await ask(self) } } catch {
                guard !(error is CancellationError), here else { return }
                back(self)
                Feel.warn()
                let soft = (error as? ApiError)?.soft == true
                Toast.show(error.saying, again: soft ? { [weak self] in self?.change(show, back: back, ask) } : nil)
            }
        }
    }

    // ---------- going to one message ----------

    /// The message to show, asked for from a pin, a search or a list of files. The page takes it.
    var goal: ChatGoal?
    /// The pages before are being read to reach it.
    private(set) var reaching = false
    /// How many pages before the newest are read to reach one: past that it is shown on its own.
    private static let reach = 12

    /// Reads back until the message is held. False when it is too far, or not there any more.
    func reach(_ id: String) async -> Bool {
        if entries.contains(where: { $0.id == id }) { return true }
        reaching = true
        defer { reaching = false }
        // A chat just opened does not know its pages before yet.
        for _ in 0..<40 where !topKnown { try? await Task.sleep(nanoseconds: 100_000_000); if Task.isCancelled { return false } }
        // All at once when it is on this device, however far back.
        while loadingOlder, !Task.isCancelled { try? await Task.sleep(nanoseconds: 50_000_000) }
        if !entries.contains(where: { $0.id == id }) { await loadOlder(to: id) }
        for _ in 0..<Self.reach {
            if entries.contains(where: { $0.id == id }) { return true }
            guard hasOlder, !Task.isCancelled else { return false }
            let from = older
            if loadingOlder { try? await Task.sleep(nanoseconds: 150_000_000) } else { await loadOlder() }
            if older == from && !loadingOlder && !entries.contains(where: { $0.id == id }) { return false }
        }
        return entries.contains { $0.id == id }
    }

    // ---------- the messages before ----------

    /// A chat opened again starts from its newest page: the pages before it, read the last time, go.
    func opened() {
        let cut = ChatPages.newest(entries, from: pageFirst)
        guard cut.count != entries.count else { return }
        entries = cut
        topKnown = false
        older = nil
    }

    /// The thread is near its top: the page before what is held is fetched and put above it. One
    /// at a time; nothing when the chat's start is held, or is not known yet.
    /// `id`: every page back to the one with that message, when all of them are on this device.
    func loadOlder(to id: String? = nil) async {
        guard topKnown, let cursor = older, !loadingOlder else { return }
        loadingOlder = true
        defer { loadingOlder = false }
        do {
            #if DEBUG
            // `-beetle_slow_older <seconds>`: the page before takes that long, to see what shows meanwhile.
            let slow = UserDefaults.standard.double(forKey: "beetle_slow_older")
            if slow > 0 { try? await Task.sleep(nanoseconds: UInt64(slow * 1_000_000_000)) }
            #endif
            try Task.checkCancellation()
            guard let owner else { return }
            let h: History
            if let cached = await ChatArchive.shared.cached(key,before: cursor,owner: owner,to: id) { h = cached }
            else if id != nil { return }
            else {
                h = await ChatCache.history(try await api.get("\(base)/chat?before=\(cursor.enc)"))
                guard !Task.isCancelled, topKnown, older == cursor else { return }
                await ChatArchive.shared.page(key,h.entries,before: cursor,older: h.older,owner: owner)
            }
            // Read afresh meanwhile (opened again, or too much arrived): this page is of another thread.
            guard !Task.isCancelled, topKnown, older == cursor else { return }
            while true {
                let was = edition
                let next = await ChatCache.prepend(h.entries,entries)
                guard !Task.isCancelled, topKnown, older == cursor, here else { return }
                if edition != was { continue }
                entries = next
                older = h.older == cursor ? nil : h.older
                reachCalls()
                break
            }
        } catch {
            if Task.isCancelled || error is CancellationError { return }
            // Beetle no longer knows that place (404): not asked for again until the chat is read afresh.
            if (error as? ApiError)?.status == 404 { if older == cursor { older = nil }; return }
            // Otherwise quietly: it is asked for again in a moment, if the top is still near.
            try? await Task.sleep(nanoseconds: 3_000_000_000)
            if !Task.isCancelled { olderTry += 1 }
        }
    }

    private func insert(_ e: Entry) {
        let at = e.at ?? ""
        var i = entries.count
        while i > 0, !at.isEmpty, (entries[i - 1].at ?? "") > at { i -= 1 }
        entries.insert(e, at: i)
    }

    // ---------- writing ----------

    /// The words in the composer changed (or the caret moved).
    func edited(_ text: String, cursor c: Int, composing: Bool = false, keys: Bool = false) {
        let changed = text != input
        input = text
        cursor = c
        self.composing = composing
        if changed, keyed != keys { keyed = keys }
        if !(changed && !composing && spelled()) { suggest() }
        guard changed else { return }
        typed()
        if editing == nil && !silicon && !input.isBlank {
            if Date().timeIntervalSince(lastTyping) > 3 { lastTyping = Date(); typingOut(true) }
        }
    }

    /// Counts each time the words were put in the composer from here (not typed): only then does
    /// the text box take them, so what is typed is never overwritten by an older echo of itself.
    private(set) var inputRev = 0

    private func setInput(_ text: String, cursor c: Int? = nil) {
        input = text
        cursor = c ?? (text as NSString).length
        inputRev += 1
    }

    /// Words put in the composer from outside (Ask's, say), as if typed.
    func put(_ text: String) {
        setInput(text)
        saveDraft()
    }

    private func typingOut(_ on: Bool) {
        guard let c = cid else { return }
        Task { _ = try? await api.post("/api/chats/\(c.enc)/typing", .of(["on": on])) }
    }

    private(set) var otherDraft: Draft?
    private(set) var draftIssue: String?
    @ObservationIgnored private var syncing = false
    @ObservationIgnored private var draftAgain = false
    @ObservationIgnored private var draftDelay: Task<Void, Never>?
    /// The time a draft gets to be saved once Beetle is no longer in front.
    @ObservationIgnored private let draftHold = StayAwake("beetle.draft")

    static func refreshDrafts(in items: [RailItem], of who: Owner?) {
        for item in items {
            guard let model = known[Place(who: who, key: item.key)], model.visible, model.here,
                  model.drafts.state(item.key).needsRead(for: item) else { continue }
            model.syncDraft()
        }
    }

    static func resumeDrafts() {
        guard SessionStore.shared.owner != nil else { return }
        for key in Set(Beetle.drafts.pending()) {
            let m = of(key)
            m.recoverVoice()
            let state = m.drafts.state(key)
            if state.change != nil { m.repo.draftChanged(key, state: state) }
            m.syncDraft()
        }
    }

    static func backgroundDrafts() {
        for model in known.values { model.flushDraft(background: true) }
    }

    private func flushDraft(background: Bool = false) {
        guard let owner, here else { return }
        keepDraft()
        let state = drafts.state(key)
        guard state.change != nil, state.other == nil else { return }
        if background { draftHold.take() }
        syncDraft()
    }

    private func restoreDraft(_ state: DraftState) {
        let d = state.draft ?? Draft()
        otherDraft = state.other
        if input != d.text { setInput(d.text) }
        if reply?.id != d.replyTo { reply = d.replyTo.map { Reply(id: $0, from: Who(name: d.replyFrom ?? ""), text: d.replyText ?? "") } }
        attachments = d.attachments
    }

    func resolveDraft(useOther: Bool) {
        var state = drafts.state(key)
        guard let other = state.other, here else { return }
        state.version = state.otherVersion
        if useOther { state = DraftState(draft: other, version: state.version) }
        state.other = nil
        state.otherVersion = ""
        if drafts.save(key, state) {
            repo.draftChanged(key, state: state)
            restoreDraft(state)
            syncDraft()
        } else { storageWarning() }
    }

    private func storageWarning() { Toast.show("Couldn’t save on this \(Device.noun). Free up space before closing the chat.") }

    /// What is being typed is only in the composer until they stop: then it is a draft, kept and sent once.
    @ObservationIgnored private var resting: Task<Void, Never>?
    @ObservationIgnored private var keptAt = Date.distantPast
    static let pause = 1.0

    private func typed() {
        if resting == nil { keptAt = Date() }
        resting?.cancel()
        resting = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(Self.pause)) } catch { return }
            guard let self else { return }
            self.keepDraft()
            if self.drafts.state(self.key).change != nil { self.syncDraft() }
        }
        // Somebody who writes on and on loses nothing either, should Beetle stop under them.
        if Date().timeIntervalSince(keptAt) > 10 { keptAt = Date(); store() }
    }

    /// Puts what is in the composer by, on this device.
    @discardableResult private func keepDraft() -> Bool {
        resting?.cancel()
        resting = nil
        return store()
    }

    @discardableResult func saveDraft() -> Bool {
        let was = drafts.state(key).change
        guard keepDraft() else { return false }
        let now = drafts.state(key)
        if now.change != was { syncDraft(soon: now.draft != nil) }
        return true
    }

    @discardableResult private func store() -> Bool {
        guard editing == nil, here else { return false }
        let d = Draft(text: input, replyTo: reply?.id, replyFrom: reply?.from.label, replyText: reply?.text, attachments: attachments)
        var state = drafts.state(key)
        if state.draft == (d.isEmpty ? nil : d) { return true }
        state.edit(d)
        guard drafts.save(key, state) else { storageWarning(); return false }
        repo.draftChanged(key, state: state)
        return true
    }

    func retryDraft() {
        draftIssue = nil
        syncDraft()
    }

    // Typing has its own wait (`typed`); `soon` is for the other changes, a file or a reply. Leaving the chat,
    // deleting the draft or learning of a remote revision is not waited with.
    private func syncDraft(soon: Bool = false) {
        guard let owner, here else { return }
        if soon && visible && Beetle.foreground {
            guard draftDelay == nil, !syncing else { return }
            draftDelay = Task { [weak self] in
                do { try await Task.sleep(for: .milliseconds(250)) } catch { return }
                self?.syncDraft()
            }
            return
        }
        draftDelay?.cancel()
        draftDelay = nil
        if resting != nil { keepDraft() }
        if syncing { draftAgain = true; return }
        syncing = true
        Task {
            var changedDuringRequest = false
            defer {
                syncing = false
                if draftAgain || changedDuringRequest {
                    let soon = !draftAgain
                    draftAgain = false
                    syncDraft(soon: soon)
                }
                if !syncing && uploads.isEmpty { draftHold.release() }
            }
            guard here else { return }
            var sent = drafts.state(key)
            guard sent.other == nil, editing == nil || sent.change != nil else { return }
            let missing = sent.draft?.attachments.filter { $0.ref == nil && $0.gif == nil } ?? []
            if !missing.isEmpty {
                for a in missing { upload(a) }
                if uploads.isEmpty { draftIssue = "Draft saved only on this \(Device.noun)" }
                return
            }
            if sent.change != nil && !sent.attempted {
                sent.attempted = true
                guard drafts.save(key, sent) else { storageWarning(); return }
            }
            let url = "\(base)/chat/draft?account=\(owner.accountId.enc)"
            do {
                let r = try await (sent.change == nil ? api.get(url) : api.put(url, sent.request))
                guard here else { return }
                var now = drafts.state(key)
                var next = now
                try next.answered(sent, response: r, editing: editing != nil)
                // (Other words came while they are typing: theirs are a draft first, and not written over.)
                if next.draft != now.draft, resting != nil {
                    keepDraft()
                    now = drafts.state(key)
                    next = now
                    try next.answered(sent, response: r, editing: editing != nil)
                }
                draftIssue = nil
                if next != now {
                    guard drafts.save(key, next) else { storageWarning(); return }
                    repo.draftChanged(key, state: next)
                    if next.draft != now.draft && editing == nil { restoreDraft(next) }
                    otherDraft = next.other
                }
                changedDuringRequest = next.change != nil && next.change != sent.change && next.other == nil
            } catch {
                guard here else { return }
                let current = drafts.state(key)
                changedDuringRequest = current.change != sent.change
                if current.change != nil && current.draft != nil {
                    draftIssue = "Draft saved only on this \(Device.noun)"
                } else if current.change != nil || current.draft != nil || repo.item(key)?.draftPreview != nil {
                    draftIssue = "Couldn’t sync draft"
                }
            }
        }
    }

    @discardableResult private func saveOutbox() -> Bool {
        guard here, drafts.saveOutbox(key, outbox) else { storageWarning(); return false }
        return true
    }

    func startReply(_ e: Entry) {
        endEdit()
        let from: Who
        if e.mine { from = Who(id: me ?? "", name: "You") } else if e.role == "silicon" { from = who } else { from = e.from ?? Who(name: "Someone") }
        var r = Reply(id: e.id, from: from, text: ChatActs.snippet(e))
        r.code = e.code
        reply = r
        saveDraft()
    }

    func cancelReply() { reply = nil; saveDraft() }

    private static let commandWord = ChatRx("^/([\\w-]*)")

    /// The share sheet can provide more files than one DM message accepts.
    static func messages(text: String, attachments: [Attachment], replyTo: String?, model: String?) -> [Outgoing] {
        let limit = 100
        return stride(from: 0, to: max(1, attachments.count), by: limit).map { index in
            Outgoing(nonce: nonce(), text: index == 0 ? text : "",
                     attachments: Array(attachments.dropFirst(index).prefix(limit)),
                     replyTo: index == 0 ? replyTo : nil, model: model)
        }
    }

    /// Sends what is in the composer; a whole "/command" runs instead.
    func send() {
        Counted.control("composer.send")
        let text = input.trimmingCharacters(in: .whitespacesAndNewlines)
        if editing != nil { saveEdit(text); return }
        if attachments.isEmpty && text.hasPrefix("/") {
            let rest = String(text.dropFirst())
            let name = String(rest.prefix { !$0.isWhitespace })
            if let cmd = commands().first(where: { $0.name == name }) {
                setInput("")
                suggestions = []
                saveDraft()
                onCommand?(cmd, String(rest.dropFirst(name.count)).trimmingCharacters(in: .whitespaces))
                return
            }
        }
        // (Files still on their way to Beetle go with it: the message is in the thread now, and
        // follows them the moment the last one is there.)
        if text.isEmpty && attachments.isEmpty { return }
        if text.utf16.count > 40_000 { Toast.show("That message is too long (40,000 characters at most)."); return }
        let messages = Self.messages(text: text, attachments: attachments, replyTo: reply?.id, model: silicon ? model : nil)
        outbox.append(contentsOf: messages)
        guard saveOutbox() else { outbox.removeLast(messages.count); return }
        lastSent = messages.last?.nonce
        setInput("")
        attachments = []
        reply = nil
        suggestions = []
        saveDraft()
        sentHere = true
        if !silicon { typingOut(false) }
        for o in messages { deliver(o) }
        sent()
    }

    /// A sticker goes by itself, answering what is being answered. What is being written stays.
    func send(_ s: Sticker) {
        let o = Outgoing(text: "", attachments: [s.attachment], replyTo: reply?.id, model: silicon ? model : nil)
        outbox.append(o)
        guard saveOutbox() else { outbox.removeLast(); return }
        lastSent = o.nonce
        reply = nil
        sentHere = true
        deliver(o)
        sent()
    }

    /// Words a silicon's own button sends as the carbon's message. What is being written stays.
    func say(_ words: String) {
        let text = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        let messages = Self.messages(text: text, attachments: [], replyTo: nil, model: silicon ? model : nil)
        outbox.append(contentsOf: messages)
        guard saveOutbox() else { outbox.removeLast(messages.count); return }
        lastSent = messages.last?.nonce
        sentHere = true
        for o in messages { deliver(o) }
        sent()
    }

    /// Sent from here: a click in the hand, the system hears of the chat, and a silicon's work is followed.
    private func sent() {
        Feel.send()
        Beetle.notifier.sent(key: key, title: title, who: who, group: group, of: owner)
        if silicon { Working.expect(key: key, title: title, who: who, of: owner) }
    }

    // ---------- a chat that listed itself ----------

    /// Someone on this Beetle wrote first, and the carbon has not kept or removed the chat yet.
    /// (The list is what says so, once it has been read: it hears of an answer given elsewhere
    /// even while this chat was not being followed.)
    var asked: Bool { ChatAsked.shows(repo.railLoaded ? repo.item(key) : item) }

    /// A message of the carbon's went out here: that keeps the chat, with no call of its own.
    private func kept() {
        guard item?.request == true else { return }
        item = ChatAsked.sent(item)
        repo.wrote(in: key)
        if visible { look() }
    }

    /// "Accept": kept at once, and asked for again if Beetle would not.
    func keepChat() {
        if let inv = repo.request(key) {
            // They are told their message was read from here on.
            item = ChatAsked.sent(item)
            Feel.tap()
            repo.answer(inv, "accept") { [weak self] in
                guard let self else { return }
                item = repo.item(key) ?? item
                reread()
            }
            return
        }
        guard let it = item, it.request, !answering else { return }
        answering = true
        item = ChatAsked.sent(item)
        repo.wrote(in: key)
        Feel.tap()
        Task {
            defer { answering = false }
            do {
                try await repo.keep(it)
                item = repo.item(key) ?? item
            } catch {
                item = it
                repo.put(back: it)
                Feel.warn()
                Toast.show(error.saying)
            }
        }
    }

    /// "Decline": the chat leaves the list and its page closes, at once; it comes back
    /// to the list if Beetle would not.
    func removeChat() {
        if let inv = repo.request(key) { gone = true; repo.answer(inv, "decline"); return }
        guard !answering else { return }
        answering = true
        let was = repo.item(key) ?? item
        repo.hide(key)
        gone = true
        Task {
            defer { answering = false }
            do { try await repo.remove(chat: key) } catch {
                if let was { repo.put(back: was) }
                Feel.warn()
                Toast.show(error.saying)
            }
        }
    }

    /// A message's own attachments as Beetle has them, each still knowing its file here.
    static func settled(_ got: [Attachment], from sent: [Attachment]) -> [Attachment] {
        guard got.count == sent.count else { return got }
        return zip(got, sent).map { g, s in
            var g = g
            if g.local == nil, s.local != nil, g.kind == s.kind { g.local = s.local }
            return g
        }
    }

    /// Whether everything a message carries is with Beetle, so the message itself can go.
    static func ready(_ o: Outgoing) -> Bool { !o.attachments.contains { $0.ref == nil && $0.gif == nil } }

    private func mark(_ nonce: String, waiting: Bool, failed: Bool) {
        guard let i = outbox.firstIndex(where: { $0.nonce == nonce }) else { return }
        outbox[i].waiting = waiting
        outbox[i].failed = failed
        saveOutbox()
    }

    private func deliver(_ given: Outgoing) {
        guard let o = outbox.first(where: { $0.nonce == given.nonce }) else { return }
        if sending[o.nonce] != nil { return }
        // Its files first: each goes to Beetle (once), and the message follows the last of them.
        let missing = o.attachments.filter { $0.ref == nil && $0.gif == nil }
        if !missing.isEmpty {
            for a in missing where a.local.flatMap({ uploads[$0] }) == nil {
                guard ChatFiles.localFile(a) != nil else {
                    mark(o.nonce, waiting: false, failed: true)
                    Toast.show("\(a.name.isBlank ? "A file" : a.name) is no longer on this \(Device.noun).")
                    return
                }
                upload(a)
            }
            return
        }
        // One after another, as they were written. Only one whose files are still on their way is overtaken.
        let before = outbox.prefix { $0.nonce != o.nonce }.last { sending[$0.nonce] != nil }.flatMap { sending[$0.nonce] }
        sending[o.nonce] = Task { [weak self] in
            await before?.value
            guard let self, let owner = self.owner else { return }
            defer { self.sending[o.nonce] = nil }
            if !Task.isCancelled, here, self.outbox.prefix(while: { $0.nonce != o.nonce }).contains(where: \.waiting) {
                self.mark(o.nonce, waiting: true, failed: false)
                Outbox.later()
                return
            }
            var tries = 0
            while !Task.isCancelled && here {
                do {
                    var e = Entry(try await self.api.post("\(self.base)/chat?account=\(owner.accountId.enc)", o.body))
                    guard here else { return }
                    e.nonce = e.nonce ?? o.nonce
                    self.take(e)
                    self.kept()
                    return
                } catch {
                    if error is CancellationError || !here { return }
                    let err = error as? ApiError ?? .unreachable
                    tries += 1
                    let soft = err.offline || err.status >= 500
                    // Offline, or Beetle busy: tried again a few times; anything else is the message's own trouble.
                    if soft && tries < 4 {
                        try? await Task.sleep(nanoseconds: UInt64(1_500_000_000 * tries))
                        continue
                    }
                    self.mark(o.nonce, waiting: soft, failed: !soft)
                    // No connection (or Beetle busy): it waits, and goes by itself once it can.
                    if soft { Outbox.later() } else { Feel.warn(); Toast.show(err.saying) }
                    return
                }
            }
        }
    }

    func retry(_ o: Outgoing) {
        guard let i = outbox.firstIndex(where: { $0.nonce == o.nonce }) else { return }
        outbox[i].failed = false
        outbox[i].waiting = false
        saveOutbox()
        deliver(outbox[i])
    }

    func discard(_ o: Outgoing) {
        sending[o.nonce]?.cancel()
        for a in o.attachments where a.ref == nil {
            guard let l = a.local else { continue }
            uploads[l]?.task?.cancel()
            uploads[l] = nil
        }
        outbox.removeAll { $0.nonce == o.nonce }
        saveOutbox()
    }

    /// A message that waits for a connection with files still to go, tried again from outside its
    /// page (Outbox). True when it still waits afterwards.
    func resend(_ nonce: String) async -> Bool {
        guard let o = outbox.first(where: { $0.nonce == nonce }) else { return false }
        retry(o)
        for a in o.attachments { if let l = a.local, let t = uploads[l]?.task { await t.value } }
        if let t = sending[nonce] { await t.value }
        return outbox.first { $0.nonce == nonce }?.waiting == true
    }

    func attachGif(_ g: Gif) {
        guard !attachments.contains(where: { $0.gif != nil }) else { Toast.show("Send one GIF at a time."); return }
        guard attachments.count < 100 else { Toast.show("Up to 100 files in one message."); return }
        var a = Attachment()
        a.kind = "gif"; a.url = g.url; a.preview = g.previewUrl; a.name = g.title.isBlank ? "GIF" : g.title
        a.width = g.width; a.height = g.height; a.gif = g
        attachments.append(a)
        saveDraft()
    }

    // ---------- one message: its words changed, or deleted for everyone ----------

    /// The message whose words are in the composer, and what was there before (`was`) to put back after.
    struct Editing: Hashable {
        var id: String
        var was: String
        var snippet: String
    }

    private(set) var editing: Editing?

    func startEdit(_ e: Entry) {
        guard ChatActs.held(e, dm: repo.features.dm) else { return }
        endEdit()
        cancelReply()
        editing = Editing(id: e.id, was: input, snippet: ChatActs.snippet(e))
        setInput(e.text)
        suggestions = []
    }

    func endEdit() {
        guard let was = editing?.was else { return }
        editing = nil
        setInput(was)
        suggestions = []
        saveDraft()
        // A cloud read that finished during the edit deferred replacing the composer.
        syncDraft()
    }

    private func saveEdit(_ text: String) {
        guard let id = editing?.id else { return }
        guard let e = entries.first(where: { $0.id == id }), let code = e.code else { endEdit(); return }
        if text.isEmpty { Toast.show("Write something, or delete the message."); return }
        if text.utf16.count > 40_000 { Toast.show("That message is too long (40,000 characters at most)."); return }
        endEdit()
        if text == e.text.trimmingCharacters(in: .whitespacesAndNewlines) { return }
        func show(_ m: ChatModel, _ words: String, _ edited: Bool) {
            if let i = m.entries.firstIndex(where: { $0.id == id }) { m.entries[i].text = words; m.entries[i].edited = edited }
        }
        Feel.tap()
        let path = "\(base)/chat/messages/\(code.enc)"
        change({ show($0, text, true) }, back: { show($0, e.text, e.edited) }) { m in
            let got = Entry(try await m.api.patch(path, .of(["text": text])))
            if got.id == id { m.take(got) }
        }
    }

    /// Out of the thread; a reply that quoted it says it is gone, as a thread read again would.
    private func drop(_ id: String) {
        entries.removeAll { $0.id == id }
        pins.removeAll { $0.id == id }
        for i in entries.indices {
            if var r = entries[i].reply, r.id == id, !r.gone { r.text = ""; r.gone = true; entries[i].reply = r }
        }
        if reply?.id == id { cancelReply() }
        if editing?.id == id { endEdit() }
    }

    /// The carbon gives a message an emoji, beside any they gave it before, or takes that one back.
    /// Everyone with the chat open sees it (they hear `reaction`, as this device does). What Beetle
    /// says when it will not (a message that has all the reactions it can hold) is shown.
    func react(_ e: Entry, _ r: ChatReact) {
        let was = entries.first { $0.id == e.id }?.reactions ?? e.reactions
        let path = "\(base)/chat/messages/\(e.id.enc)/reaction"
        change({ m in withAnimation(.snappy(duration: 0.2)) { m.setReactions(e.id, ChatActs.reacted(was, r)) } }, back: { $0.setReactions(e.id, was) }) { m in
            let got = try await m.api.put(path, ChatActs.body(r))
            m.setReactions(e.id, got.list("reactions", Reaction.init))
        }
    }

    private func setReactions(_ id: String, _ list: [Reaction]) {
        guard let i = entries.firstIndex(where: { $0.id == id }) else { return }
        let next = list.filter { !$0.emoji.isEmpty }
        guard entries[i].reactions != next else { return }
        entries[i].reactions = next
        keep(entries[i])
    }

    /// Deletes these messages for everyone in the chat (the screen asked first). They leave the
    /// thread at once; one Beetle would not delete comes back where it was.
    func remove(_ ids: [String]) {
        let list = entries.filter { ids.contains($0.id) && $0.code != nil }
        guard !list.isEmpty else { return }
        let before = entries
        withAnimation(.snappy(duration: 0.25)) { list.forEach { drop($0.id) } }
        Task {
            var problem: Error?
            var back: [Entry] = []
            for e in list {
                guard let code = e.code else { continue }
                do { try await Api.settling { try await api.delete("\(base)/chat/messages/\(code.enc)") } } catch {
                    // Gone already (deleted elsewhere): as asked.
                    if (error as? ApiError)?.status == 404 { continue }
                    problem = problem ?? error
                    back.append(e)
                }
            }
            if !back.isEmpty {
                withAnimation(.snappy(duration: 0.25)) {
                    for e in back where !entries.contains(where: { $0.id == e.id }) { insert(e); if e.pinned != nil { pins = Pins.took(e, pins) } }
                    // What answered one of them says so again.
                    for i in entries.indices {
                        if let r = entries[i].reply, back.contains(where: { $0.id == r.id }), let old = before.first(where: { $0.id == entries[i].id })?.reply { entries[i].reply = old }
                    }
                }
            }
            if let owner {
                let gone = list.filter { e in !back.contains(where: { $0.id == e.id }) }.map(\.id)
                ChatWrites.send { [key] in await ChatArchive.shared.heard(key, owner: owner, gone: gone) }
            }
            if let problem {
                Feel.warn()
                let ids = back.map(\.id)
                Toast.show(problem.saying, again: (problem as? ApiError)?.soft == true ? { [weak self] in self?.remove(ids) } : nil)
            }
        }
    }

    func insertText(_ s: String) {
        let ns = input as NSString
        let a = min(max(0, cursor), ns.length)
        setInput(ns.substring(to: a) + s + ns.substring(from: a), cursor: a + (s as NSString).length)
        suggest()
        saveDraft()
    }

    /// A link (a Briefcase file chosen to send) where the cursor is, with room around it.
    func insertLink(_ link: String) {
        let ns = input as NSString
        let a = min(max(0, cursor), ns.length)
        insertText(OpenLinks.spaced(link, after: ns.substring(to: a)))
    }

    // ---------- files and voice notes ----------

    /// A file of this device, to go with the next message: shown at once, and sent to Beetle now so
    /// the message itself goes in a moment.
    func attach(file: URL, name given: String? = nil, mime given2: String? = nil) {
        let name = given.flatMap { $0.isBlank ? nil : $0 } ?? file.lastPathComponent
        let size = (try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? -1
        let ext = (name as NSString).pathExtension.lowercased()
        let mime = given2.flatMap { $0.isBlank ? nil : $0 } ?? UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
        let max = repo.features.maxBytes
        if size > max { Toast.show("\(name) is too big to send (\(bytes(max)) at most)."); return }
        var local = Attachment()
        local.kind = ChatActs.kind(ofMime: mime)
        local.name = name
        local.mime = mime
        local.size = size >= 0 ? size : nil
        local.local = file.absoluteString
        if attachments.contains(where: { $0.local == local.local }) { return }
        if (local.kind == "image" || local.kind == "gif"), let (w, h) = ChatFiles.pictureSize(file) {
            local.width = w
            local.height = h
        }
        withAnimation(.snappy(duration: 0.22)) { attachments.append(local) }
        saveDraft()
        upload(local)
    }

    /// Sends one file of this device to Beetle, once however often it is asked. When Beetle has it,
    /// it has its `ref` wherever it is (the composer, a message on its way) and a message that
    /// waited for it goes. A failed upload stays local and can be retried.
    private func upload(_ a: Attachment) {
        guard let owner, here, let key = a.local, uploads[key] == nil, let file = ChatFiles.localFile(a) else { return }
        let mime = a.mime ?? "application/octet-stream"
        let name = a.name.isBlank ? file.lastPathComponent : a.name
        let up = ChatUpload(size: Swift.max(0, a.size ?? 0))
        uploads[key] = up
        up.task = Task {
            var got: Attachment?
            var problem: Error?
            do {
                // A voice note says so (Beetle writes down its words as it takes it); a video says how big it is.
                let about = a.voice ? "?voice=1&duration=\(a.duration)" : mime.hasPrefix("video/") ? await Self.videoAbout(file) : ""
                try Task.checkCancellation()
                guard here else { return }
                let route = "\(base)/chat/upload\(about)" + (about.isEmpty ? "?" : "&") + "account=\(owner.accountId.enc)"
                let r = try await api.upload(route, mime: mime, name: name, file: file) { sent, all in
                    Task { @MainActor in up.told(sent: Int(sent), of: Int(all)) }
                }
                guard r["attachment"].isObject else { throw ApiError(status: 500, code: "bad_answer", message: "That file couldn’t be sent.", hint: nil) }
                var a2 = Attachment(r["attachment"])
                a2.local = key
                if a2.width == nil || a2.height == nil { a2.width = a.width; a2.height = a.height }
                got = a2
            } catch { problem = error }
            // Taken out while it went: stopped on purpose, and nothing is said.
            let stopped = Task.isCancelled || problem is CancellationError
            if uploads[key] === up { uploads[key] = nil }
            defer { if uploads.isEmpty && !syncing { draftHold.release() } }
            guard here else { return }
            if let got, !stopped { uploaded(key, got) } else if let problem, !stopped { notUploaded(key, problem) }
        }
    }

    private func uploaded(_ local: String, _ got: Attachment) {
        if let i = attachments.firstIndex(where: { $0.local == local }) {
            attachments[i] = got
            saveDraft()
        }
        var changed: [String] = []
        for i in outbox.indices {
            for j in outbox[i].attachments.indices where outbox[i].attachments[j].local == local && outbox[i].attachments[j].ref == nil {
                outbox[i].attachments[j] = got
                changed.append(outbox[i].nonce)
            }
        }
        guard !changed.isEmpty else { return }
        saveOutbox()
        for o in outbox where changed.contains(o.nonce) && Self.ready(o) && !o.failed { deliver(o) }
    }

    private func notUploaded(_ local: String, _ error: Error) {
        let err = error as? ApiError ?? .unreachable
        if attachments.contains(where: { $0.local == local && $0.ref == nil }) {
            draftIssue = "Draft saved only on this \(Device.noun)"
            if !err.offline { Toast.show("File kept on this \(Device.noun). " + err.saying) }
        }
        // A message on its way with it: no connection, and it waits for one; else it did not go.
        let soft = err.offline || err.status >= 500
        var any = false
        for o in outbox where o.attachments.contains(where: { $0.local == local && $0.ref == nil }) && !o.failed {
            mark(o.nonce, waiting: soft, failed: !soft)
            any = true
        }
        guard any else { return }
        if soft { Outbox.later() } else { Feel.warn(); Toast.show(err.saying) }
    }

    /// What another app handed over, for this chat (its files are Beetle's own by now): into the
    /// composer, to send when the carbon is ready. Whether the chat is on screen or not.
    func take(_ words: String?, files: [(url: URL, name: String, mime: String?)]) {
        if let t = words, !t.isBlank {
            // Put where the words end, not where the caret was left.
            cursor = (input as NSString).length
            insertText(input.isBlank ? t : "\n" + t)
        }
        for f in files { attach(file: f.url, name: f.name, mime: f.mime) }
    }

    /// A video's size and length, read from the file itself (see `ChatActs.videoQuery`).
    private static func videoAbout(_ file: URL) async -> String {
        let asset = AVURLAsset(url: file)
        guard let track = try? await asset.loadTracks(withMediaType: .video).first,
              let size = try? await track.load(.naturalSize), let t = try? await track.load(.preferredTransform) else { return "" }
        let seconds = (try? await asset.load(.duration)).map { CMTimeGetSeconds($0) } ?? 0
        let angle = Int((atan2(t.b, t.a) * 180 / .pi).rounded())
        let rotation = ((angle % 360) + 360) % 360
        return ChatActs.videoQuery(width: Int(size.width), height: Int(size.height), rotation: rotation, durationMs: seconds.isFinite ? Int(seconds * 1000) : nil)
    }

    /// Out of the composer; one still on its way stops going (its request is cancelled).
    func removeAttachment(_ a: Attachment) {
        if a.ref == nil, let key = a.local, let up = uploads[key], !outbox.contains(where: { $0.attachments.contains { $0.local == key } }) {
            up.task?.cancel()
            uploads[key] = nil
        }
        withAnimation(.snappy(duration: 0.22)) { attachments.removeAll { $0 == a } }
        saveDraft()
    }

    private func recoverVoice() {
        guard let path = drafts.recording(key), !ChatRecorder.active.contains(path) else { return }
        guard let url = ChatFiles.localURL(path) else { return }
        let size: Int
        do { size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0 }
        catch CocoaError.fileReadNoSuchFile { drafts.recording(key, nil); return }
        catch { return }
        guard size > 0 else { drafts.recording(key, nil); return }
        if attachments.contains(where: { $0.local == path }) || outbox.contains(where: { $0.attachments.contains { $0.local == path } }) {
            drafts.recording(key, nil)
            return
        }
        voice(url, durationMs: size / 8, send: false)
    }

    /// An interruption is a draft. Only the Send button moves a recording into the outbox.
    func voice(_ file: URL, durationMs: Int, send: Bool) {
        guard here else { return }
        var a = Attachment()
        a.kind = "audio"
        a.name = "voice-note.aac"
        a.mime = "audio/aac"
        a.size = (try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? nil
        a.voice = true
        a.duration = Swift.max(1, durationMs)
        a.local = file.absoluteString
        if send {
            let o = Outgoing(nonce: Self.nonce(), text: "", attachments: [a], replyTo: reply?.id, model: silicon ? model : nil)
            outbox.append(o)
            if saveOutbox() {
                drafts.recording(key, nil)
                reply = nil
                saveDraft()
                lastSent = o.nonce
                sentHere = true
                if !silicon { typingOut(false) }
                deliver(o)
                sent()
                return
            }
            outbox.removeLast()
        }
        attachments.append(a)
        if saveDraft() { drafts.recording(key, nil); Toast.show("Voice note saved as a draft.") }
    }

    // ---------- what the silicon is doing ----------

    func stopReply() {
        Feel.tap()
        Task {
            do { try await api.post("\(base)/chat/stop"); live = nil; Working.answered(key: key, of: owner) } catch { Toast.show(error.saying) }
        }
    }

    func fresh() {
        Task {
            do {
                try await api.post("\(base)/chat/fresh")
                Toast.show("\(title) starts fresh. The messages stay here.")
                await load()
            } catch { Toast.show(error.saying) }
        }
    }

    struct Models: Hashable {
        var names: [String] = []
        var def: String?
    }

    /// web/tabhost.js modelsFor: the running silicon's own list, else the models it was set up with.
    func models() -> Models {
        guard let s = spec else { return Models() }
        let all = s.raw["status"]["models"].object ?? [:]
        let live = s.status?.state == "running" && !all.isEmpty ? all : nil
        var names: [String]
        if let live {
            // In the order it was set up with, then whatever else it has.
            let set = s.models.map(\.name).filter { $0 != "default" && live[$0] != nil }
            names = set + live.keys.filter { $0 != "default" && !set.contains($0) }.sorted()
        } else {
            names = s.models.map(\.name)
        }
        var def: String?
        if let live, let d = live["default"] { def = names.first { live[$0] == d } }
        if def == nil, let d = s.defaultModel, names.contains(d) { def = d }
        return Models(names: names, def: def ?? names.first)
    }

    // ---------- "/" and "@" ----------

    func commands() -> [ChatCommand] {
        var out: [ChatCommand] = []
        let talk = !(problem != nil && entries.isEmpty)
        if silicon && !guest { out.append(ChatCommand(name: "new-session", icon: Ph.notePencil, hint: "Start fresh, keep messages")) }
        if Access.shared.offers("ring") { out.append(ChatCommand(name: "call", icon: Ph.phone, hint: "Start a call")) }
        if silicon && live != nil { out.append(ChatCommand(name: "stop", icon: Ph.stop, hint: "Stop the reply")) }
        if silicon && !guest && models().names.count > 1 { out.append(ChatCommand(name: "model", icon: Ph.brain, hint: "Change the model", words: true)) }
        if repo.features.gifs && talk { out.append(ChatCommand(name: "gif", icon: Ph.gif, hint: "Add a GIF", words: true)) }
        if repo.features.stickers && talk { out.append(ChatCommand(name: "sticker", icon: Ph.sticker, hint: "Send a sticker")) }
        out.append(ChatCommand(name: "emoji", icon: Ph.smiley, hint: "Pick an emoji"))
        if talk { out.append(ChatCommand(name: "attach", icon: Ph.paperclip, hint: "Attach files")) }
        if talk { out.append(ChatCommand(name: "voice", icon: Ph.microphone, hint: "Record a voice note")) }
        if silicon && !guest { out.append(ChatCommand(name: "settings", icon: Ph.gearSix, hint: "Open settings")) }
        if silicon && !guest { out.append(ChatCommand(name: "share", icon: Ph.userPlus, hint: "Share this silicon")) }
        if !silicon || cid != nil { out.append(ChatCommand(name: "info", icon: Ph.info, hint: "About this chat")) }
        return out
    }

    private static let slash = ChatRx("^\\s*/([\\w-]*)$")
    private static let at = ChatRx("(^|[\\s(])@([\\w:.-]*)$")

    private var beforeCaret: String {
        let ns = input as NSString
        return ns.substring(to: min(max(0, cursor), ns.length))
    }

    private func suggest() {
        let before = beforeCaret
        // A keyboard may put a space first, so leading spaces don't count. A message being edited is
        // never a command: Send saves its words.
        if editing == nil, let m = Self.slash.first(before) {
            let q = (before as NSString).substring(with: m.range(at: 1)).lowercased()
            let all = commands()
            let first = all.filter { $0.name.hasPrefix(q) }
            let rest = all.filter { c in !first.contains(c) && c.name.split(separator: "-").contains { $0.hasPrefix(q) } }
            // A "/" with nothing after it picks no row: Return sends it as typed.
            show((first + rest).map { ChatSuggestion(kind: "command", id: $0.name, title: "/\($0.name)", detail: $0.hint, icon: $0.icon) }, for: "command", q, at: m.range(at: 1).location, none: q.isEmpty)
            return
        }
        guard let m = Self.at.first(before) else {
            if !composing, let w = ChatEmojiWord.typing(before) {
                show(emoji(for: w.name), for: "emoji", w.name, at: w.start)     // (none: a sentence that goes on)
                fetchEmoji()
                return
            }
            if ChatEmojiWord.begins(before) { fetchEmoji() }
            shut = nil
            if !suggestions.isEmpty { suggestions = [] }
            return
        }
        let q = (before as NSString).substring(with: m.range(at: 2)).lowercased()
        let from = m.range(at: 2).location
        show(mentions(for: q), for: "mention", q, at: from)
        looking?.cancel()
        looking = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 150_000_000)
            guard let self, !Task.isCancelled else { return }
            guard let list = await Mentions.shared.find(q), !Task.isCancelled else { return }
            self.found = list
            if self.beforeCaret.hasSuffix("@\(q)") || q.isEmpty, Self.at.test(self.beforeCaret) { self.show(self.mentions(for: q), for: "mention", q, at: from) }
        }
    }

    /// The list opening is felt, lightly, as a tick. The same list shown again (more people found, say)
    /// keeps its place.
    private func show(_ all: [ChatSuggestion], for kind: String, _ q: String, at start: Int, none: Bool = false) {
        let place = "\(kind):\(start)", of = "\(kind):\(q)"
        if shut != place { shut = nil }
        let list = shut == nil ? all : []
        if suggestions.isEmpty && !list.isEmpty { Feel.tick() }
        let kept = of == listOf && !suggestions.isEmpty ? suggestionAt.flatMap { s in list.first { $0.id == s.id } } : nil
        let at = kept ?? (none ? nil : list.first)
        listOf = of
        openedAt = place
        if suggestions != list { suggestions = list }
        if suggestionAt != at { suggestionAt = at }
    }
    @ObservationIgnored private var openedAt = ""

    /// The pointer is on one of them: that one is marked.
    func mark(_ s: ChatSuggestion) { if suggestionAt != s { suggestionAt = s } }

    /// A real keyboard's arrows, Return, Tab and Esc, while the list is open. False: not the list's.
    func listKey(_ k: ChatListKey) -> Bool {
        guard let kind = suggestions.first?.kind else { return false }
        // The emoji stand in a row; in a list the arrows to the sides are the words'.
        if k == .left || k == .right, kind != "emoji" { return false }
        if !keyed { keyed = true }
        switch k {
        case .up, .down, .left, .right:
            let n = suggestions.count, by = k == .down || k == .right ? 1 : -1
            let i = suggestionAt.flatMap { suggestions.firstIndex(of: $0) }
            suggestionAt = suggestions[i.map { ($0 + by + n) % n } ?? (by > 0 ? 0 : n - 1)]
        case .take, .tab:
            guard let s = suggestionAt, suggestions.contains(s) else {
                if k == .tab { suggestions = []; return true }
                return false
            }
            pick(s)
        case .leave: suggestions = []
        case .close:
            shut = openedAt
            suggestions = []
        }
        return true
    }

    // ---------- ":smile" ----------

    /// The carbon's own that fit first, then everyone's.
    private func emoji(for q: String) -> [ChatSuggestion] {
        let store = ChatEmojiStore.shared
        let own = store.named(q).map { ChatSuggestion(kind: "emoji", id: $0.emoji, title: $0.emoji, image: $0.image) }
        let all = (store.set?.named(q) ?? []).map { ChatSuggestion(kind: "emoji", id: $0.emoji, title: ":\($0.name):") }
        return Array((own + all).prefix(40))
    }

    /// ":smile:" written in full becomes the emoji at once. One of the carbon's own stays as written.
    private func spelled() -> Bool {
        guard let w = ChatEmojiWord.full(beforeCaret) else { return false }
        let store = ChatEmojiStore.shared
        guard let set = store.set else { fetchEmoji(); return false }
        guard !store.own.contains(where: { $0.name.lowercased() == w.name }), let e = set.exact[w.name] else { return false }
        write(e, from: w.start)
        return true
    }

    /// In place of the word that began at `start`, up to the caret.
    private func write(_ s: String, from start: Int) {
        let ns = input as NSString, c = min(max(0, cursor), ns.length)
        guard start <= c else { return }
        setInput(ns.substring(to: start) + s + ns.substring(from: c), cursor: start + (s as NSString).length)
        suggestions = []
        saveDraft()
    }

    /// The list of emoji is read once, when the first of them is begun: then what was typed meanwhile is looked at.
    private func fetchEmoji() {
        Task { [weak self] in
            guard await ChatEmojiStore.shared.warm(), let self, !self.composing else { return }
            if !self.spelled(), ChatEmojiWord.typing(self.beforeCaret) != nil { self.suggest() }
        }
    }

    private func mentions(for q: String) -> [ChatSuggestion] {
        var order: [String] = []
        var pool: [String: Who] = [:]
        func put(_ w: Who, replace: Bool) {
            if pool[w.id] == nil { order.append(w.id); pool[w.id] = w } else if replace { pool[w.id] = w }
        }
        for w in info?.members ?? [] where !w.me && w.id != me && !w.deleted { put(w, replace: true) }
        if silicon { put(who, replace: true) }
        for w in found where w.id != me { put(w, replace: false) }
        for it in repo.items where !it.isGroup && it.accountId != nil { put(it.who, replace: false) }
        return order.compactMap { pool[$0] }
            .filter { w in q.isEmpty || w.id.lowercased().contains(q) || w.label.lowercased().split(separator: " ").contains { $0.hasPrefix(q) } }
            .prefix(40).map { ChatSuggestion(kind: "mention", id: $0.id, title: $0.label, detail: $0.id, who: $0) }
    }

    func pick(_ s: ChatSuggestion) {
        Feel.tap()
        if s.kind == "command" {
            guard let cmd = commands().first(where: { $0.name == s.id }) else { return }
            setInput("")
            saveDraft()
            suggestions = []
            onCommand?(cmd, "")
            return
        }
        let ns = input as NSString
        let c = min(max(0, cursor), ns.length)
        if s.kind == "emoji" {
            guard let w = ChatEmojiWord.typing(beforeCaret) else { suggestions = []; return }
            // A space already after it isn't doubled; the caret goes past it.
            let spaced = c < ns.length && [" ", "\u{a0}"].contains(ns.substring(with: NSRange(location: c, length: 1)))
            write(spaced ? s.id : "\(s.id) ", from: w.start)
            if spaced { setInput(input, cursor: cursor + 1) }
            return
        }
        let start = (ns.substring(to: c) as NSString).range(of: "@", options: .backwards).location
        guard start != NSNotFound else { return }
        setInput(ns.substring(to: start) + "@\(s.id) " + ns.substring(from: c), cursor: start + (s.id as NSString).length + 2)
        suggestions = []
        saveDraft()
    }

    /// Who wrote a message.
    func sender(_ e: Entry) -> Who {
        if e.mine { return repo.me?.account?.who ?? Who(name: "You") }
        if silicon && e.role == "silicon" { return who }
        guard let from = e.from else { return Who(name: "Someone") }
        return name(from.id) ?? from
    }

    /// Ids named in the messages here that nobody here has a name for: their saved names are asked for.
    func nameMentions() {
        var ids = Set<String>()
        for e in entries.suffix(400) + pins { for id in Mentions.ids(in: e.text) where name(id) == nil { ids.insert(id) } }
        if !ids.isEmpty { Mentions.shared.resolve(ids) }
    }

    /// Who an id is, for a mention chip: the chat's people, this silicon, the list, or the carbon.
    func name(_ id: String) -> Who? {
        if let w = info?.members.first(where: { $0.id == id }) { return w }
        if silicon && who.id == id { return who }
        if let it = repo.items.first(where: { $0.accountId == id }) { return it.who }
        if let w = found.first(where: { $0.id == id }) { return w }
        if let a = repo.me?.account, a.id == id { return a.who }
        return Mentions.shared.who(id)
    }

    /// A silicon's stream also carries, to its custodian, the turns of its other sessions (its own
    /// pulses, its chats with other people). Those name no carbon, and are never part of this chat
    /// (web/tabhost.js onEvent). This chat's own turns name the carbon they are for.
    nonisolated static func elsewhere(_ ev: JSON) -> Bool { ev.type.hasPrefix("turn.") && (ev.so("carbon") ?? "").isEmpty }

    static func nonce() -> String { Device.tag + UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(20) }
}

/// A message to go to: its id, and the message itself for when the thread can't be read back that far.
struct ChatGoal: Hashable {
    var id: String
    var entry: Entry?
    var stamp = UUID()
}

/// A silicon that can't think: when the chat says so, and in what words (the web's `stuckOver` and
/// `stuckWords`, web/tab/tab.js). The line goes where "Thinking…" would be, for as long as
/// something the carbon wrote is unanswered.
enum ChatStuck {
    /// The failed turns the line stands in for (they are not drawn while it shows), or nil when
    /// there is nothing to say: the silicon can think, it is working on a reply now, the chat is
    /// all answered, or the newest message is still on its way.
    static func over(_ entries: [Entry], sending: Bool, blocked: Blocked?, live: Bool) -> Set<String>? {
        guard blocked != nil, !live, !sending else { return nil }
        var failed = Set<String>()
        for e in entries.reversed() {
            // The silicon's turns without words (work, a failure) don't answer anything.
            if e.role == "silicon" && !e.bubbly {
                if e.failed { failed.insert(e.id) }
                continue
            }
            return e.role == "user" ? failed : nil
        }
        return nil
    }

    static func listed(_ words: [String]) -> String {
        words.count < 3 ? words.joined(separator: " and ") : words.dropLast().joined(separator: ", ") + " and " + (words.last ?? "")
    }

    static func words(_ b: Blocked, now: Date = Date()) -> String {
        let who = b.providers.isEmpty ? "its provider" : listed(b.providers)
        let many = b.providers.count > 1
        if b.reason != "limit" {
            let ask = !b.canFix ? b.custodian.map { " Ask \($0) to sign it in again." } ?? "" : ""
            return "Can’t answer: \(who) \(many ? "are" : "is") signed out.\(ask)"
        }
        var back = ""
        if let t = When.parse(b.resets) {
            let clock = When.clock(b.resets)
            back = Calendar.current.isDate(t, inSameDayAs: now) ? " Back at \(clock)." : " Back on \(day.string(from: t)) at \(clock)."
        }
        return "Can’t answer: \(who) \(many ? "have reached their limits" : "has reached its limit").\(back)"
    }

    /// The one small button, when this carbon can do something about it in the Home.
    static func button(_ b: Blocked) -> String? { !b.canFix ? nil : b.reason == "limit" ? "Add an account" : "Sign in" }

    private static let day: DateFormatter = {
        let f = DateFormatter()
        f.setLocalizedDateFormatFromTemplate("EEE MMM d")
        return f
    }()
}
