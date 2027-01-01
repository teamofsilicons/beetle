import AppKit

// What a bubble's words name of the rest of the app, for the tests that look at words alone.

final class ChatTextView: NSTextView {}

@MainActor
final class ChatPage {
    static var current: ChatPage?
    let focus = Focus()
    final class Focus { func focus() {} }
}

enum Open { static func link(_ url: URL) {} }
enum Board { static func copy(_ s: String) {} }
enum Feel { static func tap() {} }
