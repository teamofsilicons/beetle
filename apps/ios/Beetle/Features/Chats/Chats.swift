import SwiftUI

// ---------- the list of chats ----------

struct ChatsScreen: View {
    private let api = Beetle.api
    private var repo = Beetle.repo
    private var nav: Nav { Beetle.nav }
    @State private var filter = ""
    @State private var kind = ChatsKind.all
    @State private var find = ChatsFind()
    @State private var showingHidden = false
    @Environment(\.openWindow) private var openWindow
    /// On a real keyboard, after Esc left a chat: the one in the list that Enter opens, and the arrows go on from.
    @State private var marked: String?
    @FocusState private var keys: Bool
    /// The list stays on screen beside what is open (a wide window): the open chat is marked in it.
    var beside = false

    init(beside: Bool = false) { self.beside = beside }

    private var shown: [RailItem] {
        let q = filter.trimmingCharacters(in: .whitespaces).lowercased()
        let items = kind == .all ? repo.items : repo.items.filter(kind.has)
        if q.isEmpty { return items }
        return items.filter { $0.title.lowercased().contains(q) || ($0.accountId ?? "").lowercased().contains(q) }
    }

    /// People who wrote first and wait for an answer.
    private var waiting: Int { repo.invitations.count { $0.kind == "request" } + repo.items.count(where: \.request) + SiliconAsks.shared.waiting.count }

    var body: some View {
        let pins = shown.filter { $0.pin != nil }
        ScrollViewReader { to in list(pins).modifier(ListKeys(marked: $marked, keys: $keys, chats: { (pins + shown.filter { $0.pin == nil }).map(\.key) }, to: to)) }
    }

    private func list(_ pins: [RailItem]) -> some View {
        List {
            AppUpdateBanner().plain()
            if repo.needsHome, !FirstThing.due {
                Button { nav.home() } label: {
                    HStack(spacing: 12) {
                        PhIcon(Ph.houseSimple, size: 22, tint: Ui.accent)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(repo.homeHasAccounts ? "Sign in to your AI accounts" : "Connect an AI account").type(Txt.label.color(Ui.accentStrong))
                            Text("So your silicons have something to think with").type(Txt.small.color(Ui.accentStrong.opacity(0.75)))
                        }
                        Spacer(minLength: 0)
                        PhIcon(Ph.caretRight, size: 16, tint: Ui.accent)
                    }
                    .padding(14)
                    .background(Ui.accentSubtle, in: Shapes.container)
                }
                .buttonStyle(.plain)
                .plain(insets: EdgeInsets(top: 8, leading: 14, bottom: 8, trailing: 14))
            }
            if repo.items.count > 1 || !repo.invitations.isEmpty || waiting > 0 {
                Pills(items: ChatsKind.allCases.map { ($0, $0 == .requests && waiting > 0 ? "\($0.label) \(waiting)" : $0.label) }, on: $kind)
                    .plain()
            }
            if filter.isEmpty {
                if kind == .requests { ForEach(SiliconAsks.shared.waiting) { SiliconAskRow(ask: $0).plain() }; requests; SiliconAskBlocked().plain() } else if kind == .all { invitations }
            }
            ForEach(pins) { item in row(item) }
                .onMove { from, to in
                    guard let i = from.first, pins.indices.contains(i) else { return }
                    let j = to > i ? to - 1 : to
                    if pins.indices.contains(j), i != j { repo.pin(pins[i], true, target: pins[j]) }
                }
                .moveDisabled(!filter.isEmpty || kind != .all || pins.count < 2)
            ForEach(shown.filter { $0.pin == nil }) { item in row(item) }
            if repo.railLoaded && repo.items.isEmpty && FirstThing.due && !beside {
                FirstThing { nav.go(.newChat) }.frame(maxWidth: .infinity).padding(.top, 72).plain()
            } else if repo.railLoaded && repo.items.isEmpty && FirstThing.due {
                Text("No chats yet").type(Txt.small).frame(maxWidth: .infinity).padding(.top, 48).plain()
            } else if repo.railLoaded && repo.items.isEmpty {
                Empty(Ph.chatCircle, "No chats yet", "Start one with a silicon or a person.") {
                    HStack(spacing: 8) {
                        Btn("New chat", look: .primary, icon: Ph.plus) { nav.go(.newChat) }
                        // Members have a Home here and make silicons; a guest talks to the ones they were invited to.
                        if repo.me?.can.make == true { Btn("New silicon", look: .secondary, icon: Ph.plus) { nav.go(.newSilicon(resume: nil)) } }
                    }
                }
                .padding(.top, 40)
              .plain()
            } else if filter.isEmpty && shown.isEmpty && kind != .all && (kind != .requests || waiting == 0) {
                Text(kind.none).type(Txt.small).frame(maxWidth: .infinity).padding(.top, 40).plain()
            }
            if !filter.isEmpty && kind != .requests { ChatsFoundRows(find: find) }
            if !filter.isEmpty && shown.isEmpty && !repo.items.isEmpty && !find.busy && find.page?.items.isEmpty != false {
                Text("Nothing with “\(filter)”").type(Txt.small).frame(maxWidth: .infinity).padding(.top, 40).plain()
            }
            if let err = repo.railError, repo.items.isEmpty {
                Text(err).type(Txt.small.color(Ui.warning)).padding(18).plain()
            }
        }
        .listStyle(.plain)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 0) {
                if !nav.finding { CountedCard(seen: Beetle.foreground && !Beetle.calls.busy && (beside || nav.path.isEmpty)).background(Ui.canvas) }
                UsageFoot()
            }
        }
        .scrollContentBackground(.hidden)
        .background(Ui.canvas)
        .environment(\.defaultMinListRowHeight, 1)
        // In an organization its name stands there: whose chats these are.
        .navigationTitle(repo.me?.org?.name ?? "Chats")
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $filter, isPresented: Binding(get: { nav.finding }, set: { nav.finding = $0 }), placement: .navigationBarDrawer(displayMode: .always), prompt: repo.features.search ? "Search chats and messages" : "Search")
        .autocorrectionDisabled()
        .task(id: filter) { await find.look(filter) }
        .refreshable {
            async let a: Void = repo.loadRail()
            async let b: Void = repo.loadInbox()
            async let c: HomeView? = repo.loadHome()
            async let d: Void = SiliconAsks.shared.load()
            _ = await (a, b, c, d)
        }
        // The last one answered: back to the chats.
        .onChange(of: waiting) { _, n in if n == 0, kind == .requests { withAnimation(.snappy(duration: 0.22)) { kind = .all } } }
        .sheet(isPresented: $showingHidden) {
            NavigationStack {
                List(repo.hidden) { item in
                    HStack {
                        ChatRow(item: item, draft: repo.draftPreview(for: item))
                        Btn("Restore", look: .accent) { repo.setHidden(item, false) }
                    }
                    .listRowInsets(EdgeInsets(top: 0, leading: 0, bottom: 0, trailing: 14))
                }
                .listStyle(.plain)
                .navigationTitle("Hidden chats")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { Button("Done") { showingHidden = false } }
                .overlay { if repo.hidden.isEmpty { Text("No hidden chats").type(Txt.small) } }
            }
        }
        .toolbar {
            ToolbarItem(placement: .topBarLeading) { AccountButton() }
            ToolbarItemGroup(placement: .topBarTrailing) {
                if pins.count > 1 && filter.isEmpty { EditButton() }
                Button { Feel.tap(); nav.go(.settings) } label: { PhIcon(Ph.gearSix, size: 21) }.accessibilityLabel("Settings")
                if repo.railDM || repo.me?.can.make == true || !repo.hidden.isEmpty {
                    Menu {
                        if repo.railDM {
                            Button { nav.go(.newChat) } label: { Label("New chat", systemImage: "message") }
                            Button { nav.go(.newGroup) } label: { Label("New group", systemImage: "person.3") }
                        }
                        if repo.me?.can.make == true {
                            Button { nav.go(.newSilicon(resume: nil)) } label: { Label("New silicon", systemImage: "sparkles") }
                        }
                        if !repo.hidden.isEmpty {
                            Divider()
                            Button { showingHidden = true } label: { Label("Hidden chats", systemImage: "eye.slash") }
                        }
                    } label: { PhIcon(Ph.plus, size: 21) }
                    .accessibilityLabel("New")
                }
            }
        }
    }

    /// Someone who isn't a contact wrote: their chat can be read before it is answered, and they
    /// aren't told. One Silicon DM holds back shows what it says of it right here.
    private var requests: some View {
        ForEach(repo.invitations.filter { $0.kind == "request" }) { inv in
            if let item = inv.item {
                Button { nav.openChat(item.key) } label: { ChatRow(item: item) }
                    .buttonStyle(RowPress()).hoverEffect(.highlight)
                    .listRowInsets(EdgeInsets()).listRowSeparator(.hidden)
                    .swipeActions(edge: .leading) { Button { Feel.tap(); repo.answer(inv, "accept") } label: { Label("Accept", systemImage: "checkmark") }.tint(Ui.accent) }
                    .swipeActions(edge: .trailing) { Button { Feel.tap(); repo.answer(inv, "decline") } label: { Label("Decline", systemImage: "xmark") }.tint(Ui.secondary) }
                    .contextMenu {
                        Button { repo.answer(inv, "accept") } label: { Label("Accept", systemImage: "checkmark") }
                        Button(role: .destructive) { repo.answer(inv, "decline") } label: { Label("Decline", systemImage: "xmark") }
                    }
            } else { RequestRow(inv: inv).plain(insets: EdgeInsets(top: 12, leading: 14, bottom: 12, trailing: 14)) }
        }
    }

    @ViewBuilder private var invitations: some View {
        let asked = repo.invitations.count { $0.kind == "request" } + SiliconAsks.shared.waiting.count, waiting = repo.invitations.filter { $0.kind != "request" }
        if asked > 0 {
            Button { withAnimation(.snappy(duration: 0.22)) { kind = .requests } } label: {
                HStack(spacing: 10) {
                    PhIcon(Ph.chatCircle, size: 20, tint: Ui.accent)
                    Text("Requests").type(Txt.label.color(Ui.accentStrong))
                    Spacer()
                    Text("\(asked)").type(Txt.tiny.weight(600).color(Ui.accentStrong))
                        .padding(.horizontal, 8).padding(.vertical, 3).background(Ui.accentSubtle, in: Shapes.avatar)
                    PhIcon(Ph.caretRight, size: 14, tint: Ui.faint)
                }
                .frame(minHeight: 44).padding(.horizontal, 16).contentShape(Rectangle())
            }
            .buttonStyle(RowPress())
          .plain()
        }
        if !waiting.isEmpty {
            SectionLabel("Invitations").plain(insets: EdgeInsets(top: 0, leading: 14, bottom: 0, trailing: 14))
            ForEach(waiting) { inv in InvitationRow(inv: inv).plain() }
        }
    }

    private func row(_ item: RailItem) -> some View {
        Button { nav.openSilicon(item.key, unfinished: item.unfinished) } label: {
            ChatRow(item: item, draft: repo.draftPreview(for: item), on: open(item) || marked == item.key)
        }
            .buttonStyle(RowPress())
            .listRowInsets(EdgeInsets()).listRowSeparator(.hidden)
            .listRowBackground(open(item) || marked == item.key ? AnyView(Shapes.container.fill(Ui.pressed).padding(.horizontal, Paper.gap).padding(.vertical, 1)) : AnyView(Color.clear))
            .id(item.key)
            .hoverEffect(.highlight)
            .swipeActions(edge: .leading, allowsFullSwipe: true) {
                if item.unread > 0 {
                    Button { markRead(item) } label: { Label("Read", systemImage: "checkmark.message") }.tint(Ui.accent)
                }
            }
            .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                if !item.unfinished {
                    Button { Feel.tap(); repo.mute(item.key, !item.muted) } label: {
                        Label(item.muted ? "Unmute" : "Mute", systemImage: item.muted ? "bell" : "bell.slash")
                    }
                    .tint(Ui.secondary)
                }
            }
            .contextMenu {
                Button { repo.pin(item, item.pin == nil) } label: {
                    Label(item.pin == nil ? "Pin to top" : "Unpin", systemImage: item.pin == nil ? "pin" : "pin.slash")
                }
                Button { repo.setHidden(item, true) } label: { Label("Hide from Beetle", systemImage: "eye.slash") }
                if item.unread > 0 { Button { markRead(item) } label: { Label("Mark as read", systemImage: "checkmark.message") } }
                if !item.unfinished {
                    Button { repo.mute(item.key, !item.muted) } label: { Label(item.muted ? "Unmute" : "Mute", systemImage: item.muted ? "bell" : "bell.slash") }
                }
                if !item.unfinished { Button { nav.go(.info(item.key)) } label: { Label("Info", systemImage: "info.circle") } }
                if !item.unfinished, Windows.several { Button { openWindow(id: "chat", value: ChatWindow.Given.shared.add(NamedChat(item.key, of: repo.owner).name)) } label: { Label("Open in new window", systemImage: "macwindow.badge.plus") } }
            }
    }

    /// In the wide layout: this chat is the one open beside the list.
    private func open(_ item: RailItem) -> Bool {
        guard beside, let first = nav.path.first else { return false }
        return first == .chat(item.key) || first == .newSilicon(resume: String(item.key.dropFirst(2))) && item.unfinished
    }

    private func markRead(_ item: RailItem) {
        repo.readHere(item.key)
        Task { _ = try? await api.get("\(chatPath(item.key))/chat") }
    }
}

/// The list's keys on a real keyboard, from the chat that Esc left until one is opened or something else has them. (The system's own
/// way through a list with the keys is there only when a setting of iPadOS is on.)
private struct ListKeys: ViewModifier {
    @Binding var marked: String?
    var keys: FocusState<Bool>.Binding
    var chats: () -> [String]
    var to: ScrollViewProxy
    private var nav: Nav { Beetle.nav }

    func body(content: Content) -> some View {
        content
            .focusable(marked != nil).focusEffectDisabled().focused(keys)
            .onKeyPress(keys: [.upArrow, .downArrow], phases: [.down, .repeat]) { p in
                guard p.modifiers.isDisjoint(with: [.command, .option, .control]), let now = marked, let next = Nav.step(now, in: chats(), by: p.key == .downArrow ? 1 : -1) else { return .ignored }
                marked = next
                to.scrollTo(next)
                return .handled
            }
            .onKeyPress(.return) {
                guard let k = marked, let item = Beetle.repo.item(k) else { return .ignored }
                nav.openSilicon(k, unfinished: item.unfinished)
                return .handled
            }
            .onChange(of: nav.left, initial: true) { _, key in
                guard let key else { return }
                nav.left = nil
                let all = chats()
                marked = all.contains(key) ? key : all.first
                // (Once it can have them: it takes them only while a chat is marked, and after the chat's page is gone.)
                Task { @MainActor in
                    for _ in 0..<12 where marked != nil && !keys.wrappedValue { keys.wrappedValue = true; try? await Task.sleep(for: .milliseconds(60)) }
                    if !keys.wrappedValue { marked = nil }
                }
            }
            .onChange(of: keys.wrappedValue) { _, on in if !on { marked = nil } }
            .onChange(of: nav.path) { _, p in if !p.isEmpty { marked = nil } }
    }
}

extension View {
    /// A row of a plain list with nothing of the list's own around it.
    func plain(insets: EdgeInsets = EdgeInsets()) -> some View {
        listRowInsets(insets).listRowSeparator(.hidden).listRowBackground(Color.clear)
    }
}

struct ChatRow: View {
    var item: RailItem
    var draft: String?
    /// It is open beside the list, or the keys are on it.
    var on = false

    private var words: String {
        if let draft { return draft }
        if item.unfinished { return "Not deployed yet" }
        guard let last = item.last else { return item.isSilicon ? (item.accountId ?? "") : "" }
        if last.mine { return "You: \(last.text)" }
        if item.isGroup, let from = last.from { return "\(from.firstName): \(last.text)" }
        return last.text
    }

    var body: some View {
        HStack(spacing: 12) {
            Avatar(item.who, size: 46, group: item.isGroup)
                .overlay(alignment: .bottomTrailing) {
                    if item.isSilicon { StateDot(handle: item.handle, state: item.state, on: on ? Ui.pressed : Ui.canvas) }
                }
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline) {
                    Text(item.name).type(Txt.label.size(16).weight(item.unread > 0 ? 650 : 550)).lineLimit(1)
                    if item.isGroup { CallGoingMark(key: item.key, size: 14) }
                    if item.pin != nil { PhIcon(Ph.pushPin, size: 13, tint: Ui.faint) }
                    if item.muted {
                        PhIcon(Ph.bellSlash, size: 13, tint: Ui.faint).transition(.scale.combined(with: .opacity)).accessibilityHidden(true)
                    }
                    Spacer(minLength: 6)
                    if let time = item.last?.at {
                        Text(When.short(time)).type(Txt.tiny.size(12).color(item.unread > 0 && !item.muted ? (on ? Ui.accentStrong : Ui.accent) : on ? Ui.secondary : Ui.textMuted))
                            .lineLimit(1).fixedSize(horizontal: true, vertical: false)
                    }
                }
                HStack(alignment: .top, spacing: 8) {
                    HStack(alignment: .firstTextBaseline, spacing: 5) {
                        if draft != nil {
                            Text("Draft").type(Txt.small.size(14).color(Ui.accentStrong).weight(600))
                                .fixedSize(horizontal: true, vertical: false)
                        } else if item.last?.call == true { ChatMissedMark(size: 14) }
                        Text(verbatim: words).type(Txt.small.size(14).color(item.unread > 0 ? Ui.soft : on ? Ui.secondary : Ui.textMuted))
                            .lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
                    }
                    if item.request && item.unread == 0 {
                        // It listed itself: someone on this Beetle wrote first.
                        Text("New").type(Txt.tiny.color(Ui.accentStrong).weight(600))
                            .padding(.horizontal, 6).padding(.vertical, 2)
                            .background(Ui.accentSubtle, in: Squircle(6))
                    }
                    if item.unread > 0 {
                        Text(item.unread > 99 ? "99+" : "\(item.unread)").type(Txt.tiny.color(.white).weight(600))
                            .padding(.horizontal, 7).padding(.vertical, 2)
                            // A muted chat's count is grey: it is not what the app's badge says.
                            .background(item.muted ? Ui.faint : Ui.accent, in: Shapes.avatar)
                            .transition(.scale.combined(with: .opacity))
                    }
                }
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 7)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(item.name)\(item.isGroup && Beetle.calls.going(item.key) != nil ? ", on a call" : "")\(item.pin != nil ? ", pinned" : "")\(item.request ? ", new" : "")\(item.muted ? ", muted" : ""). \(draft != nil ? "Draft. " : "")\(words)\(item.unread > 0 ? ". \(item.unread) unread" : "")")
    }
}

private struct RequestRow: View {
    let inv: Invitation
    @State private var expanded = false

    var body: some View {
        let sender = inv.sender
        let excerpt = inv.excerpt
        let more = excerpt != inv.requestText
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                Avatar(sender, size: 44)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: sender.name.nilIfBlank ?? inv.title).type(Txt.label)
                    Text(verbatim: sender.id.nilIfBlank ?? "Account ID unavailable").type(Txt.small)
                }
                Spacer(minLength: 0)
                Text(When.short(inv.at)).type(Txt.tiny).fixedSize()
            }
            VStack(alignment: .leading, spacing: 5) {
                if inv.isHistory {
                    let time = When.exact(inv.previewAt)
                    Text(time.map { "Last message · \($0)" } ?? "Last message").type(Txt.tiny.weight(600))
                }
                Text(verbatim: expanded ? inv.requestText : excerpt + (more ? "…" : ""))
                    .type(Txt.body.color(inv.preview == nil ? Ui.textMuted : Ui.ink))
                    .lineLimit(nil).fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if more {
                    Button { expanded.toggle() } label: {
                        Text(expanded ? "Show less" : "Read full message").type(Txt.label.color(Ui.accentStrong))
                            .padding(.vertical, 5)
                    }.buttonStyle(.plain)
                }
            }
            HStack(spacing: 10) {
                Btn("Accept", look: .accent, stretch: true) { answer("accept") }
                Btn("Decline", look: .secondary, stretch: true) { answer("decline") }
            }
        }
    }

    private func answer(_ action: String) {
        Feel.tap()
        Beetle.repo.answer(inv, action)
    }
}

private struct InvitationRow: View {
    var inv: Invitation
    @State private var busy = false

    var body: some View {
        HStack(spacing: 12) {
            Avatar(inv.with ?? inv.by ?? Who(id: inv.invitationId, name: inv.title), size: 44, group: inv.kind == "group")
            VStack(alignment: .leading, spacing: 1) {
                Text(inv.title).type(Txt.label).lineLimit(1)
                Text(inv.by.map { "From \($0.label)" } ?? "An invitation").type(Txt.small).lineLimit(1)
            }
            Spacer(minLength: 0)
            Btn("Join", look: .accent, busy: busy) { answer("accept") }
            IconBtn(Ph.x, "Decline", tint: Ui.textMuted) { answer("decline") }
        }
        .padding(.horizontal, 14).padding(.vertical, 8)
    }

    /// Shown the moment it is pressed: the invitation goes, and comes back if Beetle refuses.
    private func answer(_ a: String) {
        Feel.tap()
        Beetle.repo.answer(inv, a)
    }
}

// ---------- a new chat ----------

struct NewChatScreen: View {
    private let api = Beetle.api
    private let group: Bool
    private var title: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var ready: Bool { !picked.isEmpty && (!group || picked.count > 1 || !title.isEmpty) && title.count <= 120 }

    private var repo = Beetle.repo
    private var nav: Nav { Beetle.nav }
    @State private var picked: [Who] = []
    @State private var name = ""
    @State private var busy = false

    /// Written out: before Swift 6.4 a private property with a value makes the one Swift writes private too.
    init(group: Bool = false) { self.group = group }

    var body: some View {
        PeoplePicker(picked: $picked, unfinished: true) {
            if group {
                Field($name, "Group name", icon: Ph.usersThree)
                Text("Name the group or choose at least two people.").type(Txt.tiny)
            }
        } below: {
            if !group && picked.count > 1 { Field($name, "Group name (optional)", icon: Ph.usersThree) }
        } first: {
            if !group && repo.me?.can.make == true {
                Button { nav.go(.newSilicon(resume: nil)) } label: {
                    HStack(spacing: 12) {
                        PhIcon(Ph.plus, size: 18, tint: Ui.soft).frame(width: 40, height: 40).background(Ui.muted, in: Shapes.avatar)
                        Text("New silicon").type(Txt.label)
                        Spacer()
                        PhIcon(Ph.caretRight, size: 16, tint: Ui.faint)
                    }
                    .padding(.horizontal, 14).padding(.vertical, 8)
                }
                .buttonStyle(RowPress())
            }
        }
        .navigationTitle(group ? "New group" : "New chat")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button(action: start) {
                    if busy { ProgressView() } else { Text(group ? "Create" : picked.count > 1 ? "Start group" : "Start").type(Txt.label.color(ready ? Ui.accent : Ui.faint).weight(600)) }
                }
                .disabled(!ready || busy)
            }
        }
    }

    private func start() {
        guard ready, !busy else { return }
        // One of the carbon's own silicons here already has its chat.
        if !group, picked.count == 1, let mine = repo.items.first(where: { $0.isSilicon && $0.accountId == picked[0].id }) {
            if mine.unfinished { nav.openSilicon(mine.key, unfinished: true) } else { nav.openChat(mine.key) }
            return
        }
        busy = true
        Task {
            do {
                let chat = try await api.post("/api/chats", .of(["members": picked.map(\.id), "title": (group || picked.count > 1) && !title.isEmpty ? title : nil]))
                guard let cid = chat.so("id") else { throw ApiError(status: 500, code: "no_chat", message: "That chat couldn’t be started.") }
                await repo.loadRail()
                nav.openChat("c:\(cid)")
            } catch { Toast.show(error.saying) }
            busy = false
        }
    }
}

/// A search field, who was picked, and the silicons and people to pick from.
struct PeoplePicker<Above: View, Below: View, First: View>: View {
    @Binding var picked: [Who]
    /// Not offered, by their ids; and how many can be picked.
    var without: Set<String> = []
    var most = Int.max
    /// Silicons that are still being made are in it too.
    var unfinished = false
    @ViewBuilder var above: () -> Above
    @ViewBuilder var below: () -> Below
    /// Before everybody else, while nothing is typed or picked.
    @ViewBuilder var first: () -> First
    @State private var q = ""
    @State private var found: [Who] = []

    private var silicons: [Who] { Beetle.repo.items.filter { $0.isSilicon && (unfinished || !$0.unfinished) && !without.contains($0.who.id) }.map(\.who) }
    /// Before anything is typed, the carbon's own silicons are in the list above this one.
    private var others: [Who] {
        let above = q.isBlank ? Set(silicons.map(\.id)) : []
        return found.filter { !without.contains($0.id) && !above.contains($0.id) }
    }

    var body: some View {
        VStack(spacing: 0) {
            VStack(spacing: 10) {
                above()
                Field($q, "Name or id (c:ana, si:scout)", icon: Ph.magnifyingGlass, submit: .search)
                    .textInputAutocapitalization(.never)
                if !picked.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(picked) { w in
                                Button { toggle(w) } label: {
                                    HStack(spacing: 6) {
                                        Avatar(w, size: 22)
                                        Text(w.firstName).type(Txt.small.color(Ui.accentStrong))
                                    }
                                    .padding(.leading, 4).padding(.trailing, 10).padding(.vertical, 4)
                                    .background(Ui.accentSubtle, in: Shapes.avatar)
                                }
                                .buttonStyle(.plain)
                                .transition(.scale.combined(with: .opacity))
                                .accessibilityLabel("Remove \(w.label)")
                            }
                        }
                    }
                }
                below()
            }
            .padding(.horizontal, 14).padding(.vertical, 10)
            .frame(maxWidth: 680)
            .animation(.snappy(duration: 0.25), value: picked)
            ScrollView {
                LazyVStack(spacing: 0) {
                    if q.isBlank && picked.isEmpty { first() }
                    if q.isBlank && !silicons.isEmpty {
                        SectionLabel("Your silicons").padding(.horizontal, 14)
                        ForEach(silicons, content: row)
                    }
                    if !others.isEmpty { SectionLabel(q.isBlank ? "People you know" : "Found").padding(.horizontal, 14) }
                    ForEach(others, content: row)
                }
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .background(Ui.background)
        .task(id: q) {
            try? await Task.sleep(nanoseconds: 200_000_000)
            if Task.isCancelled { return }
            let got = await FindPeople.search(q)
            if !Task.isCancelled { found = got }
        }
    }

    private func row(_ w: Who) -> some View {
        let on = picked.contains { $0.id == w.id }
        return PersonRow(who: w, on: on) { toggle(w) }.disabled(!on && picked.count >= most)
    }

    private func toggle(_ w: Who) {
        Feel.tick()
        if let i = picked.firstIndex(where: { $0.id == w.id }) { picked.remove(at: i) } else if picked.count < most { picked.append(w); q = "" }
    }
}

extension PeoplePicker where Above == EmptyView, Below == EmptyView, First == EmptyView {
    init(picked: Binding<[Who]>, without: Set<String>, most: Int) {
        self.init(picked: picked, without: without, most: most) { EmptyView() } below: { EmptyView() } first: { EmptyView() }
    }
}

struct PersonRow: View {
    var who: Who
    var on: Bool
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Avatar(who, size: 40)
                VStack(alignment: .leading, spacing: 1) {
                    Text(who.label).type(Txt.label).lineLimit(1)
                    Text(who.id).type(Txt.small).lineLimit(1)
                }
                Spacer(minLength: 0)
                ZStack {
                    Circle().fill(on ? Ui.accent : .clear)
                    Circle().strokeBorder(on ? Ui.accent : Ui.borderStrong, lineWidth: 1.5)
                    if on { PhIcon(Ph.check, size: 13, tint: .white).transition(.scale) }
                }
                .frame(width: 22, height: 22)
                .animation(.snappy(duration: 0.18), value: on)
            }
            .padding(.horizontal, 14).padding(.vertical, 8)
        }
        .buttonStyle(RowPress())
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}
