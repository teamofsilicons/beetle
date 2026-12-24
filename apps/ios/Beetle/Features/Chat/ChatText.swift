import SwiftUI
import SafariServices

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

    /// The run of text with this tag on it. From iOS 18 the tag's rounded box is drawn behind it
    /// (ChatChipRenderer); before it text takes no drawing of its own, so the run has a plain fill.
    func on(_ a: AttributedString) -> Text {
        if #available(iOS 18.0, *), !OldOS.pretend { return Text(a).customAttribute(self) }
        var a = a
        a.backgroundColor = fill
        return Text(a)
    }
}

@available(iOS 18.0, *)
extension ChatChipMark: TextAttribute {}

/// Draws the chips' boxes where the system can (iOS 18 on).
struct ChatChipsDrawn: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 18.0, *), !OldOS.pretend { content.textRenderer(ChatChipRenderer()) } else { content }
    }
}

/// Draws each chip's box behind its words, then the words: a chip wraps with its line like any
/// text, and still reads as one tag.
@available(iOS 18.0, *)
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
    private static func slanted(_ f: UIFont) -> UIFont {
        UIFont(descriptor: f.fontDescriptor.withMatrix(CGAffineTransform(a: 1, b: 0, c: 0.2, d: 1, tx: 0, ty: 0)), size: f.pointSize)
    }

    private static func words(_ spans: [ChatSpan], _ style: TypeStyle) -> AttributedString {
        var out = AttributedString()
        for s in spans {
            var a = AttributedString(s.text)
            if s.bold || s.italic {
                let f = (s.bold ? style.weight(650) : style).uiFont()
                a.font = Font(s.italic ? slanted(f) : f)
            }
            if s.strike { a.strikethroughStyle = .single }
            out += a
        }
        return out
    }

    /// Words with each custom emoji they name (":name:", one of `emojis`) drawn as its picture, the
    /// height of a line of them. One whose picture is not here yet stays as written until it is.
    private static func pictured(_ spans: [ChatSpan], _ style: TypeStyle, _ emojis: [String: String]) -> Text {
        if emojis.isEmpty || !spans.contains(where: { $0.text.contains(":") }) { return Text(words(spans, style)) }
        let known = Set(emojis.keys)
        let side = (style.uiFont().pointSize * 1.3).rounded()
        var out = Text(verbatim: "")
        for s in spans {
            for part in ChatEmojiText.parts(s.text, known: known) {
                switch part {
                case .text(let t):
                    var piece = s
                    piece.text = t
                    out = out + Text(words([piece], style))
                case .emoji(let name):
                    if let url = emojis[name], let pic = ChatEmojiPics.shared.picture(url, side: side) {
                        out = out + Text(Image(uiImage: pic)).baselineOffset(-side * 0.22).accessibilityLabel(name.replacingOccurrences(of: "_", with: " "))
                    } else {
                        var piece = s
                        piece.text = ":\(name):"
                        out = out + Text(words([piece], style))
                    }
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

    private static func chip(_ chip: ChatChip, id: Int, style: TypeStyle, ink: Color, mine: Bool) -> Text {
        let small = style.size(style.size * 0.88)
        if chip.kind == "mention" {
            let tone = toneOf(chip.who?.uuid ?? chip.who?.id)
            var a = AttributedString("\u{2009}" + whole(chip.label) + "\u{2009}")
            a.font = small.weight(550).font
            a.foregroundColor = mine ? ink : tone.ink
            return ChatChipMark(id: id, fill: mine ? ink.opacity(0.16) : tone.tint, edge: nil, radius: 4).on(a)
        }
        let strong = mine ? ink : Ui.ink
        let quiet = mine ? ink.opacity(0.75) : Ui.textMuted
        var a = AttributedString("\u{2005}\u{2060}")
        var icon = AttributedString(Ph.named(chip.icon) ?? Ph.link)
        icon.font = Font(Fonts.phosphor(small.uiFont().pointSize + 1))
        icon.foregroundColor = mine ? ink : Ui.secondary
        icon.baselineOffset = -1.5
        a += icon
        a += AttributedString("\u{2060}\u{2005}\u{2060}")   // the icon never parts from its words at a line's end
        if !chip.label.isEmpty {
            var l = AttributedString(whole(chip.label))
            l.font = small.weight(550).font
            l.foregroundColor = strong
            var h = AttributedString("\u{00A0}\u{2009}" + whole(chip.host))
            h.font = small.font
            h.foregroundColor = quiet
            a += l
            a += h
        } else {
            var h = AttributedString(whole(chip.host))
            h.font = small.weight(550).font
            h.foregroundColor = strong
            var p = AttributedString(whole(chip.path, path: true))
            p.font = small.font
            p.foregroundColor = quiet
            a += h
            a += p
        }
        a += AttributedString("\u{2060}\u{2005}")
        if let url = chip.url { a.link = url }
        let fill = mine ? ink.opacity(0.08) : Ui.background.opacity(0.7)
        let edge = mine ? ink.opacity(0.32) : Ui.ink.opacity(0.1)
        return ChatChipMark(id: id, fill: fill, edge: edge, radius: 6).on(a)
    }

    /// A line's pieces as one text: words as written, chips as tags, code in its own face.
    static func line(_ pieces: [ChatPiece], style: TypeStyle, ink: Color, mine: Bool, emojis: [String: String] = [:]) -> (text: Text, chips: Bool) {
        if pieces.count == 1, case .words(let spans) = pieces[0] { return (pictured(spans, style, emojis), false) }
        var out = Text(verbatim: "")
        var n = 0
        for p in pieces {
            switch p {
            case .words(let spans):
                out = out + pictured(spans, style, emojis)
            case .code(let c):
                n += 1
                let size = style.uiFont().pointSize * 0.88
                var code = AttributedString("\u{2005}\(c)\u{2005}")
                code.font = Font(UIFont.monospacedSystemFont(ofSize: size, weight: .regular))
                out = out + ChatChipMark(id: n, fill: ink.opacity(mine ? 0.16 : 0.07), edge: nil, radius: 4).on(code)
            case .chip(let c):
                n += 1
                out = out + chip(c, id: n, style: style, ink: ink, mine: mine)
            }
        }
        return (out, n > 0)
    }

    /// A link was tapped: what Beetle opens itself (a file, Briefcase, Write, a chat) opens here,
    /// anything else in the phone's own browser sheet.
    static func open(_ url: URL) { Open.link(url) }

    /// Opens an address inside Beetle, in the phone's own browser sheet.
    static func browser(_ url: URL) {
        guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else {
            UIApplication.shared.open(url)
            return
        }
        guard let top = Open.top() else {
            UIApplication.shared.open(url)
            return
        }
        let safari = SFSafariViewController(url: url)
        safari.preferredControlTintColor = UIColor(Ui.accent)
        safari.dismissButtonStyle = .close
        top.present(safari, animated: true)
    }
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
    }

    @ViewBuilder private func block(_ b: ChatBlock) -> some View {
        let style = Txt.bubble
        switch b {
        case .para(let t):
            ChatRichLine(text: t, markdown: true, ink: ink, mine: mine, names: names, emojis: emojis)
        case .heading(let level, let t):
            ChatRichLine(text: t, markdown: true, style: style.weight(650).size(level <= 2 ? 18 : 16), ink: ink, mine: mine, names: names, emojis: emojis)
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
            let hang = style.uiFont().pointSize * (0.56 * CGFloat(room) + 0.5)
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
private struct ChatCode: View {
    var code: String
    var ink: Color
    @State private var copied = false

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            Text(verbatim: code).type(Txt.mono.color(ink)).fixedSize().padding(.leading, 10).padding(.trailing, 36).padding(.vertical, 10)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(ink.opacity(0.055), in: Shapes.control)
        .overlay(alignment: .topTrailing) {
            Button {
                UIPasteboard.general.string = code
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
            .background(Ui.background, in: Shapes.container)
            .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
            .contentShape(Shapes.container)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Link to \(shown.host)")
    }
}
