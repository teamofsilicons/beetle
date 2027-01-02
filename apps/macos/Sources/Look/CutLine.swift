import AppKit
import SwiftUI

/// A layer that only ever shows what it is told to, at once.
class StillLayer: CALayer {
    override func action(forKey event: String) -> CAAction? { nil }
}

final class StillShape: CAShapeLayer {
    override func action(forKey event: String) -> CAAction? { nil }
}

/// One line of words that is cut with a "…" where its room ends. It is drawn once, in one piece: with more room or less
/// only where it is cut moves, so what it is on can be made wider and narrower without anything being drawn.
@MainActor
final class CutLine {
    private let line = StillLayer(), dots = StillLayer()
    private var words = NSAttributedString(), more = NSAttributedString(), scale: CGFloat = 2
    private(set) var width: CGFloat = 0
    private(set) var height: CGFloat = 0
    private var text = "", size: CGFloat = 0, weight: CGFloat = 0
    /// Where it can be cut, found out when it first has to be; and how wide its "…" is.
    private var stops: [CGFloat]?, dotted: CGFloat = 0
    /// Words written from the right are cut by the system: they are drawn for each room.
    private var back = false

    /// No longer than what the widest room shows.
    static let letters = 160, widest: CGFloat = 440

    init(in layer: CALayer) {
        for l in [line, dots] {
            l.anchorPoint = .zero
            l.contentsGravity = .left
            l.masksToBounds = true
            layer.addSublayer(l)
        }
    }

    var hidden = false { didSet { line.isHidden = hidden; dots.isHidden = hidden || !cut } }
    private var cut = false

    /// What it says from now on, in the light or dark of the moment.
    func put(_ s: String, _ style: TypeStyle, scale: CGFloat) {
        text = s.count > Self.letters ? String(s.prefix(Self.letters)) : s
        size = style.size; weight = style.weight
        words = Self.set(text, style)
        self.scale = scale
        let f = style.native
        height = ((f.ascender - f.descender + f.leading) * 2).rounded(.up) / 2
        width = (words.size().width * 2).rounded(.up) / 2
        back = text.unicodeScalars.contains { LineCut.back($0) }
        stops = nil
        line.contentsScale = scale; dots.contentsScale = scale
        more = Self.set("…", style)
        dotted = (more.size().width * 2).rounded(.up) / 2
        dots.bounds = CGRect(x: 0, y: 0, width: dotted, height: height)
        dots.contents = nil
        drawn = 0
    }
    private var drawn: CGFloat = 0
    private static func set(_ s: String, _ style: TypeStyle) -> NSAttributedString {
        // (Its colour is settled here: the picture is drawn later, when nothing says any more whether it is light or dark.)
        let c = NSColor(style.color), now = NSColor(cgColor: c.cgColor) ?? c
        return NSAttributedString(string: s, attributes: [.font: style.native, .foregroundColor: now, .kern: style.tracking * style.size])
    }

    /// (A picture of its own, not the layer's: the system draws a layer again when it likes, and would as it is cut then.)
    private func draw(_ s: NSAttributedString, _ wide: CGFloat, cut: Bool = false) -> CGImage? {
        guard wide > 0, height > 0, let c = CGContext(data: nil, width: Int((wide * scale).rounded(.up)), height: Int((height * scale).rounded(.up)), bitsPerComponent: 8, bytesPerRow: 0,
                                                      space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) else { return nil }
        c.translateBy(x: 0, y: CGFloat(c.height)); c.scaleBy(x: scale, y: -scale)
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(cgContext: c, flipped: true)
        // (With room beyond the edge, or the last word might go to a line of its own.)
        s.draw(with: NSRect(x: 0, y: 0, width: cut ? wide : max(wide, width) + 20, height: height), options: cut ? [.usesLineFragmentOrigin, .truncatesLastVisibleLine] : [.usesLineFragmentOrigin])
        NSGraphicsContext.restoreGraphicsState()
        return c.makeImage()
    }

    /// Where it begins, and the room it has there.
    func place(_ at: CGPoint, room: CGFloat) {
        let room = max(0, room)
        var wide = width
        cut = width > room + 0.25
        if back {
            wide = min(width, room)
            cut = false
            if drawn != wide { line.contents = draw(words, wide, cut: true); drawn = wide }
        } else {
            if drawn == 0 { drawn = min(width, Self.widest); line.contents = draw(words, drawn) }
            if cut {
                if stops == nil { stops = LineCut.stops(words) }
                wide = LineCut.at(stops!, room: room - dotted)
                if dots.contents == nil { dots.contents = draw(more, dotted) }
            }
        }
        let b = CGRect(x: 0, y: 0, width: wide, height: height)
        if line.bounds != b { line.bounds = b }
        line.position = at
        if cut { dots.position = CGPoint(x: at.x + wide, y: at.y) }
        if dots.isHidden == cut || hidden { dots.isHidden = hidden || !cut }
    }
}

/// Where a line that is too long for its room ends.
enum LineCut {
    /// Where each letter ends, from the left.
    static func stops(_ s: NSAttributedString) -> [CGFloat] {
        let line = CTLineCreateWithAttributedString(s), text = s.string as NSString
        var out: [CGFloat] = [], i = 0
        while i < text.length {
            let one = text.rangeOfComposedCharacterSequence(at: i)
            i = NSMaxRange(one)
            // (Nothing between a word and its "…".)
            let blank = text.substring(with: one) == " "
            out.append(blank ? out.last ?? 0 : CTLineGetOffsetForStringIndex(line, i, nil))
        }
        return out
    }

    /// The last of them that is in the room; 0, not one is.
    static func at(_ stops: [CGFloat], room: CGFloat) -> CGFloat {
        var a = 0, b = stops.count
        while a < b { let m = (a + b) / 2; if stops[m] <= room { a = m + 1 } else { b = m } }
        return a == 0 ? 0 : stops[a - 1]
    }

    /// A letter of a script that is written from the right.
    static func back(_ u: Unicode.Scalar) -> Bool {
        switch u.value {
        case 0x0590...0x08FF, 0xFB1D...0xFDFF, 0xFE70...0xFEFC, 0x10800...0x10FFF, 0x1E800...0x1EFFF: return true
        default: return false
        }
    }
}

/// Small drawings made with SwiftUI once and shown as pictures after that: a face, a count, an icon.
@MainActor
enum Stamp {
    private static let kept: NSCache<NSString, CGImage> = { let c = NSCache<NSString, CGImage>(); c.totalCostLimit = 32 * 1024 * 1024; return c }()

    /// `name` says all that it looks like, but for light or dark and how dense the screen is.
    static func of(_ name: String, dark: Bool, scale: CGFloat, @ViewBuilder _ view: () -> some View) -> CGImage? {
        let key = "\(name)|\(dark)|\(scale)" as NSString
        if let hit = kept.object(forKey: key) { return hit }
        let r = ImageRenderer(content: view().environment(\.colorScheme, dark ? .dark : .light))
        r.scale = scale
        var img: CGImage?
        NSAppearance(named: dark ? .darkAqua : .aqua)?.performAsCurrentDrawingAppearance { img = r.cgImage }
        if let img { kept.setObject(img, forKey: key, cost: img.bytesPerRow * img.height) }
        return img
    }

    static func forget() { kept.removeAllObjects() }
}

/// One of them on a page.
final class StampLayer: StillLayer {
    private(set) var size = CGSize.zero
    func put(_ img: CGImage?, scale: CGFloat) {
        anchorPoint = .zero
        contentsScale = scale
        contents = img
        size = img.map { CGSize(width: CGFloat($0.width) / scale, height: CGFloat($0.height) / scale) } ?? .zero
        bounds = CGRect(origin: .zero, size: size)
    }
}
