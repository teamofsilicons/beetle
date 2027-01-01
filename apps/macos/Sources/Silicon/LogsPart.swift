import SwiftUI

// A silicon's log in its settings on a Mac (apple/Shared/Silicon/Logs.swift has the rest).

/// The log on its page: read up for the lines before, the newest at the bottom.
struct LogsPart: View {
    @State private var m: LogsModel
    @State private var filter = ""
    @State private var typing: Task<Void, Never>?

    init(handle: String) { _m = State(initialValue: LogsModel(handle: handle)) }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Field($filter, "Filter", icon: Ph.magnifyingGlass)
                Btn(m.saving ? m.saved.map { "\(Int($0 * 100))%" } ?? "Saving…" : "Save a copy", look: .secondary, icon: Ph.downloadSimple, busy: m.saving) { m.save() }
            }
            .padding(.horizontal, 20).padding(.vertical, 10)
            Ui.borderSubtle.frame(height: 1)
            if let p = m.problem {
                Empty(Ph.warningCircle, "The logs can’t be read", p) { Btn("Try again", look: .secondary) { m.start() } }.frame(maxHeight: .infinity)
            } else if !m.ready {
                Dots().frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if m.book.isEmpty && !m.busy {
                Empty(Ph.fileText, m.q.isEmpty ? "Nothing logged yet" : "No line matches that", m.q.isEmpty ? "What this silicon does shows here as it does it." : nil).frame(maxHeight: .infinity)
            } else { list }
        }
        .onAppear { m.start(); m.follow() }
        .onDisappear { m.leave() }
        .onChange(of: filter) {
            typing?.cancel()
            typing = Task { try? await Task.sleep(for: .milliseconds(300)); if !Task.isCancelled { m.start(filter) } }
        }
    }

    private var list: some View {
        ScrollViewReader { scroll in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    if m.book.older != nil { Dots(color: Ui.textMuted, dot: 4).frame(maxWidth: .infinity).padding(10).onAppear { m.earlier() } }
                    else { Text(LogWords.begins(m.book.begins)).type(Txt.tiny).frame(maxWidth: .infinity).padding(10) }
                    ForEach(m.book.lines) { l in
                        if l.opensDay { Text(LogWords.dayWords(l.at)).type(Txt.tiny.weight(600)).padding(.top, 14).padding(.bottom, 6) }
                        LogRow(l: l)
                    }
                    Color.clear.frame(height: 8).id("end").onAppear { m.following = true }.onDisappear { m.following = false }
                }
                .padding(.horizontal, 20)
            }
            .defaultScrollAnchor(.bottom)
            .onChange(of: m.book.count) { if m.following { scroll.scrollTo("end", anchor: .bottom) } }
            .overlay(alignment: .bottom) {
                if !m.waiting.isEmpty && !m.following {
                    Button { m.flush(); scroll.scrollTo("end", anchor: .bottom) } label: {
                        Text(m.waiting.count == 1 ? "1 new line" : "\(m.waiting.count) new lines").type(Txt.small.color(.white)).padding(.horizontal, 12).frame(height: 28).background(Ui.plate, in: Shapes.avatar)
                    }
                    .buttonStyle(RoundPress()).padding(.bottom, 12)
                }
            }
        }
    }
}
