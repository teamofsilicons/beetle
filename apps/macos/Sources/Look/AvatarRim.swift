import SwiftUI

extension Shapes {
    /// A line that runs beside a picture's edge at the same distance all the way round: `out` of it, or
    /// inside it (negative). The picture's own shape drawn bigger is a fifth wider at its corners than at
    /// its sides. The rect is the picture's; what is outside it takes no room.
    /// (The iPhone's `AvatarRim`. Once ../ios/Shared/Look/Shapes.swift has it here too, that one does.)
    struct AvatarRim: Shape {
        var out: CGFloat
        var animatableData: CGFloat { get { out } set { out = newValue } }

        private static let steps = 24
        /// A quarter of the edge, from its right end to its top: where it is and which way is out.
        private static let quarter: [(x: Double, y: Double, nx: Double, ny: Double)] = (0...steps).map { i in
            let th = Double(i) / Double(steps) * .pi / 2
            let c = i == steps ? 0 : cos(th), s = sin(th)
            return (pow(c, 0.5), pow(s, 0.5), pow(c, 1.5), pow(s, 1.5))
        }

        func path(in rect: CGRect) -> Path {
            let hw = rect.width / 2, hh = rect.height / 2
            guard hw > 0, hh > 0 else { return Path() }
            var p = Path()
            for (sx, sy, back) in [(1.0, -1.0, false), (-1.0, -1.0, true), (-1.0, 1.0, false), (1.0, 1.0, true)] {
                for q in back ? Self.quarter.reversed() : Self.quarter {
                    let nx = q.nx / hw, ny = q.ny / hh, n = max(1e-9, hypot(nx, ny))
                    let at = CGPoint(x: rect.midX + sx * (hw * q.x + out * nx / n), y: rect.midY + sy * (hh * q.y + out * ny / n))
                    if p.isEmpty { p.move(to: at) } else { p.addLine(to: at) }
                }
            }
            p.closeSubpath()
            return p
        }
    }
}
