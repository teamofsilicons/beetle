import SwiftUI

extension Nav {
    /// A silicon's request for a new silicon, over the window.
    func look(at ask: String) { over = .ask(ask) }
    /// Where they are: what is made for them opens only if they are still there.
    var place: AnyHashable { AnyHashable(page) }
}

/// A silicon's request for a new silicon: all of it, scrolling, with the answers always in reach.
struct SiliconAskPage: View {
    @State private var r: SiliconAskReading
    @Environment(\.dismiss) private var dismiss
    init(id: String) { _r = State(initialValue: SiliconAskReading(id)) }

    var body: some View {
        VStack(spacing: 0) {
            SheetTitle(r.whole?.ask.title ?? "") { dismiss() }.padding(.top, 18)
            Ui.border.frame(height: 1)
            ScrollView { SiliconAskBody(r: r, again: load).padding(20) }
            Ui.border.frame(height: 1)
            SiliconAskAnswers(r: r) { Beetle.nav.over = nil }.padding(.horizontal, 20).padding(.vertical, 14)
        }
        .sheetSize(width: 580, height: 640)
        .background(Ui.background)
        .modifier(SheetManners())
        .task { load() }
    }

    private func load() { Task { if !(await r.load()), Beetle.nav.over == .ask(r.id) { Beetle.nav.over = nil } } }
}
