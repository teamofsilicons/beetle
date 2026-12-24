import SwiftUI

/// A squircle: each corner is a quarter of a superellipse |x|⁴ + |y|⁴ = 1, which is what CSS draws
/// for `corner-shape: squircle` and what Silicon UI's corners are everywhere. Radii larger than half
/// a side shrink to fit, as CSS shrinks them.
struct Squircle: InsettableShape {
    var tl: CGFloat
    var tr: CGFloat
    var br: CGFloat
    var bl: CGFloat
    var inset: CGFloat = 0

    init(_ r: CGFloat) { tl = r; tr = r; br = r; bl = r }
    init(tl: CGFloat, tr: CGFloat, br: CGFloat, bl: CGFloat) { self.tl = tl; self.tr = tr; self.br = br; self.bl = bl }

    func path(in rect: CGRect) -> Path {
        let r = rect.insetBy(dx: inset, dy: inset)
        return squirclePath(r, max(0, tl - inset), max(0, tr - inset), max(0, br - inset), max(0, bl - inset))
    }

    func inset(by amount: CGFloat) -> Squircle { var s = self; s.inset += amount; return s }
}

private let squircleSteps = 14
private let squircleBend: [(CGFloat, CGFloat)] = (0...squircleSteps).map { i in
    let th = Double(i) / Double(squircleSteps) * .pi / 2
    return (CGFloat(1 - pow(cos(th), 0.5)), CGFloat(1 - pow(sin(th), 0.5)))
}

/// The path of a squircle rectangle with these corner radii.
func squirclePath(_ rect: CGRect, _ tl0: CGFloat, _ tr0: CGFloat, _ br0: CGFloat, _ bl0: CGFloat) -> Path {
    let w = rect.width, h = rect.height, x = rect.minX, y = rect.minY
    let cap = min(w, h) / 2
    let tl = min(tl0, cap), tr = min(tr0, cap), br = min(br0, cap), bl = min(bl0, cap)
    var p = Path()
    p.move(to: CGPoint(x: x, y: y + tl))
    for i in 1...squircleSteps { let (a, b) = squircleBend[i]; p.addLine(to: CGPoint(x: x + tl * a, y: y + tl * b)) }
    p.addLine(to: CGPoint(x: x + w - tr, y: y))
    for i in 1...squircleSteps { let (a, b) = squircleBend[squircleSteps - i]; p.addLine(to: CGPoint(x: x + w - tr * a, y: y + tr * b)) }
    p.addLine(to: CGPoint(x: x + w, y: y + h - br))
    for i in 1...squircleSteps { let (a, b) = squircleBend[i]; p.addLine(to: CGPoint(x: x + w - br * a, y: y + h - br * b)) }
    p.addLine(to: CGPoint(x: x + bl, y: y + h))
    for i in 1...squircleSteps { let (a, b) = squircleBend[squircleSteps - i]; p.addLine(to: CGPoint(x: x + bl * a, y: y + h - bl * b)) }
    p.closeSubpath()
    return p
}

enum Shapes {
    static let detail = Squircle(Ui.rDetail)
    static let control = Squircle(Ui.rControl)
    static let container = Squircle(Ui.rContainer)
    static let overlay = Squircle(Ui.rOverlay)
    static let avatar = Squircle(999)
}

/// An iMessage bubble: squircle corners, tight on the side a run of bubbles shares, and on the last
/// one of a run the tail, cut as the web's tab.css cuts it (a 17 pt corner of the bubble's colour,
/// curved by a 10 pt cut of the thread's).
struct BubbleShape: Shape {
    var mine: Bool
    var first = true
    var last = true
    var tail = true
    var r: CGFloat = Ui.bubble
    var tight: CGFloat = Ui.bubbleTight

    func path(in rect: CGRect) -> Path {
        let outerTop = first ? r : tight
        let outerBottom = last ? r : tight
        let body = mine ? squirclePath(rect, r, outerTop, outerBottom, r) : squirclePath(rect, outerTop, r, r, outerBottom)
        guard tail, last else { return body }
        let w = rect.maxX, h = rect.maxY, x0 = rect.minX
        var horn = Path()
        var cut = Path()
        if mine {
            horn.addRoundedRect(in: CGRect(x: w - 11, y: h - 17, width: 17, height: 17), cornerRadii: .init(bottomLeading: 13))
            cut.addRoundedRect(in: CGRect(x: w + 0.5, y: h - 17, width: 9.5, height: 17.5), cornerRadii: .init(bottomLeading: 10))
        } else {
            horn.addRoundedRect(in: CGRect(x: x0 - 6, y: h - 17, width: 17, height: 17), cornerRadii: .init(bottomTrailing: 13))
            cut.addRoundedRect(in: CGRect(x: x0 - 10, y: h - 17, width: 9.5, height: 17.5), cornerRadii: .init(bottomTrailing: 10))
        }
        return body.union(horn.subtracting(cut))
    }
}
