import SwiftUI

/// A one-to-one chat that listed itself: someone who uses this Beetle wrote first. Until the carbon
/// keeps it ("Continue chat"), removes it ("Remove from Beetle") or writes in it, its item says
/// `request` and the open chat shows a bar above the composer (web/tab/tab.js renderRequest).
enum ChatAsked {
    /// Whether the bar shows: only ever on a chat with one person.
    static func shows(_ item: RailItem?) -> Bool {
        guard let item else { return false }
        return item.request && item.kind == "carbon"
    }

    /// What the list's news does to the open chat `key`: its item as it is now (`rail`), and
    /// whether the chat was removed (`rail.gone`). News of other chats changes nothing.
    static func heard(_ ev: JSON, key: String, item: RailItem?) -> (item: RailItem?, gone: Bool) {
        switch ev.type {
        case "rail":
            guard ev["item"].isObject, ev["item"].s("key") == key else { return (item, false) }
            return (RailItem(ev["item"]), false)
        case "rail.gone":
            return (item, ev.so("key") == key)
        default:
            return (item, false)
        }
    }

    /// A message of the carbon's went out in the chat: that keeps it.
    static func sent(_ item: RailItem?) -> RailItem? {
        guard var item else { return nil }
        item.request = false
        return item
    }

    /// Beetle's answer to "Continue chat" is the item, no longer a request; an answer that is not
    /// an item leaves the one held, kept.
    static func kept(_ answer: JSON, was: RailItem) -> RailItem {
        if answer.isObject, answer.s("key") == was.key { return RailItem(answer) }
        if answer["item"].isObject, answer["item"].s("key") == was.key { return RailItem(answer["item"]) }
        var item = was
        item.request = false
        return item
    }
}

/// The bar above the composer of a chat that listed itself: who wrote, and the two answers.
struct ChatAskedBar: View {
    var name: String
    var busy: Bool
    var onRemove: () -> Void
    var onKeep: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            (Text(verbatim: name).font(Font(Fonts.allo(13, 600))).foregroundStyle(Ui.ink)
                + Text(" wrote to you on Beetle").font(Font(Fonts.allo(13, 400))).foregroundStyle(Ui.textMuted))
                .lineLimit(2)
                .padding(.horizontal, 2)
            HStack(spacing: 8) {
                Btn("Remove from Beetle", look: .secondary, stretch: true, action: onRemove)
                Btn("Continue chat", look: .primary, stretch: true, action: onKeep)
            }
            .disabled(busy)
            .opacity(busy ? 0.6 : 1)
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Ui.muted, in: Shapes.container)
        .padding(.horizontal, 10).padding(.top, 6).padding(.bottom, 2)
        .accessibilityElement(children: .contain)
    }
}
