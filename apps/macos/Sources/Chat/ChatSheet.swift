import SwiftUI

/// What can open over a chat, one at a time.
enum ChatSheet: Identifiable, Hashable {
    /// A photo or a video, taken now.
    case camera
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
    /// A panel its silicon made.
    case panel(String)
    /// A new sticker, or a pack's page.
    case sticker(StickerAsk)

    var id: String {
        switch self {
        case .camera: return "camera"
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
        case .panel(let id): return "panel-\(id)"
        case .sticker(let ask): return "sticker-\(ask.id)"
        }
    }
}

/// What each of a chat's sheets holds.
struct ChatSheetBody: View {
    var page: ChatPage
    var m: ChatModel
    var what: ChatSheet

    var body: some View {
        let close = { page.sheet = nil }
        switch what {
        case .camera:
            ChatCamera { url in close(); if let url { m.attach(file: url); page.focus.focus() } }
        case .react(let e):
            // A pick gives it, beside any given before, and closes.
            VStack(spacing: 0) {
                SheetTitle("React", close: close).padding(.top, 14).padding(.bottom, -6)
                ChatEmojiPicker { emoji, image in close(); m.react(e, ChatReact(emoji: emoji, image: image)) }
            }
            .sheetSize(width: 380, height: 420)
        case .sticker(let ask):
            // One that was made waits in the picker, open at its pack.
            SheetBody(width: 400) { ChatStickerDesk(ask: ask) { _ in close(); page.add(.sticker) } }
        case .reactions(let id):
            SheetBody(width: 340) {
                ChatReactionsSheet(reactions: m.entries.first { $0.id == id }?.reactions ?? []) { r in
                    close()
                    if let e = m.entries.first(where: { $0.id == id }) { m.react(e, ChatReact(emoji: r.emoji, remove: true)) }
                }
            }
        case .edits(let e): SheetBody(width: 460) { ChatEditsSheet(base: m.base, e: m.entries.first { $0.id == e.id } ?? e) }
        case .models: SheetBody(width: 340) { ChatModelsSheet(m: m, done: close) }
        case .forward(let codes):
            ChatForwardSheet(handle: m.handle, cid: m.silicon ? nil : m.cid, codes: codes) { _ in
                close()
                withAnimation(.snappy(duration: 0.22)) { page.sel = [] }
            }
        case .info(let e): SheetBody(width: 360) { SheetTitle("Message", close: close); ChatInfoSheet(e: e, from: e.mine ? "You" : m.sender(e).label) }
        case .inspect(let e): ChatInspectSheet(base: m.base, e: e)
        case .panel(let id):
            StandardSheet(id: id, s: m.standard, run: page.does).sheetSize(width: 460, least: 160, most: 620)
                .overlay(alignment: .topTrailing) { IconBtn(Ph.x, "Close", tint: Ui.textMuted, size: 26, action: close).padding(16) }
            // A panel that is gone closes.
            .onChange(of: m.standard.now) { _, now in if now.panel(id) == nil { close() } }
        case .share: SheetBody(width: 440) { ShareSilicon(handle: m.handle ?? "", name: m.title) }
        case .call(let c): CallPastSheet(m: m, card: c, callBack: page.canCall ? { video in close(); page.call(video: video) } : nil)
        case .found(let e): SheetBody(width: 480) { ChatFoundSheet(e: e, m: m) }
        case .notify:
            SheetBody(width: 380) {
                AskSheet(icon: Ph.bellRinging, title: "Get notified?", text: "When silicons or carbons message or call you, also while you are in another app.", yes: "Notify me", fill: true) {
                    asked()
                    Task { _ = await Beetle.notifier.ask() }
                } onNo: { asked() }
            }
            .onDisappear { if m.offerNotifications { asked() } }
        }
    }

    private func asked() {
        m.offerNotifications = false
        Beetle.prefs.notifyAsked = true
        page.sheet = nil
    }
}

/// A sheet's name at its top, and the way out of it.
struct ChatSheetTitle: View {
    var text: String
    init(_ text: String) { self.text = text }
    @Environment(\.dismiss) private var dismiss

    var body: some View { SheetTitle(text) { dismiss() } }
}

/// A sheet that keeps its own height and scrolls inside. What is picked from opens at the message box.
struct ChatTallSheet<Content: View>: View {
    var kind: ChatTall
    @ViewBuilder var content: () -> Content
    @Environment(\.chatKinds) private var kinds

    init(_ kind: ChatTall, @ViewBuilder content: @escaping () -> Content) { self.kind = kind; self.content = content }

    var body: some View {
        VStack(spacing: 0) {
            // What else there is to add to a message, beside this.
            if let kinds { Segments(kinds.all.map { ($0, $0.label) }, Binding(get: { kinds.now }, set: { kinds.pick($0) }), fill: true).padding(.horizontal, Fit.pad).padding(.bottom, 10) }
            content()
        }
        .padding(.top, kind == .picker ? Fit.pad : 16)
        .modifier(ChatTallSize(kind: kind))
        .background(kind == .picker ? .clear : Ui.background)
        .modifier(SheetManners())
    }
}

/// What is picked from hangs on its button, the others on the window.
private struct ChatTallSize: ViewModifier {
    var kind: ChatTall
    func body(content: Content) -> some View {
        if kind == .picker { content.popoverSize(width: 380, height: 420) } else { content.sheetSize(width: kind == .list ? 400 : 560, height: kind == .list ? 520 : 560) }
    }
}
