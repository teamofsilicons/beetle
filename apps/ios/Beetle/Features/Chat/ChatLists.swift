import SwiftUI

// The lists of a chat (Shared/Chat/ChatFinds.swift), each as a page of its own.

struct ChatPinsScreen: View {
    var key: String
    var body: some View { PinsList(m: ChatModel.of(key)).navigationTitle("Pinned").navigationBarTitleDisplayMode(.inline) }
}

struct ChatSearchScreen: View {
    var key: String
    var body: some View { SearchList(m: ChatModel.of(key)).navigationTitle("Search").navigationBarTitleDisplayMode(.inline) }
}

struct ChatSharedScreen: View {
    private let api = Beetle.api
    var key: String
    var from = SharedKind.all
    @State private var viewing: SharedThing?
    @State private var sharing: ChatShareItem?

    var body: some View {
        SharedList(m: ChatModel.of(key), from: from) { t, _ in
            if t.media { viewing = t } else if let a = t.a {
                if let what = OpenWhat.media(a, base: api.base) { OpenSheet.show(what) } else { pass(a) }
            }
        } save: { pass($0) }
            .navigationTitle("Files and links").navigationBarTitleDisplayMode(.inline)
            .fullScreenCover(item: $viewing) { t in if let a = t.a { ChatViewer(a: a) } }
            .sheet(item: $sharing) { ChatShare(items: [$0.url]).presentationDetents([.medium, .large]) }
    }

    private func pass(_ a: Attachment) { Task { sharing = await ChatShareItem.of(a) } }
}

/// A message just gone to stands out for a moment.
struct ChatFlash: ViewModifier {
    var on: Bool
    func body(content: Content) -> some View {
        content
            .background { Shapes.container.fill(Ui.accent.opacity(on ? 0.13 : 0)).padding(.horizontal, -6).padding(.vertical, -3).animation(.easeInOut(duration: 0.35), value: on) }
    }
}
