import AppKit

// What people see when they open Beetle's disk image, drawn with Beetle's press (Sources/Look/Press.swift): the beetle on the
// left, in the night; the sun coming up behind Applications on the right; its tracks from one to the other, and a few
// silicons who look on.
//
// Finder writes the names under the icons itself, black or white as the Mac is light or dark, over the same picture.
// So the ground under them is a green both can be read on (contrast 4.5 and more with either).

/// What the creatures' code names (Creature.swift), and this has no use for.
struct Who { var creature: String? }

enum Scene {
    /// The window's inside, in points. The picture goes on a little below it: how tall a window's bar is differs by macOS,
    /// and so nothing stands in the last few points.
    static let window = CGSize(width: 660, height: 412)
    static let picture = CGSize(width: 660, height: 440)
    /// Where the middle of each icon is, from the top left. Icons are `icon` points wide, their names below.
    static let beetle = CGPoint(x: 172, y: 226), applications = CGPoint(x: 488, y: 226)
    static let icon: CGFloat = 120
    static let cell = 4.0

    private static let ground: [Press.Ink] = [0x2C7F55, 0x35895D].map(Press.Ink.init)
    private static let track = Press.Ink(0xD9F0A8)
    /// Who stands where: a seed, the left edge and the feet, in points.
    private static let creatures: [(seed: String, x: Double, feet: Double)] = [
        ("pebble", 22, 384), ("juniper", 76, 394), ("scout", 300, 390), ("mochi", 548, 394), ("nova", 604, 381),
    ]

    private static func print(_ pitch: Int) -> CGImage? {
        let f = Sheet(cols: Int((picture.width / cell).rounded(.up)), rows: Int((picture.height / cell).rounded(.up)))
        let sun = (x: applications.x / cell, y: (applications.y - 22) / cell, r: 27.0)
        let land = (applications.y + 34) / cell
        // The sky: night, and warmer the nearer the sun.
        for y in 0..<f.rows {
            for x in 0..<f.cols {
                let hill = land - 3.2 * sin(Double(x) * 0.021 + 0.9) - 1.4 * sin(Double(x) * 0.067)
                if Double(y) >= hill { f.ground(x, y, Press.tone(ground, Press.noise(Double(x) * 0.13, Double(y) * 0.3) , x, y)); continue }
                let dx = (Double(x) - sun.x) / 1.35, dy = Double(y) - sun.y
                let far = (dx * dx + dy * dy).squareRoot() - sun.r
                f.ground(x, y, Press.tone(Press.sky, 0.3 + pow(Press.clamp(far / 62), 0.72) * 0.66, x, y))
            }
        }
        for i in 0..<260 {
            let x = Int(Press.hash(i, 1, 4) * Double(f.cols)), y = Int(Press.hash(i, 2, 4) * land * 0.9)
            let dx = Double(x) - sun.x, dy = Double(y) - sun.y, far = (dx * dx + dy * dy).squareRoot() - sun.r
            if far < 44 || Press.hash(i, 3, 4) > Press.smooth(far, 40, 90) || (y > 7 && y < 25 && x > 7) { continue } // none behind the words
            let bright = Press.hash(i, 4, 4)
            f.dot(x, y, Press.star[bright > 0.8 ? 0 : Int(Press.hash(i, 5, 4) * 4)], bright > 0.96 ? 0.9 : 0.25 + bright * 0.3)
        }
        sunOverLand(f, sun, land)
        // The way the sun takes, one dot after the other, larger as it nears.
        let from = (x: (beetle.x + icon / 2) / cell, y: beetle.y / cell - 10), to = (x: sun.x - sun.r * 0.98, y: sun.y - sun.r * 0.4)
        let steps = 12
        for i in 1..<steps {
            let u = Double(i) / Double(steps)
            let x = Press.mix(from.x, to.x, u), y = Press.mix(from.y, to.y, u) - sin(.pi * u) * 7
            f.dot(Int(x.rounded()), Int(y.rounded()), Press.Ink(0xFFEFA8), 0.45 + u * 0.5)
        }
        return f.image(pitch: pitch)
    }

    /// The sun, and nothing of it below the hill it comes up behind.
    private static func sunOverLand(_ f: Sheet, _ sun: (x: Double, y: Double, r: Double), _ land: Double) {
        let sky = Sheet(cols: f.cols, rows: f.rows)
        sky.sun(x: sun.x, y: sun.y, r: sun.r, roll: 0.5, time: 2, halo: 0.42)
        f.take(sky) { x, y in Double(y) < land - 3.2 * sin(Double(x) * 0.021 + 0.9) - 1.4 * sin(Double(x) * 0.067) }
    }

    /// The window's picture at `scale` pixels to a point.
    static func draw(_ scale: Int) -> CGImage? {
        let w = Int(picture.width) * scale, h = Int(picture.height) * scale
        guard let print = print(Int(cell) * scale), let g = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        g.draw(print, in: CGRect(x: 0, y: h - print.height, width: print.width, height: print.height))
        g.translateBy(x: 0, y: CGFloat(h)); g.scaleBy(x: CGFloat(scale), y: -CGFloat(scale))
        tracks(g)
        for c in creatures { creature(c.seed, x: c.x, feet: c.feet, in: g) }
        words(g)
        return g.makeImage()
    }

    /// Its feet in the grass: three to a side, one side after the other, from the beetle's icon to the folder.
    private static func tracks(_ g: CGContext) {
        g.setFillColor(track.cg)
        let from = beetle.x + icon / 2 + 16, to = applications.x - icon / 2 - 18, y = beetle.y + 52
        var x = from, left = true
        while x < to {
            let along = Double((x - from) / (to - from)), mid = y + CGFloat(sin(along * .pi * 2) * 5)
            for i in 0..<3 { g.fill(CGRect(x: (x + CGFloat(i) * 5).rounded(), y: (mid + (left ? -9 : 6) + CGFloat(left ? -i : i) * 2).rounded(), width: 3, height: 3)) }
            x += 15; left.toggle()
        }
    }

    private static func creature(_ seed: String, x: Double, feet: Double, in g: CGContext) {
        let look = Creature.look(seed), cell = 3.0
        let left = look.cells.map(\.c).min() ?? 0, bottom = (look.cells.map(\.r).max() ?? 0) + 1
        g.setShouldAntialias(false)
        for c in look.cells { g.setFillColor(c.color.cg); g.fill(CGRect(x: x + Double(c.c - left) * cell, y: feet - Double(bottom - c.r) * cell, width: cell, height: cell)) }
        g.setShouldAntialias(true)
    }

    private static func words(_ g: CGContext) {
        func line(_ s: String, _ size: CGFloat, _ weight: CGFloat, _ color: NSColor, _ y: CGFloat) {
            let set = NSAttributedString(string: s, attributes: [.font: Fonts.allo(size, weight), .foregroundColor: color, .kern: -size * 0.035])
            let l = CTLineCreateWithAttributedString(set), w = CTLineGetTypographicBounds(l, nil, nil, nil)
            g.saveGState(); g.translateBy(x: 36, y: y); g.scaleBy(x: 1, y: -1); g.textPosition = .zero
            CTLineDraw(l, g); _ = w
            g.restoreGState()
        }
        line("Carry the beetle over.", 31, 520, .white, 62)
        line("Drag it into Applications, and open it there.", 15, 430, NSColor(srgbRed: 0.73, green: 0.77, blue: 0.92, alpha: 1), 86)
    }
}

/// The disk's own icon: the beetle holding up the sun, on a tile of night.
enum DiskIcon {
    static func draw(_ side: Int, drawing: CGImage) -> CGImage? {
        guard let g = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        // As macOS has its icons: a tile of 824 in 1024.
        let s = CGFloat(side), tile = CGRect(x: s * 100 / 1024, y: s * 100 / 1024, width: s * 824 / 1024, height: s * 824 / 1024)
        g.addPath(Squircle(s * 0.235).path(in: tile).cgPath); g.clip()
        // Fewer and larger cells the smaller it is shown.
        let cells = side >= 512 ? 103 : side >= 256 ? 64 : side >= 128 ? 46 : side >= 64 ? 32 : 0
        if cells == 0 {
            g.setFillColor(Press.sky[6].cg); g.fill(tile)
            g.setFillColor(Press.sun[2].cg); g.fillEllipse(in: CGRect(x: tile.midX - tile.width * 0.27, y: tile.midY - tile.height * 0.04, width: tile.width * 0.54, height: tile.width * 0.54))
            g.setFillColor(Press.shell[3].cg); g.fillEllipse(in: CGRect(x: tile.midX - tile.width * 0.2, y: tile.minY - tile.height * 0.22, width: tile.width * 0.4, height: tile.height * 0.56))
            return g.makeImage()
        }
        let f = Sheet(cols: cells, rows: cells), n = Double(cells)
        let sun = (x: n / 2, y: n * 0.325, r: n * 0.215)
        for y in 0..<cells {
            for x in 0..<cells {
                let dx = Double(x) + 0.5 - sun.x, dy = Double(y) + 0.5 - sun.y, far = (dx * dx + dy * dy).squareRoot() / n
                f.ground(x, y, Press.tone(Press.sky, 0.5 + Press.smooth(far, 0.16, 0.6) * 0.42, x, y))
            }
        }
        for i in 0..<Int(n * 1.3) { let x = Int(Press.hash(i, 1, 9) * n), y = Int(Press.hash(i, 2, 9) * n); f.dot(x, y, Press.star[i % 4], 0.35 + Press.hash(i, 3, 9) * 0.35) }
        f.sun(x: sun.x, y: sun.y, r: sun.r, roll: 0.4, time: 2, halo: 0.3)
        PrintedBeetle(drawing).draw(on: f, x: n / 2, y: n * 0.325 + n * 0.215 + n * 0.72 * 0.49, span: n * 0.72, walk: 0.6, mark: PrintedBeetle.lit(x: sun.x, y: sun.y, r: sun.r, strength: 0.7))
        let pitch = max(1, Int((Double(tile.width) / n).rounded(.up)))
        guard let print = f.image(pitch: pitch) else { return nil }
        g.interpolationQuality = .high
        g.draw(print, in: tile)
        return g.makeImage()
    }
}
