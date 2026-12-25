import SwiftUI

// Pinned messages, a chat's files and links, and finding a message: in one chat, or in all of them.

/// Words with the ones looked for standing out.
enum ChatFound {
    static func snippet(_ text: String, around q: String, room: Int = 160) -> String {
        let one = text.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
        guard let r = q.isBlank ? nil : one.range(of: q, options: [.caseInsensitive, .diacriticInsensitive]) else { return String(one.prefix(room)) }
        let before = one.distance(from: one.startIndex, to: r.lowerBound)
        if before < 48 { return String(one.prefix(room)) }
        // Starts a little before the word, at a word's start.
        let from = one.index(r.lowerBound, offsetBy: -36)
        let start = one[from..<r.lowerBound].firstIndex(of: " ").map { one.index(after: $0) } ?? from
        return "…" + String(one[start...].prefix(room))
    }

    static func marked(_ text: String, _ q: String, _ style: TypeStyle) -> AttributedString {
        var out = AttributedString(text)
        guard !q.isBlank else { return out }
        var from = text.startIndex
        while let r = text.range(of: q, options: [.caseInsensitive, .diacriticInsensitive], range: from..<text.endIndex) {
            if let a = AttributedString.Index(r.lowerBound, within: out), let b = AttributedString.Index(r.upperBound, within: out) {
                out[a..<b].font = style.weight(650).font
                out[a..<b].foregroundColor = Ui.ink
            }
            from = r.upperBound > from ? r.upperBound : text.endIndex
        }
        return out
    }

    /// What a message is called in a list: its words without their marks, or what came with it.
    static func words(_ e: Entry) -> String {
        let t = ChatActs.marked(e) ? ChatWords.unmark(e.text) : e.text
        return t.isBlank ? (e.attachments.first?.name.nilIfBlank ?? e.label) : t
    }
}

/// Small choices in a row: one is on.
struct Pills<Value: Hashable>: View {
    var items: [(Value, String)]
    @Binding var on: Value

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(items, id: \.0) { value, label in
                    let picked = value == on
                    Button { Feel.tick(); withAnimation(.snappy(duration: 0.2)) { on = value } } label: {
                        Text(label).type(Txt.small.color(picked ? Ui.accentStrong : Ui.secondary).weight(picked ? 600 : 500))
                            .padding(.horizontal, 12).frame(height: 32)
                            .background(picked ? Ui.accentSubtle : Ui.muted, in: Shapes.avatar)
                            .contentShape(Shapes.avatar)
                            .contentShape(.hoverEffect, Shapes.avatar)
                    }
                    .buttonStyle(.plain)
                    .hoverEffect(.highlight)
                    .accessibilityAddTraits(picked ? .isSelected : [])
                }
            }
            .padding(.horizontal, 14)
        }
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
    }
}

/// A message in a list of them: who said it, when, and its words.
struct FoundRow: View {
    var who: Who
    var group = false
    var title: String
    var sub: String?
    var e: Entry
    var q = ""

    var body: some View {
        let style = Txt.small.size(14).color(Ui.textMuted)
        HStack(alignment: .top, spacing: 12) {
            Avatar(who, size: 36, group: group).padding(.top, 2)
            VStack(alignment: .leading, spacing: 1) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(verbatim: title).type(Txt.label).lineLimit(1)
                    Spacer(minLength: 0)
                    Text(verbatim: When.short(e.at)).type(Txt.tiny.size(12)).fixedSize()
                }
                if let sub { Text(verbatim: sub).type(Txt.tiny.size(12)).lineLimit(1) }
                Text(ChatFound.marked(ChatFound.snippet(ChatFound.words(e), around: q), q, style)).type(style)
                    .lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 9)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// More below: fetched as it comes in sight.
struct MoreMark: View {
    var busy: Bool
    var load: () -> Void

    var body: some View {
        ZStack { if busy { Dots(color: Ui.faint, dot: 4) } }
            .frame(maxWidth: .infinity).frame(height: 36)
            .onAppear(perform: load)
    }
}

// ---------- pinned ----------

/// At the top of a chat with something pinned: the newest pin's words. A tap goes to it, and the
/// next tap to the pin before; its list shows them all.
struct ChatPinsBar: View {
    var pins: [Entry]
    var names: (String) -> Who?
    var goTo: (Entry) -> Void
    var all: () -> Void
    var unpin: (Entry) -> Void
    @State private var at = 0

    var body: some View {
        let i = min(at, max(0, pins.count - 1))
        if let e = pins.indices.contains(i) ? pins[i] : nil {
            HStack(spacing: 0) {
                Button {
                    Feel.tick()
                    goTo(e)
                    withAnimation(.snappy(duration: 0.22)) { at = pins.count > 1 ? (i + 1) % pins.count : 0 }
                } label: {
                    HStack(spacing: 10) {
                        // One mark for each pin, up to four; the one shown is filled.
                        VStack(spacing: 2) {
                            let marks = min(4, pins.count)
                            ForEach(0..<marks, id: \.self) { m in
                                Capsule().fill(m == min(i, marks - 1) ? Ui.accent : Ui.accent.opacity(0.25)).frame(width: 2.5)
                            }
                        }
                        .frame(height: 30)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(verbatim: pins.count > 1 ? "Pinned · \(i + 1) of \(pins.count)" : "Pinned").type(Txt.tiny.color(Ui.accentStrong).weight(600)).contentTransition(.numericText())
                            Text(verbatim: line(e)).type(Txt.small.color(Ui.secondary)).lineLimit(1)
                                .id(e.id).transition(.push(from: .bottom).combined(with: .opacity))
                        }
                        .clipped()
                        Spacer(minLength: 0)
                    }
                    .padding(.leading, 16).padding(.vertical, 7)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .combine)
                .accessibilityHint("Goes to the message")
                IconBtn(pins.count > 1 ? Ph.listBullets : Ph.pushPin, "All pinned messages", tint: Ui.textMuted, size: 38, action: all).padding(.trailing, 8)
            }
            .background(Ui.background)
            .overlay(alignment: .bottom) { Ui.borderSubtle.frame(height: 1) }
            .contextMenu {
                Button { all() } label: { Label { Text("All pinned messages") } icon: { ChatGlyph.image(Ph.listBullets) } }
                Button { unpin(e) } label: { Label { Text("Unpin for everyone") } icon: { ChatGlyph.image(Ph.pushPinSlash) } }
            }
            .onChange(of: pins.first?.id) { at = 0 }
        }
    }

    private func line(_ e: Entry) -> String {
        ChatFound.words(e).split(whereSeparator: { $0.isWhitespace }).prefix(40).joined(separator: " ")
    }
}

/// Every pinned message of a chat, newest pin first.
struct ChatPinsScreen: View {
    var key: String
    private var m: ChatModel { ChatModel.of(key) }
    @State private var read = false

    init(key: String) { self.key = key }

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                ForEach(m.pins) { e in
                    Button { Beetle.nav.openChat(key, at: e) } label: {
                        FoundRow(who: m.sender(e), title: e.mine ? "You" : m.sender(e).label, sub: e.pinned?.by.map { by in "Pinned by \(by.id == Beetle.repo.me?.account?.id ? "you" : (m.name(by.id) ?? by).label)" }, e: e)
                    }
                    .buttonStyle(RowPress())
                    .contextMenu {
                        Button { m.pin(e, false) } label: { Label { Text("Unpin for everyone") } icon: { ChatGlyph.image(Ph.pushPinSlash) } }
                    }
                }
                if m.pinsOlder != nil { MoreMark(busy: true) { Task { await m.loadPins(more: true) } } }
            }
            .padding(.vertical, 6)
        }
        .overlay {
            if m.pins.isEmpty {
                if read { Empty(Ph.pushPin, "Nothing pinned", "Hold a message and pick Pin. Everyone in the chat sees it.") } else { Dots(color: Ui.faint) }
            }
        }
        .background(Ui.background)
        .navigationTitle("Pinned")
        .navigationBarTitleDisplayMode(.inline)
        .task { await m.loadPins(); read = true }
    }
}

// ---------- files, links and audio ----------

/// One thing shared in a chat, with the message it came in.
struct SharedThing: Identifiable, Hashable {
    var id: String
    var e: Entry
    var a: Attachment?
    var link: URL?

    var media: Bool { a.map { $0.kind == "image" || $0.kind == "video" || $0.kind == "gif" } ?? false }

    /// What a message carries of a kind; `shown`: each file as this sign-in may have it.
    static func of(_ e: Entry, _ kind: SharedKind, shown: (Attachment) -> Attachment = { $0 }) -> [SharedThing] {
        var out: [SharedThing] = []
        for (i, a) in e.attachments.enumerated() {
            let fits: Bool
            switch kind {
            case .all: fits = true
            case .files: fits = a.kind != "audio" && a.kind != "link" && a.kind != "gif"
            case .audio: fits = a.kind == "audio"
            case .links: fits = a.kind == "link"
            }
            if fits { out.append(SharedThing(id: "\(e.id)-\(i)", e: e, a: shown(a))) }
        }
        if kind == .all || kind == .links {
            for u in links(in: e.text) where !out.contains(where: { $0.a?.link == u.absoluteString }) { out.append(SharedThing(id: "\(e.id)-\(u.absoluteString)", e: e, link: u)) }
        }
        return out
    }

    /// The addresses written in a message's words, each once.
    static func links(in text: String) -> [URL] {
        guard text.range(of: "http", options: .caseInsensitive) != nil else { return [] }
        var out: [URL] = []
        for block in ChatMarkdown.blocks(text) {
            var lines: [String] = []
            switch block {
            case .para(let t), .heading(_, let t), .quote(let t): lines = [t]
            case .items(let items): lines = items.map(\.text)
            case .code, .rule: break
            }
            for line in lines {
                for p in ChatInline.pieces(line, markdown: true, names: { _ in nil }) {
                    if case .chip(let c) = p, let u = c.url, !out.contains(u) { out.append(u) }
                }
            }
        }
        return out
    }
}

struct ChatSharedScreen: View {
    var key: String
    @State private var kind = SharedKind.all
    @State private var pages: [SharedKind: EntryPage] = [:]
    @State private var problem: String?
    @State private var busy = false
    @State private var viewing: SharedThing?
    @State private var sharing: ChatShareItem?
    private var m: ChatModel { ChatModel.of(key) }

    init(key: String) { self.key = key }

    private struct Month: Identifiable { var id: String; var things: [SharedThing] }

    private func months(_ page: EntryPage) -> [Month] {
        var out: [Month] = []
        for t in page.items.flatMap({ SharedThing.of($0, kind, shown: { Access.shared.shown($0) }) }) {
            let name = When.month(t.e.at)
            if out.last?.id == name { out[out.count - 1].things.append(t) } else { out.append(Month(id: name, things: [t])) }
        }
        return out
    }

    var body: some View {
        VStack(spacing: 0) {
            Pills(items: SharedKind.allCases.map { ($0, $0.label) }, on: $kind).padding(.vertical, 8)
            ScrollView {
                if let page = pages[kind] {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        ForEach(months(page)) { month in
                            Text(verbatim: month.id).type(Txt.small.weight(600)).padding(.horizontal, 14).padding(.top, 14).padding(.bottom, 6)
                            let pics = month.things.filter(\.media)
                            if !pics.isEmpty {
                                LazyVGrid(columns: [GridItem(.adaptive(minimum: 104, maximum: 180), spacing: 3)], spacing: 3) { ForEach(pics) { tile($0) } }
                                    .padding(.horizontal, 14).padding(.bottom, 6)
                            }
                            ForEach(month.things.filter { !$0.media }) { row($0) }
                        }
                        if page.older != nil { MoreMark(busy: busy) { Task { await load(more: true) } }.id(page.older) }
                    }
                    .padding(.bottom, 24)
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
        .background(Ui.background)
        .navigationTitle("Files and links")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: kind) { if pages[kind] == nil { await load() } }
        .refreshable { await load() }
        .fullScreenCover(item: $viewing) { t in if let a = t.a { ChatViewer(a: a) } }
        .sheet(item: $sharing) { ChatShare(items: [$0.url]).presentationDetents([.medium, .large]) }
        .onDisappear { ChatPlayer.shared.stop() }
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
            let page = EntryPage(try await Beetle.api.get(FindPaths.shared(chatPath(key), kind, before: before)))
            pages[kind] = more ? (pages[kind] ?? EntryPage()).adding(page) : page
            problem = nil
        } catch {
            if error is CancellationError { return }
            if pages[kind] == nil { problem = error.saying } else if more { Toast.show(error.saying) }
        }
    }

    private func tile(_ t: SharedThing) -> some View {
        Button { viewing = t } label: {
            Color.clear.aspectRatio(1, contentMode: .fit)
                .overlay {
                    if let a = t.a {
                        if a.kind == "video" && a.preview == nil { Ui.ink } else { ChatPicture(a: a, preview: true, pixels: 360) }
                    }
                }
                .overlay { if t.a?.kind == "video" { PhIcon(Ph.play, size: 20, tint: .white, fill: true).frame(width: 36, height: 36).background(.black.opacity(0.35), in: Circle()) } }
                .overlay(alignment: .bottomTrailing) {
                    if let a = t.a, a.kind == "video", a.duration > 0 { Text(When.duration(ms: a.duration)).type(Txt.tiny.color(.white).weight(600)).padding(6) }
                }
                .clipShape(Shapes.detail)
                .contentShape(Shapes.detail)
        }
        .buttonStyle(.plain)
        .contextMenu { menu(t) }
        .dragsOut(t.a)
        .accessibilityLabel("\(t.a?.kind == "video" ? "Video" : "Photo") from \(m.sender(t.e).label), \(When.short(t.e.at))")
    }

    @ViewBuilder private func row(_ t: SharedThing) -> some View {
        let from = "\(t.e.mine ? "You" : m.sender(t.e).label) · \(When.short(t.e.at))"
        if let a = t.a, a.kind == "audio" {
            VStack(alignment: .leading, spacing: 4) {
                ChatAudio(a, mine: false)
                Text(verbatim: from).type(Txt.tiny.size(12)).padding(.leading, 6)
            }
            .padding(.horizontal, 14).padding(.vertical, 7)
            .contextMenu { menu(t) }
        } else {
            let link = t.link.flatMap { ChatLinks.web($0.absoluteString) } ?? t.a?.link.flatMap(ChatLinks.web)
            let shown = link.map { ChatLinks.shown($0, max: 60) }
            let card = link.flatMap { OpenCards.shared.card($0.url) }
            Button { open(t) } label: {
                HStack(spacing: 12) {
                    PhIcon(card.flatMap { Ph.named($0.icon) } ?? link.flatMap { Ph.named(ChatLinks.iconName($0.host)) } ?? fileIcon(t.a), size: 20, tint: Ui.secondary)
                        .frame(width: 40, height: 40).background(Ui.muted, in: Shapes.control)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(verbatim: card?.title.nilIfBlank ?? t.a?.name.nilIfBlank ?? shown.map { $0.host + $0.path } ?? "File").type(Txt.label).lineLimit(1).truncationMode(.middle)
                        Text(verbatim: [t.a.flatMap { bytes($0.size).nilIfBlank }, from].compactMap { $0 }.joined(separator: " · ")).type(Txt.small).lineLimit(1)
                    }
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 14).padding(.vertical, 8)
            }
            .buttonStyle(RowPress())
            .contextMenu { menu(t) }
            .dragsOut(t.a)
            .task(id: link?.url) { if let u = link?.url, Access.shared.opens(u), OpenLinks.wants(u, base: Beetle.api.base) { _ = await OpenCards.shared.ask(u) } }
        }
    }

    private func fileIcon(_ a: Attachment?) -> String {
        let name = a?.name.lowercased() ?? ""
        if a?.mime == "application/pdf" || name.hasSuffix(".pdf") { return Ph.filePdf }
        return a?.kind == "link" ? Ph.link : Ph.file
    }

    @ViewBuilder private func menu(_ t: SharedThing) -> some View {
        Button { Beetle.nav.openChat(key, at: t.e) } label: { Label { Text("Show in chat") } icon: { ChatGlyph.image(Ph.chatCircle) } }
        if let a = t.a, a.kind != "link" {
            Button { Task { sharing = await ChatShareItem.of(a) } } label: { Label { Text("Save or share") } icon: { ChatGlyph.image(Ph.downloadSimple) } }
        } else if let u = t.link?.absoluteString ?? t.a?.link {
            Button { UIPasteboard.general.string = u; Toast.show("Link copied") } label: { Label { Text("Copy link") } icon: { ChatGlyph.image(Ph.copy) } }
        }
    }

    private func open(_ t: SharedThing) {
        if let u = t.link { ChatText.open(u); return }
        guard let a = t.a else { return }
        if a.kind == "link", let u = a.link.flatMap(URL.init(string:)) { ChatText.open(u); return }
        if let what = OpenWhat.media(a, base: Beetle.api.base) { OpenSheet.show(what); return }
        Task { sharing = await ChatShareItem.of(a) }
    }
}

// ---------- finding a message in one chat ----------

struct ChatSearchScreen: View {
    var key: String
    @State private var q = ""
    @State private var page: EntryPage?
    @State private var asked = ""
    @State private var busy = false
    @State private var problem: String?
    @FocusState private var writing: Bool
    private var m: ChatModel { ChatModel.of(key) }

    init(key: String) { self.key = key }

    private var words: String { q.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        VStack(spacing: 0) {
            Field($q, "Search in \(m.title)", icon: Ph.magnifyingGlass, submit: .search).focused($writing)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
                .padding(.horizontal, 14).padding(.vertical, 8)
            ScrollView {
                if let page, !words.isEmpty {
                    LazyVStack(spacing: 0) {
                        ForEach(page.items) { e in
                            Button { writing = false; Beetle.nav.openChat(key, at: e) } label: {
                                FoundRow(who: m.sender(e), title: e.mine ? "You" : m.sender(e).label, e: e, q: asked)
                            }
                            .buttonStyle(RowPress())
                        }
                        if page.older != nil { MoreMark(busy: busy) { Task { await more() } }.id(page.older) }
                    }
                    .padding(.bottom, 24)
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .overlay {
                if words.isEmpty { EmptyView() }
                else if let problem { Text(verbatim: problem).type(Txt.small).multilineTextAlignment(.center).padding(24) }
                else if page == nil { Dots(color: Ui.faint) }
                else if page?.items.isEmpty == true { Text(verbatim: "Nothing with “\(asked)”").type(Txt.small) }
            }
        }
        .background(Ui.background)
        .navigationTitle("Search")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { if page == nil { writing = true } }
        .task(id: words) {
            guard !words.isEmpty else { page = nil; problem = nil; return }
            try? await Task.sleep(nanoseconds: 250_000_000)
            guard !Task.isCancelled else { return }
            let q = words
            do {
                let got = EntryPage(try await Beetle.api.get(FindPaths.search(chatPath(key), q)))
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
        guard let got = try? await Beetle.api.get(FindPaths.search(chatPath(key), q, before: before)), q == asked else { return }
        page = page?.adding(EntryPage(got))
    }
}

/// A message too far back to scroll to, on its own.
struct ChatFoundSheet: View {
    var e: Entry
    var m: ChatModel

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(verbatim: e.mine ? "You" : m.sender(e).label).type(Txt.title)
            Text(verbatim: When.exact(e.at) ?? "").type(Txt.small).padding(.bottom, 12)
            ChatBubbleBody(e: e, first: true, last: true, silicon: m.silicon ? m.who : nil, names: ChatNames(stamp: Mentions.shared.stamp) { m.name($0) }, wide: 320, on: ChatHandlers())
                .frame(maxWidth: .infinity, alignment: .leading)
            Btn("Copy", look: .secondary, icon: Ph.copy) { UIPasteboard.general.string = ChatActs.copyable(e); Toast.show("Copied") }.padding(.top, 14)
        }
        .padding(.horizontal, 20).padding(.vertical, 4)
    }
}

/// A message just gone to stands out for a moment.
struct ChatFlash: ViewModifier {
    var on: Bool
    func body(content: Content) -> some View {
        content
            .background { Shapes.container.fill(Ui.accent.opacity(on ? 0.13 : 0)).padding(.horizontal, -6).padding(.vertical, -3).animation(.easeInOut(duration: 0.35), value: on) }
    }
}
