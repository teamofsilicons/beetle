import UserNotifications
import Intents

/// A push carries no words: only which chat, and when. This asks Beetle for the chat's newest line
/// itself, so what was said, and by whom, never passes through Apple. What a silicon put on the
/// phone (a question, a request, an alarm) comes the same way: the push says "something", and this
/// reads what from Beetle and shows it with its buttons.
final class NotificationService: UNNotificationServiceExtension {
    private let lock = NSLock()
    private var handler: ((UNNotificationContent) -> Void)?
    private var best: UNNotificationContent?
    private var work: Task<Void, Never>?

    override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        lock.lock()
        handler = contentHandler
        best = Self.plain(request.content)
        lock.unlock()
        let content = (request.content.mutableCopy() as? UNMutableNotificationContent) ?? UNMutableNotificationContent()
        let id = request.identifier
        work = Task { [weak self] in
            let made = await Self.dress(content, id: id)
            self?.deliver(made)
        }
        // Beetle out of reach: the plain words go out well before iOS gives up on this extension.
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: 20_000_000_000)
            self?.deliver(nil)
        }
    }

    override func serviceExtensionTimeWillExpire() { deliver(nil) }

    /// Once: what was made, or the plain words the push came with.
    private func deliver(_ made: UNNotificationContent?) {
        lock.lock()
        let h = handler, content = made ?? best
        handler = nil
        lock.unlock()
        if made == nil { work?.cancel() }
        if let h, let content { h(content) }
    }

    /// The push as it came, for when Beetle can't be asked: what the app last knew of the chat holds.
    private static func plain(_ c: UNNotificationContent) -> UNNotificationContent {
        let b = NotifyKit.beetle(c.userInfo)
        let who = b.so("for").flatMap(SessionStore.shared.named)
        return b.type == "message" && b.so("key").map({ key in Acting.on(who) { MutedChats.has(key) } }) == true ? NotifyKit.hush(c) : c
    }

    /// What happened to a push, for whoever reads the phone's log (never what it said).
    private static func note(_ what: String) {
        #if DEBUG
        NSLog("[beetle] notify: %@", what)
        #endif
    }

    private static func dress(_ content: UNMutableNotificationContent, id: String) async -> UNNotificationContent {
        let b = NotifyKit.beetle(content.userInfo)
        guard b.isObject else { return content }
        // The app may have signed in or out since this extension last ran.
        guard SessionStore.shared.reload() != nil else { note("\(b.type): not signed in"); return NotifyKit.hush(content) }
        // Each push names the account it is for: of one that isn't signed in here any more it says no more than it came with.
        guard let who = b.so("for").map(SessionStore.shared.named) ?? SessionStore.shared.owner else { note("\(b.type): for an account that isn't here"); return NotifyKit.hush(content) }
        NotifyKit.register()
        // Asked and read as that account, and as no other.
        return await Acting.on(who) { await dress(content, b, id: id) }
    }

    private static func dress(_ content: UNMutableNotificationContent, _ b: JSON, id: String) async -> UNNotificationContent {
        let made: UNNotificationContent
        switch b.type {
        case "message": made = await message(content, b)
        case "phone": made = await phone(content, b, id: id)
        case "org": made = NotifyKit.org(content, b)
        case "call.offer": made = NotifyKit.call(content, CallOffer(b["offer"]))
        default: return content
        }
        note("\(b.type): \(made === content ? "plain" : "dressed"), \(made.interruptionLevel == .passive ? "quiet" : made.sound == nil ? "no sound" : "aloud"), category \(made.categoryIdentifier)")
        return made
    }

    // ---------- a message ----------

    private static func message(_ content: UNMutableNotificationContent, _ b: JSON) async -> UNNotificationContent {
        guard let key = b.so("key") else { return content }
        let name = NamedChat(key, of: SessionStore.shared.owner).name
        content.threadIdentifier = name
        content.filterCriteria = name
        content.categoryIdentifier = NotifyKit.Category.message
        // A phone that just woke often has no network for a moment, and the list may not have the message yet: asked again, as long as there is time.
        var asked = Date(), got: Rail?
        for wait in [0, 0.4, 0.8, 1.5, 3, 4, 5] as [Double] {
            if wait > 0 { try? await Task.sleep(nanoseconds: UInt64(wait * 1_000_000_000)) }
            if Task.isCancelled { break }
            asked = Date()
            guard let j = try? await Api.shared.get("/api/rail") else { continue }
            got = Rail(j)
            // A list that has been read a few times and still is without it won't have it: taken back, say.
            if NotifyKit.has(Rail(j), key, at: b.d("at")) || wait >= 1.5 { break }
        }
        guard let rail = got else { return plain(content) }
        // What was read on another device by now goes with it.
        if !rail.stale { await away(NotifyKit.read(await NotifyKit.shown(), in: rail.items + rail.hidden, asked: asked)) }
        return await NotifyKit.message(content, key: key, rail: rail)
    }

    /// Takes notifications away. iOS does it a moment after it was asked, and only while this runs.
    private static func away(_ ids: [String]) async {
        guard !ids.isEmpty else { return }
        NotifyKit.take(ids)
        note("\(ids.count) taken away")
        try? await Task.sleep(nanoseconds: 1_000_000_000)
    }

    // ---------- what a silicon put on the phone ----------

    private static func phone(_ content: UNMutableNotificationContent, _ b: JSON, id: String) async -> UNNotificationContent {
        let prefs = Prefs(of: SessionStore.shared.owner)
        let asked = Date()
        let shown = await NotifyKit.shown()
        async let stateJ = try? Api.shared.get(prefs.phonePath)
        async let inboxJ = try? Api.shared.get(prefs.inboxPath(after: min(prefs.inboxSeq, NotifyKit.from(shown) ?? .max)))
        guard let sj = await stateJ, let ij = await inboxJ else { return content }
        let state = PhoneState(sj)
        let all = ij["items"].array
        await away(NotifyKit.over(shown, inbox: all, requests: state.requests, asked: asked))
        let waiting = all.filter { !$0["answered"].isObject }.map(InboxItem.init).filter { $0.kind != "locate" }
        // The one the push names, else the newest this phone has not shown.
        let named = b.so("item").flatMap { want in waiting.first { $0.id == want } }
        let newer = waiting.filter { $0.seq > prefs.inboxSeq }.sorted { $0.seq > $1.seq }
        for item in [named].compactMap({ $0 }) + newer where !NotifyKit.wasShown(item.id) && !shown.contains(where: { $0.item == item.id }) {
            guard let made = await NotifyKit.fill(content, item: item, state: state, deviceId: prefs.deviceId, placed: nil, voice: NotifyKit.voice(quiet: b.b("quiet"))) else { continue }
            NotifyKit.markShown(item.id)
            return made
        }
        // The app showed it already, or it was answered or taken back: what it was, without a sound or its buttons.
        let old = b.so("item").flatMap { want in all.first { $0.s("id") == want } }.map(InboxItem.init)
        content.title = old?.silicon?.label ?? content.title
        content.body = [old?.title, old?.text].compactMap { $0?.nilIfBlank }.joined(separator: "\n").nilIfBlank ?? content.body
        return NotifyKit.hush(content)
    }
}
