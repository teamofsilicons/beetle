import Foundation
import UIKit

// What the iPhone and iPad decide for themselves of Shared/Core/Session.swift.

extension Config {
    static let group = "group.com.teamofsilicons.beetle"
    static var defaults: UserDefaults { UserDefaults(suiteName: group) ?? .standard }
    /// Where `Prefs` are: the place the app's widgets and extensions read too.
    static var kept: UserDefaults { defaults }
    typealias Kept = UserDefaults
    /// The app's own files, which iOS never clears: the folder it shares with its extensions.
    static var support: URL {
        let fm = FileManager.default
        return fm.containerURL(forSecurityApplicationGroupIdentifier: group) ?? fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    }
    /// Only this app's, for what it keeps open: iOS ends an app that falls asleep holding a database in the shared folder.
    static var own: URL { FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0] }
    /// Pictures from the network, which the app's widgets and notifications show too.
    static var pictures: URL {
        (FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) ?? FileManager.default.temporaryDirectory).appendingPathComponent("Library/Caches/pictures", isDirectory: true)
    }
    static var caches: URL { FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory }
    /// How a file with what somebody wrote is written: closed until the phone was unlocked once.
    static let writing: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
}

/// How the Keychain holds the sign-in: in the group the app shares with its extensions (the first of
/// `keychain-access-groups`, which is where an item goes when it names none). Changing any of it signs everybody out.
enum Vault {
    static let account = "sign-in"
    static let label: String? = nil
    static let more: [String: Any] = [:]
    static func close(_ d: Data) -> Data? { d }
    static func open(_ d: Data) -> Data? { d }
    /// iOS asks nobody for these.
    static func quietly<T>(_ work: () -> T) -> T { work() }
}

extension UserDefaults {
    /// nil when it was never set.
    func flag(_ key: String) -> Bool? { object(forKey: key) == nil ? nil : bool(forKey: key) }
}

extension Prefs {
    /// What of the phone's is read from Beetle, by the app and by what fills in its notifications: always as
    /// this device, since what a silicon sends to one device is left out for who doesn't say which it is.
    var phonePath: String { "/api/phone?device=\(deviceId.enc)" }
    var inboxPath: String { inboxPath(after: inboxSeq) }
    func inboxPath(after seq: Int) -> String { "/api/phone/inbox?after=\(seq)&device=\(deviceId.enc)" }

    /// A yes to the call notice as it was before silicons could see video, by whoever used this phone. It counts only
    /// where a call can't be asked about (Calls.beginAnswer), and never says that a silicon may see.
    var recordingConsent: Bool { get { d.bool(forKey: "recording_consent") } set { d.set(newValue, forKey: "recording_consent") } }
    /// The wording of the call notice now (CallNotice). Another number asks everybody again.
    /// Whether `who` said yes to that wording on this phone: each account for itself, also after signing out and in again.
    func agreedToCalls(_ who: Owner?) -> Bool { noticeKey(who).map { d.integer(forKey: $0) == CallNotice.version } ?? false }
    /// They said yes to an older one: what is new is said first.
    func agreedToOlderNotice(_ who: Owner?) -> Bool { recordingConsent || noticeKey(who).map { (1..<CallNotice.version).contains(d.integer(forKey: $0)) } ?? false }
    func agreeToCalls(_ who: Owner?, _ yes: Bool = true) {
        guard let k = noticeKey(who) else { return }
        if yes { d.set(CallNotice.version, forKey: k) } else { d.removeObject(forKey: k) }
    }
    private func noticeKey(_ who: Owner?) -> String? { who.flatMap { $0.accountId.isBlank ? nil : "call_notice:\($0.base)|\($0.accountId)" } }
    /// APNs' token for this install (hex), and PushKit's for calls.
    var pushToken: String? { get { d.string(forKey: "push_token") } set { d.set(newValue, forKey: "push_token") } }
    var voipToken: String? { get { d.string(forKey: "voip_token") } set { d.set(newValue, forKey: "voip_token") } }
    var phoneState: String? { get { d.string(forKey: name("phone_state")) } set { d.set(newValue, forKey: name("phone_state")) } }
    var inboxSeq: Int { get { d.integer(forKey: name("inbox_seq")) } set { d.set(newValue, forKey: name("inbox_seq")) } }
    /// Unread counts per chat at the last look in the background, to tell what is new.
    var lastUnread: String? { get { d.string(forKey: name("last_unread")) } set { d.set(newValue, forKey: name("last_unread")) } }
    /// The silicon that answers "Ask" (Siri, the Action button, Control Centre, the widget): its chat key and name.
    var askKey: String? { get { d.string(forKey: name("ask_key")) } set { d.set(newValue, forKey: name("ask_key")) } }
    var askName: String? { get { d.string(forKey: name("ask_name")) } set { d.set(newValue, forKey: name("ask_name")) } }
    /// What the widgets show, as Beetle last read it (they draw from this first, then the network).
    var widgetUsage: String? { get { d.string(forKey: name("widget_usage")) } set { d.set(newValue, forKey: name("widget_usage")) } }
    var widgetChats: String? { get { d.string(forKey: name("widget_chats")) } set { d.set(newValue, forKey: name("widget_chats")) } }
    var widgetSilicon: String? { get { d.string(forKey: name("widget_silicon")) } set { d.set(newValue, forKey: name("widget_silicon")) } }
}

/// What kind of device this is, for the words that name it ("this phone", "this iPad").
enum Device {
    /// How Beetle is told what is asking.
    static var agent: String {
        let os = ProcessInfo.processInfo.operatingSystemVersion
        return "BeetleiOS/\(Config.version) (iOS \(os.majorVersion).\(os.minorVersion); \(model))"
    }
    private static var model: String {
        var info = utsname()
        uname(&info)
        return withUnsafePointer(to: &info.machine) { $0.withMemoryRebound(to: CChar.self, capacity: 1) { String(cString: $0) } }
    }

    static let isPad = UIDevice.current.userInterfaceIdiom == .pad
    /// "iPhone" or "iPad".
    static var kind: String { isPad ? "iPad" : "iPhone" }
    /// A window is wide enough from the start for something beside the messages.
    static let roomy = false
    /// What begins a name this app gives to something it sends, so it is known where it came from.
    static let tag = "ios-"
    /// What the system's own settings are called.
    static let settings = "Settings"
    /// As it reads in a sentence: "phone" or "iPad" ("this phone", "on your iPad").
    static var noun: String { isPad ? "iPad" : "phone" }
    /// "This phone" or "This iPad", to head a list.
    static var this: String { "This \(noun)" }
}

/// What the phone keeps for one account: under the plain names for the first of them, and for every other under its own (`Prefs.own`).
struct OwnDefaults {
    let prefs: Prefs
    private var d: UserDefaults { Config.defaults }
    func string(forKey k: String) -> String? { d.string(forKey: prefs.name(k)) }
    func stringArray(forKey k: String) -> [String]? { d.stringArray(forKey: prefs.name(k)) }
    func dictionary(forKey k: String) -> [String: Any]? { d.dictionary(forKey: prefs.name(k)) }
    func object(forKey k: String) -> Any? { d.object(forKey: prefs.name(k)) }
    func bool(forKey k: String) -> Bool { d.bool(forKey: prefs.name(k)) }
    func set(_ v: Any?, forKey k: String) { d.set(v, forKey: prefs.name(k)) }
    func removeObject(forKey k: String) { d.removeObject(forKey: prefs.name(k)) }
}

/// A chat as it is named where iOS keeps the name for Beetle: a notification's group, a suggestion of the share sheet, a Shortcut, a
/// search result. The same chat can be in two accounts, so its account goes with it. The first account's are named as they always were.
struct NamedChat: Hashable, Sendable {
    var key: String
    /// nil where it isn't said: the first account's, or the one in use when that one is gone.
    var owner: Owner?

    init(_ key: String, of who: Owner?) { self.key = key; owner = who }

    init(_ name: String) {
        guard name.hasPrefix("@"), let cut = name.firstIndex(of: "|") else {
            let d = Config.defaults.string(forKey: "first_account")
            self.init(name, of: SessionStore.shared.all.first { "\($0.base)|\($0.accountId)" == d }?.owner)
            return
        }
        let id = String(name[name.index(after: name.startIndex)..<cut])
        self.init(String(name[name.index(after: cut)...]), of: SessionStore.shared.named(id) ?? Owner(base: Config.baseURL, accountId: id))
    }

    var name: String { owner.map { Prefs.plain($0) ? key : "@\($0.accountId)|\(key)" } ?? key }

    /// What opens it in the app.
    var url: URL { URL(string: "beetle://chat/\(key.enc)" + (owner.map { "?as=\($0.accountId.enc)" } ?? ""))! }
}

extension AccountHere {
    /// The accounts as the app last knew them, for what runs without it (the widgets, the share sheet, a notification).
    static func kept() -> [AccountHere] {
        let signed = Set(SessionStore.shared.all.map(\.owner))
        return (Config.defaults.string(forKey: "accounts_cache").flatMap(JSON.parse)?.array ?? []).map { AccountHere($0, base: $0.so("base") ?? Config.baseURL) }.filter { signed.contains($0.owner) }
    }

    /// The name of an account's place, where there are several and it has to be said.
    static func says(_ who: Owner?) -> String? {
        guard SessionStore.shared.all.count > 1 else { return nil }
        return kept().first { $0.owner == who }?.place.nilIfBlank
    }

    /// What waits unread in the other accounts, one that is muted not among them.
    static func elsewhere(but who: Owner?) -> Int { kept().reduce(0) { $0 + ($1.owner == who || $1.muted || $1.state != .ok ? 0 : $1.unread) } }
}

/// Which chats the carbon muted, kept where whatever shows a notification can read it without the
/// app (the notification extension): nothing is shown or sounded for those. Each account has its own.
enum MutedChats {
    private static var name: String { Prefs.shared.name("muted_chats") }

    static func save(_ keys: [String], of who: Owner?) {
        let d = Config.defaults, name = Prefs(of: who).name("muted_chats")
        if keys.isEmpty { d.removeObject(forKey: name) } else if d.stringArray(forKey: name) != keys { d.set(keys, forKey: name) }
    }

    /// For the account something is done for, or the one in use.
    static func has(_ key: String) -> Bool { Config.defaults.stringArray(forKey: name)?.contains(key) == true }
}
