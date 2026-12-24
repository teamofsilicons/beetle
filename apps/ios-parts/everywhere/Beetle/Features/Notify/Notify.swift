import SwiftUI
import UserNotifications

/// Notifications: messages (dressed by the notification extension), replies from them, what the
/// phone tools show, and the app's badge.
@MainActor
final class Notifier: NSObject {
    /// Once, as the app starts: the categories, and this as the notification centre's delegate.
    func start() {}
    func foreground() {}
    func background() {}
    func clearAll() {}
    /// The notifications of one chat go away (it was opened or read).
    func clearChat(_ key: String?) {}
    /// Siri or a notification handed the app something to continue (a message intent).
    func continued(_ activity: NSUserActivity) {}
    /// Whether the carbon lets Beetle show notifications.
    func allowed() async -> Bool { false }
    /// Asks the carbon to allow notifications (the system's own question, once). True when allowed.
    @discardableResult
    func ask() async -> Bool { false }
    /// The carbon sent a message in this chat: told to the system, so the chat is offered in the
    /// share sheet and by Siri.
    func sent(key: String, title: String, who: Who, group: Bool) {}
}

/// Push: APNs' token for this install, told to Beetle with the phone's registration.
@MainActor
enum Push {
    static func start() {}
    /// Asks APNs for a token again (after signing in, or once notifications are allowed).
    static func refresh() {}
    nonisolated static func took(_ token: Data) {}
    nonisolated static func failed(_ error: Error) {}
    /// A push woke the app in the background.
    nonisolated static func arrived(_ info: [AnyHashable: Any]) async -> UIBackgroundFetchResult { .noData }
    static func forget() {}
}
