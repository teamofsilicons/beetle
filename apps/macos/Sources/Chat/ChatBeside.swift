import SwiftUI

/// The column beside a chat: about it, what is pinned, what was shared, and finding a message.
struct ChatBeside: View {
    var page: ChatPage
    var m: ChatModel

    var body: some View {
        let nav = Beetle.nav
        let f = Beetle.repo.features
        let at = nav.beside ?? .info
        VStack(spacing: 0) {
            HStack(spacing: 2) {
                tab(.info, Ph.info, "About", at)
                if f.pins { tab(.pins, Ph.pushPin, "Pinned", at) }
                if f.shared { tab(.files, Ph.images, "Files and links", at) }
                if f.search { tab(.search, Ph.magnifyingGlass, "Search", at) }
                Spacer()
                IconBtn(Ph.x, "Close", tint: Ui.textMuted, size: 26) { withAnimation(.snappy(duration: 0.25)) { nav.beside = nil } }
            }
            .padding(.horizontal, 12)
            .frame(height: Bar.height)
            .background(WindowDrag())
            Group {
                switch at {
                case .info: ChatAbout(page: page, m: m)
                case .pins: ChatPins(m: m)
                case .files: ChatShared(m: m)
                case .search: ChatSearch(m: m)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(Ui.background)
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
        .task(id: m.key) {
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

// ---------- pinned ----------

struct ChatPins: View {
    var m: ChatModel
    @State private var read = false

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                ForEach(m.pins) { e in
                    Button { m.goal = ChatGoal(id: e.id, entry: e) } label: {
                        FoundRow(who: m.sender(e), title: e.mine ? "You" : m.sender(e).label, sub: e.pinned?.by.map { by in "Pinned by \(by.id == Beetle.repo.me?.account?.id ? "you" : (m.name(by.id) ?? by).label)" }, e: e)
                    }
                    .buttonStyle(RowPress(radius: 10))
                    .contextMenu { Button("Unpin for Everyone") { m.pin(e, false) } }
                }
                if m.pinsOlder != nil { MoreMark(busy: true) { Task { await m.loadPins(more: true) } } }
            }
            .padding(.horizontal, 8)
        }
        .overlay {
            if m.pins.isEmpty {
                if read { Empty(Ph.pushPin, "Nothing pinned", "Right-click a message and pick Pin. Everyone in the chat sees it.") } else { Dots(color: Ui.faint) }
            }
        }
        .task { await m.loadPins(); read = true }
    }
}

// ---------- files, links and audio ----------

struct ChatShared: View {
    var m: ChatModel
    @State private var kind = SharedKind.all
    @State private var pages: [SharedKind: EntryPage] = [:]
    @State private var problem: String?
    @State private var busy = false

    private struct Month: Identifiable { var id: String; var things: [SharedThing] }

    private static let line: DateFormatter = { let f = DateFormatter(); f.setLocalizedDateFormatFromTemplate("MMMM yyyy"); return f }()

    private func months(_ page: EntryPage) -> [Month] {
        var out: [Month] = []
        for t in page.items.flatMap({ SharedThing.of($0, kind) }) {
            let day = When.parse(t.e.at)
            let name = day.map { Calendar.current.isDate($0, equalTo: Date(), toGranularity: .month) ? "This month" : Self.line.string(from: $0) } ?? "Earlier"
            if out.last?.id == name { out[out.count - 1].things.append(t) } else { out.append(Month(id: name, things: [t])) }
        }
        return out
    }

    var body: some View {
        VStack(spacing: 0) {
            Segments(SharedKind.allCases.map { ($0, $0.label) }, $kind).padding(.vertical, 6)
            ScrollView {
                if let page = pages[kind] {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        ForEach(months(page)) { month in
                            Text(verbatim: month.id).type(Txt.small.weight(600)).padding(.horizontal, 16).padding(.top, 12).padding(.bottom, 6)
                            let pics = month.things.filter(\.media)
                            if !pics.isEmpty {
                                LazyVGrid(columns: [GridItem(.adaptive(minimum: 80, maximum: 130), spacing: 4)], spacing: 4) { ForEach(pics) { tile($0) } }
                                    .padding(.horizontal, 16).padding(.bottom, 6)
                            }
                            ForEach(month.things.filter { !$0.media }) { row($0).padding(.horizontal, 8) }
                        }
                        if page.older != nil { MoreMark(busy: busy) { Task { await load(more: true) } }.id(page.older) }
                    }
                    .padding(.bottom, 20)
                }
            }
            .overlay {
                if let page = pages[kind] {
                    if months(page).isEmpty && page.older == nil { Empty(empty.0, empty.1) }
                } else if let problem {
                    Empty(Ph.warningCircle, "This can’t be read right now", problem) { Btn("Try again", look: .secondary) { Task { await load() } } }
                } else { Dots(color: Ui.faint) }
            }
        }
        .task(id: kind) { if pages[kind] == nil { await load() } }
    }

    private var empty: (String, String) {
        switch kind {
        case .all: return (Ph.images, "Nothing shared yet")
        case .files: return (Ph.file, "No files yet")
        case .audio: return (Ph.waveform, "No audio yet")
        case .links: return (Ph.link, "No links yet")
        }
    }

    private func load(more: Bool = false) async {
        let kind = kind
        let before = more ? pages[kind]?.older : nil
        if more && (busy || before == nil) { return }
        busy = true
        defer { busy = false }
        do {
            let page = EntryPage(try await Beetle.api.get(FindPaths.shared(m.base, kind, before: before)))
            pages[kind] = more ? (pages[kind] ?? EntryPage()).adding(page) : page
            problem = nil
        } catch {
            if error is CancellationError { return }
            if pages[kind] == nil { problem = error.saying } else if more { Toast.show(error.saying) }
        }
    }

    private func tile(_ t: SharedThing) -> some View {
        Button { look(t) } label: {
            Color.clear.aspectRatio(1, contentMode: .fit)
                .overlay {
                    if let a = t.a {
                        if a.kind == "video" && a.preview == nil { Ui.plate } else { ChatPicture(a: a, preview: true, pixels: 300) }
                    }
                }
                .overlay { if t.a?.kind == "video" { PhIcon(Ph.play, size: 15, tint: .white, fill: true).frame(width: 28, height: 28).background(.black.opacity(0.35), in: Shapes.avatar) } }
                .clipShape(Shapes.detail)
                .contentShape(Shapes.detail)
        }
        .buttonStyle(PlainPress())
        .contextMenu { menu(t) }
        .accessibilityLabel("\(t.a?.kind == "video" ? "Video" : "Photo") from \(m.sender(t.e).label), \(When.short(t.e.at))")
    }

    @ViewBuilder private func row(_ t: SharedThing) -> some View {
        let from = "\(t.e.mine ? "You" : m.sender(t.e).label) · \(When.short(t.e.at))"
        if let a = t.a, a.kind == "audio" {
            VStack(alignment: .leading, spacing: 3) {
                ChatAudio(a, mine: false)
                Text(verbatim: from).type(Txt.tiny).padding(.leading, 6)
            }
            .padding(.horizontal, 8).padding(.vertical, 6)
            .contextMenu { menu(t) }
        } else {
            let link = t.link.flatMap { ChatLinks.web($0.absoluteString) } ?? t.a?.link.flatMap(ChatLinks.web)
            let card = link.flatMap { OpenCards.shared.card($0.url) }
            Button { open(t) } label: {
                HStack(spacing: 10) {
                    PhIcon(card.flatMap { Ph.named($0.icon) } ?? link.flatMap { Ph.named(ChatLinks.iconName($0.host)) } ?? icon(t.a), size: 17, tint: Ui.secondary)
                        .frame(width: 32, height: 32).background(Ui.muted, in: Shapes.control)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(verbatim: card?.title.nilIfBlank ?? t.a?.name.nilIfBlank ?? link.map { ChatLinks.shown($0, max: 60) }.map { $0.host + $0.path } ?? "File").type(Txt.label).lineLimit(1).truncationMode(.middle)
                        Text(verbatim: [t.a.flatMap { bytes($0.size).nilIfBlank }, from].compactMap { $0 }.joined(separator: " · ")).type(Txt.tiny).lineLimit(1)
                    }
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 8).padding(.vertical, 6)
            }
            .buttonStyle(RowPress(radius: 10))
            .contextMenu { menu(t) }
            .task(id: link?.url) { if let u = link?.url, Access.shared.opens(u), OpenLinks.wants(u, base: Beetle.api.base) { _ = await OpenCards.shared.ask(u) } }
        }
    }

    private func icon(_ a: Attachment?) -> String {
        if a?.mime == "application/pdf" || a?.name.lowercased().hasSuffix(".pdf") == true { return Ph.filePdf }
        return a?.kind == "link" ? Ph.link : Ph.file
    }

    @ViewBuilder private func menu(_ t: SharedThing) -> some View {
        Button("Show in Chat") { m.goal = ChatGoal(id: t.e.id, entry: t.e) }
        if let a = t.a, a.kind != "link" { Button("Save…") { Task { await ChatShareItem.save(a) } } } else if let u = t.link?.absoluteString ?? t.a?.link { Button("Copy Link") { Board.copy(u) } }
    }

    private func look(_ t: SharedThing) {
        guard let a = t.a else { return }
        Glance.shared.show(a, among: (pages[kind]?.items ?? []).flatMap { SharedThing.of($0, kind) }.compactMap { $0.a?.kind == "link" ? nil : $0.a })
    }

    private func open(_ t: SharedThing) {
        if let u = t.link ?? t.a?.link.flatMap(URL.init(string:)) { ChatText.open(u) } else { look(t) }
    }
}

// ---------- finding a message ----------

struct ChatSearch: View {
    var m: ChatModel
    @State private var q = ""
    @State private var page: EntryPage?
    @State private var asked = ""
    @State private var busy = false
    @State private var problem: String?
    @FocusState private var writing: Bool

    private var words: String { q.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        VStack(spacing: 0) {
            Field($q, "Search in this chat", icon: Ph.magnifyingGlass).focused($writing).padding(.horizontal, 14).padding(.vertical, 6)
            ScrollView {
                if let page, !words.isEmpty {
                    LazyVStack(spacing: 0) {
                        ForEach(page.items) { e in
                            Button { m.goal = ChatGoal(id: e.id, entry: e) } label: { FoundRow(who: m.sender(e), title: e.mine ? "You" : m.sender(e).label, e: e, q: asked) }
                                .buttonStyle(RowPress(radius: 10))
                        }
                        if page.older != nil { MoreMark(busy: busy) { Task { await more() } }.id(page.older) }
                    }
                    .padding(.horizontal, 8).padding(.bottom, 20)
                }
            }
            .overlay {
                if words.isEmpty { EmptyView() } else if let problem { Text(verbatim: problem).type(Txt.small).multilineTextAlignment(.center).padding(24) } else if page == nil { Dots(color: Ui.faint) } else if page?.items.isEmpty == true { Text(verbatim: "Nothing with “\(asked)”").type(Txt.small) }
            }
        }
        .onAppear { writing = true }
        .task(id: words) {
            guard !words.isEmpty else { page = nil; problem = nil; return }
            try? await Task.sleep(nanoseconds: 250_000_000)
            guard !Task.isCancelled else { return }
            let q = words
            do {
                let got = EntryPage(try await Beetle.api.get(FindPaths.search(m.base, q)))
                guard !Task.isCancelled else { return }
                page = got; asked = q; problem = nil
            } catch { if !Task.isCancelled, !(error is CancellationError) { page = nil; problem = error.saying } }
        }
    }

    private func more() async {
        guard !busy, let before = page?.older else { return }
        busy = true
        defer { busy = false }
        let q = asked
        guard let got = try? await Beetle.api.get(FindPaths.search(m.base, q, before: before)), q == asked else { return }
        page = page?.adding(EntryPage(got))
    }
}
