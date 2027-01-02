import SwiftUI

// Finding things again: what is pinned, what was sent, and the messages with some words in them. On an iPhone
// each is a page of its own, on a Mac they stand beside the chat.

/// Words with the ones looked for standing out.
enum ChatFound {
    static func snippet(_ text: String, room: Int = 160) -> String {
        String(text.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ").prefix(room))
    }

    static func marked(_ line: FoundWords, _ mark: (inout AttributedString, Range<AttributedString.Index>) -> Void) -> AttributedString {
        var out = AttributedString(line.text)
        for r in line.at {
            let a = String.Index(utf16Offset: r.lowerBound, in: line.text), b = String.Index(utf16Offset: r.upperBound, in: line.text)
            if let a = AttributedString.Index(a, within: out), let b = AttributedString.Index(b, within: out) { mark(&out, a..<b) }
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
            HStack(spacing: 2) {
                ForEach(items, id: \.0) { value, label in
                    let picked = value == on
                    Button { Feel.tick(); withAnimation(.snappy(duration: 0.2)) { on = value } } label: {
                        Text(label).type(Txt.small.color(picked ? Ui.ink : Ui.textMuted).weight(picked ? 600 : 500))
                            .padding(.horizontal, Fit.pointer ? 8 : 11).frame(height: Fit.pill)
                            // The chosen one is a white chip with the sheet's edge.
                            .background { if picked { Shapes.control.fill(Ui.background).overlay { Shapes.control.strokeBorder(Ui.sheetEdge) } } }
                            .frame(height: Fit.pointer ? Fit.pill : Fit.control)      // (As tall to a finger as anything.)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(PlainPress())
                    .pointed(Shapes.control)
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
    /// What to show of it when it was looked for.
    var line: FoundWords?

    var body: some View {
        let style = Txt.small.size(14).color(Ui.textMuted)
        HStack(alignment: .top, spacing: 12) {
            Avatar(who, size: Fit.face, group: group).padding(.top, 2)
            VStack(alignment: .leading, spacing: 1) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(verbatim: title).type(Txt.label).lineLimit(1)
                    Spacer(minLength: 0)
                    Text(verbatim: When.short(e.at)).type(Txt.tiny.size(12)).fixedSize()
                }
                if let sub { Text(verbatim: sub).type(Txt.tiny.size(12)).lineLimit(1) }
                Text(line.map { ChatFound.marked($0) { $0[$1].font = style.weight(650).font; $0[$1].foregroundColor = Ui.ink } } ?? AttributedString(ChatFound.snippet(ChatFound.words(e)))).type(style)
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
                .buttonStyle(PlainPress())
                .accessibilityElement(children: .combine)
                .accessibilityHint("Goes to the message")
                IconBtn(pins.count > 1 ? Ph.listBullets : Ph.pushPin, "All pinned messages", tint: Ui.textMuted, size: Fit.side, action: all).padding(.trailing, 8)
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
        Mentions.said(ChatFound.words(e), names).split(whereSeparator: { $0.isWhitespace }).prefix(40).joined(separator: " ")
    }
}

/// Every pinned message of a chat, newest pin first.
struct PinsList: View {
    var m: ChatModel
    @State private var read = false

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                ForEach(m.pins) { e in
                    Button { Beetle.nav.openChat(m.key, at: e) } label: {
                        FoundRow(who: m.sender(e), title: e.mine ? "You" : m.sender(e).label, sub: e.pinned?.by.map { by in "Pinned by \(by.id == Beetle.repo.me?.account?.id ? "you" : (m.name(by.id) ?? by).label)" }, e: e)
                    }
                    .listed()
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
                if read { Empty(Ph.pushPin, "Nothing pinned", "\(Fit.pointer ? "Right-click" : "Hold") a message and pick Pin. Everyone in the chat sees it.") } else { Dots(color: Ui.faint) }
            }
        }
        .background(Ui.background)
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

/// What was sent in a chat, by month. `look` opens one of them (told everything that is listed), `save` keeps a file.
struct SharedList: View {
    private let api = Beetle.api
    var m: ChatModel
    /// What it opens at.
    var from = SharedKind.all
    var look: (SharedThing, [Attachment]) -> Void
    var save: (Attachment) -> Void
    @State private var kind = SharedKind.all
    @State private var pages: [SharedKind: EntryPage] = [:]
    @State private var problem: String?
    @State private var busy = false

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
                                LazyVGrid(columns: [GridItem(.adaptive(minimum: Fit.tile, maximum: Fit.tile * 1.7), spacing: 3)], spacing: 3) { ForEach(pics) { tile($0) } }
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
        .onChange(of: from, initial: true) { kind = from }
        .task(id: kind) { if pages[kind] == nil { await load() } }
        .refreshable { await load() }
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
            let page = EntryPage(try await api.get(FindPaths.shared(m.base, kind, before: before)))
            pages[kind] = more ? (pages[kind] ?? EntryPage()).adding(page) : page
            problem = nil
        } catch {
            if error is CancellationError { return }
            if pages[kind] == nil { problem = error.saying } else if more { Toast.show(error.saying) }
        }
    }

    private func tile(_ t: SharedThing) -> some View {
        Button { show(t) } label: {
            Color.clear.aspectRatio(1, contentMode: .fit)
                .overlay {
                    if let a = t.a {
                        if a.kind == "video" && a.preview == nil { Ui.plate } else { ChatPicture(a: a, preview: true, pixels: 360) }
                    }
                }
                .overlay { if t.a?.kind == "video" { PhIcon(Ph.play, size: 20, tint: .white, fill: true).frame(width: 36, height: 36).background(.black.opacity(0.35), in: Circle()) } }
                .overlay(alignment: .bottomTrailing) {
                    if let a = t.a, a.kind == "video", a.duration > 0 { Text(When.duration(ms: a.duration)).type(Txt.tiny.color(.white).weight(600)).padding(6) }
                }
                .clipShape(Shapes.detail)
                .contentShape(Shapes.detail)
        }
        .buttonStyle(PlainPress())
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
            .listed()
            .contextMenu { menu(t) }
            .dragsOut(t.a)
            .task(id: link?.url) { if let u = link?.url, Access.shared.opens(u), OpenLinks.wants(u, base: api.base) { _ = await OpenCards.shared.ask(u) } }
        }
    }

    private func fileIcon(_ a: Attachment?) -> String {
        let name = a?.name.lowercased() ?? ""
        if a?.mime == "application/pdf" || name.hasSuffix(".pdf") { return Ph.filePdf }
        return a?.kind == "link" ? Ph.link : Ph.file
    }

    @ViewBuilder private func menu(_ t: SharedThing) -> some View {
        Button { Beetle.nav.openChat(m.key, at: t.e) } label: { Label { Text("Show in chat") } icon: { ChatGlyph.image(Ph.chatCircle) } }
        if let a = t.a, a.kind != "link" {
            Button { save(a) } label: { Label { Text(Fit.pointer ? "Save…" : "Save or share") } icon: { ChatGlyph.image(Ph.downloadSimple) } }
        } else if let u = t.link?.absoluteString ?? t.a?.link {
            Button { Board.copy(u); Toast.show("Link copied") } label: { Label { Text("Copy link") } icon: { ChatGlyph.image(Ph.copy) } }
        }
    }

    private func open(_ t: SharedThing) {
        if let u = t.link { ChatText.open(u); return }
        guard let a = t.a else { return }
        if a.kind == "link", let u = a.link.flatMap(URL.init(string:)) { ChatText.open(u); return }
        show(t)
    }

    private func show(_ t: SharedThing) {
        look(t, (pages[kind]?.items ?? []).flatMap { SharedThing.of($0, kind, shown: { Access.shared.shown($0) }) }.compactMap { $0.a?.kind == "link" ? nil : $0.a })
    }
}

// ---------- finding a message in one chat ----------

/// Finding a message in one chat.
struct SearchList: View {
    var m: ChatModel
    @State private var q = ""
    @State private var find: SearchFind
    @FocusState private var writing: Bool

    init(m: ChatModel) {
        self.m = m
        let base = m.base
        _find = State(initialValue: SearchFind(chat: m.key) { FindPaths.search(base, $0, before: $1) })
    }

    private var words: String { q.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Field($q, "Search in \(m.title)", icon: Ph.magnifyingGlass).submitLabel(.search).focused($writing).asTyped()
                SpanMenu(find: find)
            }
            .padding(.horizontal, 14).padding(.vertical, 8)
            ScrollView {
                if let page = find.page {
                    LazyVStack(spacing: 0) {
                        ForEach(page.items) { f in
                            Button { writing = false; Beetle.nav.openChat(m.key, at: f.entry) } label: {
                                FoundRow(who: m.sender(f.entry), title: f.entry.mine ? "You" : m.sender(f.entry).label, e: f.entry, line: f.line)
                            }
                            .listed()
                        }
                        if page.older != nil { MoreMark(busy: find.busy) { Task { await find.more() } }.id(page.older) }
                    }
                    .padding(.bottom, 24)
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .overlay {
                if words.count > 1, find.page?.items.isEmpty != false {
                    if let problem = find.problem { Text(verbatim: problem).type(Txt.small).multilineTextAlignment(.center).padding(24) }
                    else if find.busy { Dots(color: Ui.faint) }
                    else if find.page != nil { Text(verbatim: "Nothing with “\(find.q)”").type(Txt.small) }
                }
            }
        }
        .background(Ui.background)
        .onAppear { if find.page == nil { writing = true } }
        .task(id: words) { await find.look(words) }
    }
}

/// The time a search looks in, beside its field.
struct SpanMenu: View {
    @Bindable var find: SearchFind

    var body: some View {
        Menu {
            ForEach(Span.ready, id: \.0) { span, name in
                Toggle(name, isOn: Binding(get: { find.span == span }, set: { _ in find.span = span }))
            }
            Toggle("Choose dates…", isOn: Binding(get: { if case .dates = find.span { return true }; return false }, set: { _ in find.choosing = true }))
        } label: {
            HStack(spacing: 4) {
                Text(verbatim: find.span.label).type(Txt.small.color(find.span == .any ? Ui.secondary : Ui.accentStrong).weight(500)).lineLimit(1)
                PhIcon(Ph.caretDown, size: 11, tint: find.span == .any ? Ui.textMuted : Ui.accentStrong)
            }
            .padding(.horizontal, 10).frame(height: Fit.pill)
            .background(find.span == .any ? Ui.muted : Ui.accentSubtle, in: Shapes.avatar)
            .contentShape(Shapes.avatar)
        }
        .plainMenu()
        .fixedSize()
        .accessibilityLabel("Time: \(find.span.label)")
        .beetleSheet(isPresented: $find.choosing) { SpanDates(find: find) }
    }
}

/// From one day to another. Either can be left open.
private struct SpanDates: View {
    var find: SearchFind
    @State private var from: Date?
    @State private var to: Date?

    var body: some View {
        ChatSheetTitle("Choose dates")
        VStack(spacing: 10) {
            row("From", $from, Calendar.current.date(byAdding: .month, value: -1, to: Date()) ?? Date())
            row("To", $to, Date())
            Btn("Search", look: .accent, stretch: true) {
                find.span = from == nil && to == nil ? .any : .dates(from, to)
                find.choosing = false
            }
            .padding(.top, 8)
        }
        .padding(.horizontal, 20).padding(.bottom, 4)
        .onAppear { if case .dates(let a, let b) = find.span { from = a; to = b } }
    }

    private func row(_ name: String, _ day: Binding<Date?>, _ first: Date) -> some View {
        HStack(spacing: 8) {
            Text(name).type(Txt.label)
            Spacer(minLength: 0)
            if let d = day.wrappedValue {
                DatePicker(name, selection: Binding(get: { d }, set: { day.wrappedValue = $0 }), in: ...Date(), displayedComponents: .date).labelsHidden()
                IconBtn(Ph.x, "Any day", tint: Ui.textMuted, size: Fit.side) { day.wrappedValue = nil }
            } else {
                Btn("Any day", look: .secondary) { day.wrappedValue = first }
            }
        }
        .frame(minHeight: Fit.big)
    }
}

extension SearchFind {
    /// Where every chat is searched, on a Beetle that can.
    static func everywhere(_ q: String, _ before: String?) -> String? { Beetle.repo.features.search ? FindPaths.everywhere(q, before: before) : nil }
}

/// A message too far back to scroll to, on its own.
struct ChatFoundSheet: View {
    var e: Entry
    var m: ChatModel

    var body: some View {
        ChatSheetTitle(e.mine ? "You" : m.sender(e).label)
        VStack(alignment: .leading, spacing: 0) {
            Text(verbatim: When.exact(e.at) ?? "").type(Txt.small).padding(.bottom, 12)
            ChatBubbleBody(e: e, first: true, last: true, silicon: m.silicon ? m.who : nil, names: ChatNames(stamp: Mentions.shared.stamp) { m.name($0) }, wide: Fit.pointer ? 420 : 320, on: ChatHandlers())
                .frame(maxWidth: .infinity, alignment: .leading)
            Btn("Copy", look: .secondary, icon: Ph.copy) { Board.copy(ChatActs.copyable(e)); Toast.show("Copied") }.padding(.top, 14)
        }
        .padding(.horizontal, 20).padding(.bottom, 4)
    }
}
