import SwiftUI

/// Which chats the list shows.
enum ChatFilter: String, CaseIterable, Identifiable {
    case all = "All Chats", requests = "Requests", unread = "Unread", groups = "Groups", silicons = "Silicons", carbons = "Carbons"
    var id: String { rawValue }

    func has(_ i: RailItem) -> Bool {
        switch self {
        case .all: return true
        case .requests: return i.request
        case .unread: return i.unread > 0
        case .groups: return i.isGroup
        case .silicons: return i.isSilicon
        case .carbons: return !i.isGroup && !i.isSilicon
        }
    }
}

/// The chats, always on the left: a search, the filters, who asks to talk, pinned ones first.
struct Sidebar: View {
    private var repo = Beetle.repo
    @Bindable private var nav = Beetle.nav
    @State private var filter: ChatFilter = .all
    @State private var q = ""
    @State private var found = SidebarFinds()
    @FocusState private var searching: Bool
    /// The field can have the keys. The Mac gives them to the first field of a window that is shown, and nobody asked for this one then.
    @State private var ready = false
    @Namespace private var pills

    /// The chats from top to bottom as they are shown, for going to the next one.
    static private(set) var order: [String] = []

    private var words: String { q.trimmingCharacters(in: .whitespaces).lowercased() }
    private var shown: [RailItem] {
        let q = words
        return repo.items.filter { filter.has($0) && (q.isEmpty || $0.title.lowercased().contains(q) || ($0.accountId ?? "").lowercased().contains(q)) }
    }

    var body: some View {
        let shown = shown
        VStack(spacing: 0) {
            top
            VStack(spacing: 8) {
                HStack(spacing: 6) {
                    search
                    if searching || !q.isEmpty || found.said.choosing { SpanMenu(find: found.said) }
                }
                filters
            }
            .padding(.horizontal, 8).padding(.bottom, 6)
            ChatList(chats: shown.filter { $0.pin != nil } + shown.filter { $0.pin == nil }, all: Spoken.shared.on, left: nav.left) {
                if repo.needsHome, !FirstThing.due { homeBanner }
                waiting
            } tail: {
                if !words.isEmpty { SidebarFound(finds: found, done: close) }
                nothing(shown)
            }
            foot
        }
        .background(Ui.canvas)
        .onChange(of: shown.map(\.key), initial: true) { _, keys in Self.order = keys }
        .onChange(of: nav.searching) { ready = true; DispatchQueue.main.async { searching = true } }
        .task { try? await Task.sleep(for: .milliseconds(400)); ready = true }
        .onChange(of: searching || !q.isEmpty || found.said.choosing) { _, on in if !on { found.said.close() } }
        .task(id: words) { await found.look(words) }
    }

    // ---------- the top ----------

    private var top: some View {
        HStack(spacing: 2) {
            // Whose chats these are. (Clear of the window's own buttons.)
            let org = repo.me?.org
            HStack(spacing: 7) {
                if let org { OrgMark(id: org.id, name: org.name, logo: org.logo, size: 20) } else { Image("BeetleMark").resizable().scaledToFit().frame(width: 22, height: 22).accessibilityHidden(true) }
                Text(verbatim: org?.name ?? "Beetle").type(Txt.label.weight(600)).lineLimit(1).truncationMode(.tail)
            }
            .allowsHitTesting(false).accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
            .padding(.leading, BeginRoom.left + 4)
            Spacer(minLength: 4)
            IconBtn(Ph.gearSix, "Settings", tint: Ui.secondary) { SettingsPlace.shared.show() }
            if repo.railDM || repo.me?.can.make == true {
                Menu {
                    if repo.railDM {
                        Button("New Chat") { nav.over = .newChat }
                        Button("New Group") { nav.over = .newGroup }
                    }
                    if repo.me?.can.make == true { Button("New Silicon") { nav.go(.newSilicon(resume: nil)) } }
                    if !repo.hidden.isEmpty {
                        Divider()
                        Button("Hidden Chats") { nav.over = .hidden }
                    }
                } label: { PhIcon(Ph.plus, size: 18, tint: Ui.secondary).frame(width: 30, height: 30).aloneInMenu() }
                .menuStyle(.button).buttonStyle(RoundPress()).menuIndicator(.hidden).fixedSize()
                .help("New chat, group or silicon")
                .accessibilityLabel("New")
            }
        }
        .padding(.trailing, 8)
        .frame(height: Bar.height)
        .background(WindowDrag())
    }

    private func close() { q = ""; searching = false; found.said.close() }

    private var search: some View {
        HStack(spacing: 7) {
            PhIcon(Ph.magnifyingGlass, size: 15, tint: Ui.textMuted)
            TextField("", text: $q, prompt: Text("Search").foregroundStyle(Ui.textMuted))
                .textFieldStyle(.plain).type(Txt.body)
                .focused($searching).disabled(!ready)
                .onSubmit { if let first = shown.first { nav.open(first); close() } }
                .onExitCommand(perform: close)
            if !q.isEmpty || searching {
                Button(action: close) { PhIcon(Ph.x, size: 12, tint: Ui.textMuted).frame(width: 18, height: 18) }
                    .buttonStyle(RoundPress()).accessibilityLabel("Close search")
            } else { KeyBox("⌘K") }
        }
        .padding(.leading, 9).padding(.trailing, 6).frame(height: 32)
        .modifier(QuietField(on: searching))
        .contentShape(Rectangle())
        .onTapGesture { searching = true }
    }

    private var filters: some View {
        ScrollViewReader { place in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 4) {
                    ForEach(ChatFilter.allCases) { f in
                        let on = f == filter
                        Button { withAnimation(.snappy(duration: 0.2)) { filter = f; place.scrollTo(f, anchor: .center) } } label: {
                            Text(f.rawValue).type(Txt.small.weight(on ? 550 : 450).color(on ? Ui.ink : Ui.textMuted)).lineLimit(1)
                                .padding(.horizontal, 8).frame(height: 26)
                                .background { if on { Shapes.control.fill(Ui.background).overlay { Shapes.control.strokeBorder(Ui.sheetEdge) }.matchedGeometryEffect(id: "filter", in: pills) } }
                        }
                        .buttonStyle(RowPress(radius: Ui.rControl, base: true))
                        .id(f)
                        .accessibilityAddTraits(on ? .isSelected : [])
                    }
                }
            }
        }
        .accessibilityElement(children: .contain).accessibilityLabel("Chat filters")
    }

    // ---------- the rows ----------

    @ViewBuilder private var waiting: some View {
        let requests = repo.invitations.filter { $0.kind == "request" }, asks = SiliconAsks.shared.waiting
        let invited = repo.invitations.filter { $0.kind != "request" }
        if words.isEmpty, filter == .all || filter == .requests {
            if !requests.isEmpty || !asks.isEmpty {
                Button { nav.over = .requests } label: {
                    HStack(spacing: 10) {
                        PhIcon(Ph.chatCircle, size: 20, tint: Ui.accent).frame(width: 36, height: 36).background(Ui.accentSubtle, in: Shapes.avatar)
                        VStack(alignment: .leading, spacing: 0) {
                            Text("Requests").type(Txt.label)
                            Text((asks.map(\.title) + requests.map(\.sender.label)).joined(separator: ", ")).type(Txt.small).lineLimit(1)
                        }
                        Spacer(minLength: 0)
                        Count(requests.count + asks.count)
                    }
                    .padding(.leading, 8).padding(.trailing, 10).frame(height: ChatListRow.tall)
                }
                .buttonStyle(RowPress(radius: Ui.rContainer, base: true))
            }
            ForEach(invited) { InvitationRow(inv: $0) }
            if filter == .requests { SiliconAskBlocked() }
        }
    }

    @ViewBuilder private func nothing(_ shown: [RailItem]) -> some View {
        if repo.railLoaded && repo.items.isEmpty && words.isEmpty && FirstThing.due {
            // (What there is to do about it stands beside the list.)
            Text("No chats yet").type(Txt.small).padding(.top, 36)
        } else if repo.railLoaded && repo.items.isEmpty && words.isEmpty {
            Empty(Ph.chatCircle, "No chats yet", "Start one with a silicon or a person.") {
                VStack(spacing: 8) {
                    if repo.me?.can.make == true { Btn("New silicon", icon: Ph.plus) { nav.go(.newSilicon(resume: nil)) } }
                    if repo.railDM { Btn("New chat", look: .secondary, icon: Ph.plus) { nav.over = .newChat } }
                }
            }
        } else if shown.isEmpty && words.isEmpty && repo.railLoaded && !(filter == .requests && !(repo.invitations.isEmpty && SiliconAsks.shared.waiting.isEmpty)) {
            Text(filter == .unread ? "Nothing unread" : filter == .requests ? "No requests" : "None here yet").type(Txt.small).padding(.top, 36)
        } else if shown.isEmpty && !words.isEmpty && found.nothing {
            Text("Nothing for “\(q)”").type(Txt.small).padding(.top, 36)
        }
        if let err = repo.railError, repo.items.isEmpty { Text(err).type(Txt.small.color(Ui.warning)).padding(18) }
    }

    private var homeBanner: some View {
        Button { nav.go(.home) } label: {
            HStack(spacing: 10) {
                PhIcon(Ph.houseSimple, size: 20, tint: Ui.accent)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Set up your Home").type(Txt.label.color(Ui.accent))
                    Text("So your silicons have something to think with").type(Txt.small).lineLimit(1)
                }
                Spacer(minLength: 0)
            }
            .padding(10)
            .background(Ui.accentSubtle, in: Shapes.control)
        }
        .buttonStyle(PlainPress())
        .padding(.bottom, 6)
    }

    // ---------- the foot ----------

    private var foot: some View {
        VStack(spacing: 0) {
            CountedCard(seen: Beetle.watched && !Beetle.calls.busy && !SettingsPlace.shared.open && Begin.shared.path.isEmpty)
            UpdateBanner().padding(.horizontal, 8).padding(.top, 8)
            FootPanel()
        }
    }
}

/// The keys that lead to a field, in a small white box at its end.
struct KeyBox: View {
    var keys: String
    init(_ keys: String) { self.keys = keys }
    var body: some View {
        Text(verbatim: keys).type(Txt.tiny.weight(500)).padding(.horizontal, 5).frame(minWidth: 20).frame(height: 20)
            .background(Ui.background, in: Squircle(6)).overlay { Squircle(6).strokeBorder(Ui.border) }.accessibilityHidden(true)
    }
}

/// A search on the base: a quiet fill and no line, white with one while it is written in.
struct QuietField: ViewModifier {
    var on: Bool
    func body(content: Content) -> some View {
        content.background(on ? Ui.background : Ui.muted, in: Shapes.control).overlay { Shapes.control.strokeBorder(on ? Ui.borderStrong : .clear) }
    }
}

struct Count: View {
    var n: Int
    var quiet: Bool
    init(_ n: Int, quiet: Bool = false) { self.n = n; self.quiet = quiet }
    var body: some View {
        Text(n > 99 ? "99+" : "\(n)").type(Txt.tiny.color(.white).weight(600)).monospacedDigit()
            .padding(.horizontal, 6).frame(minWidth: 18, minHeight: 18)
            // A muted chat's count is grey: it is not what the Dock says.
            .background(quiet ? Ui.faint : Ui.accentFill, in: Shapes.avatar)
    }
}

/// What can be done with a chat from the list.
@MainActor
enum ChatMenu {
    static func of(_ item: RailItem) -> BeetleMenu {
        let repo = Beetle.repo
        var first: [BeetleMenu.Line] = [], silicon: [BeetleMenu.Line] = []
        if item.unread > 0 { first.append(.init("Mark as read", Ph.checkCircle) { markRead(item) }) }
        first.append(.init(item.pin == nil ? "Pin" : "Unpin", item.pin == nil ? Ph.pushPin : Ph.pushPinSlash) { repo.pin(item, item.pin == nil) })
        if !item.unfinished { first.append(.init(item.muted ? "Unmute" : "Mute", item.muted ? Ph.bell : Ph.bellSlash) { repo.mute(item.key, !item.muted) }) }
        if let h = item.handle, !item.unfinished {
            silicon = [.init("Silicon settings", Ph.gearSix) { Beetle.nav.go(.silicon(h, .general)) }, .init("Logs", Ph.article) { Beetle.nav.go(.silicon(h, .logs)) }]
        }
        return BeetleMenu(groups: [first, silicon, [.init("Hide from Beetle", Ph.eyeSlash) { repo.setHidden(item, true) }]])
    }
}

@MainActor func markRead(_ item: RailItem) {
    let repo = Beetle.repo
    repo.readHere(item.key)
    Beetle.notifier.clearChat(item.key, of: repo.owner)
    Task { _ = try? await repo.api.get("\(chatPath(item.key))/chat") }
}

/// How a silicon is, as a dot: green while it is there, blue and breathing while it works. Only the dot looks at what
/// it does, so nothing around it is drawn again for that.
struct StateDot: View {
    var state: String?
    var handle: String?
    var size: CGFloat = 9
    /// The ground it is cut out of, when it sits on a picture.
    var on: Color?

    var body: some View {
        let does = AtWork.shared.doing(handle, state)?.say
        if does != nil || stateTone(state) != nil {
            Group {
                if does != nil { Breathing(color: NSColor(Ui.accent)) } else { Circle().fill(stateTone(state) ?? .clear) }
            }
            .frame(width: size, height: size)
            .padding(on == nil ? 0 : 2).background(on ?? .clear, in: Circle())
            .help(does ?? "")
        }
    }
}

/// A dot that breathes, drawn by the system's own compositor: it costs Beetle nothing while it goes on.
struct Breathing: NSViewRepresentable {
    @Environment(\.accessibilityReduceMotion) private var still
    var color: NSColor

    func makeNSView(context: Context) -> Dot { let v = Dot(); v.color = color; v.still = still; return v }
    func updateNSView(_ v: Dot, context: Context) { v.still = still }

    final class Dot: NSView {
        var color = NSColor.controlAccentColor
        var still = false { didSet { if still != oldValue { go() } } }
        override var wantsUpdateLayer: Bool { true }
        override init(frame: NSRect) { super.init(frame: frame); wantsLayer = true }
        required init?(coder: NSCoder) { nil }
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
        override func updateLayer() { layer?.backgroundColor = color.cgColor; layer?.cornerRadius = min(bounds.width, bounds.height) / 2 }
        override func viewDidMoveToWindow() { super.viewDidMoveToWindow(); go() }

        private func go() {
            layer?.removeAnimation(forKey: "breath")
            guard !still, window != nil else { return }
            layer?.add(Self.breath, forKey: "breath")
        }

        static var breath: CABasicAnimation {
            let a = CABasicAnimation(keyPath: "opacity")
            a.fromValue = 1; a.toValue = 0.35; a.duration = 1.1; a.autoreverses = true; a.repeatCount = .infinity
            a.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
            return a
        }
    }
}

private struct InvitationRow: View {
    var inv: Invitation

    var body: some View {
        HStack(spacing: 10) {
            Avatar(inv.with ?? inv.by ?? Who(id: inv.invitationId, name: inv.title), size: 36, group: inv.kind == "group")
            VStack(alignment: .leading, spacing: 0) {
                Text(inv.title).type(Txt.label).lineLimit(1)
                Text(inv.by.map { "From \($0.label)" } ?? "An invitation").type(Txt.small).lineLimit(1)
            }
            Spacer(minLength: 0)
            Btn("Join", look: .accent) { Beetle.repo.answer(inv, "accept") }
            IconBtn(Ph.x, "Decline", tint: Ui.textMuted, size: 26) { Beetle.repo.answer(inv, "decline") }
        }
        .padding(.leading, 8).padding(.trailing, 10).frame(height: ChatListRow.tall)
    }
}

// ---------- found beyond the names ----------

/// What a search finds past the names in the list: people on Silicon DM, and words in any chat.
@MainActor @Observable
final class SidebarFinds {
    @ObservationIgnored private let api = Beetle.api
    private(set) var people: [Who] = []
    private var asking = false
    let said = SearchFind(path: SearchFind.everywhere)
    var nothing: Bool { !asking && !said.busy && people.isEmpty && said.page?.items.isEmpty != false }

    func look(_ q: String) async {
        async let words: Void = said.look(q)
        await who(q)
        await words
    }

    private func who(_ q: String) async {
        guard q.count > 1, Beetle.repo.railDM else { people = []; asking = false; return }
        asking = true
        try? await Task.sleep(nanoseconds: 220_000_000)
        if Task.isCancelled { return }
        let got = try? await api.get("/api/people/search?q=\(q.enc)")
        if Task.isCancelled { return }
        let have = Set(Beetle.repo.items.compactMap(\.accountId))
        people = got?.list("items", Who.init).filter { !$0.me && !have.contains($0.id) } ?? []
        asking = false
    }
}

private struct SidebarFound: View {
    var finds: SidebarFinds
    var done: () -> Void

    var body: some View {
        if !finds.people.isEmpty {
            head("People")
            ForEach(finds.people.prefix(8)) { w in
                Button { Task { await StartChat.with([w]); done() } } label: {
                    HStack(spacing: 10) {
                        Avatar(w, size: 32)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(w.label).type(Txt.label).lineLimit(1)
                            Text(w.id).type(Txt.small).lineLimit(1)
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 10).padding(.vertical, 5)
                }
                .buttonStyle(RowPress(radius: 11))
            }
        }
        if let page = finds.said.page, !page.items.isEmpty {
            head("Messages")
            ForEach(page.items) { f in
                Button { Beetle.nav.openChat(f.key, at: f.entry) } label: {
                    FoundLine(title: Beetle.repo.item(f.key)?.title ?? f.title, at: f.entry.at, line: f.line).padding(.horizontal, 10).padding(.vertical, 6)
                }
                .buttonStyle(RowPress(radius: 11))
            }
            if page.older != nil { Btn("Show more", look: .ghost, busy: finds.said.busy) { Task { await finds.said.more() } }.padding(.top, 4) }
        } else if finds.said.busy { Dots().padding(.top, 18) }
    }

    private func head(_ t: String) -> some View {
        Text(t).type(Txt.tiny.weight(600)).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 10).padding(.top, 12).padding(.bottom, 3)
    }
}

/// A message among those found: where, when, and the words around what was looked for.
struct FoundLine: View {
    var title: String
    var at: String?
    var line: FoundWords

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack {
                Text(title).type(Txt.label).lineLimit(1)
                Spacer(minLength: 6)
                Text(When.short(at)).type(Txt.tiny).fixedSize()
            }
            Text(ChatFound.marked(line) { $0[$1].foregroundColor = Ui.ink; $0[$1].backgroundColor = Ui.amber.tint }).type(Txt.small).lineLimit(2).multilineTextAlignment(.leading)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
