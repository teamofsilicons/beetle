import SwiftUI

/// The column beside a chat: about it, what is pinned, what was shared, and finding a message.
struct ChatBeside: View {
    var page: ChatPage
    var m: ChatModel
    /// It lies over the thread, which has no room beside it.
    var over = false
    /// What it showed last: that stays on it while it slides away.
    @State private var last = Beside.info
    /// What the files open at.
    @State private var files = SharedKind.all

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
                case .info: if m.group { GroupBeside(page: page, m: m) { files = $0; nav.beside = .files }.id(m.key) } else { ChatAbout(page: page, m: m) }
                case .pins: PinsList(m: m)
                case .files: SharedList(m: m, from: files) { t, all in if let a = t.a { Glance.shared.show(a, among: all) } } save: { a in Task { await ChatShareItem.save(a) } }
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
        IconBtn(icon, name, tint: at == b ? Ui.accentStrong : Ui.secondary, background: at == b ? Ui.accentSubtle : .clear) { files = .all; Beetle.nav.beside = b }
            .accessibilityAddTraits(at == b ? .isSelected : [])
    }
}

// ---------- about a chat ----------

/// Who the chat is with, and what can be done with it. (A group has a page of its own: GroupBeside.swift.)
struct ChatAbout: View {
    private let api = Beetle.api
    var page: ChatPage
    var m: ChatModel

    private let repo = Beetle.repo
    @State private var acting: String?

    /// It is there to be looked at, not only made ready.
    private var open: Bool { page.shown && page.room.beside == .info }
    private var item: RailItem? { repo.item(m.key) }
    private var spec: SiliconSpec? { m.handle.flatMap { repo.silicon($0) } ?? m.spec }
    private var owner: Bool { m.silicon && !m.guest && spec != nil }

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                Avatar(m.who, size: 84).padding(.top, 14)
                Text(verbatim: m.title).type(Txt.heading.size(17)).multilineTextAlignment(.center).padding(.top, 10).textSelection(.enabled)
                Text(verbatim: m.who.id).type(Txt.small).textSelection(.enabled)
                    .contextMenu { Button("Copy Id") { Board.copy(m.who.id) } }
                if let about = (m.silicon ? spec?.description : m.info?.description)?.nilIfBlank {
                    Text(verbatim: about).type(Txt.small.color(Ui.secondary)).multilineTextAlignment(.center).padding(.top, 8).textSelection(.enabled)
                }
                actions.padding(.top, 14)
                if !owner, repo.features.contacts, !m.who.id.isBlank { ContactPart(who: m.who).padding(.top, 8).id(m.who.id) }
                if owner { silicon }
                chat
            }
            .padding(.horizontal, 16).padding(.bottom, 24)
        }
        .task(id: open) {
            guard open else { return }
            if let h = m.handle, let j = try? await api.get("/api/silicons/\(h.enc)"), j.isObject { repo.took(SiliconSpec(j)) }
            if m.cid != nil { await m.loadInfo() }
        }
    }

    private var actions: some View {
        HStack(spacing: 8) {
            if page.canCall { ActTile(icon: Ph.phone, words: "Call") { page.call() } }
            if page.canVideo { ActTile(icon: Ph.videoCamera, words: "Video") { page.call(video: true) } }
            if owner, let h = m.handle {
                ActTile(icon: Ph.gearSix, words: "Settings") { Beetle.nav.go(.silicon(h, .general)) }
                ActTile(icon: Ph.userPlus, words: "Share") { if !OrgShare.shared.from(m.handle) { page.sheet = .share } }
            }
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

    /// Pause and start: shown at once, Beetle's own answer is what stands.
    private func act(_ what: String) {
        guard let h = m.handle else { return }
        acting = what
        Task {
            defer { acting = nil }
            do { repo.took(SiliconSpec(try await api.post("/api/silicons/\(h.enc)/action", .of(["action": what])))) } catch { Toast.show(error.saying) }
        }
    }
}
