import CryptoKit
import Foundation
import Observation
import Security

// What the Mac decides for itself of Shared/Core/Session.swift.

extension Config {
    /// The folder the app shares with its widgets.
    static var group: String { Bundle.main.object(forInfoDictionaryKey: "BeetleGroup") as? String ?? "LTBSK59BJ2.com.teamofsilicons.beetle" }
    /// Where `Prefs` are. A file of Beetle's own rather than the Mac's preferences: any command can change those, for any
    /// app, and nothing a silicon runs here may change Beetle's settings (Fence.swift).
    static let kept = Shelf(support.appendingPathComponent("settings.json"))
    typealias Kept = Shelf
    /// How a file with what somebody wrote is written.
    static let writing: Data.WritingOptions = [.atomic]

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
    static var own: URL { support }

    static let caches: URL = {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
        let dir = base.appendingPathComponent("com.teamofsilicons.beetle" + (realm.isEmpty ? "" : "-" + realm), isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()
    static var pictures: URL { caches.appendingPathComponent("pictures", isDirectory: true) }
}

/// How the Keychain holds the sign-in. Only this app (by its signature) reads it without the person being asked. It is
/// of no use alone: it is locked with a key in Beetle's own folder, which no command a silicon runs can read
/// (Fence.swift), so also a person who lets such a command have the entry gives nothing away. Changing any of it signs
/// everybody out.
enum Vault {
    static var account: String { Config.realm.isEmpty ? "sign-in" : "sign-in " + Config.realm }
    static let label: String? = "Beetle sign-in"
    static let more: [String: Any] = [kSecAttrSynchronizable as String: false]
    static func close(_ d: Data) -> Data? { locked(d, with: key(make: true)) }
    static func open(_ d: Data) -> Data? { opened(d, with: key(make: false)) }
    /// Without macOS ever asking the person for their password: what this app may not read by itself counts as not readable.
    /// (That holds for the whole app while it lasts, so nothing else of Beetle's is at the Keychain meanwhile.)
    static func quietly<T>(_ work: () -> T) -> T {
        SessionStore.shared.alone {
            SecKeychainSetUserInteractionAllowed(false); defer { SecKeychainSetUserInteractionAllowed(true) }
            return work()
        }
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

extension SessionStore {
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
}

extension Prefs {
    subscript(key: String) -> JSON? { get { d[name(key)] } set { d[name(key)] = newValue } }

    /// What the carbon chose in Settings.
    var notify: Bool { get { d.flag("notify") ?? true } set { d.set(newValue, forKey: "notify") } }
    var notifyWords: Bool { get { d.flag("notify_words") ?? true } set { d.set(newValue, forKey: "notify_words") } }
    var sounds: Bool { get { d.flag("sounds") ?? true } set { d.set(newValue, forKey: "sounds") } }
    var enterSends: Bool { get { d.flag("enter_sends") ?? true } set { d.set(newValue, forKey: "enter_sends") } }
    /// The notice before calls, and whether the one signed in now agreed to it here.
    func agreedToCalls(_ who: Owner?) -> Bool { CallYes(kept: d, account: who?.accountId).agreed }
    func agreedToOlderNotice(_ who: Owner?) -> Bool { CallYes(kept: d, account: who?.accountId).agreedBefore }
    func agreeToCalls(_ who: Owner?, _ yes: Bool = true) { let y = CallYes(kept: d, account: who?.accountId); if yes { y.agree() } else { y.forget() } }
    /// The yes to the notice before, from before silicons could see.
    var recordingConsent: Bool { get { d.bool(forKey: CallYes.before) ?? false } set { d.set(newValue, forKey: CallYes.before) } }
    /// "system", "light" or "dark".
    var appearance: String { get { d.string(forKey: "appearance") ?? "system" } set { d.set(newValue, forKey: "appearance") } }
    var sidebar: Double { get { let v = d.double(forKey: "sidebar"); return v > 0 ? v : 320 } set { d.set(newValue, forKey: "sidebar") } }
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

    /// The names of what is kept.
    var names: Set<String> { lock.withLock { Set(kept.keys) } }
    func string(forKey k: String) -> String? { self[k]?.string }
    /// nil when it was never set.
    func flag(_ k: String) -> Bool? { self[k]?.boolOrNil }
    func bool(forKey k: String) -> Bool? { flag(k) }
    func double(forKey k: String) -> Double { self[k]?.double ?? 0 }
    func stringArray(forKey k: String) -> [String]? { self[k]?.arrayOrNil?.compactMap { $0.string } }
    func object(forKey k: String) -> Any? { self[k] }
    func set(_ v: Any?, forKey k: String) { self[k] = v.map { ($0 as? JSON) ?? JSON(any: $0) } }
    func removeObject(forKey k: String) { self[k] = nil }
}

/// What kind of device this is, for the words that name it.
enum Device {
    /// How Beetle is told what is asking.
    static var agent: String { "BeetleMac/\(Config.version) (macOS \(os); \(model))" }
    static let kind = "Mac"
    /// A window is wide enough from the start for something beside the messages.
    static let roomy = true
    /// What begins a name this app gives to something it sends, so it is known where it came from.
    static let tag = "mac-"
    /// What the system's own settings are called.
    static let settings = "System Settings, Privacy & Security"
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
