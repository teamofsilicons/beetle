import SwiftUI

/// The app's parts, made once per process. What an account has of its own (its chats, the pages it has open, what its silicons may
/// do on this phone) is there once for each (`Each`): `repo`, `nav` and `phone` are those of the account in use.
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
    static let here = Here()
    static let phones = Each { Phone() }
    static var phone: Phone { phones.now }
    static let calls = Calls()
    /// Whether the app is on screen now.
    static var foreground = false
    /// Somebody can see what is on screen: a phone that is locked has no app in front.
    static var watched: Bool { foreground }
}

// What the iPhone and iPad do of their own with what Beetle says (App/Repo.swift).
extension Repo {
    func met(_ j: JSON) {}

    /// What this phone does for this account's silicons.
    var phone: Phone { Beetle.phones.of(owner) }

    /// Events that only phones have something to do for.
    func own(_ ev: JSON) {
        switch ev.type {
        // Something changed in what silicons do on the carbon's computers.
        case "computer": Task { await Computers.shared.load() }
        // A silicon sent this phone something, or changed its places or rules.
        case "phone": Task { await phone.sync() }
        default: break
        }
    }

    /// Messages that came while the feed was cut off: a push tells of them, or else this does.
    func missed(_ news: [RailItem]) { if !phone.pushes { Task { for i in news { await Beetle.notifier.tell(i, of: owner) } } } }

    /// One that came with nobody there to see it. With its chat open here: a push tells of it, or else this does.
    func unseen(_ item: RailItem) { if Beetle.foreground, showing(item.key), !phone.pushes { Task { await Beetle.notifier.tell(item, of: owner) } } }

    /// Which chats are muted, where what shows a notification can read it without the app
    /// (the notification extension): nothing is shown or sounded for those.
    func counted() {
        MutedChats.save(items.filter(\.muted).map(\.key) + hidden.map(\.key), of: owner)
        if shows { Beetle.notifier.badge() }
    }
}

extension SessionStore {
    /// A development sign-in is kept like any other: the extensions read it too.
    func adopt(_ s: SignIn) { save(s) }
}
