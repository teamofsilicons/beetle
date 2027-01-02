import SwiftUI

/// What ":smi" finds, right above the box: one row of emoji, as many as fit, the rest by scrolling sideways.
/// Without names: that of the one Return or Tab takes is written small under it, where there are keys to take it
/// with. It lies over the messages and moves nothing.
struct ChatEmojiStrip: View {
    var m: ChatModel
    #if os(macOS)
    /// Where the pointer was last seen: one that only rests where the strip opens marks nothing.
    @State private var pointer = NSEvent.mouseLocation
    private static let side: CGFloat = 36, size: CGFloat = 22
    private var keys: Bool { true }
    #else
    private static let side: CGFloat = 46, size: CGFloat = 29
    private var keys: Bool { m.keyed }
    #endif

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ScrollViewReader { proxy in
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 2) { ForEach(m.suggestions) { key($0) } }.padding(4)
                }
                .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
                .onChange(of: m.suggestionAt) { _, s in if let s { proxy.scrollTo(s.id) } }
                .onChange(of: m.suggestions) { if let s = m.suggestionAt { proxy.scrollTo(s.id) } }
            }
            if keys {
                Text(verbatim: m.suggestionAt?.title ?? "").type(Txt.mono.size(11).color(Ui.textMuted)).lineLimit(1)
                    .padding(.horizontal, 12).padding(.bottom, 5).frame(height: 18, alignment: .top)
                    .accessibilityHidden(true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .clipShape(Shapes.container)
        // (On the whole strip, the marked emoji would cast one of its own on those beside it.)
        .background { Shapes.container.fill(Ui.raised).shadow(color: .black.opacity(0.12), radius: 14, y: 4) }
        .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Emoji")
    }

    private func key(_ s: ChatSuggestion) -> some View {
        let lit = keys && m.suggestionAt == s
        return Button { m.pick(s) } label: {
            Group {
                if let image = s.image {
                    RemoteImage(image, pixels: 96, fit: true) { Color.clear }.frame(width: Self.size + 2, height: Self.size + 2)
                } else {
                    Text(verbatim: s.id).font(.system(size: Self.size)).fixedSize()
                }
            }
            .frame(width: Self.side, height: Self.side)
            .background(lit ? Ui.accentSubtle : .clear, in: Shapes.control)
            .contentShape(Rectangle())
        }
        .buttonStyle(PlainPress())
        #if os(macOS)
        .help(s.title)
        .onContinuousHover {
            guard case .active = $0, NSEvent.mouseLocation != pointer else { return }
            pointer = NSEvent.mouseLocation
            m.mark(s)
        }
        #else
        .hoverEffect(.highlight)
        #endif
        .id(s.id)
        .accessibilityLabel(s.title.trimmingCharacters(in: [":"]).replacingOccurrences(of: "_", with: " "))
        .accessibilityAddTraits(lit ? .isSelected : [])
    }
}
