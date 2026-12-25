import SwiftTerm
import SwiftUI

/// Every terminal open on this Mac: the ones silicons have, live, and the person's own.
struct TerminalsPage: View {
    private var mac: ThisMac { Beetle.mac }
    @State private var chosen: String?

    private var all: [ThisMac.Row] { mac.rows.filter(\.isTerminal) }
    private var row: ThisMac.Row? { all.first { $0.id == chosen } ?? all.last }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 4) { ForEach(all) { r in TerminalTab(row: r, on: r.id == row?.id) { chosen = r.id } } }
                }
                IconBtn(Ph.plus, "New terminal") { mac.openTerminal(); chosen = nil }
                IconBtn(Ph.gearSix, "What silicons may do on this Mac") { Beetle.nav.go(.computer) }
            }
            .padding(.horizontal, 12).frame(height: Bar.height).background(WindowDrag())
            Ui.borderSubtle.frame(height: 1)
            if let row { TerminalPane(row: row).id(row.id) } else {
                Empty(Ph.terminalWindow, "No terminal is open", "Terminals your silicons open here show up live. You can open your own and hand it to one.") { Btn("New terminal", look: .secondary, icon: Ph.plus) { mac.openTerminal() } }
                    .frame(maxHeight: .infinity)
            }
        }
        .background(Ui.background)
    }
}

private struct TerminalTab: View {
    var row: ThisMac.Row
    var on: Bool
    var pick: () -> Void
    var body: some View {
        Button(action: pick) {
            HStack(spacing: 6) {
                if let a = row.asker { Avatar(ThisMac.who(a), size: 18) } else { PhIcon(Ph.terminal, size: 15, tint: Ui.secondary) }
                Text(verbatim: row.name).type(Txt.label.color(on ? Ui.ink : Ui.secondary)).lineLimit(1)
                if row.standing.secret || row.standing.waiting { Circle().fill(Ui.warning).frame(width: 6, height: 6) } else if row.active { Circle().fill(Ui.green.fill).frame(width: 6, height: 6) }
            }
            .padding(.horizontal, 10).frame(height: 32)
            .background(on ? Ui.muted : .clear, in: Shapes.control)
            .opacity(row.standing.over ? 0.55 : 1)
        }
        .buttonStyle(PlainPress())
        .contextMenu { Button(row.standing.over ? "Close" : "End Terminal") { Beetle.mac.close(row) } }
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// One terminal, with who has it and what can be done about that.
struct TerminalPane: View {
    var row: ThisMac.Row
    private var mac: ThisMac { Beetle.mac }

    var body: some View {
        let s = row.standing
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                PhIcon(s.secret ? Ph.lock : s.held ? Ph.hand : Ph.folder, size: 15, tint: s.secret ? Ui.warning : Ui.secondary)
                Text(verbatim: line).type(Txt.small.color(Ui.ink)).lineLimit(1).truncationMode(.middle)
                Spacer(minLength: 8)
                if s.over { Btn("Close", look: .secondary) { mac.close(row) } } else if let a = row.asker {
                    if s.held { Btn("Give it back to \(a.name)", look: .accent) { row.work?.hold(false) } } else { Btn("Take over", look: .secondary, icon: Ph.hand) { row.work?.hold(true) } }
                    Btn("Stop", look: .danger) { mac.stop(row) }
                } else { handMenu }
            }
            .padding(.horizontal, 14).frame(height: 44)
            if let w = row.work { TerminalScreen(row: row, work: w, theirs: row.asker == nil || s.held || s.secret).padding(.leading, 12).padding(.vertical, 8).background(TerminalScreen.paper) }
        }
    }

    private var line: String {
        let s = row.standing, folder = Paths.short(s.cwd.isEmpty ? row.work?.cwd ?? "" : s.cwd)
        let who = row.asker?.name ?? "You"
        if s.over { return s.error?.nilIfBlank ?? s.exit.map { $0 == 0 ? "Ended" : "Ended with \($0)" } ?? "Ended" }
        if s.secret { return "It asks for a password. Only you can type it." }
        if s.held { return "You have it. \(who) only reads." }
        let kept = row.work?.folders.map { " · keeps to \($0.map(Paths.short).joined(separator: ", "))" } ?? ""
        return (s.busy ? "\(s.program.isEmpty ? "Running" : s.program) in \(folder)" : folder) + kept
    }

    /// Only silicons already allowed the terminal here can be given one.
    private var handMenu: some View {
        let may = mac.silicons.filter { mac.grants[$0.id, .terminal] != nil }
        return Menu {
            if may.isEmpty { Text("No silicon may use the terminal yet") }
            ForEach(may) { s in Button(s.name) { Task { await mac.hand(row, to: s) } } }
            Divider()
            Button("Choose Who May…") { Beetle.nav.go(.computer) }
        } label: { HStack(spacing: 6) { PhIcon(Ph.handArrowUp, size: 15, tint: Ui.ink); Text("Hand to…").type(Txt.label) }.padding(.horizontal, 12).frame(height: 30) }
            .menuStyle(.button).buttonStyle(RoundPress(background: Ui.muted)).menuIndicator(.hidden).fixedSize()
    }
}

/// What it prints, drawn as a terminal, and the person's keys into it. Beetle's own process holds the
/// shell: this only shows it, so it can go and come back.
struct TerminalScreen: NSViewRepresentable {
    var row: ThisMac.Row
    var work: Work
    /// The person types here now, not a silicon: it has the keyboard.
    var theirs: Bool

    @Environment(\.colorScheme) private var scheme

    static let paper = SwiftUI.Color(0xFFFFFF, 0x101114)
    /// The sixteen colours programs name, readable on white and on near-black.
    private static let onLight: [UInt32] = [0x1A1A1A, 0xC0322B, 0x1F7A3D, 0x8A6100, 0x2557D6, 0x9333A8, 0x0E7490, 0x6B6B6B,
                                            0x555555, 0xD93A32, 0x15803D, 0xA16207, 0x3B6CF0, 0xA83FC0, 0x0891B2, 0x8A8A8A]
    private static let onDark: [UInt32] = [0x2A2C31, 0xF26D66, 0x6CC98A, 0xE0B557, 0x7AA2FF, 0xD28BE4, 0x5CC8DB, 0xD0D2D6,
                                           0x7A7D85, 0xFF8A83, 0x8ADFA5, 0xF2CB74, 0x9BB9FF, 0xE3A6F1, 0x80DDEC, 0xFFFFFF]

    func makeCoordinator() -> Pipe { Pipe(row, work) }

    /// While a page is laid out it is a moment next to nothing wide. A terminal of two columns would
    /// cut what it shows, and tell the shell so: such sizes are passed over.
    final class Sized: TerminalView {
        var begin: (() -> Void)?
        private static func fits(_ s: NSSize) -> Bool { s.width > 120 && s.height > 40 }
        override var frame: NSRect {
            get { super.frame }
            set { guard Self.fits(newValue.size) else { return }; super.frame = newValue; start() }
        }
        override func setFrameSize(_ s: NSSize) {
            guard Self.fits(s) else { return }
            super.setFrameSize(s)
            start()
        }
        override func viewDidMoveToWindow() { super.viewDidMoveToWindow(); start() }
        /// Once it is in a window, at the size it stays.
        private func start() {
            guard begin != nil, window != nil else { return }
            DispatchQueue.main.async { [self] in let b = begin; begin = nil; b?() }
        }
    }

    func makeNSView(context: Context) -> TerminalView {
        let v = Sized(frame: NSRect(x: 0, y: 0, width: 640, height: 400))
        v.font = NSFont.monospacedSystemFont(ofSize: 12.5, weight: .regular)
        v.terminalDelegate = context.coordinator
        v.getTerminal().options.scrollback = 10_000
        v.getTerminal().resetToInitialState()
        v.allowMouseReporting = false
        v.setAccessibilityLabel("Terminal \(row.name)")
        dress(v, context.coordinator)
        context.coordinator.view = v
        // What was printed so far, then what comes.
        v.begin = { [weak v, row, work, pipe = context.coordinator] in
            guard let v else { return }
            let past = work.tape.read(max(0, work.tape.end - (512 << 10)), max: 512 << 10)
            pipe.replaying = true
            v.feed(text: past.text)
            pipe.replaying = false
            // (What is on its way here and was read just now already is not shown twice.)
            var from = past.next
            row.show = { [weak v] at, d in
                let skip = max(0, from - at)
                guard skip < d.count else { return }
                from = at + d.count
                v?.feed(byteArray: ArraySlice(d.dropFirst(skip)))
            }
            if pipe.theirs == true { v.window?.makeFirstResponder(v) }
        }
        return v
    }

    func updateNSView(_ v: TerminalView, context: Context) {
        let pipe = context.coordinator
        dress(v, pipe)
        if pipe.theirs != theirs {
            pipe.theirs = theirs
            if theirs { DispatchQueue.main.async { v.window?.makeFirstResponder(v) } }
        }
    }

    static func dismantleNSView(_ v: TerminalView, coordinator: Pipe) { coordinator.row.show = nil }

    /// Once at the start and again when light turns to dark: it draws all of its lines anew.
    private func dress(_ v: TerminalView, _ pipe: Pipe) {
        let dark = scheme == .dark
        guard pipe.dark != dark else { return }
        pipe.dark = dark
        let paper = dark ? NSColor(srgbRed: 0.063, green: 0.067, blue: 0.078, alpha: 1) : .white
        v.nativeBackgroundColor = paper
        v.nativeForegroundColor = dark ? NSColor(white: 0.92, alpha: 1) : NSColor(white: 0.1, alpha: 1)
        // Where nothing is printed its layer shows, which it paints only when it is made.
        v.wantsLayer = true
        v.layer?.backgroundColor = paper.cgColor
        v.caretColor = NSColor(Ui.accent)
        v.selectedTextBackgroundColor = NSColor(Ui.accent).withAlphaComponent(0.25)
        v.installColors((dark ? Self.onDark : Self.onLight).map { c in
            SwiftTerm.Color(red: UInt16(c >> 16 & 0xFF) * 257, green: UInt16(c >> 8 & 0xFF) * 257, blue: UInt16(c & 0xFF) * 257)
        })
        v.needsDisplay = true
    }

    @MainActor
    final class Pipe: NSObject, @preconcurrency TerminalViewDelegate {
        let row: ThisMac.Row
        let work: Work
        weak var view: TerminalView?
        var dark: Bool?
        var theirs: Bool?
        /// Old output is drawn again: the answers it draws out of the terminal are not typed.
        var replaying = false

        init(_ r: ThisMac.Row, _ w: Work) { row = r; work = w }

        func send(source: TerminalView, data: ArraySlice<UInt8>) {
            guard !replaying else { return }
            let d = Data(data)
            // Answers a terminal gives by itself (where the cursor is, what it can do) are not the person typing.
            let byItself = d.count > 2 && d.first == 0x1B && !(NSApp.currentEvent?.type == .keyDown)
            // The person's own keys take the terminal over from a silicon; a password alone does not.
            if row.asker != nil, !row.standing.held, !row.standing.secret, !byItself { work.hold(true) }
            work.person(d)
        }

        func sizeChanged(source: TerminalView, newCols: Int, newRows: Int) {
            work.resize(newCols, newRows)
            row.told(cols: newCols, rows: newRows)
        }
        func setTerminalTitle(source: TerminalView, title: String) {}
        func hostCurrentDirectoryUpdate(source: TerminalView, directory: String?) {}
        func scrolled(source: TerminalView, position: Double) {}
        func rangeChanged(source: TerminalView, startY: Int, endY: Int) {}
        /// A link is opened only by the person's own ⌘-click, and only a web address.
        func requestOpenLink(source: TerminalView, link: String, params: [String: String]) {
            if let u = URL(string: link), ["http", "https"].contains(u.scheme?.lowercased() ?? "") { NSWorkspace.shared.open(u) }
        }
        /// A program asking to change the clipboard is not the person copying.
        func clipboardCopy(source: TerminalView, content: Data) {}
        func iTermContent(source: TerminalView, content: ArraySlice<UInt8>) {}
        func bell(source: TerminalView) {}
    }
}
