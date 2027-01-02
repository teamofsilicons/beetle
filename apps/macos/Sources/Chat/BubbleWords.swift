import AppKit
import SwiftUI

// The words in a bubble, in the Mac's own text view: they are selected, looked up and dragged out as text is
// everywhere on a Mac. What is written in which way is decided in Shared (`ChatText`, `ChatMarkdown`).

extension NSAttributedString.Key {
    /// How tall this line is and where its letters stand (`LineLook`).
    fileprivate static let line = NSAttributedString.Key("beetle.line")
    /// On the first letter of a block: how much room is over it.
    fileprivate static let gap = NSAttributedString.Key("beetle.gap")
    /// The tag these letters are on (`TagLook`).
    fileprivate static let tag = NSAttributedString.Key("beetle.tag")
    /// A bar beside a quote, and a line across the bubble: their colours.
    fileprivate static let bar = NSAttributedString.Key("beetle.bar")
    fileprivate static let across = NSAttributedString.Key("beetle.across")
}

private final class LineLook: NSObject {
    let height: CGFloat, baseline: CGFloat, slack: CGFloat
    init(_ style: TypeStyle) {
        let f = style.native, own = f.ascender - f.descender + f.leading
        height = max(style.line, own)
        slack = height - own
        baseline = slack / 2 + f.ascender
    }
}

private final class TagLook: NSObject {
    let fill: NSColor, edge: NSColor?, radius: CGFloat
    /// What it says when it is copied: a link's address, not the tag drawn for it.
    let plain: String
    var up: CGFloat = 0, down: CGFloat = 0
    init(_ m: ChatChipMark, plain: String) { fill = NSColor(m.fill); edge = m.edge.map { NSColor($0) }; radius = m.radius; self.plain = plain }
}

/// A message's words, ready to be drawn: pieces of text, with each block of code on its own between them.
@MainActor
enum WordsSet {
    enum Part { case words(NSAttributedString, full: Bool), code(String) }

    static func parts(_ text: String, markdown: Bool, ink: Color, mine: Bool, names: ChatNames, emojis: [String: String]) -> [Part] {
        func line(_ t: String, _ markdown: Bool, _ style: TypeStyle, _ ink: Color, dent: CGFloat = 0, first: CGFloat? = nil) -> NSMutableAttributedString {
            set(ChatText.runs(ChatText.pieces(t, markdown: markdown, names: names), style: style, ink: ink, mine: mine, emojis: emojis), style, ink, dent: dent, first: first)
        }
        if !markdown { return [.words(line(text, false, Txt.bubble, ink), full: false)] }
        var out: [Part] = [], open = NSMutableAttributedString(), full = false
        func close() {
            if open.length > 0 { out.append(.words(open, full: full)) }
            open = NSMutableAttributedString(); full = false
        }
        func add(_ s: NSMutableAttributedString, gap: CGFloat = 6) {
            guard s.length > 0 else { return }
            if open.length > 0 {
                open.append(NSAttributedString(string: "\n", attributes: open.attributes(at: open.length - 1, effectiveRange: nil).filter { $0.key != .tag && $0.key != .gap && $0.key != .attachment && $0.key != .link }))
                s.addAttribute(.gap, value: gap, range: NSRange(location: 0, length: 1))
            }
            open.append(s)
        }
        let style = Txt.bubble
        for b in ChatText.blocks(text) {
            switch b {
            case .para(let t): add(line(t, true, style, ink))
            case .heading(let level, let t): add(line(t, true, style.weight(650).size(level <= 2 ? Txt.bubbleHeads.0 : Txt.bubbleHeads.1), ink))
            case .quote(let t):
                let s = line(t, true, style, ink.opacity(0.8), dent: 11, first: 11)
                s.addAttribute(.bar, value: NSColor(ink.opacity(0.25)), range: NSRange(location: 0, length: s.length))
                add(s)
            case .items(let items):
                // Each row's own mark, in a column as wide as the longest one, so the words line up.
                let hang = style.native.pointSize * (0.56 * CGFloat(items.map { $0.mark.count }.max() ?? 1) + 0.5)
                for (i, item) in items.enumerated() {
                    let from = CGFloat(item.depth) * 16, to = from + hang + 4
                    let s = set([ChatRun(text: item.mark + "\t", ink: ink.opacity(0.6))], style, ink, dent: to, first: from)
                    s.append(line(item.text, true, style, ink, dent: to, first: to))
                    // (A paragraph is as its first letter says: the lines written under a row start where its words do.)
                    add(s, gap: i == 0 ? 6 : 3)
                }
            case .code(_, let code): close(); out.append(.code(code))
            case .rule:
                let s = set([ChatRun(text: "\u{200B}")], style.size(6, line: 9), ink)
                s.addAttribute(.across, value: NSColor(ink.opacity(0.15)), range: NSRange(location: 0, length: 1))
                add(s)
                full = true
            }
        }
        close()
        return out
    }

    static func set(_ runs: [ChatRun], _ style: TypeStyle, _ ink: Color, dent: CGFloat = 0, first: CGFloat? = nil) -> NSMutableAttributedString {
        let p = NSMutableParagraphStyle()
        p.firstLineHeadIndent = first ?? dent
        p.headIndent = dent
        if dent > 0 { p.tabStops = [NSTextTab(textAlignment: .left, location: dent)]; p.defaultTabInterval = 28 }
        let base: [NSAttributedString.Key: Any] = [.font: style.native, .foregroundColor: NSColor(ink), .kern: style.tracking * style.size, .paragraphStyle: p, .line: LineLook(style)]
        let out = NSMutableAttributedString()
        var tag: (id: Int, look: TagLook)?
        for r in runs {
            var a = base
            if let m = r.mark {
                if tag?.id != m.id {
                    let said = r.link?.absoluteString ?? runs.filter { $0.mark?.id == m.id }.map(\.text).joined()
                    tag = (m.id, TagLook(m, plain: BubbleText.plain(said)))
                }
                let f = r.font ?? style.native
                if r.lift == 0 { tag?.look.up = max(tag?.look.up ?? 0, f.ascender); tag?.look.down = max(tag?.look.down ?? 0, -f.descender) }
                a[.tag] = tag?.look
            }
            if let pic = r.picture {
                let it = NSTextAttachment()
                it.image = pic
                it.bounds = CGRect(x: 0, y: r.lift, width: pic.size.width, height: pic.size.height)
                it.image?.accessibilityDescription = r.text
                let s = NSMutableAttributedString(attachment: it)
                s.addAttributes(a, range: NSRange(location: 0, length: s.length))
                out.append(s)
                continue
            }
            if let f = r.font { a[.font] = f }
            if let c = r.ink { a[.foregroundColor] = NSColor(c) }
            if r.lift != 0 { a[.baselineOffset] = r.lift }
            if r.strike { a[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
            if let u = r.link { a[.link] = u }
            out.append(NSAttributedString(string: r.text, attributes: a))
        }
        return out
    }

    static func code(_ code: String, _ ink: Color) -> NSAttributedString { set([ChatRun(text: code)], Txt.mono, ink) }
}

/// Lays the words out in lines of one height, and draws what is behind them: tags, a quote's bar, a line across.
private final class WordsLayout: NSLayoutManager, NSLayoutManagerDelegate {
    override init() { super.init(); delegate = self; usesFontLeading = false }
    required init?(coder: NSCoder) { nil }

    func layoutManager(_ lm: NSLayoutManager, shouldSetLineFragmentRect line: UnsafeMutablePointer<NSRect>, lineFragmentUsedRect used: UnsafeMutablePointer<NSRect>,
                       baselineOffset: UnsafeMutablePointer<CGFloat>, in box: NSTextContainer, forGlyphRange glyphs: NSRange) -> Bool {
        guard let words = textStorage else { return false }
        let at = lm.characterIndexForGlyph(at: glyphs.location)
        guard at < words.length, let look = words.attribute(.line, at: at, effectiveRange: nil) as? LineLook else { return false }
        // The first line starts where its letters do, so what is over the words in a bubble is what is beside them.
        let over = at == 0 ? -look.slack / 2 : (words.attribute(.gap, at: at, effectiveRange: nil) as? CGFloat ?? 0)
        line.pointee.size.height = look.height + over
        used.pointee.size.height = look.height + over
        used.pointee.origin.y = line.pointee.origin.y
        baselineOffset.pointee = look.baseline + over
        return true
    }

    /// What is under the last line's letters, which the bubble leaves out too.
    var under: CGFloat {
        guard let words = textStorage, words.length > 0 else { return 0 }
        return (words.attribute(.line, at: words.length - 1, effectiveRange: nil) as? LineLook).map { $0.slack / 2 } ?? 0
    }

    override func drawBackground(forGlyphRange glyphs: NSRange, at origin: NSPoint) {
        if let words = textStorage, let box = textContainers.first {
            let chars = characterRange(forGlyphRange: glyphs, actualGlyphRange: nil)
            words.enumerateAttribute(.tag, in: chars) { v, range, _ in
                guard let tag = v as? TagLook else { return }
                let of = glyphRange(forCharacterRange: range, actualCharacterRange: nil)
                enumerateLineFragments(forGlyphRange: of) { line, _, _, on, _ in
                    let part = NSIntersectionRange(on, of)
                    guard part.length > 0, let look = words.attribute(.line, at: self.characterIndexForGlyph(at: part.location), effectiveRange: nil) as? LineLook else { return }
                    let wide = self.boundingRect(forGlyphRange: part, in: box)
                    let base = line.maxY - look.height + look.baseline
                    self.draw(tag, NSRect(x: wide.minX + origin.x, y: base - tag.up + origin.y, width: wide.width, height: tag.up + tag.down).insetBy(dx: 0, dy: 0.5))
                }
            }
            words.enumerateAttribute(.bar, in: chars) { v, range, _ in
                guard let c = v as? NSColor else { return }
                let r = boundingRect(forGlyphRange: glyphRange(forCharacterRange: range, actualCharacterRange: nil), in: box)
                let gap = words.attribute(.gap, at: range.location, effectiveRange: nil) as? CGFloat ?? 0
                c.setFill()
                NSBezierPath(roundedRect: NSRect(x: origin.x, y: r.minY + gap + 3 + origin.y, width: 3, height: max(4, r.height - gap - 6)), xRadius: 1.5, yRadius: 1.5).fill()
            }
            words.enumerateAttribute(.across, in: chars) { v, range, _ in
                guard let c = v as? NSColor else { return }
                let r = lineFragmentRect(forGlyphAt: glyphIndexForCharacter(at: range.location), effectiveRange: nil)
                c.setFill()
                NSRect(x: origin.x, y: (r.maxY - 5 + origin.y).rounded(), width: box.size.width, height: 1).fill()
            }
        }
        super.drawBackground(forGlyphRange: glyphs, at: origin)
    }

    private func draw(_ tag: TagLook, _ r: NSRect) {
        tag.fill.setFill()
        NSBezierPath(roundedRect: r, xRadius: tag.radius, yRadius: tag.radius).fill()
        guard let edge = tag.edge else { return }
        edge.setStroke()
        NSBezierPath(roundedRect: r.insetBy(dx: 0.5, dy: 0.5), xRadius: tag.radius, yRadius: tag.radius).stroke()
    }
}

/// Words made ready to be drawn: laid out once for each width they are given, and never again. The text view that
/// shows them takes them as they are.
@MainActor
final class WordsBox {
    fileprivate let words = NSTextStorage()
    fileprivate let layout = WordsLayout()
    let box = NSTextContainer(size: NSSize(width: 100, height: CGFloat.greatestFiniteMagnitude))
    private var full = false
    private var sizes: [CGFloat: CGSize] = [:]
    private var laid: CGFloat = 0
    private var measuring = false

    init(_ s: NSAttributedString? = nil, full: Bool = false) {
        box.lineFragmentPadding = 0
        box.widthTracksTextView = false
        layout.addTextContainer(box)
        words.addLayoutManager(layout)
        if let s { put(s, full: full) }
    }

    func put(_ s: NSAttributedString, full: Bool) {
        self.full = full
        words.setAttributedString(s)
        sizes = [:]
        laid = 0
    }

    /// As wide as its longest line and as tall as its lines, in this much room.
    func size(in room: CGFloat?) -> CGSize {
        let w = min(max(room ?? 100_000, 24), 100_000)
        if let known = sizes[w] { return known }
        // (Given another width the system has a word with the view they are in, which would have them laid out for its own.)
        measuring = true
        defer { measuring = false }
        lay(w)
        layout.ensureLayout(for: box)
        // (Line by line: asked for all of it, the system answers with the whole room once the words were laid out before.)
        var wide: CGFloat = 0
        layout.enumerateLineFragments(forGlyphRange: layout.glyphRange(for: box)) { _, used, _, _, _ in if used.maxX > wide { wide = used.maxX } }
        let s = CGSize(width: full && w < 100_000 ? w : min(w, wide.rounded(.up)), height: max(0, layout.usedRect(for: box).maxY - layout.under))
        sizes[w] = s
        return s
    }

    private func lay(_ w: CGFloat) {
        guard laid != w else { return }
        laid = w
        box.size = NSSize(width: w, height: .greatestFiniteMagnitude)
    }

    /// Shown this wide. Measured in more room than it takes, its lines break at the same places in what it takes.
    fileprivate func shown(_ w: CGFloat, inset: CGFloat, leading: Bool) {
        if measuring { return }
        if let at = sizes[laid], abs(at.width - w) < 1, laid < 100_000, inset == 0, leading { return }
        lay(w - inset * 2 + 0.5)
    }
}

/// The words of one bubble. They can be selected and not written in; whoever starts typing writes in the message field.
final class BubbleText: NSTextView {
    private(set) var said: WordsBox?
    private var words: NSTextStorage? { said?.words }
    private var key: AnyHashable?

    static func make(_ with: WordsBox? = nil, mine: Bool = false) -> BubbleText {
        let said = with ?? WordsBox()
        let v = BubbleText(frame: .zero, textContainer: said.box)
        v.said = said
        v.isEditable = false
        v.isSelectable = true
        v.drawsBackground = false
        v.textContainerInset = .zero
        v.isVerticallyResizable = false
        v.isHorizontallyResizable = false
        v.linkTextAttributes = [.cursor: NSCursor.pointingHand]
        v.ink(mine)
        if #available(macOS 15.0, *) { v.writingToolsBehavior = .none }
        return v
    }

    /// On the accent the system's own colour for what is selected is not to be seen.
    private func ink(_ mine: Bool) { selectedTextAttributes = [.backgroundColor: mine ? NSColor.white.withAlphaComponent(0.32) : NSColor.selectedTextBackgroundColor] }

    /// Puts these words in it, once for each `key`. What is selected stays so while an answer is being written out.
    func show(_ s: NSAttributedString, full: Bool, mine: Bool, key: AnyHashable) {
        guard self.key != key else { return }
        self.key = key
        let picked = selectedRange()
        said?.put(s, full: full)
        if picked.length > 0, NSMaxRange(picked) <= s.length { setSelectedRange(picked) }
        ink(mine)
        needsDisplay = true
    }

    func size(in room: CGFloat?) -> CGSize { said?.size(in: room) ?? .zero }

    override func setFrameSize(_ s: NSSize) {
        super.setFrameSize(s)
        if s.width > 1 { said?.shown(s.width, inset: textContainerInset.width, leading: baseWritingDirection != .rightToLeft) }
    }

    override var isOpaque: Bool { false }
    override var intrinsicContentSize: NSSize { NSSize(width: NSView.noIntrinsicMetric, height: NSView.noIntrinsicMetric) }

    // ---------- clicks and keys ----------

    override func clicked(onLink link: Any, at i: Int) { if let u = link as? URL { ChatText.open(u) } }

    /// A click that selects nothing leaves the caret where messages are written.
    override func mouseDown(with e: NSEvent) {
        let writing = window?.firstResponder as? ChatTextView
        super.mouseDown(with: e)
        if selectedRange().length == 0, let writing, window?.firstResponder === self { window?.makeFirstResponder(writing) }
    }

    override func resignFirstResponder() -> Bool {
        let ok = super.resignFirstResponder()
        if ok, selectedRange().length > 0 { setSelectedRange(NSRange(location: 0, length: 0)) }
        return ok
    }

    override func keyDown(with e: NSEvent) {
        let mods = e.modifierFlags.intersection([.command, .control])
        if e.keyCode == 53 { ChatPage.current?.focus.focus(); return }
        if mods.isEmpty, let c = e.characters?.unicodeScalars.first, c.value >= 32, c.value != 127, !(0xF700...0xF8FF).contains(c.value), let page = ChatPage.current {
            page.focus.focus()
            if let w = window?.firstResponder, w !== self { w.keyDown(with: e); return }
        }
        // The arrows with Shift change what is selected; the rest moves the thread.
        if e.modifierFlags.contains(.shift) { super.keyDown(with: e) } else { nextResponder?.keyDown(with: e) }
    }

    /// A click on what is selected: then the message's menu has what can be done with that too (ChatMenus.swift).
    func onPicked(_ e: NSEvent) -> Bool {
        let r = selectedRange()
        guard r.length > 0, let layout = layoutManager, let box = textContainer else { return false }
        let at = convert(e.locationInWindow, from: nil)
        return layout.boundingRect(forGlyphRange: layout.glyphRange(forCharacterRange: r, actualCharacterRange: nil), in: box).insetBy(dx: -2, dy: -2).contains(at)
    }
    override func menu(for e: NSEvent) -> NSMenu? { onPicked(e) ? super.menu(for: e) : nil }
    override func rightMouseDown(with e: NSEvent) { if onPicked(e) { super.rightMouseDown(with: e) } else { nextResponder?.rightMouseDown(with: e) } }

    // ---------- copying ----------

    /// Without what only keeps a tag in one piece.
    nonisolated static func plain(_ s: String) -> String {
        String(String.UnicodeScalarView(s.unicodeScalars.filter { ![0x2060, 0x200B, 0x2005, 0x2009, 0xFFFC].contains($0.value) }.map { $0.value == 0xA0 ? " " : $0 }))
    }

    /// What is selected as it was written: a link is its address.
    var pickedWords: String {
        guard let words, selectedRange().length > 0 else { return "" }
        var out = "", last: TagLook?
        words.enumerateAttributes(in: selectedRange()) { a, r, _ in
            if let tag = a[.tag] as? TagLook { if tag !== last { out += tag.plain }; last = tag; return }
            last = nil
            out += (a[.attachment] as? NSTextAttachment)?.image?.accessibilityDescription.map { ":\($0.replacingOccurrences(of: " ", with: "_")):" } ?? Self.plain((words.string as NSString).substring(with: r))
        }
        return out.replacingOccurrences(of: "\t", with: " ")
    }

    override var writablePasteboardTypes: [NSPasteboard.PasteboardType] { [.string] }
    override func writeSelection(to board: NSPasteboard, type: NSPasteboard.PasteboardType) -> Bool { board.setString(pickedWords, forType: .string) }
}

/// A message's words in a bubble: what `ChatRichText` is on the Mac.
struct BubbleWords: View {
    var text: String
    var markdown: Bool
    var ink: Color
    var mine: Bool
    var names: ChatNames
    var emojis: [String: String]

    private struct Key: Hashable { var text: String, markdown: Bool, stamp: Int, ink: Color, mine: Bool, pictures: Int, at: Int }

    var body: some View {
        let pictures = emojis.isEmpty ? 0 : ChatEmojiPics.shared.stamp
        let parts = WordsSet.parts(text, markdown: markdown, ink: ink, mine: mine, names: names, emojis: emojis)
        if parts.count == 1 { part(parts[0], 0, pictures) } else {
            VStack(alignment: .leading, spacing: 6) { ForEach(parts.indices, id: \.self) { i in part(parts[i], i, pictures) } }
        }
    }

    @ViewBuilder private func part(_ p: WordsSet.Part, _ i: Int, _ pictures: Int) -> some View {
        switch p {
        case .words(let s, let full): Words(words: s, full: full, mine: mine, key: Key(text: text, markdown: markdown, stamp: names.stamp, ink: ink, mine: mine, pictures: pictures, at: i))
        case .code(let code): ChatCode(code: code, ink: ink)
        }
    }

    private struct Words: NSViewRepresentable {
        var words: NSAttributedString, full: Bool, mine: Bool, key: Key
        func makeNSView(context: Context) -> BubbleText { let v = BubbleText.make(); updateNSView(v, context: context); return v }
        func updateNSView(_ v: BubbleText, context: Context) { v.show(words, full: full, mine: mine, key: key) }
        func sizeThatFits(_ p: ProposedViewSize, nsView v: BubbleText, context: Context) -> CGSize? { v.size(in: p.width) }
    }
}

/// Code in a bubble: lines that are not broken. Longer than the bubble is wide, it scrolls sideways; up and down stays the thread's.
struct BubbleCode: NSViewRepresentable {
    var code: String
    var ink: Color

    private struct Key: Hashable { var code: String, ink: Color }

    final class Side: NSScrollView {
        let text: BubbleText
        init(_ said: WordsBox? = nil) {
            text = BubbleText.make(said)
            super.init(frame: .zero)
            drawsBackground = false
            hasVerticalScroller = false
            hasHorizontalScroller = false
            verticalScrollElasticity = .none
            text.textContainerInset = NSSize(width: 10, height: 10)
            documentView = text
        }
        required init?(coder: NSCoder) { nil }
        override func scrollWheel(with e: NSEvent) {
            if abs(e.scrollingDeltaX) > abs(e.scrollingDeltaY), text.frame.width > contentSize.width + 1 { super.scrollWheel(with: e) } else { nextResponder?.scrollWheel(with: e) }
        }
        override func setFrameSize(_ s: NSSize) { super.setFrameSize(s); fit() }
        func fit() {
            let own = text.size(in: nil)
            text.setFrameSize(NSSize(width: max(contentSize.width, own.width + 46), height: own.height + 20))
        }
    }

    func makeNSView(context: Context) -> Side {
        let s = Side()
        updateNSView(s, context: context)
        return s
    }
    func updateNSView(_ s: Side, context: Context) { s.text.show(WordsSet.code(code, ink), full: false, mine: false, key: Key(code: code, ink: ink)); s.fit() }
    func sizeThatFits(_ p: ProposedViewSize, nsView s: Side, context: Context) -> CGSize? {
        let own = s.text.size(in: nil)
        return CGSize(width: min(p.width ?? .infinity, own.width + 46), height: own.height + 20)
    }
}

/// A message's words, made ready once and kept: read, set and measured when they are first wanted, and only drawn from
/// then on, however often the message comes into sight, its chat is opened or a panel slides. (What Pretext does for
/// the web: `prepare` once, then nothing but sums.)
@MainActor
final class Said {
    enum Piece { case words(WordsBox), code(String, WordsBox) }

    struct Laid { var size: CGSize, spots: [CGRect] }

    let pieces: [Piece]
    private var laid: [CGFloat: Laid] = [:]

    /// The row it is drawn in. Words are in one view at a time: for a message that says the same as another, or is in two
    /// windows, they are made once more.
    weak var shownBy: NSView?

    private let parts: [WordsSet.Part], ink: Color
    func another() -> Said { let s = Said(parts, ink); s.from = origin; return s }
    private var from: Said?
    var origin: Said { from ?? self }

    private init(_ parts: [WordsSet.Part], _ ink: Color) {
        self.parts = parts
        self.ink = ink
        pieces = parts.map { p in
            switch p {
            case .words(let s, let full): return .words(WordsBox(s, full: full))
            case .code(let c): return .code(c, WordsBox(WordsSet.code(c, ink)))
            }
        }
    }

    /// Where each piece is and how big all of it is, in this much room.
    func lay(in room: CGFloat) -> Laid {
        if let l = laid[room] { return l }
        var y: CGFloat = 0, wide: CGFloat = 0, spots: [CGRect] = []
        for p in pieces {
            if !spots.isEmpty { y += 6 }
            switch p {
            case .words(let b):
                let s = b.size(in: room)
                spots.append(CGRect(x: 0, y: y, width: s.width, height: s.height))
            // Code takes the whole width.
            case .code(_, let b): spots.append(CGRect(x: 0, y: y, width: room, height: b.size(in: nil).height + 20))
            }
            y = spots[spots.count - 1].maxY
            wide = max(wide, spots[spots.count - 1].width)
        }
        let l = Laid(size: CGSize(width: wide, height: y), spots: spots)
        laid[room] = l
        return l
    }

    private struct Key: Hashable { var id: String, text: String, markdown: Bool, stamp: Int, ink: Color, mine: Bool }
    private static var kept: [Key: (said: Said, at: Int)] = [:]
    private static var now = 0
    private static let most = 1200
    /// Every size of them is another now.
    static func forget() { kept = [:] }

    static func of(_ id: String, _ text: String, markdown: Bool, ink: Color, mine: Bool, names: ChatNames) -> Said {
        now += 1
        let key = Key(id: id, text: text, markdown: markdown, stamp: names.stamp, ink: ink, mine: mine)
        if let k = kept[key] { kept[key]?.at = now; return k.said }
        let s = Said(WordsSet.parts(text, markdown: markdown, ink: ink, mine: mine, names: names, emojis: [:]), ink)
        kept[key] = (s, now)
        if kept.count > most { let old = kept.values.map(\.at).sorted()[kept.count / 3]; kept = kept.filter { $0.value.at > old } }
        return s
    }
}
