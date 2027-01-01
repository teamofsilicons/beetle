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
    static let here = Here()
    static let phone = Phone()
    static let calls = Calls()
    /// Whether the app is on screen now.
    static var foreground = false
    /// Somebody can see what is on screen: a phone that is locked has no app in front.
    static var watched: Bool { foreground }
}

// What the iPhone and iPad do of their own with what Beetle says (App/Repo.swift).
extension Repo {
    func met(_ j: JSON) {}

    /// Events that only phones have something to do for.
    func own(_ ev: JSON) {
        switch ev.type {
        // Something changed in what silicons do on the carbon's computers.
        case "computer": Task { await Computers.shared.load() }
        // A silicon sent this phone something, or changed its places or rules.
        case "phone": Task { await Beetle.phone.sync() }
        default: break
        }
    }

    /// Messages that came while the feed was cut off: a push tells of them, or else this does.
    func missed(_ news: [RailItem]) { if !Beetle.phone.pushes { Task { for i in news { await Beetle.notifier.tell(i) } } } }

    /// One that came with nobody there to see it. With its chat open here: a push tells of it, or else this does.
    func unseen(_ item: RailItem) { if Beetle.foreground, showing(item.key), !Beetle.phone.pushes { Task { await Beetle.notifier.tell(item) } } }

    /// Which chats are muted, where what shows a notification can read it without the app
    /// (the notification extension): nothing is shown or sounded for those.
    func counted() { MutedChats.save(items.filter(\.muted).map(\.key) + hidden.map(\.key)) }

    func leaving() async {
        _ = try? await Beetle.api.delete("/api/phone/devices/\(Beetle.prefs.deviceId.enc)")
        Beetle.phone.forget()
    }

    func gone() {}
}

extension SessionStore {
    /// A development sign-in is kept like any other: the extensions read it too.
    func adopt(_ s: SignIn) { save(s) }
}
