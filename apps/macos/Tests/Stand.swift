import AppKit
import SwiftUI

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

// And what Beetle's buttons, sheets and the foot of its chat list do.

enum ChatTheme { static func on(_ c: Color) -> Color { .white } }
enum SiliconWords { static let kinds: [String: String] = [:] }
extension EnvironmentValues { var inSettings: Bool { false } }
extension View { func bringsPointed(_ to: ScrollViewProxy) -> some View { self } }
