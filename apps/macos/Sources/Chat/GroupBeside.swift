import SwiftUI

/// A group's page in the column beside its chat (GroupPage.swift).
struct GroupBeside: View {
    var page: ChatPage
    var m: ChatModel
    /// Its files or its links, in this same column.
    var files: (SharedKind) -> Void
    @State private var g: GroupModel

    init(page: ChatPage, m: ChatModel, files: @escaping (SharedKind) -> Void) {
        self.page = page; self.m = m; self.files = files
        _g = State(initialValue: GroupModel(cid: m.cid ?? String(m.key.dropFirst(2)), info: m.info))
    }

    var body: some View {
        let f = Beetle.repo.features, nav = Beetle.nav
        GroupPage(g: g, look: m.standard, does: GroupDoes(
            call: page.canCall ? { page.call() } : nil,
            video: page.canVideo ? { page.call(video: true) } : nil,
            search: f.search ? { nav.beside = .search } : nil,
            shared: f.shared ? files : nil,
            pins: f.pins ? { nav.beside = .pins } : nil))
            // It is there to be looked at, not only made ready.
            .task(id: page.shown && page.room.beside == .info) {
                guard page.shown, page.room.beside == .info else { return }
                g.onInfo = { m.info = $0 }
                g.onLeft = { nav.beside = nil; nav.closeAll(of: m.key) }
                await g.follow()
            }
    }
}
