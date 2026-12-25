import AppIntents
import AppKit

// Beetle in Shortcuts and Spotlight: open a chat, or ask a silicon something.

struct ChatEntity: AppEntity {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Chat")
    static let defaultQuery = ChatEntityQuery()

    var id: String
    var title: String
    var kind: String

    init(_ i: RailItem) { id = i.key; title = i.name; kind = i.kind }

    var displayRepresentation: DisplayRepresentation {
        let what: LocalizedStringResource = kind == "silicon" ? "Silicon" : kind == "group" ? "Group" : "Chat"
        return DisplayRepresentation(title: "\(title)", subtitle: what)
    }
}

struct ChatEntityQuery: EntityStringQuery {
    /// The list as the app has it; read once when a Shortcut runs before the app has.
    @MainActor private func all() async -> [RailItem] {
        if Beetle.repo.items.isEmpty, Beetle.repo.signedIn { await Beetle.repo.loadRail() }
        return Beetle.repo.items
    }
    func entities(for identifiers: [String]) async throws -> [ChatEntity] { let all = await all(); return identifiers.compactMap { id in all.first { $0.key == id }.map(ChatEntity.init) } }
    func entities(matching string: String) async throws -> [ChatEntity] { await all().filter { $0.name.localizedCaseInsensitiveContains(string) }.map(ChatEntity.init) }
    func suggestedEntities() async throws -> [ChatEntity] { await all().prefix(20).map(ChatEntity.init) }
}

struct OpenChatIntent: AppIntent {
    static let title: LocalizedStringResource = "Open Chat"
    static let description = IntentDescription("Opens a chat in Beetle.")
    static let openAppWhenRun = true
    @Parameter(title: "Chat") var chat: ChatEntity

    @MainActor func perform() async throws -> some IntentResult {
        Windows.main()
        Beetle.nav.openChat(chat.id)
        return .result()
    }
}

struct SendMessageIntent: AppIntent {
    static let title: LocalizedStringResource = "Send Message"
    static let description = IntentDescription("Sends a message to a silicon, a carbon or a group in Beetle.")
    @Parameter(title: "Message", inputOptions: String.IntentInputOptions(multiline: true)) var message: String
    @Parameter(title: "Chat") var chat: ChatEntity
    static var parameterSummary: some ParameterSummary { Summary("Send \(\.$message) to \(\.$chat)") }

    @MainActor func perform() async throws -> some IntentResult & ProvidesDialog {
        guard Beetle.repo.signedIn else { throw ShortcutProblem.signedOut }
        let words = message.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty else { throw ShortcutProblem.empty }
        ChatModel.of(chat.id).say(words)
        return .result(dialog: "Sent to \(chat.title).")
    }
}

enum ShortcutProblem: Error, CustomLocalizedStringResourceConvertible {
    case signedOut, empty
    var localizedStringResource: LocalizedStringResource { self == .signedOut ? "Sign in to Beetle first." : "There is nothing to send." }
}

struct BeetleShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: OpenChatIntent(), phrases: ["Open \(\.$chat) in \(.applicationName)", "Open a chat in \(.applicationName)"], shortTitle: "Open Chat", systemImageName: "bubble.left.and.bubble.right")
        AppShortcut(intent: SendMessageIntent(), phrases: ["Send a message with \(.applicationName)", "Ask \(.applicationName)"], shortTitle: "Send Message", systemImageName: "paperplane")
    }
}
