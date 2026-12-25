import AppKit

/// Lines of one height, whatever is written on them. An emoji, Hindi and Chinese are drawn from other
/// fonts than Beetle's, which are taller: here every line is as tall as one of plain letters, with the
/// letters in its middle, and so is the caret.
final class EvenLine: NSObject, NSLayoutManagerDelegate {
    let font: NSFont
    let height: CGFloat
    let ink: NSColor

    init(font: NSFont, height: CGFloat, ink: NSColor) {
        self.font = font; self.height = height; self.ink = ink
    }

    /// Where the letters stand, from the top of a line.
    var baseline: CGFloat { ((height - font.ascender + font.descender) / 2 + font.ascender).rounded(.toNearestOrAwayFromZero) }

    /// For the line nothing is written on yet (an empty box, after a Return), which is laid out by these alone.
    var attributes: [NSAttributedString.Key: Any] {
        let p = NSMutableParagraphStyle()
        p.minimumLineHeight = height
        p.maximumLineHeight = height
        return [.font: font, .foregroundColor: ink, .paragraphStyle: p]
    }

    /// A box of these lines, of plain words. It is its `layoutManager`'s delegate, which doesn't hold on to it.
    @MainActor
    func dress(_ v: NSTextView) {
        v.font = font
        v.textColor = ink
        v.defaultParagraphStyle = attributes[.paragraphStyle] as? NSParagraphStyle
        v.typingAttributes = attributes
        v.layoutManager?.delegate = self
    }

    /// How tall the words in a box are, as wide as it is.
    @MainActor
    func tall(_ v: NSTextView) -> CGFloat {
        guard let lm = v.layoutManager, let box = v.textContainer else { return height }
        lm.ensureLayout(for: box)
        return max(height, lm.usedRect(for: box).height)
    }

    /// How tall these words would be, this wide. Laid out aside: SwiftUI asks about widths a box never
    /// gets (none, and without end), and the box itself must not take them on.
    @MainActor
    func tall(_ words: String, width: CGFloat) -> CGFloat {
        if words != measured {
            measured = words
            heights = [:]
            aside.words.setAttributedString(NSAttributedString(string: words, attributes: attributes))
        }
        if let known = heights[width] { return known }
        aside.box.size = NSSize(width: min(width, 100_000), height: .greatestFiniteMagnitude)
        aside.layout.ensureLayout(for: aside.box)
        let tall = max(height, aside.layout.usedRect(for: aside.box).height)
        heights[width] = tall
        return tall
    }

    private var measured = "", heights: [CGFloat: CGFloat] = [:]
    private lazy var aside: (words: NSTextStorage, layout: NSLayoutManager, box: NSTextContainer) = {
        let words = NSTextStorage(), layout = NSLayoutManager(), box = NSTextContainer()
        box.lineFragmentPadding = 0
        layout.delegate = self
        layout.addTextContainer(box)
        words.addLayoutManager(layout)
        return (words, layout, box)
    }()

    func layoutManager(_ lm: NSLayoutManager, shouldSetLineFragmentRect line: UnsafeMutablePointer<NSRect>, lineFragmentUsedRect used: UnsafeMutablePointer<NSRect>,
                       baselineOffset: UnsafeMutablePointer<CGFloat>, in box: NSTextContainer, forGlyphRange glyphs: NSRange) -> Bool {
        line.pointee.size.height = height
        used.pointee.size.height = height
        used.pointee.origin.y = line.pointee.origin.y
        baselineOffset.pointee = baseline
        return true
    }
}

extension String {
    /// What of these words is another in `new`, and what stands there: the one piece between what both
    /// begin with and what both end with, counted as a text view counts. No emoji is cut in two.
    func changed(to new: String) -> (NSRange, String) {
        let a = self as NSString, b = new as NSString, most = min(a.length, b.length)
        var head = 0
        while head < most, a.character(at: head) == b.character(at: head) { head += 1 }
        if head > 0, UTF16.isLeadSurrogate(a.character(at: head - 1)) { head -= 1 }
        var tail = 0
        while tail < most - head, a.character(at: a.length - 1 - tail) == b.character(at: b.length - 1 - tail) { tail += 1 }
        if tail > 0, UTF16.isTrailSurrogate(a.character(at: a.length - tail)) { tail -= 1 }
        return (NSRange(location: head, length: a.length - head - tail), b.substring(with: NSRange(location: head, length: b.length - head - tail)))
    }
}
