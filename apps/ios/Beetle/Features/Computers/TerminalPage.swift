import SwiftUI
import Observation

/// One terminal, or what a command prints, followed live: what Beetle kept of it, then every line as it is printed.
@MainActor
@Observable
final class TerminalWatch {
    @ObservationIgnored private let api = Beetle.api
    private(set) var lines: [TerminalScreen.Line] = []
    private(set) var cols = 80
    private(set) var live = false
    /// Something was lost between: the computer itself no longer had it.
    private(set) var missed = false
    @ObservationIgnored private var screen = TerminalScreen()
    @ObservationIgnored private var have = 0
    @ObservationIgnored private var drawing = false
    /// A command's output, not a terminal's: a new line begins at its start by itself.
    @ObservationIgnored private var plain = false

    /// How much of a long terminal is read to begin with: what is on it now, and a good way back.
    static let back = 400_000

    func follow(_ w: ComputerWork, onState: @escaping (ComputerWork) -> Void) async {
        screen = TerminalScreen(cols: w.cols, rows: w.rows)
        cols = w.cols
        have = max(w.start, w.seq - Self.back)
        missed = have > 0
        plain = w.kind == .job
        let from = have, kind = plain ? "job" : "terminal"
        for await ev in api.stream("/api/computers/\(kind)s/\(w.id.enc)/stream?since=\(from)") {
            if Task.isCancelled { break }
            switch ev.type {
            case "_open": live = true
            case "_disconnected": live = false
            case "output": take(ev)
            case "state":
                let now = ComputerWork(ev[kind], w.kind)
                if !plain, now.cols != screen.cols || now.rows != screen.rows { screen.resize(cols: now.cols, rows: now.rows); cols = now.cols; draw() }
                onState(now)
                if now.over { live = false; return }
            default: break
            }
        }
        live = false
    }

    /// `seq` is where this text begins, in bytes. After a dropped line the stream begins again from
    /// where it first did: what is here already is passed over.
    private func take(_ ev: JSON) {
        let text = ev.s("output"), at = ev.io("seq") ?? have
        let size = text.utf8.count
        if at + size <= have { return }
        var news = Substring(text)
        if at < have {
            let bytes = Array(text.utf8)[(have - at)...]
            news = Substring(String(decoding: bytes, as: UTF8.self))
        } else if at > have { missed = true }
        have = at + size
        screen.feed(plain ? news.replacingOccurrences(of: "\n", with: "\r\n") : String(news))
        draw()
    }

    /// Many lines a second are drawn a few times a second.
    private func draw() {
        guard !drawing else { return }
        drawing = true
        Task {
            try? await Task.sleep(nanoseconds: 60_000_000)
            drawing = false
            lines = screen.lines()
        }
    }
}

/// A terminal or a job on one of the carbon's computers: looked at as it goes, and stopped.
struct TerminalScreenPage: View {
    var id: String
    private var them = Computers.shared
    @State private var watch = TerminalWatch()
    @State private var now: ComputerWork?
    @State private var stopping = false
    @State private var gone = false

    init(id: String) { self.id = id }

    private var work: ComputerWork? { now ?? them.work(id) }

    var body: some View {
        VStack(spacing: 0) {
            if let w = work {
                head(w)
                if w.kind == .job { job(w) }
                if w.kind == .terminal || !watch.lines.isEmpty { TerminalText(lines: watch.lines, cols: watch.cols, missed: watch.missed) }
                if !w.over { foot(w) }
            } else if gone { Empty(Ph.terminalWindow, "It’s gone", "This ended a while ago.").frame(maxHeight: .infinity) } else { Dots().frame(maxHeight: .infinity) }
        }
        .background(Ui.background)
        .navigationTitle(work?.title ?? "Terminal")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: id) {
            await them.load()
            guard let w = them.work(id) else { gone = true; return }
            await watch.follow(w) { now = $0 }
        }
    }

    private func head(_ w: ComputerWork) -> some View {
        HStack(spacing: 10) {
            if let who = w.silicon { Avatar(who, size: 30) }
            VStack(alignment: .leading, spacing: 1) {
                Text([w.silicon?.label, w.computerName].compactMap { $0 }.joined(separator: " on ")).type(Txt.small.color(Ui.ink)).lineLimit(1)
                Text(w.secret ? "Asks for a password: only you can type it, on \(w.computerName)" : [w.standing, w.folder].compactMap { $0?.nilIfBlank }.joined(separator: " · ")).type(Txt.tiny).lineLimit(1)
            }
            Spacer(minLength: 0)
            if watch.live && !w.over { Badge("Live", tone: Ui.green) }
        }
        .padding(.horizontal, 14).padding(.vertical, 8)
        .overlay(alignment: .bottom) { Ui.border.frame(height: 1) }
    }

    private func job(_ w: ComputerWork) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                ComputerAskWords(work: w)
                if let p = w.progress { ProgressView(value: p).tint(Ui.accent) }
                if let e = w.exit, w.over { Text("Ended with \(e)").type(Txt.small) }
            }
            .padding(14)
        }
        // What it printed takes the rest of the page.
        .frame(maxHeight: watch.lines.isEmpty ? .infinity : 170)
    }

    private func foot(_ w: ComputerWork) -> some View {
        Btn(w.kind == .terminal ? "Stop this terminal" : "Stop", look: .danger, icon: Ph.stop, busy: stopping || w.stopping, big: true, stretch: true) {
            Feel.tap()
            stopping = true
            Task { await them.stop(w); now = them.work(id); stopping = false }
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .overlay(alignment: .top) { Ui.border.frame(height: 1) }
    }
}

/// The lines of a terminal, in type small enough for its width where that still reads, else wider
/// than the page and moved sideways. Stays at the end until the reader scrolls up.
struct TerminalText: View {
    var lines: [TerminalScreen.Line]
    var cols: Int
    var missed = false
    @State private var atEnd = true

    var body: some View {
        GeometryReader { geo in
            let room = geo.size.width - 24
            let size = min(14, max(9.5, room / (CGFloat(cols) * 0.602)))
            let wide = max(room, CGFloat(cols) * size * 0.602)
            ScrollViewReader { to in
                ScrollView([.vertical]) {
                    ScrollView(.horizontal, showsIndicators: false) {
                        LazyVStack(alignment: .leading, spacing: 0) {
                            if missed { Text("Earlier lines aren’t kept").type(Txt.tiny).padding(.bottom, 6).padding(.horizontal, 12) }
                            ForEach(lines) { TerminalLine(line: $0, size: size).equatable().padding(.horizontal, 12) }
                            Color.clear.frame(height: 1).id("end").onAppear { atEnd = true }.onDisappear { atEnd = false }
                        }
                        .frame(width: wide + 24, alignment: .leading).padding(.vertical, 12)
                    }
                    .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
                    // From the start of its lines: the anchor below would open it halfway along them.
                    .defaultScrollAnchor(.topLeading)
                }
                .defaultScrollAnchor(.bottomLeading)
                .onChange(of: lines.last) { if atEnd { to.scrollTo("end", anchor: .bottomLeading) } }
                .overlay(alignment: .bottomTrailing) {
                    if !atEnd {
                        IconBtn(Ph.arrowDown, "To the end", tint: Ui.ink, size: 40, background: Ui.background) { withAnimation { to.scrollTo("end", anchor: .bottomLeading) } }
                            .overlay { Circle().strokeBorder(Ui.border, lineWidth: 1) }.padding(14)
                    }
                }
            }
        }
        .textSelection(.enabled)
    }
}

private struct TerminalLine: View, Equatable {
    var line: TerminalScreen.Line
    var size: CGFloat

    var body: some View {
        line.runs.reduce(Text(verbatim: line.runs.isEmpty ? " " : "")) { $0 + words($1) }
            .font(.system(size: size, design: .monospaced)).foregroundColor(Ui.ink)
            .lineLimit(1).fixedSize(horizontal: true, vertical: false)
            .frame(height: (size * 1.32).rounded(), alignment: .leading)
    }

    private func words(_ r: TerminalScreen.Run) -> Text {
        var a = AttributedString(r.look.hidden ? String(repeating: " ", count: r.text.count) : r.text)
        let ink = Self.color(r.look.ink), ground = Self.color(r.look.ground)
        if r.look.inverse { a.foregroundColor = ground ?? .white; a.backgroundColor = ink ?? Ui.ink } else {
            a.foregroundColor = ink.map { r.look.dim ? $0.opacity(0.6) : $0 } ?? (r.look.dim ? Ui.textMuted : Ui.ink)
            if let ground { a.backgroundColor = ground }
        }
        var f = Font.system(size: size, weight: r.look.bold ? .bold : .regular, design: .monospaced)
        if r.look.italic { f = f.italic() }
        a.font = f
        if r.look.underline { a.underlineStyle = .single }
        if r.look.strike { a.strikethroughStyle = .single }
        return Text(a)
    }

    /// The 16 colours, chosen to read on white; the rest as the program gave them.
    private static let named: [UInt32] = [0x1B1B1B, 0xB92C27, 0x087C54, 0x9C6300, 0x074DB7, 0x5528CE, 0x0B7285, 0x737373, 0x555555, 0xC4321F, 0x0A9A63, 0xAA4700, 0x0562EF, 0x7747FF, 0x0C8599, 0xA4A4A4]

    static func color(_ i: TerminalScreen.Ink) -> Color? {
        switch i {
        case .plain: return nil
        case .rgb(let r, let g, let b): return Color(hex: UInt32(r) << 16 | UInt32(g) << 8 | UInt32(b))
        case .named(let n) where n < 16: return Color(hex: named[n])
        case .named(let n) where n < 232:
            let v = n - 16, steps: [UInt32] = [0, 95, 135, 175, 215, 255]
            return Color(hex: steps[v / 36] << 16 | steps[v / 6 % 6] << 8 | steps[v % 6])
        case .named(let n): let g = UInt32(8 + (n - 232) * 10); return Color(hex: g << 16 | g << 8 | g)
        }
    }
}
