import SwiftUI

/// What a silicon does here now, in a line along the bottom of the window, with the one button that ends it all. It is about
/// this Mac, so it is every account's: of one that isn't in use it says whose.
struct RunningStrip: View {
    var body: some View {
        let macs = ThisMac.all, all = ThisMac.silicons
        VStack(spacing: 0) {
            if let mac = macs.first(where: { !$0.turning.isEmpty }), let t = mac.turning.first {
                HStack(spacing: 10) {
                    PhIcon(Ph.warningCircle, size: 16, tint: Ui.warning)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(TurnOnWords.title).type(Txt.label)
                        Text(verbatim: TurnOnWords.detail(t)).type(Txt.small).lineLimit(1).truncationMode(.middle)
                    }
                    Spacer(minLength: 8)
                    Btn("Not now", look: .ghost) { mac.leaveOff(t.id) }
                    Btn("Open Settings", look: .secondary) { t.permission.open() }
                }
                .padding(.leading, 16).padding(.trailing, 8).frame(height: 50)
                .background(Ui.background).overlay(alignment: .top) { Ui.borderSubtle.frame(height: 1) }
            }
            if let mac = ThisMac.waiting, mac.looking == nil {
                Button { Accounts.shared.during(mac.owner) { mac.review(nil) } } label: {
                    HStack(spacing: 8) {
                        PhIcon(Ph.handPalm, size: 16, tint: Ui.accentStrong)
                        Text(verbatim: waiting(mac)).type(Txt.label.color(Ui.accentStrong)).lineLimit(1)
                        Spacer()
                        Text("Review").type(Txt.label.color(Ui.accentStrong).weight(600))
                    }
                    .padding(.horizontal, 16).frame(height: 38).background(Ui.accentSubtle).contentShape(Rectangle())
                }
                .buttonStyle(PlainPress())
            }
            if let r = all.last(where: \.active) ?? all.last {
                HStack(spacing: 10) {
                    RunningFaces(rows: all)
                    Text(verbatim: RunningStrip.words(all, r)).type(Txt.small.color(Ui.ink)).lineLimit(1).truncationMode(.middle)
                    Spacer(minLength: 8)
                    if let t = all.first(where: \.isTerminal) { Btn("Watch", look: .ghost) { ThisMac.watch(t) } }
                    Btn("Stop everything", look: .danger) { ThisMac.stopAll() }
                }
                .padding(.leading, 16).padding(.trailing, 8).frame(height: 42)
                .background(Ui.background).overlay(alignment: .top) { Ui.borderSubtle.frame(height: 1) }
                .transition(.move(edge: .bottom))
            }
        }
        .animation(.snappy(duration: 0.25), value: all.count)
    }

    private func waiting(_ mac: ThisMac) -> String {
        let n = mac.wishes.count + mac.requests.count
        let what = n == 1 ? mac.wishes.first?.title ?? mac.requests.first.map { "\($0.who.name) would like to \($0.parts.map(\.wish).joined(separator: " and "))" } ?? "" : "\(n) things wait for you"
        return mac.place.map { "\($0): \(what)" } ?? what
    }

    static func words(_ all: [ThisMac.Row], _ r: ThisMac.Row) -> String {
        let who = (r.asker?.name ?? "You") + (ThisMac.place(of: r).map { " · \($0)" } ?? "")
        let what = r.isTerminal ? (r.standing.busy ? "\(r.standing.program.isEmpty ? "something" : r.standing.program) in “\(r.name)”" : "has “\(r.name)” open") : r.what.components(separatedBy: "\n").first ?? r.what
        let more = all.count > 1 ? "  and \(all.count - 1) more" : ""
        return "\(who)\(r.isTerminal && !r.standing.busy ? " " : ": ")\(what)\(more)"
    }
}

/// While something allowed waits for macOS's own leave.
@MainActor
enum TurnOnWords {
    static let title = "Turn on Beetle in System Settings"
    static func detail(_ t: ThisMac.Turning) -> String { "\(t.permission.place). Then \(t.asker.name) goes on by itself." }
}

struct RunningFaces: View {
    var rows: [ThisMac.Row]
    var size: CGFloat = 22
    var body: some View {
        let who = rows.compactMap(\.asker).reduce(into: [Asker]()) { l, a in if !l.contains(where: { $0.id == a.id }) { l.append(a) } }
        HStack(spacing: -6) { ForEach(who.prefix(3), id: \.id) { Avatar(ThisMac.who($0), size: size) } }
    }
}

/// The same while Beetle is not in front: a small sign over everything, on every space, that can be moved but not dismissed.
@MainActor
final class RunningPanel {
    static let shared = RunningPanel()
    private var panel: NSPanel?
    private var watching = false

    func look() {
        if !watching {
            watching = true
            for n in [NSApplication.didBecomeActiveNotification, NSApplication.didResignActiveNotification] {
                NotificationCenter.default.addObserver(forName: n, object: nil, queue: .main) { _ in Task { @MainActor in RunningPanel.shared.look() } }
            }
        }
        let on = (!ThisMac.silicons.isEmpty || ThisMac.all.contains { !$0.turning.isEmpty }) && !(NSApp.isActive && Windows.visible)
        if on, panel == nil {
            let p = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 360, height: 48), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
            p.level = .statusBar
            p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
            p.isOpaque = false; p.backgroundColor = .clear; p.hasShadow = true
            p.isMovableByWindowBackground = true
            p.hidesOnDeactivate = false
            p.isReleasedWhenClosed = false
            p.contentView = NSHostingView(rootView: Sign().environment(\.colorScheme, .dark))
            if let s = NSScreen.main?.visibleFrame { p.setFrameOrigin(NSPoint(x: s.maxX - 376, y: s.minY + 16)) }
            p.setFrameAutosaveName("beetle.running")
            OnScreen.put(p)
            OnScreen.keep(p)
            p.orderFrontRegardless()
            panel = p
        } else if !on, let p = panel { p.orderOut(nil); panel = nil }
    }

    private struct Sign: View {
        var body: some View {
            let all = ThisMac.silicons
            if let t = ThisMac.all.lazy.compactMap(\.turning.first).first {
                HStack(spacing: 10) {
                    Avatar(ThisMac.who(t.asker), size: 26)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(TurnOnWords.title).type(Txt.small.color(.white).weight(600)).lineLimit(1)
                        Text(verbatim: TurnOnWords.detail(t)).type(Txt.tiny.color(.white.opacity(0.7))).lineLimit(1).truncationMode(.middle)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.horizontal, 10).frame(width: 360, height: 48)
                .background(Color(hex: 0x1B1C20), in: Squircle(16))
            } else if let r = all.last(where: \.active) ?? all.last {
                HStack(spacing: 10) {
                    Button { Windows.main(); if let t = all.first(where: \.isTerminal) { ThisMac.watch(t) } } label: {
                        HStack(spacing: 10) {
                            RunningFaces(rows: all, size: 26)
                            Text(verbatim: RunningStrip.words(all, r)).type(Txt.small.color(.white)).lineLimit(2).truncationMode(.middle).frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(PlainPress()).help("Show in Beetle")
                    Button { ThisMac.stopAll() } label: { Text("Stop everything").type(Txt.small.color(.white).weight(600)).padding(.horizontal, 10).frame(height: 28).background(Ui.dangerFill, in: Shapes.avatar) }
                        .buttonStyle(PlainPress())
                }
                .padding(.horizontal, 10).frame(width: 360, height: 48)
                .background(Color(hex: 0x1B1C20), in: Squircle(16))
            }
        }
    }
}

// ---------- what waits for a tap ----------

/// Brings up what a silicon asks for over the window, one thing at a time.
struct AskHost: ViewModifier {
    private var mac: ThisMac { Beetle.mac }

    func body(content: Content) -> some View {
        content.sheet(isPresented: Binding(get: { mac.looking != nil && (wish != nil || request != nil) }, set: { if !$0 { mac.looking = nil } })) {
            if let wish { WishSheet(wish: wish).id(wish.id) } else if let request { RequestSheet(q: request).id(request.id) }
        }
    }

    private var wish: Wish? { mac.wishes.first { $0.id == mac.looking } }
    private var request: PartRequest? { mac.requests.first { $0.id == mac.looking } }
}

/// One command or one thing to do: exactly what, and where.
private struct WishSheet: View {
    var wish: Wish
    /// Nothing is allowed by a key or a click that was already on its way when this came up.
    @State private var ready = false

    var body: some View {
        let mac = Beetle.mac, first = mac.isFirst(wish)
        SheetBody(width: 500) {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 12) {
                    Avatar(ThisMac.who(wish.asker), size: 40)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(verbatim: wish.title).type(Txt.title).fixedSize(horizontal: false, vertical: true)
                        if !wish.why.isBlank { Text(verbatim: wish.why).type(Txt.small).fixedSize(horizontal: false, vertical: true) }
                    }
                }
                if let size = Shown.size(wish.whole) {
                    VStack(alignment: .leading, spacing: 6) {
                        WholeText(text: wish.whole).frame(height: 300).background(Ui.muted, in: Shapes.container)
                        Text(verbatim: "\(size). Scroll to see all of it.").type(Txt.small)
                    }
                } else {
                    ScrollView {
                        Text(verbatim: wish.whole).type(Txt.mono).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading).padding(12)
                    }
                    .frame(maxHeight: 220).fixedSize(horizontal: false, vertical: true)
                    .background(Ui.muted, in: Shapes.container)
                }
                if let f = wish.folder {
                    Label { Text(verbatim: Paths.short(f)).type(Txt.small.color(Ui.ink)).textSelection(.enabled) } icon: { PhIcon(Ph.folder, size: 15, tint: Ui.secondary) }
                }
                if let after = wish.after { Text(verbatim: after).type(Txt.small).fixedSize(horizontal: false, vertical: true) }
                if first { Text(verbatim: "\(wish.part.label): what may \(wish.asker.name) do on this Mac from now on? “\(Level.ask.label)” lets it do this one.").type(Txt.small).fixedSize(horizontal: false, vertical: true) }
                if wish.part.hasFolders, let f = wish.folder {
                    Button { mac.decide(wish.id, .inFolder) } label: { Text(verbatim: "Always in \(Paths.short(f))").type(Txt.small.color(Ui.accentStrong)).lineLimit(1).truncationMode(.middle) }
                        .buttonStyle(PlainPress()).help(Grant.reach).disabled(!ready)
                }
                HStack(spacing: 8) {
                    if first {
                        Btn(Level.deny.label, look: .danger) { mac.decide(wish.id, .deny) }
                        Spacer()
                        Btn(Level.ask.label, look: .secondary) { mac.decide(wish.id, .each) }
                        Btn(Level.always.label, look: .accent) { mac.decide(wish.id, .always) }
                    } else {
                        Btn(Level.always.label, look: .ghost) { mac.decide(wish.id, .always) }
                        Spacer()
                        Btn("Don’t allow", look: .secondary) { mac.decide(wish.id, .no) }.keyboardShortcut(.cancelAction)
                        Btn("Allow", look: .accent) { mac.decide(wish.id, .once) }
                    }
                }
                .disabled(!ready)
            }
            .padding(.horizontal, 20).padding(.top, 6)
        }
        .task { try? await Task.sleep(nanoseconds: 700_000_000); ready = true }
    }
}

/// A text of any length, whole, to scroll through.
private struct WholeText: NSViewRepresentable {
    var text: String

    func makeNSView(context: Context) -> NSScrollView {
        let scroll = NSTextView.scrollableTextView()
        scroll.drawsBackground = false
        if let t = scroll.documentView as? NSTextView {
            t.isEditable = false
            t.drawsBackground = false
            t.textContainerInset = NSSize(width: 7, height: 12)
            t.font = Txt.mono.native
            t.textColor = NSColor(Ui.ink)
            t.setAccessibilityLabel("What it would do")
        }
        return scroll
    }

    func updateNSView(_ scroll: NSScrollView, context: Context) {
        guard let t = scroll.documentView as? NSTextView, t.string != text else { return }
        t.string = text
        DispatchQueue.main.async { scroll.flashScrollers() }
    }
}

/// Parts of this Mac a silicon would like, before it does anything there: the person chooses once for all of them.
private struct RequestSheet: View {
    var q: PartRequest
    @State private var ready = false
    @State private var busy = false

    var body: some View {
        let first = Beetle.mac.isFirst(q)
        SheetBody(width: 460) {
            VStack(spacing: 14) {
                Avatar(ThisMac.who(q.who), size: 56)
                Text(verbatim: "\(q.who.name) would like to \(q.parts.map(\.wish).joined(separator: " and ")) on \(ThisMac.name)").type(Txt.title).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                if !q.why.isBlank { Text(verbatim: "“\(q.why)”").type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true) }
                if first { Text(verbatim: (q.parts.contains(.terminal) ? "In a terminal you allow, it types freely. " : "") + "You can change it any time.").type(Txt.small).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true) }
                HStack(spacing: 8) {
                    if first {
                        Btn(Level.deny.label, look: .danger) { choose(.deny) }
                        Spacer()
                        Btn(Level.ask.label, look: .secondary) { choose(.ask) }
                        Btn(Level.always.label, look: .accent, busy: busy) { choose(.always) }
                    } else {
                        Btn(Level.always.label, look: .ghost) { choose(.always) }
                        Spacer()
                        Btn("Don’t allow", look: .secondary) { Beetle.mac.decide(q.id, .no) }.keyboardShortcut(.cancelAction)
                        Btn("Allow", look: .accent, busy: busy) { Beetle.mac.decide(q.id, .once) }
                    }
                }
                .disabled(!ready || busy)
            }
            .padding(.horizontal, 20).padding(.top, 10)
        }
        .task { try? await Task.sleep(nanoseconds: 700_000_000); ready = true }
    }

    private func choose(_ l: Level) {
        busy = true
        Task {
            if await Beetle.mac.answer(q, Grant(level: l)) { Beetle.mac.looking = nil; for p in q.parts where l != .deny { Permission.offer(for: p) } }
            busy = false
        }
    }
}

/// The rules that hold whatever is allowed, in small print.
struct Fine: View {
    var body: some View {
        Text("Never as an administrator, never with your password, never Beetle’s own settings. You always see what runs and can stop it.").type(Txt.small).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)
    }
}
