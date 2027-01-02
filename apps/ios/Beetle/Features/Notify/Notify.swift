import SwiftUI
import UserNotifications
import Intents
import BackgroundTasks

/// A time rule's notification, set ahead for iOS to show on the minute.
struct PlannedNotice: Sendable {
    var id: String
    var at: Date
    var silicon: Who?
    var title: String
    var text: String
    var chat: String?
}

/// Notifications: messages (dressed by the notification extension), replies from them, what the
/// phone tools show, and the app's badge.
@MainActor
final class Notifier: NSObject, UNUserNotificationCenterDelegate {
    private let center = UNUserNotificationCenter.current()
    private var donated: [String: Date] = [:]

    /// Once, as the app starts: the categories, and this as the notification centre's delegate.
    func start() {
        center.delegate = self
        NotifyKit.register()
    }

    func foreground() {
        badge()
        // The chat on screen needs no notification of its own.
        clearChat(Beetle.repo.focusedKey, of: Beetle.repo.owner)
    }

    func background() {
        badge()
        PhoneLook.remember()
        PhoneLook.schedule()
    }

    /// Nothing of an account stays up that isn't signed in here any more; `last`: nor is any other.
    func clear(of who: Owner, last: Bool) {
        if last {
            center.removeAllDeliveredNotifications()
            center.removeAllPendingNotificationRequests()
            center.setBadgeCount(0)
            donated.removeAll()
            INInteraction.deleteAll()
            return
        }
        for name in donated.keys where NamedChat(name).owner == who { donated[name] = nil }
        for item in Beetle.repos.of(who).items { INInteraction.delete(with: NamedChat(item.key, of: who).name, completion: nil) }
        let plain = Prefs.plain(who)
        Task {
            NotifyKit.take(await NotifyKit.shown(of: who, plain: plain).map(\.id))
            await plan([], of: who)
        }
    }

    /// The notifications of one chat go away (it was opened or read, here or on another device).
    func clearChat(_ key: String?, of who: Owner?) {
        guard let key else { return }
        let now = Date()
        Task {
            NotifyKit.take(NotifyKit.read(await NotifyKit.shown(of: who).filter { $0.key == key }, in: [], asked: now))
            badge()
        }
    }

    /// After a full read of an account's list, `asked` for then: messages of chats that have nothing unread go.
    func sweep(_ chats: [RailItem], asked: Date, of who: Owner?) {
        Task { NotifyKit.take(NotifyKit.read(await NotifyKit.shown(of: who), in: chats, asked: asked)) }
    }

    /// What the feed says of an account that isn't in use. A push tells of its messages, or else this does.
    func beside(_ ev: JSON, of who: Owner) {
        switch ev.type {
        case "message":
            let chat = ev["chat"]
            guard let key = ev.so("key"), ev["entry"].isObject, !chat.b("muted"), !ev.b("seen"), Accounts.shared.row(who)?.muted != true, !Beetle.phones.of(who).pushes else { return }
            let e = Entry(ev["entry"])
            guard !e.mine, !e.changed, e.bubbly, e.role == "silicon" || e.role == "other" else { return }
            var item = Beetle.repos.made(who)?.item(key) ?? RailItem(chat.merging(["key": .string(key), "unread": 1]))
            item.last = Last(text: e.text.isBlank ? e.label : e.text, at: e.at, from: e.from, mine: false)
            Task { await tell(item, of: who) }
        // All of it was read somewhere.
        case "rail.unread": if ev.i("chats") == 0 { sweep([], asked: Date(), of: who) }
        default: break
        }
    }

    /// Beetle may show notifications here now: allowed, and not turned down to nothing in Settings.
    func speaks() async -> Bool {
        let s = await center.notificationSettings()
        return [.authorized, .provisional, .ephemeral].contains(s.authorizationStatus) && (s.alertSetting == .enabled || s.notificationCenterSetting == .enabled)
    }

    /// The app's badge: how many messages wait unread in every account, a muted chat's or account's not among them.
    func badge() {
        guard let now = Accounts.shared.now else { return }
        let repo = Beetle.repos.of(now)
        let here = repo.railLoaded ? repo.unread : Accounts.shared.row(now)?.chats
        if let here { center.setBadgeCount(here + Accounts.shared.elsewhere) }
    }

    /// Siri or a notification handed the app something to continue (a message intent).
    func continued(_ activity: NSUserActivity) {
        guard let intent = activity.interaction?.intent as? INSendMessageIntent, let name = intent.conversationIdentifier else { return }
        Links.open(NamedChat(name).url)
    }

    /// Whether the carbon lets Beetle show notifications.
    func allowed() async -> Bool {
        switch await center.notificationSettings().authorizationStatus {
        case .authorized, .provisional, .ephemeral: return true
        default: return false
        }
    }

    /// Asks the carbon to allow notifications (the system's own question, once). True when allowed.
    @discardableResult
    func ask() async -> Bool {
        Beetle.prefs.notifyAsked = true
        let ok = (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
        Push.refresh()
        AppHooks.signed { Beetle.phones.of($0).settingsChanged() }
        return ok
    }

    /// The carbon sent a message in this chat: told to the system, so the chat is offered in the
    /// share sheet and by Siri.
    func sent(key: String, title: String, who: Who, group: Bool, of owner: Owner?) {
        guard let owner, Beetle.store.has(owner) else { return }
        Prefs(of: owner).sent(to: key)
        let name = NamedChat(key, of: owner).name
        if let last = donated[name], Date().timeIntervalSince(last) < 600 { return }
        donated[name] = Date()
        Task {
            let intent = await Acting.on(owner) { await NotifyKit.intent(key: key, title: title, group: group, from: who, text: "", incoming: false) }
            guard Beetle.store.has(owner) else { return }
            let interaction = INInteraction(intent: intent, response: nil)
            interaction.direction = .outgoing
            interaction.groupIdentifier = name
            try? await interaction.donate()
        }
    }

    // ---------- messages ----------

    /// A message in `key`'s chat that no push told of (Beetle's look in the background found it).
    /// Nothing shows for the chat on screen.
    func message(key: String, title: String, group: Bool, picture: String? = nil, from: Who, text: String, at: Double, of who: Owner?) async {
        if !Beetle.foreground { Bridge.save(of: who) }
        guard await allowed() else { return }
        let repo = Beetle.repos.of(who)
        if repo.seeing(key) { return }
        // A muted chat is never told of.
        if repo.muted(key) || Acting.on(who, { MutedChats.has(key) }) { return }
        let id = "chat:\(NamedChat(key, of: who).name):\(Int(at))"
        // Told twice of one message: it shows once.
        if await center.deliveredNotifications().contains(where: { $0.request.identifier == id }) { return }
        let content = await Acting.on(who) { await NotifyKit.message(Self.blank(who), key: key, title: title, group: group, picture: picture, from: from, text: text, at: at, voice: NotifyKit.voice(quiet: quiet(who))) }
        try? await center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
    }

    /// A notification's content that says whose it is.
    private static func blank(_ who: Owner?) -> UNMutableNotificationContent {
        let c = UNMutableNotificationContent()
        c.userInfo = NotifyKit.info(["for": who?.accountId])
        return c
    }

    /// Nothing of this account is to sound here now.
    private func quiet(_ who: Owner?) -> Bool { who == Accounts.shared.now ? Beetle.here.quiet : who.map(Accounts.shared.quiet) ?? false }

    /// The newest line of a chat, as a notification.
    func tell(_ item: RailItem, of who: Owner?) async {
        guard let last = item.last else { return }
        let at = (When.parse(last.at ?? item.at) ?? Date()).timeIntervalSince1970 * 1000
        await message(key: item.key, title: item.name, group: item.isGroup, picture: item.pfp, from: item.sender(last), text: last.text, at: at, of: who)
    }

    // ---------- from silicons, through the phone tools ----------

    private func noticeContent(id: String, silicon: Who?, title: String, text: String, link: String?, chat: String?, urgent: Bool, of who: Owner?) async -> UNNotificationContent? {
        let item = InboxItem(.of(["id": id, "kind": "notify", "silicon": silicon?.json, "title": title, "text": text, "link": link, "chat": chat]))
        guard let made = await Acting.on(who, { await NotifyKit.fill(Self.blank(who), item: item, state: Beetle.phones.of(who).state, deviceId: Beetle.prefs.deviceId, placed: nil) }) else { return nil }
        guard urgent, let m = made.mutableCopy() as? UNMutableNotificationContent else { return made }
        // A reminder the carbon asked for: through a Focus, as Reminders' own are.
        m.interruptionLevel = .timeSensitive
        return m
    }

    /// What a silicon sends this phone: a reminder, a heads-up. Tapping it opens `link` if it has
    /// one, else the silicon's chat.
    func notice(id: String, silicon: Who?, title: String, text: String, link: String?, chat: String?, urgent: Bool = false, of who: Owner?) async {
        guard await allowed(), let content = await noticeContent(id: id, silicon: silicon, title: title, text: text, link: link, chat: chat, urgent: urgent, of: who) else { return }
        try? await center.add(UNNotificationRequest(identifier: Self.rule(id, who), content: content, trigger: nil))
    }

    /// Something a silicon put on the phone (a notice, a question, a photo request, an alarm, a
    /// widget, a request for access, settings to turn on), unless it shows already. `quiet` puts it
    /// back without a sound.
    func show(_ item: InboxItem, state: PhoneState, quiet hushed: Bool = false, of who: Owner?) async {
        guard await allowed() else { return }
        // One per silicon for settings to turn on: asked again for more, the newer one takes its place.
        let id = item.kind == "setup" ? "setup:\(item.handle ?? item.silicon?.id ?? "all")" : item.id
        if !hushed {
            // The notification extension showed it from its push a moment ago.
            if NotifyKit.wasShown(item.id) { return }
            if await center.deliveredNotifications().contains(where: { $0.request.identifier == id || NotifyKit.beetle($0.request.content.userInfo).so("id") == item.id }) { return }
        }
        let placed = await Bridge.placed(), voice = NotifyKit.voice(quiet: hushed || quiet(who))
        guard let content = await Acting.on(who, { await NotifyKit.fill(Self.blank(who), item: item, state: state, deviceId: Beetle.prefs.deviceId, placed: placed, voice: voice) }) else { return }
        NotifyKit.markShown(item.id)
        try? await center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
        // A push that said only "A silicon has something for you" has had its say.
        NotifyKit.take(await NotifyKit.shown(of: who).filter { $0.type == "phone" }.map(\.id))
    }

    /// What a silicon put on the phone is answered, or gone: its notification goes too.
    func cancel(_ id: String) {
        center.removeDeliveredNotifications(withIdentifiers: [id])
        Task {
            // One the extension showed has an identifier of iOS's own choosing.
            let ids = await center.deliveredNotifications().filter { NotifyKit.beetle($0.request.content.userInfo).so("id") == id }.map(\.request.identifier)
            if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
        }
    }

    /// What silicons put on the phone and was answered on another device, or taken back: its notification goes.
    /// The inbox was `read` just now: a push that said only "A silicon has something for you" has had its say.
    func sweepItems(_ requests: [AccessRequest], read: Date, of who: Owner?) async {
        let shown = await NotifyKit.shown(of: who)
        NotifyKit.take(shown.filter { $0.type == "phone" && $0.date < read }.map(\.id))
        guard let from = NotifyKit.from(shown) else { return }
        let asked = Date()
        guard let got = try? await Api.of(who).get(Prefs(of: who).inboxPath(after: from)) else { return }
        NotifyKit.take(NotifyKit.over(shown, inbox: got["items"].array, requests: requests, asked: asked))
    }

    /// The "turn on…" notices are answered in the app: their notifications go.
    func cancelSetups(of who: Owner?) {
        Task { NotifyKit.take(await NotifyKit.shown(of: who).filter { $0.type == "setup" }.map(\.id)) }
    }

    /// A call that was offered here is not any more: its notification goes. Without `ringid`, those whose minute is over
    /// (the push that says so is a silent one, which iOS may hold back).
    func offerGone(_ ringid: String? = nil) {
        Task {
            let ids = await center.deliveredNotifications().filter { n in
                let b = NotifyKit.beetle(n.request.content.userInfo)
                guard b.type == "call.offer" else { return false }
                let o = CallOffer(b["offer"])
                return ringid == nil ? Date().timeIntervalSince(n.date) * 1000 > Double(o.expiresInMs) : o.ringid == ringid
            }.map(\.request.identifier)
            if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
        }
    }

    /// A rule's notification is the account's whose rule it is: another than the first has its name in the id.
    private static func rule(_ id: String, _ who: Owner?) -> String {
        guard id.hasPrefix("rule:"), let who, !Prefs.plain(who) else { return id }
        return "rule:@\(who.accountId)|\(id.dropFirst(5))"
    }

    /// Sets iOS to show exactly `notices` for an account, each at its moment, and nothing else of the kind.
    func plan(_ all: [PlannedNotice], of who: Owner?) async {
        let notices = all.map { var n = $0; n.id = Self.rule(n.id, who); return n }
        let mine = Self.rule("rule:", who)
        let waiting = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(mine) && (mine != "rule:" || !$0.hasPrefix("rule:@")) }
        let want = Set(notices.map(\.id))
        let gone = waiting.filter { !want.contains($0) }
        if !gone.isEmpty { center.removePendingNotificationRequests(withIdentifiers: gone) }
        guard !notices.isEmpty, await allowed() else { return }
        for n in notices where !waiting.contains(n.id) && n.at > Date() {
            guard let content = await noticeContent(id: n.id, silicon: n.silicon, title: n.title, text: n.text, link: nil, chat: n.chat, urgent: true, of: who) else { continue }
            let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: n.at)
            try? await center.add(UNNotificationRequest(identifier: n.id, content: content, trigger: UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)))
        }
    }

    // ---------- what iOS asks ----------

    /// What a notification is, read where iOS hands it over (it may not cross to the main actor itself).
    struct Told: Sendable {
        var id: String
        var beetle: JSON
        var thread: String
        var pushed: Bool
        var passive: Bool
        var action = ""
        var typed: String?

        /// The account it is for, if that is still signed in here. One that doesn't say is the first account's.
        var whose: Owner? { beetle.so("for").map(SessionStore.shared.named) ?? NamedChat("").owner ?? SessionStore.shared.signIns.inUse }
    }

    // The completion-handler forms, answered on the main thread: UIKit takes the answer to a tap
    // there and nowhere else (the async forms answer from wherever they ran, and the app stops).
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                            withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        let told = Told(of: notification)
        Task { @MainActor in completionHandler(await self.present(told)) }
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                            withCompletionHandler completionHandler: @escaping () -> Void) {
        var told = Told(of: response.notification)
        told.action = response.actionIdentifier
        told.typed = (response as? UNTextInputNotificationResponse)?.userText
        let all = told
        Task { @MainActor in
            await self.act(all)
            completionHandler()
        }
    }

    /// Beetle is on screen and a notification arrives: whether it shows.
    func present(_ n: Told) async -> UNNotificationPresentationOptions {
        let b = n.beetle
        // (An alarm is the phone's own.)
        guard let who = n.whose ?? Accounts.shared.now else { return [] }
        // Told to be quiet (the push itself, or the feed since): it goes to the list only. Not a reminder or an alarm of this phone's own.
        let own = n.id.hasPrefix("rule:") || n.id.hasPrefix("beetle.clock.")
        let show: UNNotificationPresentationOptions = !own && (n.passive || quiet(who)) ? [.list] : [.banner, .list, .sound]
        // What the page asks is asked only on the page of its account.
        let over = Windows.mainShows && who == Accounts.shared.now
        return await Acting.on(who) { await present(n, b, who, show: show, over: over) }
    }

    private func present(_ n: Told, _ b: JSON, _ who: Owner, show: UNNotificationPresentationOptions, over: Bool) async -> UNNotificationPresentationOptions {
        switch b.type {
        case "message":
            // Nothing for the chat on screen, while somebody is there to see it.
            if let key = b.so("key"), Beetle.repo.seeing(key) && (Beetle.repo.item(key)?.unread ?? 0) == 0 || Beetle.repo.muted(key) {
                center.removeDeliveredNotifications(withIdentifiers: [n.id])
                return []
            }
            return show
        case "call.offer":
            // With Beetle open it is asked over the page.
            Beetle.calls.offerCame(CallOffer(b["offer"]).of(who), here: true)
            center.removeDeliveredNotifications(withIdentifiers: [n.id])
            return []
        case "access", "setup", "phone", "computer", "permit":
            // With Beetle open, what a silicon asks to use (or to turn on) shows over the page (PhoneHost); and a
            // push that says only "something" (the extension could not read what) is read here,
            // and shown as what it is.
            Task { await Beetle.phone.sync() }
            // On an iPad that page can be behind a chat's own window, or closed: the notification stays, and its tap brings it.
            if b.type != "phone", !over {
                if n.pushed, let id = b.so("id"), await center.deliveredNotifications().contains(where: { $0.request.identifier == id }) { return [] }
                return show
            }
            center.removeDeliveredNotifications(withIdentifiers: [n.id])
            return []
        default:
            if n.id.hasPrefix("rule:") { Task { await Beetle.phone.due() } }
            if n.pushed {
                // The app read the same thing from Beetle a moment ago and shows it already.
                if let id = b.so("id"), await center.deliveredNotifications().contains(where: { $0.request.identifier == id }) { return [] }
                // What a push told of: the phone tools read the rest (and what else changed).
                Task { await Beetle.phone.sync() }
            }
            return show
        }
    }

    /// A notification was tapped, answered or swiped away.
    private func act(_ n: Told) async {
        // Of an account that has left this phone since: Beetle only opens.
        guard let who = n.whose else { return }
        // All of it is done as the account it is for.
        await Acting.on(who) { await act(n, who) }
        badge()
    }

    private func act(_ n: Told, _ who: Owner) async {
        let b = n.beetle
        let key = b.so("key")
        let id = b.so("id") ?? n.id
        let item = NotifyKit.item(b)
        // What these open, or ask, is in the main window, and in their account.
        if [UNNotificationDefaultActionIdentifier, NotifyKit.Action.allow, NotifyKit.Action.take, NotifyKit.Action.set].contains(n.action) || b.b("opens") && n.action.hasPrefix(NotifyKit.Action.permit) {
            Windows.bring()
            Accounts.shared.during(who) {}
        }
        switch n.action {
        case UNNotificationDefaultActionIdentifier:
            switch b.type {
            case "message": if let key { Links.open(NamedChat(key, of: who).url) }
            case "ask", "alarm", "widget": if let item { Beetle.phone.offer = item } else if let key { Links.open(NamedChat(key, of: who).url) }
            case "photo": if let item { Beetle.phone.camera = item }
            case "permit":
                // Asked over the page, unless it was answered meanwhile.
                if let item { Beetle.phone.ask(item) }
                Task { await Beetle.phone.sync() }
            case "computer": Computers.shared.look(at: b.so("ask"))
            // Not taken by the tap: it is asked over the page, with who it is with.
            case "call.offer": await Beetle.calls.askOffers()
            case "access": if let u = URL(string: "beetle://access/\(id.enc)") { Links.open(u) }
            case "setup": if let u = URL(string: "beetle://setup?caps=\(b.strings("caps").joined(separator: ","))&id=\(id.enc)") { Links.open(u) }
            case "phone": await Beetle.phone.sync()
            case "org": if let at = b.so("open").flatMap(WebPlace.init) { Links.go(to: at) }
            default:
                if let link = b.so("link"), let u = URL(string: link), let ask = SiliconAsk.linked(u, base: Beetle.api.base) { Windows.bring(); Beetle.nav.look(at: ask) }
                else if let link = b.so("link"), let u = URL(string: link), ["http", "https"].contains(u.scheme ?? "") { await UIApplication.shared.open(u) }
                else if let key { Links.open(NamedChat(key, of: who).url) }
            }
        case UNNotificationDismissActionIdentifier:
            // Swiped away: its silicon hears "not now".
            if ["ask", "photo", "alarm"].contains(b.type) { await Beetle.phone.answer(id, choice: nil, dismissed: true) }
        case NotifyKit.Action.reply:
            guard let key, let text = n.typed?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return }
            let sent = await Outbox.send(key: key, text: text)
            if !sent, await allowed() {
                // Kept with the chat: it goes by itself once the phone is online.
                let c = UNMutableNotificationContent()
                c.title = b.so("title") ?? Beetle.repo.item(key)?.name ?? "Beetle"
                c.body = "“\(text)” sends when you’re online."
                c.threadIdentifier = NamedChat(key, of: who).name
                c.interruptionLevel = .passive
                c.userInfo = NotifyKit.info(["type": "message", "key": key, "for": who.accountId])
                try? await center.add(UNNotificationRequest(identifier: "waiting:\(NamedChat(key, of: who).name)", content: c, trigger: nil))
            }
        case NotifyKit.Action.read:
            guard let key else { return }
            Beetle.repo.readHere(key)
            // Reading a chat's history (not just peeking at it) is what marks it read (server/chats.js).
            _ = try? await Beetle.api.get("\(chatPath(key))/chat")
            clearChat(key, of: who)
        case NotifyKit.Action.typed:
            if let text = n.typed?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty { await Beetle.phone.answer(id, choice: text, typed: true) }
        case NotifyKit.Action.take:
            if let item { Beetle.phone.camera = item }
        case NotifyKit.Action.set:
            guard let item else { return }
            if let problem = await Beetle.phone.setClock(item) {
                if Beetle.foreground { Toast.show(problem) } else { Beetle.phone.offer = item }
            } else if Beetle.foreground {
                Toast.show(item.alarm?.timer != nil ? "Timer started" : "Alarm set")
            }
        case NotifyKit.Action.allow:
            // Only what this notification named: the silicon may have asked for more since.
            Beetle.phone.opened(request: id, allow: b.strings("caps"))
        case NotifyKit.Action.runIt, NotifyKit.Action.dontRun:
            guard let ask = b.so("ask")?.nilIfBlank else { return }
            if let problem = await Computers.shared.answer(ask, allow: n.action == NotifyKit.Action.runIt) {
                await notice(id: "computer:\(ask)", silicon: nil, title: "That wasn’t allowed", text: problem, link: nil, chat: nil, of: who)
            }
        case NotifyKit.Action.takeCall:
            if let ringid = b["offer"].so("ringid") { await Beetle.calls.take(ringid: ringid, of: who) }
        case NotifyKit.Action.notHere:
            if let ringid = b["offer"].so("ringid") { Beetle.calls.notHere(ringid, of: who) }
        case NotifyKit.Action.later:
            _ = await Beetle.phone.answerRequest(id, "later", parts: b.strings("caps"))
        case let a where a.hasPrefix(NotifyKit.Action.permit):
            let answer = String(a.dropFirst(NotifyKit.Action.permit.count))
            if b.type == "access" { await Beetle.phone.answered(request: id, answer, parts: b.strings("caps")) }
            else if let item {
                let here = Beetle.foreground || (b.b("opens") && PhoneWords.isYes(answer))
                // Not waited for while iOS asks its own question: iOS wants to hear soon that this was taken.
                if here { Task { await Beetle.phone.answer(permit: item, answer) } } else { await Beetle.phone.answer(permit: item, answer, here: false) }
            }
        default:
            guard n.action.hasPrefix(NotifyKit.Action.choice), let i = Int(n.action.dropFirst(NotifyKit.Action.choice.count)) else { return }
            let options = b.strings("options")
            if options.indices.contains(i) { await Beetle.phone.answer(id, choice: options[i]) }
        }
    }
}

extension Notifier.Told {
    init(of n: UNNotification) {
        self.init(id: n.request.identifier, beetle: NotifyKit.beetle(n.request.content.userInfo), thread: n.request.content.threadIdentifier,
                  pushed: n.request.trigger is UNPushNotificationTrigger, passive: n.request.content.interruptionLevel == .passive)
    }
}

/// Push: APNs' token for this install, told to Beetle with the phone's registration.
@MainActor
enum Push {
    static func start() { PhoneLook.register() }

    /// Asks APNs for a token again (after signing in, or once notifications are allowed).
    static func refresh() {
        guard !SessionStore.shared.all.isEmpty else { return }
        UIApplication.shared.registerForRemoteNotifications()
    }

    nonisolated static func took(_ token: Data) {
        let hex = token.map { String(format: "%02x", $0) }.joined()
        Task { @MainActor in
            // A new token: Beetle hears of it with the phone's registration.
            guard hex != Beetle.prefs.pushToken else { return }
            Beetle.prefs.pushToken = hex
            AppHooks.signed { Beetle.phones.of($0).checkIn(force: true) }
        }
    }

    nonisolated static func failed(_ error: Error) {
        NSLog("[beetle] No push token: %@", error.localizedDescription)
    }

    /// A push woke the app in the background. Beetle pushes only that something happened, never
    /// the words: `read` and `phone` (what a silicon changed or sent) come this way, and
    /// `call.gone` when a call stopped ringing.
    /// `b` is what the push carries for Beetle (`NotifyKit.beetle`).
    static func arrived(_ b: JSON) async -> UIBackgroundFetchResult {
        // Each push names the account it is for: of one that isn't signed in here any more it is dropped.
        guard let who = b.so("for").map(SessionStore.shared.named) ?? SessionStore.shared.signIns.inUse else { return .noData }
        return await Acting.on(who) { await arrived(b, who) }
    }

    private static func arrived(_ b: JSON, _ who: Owner) async -> UIBackgroundFetchResult {
        switch b.type {
        case "message":
            if Beetle.repo.me != nil { await Beetle.repo.loadRail() }
            Beetle.notifier.badge()
            Bridge.save(of: who)
        case "read":
            if let key = b.so("key") { Beetle.repo.readHere(key); Beetle.notifier.clearChat(key, of: who) }
        case "phone":
            await Beetle.phone.sync()
        case "call":
            let r = b["ringing"].isObject ? b["ringing"] : (b.so("ringing").flatMap(JSON.parse) ?? .null)
            if r.isObject { Beetle.calls.ringIn(Ringing(r).of(who)) }
        case "call.gone":
            if let id = b.so("ringid") { Beetle.calls.gone(id) }
        case "call.offer.gone":
            if let id = b.so("ringid") { Beetle.calls.offerGone(id, reason: b.so("reason"), here: true) }
        // Signed out from somewhere else, or the organization ended it.
        case "account.gone":
            Accounts.shared.ended(who, why: b.s("why"), name: b.so("name"))
        default:
            return .noData
        }
        return .newData
    }

    static func forget() { PhoneLook.cancel() }
}

/// Beetle's look in the background, when iOS lets it (every quarter of an hour at best): what
/// silicons asked of this phone, the rules whose moment passed, and, where no push tells of them,
/// new messages.
@MainActor
enum PhoneLook {
    static let id = "com.teamofsilicons.beetle.look"

    /// Once, before the app has finished starting (iOS insists).
    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: id, using: nil) { task in
            Task { @MainActor in
                schedule()
                let work = Task { @MainActor in
                    await run()
                    task.setTaskCompleted(success: true)
                }
                task.expirationHandler = { work.cancel() }
            }
        }
    }

    static func schedule() {
        guard !SessionStore.shared.all.isEmpty else { return }
        let r = BGAppRefreshTaskRequest(identifier: id)
        r.earliestBeginDate = Date().addingTimeInterval(15 * 60)
        try? BGTaskScheduler.shared.submit(r)
    }

    static func cancel() { BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: id) }

    static func run() async {
        guard !Beetle.foreground else { return }
        Beetle.calls.publishToken()
        // iOS gives this little time: every account at once.
        await withTaskGroup(of: Void.self) { g in
            for s in SessionStore.shared.all {
                let who = s.owner
                g.addTask { @MainActor in
                    await Acting.on(who) {
                        await Beetle.phone.sync()
                        if !Beetle.phone.pushes { await unread(who) }
                    }
                }
            }
        }
        Beetle.notifier.badge()
    }

    /// Chats with more unread than at the last look get a notification with their newest line.
    private static func unread(_ who: Owner) async {
        let asked = Date()
        guard let j = try? await Beetle.api.get("/api/rail") else { return }
        let rail = Rail(j)
        if !rail.stale { Beetle.notifier.sweep(rail.items + rail.hidden, asked: asked, of: who) }
        Accounts.shared.counted(rail.badge, who)
        let prefs = Prefs(of: who), before = prefs.lastUnread.flatMap(JSON.parse)
        prefs.lastUnread = JSON.object(Dictionary(rail.items.map { ($0.key, JSON.number(Double($0.unread))) }, uniquingKeysWith: { a, _ in a })).text
        guard let before, before.isObject else { return }
        for item in rail.items {
            guard let last = item.last, item.unread > before.i(item.key), !last.mine, !item.muted, !item.request else { continue }
            await Beetle.notifier.tell(item, of: who)
        }
    }

    /// What the list says now, so the next look in the background tells only of what is newer.
    static func remember() {
        AppHooks.signed { who in
            guard let items = Beetle.repos.made(who)?.items, !items.isEmpty else { return }
            Prefs(of: who).lastUnread = JSON.object(Dictionary(items.map { ($0.key, JSON.number(Double($0.unread))) }, uniquingKeysWith: { a, _ in a })).text
        }
    }
}
