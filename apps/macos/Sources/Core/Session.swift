import CryptoKit
import Foundation
import Observation
import Security

/// What every part of the app (and its widgets) agrees on.
enum Config {
    /// The folder the app shares with its widgets.
    static var group: String { Bundle.main.object(forInfoDictionaryKey: "BeetleGroup") as? String ?? "LTBSK59BJ2.com.teamofsilicons.beetle" }
    /// The link Beetle sends the browser back to after signing in (server/auth.js APPS).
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

    /// "" on the live Beetle; else the other Beetle's name, which keeps its sign-in, drafts and
    /// files apart from the live one's on the same Mac.
    static var realm: String {
        baseURL == live ? "" : baseURL.map { $0.isLetter || $0.isNumber ? String($0) : "-" }.joined()
    }

    /// The app's own folder on this Mac, never in a backup of it: drafts, files on their way, logs.
    static let support: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
        var dir = base.appendingPathComponent("Beetle", isDirectory: true)
        if !realm.isEmpty { dir.appendPathComponent("dev-" + realm, isDirectory: true) }
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        return dir
    }()

    static let caches: URL = {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
        let dir = base.appendingPathComponent("com.teamofsilicons.beetle" + (realm.isEmpty ? "" : "-" + realm), isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()
}

/// The sign-in: Beetle's session id for this Mac, bound to the Beetle it came from.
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

/// Keeps the session id in the Keychain. It never leaves this Mac (not synced), and only this app
/// (by its signature) reads it without the person being asked. It is of no use alone: it is locked with
/// a key in Beetle's own folder, which no command a silicon runs can read (Fence.swift), so also a
/// person who lets such a command have the entry gives nothing away.
final class SessionStore: @unchecked Sendable {
    static let shared = SessionStore()
    static let changed = Notification.Name("beetle.session.changed")

    private let lock = NSLock()
    private var cached: SignIn?
    private var loaded = false
    private let service = "com.teamofsilicons.beetle.session"
    private var account: String { Config.realm.isEmpty ? "sign-in" : "sign-in " + Config.realm }

    var current: SignIn? {
        lock.lock(); defer { lock.unlock() }
        if !loaded { cached = read(); loaded = true }
        return cached
    }

    @discardableResult
    func save(_ value: SignIn) -> Bool {
        lock.lock()
        SecItemDelete(base() as CFDictionary)
        var add = base()
        guard let locked = Self.locked(value.json.data, with: Self.key(make: true)) else { cached = value; loaded = true; lock.unlock(); return false }
        add[kSecValueData as String] = locked
        add[kSecAttrLabel as String] = "Beetle sign-in"
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let ok = SecItemAdd(add as CFDictionary, nil) == errSecSuccess
        cached = value; loaded = true
        lock.unlock()
        NotificationCenter.default.post(name: Self.changed, object: nil)
        return ok
    }

    /// What Beetle seals its grants with (Grants.swift): 32 bytes, made once and kept beside the sign-in.
    /// nil when the Keychain gives nothing: then nothing is allowed for longer than Beetle is open.
    func sealing() -> Data? {
        lock.lock(); defer { lock.unlock() }
        if held { return Data("a development sign-in".utf8) }
        var q = base()
        q[kSecAttrAccount as String] = "seal" + (Config.realm.isEmpty ? "" : " " + Config.realm)
        var find = q
        find[kSecReturnData as String] = true
        var out: AnyObject?
        let found = SecItemCopyMatching(find as CFDictionary, &out)
        if found == errSecSuccess, let d = out as? Data, d.count == 32 { return d }
        guard found == errSecItemNotFound else { return nil }
        var fresh = Data(count: 32)
        guard fresh.withUnsafeMutableBytes({ SecRandomCopyBytes(kSecRandomDefault, 32, $0.baseAddress!) }) == errSecSuccess else { return nil }
        q[kSecValueData as String] = fresh
        q[kSecAttrLabel as String] = "Beetle computer access"
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(q as CFDictionary, nil) == errSecSuccess ? fresh : nil
    }
    private var held = false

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

    private func base() -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account,
         kSecAttrSynchronizable as String: false]
    }

    private func read() -> SignIn? {
        var query = base()
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data, let open = Self.opened(data, with: Self.key(make: false)), let j = JSON.parse(open) else { return nil }
        return SignIn(j)
    }

    private static let keyFile = Config.support.appendingPathComponent("key")
    private static func key(make: Bool) -> Data? {
        if let k = try? Data(contentsOf: keyFile), k.count == 32 { return k }
        guard make else { return nil }
        let k = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
        guard FileManager.default.createFile(atPath: keyFile.path, contents: k, attributes: [.posixPermissions: 0o600]) else { return nil }
        return k
    }
    static func locked(_ d: Data, with key: Data?) -> Data? { key.flatMap { try? AES.GCM.seal(d, using: SymmetricKey(data: $0)).combined } }
    static func opened(_ d: Data, with key: Data?) -> Data? { key.flatMap { k in (try? AES.GCM.SealedBox(combined: d)).flatMap { try? AES.GCM.open($0, using: SymmetricKey(data: k)) } } }
}

/// Small things the app remembers on this Mac. Nothing here is secret, and nothing here lets a
/// silicon into anything (that is `Grants`, in Computer).
@Observable
final class Prefs: @unchecked Sendable {
    static let shared = Prefs()

    /// A file of Beetle's own rather than the Mac's preferences: any command can change those, for any
    /// app, and nothing a silicon runs here may change Beetle's settings (Fence.swift).
    @ObservationIgnored let d = Shelf(Config.support.appendingPathComponent("settings.json"))

    /// This install's own id, sent with the Mac's registration: one per install, never reused.
    var deviceId: String {
        if let v = d.string(forKey: "device_id") { return v }
        let v = UUID().uuidString.lowercased()
        d.set(v, forKey: "device_id")
        return v
    }

    private func flag(_ key: String, or normal: Bool = false) -> Bool { d.bool(forKey: key) ?? normal }

    var notifyAsked: Bool { get { flag("notify_asked") } set { d.set(newValue, forKey: "notify_asked") } }
    /// What the carbon chose in Settings.
    var notify: Bool { get { flag("notify", or: true) } set { d.set(newValue, forKey: "notify") } }
    var notifyWords: Bool { get { flag("notify_words", or: true) } set { d.set(newValue, forKey: "notify_words") } }
    var sounds: Bool { get { flag("sounds", or: true) } set { d.set(newValue, forKey: "sounds") } }
    /// Whether calls ring here, once the carbon has chosen; else Silicon Ring's app rings where it is (Calls.ringsHere).
    var ringHere: Bool? { get { d.bool(forKey: "ring_here") } set { d.set(newValue, forKey: "ring_here") } }
    /// Who Beetle last said rings on this Mac, "ring" or "beetle" (`GET /api/calls/rings`).
    var whoRings: String? { get { d.string(forKey: "who_rings") } set { d.set(newValue, forKey: "who_rings") } }
    var enterSends: Bool { get { flag("enter_sends", or: true) } set { d.set(newValue, forKey: "enter_sends") } }
    /// The notice before calls, and whether the one signed in now agreed to it here.
    var callNotice: CallNotice { CallNotice(kept: d, account: SessionStore.shared.owner?.accountId) }
    var homeSetupLater: Double { get { d.double(forKey: "home_setup_later") } set { d.set(newValue, forKey: "home_setup_later") } }
    /// They wrote to a silicon here once: worth offering notifications.
    var talkedToSilicon: Bool { get { flag("talked_to_silicon") } set { d.set(newValue, forKey: "talked_to_silicon") } }
    /// "system", "light" or "dark".
    var appearance: String { get { d.string(forKey: "appearance") ?? "system" } set { d.set(newValue, forKey: "appearance") } }
    var sidebar: Double { get { let v = d.double(forKey: "sidebar"); return v > 0 ? v : 320 } set { d.set(newValue, forKey: "sidebar") } }

    func string(_ key: String) -> String? { d.string(forKey: key) }
    func set(_ value: String?, _ key: String) { if let value { d.set(value, forKey: key) } else { d.removeObject(forKey: key) } }

    /// The chats last sent to, newest first: only used to order the list a message is forwarded to.
    var sends: [String] { d.stringArray(forKey: "sends") ?? [] }
    func sent(to key: String) {
        guard !key.isBlank else { return }
        d.set([key] + sends.filter { $0 != key }.prefix(49), forKey: "sends")
    }

    func clearForSignOut() {
        for k in ["home_setup_later", "rail_cache", "me_cache", "sends", "phone_state", "inbox_seq"] { d.removeObject(forKey: k) }
    }
}

/// Values by name in one file only this person can read, kept in memory. Views that read one are
/// drawn again when any changes.
@Observable
final class Shelf: @unchecked Sendable {
    private var kept: [String: JSON]
    @ObservationIgnored private let file: URL
    @ObservationIgnored private let lock = NSLock()

    init(_ file: URL) {
        self.file = file
        kept = (try? Data(contentsOf: file)).flatMap(JSON.parse)?.object ?? [:]
    }

    subscript(key: String) -> JSON? {
        get { lock.withLock { kept[key] } }
        set {
            guard self[key] != newValue else { return }
            var all: [String: JSON] = lock.withLock { kept }
            all[key] = newValue
            lock.withLock { kept = all }
            let data = JSON.object(all).data
            try? data.write(to: file, options: .atomic)
            try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
        }
    }

    func string(forKey k: String) -> String? { self[k]?.string }
    func bool(forKey k: String) -> Bool? { self[k]?.boolOrNil }
    func double(forKey k: String) -> Double { self[k]?.double ?? 0 }
    func stringArray(forKey k: String) -> [String]? { self[k]?.arrayOrNil?.compactMap { $0.string } }
    func set(_ v: Any?, forKey k: String) { self[k] = v.map { JSON(any: $0) } }
    func removeObject(forKey k: String) { self[k] = nil }
}

/// What kind of device this is, for the words that name it.
enum Device {
    static let kind = "Mac"
    static let noun = "Mac"
    static let this = "This Mac"
    /// What its owner calls it ("Ana’s MacBook Pro").
    static var name: String { Host.current().localizedName ?? "Mac" }
    static let model: String = {
        var size = 0
        sysctlbyname("hw.model", nil, &size, nil, 0)
        var out = [CChar](repeating: 0, count: max(1, size))
        sysctlbyname("hw.model", &out, &size, nil, 0)
        return String(cString: out)
    }()
    static var os: String {
        let v = ProcessInfo.processInfo.operatingSystemVersion
        return "\(v.majorVersion).\(v.minorVersion)" + (v.patchVersion > 0 ? ".\(v.patchVersion)" : "")
    }
}
