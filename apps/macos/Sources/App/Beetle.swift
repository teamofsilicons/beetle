import SwiftUI

/// The app's parts, made once per process.
@MainActor
enum Beetle {
    static let store = SessionStore.shared
    static let prefs = Prefs.shared
    static let drafts = Drafts.shared
    static let api = Api.shared
    static let repo = Repo()
    static let nav = Nav()
    static let notifier = Notifier()
    /// Whether somebody is at this Mac, and whether it is the place that makes the sound.
    static let desk = AtDesk()
    static let here = Here(desk: { desk.now() }, mayNotify: { await notifier.speaks() }) { word in
        do { try await api.post("/api/feed/\(repo.tab)/here", word.json); return true } catch { return (error as? ApiError)?.status == 404 }
    }
    static let inbox = Inbox()
    static let mac = ThisMac()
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
        case "hello": Beetle.inbox.look()
        // A silicon asked for a part of this Mac, or something it may do here changed.
        case "phone": Beetle.mac.nudged(); Beetle.inbox.look()
        default: break
        }
        Beetle.notifier.heard(ev)
    }

    /// Messages that came while the feed was cut off.
    func missed(_ news: [RailItem]) { news.forEach { Beetle.notifier.tell(of: $0) } }

    /// (The notifier hears every event by itself.)
    func unseen(_ item: RailItem) {}

    /// The Dock's count follows.
    func counted() { Beetle.notifier.badge() }

    func leaving() async { await Beetle.mac.leave() }

    func gone() { Beetle.inbox.forget() }
}

extension SessionStore {
    /// A development sign-in is for this run only: the real one stays in the Keychain.
    func adopt(_ s: SignIn) { hold(s) }
}
