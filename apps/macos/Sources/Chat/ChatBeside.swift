import SwiftUI

/// The column beside a chat: about it, what is pinned, what was shared, and finding a message.
struct ChatBeside: View {
    var page: ChatPage
    var m: ChatModel
    /// It lies over the thread, which has no room beside it.
    var over = false
    /// What it showed last: that stays on it while it slides away.
    @State private var last = Beside.info

    var body: some View {
        let nav = Beetle.nav
        let f = Beetle.repo.features
        let at = page.room.beside ?? last
        VStack(spacing: 0) {
            HStack(spacing: 2) {
                tab(.info, Ph.info, "About", at)
                if f.pins { tab(.pins, Ph.pushPin, "Pinned", at) }
                if f.shared { tab(.files, Ph.images, "Files and links", at) }
                if f.search { tab(.search, Ph.magnifyingGlass, "Search", at) }
                Spacer()
                IconBtn(Ph.x, "Close", tint: Ui.textMuted, size: 26) { withAnimation(Slide.animation) { nav.beside = nil } }
            }
            .padding(.horizontal, 12)
            .frame(height: Bar.height)
            .background(WindowDrag())
            Group {
                switch at {
                case .info: ChatAbout(page: page, m: m)
                case .pins: PinsList(m: m)
                case .files: SharedList(m: m) { t, all in if let a = t.a { Glance.shared.show(a, among: all) } } save: { a in Task { await ChatShareItem.save(a) } }
                case .search: SearchList(m: m)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .overlay(alignment: .leading) { Ui.border.frame(width: 1) }
        .background { Rectangle().fill(Ui.background).shadow(color: .black.opacity(over ? 0.14 : 0), radius: 18) }
        .onChange(of: page.room.beside, initial: true) { _, b in if let b { last = b } }
        // Put away, it is About again: what the others list is read anew when they are opened.
        .task(id: page.room.beside == nil) {
            guard page.room.beside == nil, last != .info else { return }
            try? await Task.sleep(nanoseconds: 600_000_000)
            if !Task.isCancelled { last = .info }
        }
    }

    private func tab(_ b: Beside, _ icon: String, _ name: String, _ at: Beside) -> some View {
        IconBtn(icon, name, tint: at == b ? Ui.accentStrong : Ui.secondary, background: at == b ? Ui.accentSubtle : .clear) { Beetle.nav.beside = b }
            .accessibilityAddTraits(at == b ? .isSelected : [])
    }
}

// ---------- about a chat ----------

/// Who the chat is with, what can be done with it, and for a group who is in it.
struct ChatAbout: View {
    var page: ChatPage
    var m: ChatModel

    private let repo = Beetle.repo
    @State private var renaming = false
    @State private var title = ""
    @State private var adding = false
    @State private var busy = false
    @State private var leaving = false
    @State private var acting: String?

    /// It is there to be looked at, not only made ready.
    private var open: Bool { page.shown && page.room.beside == .info }
    private var item: RailItem? { repo.item(m.key) }
    private var spec: SiliconSpec? { m.handle.flatMap { repo.silicon($0) } ?? m.spec }
    private var owner: Bool { m.silicon && !m.guest && spec != nil }
    private var face: Who {
        var w = m.who
        if m.group, let pfp = m.info?.pfp { w.pfp = pfp }
        return w
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                Avatar(face, size: 84, group: m.group).padding(.top, 14)
                if renaming {
                    Field($title, "Group name") { rename() }.padding(.top, 12)
                } else {
                    Text(verbatim: m.title).type(Txt.heading.size(17)).multilineTextAlignment(.center).padding(.top, 10).textSelection(.enabled)
                        .contextMenu { if m.info?.canManage == true { Button("Rename…") { title = m.title; renaming = true } } }
                }
                if !m.group {
                    Text(verbatim: m.who.id).type(Txt.small).textSelection(.enabled)
                        .contextMenu { Button("Copy Id") { Board.copy(m.who.id) } }
                }
                if let about = (m.silicon ? spec?.description : m.info?.description)?.nilIfBlank {
                    Text(verbatim: about).type(Txt.small.color(Ui.secondary)).multilineTextAlignment(.center).padding(.top, 8).textSelection(.enabled)
                }
                actions.padding(.top, 14)
                if !m.group, !owner, repo.features.contacts, !m.who.id.isBlank { ContactPart(who: m.who).padding(.top, 8).id(m.who.id) }
                if owner { silicon }
                chat
                if m.group { people }
            }
            .padding(.horizontal, 16).padding(.bottom, 24)
        }
        .task(id: open) {
            guard open else { renaming = false; return }
            if let h = m.handle, let j = try? await Beetle.api.get("/api/silicons/\(h.enc)"), j.isObject { repo.took(SiliconSpec(j)) }
            if m.cid != nil { await m.loadInfo() }
        }
        .sheet(isPresented: $adding) { AddPeople(cid: m.cid ?? "", there: Set((m.info?.members ?? []).map(\.id))) { m.info = $0 } }
        .alert("Leave “\(m.title)”?", isPresented: $leaving) {
            Button("Leave", role: .destructive) { member("me") }
            Button("Cancel", role: .cancel) {}
        } message: { Text("You stop getting its messages.") }
    }

    private var actions: some View {
        HStack(spacing: 8) {
            if page.canCall { Btn("Call", look: .secondary, icon: Ph.phone) { page.call() } }
            if page.canVideo { Btn("Video", look: .secondary, icon: Ph.videoCamera) { page.call(video: true) } }
            if owner, let h = m.handle {
                Btn("Settings", look: .secondary, icon: Ph.gearSix) { Beetle.nav.go(.silicon(h, .general)) }
                IconBtn(Ph.userPlus, "Share", size: 32, background: Ui.muted) { page.sheet = .share }
            }
            if m.group, m.info?.canManage == true { Btn("Add people", look: .secondary, icon: Ph.userPlus) { adding = true } }
        }
    }

    @ViewBuilder private var silicon: some View {
        let state = spec?.status?.state ?? item?.state
        let on = state == "running" || state == "starting"
        SectionLabel("Silicon")
        Card {
            HStack(spacing: 10) {
                Circle().fill(on ? Ui.green.fill : Ui.faint).frame(width: 8, height: 8).frame(width: 18)
                Text(state.map(ChatBar.state) ?? "Not running").type(Txt.label)
                Spacer()
                if acting != nil { Dots(dot: 4) }
                Btn(on ? "Pause" : "Start", look: .ghost) { act(on ? "pause" : "resume") }.disabled(acting != nil)
            }
            .padding(.leading, 14).padding(.trailing, 6).frame(height: 42)
            let ms = m.models()
            if ms.names.count > 1 {
                Ui.borderSubtle.frame(height: 1).padding(.leading, 14)
                HStack(spacing: 10) {
                    PhIcon(Ph.brain, size: 17, tint: Ui.secondary).frame(width: 18)
                    Text("Replies use").type(Txt.label)
                    Spacer()
                    Menu {
                        ForEach(ms.names, id: \.self) { n in Button(n) { m.model = n } }
                    } label: { Text(verbatim: m.model ?? ms.def ?? "Default").type(Txt.small.color(Ui.ink)) }
                        .menuStyle(.button).buttonStyle(RoundPress()).fixedSize()
                }
                .padding(.horizontal, 14).frame(height: 42)
            }
        }
    }

    @ViewBuilder private var chat: some View {
        if let item {
            SectionLabel("Chat")
            Card {
                line("Pinned", Ph.pushPin, on: item.pin != nil) { repo.pin(item, $0) }
                Ui.borderSubtle.frame(height: 1).padding(.leading, 14)
                line("Muted", item.muted ? Ph.bellSlash : Ph.bell, on: item.muted) { repo.mute(item.key, $0) }
            }
            HStack {
                Btn("Hide from Beetle", look: .ghost) { repo.setHidden(item, true) }
                Spacer()
                if m.group { Btn("Leave", look: .danger) { leaving = true } }
            }
            .padding(.top, 8)
        }
    }

    private func line(_ name: String, _ icon: String, on: Bool, _ set: @escaping (Bool) -> Void) -> some View {
        HStack(spacing: 10) {
            PhIcon(icon, size: 17, tint: Ui.secondary).frame(width: 18)
            Text(name).type(Txt.label)
            Spacer()
            Toggler(name, on: Binding(get: { on }, set: set))
        }
        .padding(.horizontal, 14).frame(height: 42)
    }

    @ViewBuilder private var people: some View {
        let members = (m.info?.members ?? []).filter { !$0.deleted }
        if !members.isEmpty {
            let n = members.filter { !$0.pending }.count
            SectionLabel(n == 1 ? "1 person" : "\(n) people")
            VStack(spacing: 0) {
                ForEach(members) { w in
                    HStack(spacing: 10) {
                        Avatar(w, size: 28)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(verbatim: w.me ? "\(w.label) (you)" : w.label).type(Txt.label).lineLimit(1)
                            Text(verbatim: w.pending ? "Invited" : w.id).type(Txt.tiny).lineLimit(1)
                        }
                        Spacer(minLength: 0)
                        if w.owner { Badge("Owner") }
                    }
                    .padding(.horizontal, 6).padding(.vertical, 5)
                    .contentShape(Rectangle())
                    .contextMenu {
                        if !w.me {
                            Button("Message \(w.firstName)") { Task { await StartChat.with([w]) } }
                            Button("Copy Id") { Board.copy(w.id) }
                            if m.info?.canManage == true { Divider(); Button("Remove from Group", role: .destructive) { member(w.id) } }
                        }
                    }
                }
            }
            .disabled(busy)
        }
    }

    private func rename() {
        let t = title.trimmingCharacters(in: .whitespacesAndNewlines)
        renaming = false
        guard let cid = m.cid, !t.isEmpty, t != m.title else { return }
        Task {
            do { m.info = ChatInfo(try await Beetle.api.patch("/api/chats/\(cid.enc)", .of(["title": t]))); await repo.loadRail() } catch { Toast.show(error.saying) }
        }
    }

    private func member(_ id: String) {
        guard let cid = m.cid else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                let j = try await Beetle.api.delete("/api/chats/\(cid.enc)/members/\(id.enc)")
                if j.b("left") { Beetle.nav.closeAll(of: m.key); await repo.loadRail() } else { m.info = ChatInfo(j) }
            } catch { Toast.show(error.saying) }
        }
    }

    /// Pause and start: shown at once, Beetle's own answer is what stands.
    private func act(_ what: String) {
        guard let h = m.handle else { return }
        acting = what
        Task {
            defer { acting = nil }
            do { repo.took(SiliconSpec(try await Beetle.api.post("/api/silicons/\(h.enc)/action", .of(["action": what])))) } catch { Toast.show(error.saying) }
        }
    }
}

/// More people into a group.
private struct AddPeople: View {
    var cid: String
    var there: Set<String>
    var done: (ChatInfo) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var q = ""
    @State private var found: [Who] = []
    @State private var busy: String?

    var body: some View {
        VStack(spacing: 0) {
            SheetTitle("Add people") { dismiss() }.padding(.top, 16)
            Field($q, "Name or id", icon: Ph.magnifyingGlass).padding(.horizontal, 20)
            ScrollView {
                LazyVStack(spacing: 0) {
                    ForEach(found.filter { !there.contains($0.id) }) { w in
                        HStack(spacing: 0) {
                            PersonRow(who: w, on: false) { add(w) }
                            if busy == w.id { Dots(dot: 4) }
                        }
                    }
                }
                .padding(12)
            }
        }
        .frame(width: 400, height: 420)
        .background(Ui.background)
        .task(id: q) {
            try? await Task.sleep(nanoseconds: 200_000_000)
            if Task.isCancelled { return }
            if q.isBlank { found = await Mentions.shared.find("") ?? [] } else if let j = try? await Beetle.api.get("/api/people/search?q=\(q.enc)") { found = j.list("items", Who.init) }
        }
    }

    private func add(_ w: Who) {
        guard busy == nil else { return }
        busy = w.id
        Task {
            do { done(ChatInfo(try await Beetle.api.post("/api/chats/\(cid.enc)/members", .of(["id": w.id])))); dismiss() } catch { Toast.show(error.saying) }
            busy = nil
        }
    }
}
