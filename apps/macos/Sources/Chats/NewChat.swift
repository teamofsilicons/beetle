import SwiftUI

/// Starting a chat with one person or silicon, or a group.
struct NewChat: View {
    var group: Bool
    @Environment(\.dismiss) private var dismiss
    @State private var picked: [Who] = []
    @State private var name = ""
    @State private var busy = false
    @FocusState private var searching: Bool

    init(group: Bool) { self.group = group }

    private var title: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var many: Bool { group || picked.count > 1 }
    private var ready: Bool { !picked.isEmpty && (!group || picked.count > 1 || !title.isEmpty) && title.count <= 120 }

    var body: some View {
        VStack(spacing: 0) {
            SheetTitle(group ? "New group" : "New chat") { dismiss() }.padding(.top, 16)
            PeoplePicker(picked: $picked, searching: $searching) {
                if many { Field($name, group ? "Group name" : "Group name (optional)", icon: Ph.usersThree) }
            }
            HStack {
                Spacer()
                Btn("Cancel", look: .ghost) { dismiss() }.keyboardShortcut(.cancelAction)
                Btn(many ? "Create group" : "Start chat", look: .accent, busy: busy) { start() }.disabled(!ready).keyboardShortcut(.defaultAction)
            }
            .padding(.horizontal, 20).padding(.vertical, 12)
            .overlay(alignment: .top) { Ui.border.frame(height: 1) }
        }
        .sheetSize(width: 440, height: group ? 520 : 480)
        .background(Ui.background)
        .onAppear { searching = true }
    }

    private func start() {
        guard ready, !busy else { return }
        busy = true
        Task {
            if await StartChat.with(picked, title: many ? title.nilIfBlank : nil, group: group) { dismiss() }
            busy = false
        }
    }
}

/// A search field, who was picked, and the silicons and people to pick from: as tall as there is room.
struct PeoplePicker<Above: View>: View {
    @Binding var picked: [Who]
    @FocusState.Binding var searching: Bool
    /// Not offered, by their ids; and how many can be picked.
    var without: Set<String> = []
    var most = Int.max
    @ViewBuilder var above: () -> Above
    @State private var q = ""
    @State private var found: [Who] = []

    private var mine: [Who] { Beetle.repo.items.filter { $0.isSilicon && !$0.unfinished && !without.contains($0.who.id) }.map(\.who) }
    private var others: [Who] { found.filter { !without.contains($0.id) } }

    var body: some View {
        VStack(spacing: 0) {
            VStack(spacing: 8) {
                above()
                Field($q, "Name or id", icon: Ph.magnifyingGlass) { if let first = others.first ?? mine.first(where: match) { toggle(first) } }
                    .focused($searching)
                if !picked.isEmpty {
                    // (Many of them scroll: the list keeps its room.)
                    ScrollView {
                        FlowRow(spacing: 6) {
                            ForEach(picked) { w in
                                Button { toggle(w) } label: {
                                    HStack(spacing: 5) {
                                        Avatar(w, size: 18)
                                        Text(w.firstName).type(Txt.small.color(Ui.accent))
                                        PhIcon(Ph.x, size: 10, tint: Ui.accent)
                                    }
                                    .padding(.leading, 4).padding(.trailing, 8).padding(.vertical, 3)
                                    .background(Ui.accentSubtle, in: Shapes.avatar)
                                }
                                .buttonStyle(PlainPress())
                                .accessibilityLabel("Remove \(w.label)")
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .defaultScrollAnchor(.bottom).scrollBounceBehavior(.basedOnSize)
                    .frame(maxHeight: 84).fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(.horizontal, 20)
            .animation(.snappy(duration: 0.2), value: picked)
            ScrollView {
                LazyVStack(spacing: 0) {
                    let silicons = mine.filter(match)
                    if !silicons.isEmpty {
                        head("Your silicons")
                        ForEach(silicons, content: row)
                    }
                    let people = others.filter { w in !silicons.contains { $0.id == w.id } }
                    if !people.isEmpty {
                        head(q.isBlank ? "People you know" : "Found")
                        ForEach(people, content: row)
                    }
                }
                .padding(.horizontal, 12).padding(.bottom, 8)
            }
            .frame(maxHeight: .infinity)
        }
        .task(id: q) {
            try? await Task.sleep(nanoseconds: 200_000_000)
            if Task.isCancelled { return }
            let got = await FindPeople.search(q)
            if !Task.isCancelled { found = got }
        }
    }

    private func row(_ w: Who) -> some View {
        PersonRow(who: w, on: on(w)) { toggle(w) }.disabled(!on(w) && picked.count >= most)
    }
    private func head(_ t: String) -> some View {
        Text(t).type(Txt.tiny.weight(600)).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 8).padding(.top, 12).padding(.bottom, 3)
    }
    private func on(_ w: Who) -> Bool { picked.contains { $0.id == w.id } }
    private func match(_ w: Who) -> Bool {
        let v = q.trimmingCharacters(in: .whitespaces).lowercased()
        return v.isEmpty || w.label.lowercased().contains(v) || w.id.lowercased().contains(v)
    }

    private func toggle(_ w: Who) {
        if let i = picked.firstIndex(where: { $0.id == w.id }) { picked.remove(at: i) } else if picked.count < most { picked.append(w); q = "" }
    }
}

extension PeoplePicker where Above == EmptyView {
    init(picked: Binding<[Who]>, searching: FocusState<Bool>.Binding, without: Set<String>, most: Int) {
        self.init(picked: picked, searching: searching, without: without, most: most) { EmptyView() }
    }
}

@MainActor
enum StartChat {
    /// Opens the chat with these, making it when there is none.
    @discardableResult
    static func with(_ who: [Who], title: String? = nil, group: Bool = false) async -> Bool {
        let repo = Beetle.repo
        // One of the carbon's own silicons here already has its chat.
        if !group, who.count == 1, let mine = repo.items.first(where: { $0.accountId == who[0].id && !$0.isGroup }) { Beetle.nav.open(mine); return true }
        do {
            let chat = try await Beetle.api.post("/api/chats", .of(["members": who.map(\.id), "title": title]))
            guard let cid = chat.so("id") else { throw ApiError(status: 500, code: "no_chat", message: "That chat couldn’t be started.") }
            await repo.loadRail()
            Beetle.nav.openChat("c:\(cid)")
            return true
        } catch { Toast.show(error.saying); return false }
    }
}

struct PersonRow: View {
    var who: Who
    var on: Bool
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Avatar(who, size: 32)
                VStack(alignment: .leading, spacing: 0) {
                    Text(who.label).type(Txt.label).lineLimit(1)
                    Text(who.id).type(Txt.small).lineLimit(1)
                }
                Spacer(minLength: 0)
                Tick(on: on)
            }
            .padding(.horizontal, 8).padding(.vertical, 6)
        }
        .buttonStyle(RowPress(radius: 10))
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

struct Tick: View {
    var on: Bool
    var body: some View {
        ZStack {
            Circle().fill(on ? Ui.accentFill : .clear)
            Circle().strokeBorder(on ? Ui.accentFill : Ui.borderStrong, lineWidth: 1.5)
            if on { PhIcon(Ph.check, size: 11, tint: .white).transition(.scale) }
        }
        .frame(width: 18, height: 18)
        .animation(.snappy(duration: 0.18), value: on)
    }
}

/// Things side by side that go on to the next line when there is no room.
struct FlowRow: Layout {
    var spacing: CGFloat = 6
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { place(subviews, proposal.width ?? .infinity).size }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (v, p) in zip(subviews, place(subviews, bounds.width).at) { v.place(at: CGPoint(x: bounds.minX + p.x, y: bounds.minY + p.y), proposal: .unspecified) }
    }
    private func place(_ views: Subviews, _ width: CGFloat) -> (size: CGSize, at: [CGPoint]) {
        var x: CGFloat = 0, y: CGFloat = 0, line: CGFloat = 0, most: CGFloat = 0
        var at: [CGPoint] = []
        for v in views {
            let s = v.sizeThatFits(.unspecified)
            if x > 0 && x + s.width > width { x = 0; y += line + spacing; line = 0 }
            at.append(CGPoint(x: x, y: y))
            x += s.width + spacing
            line = max(line, s.height)
            most = max(most, x - spacing)
        }
        return (CGSize(width: most, height: y + line), at)
    }
}

/// Who asks to talk. Only what the inbox says is read here: opening the chat itself would tell them it was read.
struct RequestsList: View {
    @Environment(\.dismiss) private var dismiss
    private let repo = Beetle.repo

    var body: some View {
        let waiting = repo.invitations.filter { $0.kind == "request" }, asks = SiliconAsks.shared.waiting
        SheetTitle("Requests") { dismiss() }
        ForEach(asks) { SiliconAskRow(ask: $0).padding(.horizontal, 10) }
        if waiting.isEmpty && asks.isEmpty { Text("Nobody is waiting").type(Txt.small).padding(28) }
        ForEach(waiting) { inv in
            RequestRow(inv: inv).padding(.horizontal, 20).padding(.vertical, 12)
            if inv.id != waiting.last?.id { Ui.border.frame(height: 1).padding(.horizontal, 20) }
        }
    }
}

private struct RequestRow: View {
    let inv: Invitation
    @State private var expanded = false

    var body: some View {
        let sender = inv.sender
        let excerpt = inv.excerpt
        let more = excerpt != inv.requestText
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                Avatar(sender, size: 38)
                VStack(alignment: .leading, spacing: 0) {
                    Text(verbatim: sender.name.nilIfBlank ?? inv.title).type(Txt.label)
                    Text(verbatim: sender.id.nilIfBlank ?? "No account id").type(Txt.small)
                }
                Spacer(minLength: 0)
                Text(When.short(inv.at)).type(Txt.tiny).fixedSize()
            }
            if inv.isHistory { Text(When.exact(inv.previewAt).map { "Last message · \($0)" } ?? "Last message").type(Txt.tiny.weight(600)) }
            Text(verbatim: expanded ? inv.requestText : excerpt + (more ? "…" : ""))
                .type(Txt.body.color(inv.preview == nil ? Ui.textMuted : Ui.ink))
                .fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: 8) {
                Btn("Accept", look: .accent) { Beetle.repo.answer(inv, "accept") }
                Btn("Decline", look: .secondary) { Beetle.repo.answer(inv, "decline") }
                Spacer()
                if more { Btn(expanded ? "Show less" : "Read all", look: .ghost) { expanded.toggle() } }
            }
        }
    }
}

struct HiddenChats: View {
    @Environment(\.dismiss) private var dismiss
    private let repo = Beetle.repo

    var body: some View {
        SheetTitle("Hidden chats") { dismiss() }
        if repo.hidden.isEmpty { Text("No hidden chats").type(Txt.small).padding(28) }
        ForEach(repo.hidden) { item in
            HStack(spacing: 10) {
                Avatar(item.who, size: 34, group: item.isGroup)
                Text(item.name).type(Txt.label).lineLimit(1)
                Spacer()
                Btn("Show again", look: .secondary) { repo.setHidden(item, false) }
            }
            .padding(.horizontal, 20).padding(.vertical, 6)
        }
    }
}

/// What was handed to Beetle, waiting for the chat it goes to. It goes into the draft: nothing is sent.
struct GiveTo: View {
    @Environment(\.dismiss) private var dismiss
    private let repo = Beetle.repo
    private let handed = Handed.shared
    @State private var q = ""
    @FocusState private var searching: Bool

    private var shown: [RailItem] {
        let v = q.trimmingCharacters(in: .whitespaces).lowercased()
        let sends = Beetle.prefs.shareSends
        let all = repo.items.filter { !$0.unfinished && (v.isEmpty || $0.title.lowercased().contains(v) || ($0.accountId ?? "").contains(v)) }
        return v.isEmpty ? all.sorted { (sends.firstIndex(of: $0.key) ?? .max) < (sends.firstIndex(of: $1.key) ?? .max) } : all
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text(handed.files.count == 1 ? "Send “\(handed.files[0].lastPathComponent)” to" : handed.files.count > 1 ? "Send \(handed.files.count) files to" : "Write to").type(Txt.title).lineLimit(1).truncationMode(.middle)
                Spacer()
                IconBtn(Ph.x, "Close", tint: Ui.textMuted, size: 26) { close() }
            }
            .padding(.horizontal, 20).padding(.top, 16).padding(.bottom, 10)
            Field($q, "Search", icon: Ph.magnifyingGlass) { if let f = shown.first { give(f) } }.focused($searching).padding(.horizontal, 20)
            ScrollView {
                LazyVStack(spacing: 0) {
                    ForEach(shown) { item in
                        Button { give(item) } label: {
                            HStack(spacing: 10) {
                                Avatar(item.who, size: 32, group: item.isGroup)
                                Text(item.name).type(Txt.label).lineLimit(1)
                                Spacer()
                            }
                            .padding(.horizontal, 8).padding(.vertical, 6)
                        }
                        .buttonStyle(RowPress(radius: 10))
                    }
                }
                .padding(12)
            }
        }
        .sheetSize(width: 400, height: 428)
        .background(Ui.background)
        .onAppear { searching = true }
        .onExitCommand { close() }
    }

    private func give(_ item: RailItem) { dismiss(); handed.give(to: item.key) }
    private func close() { dismiss(); handed.drop() }
}

@MainActor
enum SignOut {
    /// Out of the account in use, or (`all`) out of every one here.
    static func ask(all: Bool = false) {
        let accounts = Accounts.shared, who = accounts.now, a = NSAlert(), name = accounts.says(who)
        a.messageText = all ? "Sign out of all accounts on this Mac?" : name.map { "Sign out of \($0 == "Individual" ? "your individual account" : $0) on this Mac?" } ?? "Sign out of Beetle on this Mac?"
        a.informativeText = (all ? !ThisMac.silicons.isEmpty : Beetle.mac.runningCount > 0) ? "What silicons are running here stops, and unsent drafts on this Mac are removed." : "Unsent drafts on this Mac are removed. What silicons were let into here is turned off."
        a.addButton(withTitle: "Sign Out")
        a.addButton(withTitle: "Cancel")
        guard a.runModal() == .alertFirstButtonReturn else { return }
        Task { if all { await accounts.signOutAll() } else if let who { await accounts.signOut(who) } }
    }
}
