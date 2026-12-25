import Foundation
import UIKit
import Security

/// What every part of the app (and its widgets, notification and share extensions) agrees on.
enum Config {
    static let group = "group.com.teamofsilicons.beetle"
    /// The link Beetle sends the browser back to after signing in: the Android app's package name too,
    /// so Beetle already knows it (server/auth.js APPS).
    static let scheme = "com.teamofsilicons.beetle"
    static let live = "https://beetle.teamofsilicons.com"

    static var version: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0" }

    static var build: Int { Int(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "") ?? 0 }

    /// The Beetle this build talks to. A debug build takes another with `-beetle_url <url>`.
    static var baseURL: String {
        #if DEBUG
        if let u = UserDefaults.standard.string(forKey: "beetle_url"), !u.isEmpty { return trimmed(u) }
        #endif
        let u = Bundle.main.object(forInfoDictionaryKey: "BeetleURL") as? String ?? live
        return trimmed(u.isEmpty ? live : u)
    }

    private static func trimmed(_ u: String) -> String { u.hasSuffix("/") ? String(u.dropLast()) : u }

    static var defaults: UserDefaults { UserDefaults(suiteName: group) ?? .standard }
}

/// The sign-in: Beetle's session id for this phone, bound to the Beetle it came from.
struct SignIn: Hashable, Sendable {
    var base: String
    var sid: String
    var accountId = ""

    init(base: String, sid: String, accountId: String = "") { self.base = base; self.sid = sid; self.accountId = accountId }
    init?(_ j: JSON) {
        guard let base = j.so("base"), let sid = j.so("sid") else { return nil }
        self.base = base; self.sid = sid; accountId = j.s("accountId")
    }
    var json: JSON { ["base": .string(base), "sid": .string(sid), "accountId": .string(accountId)] }
}

/// Keeps the session id in the Keychain, in the group the app shares with its extensions (the first
/// of `keychain-access-groups`, which is where an item goes when it names none). It never leaves the
/// phone: not in a backup, not to another device.
final class SessionStore: @unchecked Sendable {
    static let shared = SessionStore()
    static let changed = Notification.Name("beetle.session.changed")

    private let lock = NSLock()
    private var cached: SignIn?
    private var loaded = false
    private let service = "com.teamofsilicons.beetle.session"
    private let account = "sign-in"

    var current: SignIn? {
        lock.lock(); defer { lock.unlock() }
        if !loaded { cached = read(); loaded = true }
        return cached
    }

    /// Reads the Keychain again: another process (the app, from an extension's side) may have changed it.
    func reload() -> SignIn? {
        lock.lock(); defer { lock.unlock() }
        cached = read(); loaded = true
        return cached
    }

    func save(_ value: SignIn) {
        lock.lock()
        let query = base()
        SecItemDelete(query as CFDictionary)
        var add = query
        add[kSecValueData as String] = value.json.data
        // Readable after the first unlock, so a push can be dressed while the phone is locked.
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(add as CFDictionary, nil)
        cached = value; loaded = true
        lock.unlock()
        NotificationCenter.default.post(name: Self.changed, object: nil)
    }

    func clear() {
        lock.lock()
        SecItemDelete(base() as CFDictionary)
        cached = nil; loaded = true
        lock.unlock()
        NotificationCenter.default.post(name: Self.changed, object: nil)
    }

    private func base() -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
    }

    private func read() -> SignIn? {
        var query = base()
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data, let j = JSON.parse(data) else { return nil }
        return SignIn(j)
    }
}

/// Small things the app remembers on this phone, in the place its widgets and extensions read too.
/// Nothing here is secret.
final class Prefs: @unchecked Sendable {
    static let shared = Prefs()
    let d = Config.defaults

    /// This install's own id, sent with the phone's registration: one per install, never reused.
    var deviceId: String {
        if let v = d.string(forKey: "device_id") { return v }
        let v = UUID().uuidString.lowercased()
        d.set(v, forKey: "device_id")
        return v
    }

    /// What of the phone's is read from Beetle, by the app and by what fills in its notifications: always as
    /// this device, since what a silicon sends to one device is left out for who doesn't say which it is.
    var phonePath: String { "/api/phone?device=\(deviceId.enc)" }
    var inboxPath: String { inboxPath(after: inboxSeq) }
    func inboxPath(after seq: Int) -> String { "/api/phone/inbox?after=\(seq)&device=\(deviceId.enc)" }

    var notifyAsked: Bool { get { d.bool(forKey: "notify_asked") } set { d.set(newValue, forKey: "notify_asked") } }
    /// The carbon talked to a silicon and it answered: the moment to offer notifications.
    var talkedToSilicon: Bool { get { d.bool(forKey: "talked_to_silicon") } set { d.set(newValue, forKey: "talked_to_silicon") } }
    /// A yes to the call notice as it was before silicons could see video, by whoever used this phone. It counts only
    /// where a call can't be asked about (Calls.beginAnswer), and never says that a silicon may see.
    var recordingConsent: Bool { get { d.bool(forKey: "recording_consent") } set { d.set(newValue, forKey: "recording_consent") } }
    /// The wording of the call notice now (CallNotice). Another number asks everybody again.
    static let callNotice = 2
    /// Whether `who` said yes to that wording on this phone: each account for itself, also after signing out and in again.
    func agreedToCalls(_ who: Owner?) -> Bool { noticeKey(who).map { d.integer(forKey: $0) == Prefs.callNotice } ?? false }
    func agreeToCalls(_ who: Owner?, _ yes: Bool = true) {
        guard let k = noticeKey(who) else { return }
        if yes { d.set(Prefs.callNotice, forKey: k) } else { d.removeObject(forKey: k) }
    }
    private func noticeKey(_ who: Owner?) -> String? { who.flatMap { $0.accountId.isBlank ? nil : "call_notice:\($0.base)|\($0.accountId)" } }
    var homeSetupLater: Double { get { d.double(forKey: "home_setup_later") } set { d.set(newValue, forKey: "home_setup_later") } }
    /// APNs' token for this install (hex), and PushKit's for calls.
    var pushToken: String? { get { d.string(forKey: "push_token") } set { d.set(newValue, forKey: "push_token") } }
    var voipToken: String? { get { d.string(forKey: "voip_token") } set { d.set(newValue, forKey: "voip_token") } }
    var phoneState: String? { get { d.string(forKey: "phone_state") } set { d.set(newValue, forKey: "phone_state") } }
    var inboxSeq: Int { get { d.integer(forKey: "inbox_seq") } set { d.set(newValue, forKey: "inbox_seq") } }
    /// Who Beetle last said rings for calls here ("ring" or "beetle"): a call that comes can't wait to ask.
    var whoRings: String? { get { d.string(forKey: "who_rings") } set { d.set(newValue, forKey: "who_rings") } }
    /// Calls ring in Beetle: nil leaves it to whether Silicon Ring's own app would ring on this phone.
    var ringHere: Bool? {
        get { d.object(forKey: "ring_here") == nil ? nil : d.bool(forKey: "ring_here") }
        set { if let newValue { d.set(newValue, forKey: "ring_here") } else { d.removeObject(forKey: "ring_here") } }
    }
    /// Unread counts per chat at the last look in the background, to tell what is new.
    var lastUnread: String? { get { d.string(forKey: "last_unread") } set { d.set(newValue, forKey: "last_unread") } }
    /// The silicon that answers "Ask" (Siri, the Action button, Control Centre, the widget): its chat key and name.
    var askKey: String? { get { d.string(forKey: "ask_key") } set { d.set(newValue, forKey: "ask_key") } }
    var askName: String? { get { d.string(forKey: "ask_name") } set { d.set(newValue, forKey: "ask_name") } }
    /// What the widgets show, as Beetle last read it (they draw from this first, then the network).
    var widgetUsage: String? { get { d.string(forKey: "widget_usage") } set { d.set(newValue, forKey: "widget_usage") } }
    var widgetChats: String? { get { d.string(forKey: "widget_chats") } set { d.set(newValue, forKey: "widget_chats") } }
    var widgetSilicon: String? { get { d.string(forKey: "widget_silicon") } set { d.set(newValue, forKey: "widget_silicon") } }

    func string(_ key: String) -> String? { d.string(forKey: key) }
    func set(_ value: String?, _ key: String) { if let value { d.set(value, forKey: key) } else { d.removeObject(forKey: key) } }

    /// Chat keys only, newest first. Ranking is local to this phone.
    var shareSends: [String] { d.stringArray(forKey: "share_sends") ?? [] }
    func sent(to key: String) {
        guard !key.isBlank else { return }
        d.set([key] + Array(shareSends.prefix(49)), forKey: "share_sends")
    }

    func clearForSignOut() {
        for k in ["phone_state", "inbox_seq", "talked_to_silicon", "home_setup_later", "last_unread", "ask_key", "ask_name",
                  "widget_usage", "widget_chats", "widget_silicon", "rail_cache", "me_cache", "muted_chats", "share_sends"] { d.removeObject(forKey: k) }
    }
}

/// What kind of device this is, for the words that name it ("this phone", "this iPad").
enum Device {
    static let isPad = UIDevice.current.userInterfaceIdiom == .pad
    /// "iPhone" or "iPad".
    static var kind: String { isPad ? "iPad" : "iPhone" }
    /// As it reads in a sentence: "phone" or "iPad" ("this phone", "on your iPad").
    static var noun: String { isPad ? "iPad" : "phone" }
    /// "This phone" or "This iPad", to head a list.
    static var this: String { "This \(noun)" }
}

/// Which chats the carbon muted, kept where whatever shows a notification can read it without the
/// app (the notification extension): nothing is shown or sounded for those.
enum MutedChats {
    private static let name = "muted_chats"

    static func save(_ keys: [String]) {
        let d = Config.defaults
        if keys.isEmpty { d.removeObject(forKey: name) } else if d.stringArray(forKey: name) != keys { d.set(keys, forKey: name) }
    }

    static func has(_ key: String) -> Bool { Config.defaults.stringArray(forKey: name)?.contains(key) == true }
}
