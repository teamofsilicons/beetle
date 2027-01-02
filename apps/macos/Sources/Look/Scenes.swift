import CoreGraphics
import SwiftUI

/// Beetle's two moving pictures, printed on its press: the welcome of the very first time (App/Welcome.swift), and the
/// beetle on its way into Applications (App/MovingIn.swift). Each is painted from the time alone, so that any moment of it
/// can be had as a still.
enum Scenes {
    /// The beetle and the sun it pushes come in from below, through the night; silicons look up over the edge; morning
    /// comes, and the last of it leaves the page clear for signing in.
    enum Hello {
        /// When it is over, and when nothing is left of it but the page.
        static let length = 9.2, clear = 8.1
        /// What is a good still of it, for who wants nothing to move.
        static let still = 5.9
        static let words: [(from: Double, to: Double, text: String)] = [
            (0.9, 2.9, "Hello."), (3.2, 5.0, "This is Beetle."), (5.3, 7.7, "Your silicons are here, and everyone you talk to."),
        ]
        private static let silicons: [(seed: String, at: Double, up: Double)] = [("pebble", 0.12, 4.5), ("juniper", 0.27, 5.0), ("scout", 0.72, 4.75), ("mochi", 0.86, 5.2), ("nova", 0.5, 5.5)]

        static func paint(_ f: Sheet, _ t: Double, _ beetle: PrintedBeetle?, moving: Bool = true) {
            let w = Double(f.cols), h = Double(f.rows)
            let come = Press.smooth(t, 0.6, 3.6), morning = Press.smooth(t, 4.6, 7.2), gone = Press.smooth(t, 7.1, clear)
            let span = min(h * 0.42, w * 0.34), r = span * 0.34
            let by = Press.mix(h + span * 0.9, h * 0.47, come), sy = Press.mix(by - span * 0.52 - r, -r * 1.7, Press.smooth(t, 6.3, 7.7)), cx = w / 2
            let night = Press.smooth(t, 0, 0.7)
            for y in 0..<f.rows {
                for x in 0..<f.cols {
                    let grain = Press.hash(x, y, 31)
                    if grain > night || grain < gone { continue }
                    let dx = (Double(x) - cx) / 1.25, dy = Double(y) - sy, far = max(0, (dx * dx + dy * dy).squareRoot() - r)
                    f.ground(x, y, Press.tone(Press.sky, Press.mix(0.42, 0.12, morning) + pow(Press.clamp(far / (h * Press.mix(0.5, 1.5, morning))), 0.7) * Press.mix(0.56, 0.4, morning), x, y))
                }
            }
            for i in 0..<Int(w * h * 0.012) {
                let x = Int(Press.hash(i, 1, 4) * w), y = Int(Press.hash(i, 2, 4) * h), bright = Press.hash(i, 4, 4)
                let dx = Double(x) - cx, dy = Double(y) - sy
                if (dx * dx + dy * dy).squareRoot() < r * 2.2 || Press.hash(i, 6, 4) > night - morning * 1.3 { continue }
                f.dot(x, y, Press.star[bright > 0.8 ? 0 : Int(Press.hash(i, 5, 4) * 4)], (bright > 0.96 ? 0.9 : 0.28 + bright * 0.3) * (moving ? 0.8 + 0.2 * sin(t * 2 + bright * 20) : 1))
            }
            if night > 0.9 { f.sun(x: cx, y: sy, r: r, roll: come * 4 + t * 0.15, time: t, show: 1 - gone) }
            beetle?.draw(on: f, x: cx, y: by, span: span, walk: moving ? come * 22 + (come >= 1 ? sin(t * 1.5) * 0.5 : 0) : 0.6, show: 1 - gone,
                         mark: PrintedBeetle.lit(x: cx, y: sy, r: r, strength: 0.75 * (1 - gone)))
            for (i, s) in silicons.enumerated() {
                let up = Press.smooth(t, s.up, s.up + 0.45) * (1 - Press.smooth(t, 7.2 + Double(i) * 0.08, 7.7 + Double(i) * 0.08))
                guard up > 0 else { continue }
                let hop = moving && t > s.up + 0.5 ? abs(sin((t - s.up) * 4.2)) * 2 : 0, scale = f.rows > 100 ? 2 : 1
                creature(s.seed, x: Int(w * s.at), above: Press.mix(-14 * Double(scale), 3 + hop, up), scale: scale, on: f)
            }
        }
    }

    /// Dusk, the folder with the sun behind it, and the beetle on the grass. `way`: how far it has got, 1 is inside.
    enum Moving {
        static func paint(_ f: Sheet, way: Double, now: Double, _ beetle: PrintedBeetle?, moving: Bool = true) {
            let w = Double(f.cols), h = Double(f.rows), land = h * 0.58, sx = w * 0.76, r = h * 0.4, sy = land - r * Press.mix(0.1, 0.5, way)
            for y in 0..<f.rows {
                for x in 0..<f.cols {
                    if Double(y) >= land - 1.4 * sin(Double(x) * 0.05 + 0.8) { f.ground(x, y, Press.tone(grass, Press.noise(Double(x) * 0.12, Double(y) * 0.3) * 0.7, x, y)); continue }
                    let dx = (Double(x) - sx) / 1.35, dy = Double(y) - sy, far = max(0, (dx * dx + dy * dy).squareRoot() - r)
                    f.ground(x, y, Press.tone(Press.sky, Press.mix(0.36, 0.28, way) + pow(Press.clamp(far / (w * 0.55)), 0.72) * 0.62, x, y))
                }
            }
            for i in 0..<70 {
                let x = Int(Press.hash(i, 1, 4) * w * 0.45), y = Int(Press.hash(i, 2, 4) * land * 0.85)
                f.dot(x, y, Press.star[i % 4], 0.25 + Press.hash(i, 3, 4) * 0.35)
            }
            let sky = Sheet(cols: f.cols, rows: f.rows)
            sky.sun(x: sx, y: sy, r: r, roll: way, time: moving ? now : 1, halo: 0.45)
            f.take(sky) { x, y in Double(y) < land - 1.4 * sin(Double(x) * 0.05 + 0.8) }
            creature("scout", x: Int(w * 0.47), above: 1, scale: 1, on: f)
            let fx = Int(sx), fy = Int(h * 0.58), fw = 11, fh = 8
            for y in (fy - fh - 2)..<(fy + fh) { for x in (fx - fw)..<(fx + fw) where y >= fy - fh || x < fx - 2 { f.ground(x, y, Press.Ink(0x1B76B8)); f.dot(x, y, grass[0], 0) } }
            if way < 1 {
                let bx = Press.mix(w * 0.17, sx, way), by = Double(fy) + 1
                for j in -5...5 { for i in -11...11 where pow(Double(i) / 11, 2) + pow(Double(j) / 5, 2) < 1 - Press.hash(i, j, 3) * 0.3 && by + Double(j) > land { f.ground(Int(bx) + i - 1, Int(by) + j + 1, Press.Ink(0x123F30)) } }
                beetle?.draw(on: f, x: bx, y: by, span: 20, turn: .pi / 2, walk: way * 20 + (moving ? sin(now * 1.6) * 0.5 : 0.6), mark: nil)
            }
            for y in (fy - fh + 2)..<(fy + fh) { for x in (fx - fw)..<(fx + fw) { f.ground(x, y, Press.tone(folder, Double(y - fy + fh) / Double(fh * 2) * 0.8, x, y)); f.dot(x, y, grass[0], 0) } }
        }
        private static let grass: [Press.Ink] = [0x1F6A49, 0x2C7F55, 0x35895D].map(Press.Ink.init)
        private static let folder: [Press.Ink] = [0x8FDCFF, 0x5CC3F5, 0x35A5E6, 0x1F86CC].map(Press.Ink.init)
    }

    /// A silicon in the middle of `x`, its feet `above` cells over the lower edge (or as far below it).
    private static func creature(_ seed: String, x: Int, above: Double, scale: Int, on f: Sheet) {
        let look = Creature.look(seed), left = look.cells.map(\.c).min() ?? 0, right = look.cells.map(\.c).max() ?? 0, feet = look.cells.map(\.r).max() ?? 0
        let from = x - (right - left + 1) * scale / 2, base = f.rows - Int(above.rounded())
        for c in look.cells {
            let ink = Press.Ink(r: UInt8(clamping: c.color.r), g: UInt8(clamping: c.color.g), b: UInt8(clamping: c.color.b))
            for j in 0..<scale { for i in 0..<scale { f.square(from + (c.c - left) * scale + i, base - (feet - c.r) * scale - 1 - j, ink, 1) } }
        }
    }
}

/// A sheet of the press in a view, as large as the view and painted again `fps` times a second while `moves`.
struct PressView: View {
    var cell: CGFloat = 5
    /// As many rows of cells as this, whatever the height: cells are then as large as they come out.
    var rows: CGFloat?
    var fps: Double = 24
    var moves = true
    var paint: (Sheet, Date) -> Void
    @Environment(\.displayScale) private var scale

    var body: some View {
        GeometryReader { room in
            TimelineView(.animation(minimumInterval: 1 / fps, paused: !moves)) { time in
                let side = rows.map { max(4, room.size.height / $0) } ?? cell, pitch = max(1, Int((side * scale).rounded())), px = CGFloat(pitch) / scale
                if let image = print(room.size, px, pitch, time.date) {
                    Image(decorative: image, scale: scale).frame(width: room.size.width, height: room.size.height, alignment: .topLeading).clipped()
                }
            }
        }
        .accessibilityHidden(true)
    }

    private func print(_ size: CGSize, _ px: CGFloat, _ pitch: Int, _ at: Date) -> CGImage? {
        guard size.width > 1, size.height > 1 else { return nil }
        let f = Sheet(cols: Int((size.width / px).rounded(.up)), rows: Int((size.height / px).rounded(.up)))
        paint(f, at)
        return f.image(pitch: pitch)
    }
}
