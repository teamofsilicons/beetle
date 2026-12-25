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

/// A message in a list of them: who said it, when, and its words.
struct FoundRow: View {
    var who: Who
    var group = false
    var title: String
    var sub: String?
    var e: Entry
    var q = ""

    var body: some View {
        let style = Txt.small.color(Ui.textMuted)
        HStack(alignment: .top, spacing: 10) {
            Avatar(who, size: 28, group: group).padding(.top, 2)
            VStack(alignment: .leading, spacing: 1) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(verbatim: title).type(Txt.label).lineLimit(1)
                    Spacer(minLength: 0)
                    Text(verbatim: When.short(e.at)).type(Txt.tiny).fixedSize()
                }
                if let sub { Text(verbatim: sub).type(Txt.tiny).lineLimit(1) }
                Text(ChatFound.marked(ChatFound.snippet(ChatFound.words(e), around: q), q, style)).type(style)
                    .lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 8)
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
    var goTo: (Entry) -> Void
    var all: () -> Void
    var unpin: (Entry) -> Void
    @State private var at = 0

    var body: some View {
        let i = min(at, max(0, pins.count - 1))
        if let e = pins.indices.contains(i) ? pins[i] : nil {
            HStack(spacing: 0) {
                Button {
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
                    .padding(.leading, 18).padding(.vertical, 6)
                    .contentShape(Rectangle())
                }
                .buttonStyle(PlainPress())
                .accessibilityElement(children: .combine)
                .accessibilityHint("Goes to the message")
                IconBtn(pins.count > 1 ? Ph.listBullets : Ph.pushPin, "All pinned messages", tint: Ui.textMuted, action: all).padding(.trailing, 12)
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

// ---------- files, links and audio ----------

/// One thing shared in a chat, with the message it came in.
struct SharedThing: Identifiable, Hashable {
    var id: String
    var e: Entry
    var a: Attachment?
    var link: URL?

    var media: Bool { a.map { $0.kind == "image" || $0.kind == "video" || $0.kind == "gif" } ?? false }

    /// What a message carries of a kind.
    static func of(_ e: Entry, _ kind: SharedKind) -> [SharedThing] {
        var out: [SharedThing] = []
        for (i, a) in e.attachments.enumerated() {
            let fits: Bool
            switch kind {
            case .all: fits = true
            case .files: fits = a.kind != "audio" && a.kind != "link" && a.kind != "gif"
            case .audio: fits = a.kind == "audio"
            case .links: fits = a.kind == "link"
            }
            if fits { out.append(SharedThing(id: "\(e.id)-\(i)", e: e, a: a)) }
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

/// A message too far back to scroll to, on its own.
struct ChatFoundSheet: View {
    var e: Entry
    var m: ChatModel

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(verbatim: When.exact(e.at) ?? "").type(Txt.small).padding(.bottom, 12)
            ChatBubbleBody(e: e, first: true, last: true, silicon: m.silicon ? m.who : nil, names: ChatNames(stamp: Mentions.shared.stamp) { m.name($0) }, wide: 420, on: ChatHandlers())
                .frame(maxWidth: .infinity, alignment: .leading)
            Btn("Copy", look: .secondary, icon: Ph.copy) { Board.copy(ChatActs.copyable(e)) }.padding(.top, 14)
        }
        .padding(.horizontal, 20)
    }
}
