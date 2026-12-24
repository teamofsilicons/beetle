import SwiftUI

/// A silicon's chat in a sheet over whatever is open: from Siri, the Action button, Control Centre,
/// a widget, or text shared from another app.
@MainActor
enum Ask {
    /// The silicons that can answer.
    static func silicons() -> [RailItem] { Beetle.repo.items.filter { $0.isSilicon && !$0.unfinished } }
    static func open(text: String? = nil) {}
}

struct AskHost: ViewModifier {
    func body(content: Content) -> some View { content }
}

/// Silicons at work, followed from outside the app as a Live Activity.
@MainActor
enum Working {
    static func start() {}
    /// The carbon wrote to a silicon and waits for its answer.
    static func expect(key: String, title: String, who: Who) {}
    static func answered(key: String) {}
    static func onBackground() {}
    static func onForeground() {}
}

/// What the widgets, the share sheet and Siri know of the app: the newest chats, usage, the
/// silicons' own widgets. Written to the app group as it changes.
@MainActor
enum Bridge {
    static func start() {}
    static func save() {}
    static func clear() {}
    /// The silicons' widgets on this phone's home screen, by key (`<handle>/<id>`).
    static func placed() async -> [String] { [] }
}

/// Settings' "Everywhere" part: Siri and the Action button, Control Centre, the widgets, the share sheet.
struct EverywhereSection: View {
    var body: some View { EmptyView() }
}
