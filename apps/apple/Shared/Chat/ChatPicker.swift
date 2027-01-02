import SwiftUI

extension ChatKind {
    @MainActor
    static func offered(in m: ChatModel) -> [ChatKind] {
        let f = Beetle.repo.features
        return offered(gifs: f.gifs, stickers: f.stickers, hides: m.standard.hides)
    }
}

/// The tabs, for whichever of them is shown.
struct ChatKindTabs {
    var all: [ChatKind]
    var now: ChatKind
    var pick: (ChatKind) -> Void
}

private struct ChatKindTabsKey: EnvironmentKey { static let defaultValue: ChatKindTabs? = nil }
extension EnvironmentValues {
    var chatKinds: ChatKindTabs? {
        get { self[ChatKindTabsKey.self] }
        set { self[ChatKindTabsKey.self] = newValue }
    }
}

/// Something small to add to a message. An emoji goes in at the caret and the picker stays for the
/// next one; a GIF goes with the message, a sticker by itself, and it closes.
struct ChatAddPicker: View {
    var m: ChatModel
    /// Nil: where it was left.
    var start: ChatKind?
    /// Searched for at once ("/gif cats").
    var words = ""
    /// Making a sticker, or looking at a pack: a sheet of its own.
    var sticker: (StickerAsk) -> Void = { _ in }
    var close: () -> Void

    @AppStorage("chat_picker") private var left = ChatKind.emoji.rawValue
    @State private var picked: ChatKind?

    var body: some View {
        let all = ChatKind.offered(in: m)
        let now = ChatKind.opening(picked ?? start, left: left, of: all)
        Group {
            switch now {
            case .gif: ChatGifSheet(start: words) { g in close(); m.attachGif(g) }
            case .sticker: ChatStickerSheet(onAsk: sticker) { s in close(); m.send(s) }
            // A custom one is written by its name, with room after it.
            default: ChatEmojiPicker { emoji, image in m.insertText(image == nil ? emoji : "\(emoji) ") }
            }
        }
        .environment(\.chatKinds, now.flatMap { all.count > 1 ? ChatKindTabs(all: all, now: $0) { picked = $0 } : nil })
        .onChange(of: now, initial: true) { _, k in if let k, left != k.rawValue { left = k.rawValue } }
    }
}
