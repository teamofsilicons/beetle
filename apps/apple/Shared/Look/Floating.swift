import SwiftUI

/// Where something that floats over the rest goes, and how big it may be there, so that all of it can always be seen: a
/// menu, a card beside the pointer, a sheet, a list over the message box, a small window of its own. Everything that
/// floats on a Mac, an iPhone and an iPad asks here. `room` is what it floats in: the window, or the screen for a window
/// of its own.
enum Floating {
    /// Left free between it and the edge of its room.
    static let margin: CGFloat = 8

    /// Which side of the thing it belongs to.
    enum Side { case under, over, left, right }
    /// Which of their edges are in line: the left or upper ones, the middles, the right or lower ones.
    enum Line { case start, middle, end }

    /// As big as it wants to be, and no bigger than its room. What is in it scrolls then.
    static func size(_ wants: CGSize, in room: CGRect, margin: CGFloat = margin) -> CGSize {
        CGSize(width: min(wants.width, max(0, room.width - margin * 2)), height: min(wants.height, max(0, room.height - margin * 2)))
    }

    /// Moved no further than it has to be for all of it to be inside, and made smaller only where its room is.
    static func inside(_ at: CGRect, _ room: CGRect, margin: CGFloat = margin) -> CGRect {
        let s = size(at.size, in: room, margin: margin), free = room.insetBy(dx: min(margin, room.width / 2), dy: min(margin, room.height / 2))
        return CGRect(x: max(free.minX, min(at.minX, free.maxX - s.width)), y: max(free.minY, min(at.minY, free.maxY - s.height)), width: s.width, height: s.height)
    }

    /// Beside the thing it belongs to: on the first of `sides` that has room for it, else on the one with the most, and from
    /// there moved until all of it is inside. `up`: y counts upwards, as on a Mac's screen.
    static func beside(_ thing: CGRect, _ wants: CGSize, in room: CGRect, sides: [Side], line: Line = .start, gap: CGFloat = 4, margin: CGFloat = margin, up: Bool = false) -> CGRect {
        if up { return turned(beside(turned(thing), wants, in: turned(room), sides: sides, line: line, gap: gap, margin: margin)) }
        let s = size(wants, in: room, margin: margin)
        func free(_ side: Side) -> CGFloat {
            switch side {
            case .under: return room.maxY - margin - thing.maxY - gap
            case .over: return thing.minY - gap - room.minY - margin
            case .left: return thing.minX - gap - room.minX - margin
            case .right: return room.maxX - margin - thing.maxX - gap
            }
        }
        func spare(_ side: Side) -> CGFloat { free(side) - (side == .under || side == .over ? s.height : s.width) }
        guard let side = sides.first(where: { spare($0) >= -0.01 }) ?? sides.max(by: { spare($0) < spare($1) }) else { return inside(CGRect(origin: thing.origin, size: s), room, margin: margin) }
        func along(_ from: CGFloat, _ to: CGFloat, _ long: CGFloat) -> CGFloat { line == .start ? from : line == .end ? to - long : (from + to - long) / 2 }
        var at = CGRect(origin: .zero, size: s)
        switch side {
        case .under, .over: at.origin = CGPoint(x: along(thing.minX, thing.maxX, s.width), y: side == .under ? thing.maxY + gap : thing.minY - gap - s.height)
        case .left, .right: at.origin = CGPoint(x: side == .right ? thing.maxX + gap : thing.minX - gap - s.width, y: along(thing.minY, thing.maxY, s.height))
        }
        return inside(at, room, margin: margin)
    }

    /// Where something this long begins, in the middle between two places and all of it within a room.
    static func middle(_ from: CGFloat, _ to: CGFloat, _ long: CGFloat, in room: ClosedRange<CGFloat>) -> CGFloat {
        max(room.lowerBound, min((from + to - long) / 2, room.upperBound - long))
    }

    private static func turned(_ r: CGRect) -> CGRect { CGRect(x: r.minX, y: -r.maxY, width: r.width, height: r.height) }
}

/// A line that comes up near the foot of a window or a sheet, in the middle: this far from it, and nearer where that is too
/// low for all of it to be seen.
struct AtFoot: Layout {
    var foot: CGFloat
    /// Free on both sides of it, and its greatest width.
    var side: CGFloat = 24
    var most: CGFloat = .infinity

    func sizeThatFits(proposal p: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { p.replacingUnspecifiedDimensions(by: .zero) }

    func placeSubviews(in b: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for v in subviews {
            let s = v.sizeThatFits(ProposedViewSize(width: max(0, min(most, b.width - side * 2)), height: nil)), at = Self.place(s, in: b, foot: foot)
            v.place(at: at.origin, proposal: ProposedViewSize(at.size))
        }
    }

    static func place(_ s: CGSize, in b: CGRect, foot: CGFloat) -> CGRect {
        Floating.inside(CGRect(x: b.midX - s.width / 2, y: b.maxY - foot - s.height, width: s.width, height: s.height), b)
    }
}
