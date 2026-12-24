import SwiftUI
import Observation

/// Calls through Silicon Ring.
@MainActor
@Observable
final class Calls {
    /// A call is going on (ringing out, joining or on).
    var busy: Bool { false }

    /// Once, as the app starts: CallKit, PushKit, and the feed's `ringing` events.
    func start() {}

    /// Calls the chat `key`.
    func place(key: String, title: String, who: Who, group: Bool) {}

    /// A call is ringing for the carbon (from the feed, or a push that was not a VoIP one).
    func ringIn(_ r: Ringing) {}

    /// The ringing stopped: answered elsewhere, declined, or the caller gave up.
    func gone(_ ringid: String) {}
}

/// The call on screen, over whatever page is open.
struct CallHost: ViewModifier {
    func body(content: Content) -> some View { content }
}
