import Foundation
import UserNotifications

/// Which notifications make a sound, and which have had their day. The app and its notification extension go by the same
/// rules: one place makes the noise (server/attention.js), several at once sound once, and what was read is taken away.
extension NotifyKit {
    enum Voice {
        case aloud
        /// It comes up as ever, right after another one that sounded.
        case soft
        /// To the list only: no sound, no banner, and the screen stays dark.
        case quiet
    }

    /// Several within this many seconds make one sound.
    static let together: TimeInterval = 3

    /// How the next one goes up. Counted across the app and its extension.
    static func voice(quiet: Bool, now: Date = Date(), in d: UserDefaults = Config.defaults) -> Voice {
        if quiet { return .quiet }
        let since = now.timeIntervalSince1970 - d.double(forKey: "sounded")
        if since >= 0, since < together { return .soft }
        d.set(now.timeIntervalSince1970, forKey: "sounded")
        return .aloud
    }

    static func give(_ c: UNMutableNotificationContent, _ v: Voice) {
        c.sound = v == .aloud ? .default : nil
        if v == .quiet { c.interruptionLevel = .passive }
    }

    /// The same words, in the list only. (A push can't be hidden: with nothing in it, iOS shows it as it came, with its sound.)
    static func hush(_ c: UNNotificationContent) -> UNNotificationContent {
        guard let m = c.mutableCopy() as? UNMutableNotificationContent else { return c }
        give(m, .quiet)
        return m
    }

    // ---------- a message's push, by the list as it is now ----------

    /// Whether the list has the message a push came for, said at `at`. Beetle pushes a moment before its list has it: until
    /// then the newest line there is the one before, often the carbon's own. (Two clocks may have told the time: a second apart is the same.)
    static func has(_ rail: Rail, _ key: String, at: Double?) -> Bool {
        guard let at else { return true }
        guard let item = (rail.items + rail.hidden).first(where: { $0.key == key }), let said = When.parse(item.last?.at ?? item.at) else { return false }
        return said.timeIntervalSince1970 * 1000 + 1000 >= at
    }

    /// Fills in a push of `key`'s chat. Without a sound when Beetle asked for that, or when there is nothing to tell any
    /// more: read somewhere else by now, the carbon's own from another device, or a chat they muted.
    static func message(_ content: UNMutableNotificationContent, key: String, rail: Rail) async -> UNNotificationContent {
        let b = beetle(content.userInfo)
        content.badge = NSNumber(value: rail.badge + AccountHere.elsewhere(but: SessionStore.shared.owner))
        guard let item = (rail.items + rail.hidden).first(where: { $0.key == key }) else { return rail.stale ? content : hush(content) }
        let muted = item.muted || rail.hidden.contains { $0.key == key }
        guard let last = item.last else { return muted || b.b("quiet") ? hush(content) : content }
        // The list as it was before (Silicon DM is out of reach, or it is a moment behind): it knows whose chat, not what was said.
        if rail.stale && (item.unread == 0 || last.mine) || !has(rail, key, at: b.d("at")) {
            content.title = item.name
            return muted || b.b("quiet") ? hush(content) : content
        }
        if last.mine {
            content.title = item.name
            content.body = last.text.isBlank ? "You wrote" : "You: \(last.text)"
            return hush(content)
        }
        let at = b.d("at") ?? When.parse(last.at ?? item.at).map { $0.timeIntervalSince1970 * 1000 }
        return await message(content, key: key, title: item.name, group: item.isGroup, picture: item.pfp, from: item.sender(last), text: last.text, at: at,
                             voice: voice(quiet: b.b("quiet") || item.unread == 0 || muted))
    }

    // ---------- taking away ----------

    /// A notification that shows now, as far as taking it away goes.
    struct Shown: Sendable {
        var id: String
        var type: String
        var key: String?
        /// What a silicon sent, by its id and its place in the inbox (0: not from there, a reminder of the phone's own).
        var item: String?
        var seq = 0
        var date: Date
    }

    /// Those of one account: of the one something is done for, or the one in use. One that doesn't say whose it is was shown
    /// before there could be several, so it is the first account's (`plain`).
    static func shown(of who: Owner? = SessionStore.shared.owner, plain: Bool? = nil) async -> [Shown] {
        let plain = plain ?? Prefs.plain(who)
        return await UNUserNotificationCenter.current().deliveredNotifications().compactMap { n in
            let b = beetle(n.request.content.userInfo)
            guard b.isObject, b.so("for").map({ $0 == who?.accountId }) ?? plain else { return nil }
            let i = b.type == "message" || b.type == "phone" ? nil : item(b)
            return Shown(id: n.request.identifier, type: b.type, key: b.so("key"), item: i?.id, seq: i?.seq ?? 0, date: n.date)
        }
    }

    /// Messages whose chat has nothing unread in `chats` (or is gone, or muted). Not one that came after the list was asked
    /// for, which may not know of it yet, nor what the carbon wrote and is still waiting to go.
    static func read(_ shown: [Shown], in chats: [RailItem], asked: Date) -> [String] {
        let unread = Set(chats.filter { $0.unread > 0 && !$0.muted }.map(\.key))
        return shown.filter { $0.type == "message" && !$0.id.hasPrefix("waiting:") && $0.date < asked && $0.key.map { !unread.contains($0) } == true }.map(\.id)
    }

    /// Where to read the inbox from, for all that shows to be in it. Nil: nothing from there shows.
    static func from(_ shown: [Shown]) -> Int? { shown.map(\.seq).filter { $0 > 0 }.min().map { $0 - 1 } }

    /// What silicons sent that was answered (here or on another device), or is gone from the `inbox` as read from there on.
    static func over(_ shown: [Shown], inbox: [JSON], requests: [AccessRequest], asked: Date) -> [String] {
        // Beetle gives fifty at a time: what comes after those is not judged.
        let upTo = inbox.count < 50 ? Int.max : inbox.last?.i("seq") ?? 0
        let there = Dictionary(inbox.map { ($0.s("id"), $0) }, uniquingKeysWith: { a, _ in a })
        return shown.filter { s in
            guard s.seq > 0, s.seq <= upTo, s.date < asked, let id = s.item else { return false }
            guard let j = there[id] else { return true }
            return j["answered"].isObject || j.s("kind") == "access" && !requests.contains { $0.id == id }
        }.map(\.id)
    }

    static func take(_ ids: [String]) {
        if !ids.isEmpty { UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: ids) }
    }
}
