import SwiftUI

/// What the plus beside the box opens: what can be added to a message, each with its icon and a few words, and the
/// model its silicon answers with. The arrow keys go through it, Return takes one.
struct ChatPlusPanel: View {
    var page: ChatPage
    /// Closes it; what was picked comes after.
    var close: (@escaping () -> Void) -> Void
    @State private var at: ChatAdd?
    @FocusState private var focused: Bool

    private var m: ChatModel { page.model }

    var body: some View {
        let all = ChatAdd.offered(in: m, without: [.photos, .video, .drawing])
        VStack(alignment: .leading, spacing: 0) {
            ForEach(all) { what in
                Button { take(what) } label: {
                    HStack(spacing: 11) {
                        ChatAddIcon(what: what, side: 32)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(verbatim: what.words.name).type(Txt.label)
                            Text(verbatim: what.words.about).type(Txt.tiny)
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 7).frame(height: 44)
                    .background(at == what ? Ui.hover : .clear, in: Shapes.control)
                    .contentShape(Rectangle())
                }
                .buttonStyle(PlainPress())
                .onHover { if $0 { at = what } else if at == what { at = nil } }
                .accessibilityHint(what.words.about)
            }
            let ms = m.models()
            if m.silicon && !m.guest && ms.names.count > 1 && !m.standard.hides("model") {
                Ui.border.frame(height: 1).padding(.horizontal, 7).padding(.vertical, 5)
                Menu {
                    ForEach(ms.names, id: \.self) { n in
                        Toggle(isOn: Binding(get: { n == (m.model ?? ms.def) }, set: { _ in m.model = n })) { Text(verbatim: n == ms.def ? "\(n) (default)" : n) }
                    }
                } label: {
                    HStack(spacing: 11) {
                        PhIcon(Ph.brain, size: 18, tint: Ui.secondary).frame(width: 32, height: 32).background(Ui.muted, in: Squircle(9.6))
                        VStack(alignment: .leading, spacing: 0) {
                            Text("Model").type(Txt.label)
                            Text(verbatim: m.model ?? ms.def ?? "default").type(Txt.tiny).lineLimit(1)
                        }
                        Spacer(minLength: 0)
                        PhIcon(Ph.caretRight, size: 13, tint: Ui.textMuted)
                    }
                    .padding(.horizontal, 7).frame(height: 44).contentShape(Rectangle())
                }
                .menuStyle(.button).buttonStyle(RowPress(radius: Ui.rControl)).menuIndicator(.hidden)
            }
        }
        .padding(7)
        .popoverSize(width: 258)
        .focusable().focused($focused).focusEffectDisabled()
        .onAppear { focused = true }
        .onKeyPress(.downArrow) { move(1, all) }
        .onKeyPress(.upArrow) { move(-1, all) }
        .onKeyPress(.return) { at.map { take($0); return .handled } ?? .ignored }
        .accessibilityElement(children: .contain).accessibilityLabel("Add to your message")
    }

    private func move(_ by: Int, _ all: [ChatAdd]) -> KeyPress.Result {
        if all.isEmpty { return .ignored }
        at = all[at.flatMap { all.firstIndex(of: $0) }.map { ($0 + by + all.count) % all.count } ?? (by > 0 ? 0 : all.count - 1)]
        return .handled
    }

    private func take(_ what: ChatAdd) {
        close { [page] in
            switch what {
            case .photos, .files, .video, .drawing: page.files()
            case .camera: page.sheet = .camera
            case .briefcase: page.briefcase()
            case .document, .sheet: ChatAdd.make(what, in: page.model) { OpenWindow.show(.link($0)) }
            case .gif: page.add(.gif)
            case .sticker: page.add(.sticker)
            case .voice: page.record()
            }
        }
    }
}
