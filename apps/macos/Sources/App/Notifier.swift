import SwiftUI
import UserNotifications

/// Notifications, shown by Beetle itself while it runs (with its window closed too): a message with
/// who sent it, their words and their face, answered right there; a call; what a silicon asks to
/// use on this Mac. And the count on the Dock icon.
@MainActor
final class Notifier: NSObject, UNUserNotificationCenterDelegate {
    enum Kind { static let message = "message", plain = "plain", call = "call", access = "access", job = "job", notice = "notice" }
    enum Act { static let reply = "reply", read = "read", answer = "answer", decline = "decline", allow = "allow", deny = "deny", look = "look", stop = "stop" }

    /// Nothing is asked of the system where there is no app bundle around this code (tests).
    private lazy var center = UNUserNotificationCenter.current()
    /// The newest line told of in each chat, so nothing is said twice.
    private var told: [String: String] = [:]

    func start() {
        center.delegate = self
        func act(_ id: String, _ title: String, _ o: UNNotificationActionOptions = []) -> UNNotificationAction { UNNotificationAction(identifier: id, title: title, options: o) }
        let reply = UNTextInputNotificationAction(identifier: Act.reply, title: "Reply", options: [], textInputButtonTitle: "Send", textInputPlaceholder: "Message")
        center.setNotificationCategories([
            UNNotificationCategory(identifier: Kind.message, actions: [reply, act(Act.read, "Mark as Read")], intentIdentifiers: []),
            UNNotificationCategory(identifier: Kind.plain, actions: [], intentIdentifiers: []),
            UNNotificationCategory(identifier: Kind.call, actions: [act(Act.answer, "Answer", .foreground), act(Act.decline, "Decline", .destructive)], intentIdentifiers: []),
            UNNotificationCategory(identifier: Kind.access, actions: [act(Act.look, "Review", .foreground), act(Act.deny, "Don’t Allow")], intentIdentifiers: []),
            UNNotificationCategory(identifier: Kind.job, actions: [act(Act.allow, "Allow Once", .authenticationRequired), act(Act.deny, "Don’t Allow")], intentIdentifiers: []),
        ])
    }

    // ---------- the system's leave ----------

    func allowed() async -> Bool {
        let s = await center.notificationSettings().authorizationStatus
        return s == .authorized || s == .provisional
    }

    /// Whether the system was never asked: only then does asking show anything.
    func unasked() async -> Bool { await center.notificationSettings().authorizationStatus == .notDetermined }

    @discardableResult
    func ask() async -> Bool {
        Beetle.prefs.notifyAsked = true
        return (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) == true
    }

    // ---------- what is told ----------

    /// An event of the live feed: a message that came while its chat was not being looked at.
    func heard(_ ev: JSON) {
        switch ev.type {
        case "rail":
            guard ev["item"].isObject, !ev.b("stale") else { return }
            let item = RailItem(ev["item"])
            if item.unread == 0 { clearChat(item.key); return }
            guard let last = item.last, !last.mine, let at = last.at else { return }
            tell(item, last, at: at)
        case "message":
            // A silicon's answer comes only here; anyone else's as its chat's `rail` too, told once.
            guard let key = ev.so("key"), ev["entry"].isObject else { return }
            let e = Entry(ev["entry"])
            guard !e.mine, !e.changed, e.bubbly, e.role == "silicon" || e.role == "other", let at = e.at, let item = Beetle.repo.item(key) else { return }
            tell(item, Last(text: e.text.isBlank ? e.label : e.text, at: at, from: e.from, mine: false), at: at)
        default: break
        }
        badge()
    }

    private func tell(_ item: RailItem, _ last: Last, at: String) {
        guard at > (told[item.key] ?? "") else { return }
        told[item.key] = at
        // An old line only now heard of is not news.
        guard !item.muted, Beetle.repo.focusedKey != item.key, let when = When.parse(at), Date().timeIntervalSince(when) < 600 else { return }
        if Beetle.foreground { if Beetle.prefs.sounds { Sounds.arrived() }; return }
        guard Beetle.prefs.notify else { return }
        let who = item.sender(last)
        let words = Beetle.prefs.notifyWords
        Task {
            guard await allowed() else { return }
            let c = UNMutableNotificationContent()
            c.title = item.isGroup ? item.name : who.label
            if item.isGroup && words { c.subtitle = who.label }
            c.body = words ? (last.text.isBlank ? "New message" : last.text) : "New message"
            c.threadIdentifier = item.key
            c.categoryIdentifier = Kind.message
            c.userInfo = ["key": item.key]
            if Beetle.prefs.sounds { c.sound = .default }
            c.interruptionLevel = .active
            if let face = await Self.face(who) { c.attachments = [face] }
            guard Beetle.repo.focusedKey != item.key else { return }
            try? await center.add(UNNotificationRequest(identifier: "chat:\(item.key):\(at)", content: c, trigger: nil))
        }
    }

    /// A call that rings: stays until it is answered or gone.
    func ringing(_ r: Ringing, words: String) {
        Task {
            guard await allowed() else { return }
            let c = UNMutableNotificationContent()
            c.title = r.from.label
            c.body = words
            c.categoryIdentifier = Kind.call
            c.userInfo = ["ringid": r.ringid]
            c.interruptionLevel = .timeSensitive
            if let face = await Self.face(r.from) { c.attachments = [face] }
            try? await center.add(UNNotificationRequest(identifier: "ring:\(r.ringid)", content: c, trigger: nil))
        }
    }

    /// Something that wants a decision (a part of this Mac, a command), or just to be known.
    func say(_ id: String, _ title: String, _ body: String, who: Who?, kind: String = Kind.plain, info: [String: String] = [:]) {
        Task {
            guard await allowed() else { return }
            let c = UNMutableNotificationContent()
            c.title = title
            c.body = body
            c.categoryIdentifier = kind
            c.userInfo = info
            if Beetle.prefs.sounds { c.sound = .default }
            if let who, let face = await Self.face(who) { c.attachments = [face] }
            try? await center.add(UNNotificationRequest(identifier: id, content: c, trigger: nil))
        }
    }

    func take(back id: String) { center.removeDeliveredNotifications(withIdentifiers: [id]); center.removePendingNotificationRequests(withIdentifiers: [id]) }

    func clearChat(_ key: String?) {
        guard let key else { return }
        Task {
            let ids = await center.deliveredNotifications().filter { $0.request.content.threadIdentifier == key }.map(\.request.identifier)
            if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
        }
        badge()
    }

    func clearAll() {
        center.removeAllDeliveredNotifications()
        center.removeAllPendingNotificationRequests()
        told = [:]
        NSApp.dockTile.badgeLabel = nil
    }

    /// The Dock's count: messages that wait unread, a muted chat's not among them.
    func badge() {
        let n = Beetle.repo.signedIn ? Beetle.repo.unread : 0
        let label = n == 0 ? nil : n > 999 ? "999+" : "\(n)"
        if NSApp?.dockTile.badgeLabel != label { NSApp?.dockTile.badgeLabel = label }
    }

    /// Someone's picture as a file of the notification's own (the system takes it away with it).
    private static func face(_ who: Who) async -> UNNotificationAttachment? {
        var image: NSImage?
        if let p = who.photo { image = await Pictures.shared.image(p.hasPrefix("http") ? p : Api.shared.base + p, pixels: 192) }
        if image == nil, who.isSilicon { image = Creature.image(who.creature, side: 96, round: true) }
        guard let cg = image?.cg, let png = NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:]) else { return nil }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("face-\(UUID().uuidString).png")
        guard (try? png.write(to: file)) != nil else { return nil }
        return try? UNNotificationAttachment(identifier: "face", url: file)
    }

    // ---------- what is pressed ----------

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent n: UNNotification, withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        done([.banner, .list, .sound])
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive r: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        let info = r.notification.request.content.userInfo
        let key = info["key"] as? String, ring = info["ringid"] as? String, id = info["id"] as? String
        let kind = r.notification.request.content.categoryIdentifier
        let typed = (r as? UNTextInputNotificationResponse)?.userText
        let action = r.actionIdentifier
        Task { @MainActor in
            await self.act(action, kind: kind, key: key, ring: ring, id: id, typed: typed)
            done()
        }
    }

    private func act(_ action: String, kind: String, key: String?, ring: String?, id: String?, typed: String?) async {
        switch action {
        case Act.reply:
            guard let key, let text = typed?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return }
            if !(await Outbox.send(key: key, text: text)) {
                say("waiting:\(key)", Beetle.repo.item(key)?.name ?? "Beetle", "“\(text)” sends when you’re online.", who: nil, info: ["key": key])
            }
        case Act.read: if let key, let item = Beetle.repo.item(key) { markRead(item) }
        case Act.answer: if let ring { Beetle.calls.answer(ringid: ring) }
        case Act.decline: if let ring { Beetle.calls.decline(ringid: ring) }
        case Act.allow: if let id { Beetle.mac.decide(id, .once) }
        case Act.deny: if let id { if kind == Kind.access { Beetle.mac.refuse(request: id) } else { Beetle.mac.decide(id, .no) } }
        case UNNotificationDismissActionIdentifier: break
        default:
            Windows.main()
            if kind == Kind.job + ".look" { Beetle.nav.go(.terminals) } else if let key { Links.open(Links.chat(key)) } else if kind == Kind.job || kind == Kind.access { Beetle.mac.review(id) }
        }
    }
}

/// The few sounds Beetle makes itself: the system's own.
@MainActor
enum Sounds {
    static func arrived() { NSSound(named: "Pop")?.play() }
}
