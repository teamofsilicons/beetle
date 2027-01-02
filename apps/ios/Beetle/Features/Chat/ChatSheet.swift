import SwiftUI

/// What can open over a chat, one at a time.
enum ChatSheet: Identifiable, Hashable {
    /// A panel a silicon added, by its id.
    case panel(String)
    case gifs(String)
    case stickers
    /// A new sticker, or a pack's page.
    case sticker(StickerAsk)
    /// "Start fresh?"
    case fresh
    case emoji
    case models
    case forward([String])
    case info(Entry)
    case inspect(Entry)
    /// Every emoji, to give one to a message.
    case react(Entry)
    /// Who gave a message what (by the message's id: the list is read fresh).
    case reactions(String)
    /// What an edited message said before.
    case edits(Entry)
    /// A message too far back to scroll to.
    case found(Entry)
    /// A call of this chat, opened.
    case call(ChatCall)
    case share
    case notify

    var id: String {
        switch self {
        case .panel(let id): return "panel-\(id)"
        case .gifs: return "gifs"
        case .stickers: return "stickers"
        case .sticker(let ask): return "sticker-\(ask.id)"
        case .fresh: return "fresh"
        case .emoji: return "emoji"
        case .models: return "models"
        case .forward(let codes): return "forward-\(codes.joined(separator: ","))"
        case .info(let e): return "info-\(e.id)"
        case .inspect(let e): return "inspect-\(e.id)"
        case .react(let e): return "react-\(e.id)"
        case .reactions(let id): return "reactions-\(id)"
        case .edits(let e): return "edits-\(e.id)"
        case .found(let e): return "found-\(e.id)"
        case .call(let c): return "call-\(c.ringid)"
        case .share: return "share"
        case .notify: return "notify"
        }
    }
}

/// A sheet's name, at its top.
struct ChatSheetTitle: View {
    var text: String
    init(_ text: String) { self.text = text }

    var body: some View {
        Text(verbatim: text).type(Txt.title).frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 20).padding(.bottom, 8)
            .accessibilityAddTraits(.isHeader)
    }
}

/// A sheet that keeps its own height and scrolls inside (a search, a long list).
struct ChatTallSheet<Content: View>: View {
    var kind: ChatTall
    @ViewBuilder var content: () -> Content
    @Environment(\.chatKinds) private var kinds

    init(_ kind: ChatTall, @ViewBuilder content: @escaping () -> Content) { self.kind = kind; self.content = content }

    var body: some View {
        VStack(spacing: 0) {
            // What else there is to add to a message, beside this.
            if let kinds { Pills(items: kinds.all.map { ($0, $0.label) }, on: Binding(get: { kinds.now }, set: { kinds.pick($0) })).padding(.bottom, 10) }
            content()
        }
            .padding(.top, 22)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .presentationDetents(kind == .picker ? [.fraction(0.62), .large] : [.medium, .large])
            .presentationDragIndicator(.visible)
            .presentationBackground(Ui.background)
            .presentationCornerRadius(28)
    }
}
