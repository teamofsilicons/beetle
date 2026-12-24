import SwiftUI
import Observation
import AVFoundation
import UniformTypeIdentifiers
import CryptoKit

/// A "/" command of the composer, as the web's (web/tab/tab.js COMMANDS).
struct ChatCommand: Hashable {
    var name: String
    var icon: String
    var hint: String
    var words = false
}

/// What the list above the composer offers: a command, someone to mention.
struct ChatSuggestion: Hashable, Identifiable {
    var kind: String
    var id: String
    var title: String
    var detail = ""
    var icon: String?
    var who: Who?
}

/// One chat on screen: a silicon's (`s:<handle>`) or any Silicon DM chat (`c:<conversation>`). It reads
/// the thread, follows its stream (server/routes-chat.js), and sends what the carbon writes with a
/// nonce, so a send tried again arrives once. What is typed and what is not sent yet is kept on the
/// phone as it changes (`Drafts`), and the thread as it was last read, so it opens at once.
@MainActor
@Observable
final class ChatModel {
    // ---------- the chats that were open lately stay in memory: going back to one shows it at once ----------

    private static var known: [String: ChatModel] = [:]
    private static var recent: [String] = []

    static func of(_ key: String) -> ChatModel {
        if let m = known[key] {
            recent.removeAll { $0 == key }
            recent.append(key)
            return m
        }
        let m = ChatModel(key: key)
        known[key] = m
        recent.append(key)
        while recent.count > 4 {
            let old = recent.removeFirst()
            if known[old]?.visible == true { recent.append(old); break }
            known[old] = nil
        }
        return m
    }

    /// Signed out: nothing of the carbon's chats stays.
    static func forgetAll() {
        for m in known.values { m.stop() }
        known = [:]
        recent = []
        ChatCache.clear()
    }

    let key: String
    let silicon: Bool
    let handle: String?
    private let cidOfKey: String?
    let base: String

    private var repo: Repo { Beetle.repo }
    private var api: Api { Beetle.api }
    private var drafts: Drafts { Beetle.drafts }

    var item: RailItem?
    var spec: SiliconSpec?
    var info: ChatInfo?
    private(set) var entries: [Entry] = []
    private(set) var outbox: [Outgoing] = []
    var live: Live?
    var state: String?
    /// Who is typing: their id and name, in the order they started.
    private(set) var typing: [(id: String, name: String)] = []
    private(set) var loading = true
    var problem: String?
    private(set) var via: String?
    /// The carbon wrote to a silicon here and it answered: time to offer notifications (once).
    var offerNotifications = false

    var input = ""
    /// Where the caret is in `input` (UTF-16, as the text view counts).
    var cursor = 0
    private(set) var reply: Reply?
    private(set) var attachments: [Attachment] = []
    var model: String?
    private(set) var suggestions: [ChatSuggestion] = []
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
    @ObservationIgnored private var sharedUploads = 0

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
        item = Beetle.repo.item(key)
        state = item?.state
        if let d = Beetle.drafts.draft(key) {
            input = d.text
            cursor = (d.text as NSString).length
            if let id = d.replyTo { reply = Reply(id: id, from: Who(name: d.replyFrom ?? ""), text: d.replyText ?? "") }
            attachments = d.attachments.filter { $0.ref != nil || $0.gif != nil }
        }
        outbox = Beetle.drafts.outbox(key)
        // What the thread was when it was last read: shown now, while Beetle answers.
        let kept = ChatCache.read(key)
        if !kept.isEmpty { entries = kept; loading = false }
    }

    // ---------- on screen, and off it ----------

    /// The chat is on screen: read it, follow it, and send what was on its way when the app last closed.
    func start() {
        visible = true
        repo.focus(key, cid: cid)
        Beetle.notifier.clearChat(key)
        item = repo.item(key) ?? item
        guard tasks.isEmpty else { return }
        let first = entries.isEmpty
        if first { loading = true }
        tasks.append(Task { [weak self] in await self?.load() })
        tasks.append(Task { [weak self] in
            guard let events = self.map({ $0.api.stream("\($0.base)/events") }) else { return }
            for await ev in events {
                guard let self, !Task.isCancelled else { break }
                self.onEvent(ev)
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
        // What waited for a connection and went in the background is no longer waiting here; what was
        // queued from outside (a notification's reply) shows here too.
        watchers.append(NotificationCenter.default.addObserver(forName: Outbox.sent, object: nil, queue: .main) { [weak self] n in
            let k = n.userInfo?["key"] as? String, nonce = n.userInfo?["nonce"] as? String
            Task { @MainActor in
                guard let self, k == self.key, let nonce else { return }
                let had = self.outbox.count
                self.outbox.removeAll { $0.nonce == nonce }
                if self.outbox.count != had { self.saveOutbox() }
                await self.load()
            }
        })
        watchers.append(NotificationCenter.default.addObserver(forName: Outbox.queued, object: nil, queue: .main) { [weak self] n in
            let k = n.userInfo?["key"] as? String
            Task { @MainActor in
                guard let self, k == self.key else { return }
                let mine = Set(self.outbox.map(\.nonce))
                self.outbox.append(contentsOf: self.drafts.outbox(self.key).filter { !mine.contains($0.nonce) })
            }
        })
        // What was on its way when the app last closed goes now (the nonce keeps it from arriving twice).
        for o in outbox where !o.failed { deliver(o) }
    }

    /// The chat left the screen (another page is over it, or it was closed).
    func stop() {
        visible = false
        if repo.focusedKey == key { repo.focus(nil, cid: nil) }
        tasks.forEach { $0.cancel() }
        tasks = []
        watchers.forEach { NotificationCenter.default.removeObserver($0) }
        watchers = []
        looking?.cancel()
        typing = []
        suggestions = []
        keep()
    }

    /// Back on screen with this chat open: what came for it while away is read here, not in a notification.
    func resumed() {
        guard visible else { return }
        Beetle.notifier.clearChat(key)
        repo.focus(key, cid: cid)
        Task { await load() }
    }

    private func keep() { ChatCache.write(key, entries) }

    // ---------- reading ----------

    func load() async {
        do {
            let h = History(try await api.get("\(base)/chat"))
            via = h.via
            takeHistory(h.entries)
            if silicon { live = h.live }
            problem = nil
            keep()
        } catch {
            if error is CancellationError { return }
            if entries.isEmpty { problem = error.saying }
        }
        loading = false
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

    private func takeHistory(_ list: [Entry]) {
        let ids = Set(list.map(\.id))
        // What arrived in the last moments while it was read stays; anything older it lacks was deleted.
        let newest = list.map { $0.at ?? "" }.max() ?? ""
        let extra = entries.filter { !ids.contains($0.id) && ($0.at ?? "") > newest }
        // A send's own name stays with its entry, also when a later read comes without it.
        var named: [String: String] = [:]
        for e in entries { if let n = e.nonce { named[e.id] = n } }
        var next: [Entry] = []
        next.reserveCapacity(list.count + extra.count)
        for var e in list {
            if e.nonce == nil, let n = named[e.id] { e.nonce = n }
            if let (s, at) = early.removeValue(forKey: e.id) { e = bump(e, s, at) }
            next.append(e)
        }
        if next != entries || !extra.isEmpty {
            entries = next
            extra.forEach(insert)
        }
        let nonces = Set(list.compactMap(\.nonce))
        let had = outbox.count
        outbox.removeAll { nonces.contains($0.nonce) }
        if outbox.count != had { saveOutbox() }
    }

    private func onEvent(_ ev: JSON) {
        switch ev.type {
        case "_open":
            if !loading { Task { await load() } }
        case "status":
            if let s = ev["status"].so("state") { state = s }
        case "message":
            if ev["entry"].isObject { take(Entry(ev["entry"])) }
        case "message.gone":
            if let id = ev.so("id") { drop(id) }
        case "history":
            if let list = ev["entries"].arrayOrNil { takeHistory(list.map(Entry.init)); keep() }
            if silicon, ev.object?["live"] != nil { live = ev.opt("live", Live.init) }
            problem = nil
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
            Working.answered(key: key)
            if ev["entry"].isObject { take(Entry(ev["entry"])) }
        default: break
        }
    }

    private func onFeed(_ ev: JSON) {
        guard ev.so("key") == key else { return }
        switch ev.type {
        case "typing":
            guard let id = ev.so("who") ?? ev["who"].so("id") else { return }
            let name = ev["who"].so("name") ?? info?.members.first { $0.id == id }?.label ?? String(id.split(separator: ":", maxSplits: 1).last ?? Substring(id))
            typing.removeAll { $0.id == id }
            if ev.b("on") { typing.append((id, name)) }
        case "conversation":
            Task { await loadInfo() }
        case "rail":
            item = repo.item(key) ?? item
        default: break
        }
    }

    private static let rank = ["sending": -1, "sent": 0, "delivered": 1, "read": 2]
    private func higher(_ a: String?, _ b: String?) -> String? {
        (b.flatMap { Self.rank[$0] } ?? -2) > (a.flatMap { Self.rank[$0] } ?? -2) ? b : a
    }

    /// A receipt on one of the carbon's own: how far it got, and when (web/tab/tab.js bump).
    private func bump(_ e: Entry, _ status: String?, _ at: String?) -> Entry {
        var e = e
        e.status = higher(e.status, status)
        if e.deliveredAt == nil, status == "delivered" || status == "read" { e.deliveredAt = at }
        if e.readAt == nil, status == "read" { e.readAt = at }
        return e
    }

    private func receipt(_ id: String, _ status: String, _ at: String?) {
        if let i = entries.firstIndex(where: { $0.id == id }) {
            if entries[i].mine { entries[i] = bump(entries[i], status, at) }
        } else {
            early[id] = (status, at)
        }
    }

    private func take(_ e0: Entry) {
        var e = e0
        if let (s, at) = early.removeValue(forKey: e.id) { e = bump(e, s, at) }
        if e.mine, let n = e.nonce {
            let had = outbox.count
            outbox.removeAll { $0.nonce == n }
            if outbox.count != had { saveOutbox() }
        }
        if let from = e.from?.id { typing.removeAll { $0.id == from } }
        if let i = entries.firstIndex(where: { $0.id == e.id }) {
            let was = entries[i]
            e.status = higher(was.status, e.status)
            e.changed = false
            e.nonce = e.nonce ?? was.nonce
            e.deliveredAt = e.deliveredAt ?? was.deliveredAt
            e.readAt = e.readAt ?? was.readAt
            entries[i] = e
        } else {
            insert(e)
            if !e.mine && e.bubbly {
                if silicon { Working.answered(key: key) }
                if visible && Beetle.foreground {
                    if let me, e.text.contains("@\(me)") { Feel.mention() } else { Feel.receive() }
                }
            }
            if !e.mine && e.bubbly && silicon && sentHere {
                Beetle.prefs.talkedToSilicon = true
                if !Beetle.prefs.notifyAsked { offerNotifications = true }
            }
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
    func edited(_ text: String, cursor c: Int) {
        let changed = text != input
        input = text
        cursor = c
        suggest()
        guard changed else { return }
        saveDraft()
        if editing == nil && !silicon && !text.isBlank {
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

    /// What is in the composer, kept on the phone. Not a message's words while they are edited: the draft is what comes back after.
    func saveDraft() {
        if editing != nil { return }
        drafts.saveDraft(key, Draft(text: input, replyTo: reply?.id, replyFrom: reply?.from.label, replyText: reply?.text,
                                    attachments: attachments.filter { $0.ref != nil || $0.gif != nil }))
    }

    private func saveOutbox() { drafts.saveOutbox(key, outbox) }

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

    /// Sends what is in the composer; a whole "/command" runs instead.
    func send() {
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
        if attachments.contains(where: { $0.ref == nil && $0.gif == nil }) { Toast.show("Wait for the upload to finish."); return }
        if text.isEmpty && attachments.isEmpty { return }
        if text.utf16.count > 40_000 { Toast.show("That message is too long (40,000 characters at most)."); return }
        let o = Outgoing(nonce: Self.nonce(), text: text, attachments: attachments, replyTo: reply?.id, model: silicon ? model : nil)
        outbox.append(o)
        lastSent = o.nonce
        saveOutbox()
        setInput("")
        attachments = []
        reply = nil
        suggestions = []
        saveDraft()
        sentHere = true
        if !silicon { typingOut(false) }
        deliver(o)
        sent()
    }

    /// Sent from here: a click in the hand, the system hears of the chat, and a silicon's work is followed.
    private func sent() {
        Feel.send()
        Beetle.notifier.sent(key: key, title: title, who: who, group: group)
        if silicon { Working.expect(key: key, title: title, who: who) }
    }

    private func deliver(_ o: Outgoing) {
        if sending[o.nonce] != nil { return }
        sending[o.nonce] = Task { [weak self] in
            guard let self else { return }
            defer { self.sending[o.nonce] = nil }
            var tries = 0
            while !Task.isCancelled {
                do {
                    var e = Entry(try await self.api.post("\(self.base)/chat", o.body))
                    e.nonce = e.nonce ?? o.nonce
                    self.take(e)
                    return
                } catch {
                    if error is CancellationError { return }
                    let err = error as? ApiError ?? .unreachable
                    tries += 1
                    let soft = err.offline || err.status >= 500
                    // Offline, or Beetle busy: tried again a few times; anything else is the message's own trouble.
                    if soft && tries < 4 {
                        try? await Task.sleep(nanoseconds: UInt64(1_500_000_000 * tries))
                        continue
                    }
                    if let i = self.outbox.firstIndex(where: { $0.nonce == o.nonce }) {
                        self.outbox[i].waiting = soft
                        self.outbox[i].failed = !soft
                        self.saveOutbox()
                    }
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
        outbox.removeAll { $0.nonce == o.nonce }
        saveOutbox()
    }

    func sendGif(_ g: Gif) {
        var a = Attachment()
        a.kind = "gif"; a.url = g.url; a.preview = g.previewUrl; a.name = g.title; a.width = g.width; a.height = g.height; a.gif = g
        let o = Outgoing(nonce: Self.nonce(), text: "", attachments: [a], replyTo: reply?.id)
        reply = nil
        saveDraft()
        outbox.append(o)
        lastSent = o.nonce
        saveOutbox()
        sentHere = true
        deliver(o)
        sent()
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
    }

    private func saveEdit(_ text: String) {
        guard let id = editing?.id else { return }
        guard let e = entries.first(where: { $0.id == id }), let code = e.code else { endEdit(); return }
        if text.isEmpty { Toast.show("Write something, or delete the message."); return }
        if text.utf16.count > 40_000 { Toast.show("That message is too long (40,000 characters at most)."); return }
        endEdit()
        if text == e.text.trimmingCharacters(in: .whitespacesAndNewlines) { return }
        // Shown at once, and put back if it did not go.
        func show(_ words: String, _ edited: Bool) {
            if let i = entries.firstIndex(where: { $0.id == id }) { entries[i].text = words; entries[i].edited = edited }
        }
        show(text, true)
        Feel.tap()
        Task {
            do {
                let got = Entry(try await api.patch("\(base)/chat/messages/\(code.enc)", .of(["text": text])))
                if got.id == id { take(got) }
            } catch {
                show(e.text, e.edited)
                Toast.show(error.saying)
            }
        }
    }

    /// Out of the thread; a reply that quoted it says it is gone, as a thread read again would.
    private func drop(_ id: String) {
        entries.removeAll { $0.id == id }
        for i in entries.indices {
            if var r = entries[i].reply, r.id == id, !r.gone { r.text = ""; r.gone = true; entries[i].reply = r }
        }
        if reply?.id == id { cancelReply() }
        if editing?.id == id { endEdit() }
    }

    /// Deletes these messages for everyone in the chat (the screen asked first). The ones that went leave the thread.
    func remove(_ ids: [String]) {
        let list = entries.filter { ids.contains($0.id) }
        Task {
            var problem: String?
            for e in list {
                guard let code = e.code else { continue }
                do {
                    try await api.delete("\(base)/chat/messages/\(code.enc)")
                    withAnimation(.snappy(duration: 0.25)) { drop(e.id) }
                } catch { problem = problem ?? error.saying }
            }
            if let problem { Toast.show(problem) }
        }
    }

    func insertText(_ s: String) {
        let ns = input as NSString
        let a = min(max(0, cursor), ns.length)
        setInput(ns.substring(to: a) + s + ns.substring(from: a), cursor: a + (s as NSString).length)
        suggest()
        saveDraft()
    }

    // ---------- files and voice notes ----------

    /// A file of this phone, to go with the next message: shown at once, and sent to Beetle now so
    /// the message itself goes in a moment. `shared`: it came from the share sheet's box.
    func attach(file: URL, name given: String? = nil, mime given2: String? = nil, shared: Bool = false) {
        let name = given.flatMap { $0.isBlank ? nil : $0 } ?? file.lastPathComponent
        let size = (try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? -1
        let ext = (name as NSString).pathExtension.lowercased()
        let mime = given2.flatMap { $0.isBlank ? nil : $0 } ?? UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
        let max = repo.features.maxBytes
        if size > max { Toast.show("That file is too big to send (\(bytes(max)) at most)."); return }
        var local = Attachment()
        local.kind = ChatActs.kind(ofMime: mime)
        local.name = name
        local.mime = mime
        local.size = size >= 0 ? size : nil
        local.local = file.absoluteString
        if attachments.contains(where: { $0.local == local.local }) { return }
        withAnimation(.snappy(duration: 0.22)) { attachments.append(local) }
        if shared { sharedUploads += 1 }
        Task {
            defer { if shared { sharedDone() } }
            do {
                let about = mime.hasPrefix("video/") ? await Self.videoAbout(file) : ""
                let r = try await api.upload("\(base)/chat/upload\(about)", mime: mime, name: name, file: file)
                guard r["attachment"].isObject else { throw ApiError(status: 500, code: "bad_answer", message: "That file couldn’t be sent.", hint: nil) }
                var got = Attachment(r["attachment"])
                got.local = local.local
                if let i = attachments.firstIndex(where: { $0.local == local.local }) { attachments[i] = got }
                saveDraft()
            } catch {
                withAnimation(.snappy(duration: 0.22)) { attachments.removeAll { $0.local == local.local && $0.ref == nil } }
                Toast.show((error as? ApiError)?.saying ?? "That file couldn’t be sent.")
            }
        }
    }

    /// Everything the share sheet handed over is with Beetle (or was dropped): its box is emptied.
    private func sharedDone() {
        sharedUploads -= 1
        if sharedUploads <= 0 { sharedUploads = 0; SharedBox.clear() }
    }

    /// What another app shared, for this chat: into the composer, to send when the carbon is ready.
    func takeShared(_ s: SharedItems) {
        if let t = s.text, !t.isBlank { insertText(input.isBlank ? t : "\n" + t) }
        if s.files.isEmpty { SharedBox.clear(); return }
        for f in s.files { attach(file: f.url, name: f.name, mime: f.mime, shared: true) }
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

    func removeAttachment(_ a: Attachment) {
        withAnimation(.snappy(duration: 0.22)) { attachments.removeAll { $0 == a } }
        saveDraft()
    }

    /// A voice note recorded in the composer: uploaded as one (Beetle writes down its words), then sent.
    func sendVoice(_ file: URL, durationMs: Int) {
        let replyTo = reply?.id
        reply = nil
        saveDraft()
        Feel.send()
        Task {
            defer { try? FileManager.default.removeItem(at: file) }
            do {
                let r = try await api.upload("\(base)/chat/upload?voice=1&duration=\(durationMs)", mime: "audio/mp4", name: "voice-note.m4a", file: file)
                guard r["attachment"].isObject else { throw ApiError(status: 500, code: "bad_answer", message: "That voice note couldn’t be sent.", hint: nil) }
                let o = Outgoing(nonce: Self.nonce(), text: "", attachments: [Attachment(r["attachment"])], replyTo: replyTo, model: silicon ? model : nil)
                outbox.append(o)
                lastSent = o.nonce
                saveOutbox()
                sentHere = true
                deliver(o)
                Beetle.notifier.sent(key: key, title: title, who: who, group: group)
                if silicon { Working.expect(key: key, title: title, who: who) }
            } catch {
                Toast.show(error.saying)
            }
        }
    }

    // ---------- what the silicon is doing ----------

    func stopReply() {
        Feel.tap()
        Task {
            do { try await api.post("\(base)/chat/stop"); live = nil; Working.answered(key: key) } catch { Toast.show(error.saying) }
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
        out.append(ChatCommand(name: "call", icon: Ph.phone, hint: "Start a call"))
        if silicon && live != nil { out.append(ChatCommand(name: "stop", icon: Ph.stop, hint: "Stop the reply")) }
        if silicon && !guest && models().names.count > 1 { out.append(ChatCommand(name: "model", icon: Ph.brain, hint: "Change the model", words: true)) }
        if repo.features.gifs && talk { out.append(ChatCommand(name: "gif", icon: Ph.gif, hint: "Send a GIF", words: true)) }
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
            show((first + rest).map { ChatSuggestion(kind: "command", id: $0.name, title: "/\($0.name)", detail: $0.hint, icon: $0.icon) })
            return
        }
        guard let m = Self.at.first(before) else {
            if !suggestions.isEmpty { suggestions = [] }
            return
        }
        let q = (before as NSString).substring(with: m.range(at: 2)).lowercased()
        show(mentions(for: q))
        looking?.cancel()
        guard repo.features.people else { return }
        looking = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 180_000_000)
            guard let self, !Task.isCancelled else { return }
            let name = String(q.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false).last ?? Substring(q))
            guard let j = try? await self.api.get("/api/people/search?q=\(name.enc)"), !Task.isCancelled else { return }
            self.found = j.list("items", Who.init)
            if self.beforeCaret.hasSuffix("@\(q)") || q.isEmpty, Self.at.test(self.beforeCaret) { self.show(self.mentions(for: q)) }
        }
    }

    /// The "/" or "@" list opening is felt, lightly, as a tick.
    private func show(_ list: [ChatSuggestion]) {
        if suggestions.isEmpty && !list.isEmpty { Feel.tick() }
        if suggestions != list { suggestions = list }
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
            .prefix(8).map { ChatSuggestion(kind: "mention", id: $0.id, title: $0.label, detail: $0.id, who: $0) }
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
        let start = (ns.substring(to: c) as NSString).range(of: "@", options: .backwards).location
        guard start != NSNotFound else { return }
        setInput(ns.substring(to: start) + "@\(s.id) " + ns.substring(from: c), cursor: start + (s.id as NSString).length + 2)
        suggestions = []
        saveDraft()
    }

    /// Who an id is, for a mention chip: the chat's people, this silicon, the list, or the carbon.
    func name(_ id: String) -> Who? {
        if let w = info?.members.first(where: { $0.id == id }) { return w }
        if silicon && who.id == id { return who }
        if let it = repo.items.first(where: { $0.accountId == id }) { return it.who }
        if let w = found.first(where: { $0.id == id }) { return w }
        if let a = repo.me?.account, a.id == id { return a.who }
        return nil
    }

    static func nonce() -> String { "ios-" + UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(20) }
}

/// The thread of each chat as it was last read, kept on this phone (never in a backup, gone at
/// sign-out), so a chat opens with its messages already there.
enum ChatCache {
    private static let limit = 150
    private static let queue = DispatchQueue(label: "com.teamofsilicons.beetle.chat-cache", qos: .utility)

    private static var dir: URL {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
        return base.appendingPathComponent("chat-threads", isDirectory: true)
    }

    private static func file(_ key: String) -> URL {
        let who = SessionStore.shared.current.map { $0.base + "|" + $0.accountId } ?? "nobody"
        let name = SHA256.hash(data: Data((who + "|" + key).utf8)).prefix(16).map { String(format: "%02x", $0) }.joined()
        return dir.appendingPathComponent(name + ".json")
    }

    static func read(_ key: String) -> [Entry] {
        guard let d = try? Data(contentsOf: file(key)), let j = JSON.parse(d) else { return [] }
        return j.array.map(Entry.init)
    }

    static func write(_ key: String, _ entries: [Entry]) {
        let f = file(key)
        let kept = JSON.array(entries.suffix(limit).map(\.chatJSON))
        queue.async {
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            var url = f
            try? kept.data.write(to: url, options: .atomic)
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? url.setResourceValues(values)
        }
    }

    static func clear() {
        queue.async { try? FileManager.default.removeItem(at: dir) }
    }
}
