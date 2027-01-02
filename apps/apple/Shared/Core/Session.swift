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

/// Whose sign-in: signing in again as the same account is still them, though the session is another.
struct Owner: Hashable, Sendable {
    var base: String
    var accountId: String
}

/// The account a piece of work is for, where that isn't the one Beetle shows: an answer given in a notification, what a push
/// says of another account. Everything done inside (and the tasks begun there) is as that account, and as no other.
enum Acting {
    @TaskLocal static var owner: Owner?
    @discardableResult
    static func on<T>(_ who: Owner?, _ run: () throws -> T) rethrows -> T { try $owner.withValue(who, operation: run) }
    @discardableResult
    static func on<T>(_ who: Owner?, _ run: () async throws -> T) async rethrows -> T { try await $owner.withValue(who, operation: run) }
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
    var owner: Owner { Owner(base: base, accountId: accountId) }
}

/// Every account signed in to on this device, and which of them is in use. What is kept is one sign-in, as it was before
/// there could be several, with the others beside it: whoever updates is still signed in, with a list of one.
struct SignIns: Equatable, Sendable {
    /// In the order they were added.
    private(set) var all: [SignIn] = []
    private(set) var inUse: Owner?
    /// The ones used before, the last one last.
    private(set) var before: [Owner] = []

    init() {}
    init(_ list: [SignIn]) { for s in list { add(s) }; if let s = list.first { use(s.owner) }; before = [] }
    init?(_ j: JSON) {
        guard let one = SignIn(j) else { return nil }
        for s in j["all"].array.compactMap(SignIn.init) where s.owner != one.owner { add(s) }
        let at = j["all"].array.compactMap(SignIn.init).firstIndex { $0.owner == one.owner }
        all.insert(one, at: min(at ?? 0, all.count))
        inUse = one.owner
        before = j["before"].array.compactMap { b in all.first { $0.accountId == b.string && $0.base == one.base }?.owner }.filter { $0 != inUse }
    }

    var now: SignIn? { inUse.flatMap(of) }
    func of(_ who: Owner) -> SignIn? { all.first { $0.owner == who } }

    /// With one account it reads exactly as it did before there could be more.
    var json: JSON? {
        guard let now else { return nil }
        guard all.count > 1 else { return now.json }
        return now.json.merging(["all": .array(all.map(\.json)), "before": .array(before.map { .string($0.accountId) })])
    }

    /// Signed in, for the first time or again: then the new session takes the old one's place.
    mutating func add(_ s: SignIn) {
        if let i = all.firstIndex(where: { $0.owner == s.owner }) { all[i] = s } else { all.append(s) }
        if inUse == nil { inUse = s.owner }
    }

    mutating func use(_ who: Owner) {
        guard who != inUse, of(who) != nil else { return }
        before.removeAll { $0 == who || $0 == inUse }
        if let inUse { before.append(inUse) }
        inUse = who
    }

    /// The same account under another id: what was its sign-in goes on, at the same place.
    mutating func rename(_ old: Owner, _ new: Owner) {
        guard let i = all.firstIndex(where: { $0.owner == old }), of(new) == nil else { return }
        all[i] = SignIn(base: new.base, sid: all[i].sid, accountId: new.accountId)
        before = before.map { $0 == old ? new : $0 }
        if inUse == old { inUse = new }
    }

    /// Signed out. The one used before it is the one in use then.
    mutating func drop(_ who: Owner) {
        all.removeAll { $0.owner == who }
        before.removeAll { $0 == who }
        guard inUse == who else { return }
        inUse = before.popLast() ?? all.last?.owner
    }
}

/// Keeps the sign-ins in the Keychain, as `Vault` says. They never leave the device: not in a backup, not to another.
final class SessionStore: @unchecked Sendable {
    static let shared = SessionStore()
    /// Somebody signed in or out, or another account is in use.
    static let changed = Notification.Name("beetle.session.changed")

    let lock = NSLock()
    private var cached = SignIns()
    private var loaded = false
    private let service = "com.teamofsilicons.beetle.session"
    private let writing = DispatchQueue(label: "com.teamofsilicons.beetle.session", qos: .userInitiated)
    /// How often it changed here, and up to which change the Keychain has it.
    private var changes = 0, written = 0
    /// Development sign-ins: see `hold`.
    private(set) var held = false

    private func look() -> SignIns { if !loaded { cached = read(); loaded = true }; return cached }
    var signIns: SignIns { lock.withLock { look() } }

    /// The sign-in of whom this is done for (`Acting`), else of the account in use.
    var current: SignIn? { lock.withLock { let l = look(); return Acting.owner.map(l.of) ?? l.now } }
    var owner: Owner? { current?.owner }
    var all: [SignIn] { signIns.all }
    func of(_ who: Owner?) -> SignIn? { who.flatMap(signIns.of) }
    /// Still signed in here, in use or not: work for them goes on.
    func has(_ who: Owner?) -> Bool { of(who) != nil }
    /// The same for what may have been begun before anybody signed in.
    func still(_ who: Owner?) -> Bool { who == nil ? owner == nil : has(who) }
    /// A push or a link names only the account.
    func named(_ accountId: String) -> Owner? {
        let l = signIns
        return l.all.first { $0.accountId == accountId && $0.base == l.now?.base }?.owner ?? l.all.first { $0.accountId == accountId }?.owner
    }

    /// Reads the Keychain again: another process (the app, from an extension's side) may have changed it. Not while what
    /// changed here isn't there yet, or couldn't be written: that is the newer.
    @discardableResult
    func reload() -> SignIn? {
        lock.withLock { if !held, written == changes { cached = read(); loaded = true } }
        return current
    }

    /// Signed in, and in use from now on. Whether the Keychain has it: it counts until the app quits either way.
    @discardableResult
    func save(_ value: SignIn) -> Bool { change { $0.add(value); $0.use(value.owner) } }

    /// Another account is in use. The Keychain hears of it a moment later: nothing waits for that.
    func use(_ who: Owner) { change(wait: false) { $0.use(who) } }

    /// A development sign-in, held only while the app runs: the Keychain is not touched.
    func hold(_ value: SignIn) {
        lock.withLock { var l = held ? cached : SignIns(); l.add(value); l.use(value.owner); cached = l; loaded = true; held = true }
        NotificationCenter.default.post(name: Self.changed, object: nil)
    }

    /// An account's id changed.
    func rename(_ old: Owner, _ new: Owner) { change { $0.rename(old, new) } }

    /// Signs one out on this device.
    func drop(_ who: Owner) { change { $0.drop(who) } }

    /// Signs everybody out on this device.
    func clear() { change { $0 = SignIns() } }

    @discardableResult
    private func change(wait: Bool = true, _ how: (inout SignIns) -> Void) -> Bool {
        let same = lock.withLock {
            var l = look()
            let was = l
            how(&l)
            cached = l
            if !held { changes += 1 }
            return l == was
        }
        var ok = true
        if !held { if wait { ok = writing.sync { put() } } else { writing.async { [self] in put() } } }
        if same && !wait { return true }
        NotificationCenter.default.post(name: Self.changed, object: nil)
        return ok
    }

    /// For something else of Beetle's in the Keychain, while this isn't at it.
    func alone<T>(_ work: () -> T) -> T { writing.sync { lock.withLock(work) } }

    func base() -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: Vault.account].merging(Vault.more) { _, new in new }
    }

    /// Writes what there is by now.
    @discardableResult
    private func put() -> Bool {
        let (l, n) = lock.withLock { (cached, changes) }
        guard write(l) else { return false }
        lock.withLock { written = n }
        return true
    }

    private func write(_ l: SignIns) -> Bool {
        guard let j = l.json else { let gone = SecItemDelete(base() as CFDictionary); return gone == errSecSuccess || gone == errSecItemNotFound }
        guard let closed = Vault.close(j.data) else { return false }
        // In place: cut short, the old ones are still there.
        if SecItemUpdate(base() as CFDictionary, [kSecValueData as String: closed] as CFDictionary) == errSecSuccess { return true }
        SecItemDelete(base() as CFDictionary)
        var add = base()
        add[kSecValueData as String] = closed
        if let label = Vault.label { add[kSecAttrLabel as String] = label }
        // Readable after the first unlock, so a push can be dressed while the device is locked.
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }

    private func read() -> SignIns {
        var query = base()
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data, let open = Vault.open(data), let j = JSON.parse(open) else { return SignIns() }
        return SignIns(j) ?? SignIns()
    }
}

/// Small things the app remembers on this device (`Config.kept`). Nothing here is secret. Each app adds its own.
///
/// Most belong to the device. Those of an account (`Prefs.own`) are kept for each by itself: the first account of a device has
/// them under the names they always had, every other one with its mark behind the name.
@Observable
final class Prefs: @unchecked Sendable {
    static let shared = Prefs()
    @ObservationIgnored let d = Config.kept
    /// Of whom these are; nil goes by the account in use, or whom something is done for (`Acting`).
    @ObservationIgnored private let who: Owner?
    init(of who: Owner? = nil) { self.who = who }

    /// What is an account's own. The rest is the device's.
    static let own: Set<String> = ["phone_state", "phone_owed", "phone_permits", "phone_waiting", "phone_setups_done", "inbox_seq", "talked_to_silicon", "home_setup_later", "last_unread",
                                   "ask_key", "ask_name", "widget_usage", "widget_chats", "widget_silicon", "rail_cache", "me_cache", "features_cache", "muted_chats",
                                   "share_sends", "chat_sides", "access", "access.web", "inbox_read", "rules_held", "rules_events", "rules_list",
                                   "phone_events", "phone_plan", "phone_fired", "phone_near", "phone_held", "bluetooth_seen", "wifi_watched", "wifi_seen", "widget_spots", "widget_events", "org_in"]

    /// The name something is kept under.
    func name(_ key: String) -> String { Self.own.contains(key) ? key + Self.mark(who ?? SessionStore.shared.owner, d) : key }

    /// "" for the first account of this device, which has the plain names.
    static func mark(_ who: Owner?, _ d: Config.Kept) -> String {
        guard let who, !who.accountId.isEmpty else { return "" }
        let me = who.base + "|" + who.accountId
        guard let first = d.string(forKey: "first_account") else { return "" }
        return first == me ? "" : "@" + me
    }

    /// Whether the plain names are this account's.
    static func plain(_ who: Owner?) -> Bool { mark(who, Config.kept).isEmpty }

    /// Whose the plain names are: said once, by the first account there is, and for good.
    static func claim(_ who: Owner, _ d: Config.Kept = Config.kept) {
        if d.string(forKey: "first_account") == nil { d.set(who.base + "|" + who.accountId, forKey: "first_account") }
    }

    /// An account's id changed: what is its own goes on under the new one.
    static func rename(_ old: Owner, _ new: Owner, _ d: Config.Kept = Config.kept) {
        let was = mark(old, d)
        if was.isEmpty { d.set(new.base + "|" + new.accountId, forKey: "first_account"); return }
        let now = mark(new, d)
        for k in own { if let v = d.object(forKey: k + was) { d.set(v, forKey: k + now); d.removeObject(forKey: k + was) } }
    }

    /// This install's own id, sent with the device's registration: one per install, never reused.
    var deviceId: String {
        if let v = d.string(forKey: "device_id") { return v }
        let v = UUID().uuidString.lowercased()
        d.set(v, forKey: "device_id")
        return v
    }

    var notifyAsked: Bool { get { d.flag("notify_asked") ?? false } set { d.set(newValue, forKey: "notify_asked") } }
    /// The carbon talked to a silicon and it answered: the moment to offer notifications.
    var talkedToSilicon: Bool { get { d.flag(name("talked_to_silicon")) ?? false } set { d.set(newValue, forKey: name("talked_to_silicon")) } }
    var homeSetupLater: Double { get { d.double(forKey: name("home_setup_later")) } set { d.set(newValue, forKey: name("home_setup_later")) } }
    /// Calls ring in Beetle on this device: what the carbon chose here; nil as long as they chose nothing (`WhoRings`).
    var ringHere: Bool? {
        get { d.flag("ring_here") }
        set { if let newValue { d.set(newValue, forKey: "ring_here") } else { d.removeObject(forKey: "ring_here") } }
    }
    func string(_ key: String) -> String? { d.string(forKey: name(key)) }
    /// Something that was, once: said, shown or asked.
    func once(_ key: String) -> Bool { string(key) != nil }
    func did(_ key: String) { set("1", key) }
    func set(_ value: String?, _ key: String) { if let value { d.set(value, forKey: name(key)) } else { d.removeObject(forKey: name(key)) } }

    /// Chat keys only, newest first. Ranking is local to this device.
    var shareSends: [String] { d.stringArray(forKey: name("share_sends")) ?? [] }
    func sent(to key: String) {
        guard !key.isBlank else { return }
        d.set([key] + Array(shareSends.prefix(49)), forKey: name("share_sends"))
    }

    /// Signed out: what is that account's goes, and nothing else.
    func clearForSignOut() {
        for k in Self.own.map(name) { d.removeObject(forKey: k) }
    }
}
