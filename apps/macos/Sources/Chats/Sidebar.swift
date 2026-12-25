import SwiftUI
import UniformTypeIdentifiers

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
    @State private var dragging: String?
    @FocusState private var searching: Bool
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
                search
                filters
            }
            .padding(.horizontal, 12).padding(.bottom, 6)
            ScrollView {
                LazyVStack(spacing: 1) {
                    UpdateBanner().padding(.bottom, 6)
                    if repo.needsHome { homeBanner }
                    waiting
                    rows(shown.filter { $0.pin != nil })
                    if shown.contains(where: { $0.pin != nil }) && shown.contains(where: { $0.pin == nil }) {
                        Ui.border.frame(height: 1).padding(.horizontal, 10).padding(.vertical, 5)
                    }
                    rows(shown.filter { $0.pin == nil })
                    if !words.isEmpty { SidebarFound(finds: found, q: words) { q = ""; searching = false } }
                    nothing(shown)
                }
                .padding(.horizontal, 8).padding(.bottom, 10)
                .animation(.snappy(duration: 0.28), value: repo.items.map(\.key))
                .animation(.snappy(duration: 0.2), value: filter)
            }
            foot
        }
        .background(Ui.canvas)
        .onChange(of: shown.map(\.key), initial: true) { _, keys in Self.order = keys }
        .onChange(of: nav.searching) { searching = true }
        .task(id: words) { await found.look(words) }
    }

    // ---------- the top ----------

    private var top: some View {
        HStack(spacing: 2) {
            Spacer()
            if repo.railDM || repo.me?.member == true {
                Menu {
                    if repo.railDM {
                        Button("New Chat") { nav.over = .newChat }
                        Button("New Group") { nav.over = .newGroup }
                    }
                    if repo.me?.member == true { Button("New Silicon") { nav.go(.newSilicon(resume: nil)) } }
                    if !repo.hidden.isEmpty {
                        Divider()
                        Button("Hidden Chats") { nav.over = .hidden }
                    }
                } label: { PhIcon(Ph.notePencil, size: 18, tint: Ui.secondary).frame(width: 30, height: 30).aloneInMenu() }
                .menuStyle(.button).buttonStyle(RoundPress()).menuIndicator(.hidden).fixedSize()
                .help("New chat, group or silicon")
                .accessibilityLabel("New")
            }
        }
        .padding(.trailing, 10)
        .frame(height: Bar.height)
        .background(WindowDrag())
    }

    private var search: some View {
        HStack(spacing: 7) {
            PhIcon(Ph.magnifyingGlass, size: 15, tint: Ui.textMuted)
            TextField("", text: $q, prompt: Text("Search").foregroundStyle(Ui.textMuted))
                .textFieldStyle(.plain).type(Txt.body)
                .focused($searching)
                .onSubmit { if let first = shown.first { nav.open(first); q = ""; searching = false } }
                .onExitCommand { q = ""; searching = false }
            if !q.isEmpty || searching {
                Button { q = ""; searching = false } label: { PhIcon(Ph.x, size: 12, tint: Ui.textMuted).frame(width: 18, height: 18) }
                    .buttonStyle(RoundPress()).accessibilityLabel("Close search")
            }
        }
        .padding(.horizontal, 9).frame(height: 32)
        .background(Ui.muted, in: Squircle(10))
        .overlay { Squircle(10).strokeBorder(searching ? Ui.accent.opacity(0.55) : .clear, lineWidth: 1.5) }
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
                                .padding(.horizontal, 10).frame(height: 26)
                                .background { if on { Shapes.avatar.fill(Ui.pressed).matchedGeometryEffect(id: "filter", in: pills) } }
                        }
                        .buttonStyle(RowPress(radius: 999))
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
        let requests = repo.invitations.filter { $0.kind == "request" }
        let invited = repo.invitations.filter { $0.kind != "request" }
        if words.isEmpty, filter == .all || filter == .requests {
            if !requests.isEmpty {
                Button { nav.over = .requests } label: {
                    HStack(spacing: 10) {
                        PhIcon(Ph.chatCircle, size: 18, tint: Ui.accent).frame(width: 34, height: 34).background(Ui.accentSubtle, in: Shapes.avatar)
                        VStack(alignment: .leading, spacing: 0) {
                            Text("Requests").type(Txt.label)
                            Text(requests.map(\.sender.label).joined(separator: ", ")).type(Txt.small).lineLimit(1)
                        }
                        Spacer(minLength: 0)
                        Count(requests.count)
                    }
                    .padding(.horizontal, 10).padding(.vertical, 7)
                }
                .buttonStyle(RowPress(radius: 11))
            }
            ForEach(invited) { InvitationRow(inv: $0) }
        }
    }

    private func rows(_ items: [RailItem]) -> some View {
        ForEach(items) { item in
            ChatRow(item: item, draft: repo.draftPreview(for: item), on: nav.page?.chatKey == item.key) { nav.open(item) }
                .contextMenu { ChatMenu(item: item) }
                .opacity(dragging == item.key ? 0.4 : 1)
                .onDrag {
                    dragging = item.key
                    return NSItemProvider(object: item.key as NSString)
                }
                .onDrop(of: [.fileURL, .text], delegate: RowDrop(item: item, dragging: $dragging))
                .transition(.opacity)
        }
    }

    @ViewBuilder private func nothing(_ shown: [RailItem]) -> some View {
        if repo.railLoaded && repo.items.isEmpty && words.isEmpty {
            Empty(Ph.chatCircle, "No chats yet", "Start one with a silicon or a person.") {
                VStack(spacing: 8) {
                    if repo.me?.member == true { Btn("New silicon", icon: Ph.plus) { nav.go(.newSilicon(resume: nil)) } }
                    if repo.railDM { Btn("New chat", look: .secondary, icon: Ph.notePencil) { nav.over = .newChat } }
                }
            }
        } else if shown.isEmpty && words.isEmpty && repo.railLoaded && !(filter == .requests && !repo.invitations.isEmpty) {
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
        HStack(spacing: 2) {
            if let a = repo.me?.account {
                Menu {
                    Text(a.who.id)
                    Divider()
                    if repo.me?.member == true { Button("Usage") { nav.go(.usage) } }
                    if Beetle.mac.available { Button("Computer Access") { nav.go(.computer) } }
                    Button("Settings…") { Windows.settings() }
                    Divider()
                    Button("Sign Out") { SignOut.ask() }
                } label: {
                    HStack(spacing: 8) {
                        Avatar(a.who, size: 26)
                        Text(a.who.label).type(Txt.label).lineLimit(1)
                    }
                    .padding(.leading, 5).padding(.trailing, 9).padding(.vertical, 4)
                }
                .menuStyle(.button).buttonStyle(RowPress(radius: 10)).menuIndicator(.hidden)
                .accessibilityLabel("You: \(a.who.label)")
            }
            Spacer(minLength: 0)
            if repo.me?.member == true { place(Ph.houseSimple, "Home", .home) }
            // Not on the first screen: here once a silicon was let in, or a terminal is open.
            if Beetle.mac.hasTerminals || !Beetle.mac.grants.silicons.isEmpty { place(Ph.terminalWindow, "Terminals and computer access", Beetle.mac.hasTerminals ? .terminals : .computer) }
            IconBtn(Ph.gearSix, "Settings", tint: Ui.secondary) { Windows.settings() }
        }
        .padding(.horizontal, 8).padding(.vertical, 7)
        .overlay(alignment: .top) { Ui.border.frame(height: 1) }
    }

    private func place(_ icon: String, _ label: String, _ to: Screen) -> some View {
        let on = nav.page?.identity == to.identity
        return IconBtn(icon, label, tint: on ? Ui.accent : Ui.secondary, fill: on, background: on ? Ui.accentSubtle : .clear) { nav.go(to) }
    }
}

/// A chat dropped on another takes its place among the pinned ones; files dropped on one go with
/// the next message there.
private struct RowDrop: DropDelegate {
    let item: RailItem
    @Binding var dragging: String?

    func validateDrop(info: DropInfo) -> Bool { info.hasItemsConforming(to: [.fileURL]) || (dragging != nil && dragging != item.key && item.pin != nil) }
    func dropUpdated(info: DropInfo) -> DropProposal? { DropProposal(operation: dragging == nil ? .copy : .move) }

    func performDrop(info: DropInfo) -> Bool {
        defer { dragging = nil }
        if let from = dragging, let moved = Beetle.repo.item(from) {
            guard item.pin != nil, from != item.key else { return false }
            Beetle.repo.pin(moved, true, target: moved.pin == nil ? nil : item)
            return true
        }
        let key = item.key
        return DropIn.files(info.itemProviders(for: [.fileURL])) { files in
            let m = ChatModel.of(key)
            files.forEach(m.attachFile)
            Beetle.nav.openChat(key)
            Beetle.nav.writing += 1
        }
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
struct ChatMenu: View {
    var item: RailItem
    private var repo: Repo { Beetle.repo }

    var body: some View {
        if item.unread > 0 { Button("Mark as Read") { markRead(item) } }
        Button(item.pin == nil ? "Pin" : "Unpin") { repo.pin(item, item.pin == nil) }
        if !item.unfinished { Button(item.muted ? "Unmute" : "Mute") { repo.mute(item.key, !item.muted) } }
        if let h = item.handle, !item.unfinished {
            Divider()
            Button("Silicon Settings") { Beetle.nav.go(.silicon(h, .general)) }
            Button("Logs") { Beetle.nav.go(.silicon(h, .logs)) }
        }
        Divider()
        Button("Hide from Beetle") { repo.setHidden(item, true) }
    }
}

@MainActor func markRead(_ item: RailItem) {
    Beetle.repo.readHere(item.key)
    Beetle.notifier.clearChat(item.key)
    Task { _ = try? await Beetle.api.get("\(chatPath(item.key))/chat") }
}

func stateTone(_ state: String?) -> Color? {
    switch state {
    case "running": return Ui.green.fill
    case "starting", "paused": return Ui.amber.fill
    case "crashed", "error", "failed": return Ui.danger
    default: return nil
    }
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
        let does = Beetle.repo.doing(handle, state: state)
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

/// Says what a silicon does with the row or line it is on.
struct DoesNow: ViewModifier {
    var state: String?
    var handle: String?
    func body(content: Content) -> some View { content.accessibilityValue(Beetle.repo.doing(handle, state: state) ?? "") }
}

/// A dot that breathes, drawn by the system's own compositor: it costs Beetle nothing while it goes on.
private struct Breathing: NSViewRepresentable {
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
            let a = CABasicAnimation(keyPath: "opacity")
            a.fromValue = 1; a.toValue = 0.35; a.duration = 1.1; a.autoreverses = true; a.repeatCount = .infinity
            a.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
            layer?.add(a, forKey: "breath")
        }
    }
}

struct ChatRow: View {
    var item: RailItem
    var draft: String?
    var on = false
    var action: () -> Void

    private var words: String {
        if let draft { return draft }
        if item.unfinished { return "Not deployed yet" }
        guard let last = item.last else { return item.isSilicon ? (item.accountId ?? "") : "" }
        if last.mine { return "You: \(last.text)" }
        if item.isGroup, let from = last.from { return "\(from.firstName): \(last.text)" }
        return last.text
    }

    var body: some View {
        Button(action: action) { row }
            .buttonStyle(RowPress(radius: 11))
            .background(on ? Ui.accentSubtle : .clear, in: Squircle(11))
            .accessibilityLabel("\(item.name)\(item.pin != nil ? ", pinned" : "")\(item.request ? ", new" : "")\(item.muted ? ", muted" : ""). \(draft != nil ? "Draft. " : "")\(words)\(item.unread > 0 ? ". \(item.unread) unread" : "")")
            .accessibilityAddTraits(on ? .isSelected : [])
            .modifier(DoesNow(state: item.state, handle: item.isSilicon ? item.handle : nil))
    }

    private var row: some View {
        HStack(spacing: 10) {
            Avatar(item.who, size: 40, group: item.isGroup)
                .overlay(alignment: .bottomTrailing) {
                    if item.isSilicon { StateDot(state: item.state, handle: item.handle, on: on ? Ui.accentSubtle : Ui.canvas) }
                }
            VStack(alignment: .leading, spacing: 1) {
                HStack(alignment: .firstTextBaseline, spacing: 5) {
                    Text(item.name).type(Txt.label.weight(item.unread > 0 ? 650 : 550)).lineLimit(1)
                    if item.pin != nil { PhIcon(Ph.pushPin, size: 11, tint: Ui.faint) }
                    if item.muted { PhIcon(Ph.bellSlash, size: 11, tint: Ui.faint) }
                    Spacer(minLength: 4)
                    if let time = item.last?.at {
                        Text(When.short(time)).type(Txt.tiny.color(item.unread > 0 && !item.muted ? Ui.accent : Ui.textMuted))
                            .lineLimit(1).fixedSize()
                    }
                }
                HStack(spacing: 6) {
                    if draft != nil { Text("Draft").type(Txt.small.weight(600).color(Ui.accent)).fixedSize() }
                    Text(verbatim: words.replacingOccurrences(of: "\n", with: " ")).type(Txt.small.color(item.unread > 0 ? Ui.soft : Ui.textMuted))
                        .lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
                    if item.request {
                        // It listed itself: someone on this Beetle wrote first.
                        Text("New").type(Txt.tiny.weight(600).color(Ui.accent)).padding(.horizontal, 6).padding(.vertical, 1).background(Ui.accentSubtle, in: Squircle(6))
                    }
                    if item.unread > 0 { Count(item.unread, quiet: item.muted).transition(.scale.combined(with: .opacity)) }
                }
            }
        }
        .padding(.horizontal, 10).padding(.vertical, 7)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct InvitationRow: View {
    var inv: Invitation

    var body: some View {
        HStack(spacing: 10) {
            Avatar(inv.with ?? inv.by ?? Who(id: inv.invitationId, name: inv.title), size: 34, group: inv.kind == "group")
            VStack(alignment: .leading, spacing: 0) {
                Text(inv.title).type(Txt.label).lineLimit(1)
                Text(inv.by.map { "From \($0.label)" } ?? "An invitation").type(Txt.small).lineLimit(1)
            }
            Spacer(minLength: 0)
            Btn("Join", look: .accent) { Beetle.repo.answer(inv, "accept") }
            IconBtn(Ph.x, "Decline", tint: Ui.textMuted, size: 26) { Beetle.repo.answer(inv, "decline") }
        }
        .padding(.horizontal, 10).padding(.vertical, 6)
    }
}

// ---------- found beyond the names ----------

/// What a search finds past the names in the list: people on Silicon DM, and words in any chat.
@MainActor @Observable
final class SidebarFinds {
    private(set) var people: [Who] = []
    private(set) var messages = FoundPage()
    private(set) var busy = false
    var nothing: Bool { !busy && people.isEmpty && messages.items.isEmpty }

    func look(_ q: String) async {
        guard q.count > 1 else { people = []; messages = FoundPage(); busy = false; return }
        busy = true
        try? await Task.sleep(nanoseconds: 220_000_000)
        if Task.isCancelled { return }
        let repo = Beetle.repo
        async let who: JSON? = repo.railDM ? try? await Beetle.api.get("/api/people/search?q=\(q.enc)") : nil
        async let said: JSON? = repo.features.search ? try? await Beetle.api.get(FindPaths.everywhere(q)) : nil
        let (a, b) = await (who, said)
        if Task.isCancelled { return }
        let have = Set(repo.items.compactMap(\.accountId))
        people = a?.list("items", Who.init).filter { !$0.me && !have.contains($0.id) } ?? []
        messages = b.map(FoundPage.init) ?? FoundPage()
        busy = false
    }

    func more(_ q: String) async {
        guard let older = messages.older, !busy else { return }
        busy = true
        if let j = try? await Beetle.api.get(FindPaths.everywhere(q, before: older)) { messages = messages.adding(FoundPage(j)) }
        busy = false
    }
}

private struct SidebarFound: View {
    var finds: SidebarFinds
    var q: String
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
        if !finds.messages.items.isEmpty {
            head("Messages")
            ForEach(finds.messages.items) { f in
                Button {
                    ChatModel.of(f.key).goal = ChatGoal(id: f.entry.id, entry: f.entry)
                    Beetle.nav.openChat(f.key)
                } label: { FoundLine(title: f.title, entry: f.entry, q: q).padding(.horizontal, 10).padding(.vertical, 6) }
                    .buttonStyle(RowPress(radius: 11))
            }
            if finds.messages.older != nil { Btn("Show more", look: .ghost, busy: finds.busy) { Task { await finds.more(q) } }.padding(.top, 4) }
        }
        if finds.busy && finds.messages.items.isEmpty { Dots().padding(.top, 18) }
    }

    private func head(_ t: String) -> some View {
        Text(t).type(Txt.tiny.weight(600)).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 10).padding(.top, 12).padding(.bottom, 3)
    }
}

/// A message among those found: where, when, and the words around what was looked for.
struct FoundLine: View {
    var title: String
    var entry: Entry
    var q: String

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack {
                Text(title).type(Txt.label).lineLimit(1)
                Spacer(minLength: 6)
                Text(When.short(entry.at)).type(Txt.tiny).fixedSize()
            }
            Text(Self.marked(entry.text.isBlank ? entry.label : entry.text, q)).type(Txt.small).lineLimit(2).multilineTextAlignment(.leading)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    static func marked(_ text: String, _ q: String) -> AttributedString {
        let flat = text.replacingOccurrences(of: "\n", with: " ")
        guard let at = flat.range(of: q, options: [.caseInsensitive, .diacriticInsensitive]) else { return AttributedString(String(flat.prefix(160))) }
        let from = flat.index(at.lowerBound, offsetBy: -40, limitedBy: flat.startIndex) ?? flat.startIndex
        var out = AttributedString((from > flat.startIndex ? "…" : "") + String(flat[from..<at.lowerBound]))
        var hit = AttributedString(String(flat[at]))
        hit.foregroundColor = Ui.ink
        hit.backgroundColor = Ui.amber.tint
        out += hit
        out += AttributedString(String(flat[at.upperBound...].prefix(140)))
        return out
    }
}
