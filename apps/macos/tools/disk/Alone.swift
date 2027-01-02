import AppKit
import SwiftUI

// The little of the app's look this tool needs, written again here (Theme.swift and Shapes.swift have all of it): so that no
// change to the app's own look can stop a release at its last step.

/// What the creatures' code names (Creature.swift), and this has no use for.
struct Who { var creature: String? }
enum Shapes { static let avatar = Circle() }

/// Allo at a weight. `main.swift` names the font file.
func allo(_ size: CGFloat, _ weight: CGFloat) -> NSFont {
    let d = NSFontDescriptor(fontAttributes: [.name: "AlloVariable-\(weight < 500 ? "Regular" : "Medium")",
        NSFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): [NSNumber(value: 0x77676874): NSNumber(value: Double(weight))]])
    return NSFont(descriptor: d, size: size) ?? .systemFont(ofSize: size)
}

/// A tile with Beetle's corners: each a quarter of |x|⁴ + |y|⁴ = 1.
func squircle(_ r: CGRect, _ corner: CGFloat) -> CGPath {
    let p = CGMutablePath(), steps = 14, middle = [CGPoint(x: r.maxX - corner, y: r.maxY - corner), CGPoint(x: r.minX + corner, y: r.maxY - corner), CGPoint(x: r.minX + corner, y: r.minY + corner), CGPoint(x: r.maxX - corner, y: r.minY + corner)]
    for i in 0..<4 * (steps + 1) {
        let q = i / (steps + 1), a = (Double(q) + Double(i % (steps + 1)) / Double(steps)) * .pi / 2
        func out(_ v: Double) -> CGFloat { abs(v) < 1e-9 ? 0 : CGFloat(pow(abs(v), 0.5) * (v < 0 ? -1 : 1)) }
        let at = CGPoint(x: middle[q].x + corner * out(cos(a)), y: middle[q].y + corner * out(sin(a)))
        if i == 0 { p.move(to: at) } else { p.addLine(to: at) }
    }
    p.closeSubpath()
    return p
}
