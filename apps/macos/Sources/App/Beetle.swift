import SwiftUI

/// The app's parts, made once per process. What an account has of its own (its chats, the pages it has open, what its silicons may
/// do on this Mac) is there once for each (`Each`): `repo`, `nav`, `mac` and `inbox` are those of the account in use.
@MainActor
enum Beetle {
    static let store = SessionStore.shared
    static let prefs = Prefs.shared
    static var drafts: Drafts { .shared }
    static var api: Api { .shared }
    static let repos = Each { Repo() }
    static var repo: Repo { repos.now }
    static let navs = Each { Nav() }
    static var nav: Nav { navs.now }
    static let notifier = Notifier()
    /// Whether somebody is at this Mac, and whether it is the place that makes the sound.
    static let desk = AtDesk()
    static let here = Here(desk: { desk.now() }, mayNotify: { await notifier.speaks() }) { word in
        do { try await api.post("/api/feed/\(Repo.tab)/here", word.json); return true } catch { return (error as? ApiError)?.status == 404 }
    }
    static let inboxes = Each { Inbox() }
    static var inbox: Inbox { inboxes.now }
    static let macs = Each { ThisMac() }
    static var mac: ThisMac { macs.now }
    static let widgets = MacWidgets()
    static let calls = Calls()
    static let updates = Updates()
    /// Whether the app is in front, with its window to be seen.
    static var foreground = false
    /// Somebody can see what is on screen: in front, unlocked, with the screen on.
    static var watched: Bool { foreground && desk.now().open }
}

// What the Mac does of its own with what Beetle says (App/Repo.swift).
extension Repo {
    /// Beetle's answer to who this is names the newest version for a Mac.
    func met(_ j: JSON) { if let newer = j["download"].so("macosUpdate") { Beetle.updates.told(of: newer) } }

    /// Events that only the Mac has something to do for.
    func own(_ ev: JSON) {
        switch ev.type {
        case "hello": AppHooks.signed { Beetle.inboxes.of($0).look() }
        // A silicon asked for a part of this Mac, or something it may do here changed.
        case "phone": Beetle.macs.of(owner).nudged(); Beetle.inboxes.of(owner).look()
        default: break
        }
        Beetle.notifier.heard(ev, of: self)
    }

    /// Messages that came while the feed was cut off.
    func missed(_ news: [RailItem]) { news.forEach { Beetle.notifier.tell(of: $0, in: self) } }

    /// (The notifier hears every event by itself.)
    func unseen(_ item: RailItem) {}

    /// The Dock's count follows.
    func counted() { if shows { Beetle.notifier.badge() } }
}

#if DEBUG
extension SessionStore {
    /// A development sign-in is for this run only: the real ones stay in the Keychain.
    func adopt(_ s: SignIn) { hold(s) }
}
#endif
