import Foundation
import Observation
import Security

// The same on every Apple device. What an app decides for itself is beside its own code, in SessionPhone.swift and
// SessionMac.swift: where things are kept (`Config.group`, `support`, `own`, `kept`), how the Keychain holds the sign-in
// (`Vault`) and what the device is called (`Device`).

/// What every part of the app (and its widgets, notification and share extensions) agrees on.
enum Config {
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
}

/// The sign-in: Beetle's session id for this device, bound to the Beetle it came from.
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

/// Keeps the session id in the Keychain, as `Vault` says. It never leaves the device: not in a backup, not to another.
final class SessionStore: @unchecked Sendable {
    static let shared = SessionStore()
    static let changed = Notification.Name("beetle.session.changed")

    let lock = NSLock()
    private var cached: SignIn?
    private var loaded = false
    private let service = "com.teamofsilicons.beetle.session"
    /// A development sign-in: see `hold`.
    private(set) var held = false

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

    /// Whether the Keychain has it now. It counts until the app quits either way.
    @discardableResult
    func save(_ value: SignIn) -> Bool {
        lock.lock()
        SecItemDelete(base() as CFDictionary)
        var add = base()
        guard let closed = Vault.close(value.json.data) else { cached = value; loaded = true; lock.unlock(); return false }
        add[kSecValueData as String] = closed
        if let label = Vault.label { add[kSecAttrLabel as String] = label }
        // Readable after the first unlock, so a push can be dressed while the device is locked.
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let ok = SecItemAdd(add as CFDictionary, nil) == errSecSuccess
        cached = value; loaded = true
        lock.unlock()
        NotificationCenter.default.post(name: Self.changed, object: nil)
        return ok
    }

    /// A development sign-in, held only while the app runs: the Keychain is not touched.
    func hold(_ value: SignIn) {
        lock.lock(); cached = value; loaded = true; held = true; lock.unlock()
        NotificationCenter.default.post(name: Self.changed, object: nil)
    }

    func clear() {
        lock.lock()
        SecItemDelete(base() as CFDictionary)
        cached = nil; loaded = true
        lock.unlock()
        NotificationCenter.default.post(name: Self.changed, object: nil)
    }

    func base() -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: Vault.account].merging(Vault.more) { _, new in new }
    }

    private func read() -> SignIn? {
        var query = base()
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data, let open = Vault.open(data), let j = JSON.parse(open) else { return nil }
        return SignIn(j)
    }
}

/// Small things the app remembers on this device (`Config.kept`). Nothing here is secret. Each app adds its own.
@Observable
final class Prefs: @unchecked Sendable {
    static let shared = Prefs()
    @ObservationIgnored let d = Config.kept

    /// This install's own id, sent with the device's registration: one per install, never reused.
    var deviceId: String {
        if let v = d.string(forKey: "device_id") { return v }
        let v = UUID().uuidString.lowercased()
        d.set(v, forKey: "device_id")
        return v
    }

    var notifyAsked: Bool { get { d.flag("notify_asked") ?? false } set { d.set(newValue, forKey: "notify_asked") } }
    /// The carbon talked to a silicon and it answered: the moment to offer notifications.
    var talkedToSilicon: Bool { get { d.flag("talked_to_silicon") ?? false } set { d.set(newValue, forKey: "talked_to_silicon") } }
    var homeSetupLater: Double { get { d.double(forKey: "home_setup_later") } set { d.set(newValue, forKey: "home_setup_later") } }
    /// Who Beetle last said rings for calls here ("ring" or "beetle"): a call that comes can't wait to ask.
    var whoRings: String? { get { d.string(forKey: "who_rings") } set { d.set(newValue, forKey: "who_rings") } }
    /// Calls ring in Beetle: nil leaves it to whether Silicon Ring's own app would ring on this device.
    var ringHere: Bool? {
        get { d.flag("ring_here") }
        set { if let newValue { d.set(newValue, forKey: "ring_here") } else { d.removeObject(forKey: "ring_here") } }
    }
    func string(_ key: String) -> String? { d.string(forKey: key) }
    func set(_ value: String?, _ key: String) { if let value { d.set(value, forKey: key) } else { d.removeObject(forKey: key) } }

    /// Chat keys only, newest first. Ranking is local to this device.
    var shareSends: [String] { d.stringArray(forKey: "share_sends") ?? [] }
    func sent(to key: String) {
        guard !key.isBlank else { return }
        d.set([key] + Array(shareSends.prefix(49)), forKey: "share_sends")
    }

    func clearForSignOut() {
        for k in ["phone_state", "inbox_seq", "talked_to_silicon", "home_setup_later", "last_unread", "ask_key", "ask_name",
                  "widget_usage", "widget_chats", "widget_silicon", "rail_cache", "me_cache", "features_cache", "muted_chats", "share_sends", "chat_sides"] { d.removeObject(forKey: k) }
    }
}
