import SwiftUI

extension Nav {
    /// A silicon's request for a new silicon, as a page of its own.
    func look(at ask: String) { go(.siliconAsk(ask)) }
    /// Where they are: what is made for them opens only if they are still there.
    var place: AnyHashable { AnyHashable(path) }
}

/// A silicon's request for a new silicon: all of it, scrolling, with the answers always in reach.
struct SiliconAskPage: View {
    @State private var r: SiliconAskReading
    init(id: String) { _r = State(initialValue: SiliconAskReading(id)) }

    var body: some View {
        ScrollView { SiliconAskBody(r: r, again: load).padding(18) }
            .background(Ui.background)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                SiliconAskAnswers(r: r, leave: leave).padding(.horizontal, 18).padding(.vertical, 12).background(Ui.background)
                    .overlay(alignment: .top) { Ui.border.frame(height: 1) }
            }
            .navigationTitle(r.whole?.ask.title ?? "")
            .navigationBarTitleDisplayMode(.inline)
            .task { load() }
    }

    private func leave() { Beetle.nav.close(.siliconAsk(r.id)) }
    private func load() { Task { if !(await r.load()) { leave() } } }
}
