import SwiftUI

/// One chat. `sheet` when it is shown over something else (Ask), not as a page of the app.
struct ChatScreen: View {
    var key: String
    var sheet = false
    /// Words to put in the composer as it opens (Ask, with what was selected or said).
    var prefill: String? = nil

    var body: some View {
        Empty(Ph.chatCircle, Beetle.repo.item(key)?.name ?? "Chat", "Coming up.")
            .navigationBarTitleDisplayMode(.inline)
    }
}

/// Messages written with no connection wait on the phone and go by themselves once it is online
/// again. Each keeps its nonce, so one that went after all arrives only once.
@MainActor
enum Outbox {
    static func start() {}
    /// Sends what waits as soon as there is a connection (now, if there is one).
    static func later() {}
    /// Sends `text` to the chat `key` from outside its page (a notification's reply, Siri, a widget):
    /// through the outbox like any other message, so it waits if the phone is offline. True once
    /// Beetle has it.
    @discardableResult
    static func send(key: String, text: String, replyTo: String? = nil) async -> Bool { false }
}
