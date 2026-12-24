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
        best = request.content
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

    /// Nothing to show: iOS shows no notification that has no words, no sound and no badge change.
    private static var nothing: UNNotificationContent { UNMutableNotificationContent() }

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
        guard let me = SessionStore.shared.reload() else { note("\(b.type): not signed in"); return nothing }
        // Each push names the carbon it is for: one sent before this phone changed accounts shows nothing.
        if let f = b.so("for"), !me.accountId.isEmpty, f != me.accountId { note("\(b.type): for another account"); return nothing }
        NotifyKit.register()
        let made: UNNotificationContent
        switch b.type {
        case "message": made = await message(content, b)
        case "phone": made = await phone(content, b, id: id)
        default: return content
        }
        note("\(b.type): \(made === content ? "plain" : made.body.isEmpty ? "nothing to show" : "dressed, category \(made.categoryIdentifier)")")
        return made
    }

    // ---------- a message ----------

    private static func message(_ content: UNMutableNotificationContent, _ b: JSON) async -> UNNotificationContent {
        guard let key = b.so("key") else { return content }
        content.threadIdentifier = key
        content.categoryIdentifier = NotifyKit.Category.message
        guard let j = try? await Api.shared.get("/api/rail") else {
            // Beetle can't be asked: what the app last knew of the chat holds.
            return MutedChats.has(key) ? UNMutableNotificationContent() : content
        }
        let rail = Rail(j)
        content.badge = NSNumber(value: rail.badge)
        guard let item = rail.items.first(where: { $0.key == key }), let last = item.last else { return content }
        // Read somewhere else by now (or it was the carbon's own, from another device): nothing to tell.
        // Nor for a muted chat (a push that was already on its way when it was muted).
        if item.unread == 0 || last.mine || item.muted {
            let quiet = UNMutableNotificationContent()
            quiet.badge = content.badge
            return quiet
        }
        let at = b.d("at") ?? When.parse(last.at ?? item.at).map { $0.timeIntervalSince1970 * 1000 }
        return await NotifyKit.message(content, key: key, title: item.name, group: item.isGroup, picture: item.pfp, from: item.sender(last), text: last.text, at: at)
    }

    // ---------- what a silicon put on the phone ----------

    private static func phone(_ content: UNMutableNotificationContent, _ b: JSON, id: String) async -> UNNotificationContent {
        let prefs = Prefs.shared
        async let stateJ = try? Api.shared.get("/api/phone")
        async let inboxJ = try? Api.shared.get("/api/phone/inbox?after=\(prefs.inboxSeq)")
        guard let sj = await stateJ, let ij = await inboxJ else { return content }
        let state = PhoneState(sj)
        let waiting = ij["items"].array.filter { !$0["answered"].isObject }.map(InboxItem.init).filter { $0.kind != "locate" }
        // The one the push names, else the newest this phone has not shown.
        let named = b.so("item").flatMap { want in waiting.first { $0.id == want } }
        let delivered = await UNUserNotificationCenter.current().deliveredNotifications()
        func showing(_ i: InboxItem) -> Bool {
            delivered.contains { $0.request.identifier != id && ($0.request.identifier == i.id || NotifyKit.beetle($0.request.content.userInfo).so("id") == i.id) }
        }
        for item in ([named].compactMap { $0 } + waiting.sorted { $0.seq > $1.seq }) where !NotifyKit.wasShown(item.id) && !showing(item) {
            guard let made = await NotifyKit.fill(content, item: item, state: state, deviceId: prefs.deviceId, placed: nil) else { continue }
            NotifyKit.markShown(item.id)
            return made
        }
        // The app showed it already, or it is gone.
        return nothing
    }
}
