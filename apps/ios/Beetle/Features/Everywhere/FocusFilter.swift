import AppIntents

/// In iOS's own Focus settings: which chats still notify while that Focus is on. Messages from the
/// others arrive all the same and wait in the list; nothing is said to who wrote.
struct BeetleFocusFilter: SetFocusFilterIntent {
    static let title: LocalizedStringResource = "Choose who can reach you"
    static let description: IntentDescription? = IntentDescription("Only the chats you pick notify you while this Focus is on.")

    @Parameter(title: "Chats", description: "With none picked, every chat does.")
    var chats: [BeetleChatEntity]?

    var displayRepresentation: DisplayRepresentation {
        let names = (chats ?? []).map(\.title)
        return DisplayRepresentation(title: names.isEmpty ? "Every chat" : "\(names.joined(separator: ", "))", subtitle: "Can notify you")
    }

    var appContext: FocusFilterAppContext { FocusFilterAppContext(notificationFilterPredicate: Self.predicate((chats ?? []).map(\.id))) }

    /// Against a notification's `filterCriteria`, which is its chat's key (NotifyKit.message).
    static func predicate(_ keys: [String]) -> NSPredicate { keys.isEmpty ? NSPredicate(value: true) : NSPredicate(format: "SELF IN %@", keys) }

    func perform() async throws -> some IntentResult { .result() }
}
