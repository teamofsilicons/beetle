import AppIntents
import SwiftUI

// What Siri, Spotlight, Shortcuts and the Action button can do with Beetle. (The intents the widgets
// and controls share are in Shared/Everywhere/EverywhereIntents.swift.)

/// "Ask Scout in Beetle": the silicon's chat in a sheet over whatever is open. With a question
/// (Shortcuts, or Siri asked for it) it is sent, and the answer comes in as it is written.
struct AskSiliconIntent: AppIntent {
    static let title: LocalizedStringResource = "Ask a silicon"
    static let description = IntentDescription("Opens one of your silicons over whatever is on screen. With a question, it is sent and answered there.", categoryName: "Ask")
    static let openAppWhenRun = true          // before iOS 26; from 26 on, supportedModes says the same
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground }

    @Parameter(title: "Silicon", description: "Who to ask. Without one, the silicon that answers Ask in Beetle’s settings.")
    var silicon: BeetleSiliconEntity?

    @Parameter(title: "Question", inputOptions: String.IntentInputOptions(multiline: true))
    var text: String?

    static var parameterSummary: some ParameterSummary { Summary("Ask \(\.$silicon) \(\.$text)") }

    init() {}
    init(silicon: BeetleSiliconEntity?, text: String? = nil) { self.silicon = silicon; self.text = text }

    @MainActor
    func perform() async throws -> some IntentResult {
        Ask.summon(key: silicon?.id, text: text, send: true)
        return .result()
    }
}

/// "Talk to Beetle": the same sheet, listening.
struct AskByVoiceIntent: AppIntent {
    static let title: LocalizedStringResource = "Ask a silicon by voice"
    static let description = IntentDescription("Opens your silicon listening: say it, and it answers.", categoryName: "Ask")
    static let openAppWhenRun = true          // before iOS 26; from 26 on, supportedModes says the same
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground }

    @MainActor
    func perform() async throws -> some IntentResult {
        Ask.summon(voice: true)
        return .result()
    }
}

/// "Open my chat with Maya in Beetle".
struct OpenChatIntent: AppIntent {
    static let title: LocalizedStringResource = "Open chat"
    static let description = IntentDescription("Opens a chat in Beetle.", categoryName: "Chats")
    static let openAppWhenRun = true          // before iOS 26; from 26 on, supportedModes says the same
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground }

    @Parameter(title: "Chat")
    var chat: BeetleChatEntity

    static var parameterSummary: some ParameterSummary { Summary("Open \(\.$chat)") }

    init() {}
    init(chat: BeetleChatEntity) { self.chat = chat }

    @MainActor
    func perform() async throws -> some IntentResult {
        Ask.close()
        Links.open(NamedChat(chat.id).url)
        return .result()
    }
}

/// The phrases Siri knows without any setting up, and what Spotlight and the Shortcuts app show for Beetle.
struct BeetleShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: AskSiliconIntent(),
            phrases: [
                "Ask \(\.$silicon) in \(.applicationName)",
                "Ask \(\.$silicon) with \(.applicationName)",
                "Ask \(.applicationName)",
                "Ask my silicon in \(.applicationName)",
            ],
            shortTitle: "Ask",
            systemImageName: "ladybug.fill"
        )
        AppShortcut(
            intent: AskByVoiceIntent(),
            phrases: ["Talk to \(.applicationName)", "Talk to my silicon in \(.applicationName)"],
            shortTitle: "Ask by voice",
            systemImageName: "mic.fill"
        )
        AppShortcut(
            intent: OpenChatIntent(),
            phrases: ["Open \(\.$chat) in \(.applicationName)", "Open my chat with \(\.$chat) in \(.applicationName)"],
            shortTitle: "Open chat",
            systemImageName: "bubble.left.and.bubble.right.fill"
        )
    }

    static let shortcutTileColor: ShortcutTileColor = .blue
}
