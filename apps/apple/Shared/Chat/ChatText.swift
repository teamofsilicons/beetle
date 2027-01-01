import SwiftUI

/// Who an id names, for a mention's chip. `stamp` changes when the answers may have.
struct ChatNames {
    var stamp: Int
    var of: (String) -> Who?

    static let none = ChatNames(stamp: 0) { _ in nil }
}

/// A tag drawn behind a run of text: a link's chip, someone's name, a bit of code.
struct ChatChipMark {
    var id: Int
    var fill: Color
    var edge: Color?
    var radius: CGFloat

    /// The run of text with this tag on it. From iOS 18 and macOS 15 the tag's rounded box is drawn behind it
    /// (ChatChipRenderer); before it text takes no drawing of its own, so the run has a plain fill.
    func on(_ a: AttributedString) -> Text {
        if #available(iOS 18.0, macOS 15.0, *), !OldOS.pretend { return Text(a).customAttribute(self) }
        var a = a
        a.backgroundColor = fill
        return Text(a)
    }
}

@available(iOS 18.0, macOS 15.0, *)
extension ChatChipMark: TextAttribute {}

/// A few characters of a message set one way, or a picture among them (`text` is then what it is called).
/// Each app makes its own text of them.
struct ChatRun {
    var text: String
    /// Its own font and colour; nil for the line's.
    var font: NativeFont?
    var ink: Color?
    /// How far over the line it stands.
    var lift: CGFloat = 0
    var strike = false
    var link: URL?
    /// The tag it is part of.
    var mark: ChatChipMark?
    var picture: NativeImage?
}

/// Draws the chips' boxes where the system can (iOS 18 and macOS 15 on).
struct ChatChipsDrawn: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 18.0, macOS 15.0, *), !OldOS.pretend { content.textRenderer(ChatChipRenderer()) } else { content }
    }
}

/// Draws each chip's box behind its words, then the words: a chip wraps with its line like any
/// text, and still reads as one tag.
@available(iOS 18.0, macOS 15.0, *)
struct ChatChipRenderer: TextRenderer {
    func draw(layout: Text.Layout, in ctx: inout GraphicsContext) {
        for line in layout {
            var boxes: [(mark: ChatChipMark, rect: CGRect)] = []
            for run in line {
                guard let mark = run[ChatChipMark.self] else { continue }
                let r = run.typographicBounds.rect
                if let i = boxes.lastIndex(where: { $0.mark.id == mark.id }) { boxes[i].rect = boxes[i].rect.union(r) } else { boxes.append((mark, r)) }
            }
            for b in boxes {
                let box = b.rect.insetBy(dx: 0, dy: 0.5)
                let path = Path(roundedRect: box, cornerRadius: b.mark.radius, style: .continuous)
                ctx.fill(path, with: .color(b.mark.fill))
                if let edge = b.mark.edge { ctx.stroke(Path(roundedRect: box.insetBy(dx: 0.5, dy: 0.5), cornerRadius: b.mark.radius, style: .continuous), with: .color(edge), lineWidth: 1) }
            }
            ctx.draw(line)
        }
    }
}

@MainActor
enum ChatText {
    private static let parsed = NSCache<NSString, Box>()
    private final class Box { let pieces: [ChatPiece]; init(_ p: [ChatPiece]) { pieces = p } }
    private static let blocksKept = NSCache<NSString, Blocks>()
    private final class Blocks { let list: [ChatBlock]; init(_ l: [ChatBlock]) { list = l } }

    static func pieces(_ text: String, markdown: Bool, names: ChatNames) -> [ChatPiece] {
        let key = "\(markdown ? 1 : 0)|\(names.stamp)|\(text)" as NSString
        if let hit = parsed.object(forKey: key) { return hit.pieces }
        let p = ChatInline.pieces(text, markdown: markdown, names: names.of)
        parsed.setObject(Box(p), forKey: key)
        return p
    }

    static func blocks(_ text: String) -> [ChatBlock] {
        if let hit = blocksKept.object(forKey: text as NSString) { return hit.list }
        let b = ChatMarkdown.blocks(text)
        blocksKept.setObject(Blocks(b), forKey: text as NSString)
        return b
    }

    /// The same face, leaning: Allo has no italic of its own.
    private static func slanted(_ f: NativeFont) -> NativeFont {
        #if os(macOS)
        NSFont(descriptor: f.fontDescriptor.withMatrix(AffineTransform(m11: 1, m12: 0, m21: 0.2, m22: 1, tX: 0, tY: 0)), size: f.pointSize) ?? f
        #else
        UIFont(descriptor: f.fontDescriptor.withMatrix(CGAffineTransform(a: 1, b: 0, c: 0.2, d: 1, tx: 0, ty: 0)), size: f.pointSize)
        #endif
    }

    /// Words with each custom emoji they name (":name:", one of `emojis`) drawn as its picture, the
    /// height of a line of them. One whose picture is not here yet stays as written until it is.
    private static func words(_ spans: [ChatSpan], _ style: TypeStyle, _ emojis: [String: String]) -> [ChatRun] {
        func run(_ s: ChatSpan, _ text: String) -> ChatRun {
            let f = s.bold ? style.weight(650).native : style.native
            return ChatRun(text: text, font: s.italic ? slanted(f) : s.bold ? f : nil, strike: s.strike)
        }
        if emojis.isEmpty || !spans.contains(where: { $0.text.contains(":") }) { return spans.map { run($0, $0.text) } }
        let known = Set(emojis.keys)
        let side = (style.native.pointSize * 1.3).rounded()
        var out: [ChatRun] = []
        for s in spans {
            for part in ChatEmojiText.parts(s.text, known: known) {
                switch part {
                case .text(let t): out.append(run(s, t))
                case .emoji(let name):
                    if let url = emojis[name], let pic = ChatEmojiPics.shared.picture(url, side: side) {
                        out.append(ChatRun(text: name.replacingOccurrences(of: "_", with: " "), lift: -side * 0.22, picture: pic))
                    } else { out.append(run(s, ":\(name):")) }
                }
            }
        }
        return out
    }

    /// Nothing inside a chip is a place to break the line, as far as that can be said.
    private static func whole(_ s: String, path: Bool = false) -> String {
        var out = ""
        for c in s {
            if c == " " { out.append("\u{00A0}"); continue }
            out.append(c)
            // A long address may still turn the line, after a slash only.
            if path && c == "/" { out.append("\u{200B}") } else if !(c.isLetter || c.isNumber) { out.append("\u{2060}") }
        }
        return out
    }

    private static func chip(_ chip: ChatChip, id: Int, style: TypeStyle, ink: Color, mine: Bool) -> [ChatRun] {
        let small = style.size(style.size * 0.88)
        let heavy = small.weight(550).native
        if chip.kind == "mention" {
            let tone = toneOf(chip.who?.uuid ?? chip.who?.id)
            let mark = ChatChipMark(id: id, fill: mine ? ink.opacity(0.16) : tone.tint, edge: nil, radius: 4)
            return [ChatRun(text: "\u{2009}" + whole(chip.label) + "\u{2009}", font: heavy, ink: mine ? ink : tone.ink, mark: mark)]
        }
        let strong = mine ? ink : Ui.ink
        let quiet = mine ? ink.opacity(0.75) : Ui.textMuted
        var out = [
            ChatRun(text: "\u{2005}\u{2060}"),
            ChatRun(text: Ph.named(chip.icon) ?? Ph.link, font: Fonts.phosphor(small.native.pointSize + 1), ink: mine ? ink : Ui.secondary, lift: -1.5),
            ChatRun(text: "\u{2060}\u{2005}\u{2060}"),   // the icon never parts from its words at a line's end
        ]
        if !chip.label.isEmpty {
            out.append(ChatRun(text: whole(chip.label), font: heavy, ink: strong))
            out.append(ChatRun(text: "\u{00A0}\u{2009}" + whole(chip.host), font: small.native, ink: quiet))
        } else {
            out.append(ChatRun(text: whole(chip.host), font: heavy, ink: strong))
            out.append(ChatRun(text: whole(chip.path, path: true), font: small.native, ink: quiet))
        }
        out.append(ChatRun(text: "\u{2060}\u{2005}"))
        let mark = ChatChipMark(id: id, fill: mine ? ink.opacity(0.08) : Ui.raised.opacity(0.7), edge: mine ? ink.opacity(0.32) : Ui.ink.opacity(0.1), radius: 6)
        for i in out.indices { out[i].link = chip.url; out[i].mark = mark }
        return out
    }

    /// A line's pieces as runs of text: words as written, chips as tags, code in its own face.
    static func runs(_ pieces: [ChatPiece], style: TypeStyle, ink: Color, mine: Bool, emojis: [String: String] = [:]) -> [ChatRun] {
        var n = 0
        return pieces.flatMap { p -> [ChatRun] in
            switch p {
            case .words(let spans): return words(spans, style, emojis)
            case .code(let c):
                n += 1
                let font = NativeFont.monospacedSystemFont(ofSize: style.native.pointSize * 0.88, weight: .regular)
                return [ChatRun(text: "\u{2005}\(c)\u{2005}", font: font, mark: ChatChipMark(id: n, fill: ink.opacity(mine ? 0.16 : 0.07), edge: nil, radius: 4))]
            case .chip(let c):
                n += 1
                return chip(c, id: n, style: style, ink: ink, mine: mine)
            }
        }
    }

    /// A line's pieces as one text.
    static func line(_ pieces: [ChatPiece], style: TypeStyle, ink: Color, mine: Bool, emojis: [String: String] = [:]) -> (text: Text, chips: Bool) {
        var out: [Text] = []
        var open = AttributedString(), mark: ChatChipMark?
        func close() {
            if !open.characters.isEmpty { out.append(mark?.on(open) ?? Text(open)) }
            open = AttributedString()
        }
        let all = runs(pieces, style: style, ink: ink, mine: mine, emojis: emojis)
        for r in all {
            if r.mark?.id != mark?.id { close(); mark = r.mark }
            if let pic = r.picture {
                close()
                out.append(Text(Image(native: pic)).baselineOffset(r.lift).accessibilityLabel(r.text))
                continue
            }
            var a = AttributedString(r.text)
            if let f = r.font { a.font = Font(f) }
            if let c = r.ink { a.foregroundColor = c }
            if r.lift != 0 { a.baselineOffset = r.lift }
            if r.strike { a.strikethroughStyle = .single }
            if let u = r.link { a.link = u }
            open += a
        }
        close()
        return (out.dropFirst().reduce(out.first ?? Text(verbatim: "")) { $0 + $1 }, all.contains { $0.mark != nil })
    }

    /// A link was tapped: what Beetle opens itself (a file, Briefcase, Write, a chat) opens here,
    /// anything else in a browser (`browser`, each app's own).
    static func open(_ url: URL) { Open.link(url) }
}

/// Words with their chips, wrapped like any text.
struct ChatRichLine: View {
    var text: String
    var markdown: Bool
    var style: TypeStyle = Txt.bubble
    var ink: Color
    var mine: Bool
    var names: ChatNames
    var emojis: [String: String] = [:]

    var body: some View {
        let built = ChatText.line(ChatText.pieces(text, markdown: markdown, names: names), style: style, ink: ink, mine: mine, emojis: emojis)
        if built.chips {
            built.text.type(style.color(ink))
                .modifier(ChatChipsDrawn())
                .tint(mine ? ink : Ui.ink)
                .environment(\.openURL, OpenURLAction { url in ChatText.open(url); return .handled })
        } else {
            built.text.type(style.color(ink))
        }
    }
}

/// A whole message: Markdown blocks for a silicon, lines as written for a person.
struct ChatRichText: View {
    var text: String
    var markdown: Bool
    var ink: Color
    var mine: Bool
    var names: ChatNames
    /// The sender's custom emoji its words name as ":name:": their pictures, by name in lower case.
    var emojis: [String: String] = [:]

    var body: some View {
        #if os(macOS)
        // In the Mac's own text view, where words are selected as anywhere else.
        BubbleWords(text: text, markdown: markdown, ink: ink, mine: mine, names: names, emojis: emojis)
        #else
        if !markdown {
            ChatRichLine(text: text, markdown: false, ink: ink, mine: mine, names: names, emojis: emojis)
        } else {
            let list = ChatText.blocks(text)
            if list.count == 1, case .para(let t) = list[0] {
                ChatRichLine(text: t, markdown: true, ink: ink, mine: mine, names: names, emojis: emojis)
            } else {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(list.enumerated()), id: \.offset) { _, b in block(b) }
                }
            }
        }
        #endif
    }

    @ViewBuilder private func block(_ b: ChatBlock) -> some View {
        let style = Txt.bubble
        switch b {
        case .para(let t):
            ChatRichLine(text: t, markdown: true, ink: ink, mine: mine, names: names, emojis: emojis)
        case .heading(let level, let t):
            ChatRichLine(text: t, markdown: true, style: style.weight(650).size(level <= 2 ? Txt.bubbleHeads.0 : Txt.bubbleHeads.1), ink: ink, mine: mine, names: names, emojis: emojis)
                .accessibilityAddTraits(.isHeader)
        case .quote(let t):
            HStack(alignment: .top, spacing: 8) {
                Capsule().fill(ink.opacity(0.25)).frame(width: 3).padding(.vertical, 2)
                ChatRichLine(text: t, markdown: true, ink: ink.opacity(0.8), mine: mine, names: names, emojis: emojis)
            }
            .fixedSize(horizontal: false, vertical: true)
        case .items(let items):
            // Each row's own mark, in a column as wide as the longest one, so the words line up.
            let room = items.map { $0.mark.count }.max() ?? 1
            let hang = style.native.pointSize * (0.56 * CGFloat(room) + 0.5)
            VStack(alignment: .leading, spacing: 3) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    HStack(alignment: .firstTextBaseline, spacing: 4) {
                        Text(verbatim: item.mark).type(style.color(ink.opacity(0.6))).lineLimit(1).fixedSize().frame(minWidth: hang, alignment: .leading)
                        ChatRichLine(text: item.text, markdown: true, ink: ink, mine: mine, names: names, emojis: emojis)
                    }
                    .padding(.leading, CGFloat(item.depth) * 16)
                }
            }
        case .code(_, let code):
            ChatCode(code: code, ink: ink)
        case .rule:
            Rectangle().fill(ink.opacity(0.15)).frame(height: 1).padding(.vertical, 4)
        }
    }
}

/// Code a silicon wrote: its own face, scrolling sideways instead of wrapping, and one tap to copy it.
struct ChatCode: View {
    var code: String
    var ink: Color

    var body: some View {
        Group {
            #if os(macOS)
            BubbleCode(code: code, ink: ink)
            #else
            ScrollView(.horizontal, showsIndicators: false) {
                Text(verbatim: code).type(Txt.mono.color(ink)).fixedSize().padding(.leading, 10).padding(.trailing, 36).padding(.vertical, 10)
            }
            #endif
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(ink.opacity(0.055), in: Shapes.control)
        .overlay(alignment: .topTrailing) { CodeCopy(code: code, ink: ink) }
    }
}

/// The button on a block of code that copies it.
struct CodeCopy: View {
    var code: String
    var ink: Color
    @State private var copied = false

    var body: some View {
        Button {
            Board.copy(code)
            Feel.tap()
            copied = true
            Task { try? await Task.sleep(nanoseconds: 1_400_000_000); copied = false }
        } label: {
            PhIcon(copied ? Ph.check : Ph.copy, size: 14, tint: ink.opacity(0.55)).frame(width: 32, height: 32).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(copied ? "Copied" : "Copy code")
    }
}

/// A message alone as a link: a tag of its own, bigger, outside any bubble.
struct ChatBigLink: View {
    var link: ChatLink

    var body: some View {
        let shown = ChatLinks.shown(link, max: 60)
        Button { ChatText.open(link.url) } label: {
            HStack(spacing: 10) {
                PhIcon(Ph.named(ChatLinks.iconName(link.host)) ?? Ph.link, size: 20).padding(7).background(Ui.muted, in: Shapes.control)
                VStack(alignment: .leading, spacing: 0) {
                    Text(verbatim: shown.host).type(Txt.label).lineLimit(1)
                    if !shown.path.isEmpty { Text(verbatim: shown.path).type(Txt.small).lineLimit(1).truncationMode(.middle) }
                }
            }
            .padding(.horizontal, 12).padding(.vertical, 10)
            .background(Ui.raised, in: Shapes.container)
            .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
            .contentShape(Shapes.container)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Link to \(shown.host)")
    }
}
