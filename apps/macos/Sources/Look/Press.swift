import CoreGraphics
import Foundation

/// Beetle's press, as its website has it (web/site/print.js, beetle.js and scenes.js): a picture is a sheet of cells, and
/// each cell holds one mark, a dot or a square. Nothing is blended: a tone between two inks is cells of both. The sun is
/// printed in dots, the beetle in squares.
///
/// The first minute of the app is drawn with it (Look/Scenes.swift), and so are the disk image's window and its icon
/// (tools/disk). It needs nothing but CoreGraphics, so that both can have it.
enum Press {
    struct Ink: Hashable, Sendable {
        var r: UInt8, g: UInt8, b: UInt8
        init(_ hex: UInt32) { r = UInt8(hex >> 16 & 255); g = UInt8(hex >> 8 & 255); b = UInt8(hex & 255) }
        init(r: UInt8, g: UInt8, b: UInt8) { self.r = r; self.g = g; self.b = b }
        var cg: CGColor { CGColor(srgbRed: CGFloat(r) / 255, green: CGFloat(g) / 255, blue: CGFloat(b) / 255, alpha: 1) }
    }

    static let sun: [Ink] = [0xFFE071, 0xFFC72E, 0xFF9F1C, 0xFF7426, 0xF4472F, 0xCF2B4A].map(Ink.init)
    /// From paper, through dusk, to the middle of the night.
    static let sky: [Ink] = [0xFFFFFF, 0xFFE9C9, 0xFFC08F, 0xF58A83, 0xA8539C, 0x473A93, 0x1A2260, 0x0D1338, 0x080C24].map(Ink.init)
    static let star: [Ink] = [0xFFFFFF, 0xFFE9C0, 0xBCD0FF, 0xFFC6D6].map(Ink.init)
    static let ember: [Ink] = [0xFFD45E, 0xFF9F1C, 0xF4552F].map(Ink.init)
    static let shell: [Ink] = [0x05201D, 0x0A4234, 0x0C6B45, 0x159A52, 0x52C048, 0xAEDB42, 0xF3F3A6].map(Ink.init)
    static let sheen: [Ink] = [0x081D38, 0x0C3A63, 0x0B6787, 0x1393A3, 0x3CC0AE, 0x9CE2B2, 0xEFFBD2].map(Ink.init)
    static let wing: [Ink] = [0x7A2F0C, 0xC4601A, 0xF29A2E, 0xFFC861, 0xFFE7A8].map(Ink.init)

    static func clamp(_ v: Double, _ lo: Double = 0, _ hi: Double = 1) -> Double { max(lo, min(hi, v)) }
    static func mix(_ a: Double, _ b: Double, _ t: Double) -> Double { a + (b - a) * t }
    static func smooth(_ v: Double, _ from: Double = 0, _ to: Double = 1) -> Double { let t = clamp((v - from) / (to - from)); return t * t * (3 - 2 * t) }

    /// The order cells of two inks are mixed in: an 8 by 8 Bayer matrix, 0 to 1.
    private static let bayer: [Double] = {
        var m = [[0]]
        for n in [1, 2, 4] { m = (0..<n * 2).map { y in (0..<n * 2).map { x in 4 * m[y % n][x % n] + [[0, 2], [3, 1]][y < n ? 0 : 1][x < n ? 0 : 1] } } }
        return m.flatMap { $0 }.map { (Double($0) + 0.5) / 64 }
    }()
    static func order(_ x: Int, _ y: Int) -> Double { bayer[(y & 7) * 8 + (x & 7)] }

    static func hash(_ x: Int, _ y: Int, _ z: Int = 0) -> Double {
        func shifted(_ v: Int32, _ n: UInt32) -> Int32 { Int32(bitPattern: UInt32(bitPattern: v) >> n) }
        var h = (Int32(truncatingIfNeeded: x) &* 374761393) ^ (Int32(truncatingIfNeeded: y) &* 668265263) ^ (Int32(truncatingIfNeeded: z) &* 2147483647)
        h = (h ^ shifted(h, 13)) &* 1274126177
        return Double(UInt32(bitPattern: h ^ shifted(h, 16))) / 4294967296
    }

    static func noise(_ x: Double, _ y: Double, _ z: Double = 0) -> Double {
        let X = Int(floor(x)), Y = Int(floor(y)), Z = Int(floor(z))
        func s(_ v: Double) -> Double { v * v * (3 - 2 * v) }
        let u = s(x - Double(X)), v = s(y - Double(Y)), w = s(z - Double(Z))
        func side(_ k: Int) -> Double { mix(mix(hash(X, Y, k), hash(X + 1, Y, k), u), mix(hash(X, Y + 1, k), hash(X + 1, Y + 1, k), u), v) }
        return mix(side(Z), side(Z + 1), w)
    }

    /// One of `list`, by a place along it from 0 to 1, with the two nearest mixed cell by cell.
    static func tone(_ list: [Ink], _ at: Double, _ x: Int, _ y: Int) -> Ink {
        let place = clamp(at) * Double(list.count - 1), i = min(list.count - 1, Int(place))
        return place - Double(i) > order(x, y) && i < list.count - 1 ? list[i + 1] : list[i]
    }
}

/// What is printed on: cells, each with a mark or none, and a ground or none.
final class Sheet {
    struct Mark { var ink: Press.Ink; var size: UInt8; var square: Bool }
    let cols: Int, rows: Int
    private var marks: [Mark?]
    private var grounds: [Press.Ink?]

    init(cols: Int, rows: Int) {
        self.cols = max(1, cols); self.rows = max(1, rows)
        marks = Array(repeating: nil, count: self.cols * self.rows); grounds = Array(repeating: nil, count: self.cols * self.rows)
    }

    func clear() { for i in marks.indices { marks[i] = nil; grounds[i] = nil } }
    private func at(_ x: Int, _ y: Int) -> Int? { x >= 0 && y >= 0 && x < cols && y < rows ? y * cols + x : nil }
    private func put(_ x: Int, _ y: Int, _ ink: Press.Ink, _ size: Double, _ square: Bool) {
        guard let i = at(x, y) else { return }
        marks[i] = size <= 0 ? nil : Mark(ink: ink, size: UInt8(min(127, (size * 127).rounded())), square: square)
    }
    func dot(_ x: Int, _ y: Int, _ ink: Press.Ink, _ size: Double = 0.86) { put(x, y, ink, size, false) }
    func square(_ x: Int, _ y: Int, _ ink: Press.Ink, _ size: Double = 0.86) { put(x, y, ink, size, true) }
    func ground(_ x: Int, _ y: Int, _ ink: Press.Ink) { if let i = at(x, y) { grounds[i] = ink } }

    /// What is printed on another sheet of this size, where `here` says so.
    func take(_ other: Sheet, where here: (Int, Int) -> Bool) {
        guard other.cols == cols, other.rows == rows else { return }
        for y in 0..<rows { for x in 0..<cols where other.marks[y * cols + x] != nil && here(x, y) { marks[y * cols + x] = other.marks[y * cols + x] } }
    }

    /// How much of each pixel of a cell a mark covers, 0 to 255, made once for each size there is.
    private final class Covers {
        let pitch: Int
        private var made: [[UInt8]?] = Array(repeating: nil, count: 256)
        init(_ pitch: Int) { self.pitch = pitch }
        func of(_ m: Mark) -> [UInt8] {
            let k = Int(m.size) + (m.square ? 128 : 0)
            if let c = made[k] { return c }
            let p = Double(pitch), size = Double(m.size) / 127
            let c = (0..<pitch * pitch).map { i -> UInt8 in
                let x = abs((Double(i % pitch) + 0.5) / p - 0.5), y = abs((Double(i / pitch) + 0.5) / p - 0.5)
                let from = m.square ? max(x, y) : (x * x + y * y).squareRoot()
                return UInt8(Press.clamp((size / 2 - from) * p + 0.5) * 255)
            }
            made[k] = c
            return c
        }
    }
    private var covers: Covers?

    /// The sheet as a picture, `pitch` whole pixels to a cell, so that every square is crisp. What has no mark is clear.
    func image(pitch: Int) -> CGImage? {
        let w = cols * pitch, h = rows * pitch
        guard let g = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue), let data = g.data else { return nil }
        let covers = self.covers.flatMap { $0.pitch == pitch ? $0 : nil } ?? Covers(pitch)
        self.covers = covers
        let px = data.bindMemory(to: UInt32.self, capacity: w * h)
        func whole(_ r: UInt32, _ g: UInt32, _ b: UInt32, _ a: UInt32) -> UInt32 { (a << 24 | b << 16 | g << 8 | r).littleEndian }
        for row in 0..<rows {
            for col in 0..<cols {
                let i = row * cols + col
                let ground = grounds[i]
                guard let mark = marks[i] else {
                    // Most cells: only ground, filled at once.
                    guard let ground else { continue }
                    let all = whole(UInt32(ground.r), UInt32(ground.g), UInt32(ground.b), 255)
                    for y in 0..<pitch { (px + (row * pitch + y) * w + col * pitch).update(repeating: all, count: pitch) }
                    continue
                }
                let ink = (UInt32(mark.ink.r), UInt32(mark.ink.g), UInt32(mark.ink.b))
                let under = ground.map { (UInt32($0.r), UInt32($0.g), UInt32($0.b)) } ?? (0, 0, 0)
                covers.of(mark).withUnsafeBufferPointer { cover in
                    for y in 0..<pitch {
                        let line = px + (row * pitch + y) * w + col * pitch
                        for x in 0..<pitch {
                            let c = UInt32(cover[y * pitch + x]), rest = 255 - c
                            line[x] = whole((ink.0 * c + under.0 * rest + 127) / 255, (ink.1 * c + under.1 * rest + 127) / 255, (ink.2 * c + under.2 * rest + 127) / 255, ground == nil ? c : 255)
                        }
                    }
                }
            }
        }
        return g.makeImage()
    }
}

extension Sheet {
    /// The sun: a ball whose spots turn over its top as it rolls. `show`: how much of it is printed yet. `halo`: what comes off it.
    func sun(x X: Double, y Y: Double, r R: Double, roll: Double = 0, time: Double = 0, show: Double = 1, halo: Double = 0.35) {
        let reach = R * (1 + halo), c = cos(roll), s = sin(roll)
        guard reach > 0, Y + reach > 0, X + reach > 0, Y - reach < Double(rows), X - reach < Double(cols) else { return }
        for y in max(0, Int(floor(Y - reach)))..<max(0, min(rows, Int(ceil(Y + reach)))) {
            for x in max(0, Int(floor(X - reach)))..<max(0, min(cols, Int(ceil(X + reach)))) {
                let dx = (Double(x) + 0.5 - X) / R, dy = (Double(y) + 0.5 - Y) / R, r = (dx * dx + dy * dy).squareRoot()
                if r > 1 + halo || (show < 1 && Press.hash(x, y, 7) > show) { continue }
                if r < 1 {
                    let z = (1 - r * r).squareRoot(), v = dy * c - z * s, w = dy * s + z * c
                    let n = Press.noise(dx * 3.1 + 9, v * 3.1 + 4, w * 3.1) * 0.65 + Press.noise(dx * 7, v * 7, w * 7 + 20) * 0.35
                    let at = 0.1 + (dy * 0.5 + 0.5) * 0.62 + (n - 0.5) * 0.75 + r * r * 0.12
                    dot(x, y, Press.tone(Press.sun, at, x, y), Press.clamp(0.97 - pow(r, 9) * 0.34 - (n > 0.66 ? 0.08 : 0) + 0.05 * sin(time * 1.4 + n * 20), 0.2, 1))
                } else {
                    let g = (r - 1) / halo, p = Press.noise(Double(x) * 0.23, Double(y) * 0.23, time * 0.25) - g * 1.05 + 0.1
                    if p > 0 && Press.hash(x, y, 3) < 0.75 { dot(x, y, Press.tone(Press.sun, 0.25 + g * 0.5, x, y), Press.clamp(p * 1.5, 0, 0.62)) }
                }
            }
        }
    }
}

/// The beetle of the logo, cut into its parts, so that its legs walk and its wing cases open, and printed in squares.
/// The outlines lie on a sheet of 500 by 500 (web/site/beetle.js); `at` is the joint a part turns on.
final class PrintedBeetle {
    private typealias Cut = (at: CGPoint, turn: Double, points: [(Double, Double)])
    private static let legs: [Cut] = [
        (CGPoint(x: 180, y: 160), 1, [(140, 24), (222, 24), (222, 62), (188, 78), (186, 128), (184, 168), (160, 168), (146, 120)]),
        (CGPoint(x: 318, y: 160), -1, [(360, 24), (276, 24), (276, 62), (312, 78), (314, 128), (314, 168), (340, 168), (354, 120)]),
        (CGPoint(x: 178, y: 190), -1, [(86, 178), (180, 178), (176, 204), (158, 258), (142, 274), (122, 342), (86, 342)]),
        (CGPoint(x: 322, y: 190), 1, [(414, 178), (320, 178), (326, 204), (344, 258), (358, 274), (380, 336), (414, 336)]),
        (CGPoint(x: 160, y: 286), 1, [(160, 276), (142, 276), (126, 300), (130, 410), (170, 456), (212, 456), (212, 432), (186, 412), (166, 380), (159, 330)]),
        (CGPoint(x: 338, y: 286), -1, [(338, 276), (358, 276), (376, 300), (372, 410), (332, 456), (296, 456), (298, 434), (318, 412), (336, 380), (342, 330)]),
    ]
    private static let cases: [Cut] = [
        (CGPoint(x: 214, y: 196), -1, [(172, 192), (214, 184), (236, 196), (247, 214), (249, 428), (222, 424), (192, 396), (170, 350), (158, 290), (159, 236)]),
        (CGPoint(x: 288, y: 196), 1, [(328, 190), (288, 184), (264, 196), (250, 214), (249, 428), (278, 424), (308, 396), (330, 350), (342, 290), (340, 236)]),
    ]
    private static let head: [(Double, Double)] = [(176, 74), (326, 74), (326, 186), (300, 194), (262, 200), (249, 216), (236, 200), (200, 194), (172, 186)]
    private static let tip: [(Double, Double)] = [(196, 398), (222, 422), (249, 428), (278, 422), (306, 398), (300, 456), (200, 456)]

    private let drawing: CGImage
    private var baked: (scale: Double, legs: [CGImage], cases: [CGImage], head: CGImage, tip: CGImage)?

    /// `drawing`: the beetle as the app has it (BeetleMark).
    init(_ drawing: CGImage) { self.drawing = drawing }

    private static func outline(_ p: [(Double, Double)]) -> CGPath {
        let path = CGMutablePath()
        path.addLines(between: p.map { CGPoint(x: $0.0, y: $0.1) })
        path.closeSubpath()
        return path
    }

    /// A picture from its top left corner, `side` pixels wide, with its own sheet of 500 by 500 on it.
    private static func pen(_ side: Int) -> CGContext? {
        let g = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        g?.translateBy(x: 0, y: CGFloat(side))
        g?.scaleBy(x: 1, y: -1)
        g?.interpolationQuality = .high
        return g
    }
    private static func place(_ image: CGImage, _ rect: CGRect, in g: CGContext) {
        g.saveGState()
        g.translateBy(x: rect.minX, y: rect.maxY)
        g.scaleBy(x: 1, y: -1)
        g.draw(image, in: CGRect(origin: .zero, size: rect.size))
        g.restoreGState()
    }

    /// The parts at twice the size they are printed at, so that a small beetle keeps its stripes.
    private func bake(_ scale: Double) -> Bool {
        if let baked, abs(baked.scale - scale) < 0.001 { return true }
        let side = max(2, Int((500 * scale * 2).rounded(.up)))
        func cut(_ points: [(Double, Double)]) -> CGImage? {
            guard let g = Self.pen(side) else { return nil }
            g.scaleBy(x: CGFloat(side) / 500, y: CGFloat(side) / 500)
            g.addPath(Self.outline(points)); g.clip()
            Self.place(drawing, CGRect(x: 28.5, y: 25.5, width: 443.5, height: 443.5), in: g)
            return g.makeImage()
        }
        let legs = Self.legs.compactMap { cut($0.points) }, cases = Self.cases.compactMap { cut($0.points) }
        guard legs.count == Self.legs.count, cases.count == Self.cases.count, let head = cut(Self.head), let tip = cut(Self.tip) else { return false }
        baked = (scale, legs, cases, head, tip)
        return true
    }

    /// What is under the wing cases: the wings, folded or spread, and the segments of the body.
    private func inside(_ g: CGContext, open: Double, beat: Double) {
        g.setFillColor(Press.Ink(0x26352A).cg)
        g.fillEllipse(in: CGRect(x: 249 - 84, y: 312 - 126, width: 168, height: 252))
        g.setStrokeColor(Press.Ink(0x5D8A4C).cg); g.setLineWidth(5)
        for y in stride(from: 226.0, to: 420, by: 25) { g.move(to: CGPoint(x: 175, y: y)); g.addQuadCurve(to: CGPoint(x: 323, y: y), control: CGPoint(x: 249, y: y + 15)); g.strokePath() }
        for side in [-1.0, 1] {
            g.saveGState()
            g.translateBy(x: 249 + side * 22, y: 214); g.scaleBy(x: side, y: 1); g.rotate(by: -open * 1.02 + beat); g.scaleBy(x: 0.42 + 0.58 * open, y: 1)
            g.setFillColor(CGColor(srgbRed: 1, green: 0, blue: 0.5, alpha: 1))       // Told apart when it is printed: this is wing, not shell.
            g.move(to: .zero)
            g.addCurve(to: CGPoint(x: 168, y: 168), control1: CGPoint(x: 90, y: -26), control2: CGPoint(x: 172, y: 60))
            g.addCurve(to: CGPoint(x: 76, y: 228), control1: CGPoint(x: 166, y: 236), control2: CGPoint(x: 118, y: 262))
            g.addCurve(to: .zero, control1: CGPoint(x: 34, y: 190), control2: CGPoint(x: 4, y: 96))
            g.fillPath()
            g.setStrokeColor(CGColor(srgbRed: 0.376, green: 0, blue: 0.188, alpha: 1)); g.setLineWidth(5.5)
            for (a, b, c, d) in [(70, 40, 150, 200), (48, 60, 112, 236), (30, 70, 74, 222)] { g.move(to: CGPoint(x: 2, y: 4)); g.addQuadCurve(to: CGPoint(x: c, y: d), control: CGPoint(x: a, y: b)); g.strokePath() }
            g.move(to: CGPoint(x: 58, y: 108)); g.addLine(to: CGPoint(x: 146, y: 118)); g.move(to: CGPoint(x: 44, y: 150)); g.addLine(to: CGPoint(x: 120, y: 190)); g.strokePath()
            g.restoreGState()
        }
    }

    /// `walk`: how far it has walked (its legs), `open`: its wing cases, 0 to 1, `turn`: radians from facing up, `dim`: how much
    /// of the night is on it, `show`: how much of it is printed yet. `mark` gives a cell another ink (the light of the sun).
    func draw(on f: Sheet, x: Double, y: Double, span: Double, turn: Double = 0, walk: Double = 0, open: Double = 0, beat: Double = 0, dim: Double = 0, show: Double = 1, mark: ((Int, Int) -> Press.Ink?)? = nil) {
        let scale = span / 430
        guard span > 1, bake(scale), let parts = baked else { return }
        let reach = Int((span * (open > 0 ? 0.95 : 0.62)).rounded(.up)), size = reach * 2
        guard let g = Self.pen(size), let data = g.data else { return }
        let X = Int(x.rounded()), Y = Int(y.rounded())
        g.translateBy(x: CGFloat(Double(reach) + x - Double(X)), y: CGFloat(Double(reach) + y - Double(Y)))
        g.rotate(by: turn); g.scaleBy(x: scale, y: scale); g.translateBy(x: -249, y: -252)
        let whole = CGRect(x: 0, y: 0, width: 500, height: 500)
        func part(_ image: CGImage, _ at: CGPoint, _ by: Double, shift: Double = 0) {
            g.saveGState(); g.translateBy(x: at.x, y: at.y); g.rotate(by: by); g.translateBy(x: -at.x + shift, y: -at.y)
            Self.place(image, whole, in: g)
            g.restoreGState()
        }
        for (i, leg) in Self.legs.enumerated() { part(parts.legs[i], leg.at, sin(walk + (i % 2 == 1 ? .pi : 0) + (i > 1 ? 2.1 * Double(i >> 1) : 0)) * (i < 2 ? 0.06 : 0.1)) }
        if open > 0.001 { inside(g, open: open, beat: beat) }
        Self.place(parts.tip, whole, in: g)
        for (i, half) in Self.cases.enumerated() { part(parts.cases[i], half.at, -half.turn * open * 0.98, shift: half.turn * open * 16) }
        Self.place(parts.head, whole, in: g)

        let px = data.bindMemory(to: UInt8.self, capacity: size * size * 4)
        let co = cos(-turn), si = sin(-turn), R = Double(reach)
        for j in 0..<size {
            let cy = Y - reach + j
            if cy < 0 || cy >= f.rows { continue }
            for i in 0..<size {
                let k = (j * size + i) * 4
                guard px[k + 3] >= 118 else { continue }
                let cx = X - reach + i
                if cx < 0 || cx >= f.cols || (show < 1 && Press.hash(cx, cy, 5) > show) { continue }
                let alpha = Double(px[k + 3]) / 255, r = Double(px[k]) / alpha, gr = Double(px[k + 1]) / alpha, b = Double(px[k + 2]) / alpha
                let dx = (Double(i) - R) / R, dy = (Double(j) - R) / R, across = dx * co - dy * si, along = dx * si + dy * co
                let light = (r * 0.3 + gr * 0.59 + b * 0.11) / 255
                let from: [Press.Ink], at: Double
                if r > gr + 60 && r > b + 30 {
                    from = Press.wing
                    at = 0.32 + light * 1.5 + (Press.noise(Double(i) * 0.2, Double(j) * 0.2) - 0.5) * 0.5
                } else {
                    at = pow(Press.clamp((light - 0.07) * 1.62), 0.86) + (Press.hash(cx - X, cy - Y, 9) - 0.5) * 0.1
                    let sheen = Press.smooth(along * 0.75 + across * 0.55 + (Press.noise((Double(i) - R) * 0.11 + 40, (Double(j) - R) * 0.11) - 0.5) * 0.9, -0.12, 0.62)
                    from = sheen > Press.order(cx + 3, cy + 5) ? Press.sheen : Press.shell
                }
                f.square(cx, cy, mark?(cx, cy) ?? Press.tone(from, at * (1 - dim * 0.36), cx, cy), 0.9)
            }
        }
    }

    /// What the sun does to a beetle beside it: its nearest cells take the sun's colour.
    static func lit(x: Double, y: Double, r: Double, strength: Double = 1) -> (Int, Int) -> Press.Ink? {
        { cx, cy in
            let d = ((Double(cx) - x) * (Double(cx) - x) + (Double(cy) - y) * (Double(cy) - y)).squareRoot() - r
            return d < r * 1.1 && (1 - d / (r * 1.1)) * 0.62 * strength > Press.order(cx + 5, cy + 2) ? Press.tone(Press.ember, Press.clamp(d / r), cx, cy) : nil
        }
    }
}
