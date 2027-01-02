import SwiftUI
import UserNotifications

/// Notifications, shown by Beetle itself while it runs (with its window closed too): a message with
/// who sent it, their words and their face, answered right there; a call; what a silicon asks to
/// use on this Mac. And the count on the Dock icon.
@MainActor
final class Notifier: NSObject, UNUserNotificationCenterDelegate {
    enum Kind { static let message = "message", plain = "plain", call = "call", video = "call.video", access = "access", accessLong = "access.whole", job = "job", long = "job.whole", first = "job.first", firstLong = "job.first.whole", notice = "notice", item = "item", ask = "ask." }
    enum Act { static let reply = "reply", read = "read", answer = "answer", film = "film", decline = "decline", allow = "allow", no = "no", always = "always", each = "each", deny = "deny", look = "look", stop = "stop", choice = "choice.", typed = "typed" }

    /// Nothing is asked of the system where there is no app bundle around this code (tests).
    private lazy var center = UNUserNotificationCenter.current()
    /// The newest line told of in each chat (of each account), so nothing is said twice.
    private var told: [String: String] = [:]
    /// The name a chat goes by here: two accounts can have the same one.
    private static func name(_ key: String, _ who: Owner?) -> String { "\(who?.accountId ?? "")|\(key)" }
    /// With several accounts here each says which it is for: the organization, or "Individual".
    private static func place(_ who: Owner?) -> String? { Accounts.shared.several ? Accounts.shared.row(who)?.place : nil }
    /// When one last made a sound: several at once make one.
    private var sounded = Date.distantPast

    func start() {
        center.delegate = self
        categories()
    }

    private func categories() {
        func act(_ id: String, _ title: String, _ o: UNNotificationActionOptions = []) -> UNNotificationAction { UNNotificationAction(identifier: id, title: title, options: o) }
        let reply = UNTextInputNotificationAction(identifier: Act.reply, title: "Reply", options: [], textInputButtonTitle: "Send", textInputPlaceholder: "Message")
        let choice = [act(Act.always, Level.always.label, .foreground), act(Act.each, Level.ask.label, .authenticationRequired), act(Act.deny, Level.deny.label)]
        let asks = Beetle.prefs.d["asks"]?.array.map { $0.array.compactMap(\.string) } ?? []
        center.setNotificationCategories(Set(asks.map(Self.ask)).union([
            UNNotificationCategory(identifier: Kind.message, actions: [reply, act(Act.read, "Mark as Read")], intentIdentifiers: []),
            UNNotificationCategory(identifier: Kind.plain, actions: [], intentIdentifiers: []),
            UNNotificationCategory(identifier: Kind.call, actions: [act(Act.answer, "Answer", .foreground), act(Act.decline, "Decline", .destructive)], intentIdentifiers: []),
            UNNotificationCategory(identifier: Kind.video, actions: [act(Act.film, "Answer with Video", .foreground), act(Act.answer, "Sound Only", .foreground), act(Act.decline, "Decline", .destructive)], intentIdentifiers: []),
            // Always asks who they are, in Beetle.
            UNNotificationCategory(identifier: Kind.access, actions: choice, intentIdentifiers: []),
            UNNotificationCategory(identifier: Kind.first, actions: choice, intentIdentifiers: []),
            UNNotificationCategory(identifier: Kind.accessLong, actions: [act(Act.look, "Review", .foreground), act(Act.deny, Level.deny.label)], intentIdentifiers: []),
            UNNotificationCategory(identifier: Kind.firstLong, actions: [act(Act.look, "Review", .foreground), act(Act.deny, Level.deny.label)], intentIdentifiers: []),
            // More than a notification shows: the yes is where all of it can be read.
            UNNotificationCategory(identifier: Kind.long, actions: [act(Act.look, "Review", .foreground), act(Act.no, "Don’t allow")], intentIdentifiers: []),
            UNNotificationCategory(identifier: Kind.job, actions: [act(Act.allow, "Allow", .authenticationRequired), act(Act.no, "Don’t allow"), act(Act.always, Level.always.label, .foreground)], intentIdentifiers: []),
        ]))
    }

    /// The buttons of a question: its answers, and with room left one's own words.
    private static func ask(_ options: [String]) -> UNNotificationCategory {
        var acts: [UNNotificationAction] = options.enumerated().map { UNNotificationAction(identifier: Act.choice + String($0.offset), title: $0.element) }
        if options.count <= 2 { acts.append(UNTextInputNotificationAction(identifier: Act.typed, title: "Reply", options: [], textInputButtonTitle: "Send", textInputPlaceholder: "Your answer")) }
        return UNNotificationCategory(identifier: Kind.ask + options.joined(separator: "\u{1f}"), actions: acts, intentIdentifiers: [], options: [.customDismissAction])
    }

    // ---------- the system's leave ----------

    func allowed() async -> Bool {
        let s = await center.notificationSettings().authorizationStatus
        return s == .authorized || s == .provisional
    }

    /// Whether a notification of Beetle's may come up here now.
    func speaks() async -> Bool { guard Beetle.prefs.notify else { return false }; return await allowed() }

    /// Whether the system was never asked: only then does asking show anything.
    func unasked() async -> Bool { await center.notificationSettings().authorizationStatus == .notDetermined }

    @discardableResult
    func ask() async -> Bool {
        Beetle.prefs.notifyAsked = true
        return (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) == true
    }

    // ---------- what is told ----------

    /// An event of the live feed: a message that came while its chat was not being looked at.
    func heard(_ ev: JSON, of repo: Repo) {
        switch ev.type {
        case "rail":
            guard ev["item"].isObject, !ev.b("stale") else { return }
            let item = RailItem(ev["item"])
            if item.unread == 0 { clearChat(item.key, of: repo.owner); return }
            guard let last = item.last, !last.mine, let at = last.at else { return }
            tell(item, last, at: at, seen: ev.b("seen"), in: repo)
        case "message":
            // A silicon's answer comes only here; anyone else's as its chat's `rail` too, told once.
            guard let key = ev.so("key"), ev["entry"].isObject else { return }
            let e = Entry(ev["entry"])
            guard !e.mine, !e.changed, e.bubbly, e.role == "silicon" || e.role == "other", let at = e.at, let item = repo.item(key) else { return }
            tell(item, Last(text: e.text.isBlank ? e.label : e.text, at: at, from: e.from, mine: false), at: at, seen: ev.b("seen"), in: repo)
        default: break
        }
        badge()
    }

    /// What the feed says of an account that isn't in use: it is told of as ever, with whose it is.
    func beside(_ ev: JSON, of who: Owner) {
        switch ev.type {
        case "message":
            // (Beetle names the chat with it: that account's list may never have been read here.)
            let chat = ev["chat"]
            guard let key = ev.so("key"), ev["entry"].isObject, !chat.b("muted"), Accounts.shared.row(who)?.muted != true else { return }
            let e = Entry(ev["entry"])
            guard !e.mine, !e.changed, e.bubbly, e.role == "silicon" || e.role == "other", let at = e.at else { return }
            let item = Beetle.repos.made(who)?.item(key) ?? RailItem(chat.merging(["key": .string(key), "unread": 1]))
            tell(item, Last(text: e.text.isBlank ? e.label : e.text, at: at, from: e.from, mine: false), at: at, seen: ev.b("seen"), in: Beetle.repos.of(who))
        // All of it was read somewhere.
        case "rail.unread": if ev.i("chats") == 0 { sweep([], asked: Date(), of: who) }
        default: break
        }
    }

    /// They wrote in a chat: it is known as one they write to.
    func sent(key: String, title: String, who: Who, group: Bool, of owner: Owner?) { Prefs(of: owner).sent(to: key) }

    /// What came while Beetle was cut off, and waits unread (Repo.loadRail).
    func tell(of item: RailItem, in repo: Repo) {
        guard let last = item.last, let at = last.at else { return }
        tell(item, last, at: at, seen: false, missed: true, in: repo)
    }

    /// `seen`: it is on screen, here or elsewhere, with them in front of it.
    private func tell(_ item: RailItem, _ last: Last, at: String, seen: Bool, missed: Bool = false, in repo: Repo) {
        let whose = repo.owner, name = Self.name(item.key, whose)
        guard at > (told[name] ?? "") else { return }
        told[name] = at
        // An old line only now heard of is not news.
        guard !item.muted, !seen, unread(item.key, repo), let when = When.parse(at), missed || Date().timeIntervalSince(when) < 600 else { return }
        // Beetle in front makes only its small sound. Behind the lock nothing is in front.
        if Beetle.here.looking, repo.shows { if voice(whose) == .aloud, !MacQuiet.now, Beetle.prefs.sounds { Sounds.arrived() }; return }
        guard Beetle.prefs.notify else { return }
        let who = item.sender(last)
        let words = Beetle.prefs.notifyWords
        Task {
            guard await allowed() else { return }
            let c = UNMutableNotificationContent()
            c.title = item.isGroup ? item.name : who.label
            if item.isGroup && words && !last.call { c.subtitle = who.label }
            c.body = words ? (last.text.isBlank ? "New message" : last.text) : "New message"
            if let place = Self.place(whose) { c.subtitle = c.subtitle.isEmpty ? place : "\(c.subtitle) · \(place)" }
            c.threadIdentifier = name
            c.categoryIdentifier = Kind.message
            c.userInfo = Self.info(["key": item.key], whose)
            if let face = await Self.face(who) { c.attachments = [face] }
            // Read meanwhile, here or on another device.
            guard unread(item.key, repo) else { return }
            voiced(c, whose)
            try? await center.add(UNNotificationRequest(identifier: "chat:\(name):\(at)", content: c, trigger: nil))
        }
    }

    private func unread(_ key: String, _ repo: Repo) -> Bool { (repo.item(key)?.unread ?? 1) > 0 }
    private static func info(_ info: [String: String], _ who: Owner?) -> [String: String] { who.map { info.merging(["for": $0.accountId]) { a, _ in a } } ?? info }

    private func voice(_ who: Owner?) -> Telling.Voice {
        let quiet = who == Accounts.shared.now ? Beetle.here.quiet : who.map(Accounts.shared.quiet) ?? false
        return Telling.voice(quiet: quiet, sounded: &sounded)
    }

    /// As loud as it is to be: to the list only, up without a sound, or both.
    private func voiced(_ c: UNMutableNotificationContent, _ who: Owner?, asks: Bool = false) {
        let v: Telling.Voice = MacQuiet.now && !asks ? .quiet : voice(who)
        c.interruptionLevel = v == .quiet ? .passive : .active
        c.sound = v == .aloud && Beetle.prefs.sounds ? .default : nil
    }

    /// What a silicon sent: something to know, or a question with its answers as buttons.
    func show(_ i: SentItem, of owner: Owner?) async {
        guard await speaks() else { return }
        let who = i.handle.flatMap { Beetle.repos.of(owner).item("s:\($0)")?.who } ?? i.silicon
        let c = UNMutableNotificationContent()
        c.title = who?.label ?? "Beetle"
        if !i.title.isBlank, !i.text.isBlank { c.subtitle = i.title }
        c.body = i.text.isBlank ? i.title : i.text
        c.categoryIdentifier = Kind.item
        var info = ["id": i.id]
        info["key"] = i.chat ?? i.handle.map { "s:\($0)" }
        info["link"] = i.link
        c.userInfo = Self.info(info, owner)
        if let place = Self.place(owner) { c.subtitle = c.subtitle.isEmpty ? place : "\(c.subtitle) · \(place)" }
        if i.kind == "ask" {
            var asks = Beetle.prefs.d["asks"]?.array ?? []
            let these = JSON.array(i.choices.map { .string($0) })
            if !asks.contains(these) { asks.append(these); Beetle.prefs.d["asks"] = .array(Array(asks.suffix(40))); categories(); try? await Task.sleep(for: .milliseconds(200)) }
            c.categoryIdentifier = Kind.ask + i.choices.joined(separator: "\u{1f}")
        }
        if let who, let face = await Self.face(who) { c.attachments = [face] }
        voiced(c, owner, asks: i.kind == "ask")
        try? await center.add(UNNotificationRequest(identifier: "item:\(i.id)", content: c, trigger: nil))
    }

    /// A call that rings: stays until it is answered or gone.
    func ringing(_ r: Ringing, words: String, of owner: Owner?) {
        Task {
            guard await allowed() else { return }
            let c = UNMutableNotificationContent()
            c.title = [r.from.label, Self.place(owner)].compactMap { $0 }.joined(separator: " · ")
            c.body = words
            c.categoryIdentifier = r.video ? Kind.video : Kind.call
            c.userInfo = Self.info(["ringid": r.ringid], owner)
            c.interruptionLevel = .timeSensitive
            if let face = await Self.face(r.from) { c.attachments = [face] }
            try? await center.add(UNNotificationRequest(identifier: "ring:\(r.ringid)", content: c, trigger: nil))
        }
    }

    /// Something that wants a decision (a part of this Mac, a command), or just to be known. Always aloud: it is about this very Mac.
    func say(_ id: String, _ title: String, _ body: String, who: Who?, kind: String = Kind.plain, info: [String: String] = [:], of owner: Owner? = nil) {
        Task {
            guard await allowed() else { return }
            let c = UNMutableNotificationContent()
            c.title = title
            c.body = body
            if let place = Self.place(owner) { c.subtitle = place }
            c.categoryIdentifier = kind
            c.userInfo = Self.info(info, owner)
            if Beetle.prefs.sounds { c.sound = .default }
            if let who, let face = await Self.face(who) { c.attachments = [face] }
            try? await center.add(UNNotificationRequest(identifier: id, content: c, trigger: nil))
        }
    }

    func take(back id: String) { center.removeDeliveredNotifications(withIdentifiers: [id]); center.removePendingNotificationRequests(withIdentifiers: [id]) }

    func clearChat(_ key: String?, of who: Owner?) {
        guard let key else { return }
        let name = Self.name(key, who)
        Task {
            let ids = await center.deliveredNotifications().filter { $0.request.content.threadIdentifier == name || $0.request.content.threadIdentifier == key }.map(\.request.identifier)
            if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
        }
        badge()
    }

    /// After the whole list was read, asked for at `asked`: what has nothing unread behind it goes.
    func sweep(_ list: [RailItem], asked: Date, of who: Owner?) {
        let mine = Self.name("", who)
        Task {
            let up = await center.deliveredNotifications().filter { $0.request.identifier.hasPrefix("chat:\(mine)") }
                .map { Telling.Shown(id: $0.request.identifier, key: String($0.request.content.threadIdentifier.dropFirst(mine.count)), at: $0.date) }
            let over = Telling.over(up, list: list, asked: asked)
            if !over.isEmpty { center.removeDeliveredNotifications(withIdentifiers: over) }
        }
    }

    /// Nothing of an account stays up that isn't signed in here any more.
    func clear(of who: Owner, last: Bool) {
        if last {
            center.removeAllDeliveredNotifications()
            center.removeAllPendingNotificationRequests()
            told = [:]
            NSApp.dockTile.badgeLabel = nil
            return
        }
        told = told.filter { !$0.key.hasPrefix(Self.name("", who)) }
        let id = who.accountId
        Task {
            let ids = await center.deliveredNotifications().filter { $0.request.content.userInfo["for"] as? String == id }.map(\.request.identifier)
            if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
        }
    }

    /// The Dock's count: messages that wait unread in every account, a muted chat's or account's not among them.
    func badge() {
        let n = (Beetle.repo.signedIn ? Beetle.repo.unread : 0) + Accounts.shared.elsewhere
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
        done(n.request.content.interruptionLevel == .passive ? [.list] : [.banner, .list, .sound])
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive r: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        let info = r.notification.request.content.userInfo
        let key = info["key"] as? String, ring = info["ringid"] as? String, id = info["id"] as? String, link = info["link"] as? String
        let kind = r.notification.request.content.categoryIdentifier
        let typed = (r as? UNTextInputNotificationResponse)?.userText
        let named = info["for"] as? String
        let action = r.actionIdentifier
        Task { @MainActor in
            defer { done() }
            // Of an account that has left this Mac since.
            let who = named.flatMap { SessionStore.shared.named($0) } ?? (named == nil ? Accounts.shared.now : nil)
            guard let who else { Windows.main(); return }
            // All of it is done as the account it is for.
            await Acting.on(who) { await self.act(action, who, kind: kind, key: key, ring: ring, id: id, link: link, typed: typed) }
        }
    }

    private func act(_ action: String, _ who: Owner, kind: String, key: String?, ring: String?, id: String?, link: String?, typed: String?) async {
        if kind.hasPrefix(Kind.ask), let id {
            let options = kind.dropFirst(Kind.ask.count).components(separatedBy: "\u{1f}")
            if action.hasPrefix(Act.choice), let n = Int(action.dropFirst(Act.choice.count)), options.indices.contains(n) { return Beetle.inbox.answer(id, options[n]) }
            if action == Act.typed { if let t = typed?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty { Beetle.inbox.answer(id, t, typed: true) }; return }
            if action == UNNotificationDismissActionIdentifier { return Beetle.inbox.answer(id, nil) }
        }
        switch action {
        case Act.reply:
            guard let key, let text = typed?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return }
            if !(await Outbox.send(key: key, text: text)) {
                say("waiting:\(key)", Beetle.repo.item(key)?.name ?? "Beetle", "“\(text)” sends when you’re online.", who: nil, info: ["key": key], of: who)
            }
        case Act.read: if let key, let item = Beetle.repo.item(key) { markRead(item) }
        case Act.answer: if let ring { Beetle.calls.answer(ringid: ring) }
        case Act.film: if let ring { Beetle.calls.answer(ringid: ring, camera: true) }
        case Act.decline: if let ring { Beetle.calls.decline(ringid: ring) }
        case Act.allow: if let id { Beetle.mac.decide(id, .once) }
        case Act.no: if let id { Beetle.mac.decide(id, .no) }
        case Act.always, Act.each, Act.deny:
            guard let id else { return }
            if let q = Beetle.mac.requests.first(where: { $0.id == id }) { _ = await Beetle.mac.answer(q, Grant(level: action == Act.always ? .always : action == Act.each ? .ask : .deny)) } else { Beetle.mac.decide(id, action == Act.always ? .always : action == Act.each ? .each : .deny) }
        case UNNotificationDismissActionIdentifier: break
        default:
            Windows.main()
            Accounts.shared.during(who) {}
            if let link, let url = URL(string: link) { Links.open(url); return }
            if kind == Kind.job + ".look" { Beetle.nav.go(.terminals) } else if let key { Links.open(Links.chat(key)) } else if [Kind.job, Kind.long, Kind.first, Kind.firstLong, Kind.access, Kind.accessLong].contains(kind) { Beetle.mac.review(id) }
        }
    }
}

/// The few sounds Beetle makes itself: the system's own.
@MainActor
enum Sounds {
    static func arrived() { NSSound(named: "Pop")?.play() }
}
