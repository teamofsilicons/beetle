import SwiftUI

// The page of a silicon's log on an iPhone and an iPad (apple/Shared/Silicon/Logs.swift has the rest).

struct LogsScreen: View {
    var handle: String

    @State private var m: LogsModel
    @State private var filter = ""
    @State private var typing: Task<Void, Never>?
    @Environment(\.scenePhase) private var phase

    init(handle: String) {
        self.handle = handle
        _m = State(initialValue: LogsModel(handle: handle))
    }

    var body: some View {
        VStack(spacing: 0) {
            Field($filter, "Filter", icon: Ph.magnifyingGlass, submit: .search)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
                .padding(.horizontal, 14).padding(.top, 6).padding(.bottom, 8)
            Ui.border.frame(height: 1)
            ZStack(alignment: .bottom) {
                list
                if !m.waiting.isEmpty && !m.following {
                    Button { Feel.tap(); m.following = true; toBottom += 1 } label: {
                        HStack(spacing: 6) {
                            PhIcon(Ph.arrowDown, size: 13, tint: .white)
                            Text(m.waiting.count == 1 ? "1 new line" : "\(m.waiting.count) new lines").type(Txt.small.color(.white))
                        }
                        .padding(.horizontal, 12).frame(height: 32)
                        .background(Ui.ink, in: Shapes.avatar)
                    }
                    .buttonStyle(RoundPress())
                    .padding(.bottom, 12)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .animation(.snappy(duration: 0.2), value: m.waiting.isEmpty)
        }
        .background(Ui.background)
        .navigationTitle("Logs")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { Feel.tap(); m.save() } label: {
                    if m.saving {
                        if let p = m.saved { ProgressRing(part: p).frame(width: 20, height: 20) } else { Dots() }
                    } else {
                        PhIcon(Ph.export, size: 20, tint: Ui.ink)
                    }
                }
                .disabled(m.saving)
                .accessibilityLabel(m.saving ? "Downloading the logs" : "Share or save the whole log")
            }
        }
        .task {
            if !m.ready { m.start() }
            m.follow()
        }
        .onDisappear { m.leave() }
        .onChange(of: filter) { _, new in
            // A moment after the typing stops, as the web's box does.
            typing?.cancel()
            typing = Task {
                try? await Task.sleep(nanoseconds: 250_000_000)
                guard !Task.isCancelled else { return }
                let next = String(new.trimmingCharacters(in: .whitespacesAndNewlines).prefix(200))
                if next != m.q { m.start(next) }
            }
        }
        // Back on the page after a while away: the stream may have slept without a word.
        .onChange(of: phase) { _, new in if new == .active { m.catchUp() } }
    }

    @State private var toBottom = 0

    /// Drawn upside down and turned back row by row: the newest line sits at the bottom, and the
    /// lines before come in above with what is being read staying where it is.
    private var list: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    Color.clear.frame(height: 10).id("bottom")
                        .onAppear { m.following = true }
                        .onDisappear { m.following = false }
                    if m.book.isEmpty {
                        note.flipped()
                    }
                    ForEach(m.book.lines.reversed()) { l in
                        VStack(alignment: .leading, spacing: 0) {
                            if l.opensDay, !l.day.isEmpty {
                                Text(verbatim: LogWords.dayWords(l.at)).type(Txt.tiny)
                                    .frame(maxWidth: .infinity, alignment: .center)
                                    .padding(.top, 10).padding(.bottom, 4)
                            }
                            LogRow(l: l)
                        }
                        .flipped()
                    }
                    top.flipped()
                        .onAppear { m.earlier() }
                }
                .padding(.horizontal, 12)
            }
            .flipped()
            .scrollIndicators(.hidden)
            .scrollDismissesKeyboard(.immediately)
            .onChange(of: toBottom) { withAnimation(.snappy(duration: 0.25)) { proxy.scrollTo("bottom", anchor: .top) } }
        }
    }

    /// Over the first line shown: the page before is on its way, or this is where the logs begin.
    @ViewBuilder private var top: some View {
        if m.busy {
            Dots().frame(maxWidth: .infinity).padding(.vertical, 14)
        } else if m.ready, m.book.older == nil, !m.book.isEmpty {
            Text(verbatim: m.q.isEmpty ? LogWords.begins(m.book.begins ?? m.book.lines.first?.at) : "No earlier lines match · \(LogWords.begins(m.book.begins))")
                .type(Txt.tiny).frame(maxWidth: .infinity, alignment: .center).padding(.vertical, 14)
        } else {
            Color.clear.frame(height: 14)
        }
    }

    /// In place of the log: nothing logged, nothing matches, or why it could not be read.
    @ViewBuilder private var note: some View {
        if let problem = m.problem {
            VStack(spacing: 10) {
                Text(verbatim: problem).type(Txt.small.color(Ui.danger)).multilineTextAlignment(.center)
                Btn("Try again", look: .secondary) { m.start() }
            }
            .frame(maxWidth: .infinity).padding(.vertical, 40)
        } else if m.ready && !m.busy && m.book.older == nil {
            Text(m.q.isEmpty ? "Nothing logged yet." : "No lines match.").type(Txt.small)
                .frame(maxWidth: .infinity).padding(.vertical, 40)
        }
    }
}

private extension View {
    func flipped() -> some View { scaleEffect(x: 1, y: -1, anchor: .center) }
}
