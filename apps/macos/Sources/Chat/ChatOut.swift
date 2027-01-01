import AppKit

// What leaves the chat for the rest of the Mac.

/// What is copied out of Beetle.
@MainActor
enum Board {
    static func copy(_ text: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
    }
}

extension ChatText {
    /// Opens an address in the browser.
    static func browser(_ url: URL) { NSWorkspace.shared.open(url) }
}
