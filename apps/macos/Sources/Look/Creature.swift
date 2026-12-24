import SwiftUI

/// A silicon's pixel creature, the same one Silicon Accounts and Beetle's web draw for its uuid
/// (web/avatar.js, from Silicon Accounts' silicon-avatar.ts, MIT). Ported number for number, so a
/// silicon looks the same everywhere.
enum Creature {
    private static let size = 16
    private static let forms: [(String, [String])] = [
        ("walker", ["#.#######..", "#########..", "#########..", "###########", "#EE#EE#####", "##########.", "#########..", ".########..", ".##.##.##..", ".##.##.##..", ".##.##.###.", ".##.##..##."]),
        ("cloud", ["..##.oooo...", ".#########..", "###########o", "#EE#EE#####o", "############", ".##########o", "..########o.", "...######...", "....###.....", ".....oo....."]),
        ("spark", ["....o#o....", "....##o....", "..#######o.", ".########o.", "o#EE#EE###o", "o#########o", "o#########o", "o########o.", ".o######o..", "...o##o....", "....##.....", "....#o.....", "....o......"]),
        ("ghost", ["...####...", ".########.", "##########", "##EE##EE##", "##########", "##########", "##########", "##########", "##.####.##", "#...##...#"]),
        ("drop", ["....##....", "....##....", "...####...", "..######..", ".########.", "##########", "##EE##EE##", "##########", "##########", ".########.", "..######.."]),
        ("sprout", ["....##.##...", ".....###....", "......#.....", "...######...", "..########..", ".##########.", ".##EE##EE##.", ".##########.", ".##########.", "..########..", "...######..."]),
        ("crystal", ["...######...", "..########..", ".##########.", "############", "###EE##EE###", ".##########.", "..########..", "...######...", "....####....", ".....##....."]),
        ("bot", ["....oo....", ".....#....", ".....#....", ".########.", ".########.", ".#EE##EE#.", ".########.", "##########", ".########.", ".########.", "..##..##..", "..##..##.."]),
    ]

    private struct Palette { let angle: Double; let stops: [[Double]] }
    private static func p(_ angle: Double, _ stops: [Double]...) -> Palette { Palette(angle: angle, stops: stops) }
    private static let palettes: [(String, Palette)] = [
        ("bloom", p(45, [80, 68, 50], [330, 80, 66], [205, 75, 62])),
        ("reef", p(30, [205, 72, 56], [82, 65, 52], [355, 80, 62], [330, 80, 74])),
        ("ember", p(30, [195, 65, 52], [78, 62, 50], [20, 85, 58], [355, 85, 60], [330, 80, 76])),
        ("sunset", p(315, [44, 92, 55], [26, 92, 55], [325, 75, 68], [158, 72, 50])),
        ("aurora", p(60, [168, 70, 48], [215, 75, 62], [278, 62, 66], [322, 75, 70])),
        ("candy", p(90, [330, 85, 74], [18, 90, 72], [52, 90, 64], [150, 58, 62])),
        ("orange", p(45, [42, 95, 58], [25, 92, 56], [12, 85, 58])),
        ("blue", p(45, [196, 80, 60], [214, 78, 58], [234, 68, 66])),
        ("green", p(45, [86, 66, 50], [118, 48, 52], [150, 55, 46])),
        ("pink", p(45, [348, 82, 72], [326, 75, 66], [304, 58, 66])),
        ("violet", p(45, [252, 70, 72], [272, 60, 64], [292, 55, 64])),
        ("teal", p(45, [166, 64, 48], [180, 60, 44], [196, 68, 52])),
        ("yellow", p(45, [56, 92, 60], [46, 96, 55], [36, 96, 55])),
        ("red", p(45, [12, 82, 60], [356, 78, 57], [342, 72, 56])),
        ("mono", p(45, [220, 8, 62], [220, 8, 46], [220, 10, 32])),
    ]
    private static let blend = 0.12
    private static let grain = 10.0
    private static let edge = 0.55
    private static let halo = 0.35
    private static let white: [Double] = [255, 255, 255]
    private static let ink: [Double] = [12, 12, 12]

    struct RGB: Hashable, Sendable {
        let r: Int, g: Int, b: Int
        var color: Color { Color(.sRGB, red: Double(r) / 255, green: Double(g) / 255, blue: Double(b) / 255, opacity: 1) }
        var cg: CGColor { CGColor(srgbRed: CGFloat(r) / 255, green: CGFloat(g) / 255, blue: CGFloat(b) / 255, alpha: 1) }
    }

    struct Cell: Hashable, Sendable { let r: Int, c: Int, color: RGB }

    struct Look: Sendable {
        let cells: [Cell]
        let left: Double
        let top: Double
        let size: Double
        /// The first, middle and last colours of its palette (for washes and rings).
        let colors: [RGB]
        let form: String
        let palette: String
    }

    private static func clamp(_ v: Double, _ lo: Double, _ hi: Double) -> Double { max(lo, min(hi, v)) }

    private static func hash(_ r: Int, _ c: Int, _ s: Int) -> Double {
        let x = sin(Double(r) * 12.9898 + Double(c) * 78.233 + Double(s) * 37.719) * 43758.5453
        return x - floor(x)
    }

    private static func hsl(_ h0: Double, _ s0: Double, _ l0: Double) -> [Double] {
        let h = (h0.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
        let s = s0 / 100, l = l0 / 100
        func k(_ n: Double) -> Double { (n + h / 30).truncatingRemainder(dividingBy: 12) }
        let a = s * min(l, 1 - l)
        func f(_ n: Double) -> Double { l - a * max(-1, min(k(n) - 3, min(9 - k(n), 1))) }
        return [f(0) * 255, f(8) * 255, f(4) * 255]
    }

    private static func rgb(_ v: [Double]) -> RGB {
        RGB(r: Int(clamp(v[0], 0, 255).rounded()), g: Int(clamp(v[1], 0, 255).rounded()), b: Int(clamp(v[2], 0, 255).rounded()))
    }

    private static func mix(_ a: [Double], _ b: [Double], _ t: Double) -> [Double] {
        [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
    }

    private static func sample(_ stops: [[Double]], _ t: Double) -> [Double] {
        if stops.count == 1 { return stops[0] }
        let x = clamp(t, 0, 1) * Double(stops.count - 1)
        let i = min(Int(floor(x)), stops.count - 2)
        let f = x - Double(i)
        let a = stops[i], b = stops[i + 1]
        let dh = (b[0] - a[0] + 540).truncatingRemainder(dividingBy: 360) - 180
        return [a[0] + dh * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]
    }

    /// mulberry32 seeded from the string as the web seeds it, so a uuid always gives the same look.
    private struct Rnd {
        var state: Int32 = 0
        init(_ seed: String) {
            // charCodeAt(0) of each code point: its first UTF-16 unit.
            for scalar in seed.unicodeScalars {
                let unit = Int32(String(scalar).utf16.first ?? 0)
                state = state &* 31 &+ unit
            }
        }
        mutating func next() -> Double {
            state = state &+ 0x6d2b79f5
            var t = state
            t = (t ^ Int32(bitPattern: UInt32(bitPattern: t) >> 15)) &* (t | 1)
            t = t ^ (t &+ (t ^ Int32(bitPattern: UInt32(bitPattern: t) >> 7)) &* (t | 61))
            let out = UInt32(bitPattern: t ^ Int32(bitPattern: UInt32(bitPattern: t) >> 14))
            return Double(out) / 4294967296.0
        }
    }

    /// What a seed picks, in the order the web picks it (avatar.js choiceFrom).
    private struct Choice { let form: Int; let palette: Int; let eyes: String; let mirror: Bool; let sd: Int }

    private static func choice(_ seed: String) -> Choice {
        var rnd = Rnd(seed)
        func pick(_ n: Int) -> Int { Int(floor(rnd.next() * Double(n))) }
        let form = pick(forms.count)
        let palette = pick(palettes.count)
        let eyes = ["right", "left", "inward"][pick(3)]
        let mirror = rnd.next() < 0.3
        let sd = Int((rnd.next() * 999).rounded()) + 1
        return Choice(form: form, palette: palette, eyes: eyes, mirror: mirror, sd: sd)
    }

    private static func seedOf(_ s: String?) -> String { (s?.isEmpty ?? true) ? "silicon" : s! }

    /// The name of the palette a seed's creature is painted with ("mono" is the grey one).
    static func palette(_ seed: String?) -> String { palettes[choice(seedOf(seed)).palette].0 }

    /// Whether a seed's creature comes in colour (avatar.js isColourful).
    static func colourful(_ seed: String?) -> Bool { palette(seed) != "mono" }

    /// A seed for a new silicon's creature: a random lowercase uuid, never one of the grey palette, so
    /// every new silicon comes in colour (avatar.js newSeed).
    static func newSeed(_ uuid: () -> String = { UUID().uuidString }) -> String {
        while true { let s = uuid().lowercased(); if colourful(s) { return s } }
    }

    private static let lock = NSLock()
    private static var made: [String: Look] = [:]

    static func look(_ seed0: String?) -> Look {
        let seed = seedOf(seed0)
        lock.lock()
        if let l = made[seed] { lock.unlock(); return l }
        lock.unlock()
        let picked = choice(seed)
        let (formName, form) = forms[picked.form]
        let (paletteName, palette) = palettes[picked.palette]
        let sd = picked.sd
        let width = form.map { $0.count }.max() ?? 0
        var mask: [[Character]] = form.map { Array($0.padding(toLength: width, withPad: ".", startingAt: 0)) }
        if picked.mirror { mask = mask.map { $0.reversed() } }
        let height = mask.count
        let r0 = Int(floor(Double(size - height) / 2))
        let c0 = Int(floor(Double(size - width) / 2))
        func at(_ r: Int, _ c: Int) -> Character { (r >= 0 && r < height && c >= 0 && c < width) ? mask[r][c] : "." }
        func empty(_ r: Int, _ c: Int) -> Bool { at(r, c) == "." }
        let rad = palette.angle * .pi / 180
        let dx = cos(rad), dy = sin(rad)
        var filled: [(Int, Int, Character)] = []
        for r in 0..<height { for c in 0..<width where !empty(r, c) { filled.append((r, c, at(r, c))) } }
        func project(_ r: Int, _ c: Int) -> Double { (Double(c) + 0.5 - Double(width) / 2) * dx + (Double(r) + 0.5 - Double(height) / 2) * dy }
        var low = Double.infinity, high = -Double.infinity
        for (r, c, _) in filled { let v = project(r, c); low = min(low, v); high = max(high, v) }
        let span = (high - low) == 0 ? 1 : (high - low)
        func colourAt(_ r: Int, _ c: Int) -> [Double] {
            let t = (project(r, c) - low) / span + (hash(r, c, sd + 1) - 0.5) * blend * 2
            let s = sample(palette.stops, t)
            let h = s[0] + (hash(r, c, sd + 7) - 0.5) * 8
            let l = s[2] + (hash(r, c, sd + 3) - 0.5) * grain * 2
            return hsl(h, s[1], clamp(l, 18, 90))
        }
        // Insertion order, as the web's Map keeps it: a cell written twice keeps its first place.
        var order: [String] = []
        var cells: [String: Cell] = [:]
        func put(_ r: Int, _ c: Int, _ v: [Double]) {
            let k = "\(r),\(c)"
            if cells[k] == nil { order.append(k) }
            cells[k] = Cell(r: r0 + r, c: c0 + c, color: rgb(v))
        }
        for (r, c, ch) in filled where ch != "E" {
            let onEdge = empty(r - 1, c) || empty(r + 1, c) || empty(r, c - 1) || empty(r, c + 1)
            let w = ch == "o" ? 0.5 + 0.35 * hash(r, c, sd + 19) : (onEdge ? edge * (0.1 + 0.6 * hash(r, c, sd + 17)) : 0)
            put(r, c, mix(colourAt(r, c), white, w))
        }
        for r in -1...height {
            for c in -1...width where empty(r, c) {
                let touches = [(1, 0), (-1, 0), (0, 1), (0, -1)].contains { (p, q) in !empty(r + p, c + q) && at(r + p, c + q) != "E" }
                if touches && hash(r, c, sd + 23) < halo * 0.55 { put(r, c, mix(colourAt(r, c), white, 0.72 + 0.2 * hash(r, c, sd + 29))) }
            }
        }
        let looks: [[Int]] = picked.eyes == "right" ? [[0, 1], [0, 1]] : picked.eyes == "left" ? [[1, 0], [1, 0]] : [[0, 1], [1, 0]]
        var eye = 0
        for r in 0..<height {
            var c = 0
            while c < width {
                if at(r, c) == "E" && at(r, c + 1) == "E" {
                    let pattern = looks[min(eye, 1)]
                    put(r, c, pattern[0] == 1 ? ink : white)
                    put(r, c + 1, pattern[1] == 1 ? ink : white)
                    eye += 1
                    c += 1
                }
                c += 1
            }
        }
        let list = order.compactMap { cells[$0] }
        let top = list.map(\.r).min() ?? 0
        let bottom = (list.map(\.r).max() ?? 0) + 1
        let left = list.map(\.c).min() ?? 0
        let right = (list.map(\.c).max() ?? 0) + 1
        let side = Double(max(bottom - top, right - left))
        let x = Double(left) - (side - Double(right - left)) / 2
        let y = Double(top) - (side - Double(bottom - top)) / 2
        let stops = palette.stops.map { rgb(hsl($0[0], $0[1], $0[2])) }
        let result = Look(cells: list, left: x, top: y, size: side, colors: [stops[0], stops[stops.count / 2], stops[stops.count - 1]], form: formName, palette: paletteName)
        lock.lock(); made[seed] = result; lock.unlock()
        return result
    }

    /// The wash a creature sits on as a face: Beetle's white with a little of its first colour.
    static func wash(_ seed: String?) -> RGB {
        let c = look(seed).colors[0]
        func lerp(_ a: Int) -> Int { Int((255 + (Double(a) - 255) * 0.22).rounded()) }
        return RGB(r: lerp(c.r), g: lerp(c.g), b: lerp(c.b))
    }

    /// The creature drawn into a square bitmap, on its wash when `face`: for notifications and
    /// anything that wants a picture rather than a view. `round` cuts it as a face is cut.
    static func image(_ seed: String?, side: CGFloat, face: Bool = true, round: Bool = false) -> NSImage {
        let look = look(seed)
        let px = Int(side * 2)
        guard let g = CGContext(data: nil, width: px, height: px, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return NSImage() }
        g.translateBy(x: 0, y: CGFloat(px))
        g.scaleBy(x: 2, y: -2)
        var inner = CGRect(x: 0, y: 0, width: side, height: side)
        if round { g.addPath(Shapes.avatar.path(in: inner).cgPath); g.clip() }
        if face {
            g.setFillColor(wash(seed).cg)
            g.fill(inner)
            inner = inner.insetBy(dx: side * 0.13, dy: side * 0.13)
        }
        let scale = inner.width / CGFloat(look.size)
        g.setShouldAntialias(false)
        for cell in look.cells {
            g.setFillColor(cell.color.cg)
            g.fill(CGRect(x: inner.minX + (CGFloat(cell.c) - CGFloat(look.left)) * scale, y: inner.minY + (CGFloat(cell.r) - CGFloat(look.top)) * scale, width: scale + 0.5, height: scale + 0.5))
        }
        guard let made = g.makeImage() else { return NSImage() }
        return NSImage(cgImage: made, size: NSSize(width: side, height: side))
    }
}

struct CreatureImage: View {
    var seed: String?

    var body: some View {
        let look = Creature.look(seed)
        Canvas(opaque: false, rendersAsynchronously: false) { ctx, size in
            let scale = min(size.width, size.height) / CGFloat(look.size)
            for cell in look.cells {
                let rect = CGRect(x: (CGFloat(cell.c) - CGFloat(look.left)) * scale, y: (CGFloat(cell.r) - CGFloat(look.top)) * scale, width: scale + 0.5, height: scale + 0.5)
                ctx.fill(Path(rect), with: .color(cell.color.color))
            }
        }
        .accessibilityHidden(true)
    }
}

/// A creature as a silicon's face: on a wash of its own first colour, filling whatever cuts it.
struct CreatureFace: View {
    var seed: String?

    var body: some View {
        GeometryReader { geo in
            ZStack {
                Creature.wash(seed).color
                CreatureImage(seed: seed).frame(width: geo.size.width * 0.74, height: geo.size.height * 0.74)
            }
        }
    }
}

/// A silicon's colours: the first, middle and last of its palette (for washes and rings).
func siliconColors(_ who: Who) -> [Color] { Creature.look(who.creature).colors.map(\.color) }
