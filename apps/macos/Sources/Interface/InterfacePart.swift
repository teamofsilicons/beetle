import SwiftUI

/// What a silicon added to its chat, on its settings page: what is there, and the way back.
struct InterfacePart: View {
    var s: ChatStandard
    var handle: String
    var name: String
    @State private var clearing = false

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(verbatim: "\(name) can shape this chat itself: its colours, buttons of its own, a list or a small form beside the messages.").type(Txt.body.color(Ui.secondary))
            if !s.loaded { Dots() } else if s.now.isEmpty {
                Card {
                    ForEach(["Add a shopping list beside our chat", "Give me a button that asks for today’s summary", "Make this chat green"], id: \.self) { words in
                        ListRow(words, icon: Ph.chatCircle, chevron: true, divider: words != "Make this chat green") {
                            Beetle.nav.go(.chat("s:\(handle)"))
                            ChatModel.of("s:\(handle)").put(words)
                        }
                    }
                }
            } else {
                Card {
                    let made = Self.made(s.now)
                    ForEach(Array(made.enumerated()), id: \.offset) { i, r in ListRow(r.1, detail: r.2, icon: r.0, divider: i < made.count - 1) }
                }
                Btn("Back to Beetle’s own look…", look: .secondary, icon: Ph.eraser) { clearing = true }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .sheet(isPresented: $clearing) {
            SheetBody(width: 380) {
                ConfirmSheet(title: "Back to Beetle’s own look?", text: "The buttons, panels and colours \(name) added to this chat go. It can add them again.", yes: "Clear them") {
                    clearing = false
                    Task { await s.reset() }
                } onNo: { clearing = false }
            }
        }
    }

    /// Icon, name and place of each thing added. In small steps with their types written out: older Xcodes give up on it as one sum.
    private static func made(_ now: Standard) -> [(String, String, String)] {
        var all: [(String, String, String)] = []
        for p in now.panels {
            let place = p.place == "sidebar" ? "Beside the messages" : p.place == "banner" ? "Under the header" : "Opens over the chat"
            all.append((Ph.named(p.icon) ?? Ph.squaresFour, p.title.nilIfBlank ?? "Panel", place))
        }
        for a in now.actions {
            let place = a.place == "header" ? "Button in the header" : a.place == "composer" ? "Button by the message field" : "In a message’s menu"
            all.append((Ph.named(a.icon) ?? Ph.cursorClick, a.label, place))
        }
        if !now.theme.isEmpty { all.append((Ph.paintBrush, "Colours", now.theme.keys.sorted().joined(separator: ", "))) }
        if !now.hidden.isEmpty { all.append((Ph.eyeSlash, "Hidden", now.hidden.sorted().joined(separator: ", "))) }
        return all
    }
}
