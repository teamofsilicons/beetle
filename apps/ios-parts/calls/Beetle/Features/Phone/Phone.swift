import SwiftUI
import Observation

/// The phone tools a carbon's silicons use: notifications, questions, photo requests, alarms and
/// timers, places, Bluetooth and Wi-Fi rules, "where are you?", widgets; and who may use what.
@MainActor
@Observable
final class Phone {
    private(set) var state = PhoneState()
    /// The system's own steps for the parts of the phone (permissions and the like).
    let setup = PhoneSetup()

    /// Tells Beetle about this phone (what it can do, its push tokens) and reads what waits for it.
    /// Not more than once in a while unless `force`.
    func checkIn(force: Bool = false) {}
    /// Reads the phone's state and inbox from Beetle and acts on what is new.
    func sync() async {}
    /// As the app starts: what was known last time, and the fences and alarms that depend on it.
    func restore() {}
    /// Signed out: nothing of the carbon's stays on the phone.
    func forget() {}
    /// A link or a notification opened a silicon's request (`allow`: its Allow button was tapped).
    func opened(request id: String, allow: Bool) {}
}

@MainActor
@Observable
final class PhoneSetup {
    /// Walks the system's steps that `caps` (notify, location, bluetooth, wifi…) still need on this phone.
    func run(_ caps: [String]) {}
}

struct PhoneToolsScreen: View { var body: some View { Empty(Ph.deviceMobile, "Phone tools").navigationTitle("Phone tools") } }

/// Over whatever page is open: what a silicon asks to use, and the system's steps after Allow.
struct PhoneHost: ViewModifier {
    func body(content: Content) -> some View { content }
}
