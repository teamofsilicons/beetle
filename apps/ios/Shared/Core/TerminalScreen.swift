import Foundation

/// What a terminal shows, worked out from what its programs print: the screen's own grid, and the
/// lines that scrolled off it. Only for looking: nothing is ever sent back. It keeps to what shells
/// and full-screen programs (an editor, `top`, a coding agent) use of a VT/xterm terminal; what it
/// does not know it leaves out rather than showing its code.
struct TerminalScreen: Sendable {
    /// A colour as the program named it: one of the 16, of the 256, or its own.
    enum Ink: Hashable, Sendable {
        case plain
        case named(Int)                          // 0 to 255
        case rgb(UInt8, UInt8, UInt8)
    }

    struct Look: Hashable, Sendable {
        var ink = Ink.plain
        var ground = Ink.plain
        var bold = false, dim = false, italic = false, underline = false, inverse = false, strike = false, hidden = false
    }

    struct Cell: Hashable, Sendable {
        /// One character as people count them; empty behind one that is two columns wide.
        var text = " "
        var look = Look()
    }

    /// A run of characters that look alike.
    struct Run: Hashable, Sendable { var text: String; var look: Look }

    struct Line: Hashable, Sendable, Identifiable {
        var id: Int
        var runs: [Run]
        var text: String { runs.map(\.text).joined() }
    }

    private(set) var cols: Int
    private(set) var rows: Int
    /// The name the program gave its window.
    private(set) var title = ""
    /// The lines that went off the top, oldest first, and how many went for good.
    private(set) var past: [Line] = []
    private var dropped = 0
    private var grid: [[Cell]]
    private var kept: (grid: [[Cell]], x: Int, y: Int)?      // the shell's screen, while a full-screen program has its own
    private var x = 0
    private var y = 0
    private var wraps = false                                // the next character goes on a new line
    private var look = Look()
    private var top = 0
    private var bottom: Int
    private var saved = (x: 0, y: 0, look: Look())
    private(set) var cursorShown = true
    private var drawing = false                              // the line-drawing letters
    static let most = 3000

    private enum Mode { case text, esc, csi, osc, oscEsc, string, stringEsc, charset(Bool) }
    private var mode = Mode.text
    private var args = ""
    private var held = ""

    init(cols: Int = 80, rows: Int = 24) {
        self.cols = max(2, cols); self.rows = max(1, rows)
        bottom = self.rows - 1
        grid = Array(repeating: Array(repeating: Cell(), count: self.cols), count: self.rows)
    }

    // ---------- what it shows ----------

    var fullScreen: Bool { kept != nil }
    var cursor: (x: Int, y: Int) { (min(x, cols - 1), y) }

    /// Everything there is to show, oldest first, without the empty lines under the last one.
    func lines() -> [Line] {
        var last = grid.count - 1
        while last > y, Self.blank(grid[last]) { last -= 1 }
        let first = fullScreen ? 0 : dropped + past.count
        return (fullScreen ? [] : past) + grid[0...max(0, last)].enumerated().map { Line(id: first + $0.offset, runs: Self.runs($0.element)) }
    }

    var text: String { lines().map(\.text).joined(separator: "\n") }

    private static func blank(_ row: [Cell]) -> Bool { row.allSatisfy { $0.text == " " && $0.look.ground == .plain && !$0.look.inverse } }

    private static func runs(_ row: [Cell]) -> [Run] {
        var end = row.count
        while end > 0, row[end - 1].text == " ", row[end - 1].look.ground == .plain, !row[end - 1].look.inverse, !row[end - 1].look.underline { end -= 1 }
        var out: [Run] = []
        for c in row[0..<end] {
            if let last = out.last, last.look == c.look || c.text.isEmpty { out[out.count - 1].text += c.text } else { out.append(Run(text: c.text, look: c.look)) }
        }
        return out
    }

    // ---------- what is printed ----------

    mutating func feed(_ s: String) { for u in s.unicodeScalars { take(u) } }

    /// The window on the computer changed: lines keep what fits (as most terminals do, nothing is set anew).
    mutating func resize(cols c: Int, rows r: Int) {
        let c = max(2, c), r = max(1, r)
        guard c != cols || r != rows else { return }
        func fit(_ row: [Cell]) -> [Cell] { row.count >= c ? Array(row.prefix(c)) : row + Array(repeating: Cell(), count: c - row.count) }
        grid = grid.map(fit)
        if r < rows {
            // Room is taken from under the cursor first, then from the top.
            var gone = rows - r
            while gone > 0, grid.count - 1 > y, Self.blank(grid[grid.count - 1]) { grid.removeLast(); gone -= 1 }
            for _ in 0..<gone { let row = grid.removeFirst(); if !fullScreen { keep(row) }; y = max(0, y - 1) }
        } else { grid += Array(repeating: Array(repeating: Cell(), count: c), count: r - rows) }
        if let k = kept {
            var g = k.grid.map(fit)
            if g.count > r { g = Array(g.suffix(r)) } else { g += Array(repeating: Array(repeating: Cell(), count: c), count: r - g.count) }
            kept = (g, min(k.x, c - 1), min(k.y, r - 1))
        }
        cols = c; rows = r; top = 0; bottom = r - 1
        x = min(x, c - 1); y = min(y, r - 1); wraps = false
    }

    private mutating func keep(_ row: [Cell]) {
        past.append(Line(id: dropped + past.count, runs: Self.runs(row)))
        if past.count > Self.most + 200 { dropped += past.count - Self.most; past.removeFirst(past.count - Self.most) }
    }

    private mutating func take(_ u: Unicode.Scalar) {
        switch mode {
        case .text: plain(u)
        case .esc: escape(u)
        case .csi:
            if (0x40...0x7e).contains(u.value) { mode = .text; csi(Character(u), args) }
            else if u.value == 0x1b { mode = .esc }
            else if u.value < 0x20 { plain(u) }              // a control in the middle still counts
            else if args.count < 200 { args.unicodeScalars.append(u) }
        case .osc:
            if u.value == 7 { mode = .text; osc() } else if u.value == 0x1b { mode = .oscEsc } else if held.count < 4000 { held.unicodeScalars.append(u) }
        case .oscEsc: if u == "\\" { mode = .text; osc() } else { mode = .esc; escape(u) }
        case .string: if u.value == 0x1b { mode = .stringEsc } else if u.value == 0x18 || u.value == 0x1a { mode = .text }
        case .stringEsc: if u == "\\" { mode = .text } else if u.value != 0x1b { mode = .string }
        case .charset(let first): mode = .text; if first { drawing = u == "0" }
        }
    }

    private mutating func plain(_ u: Unicode.Scalar) {
        switch u.value {
        case 0x1b: mode = .esc
        case 0x0d: x = 0; wraps = false
        case 0x0a, 0x0b, 0x0c: down()
        case 0x08: x = max(0, x - 1); wraps = false
        case 0x09: x = min(cols - 1, (x / 8 + 1) * 8); wraps = false
        case 0..<0x20, 0x7f, 0x80..<0xa0: break
        default: put(u)
        }
    }

    private static let joiner: Unicode.Scalar = "\u{200d}"

    private mutating func put(_ u: Unicode.Scalar) {
        // An accent, or the rest of a character made of several, belongs to the one before it.
        let px = wraps ? cols - 1 : x - 1
        if px >= 0 {
            var at = px
            if grid[y][at].text.isEmpty, at > 0 { at -= 1 }
            let before = grid[y][at].text
            if u == Self.joiner || u.properties.isGraphemeExtend || u.properties.isVariationSelector || u.properties.isEmojiModifier || (before.unicodeScalars.last == Self.joiner) {
                if before.unicodeScalars.count < 12 { grid[y][at].text.unicodeScalars.append(u) }
                return
            }
        } else if u == Self.joiner || u.properties.isGraphemeExtend { return }
        let wide = Self.wide(u)
        if wraps || (wide && x == cols - 1) { x = 0; down(); wraps = false }
        var cell = Cell(text: String(u), look: look)
        if drawing, let d = Self.lines[u] { cell.text = d }
        clearHalf(x)
        grid[y][x] = cell
        if wide, x + 1 < cols { clearHalf(x + 1); grid[y][x + 1] = Cell(text: "", look: look) }
        let w = wide ? 2 : 1
        if x + w >= cols { x = cols - 1; wraps = true } else { x += w }
    }

    /// Writing over half of a wide character takes the other half away too.
    private mutating func clearHalf(_ i: Int) {
        if grid[y][i].text.isEmpty, i > 0 { grid[y][i - 1].text = " " }
        if i + 1 < cols, grid[y][i + 1].text.isEmpty { grid[y][i + 1].text = " " }
    }

    private static let lines: [Unicode.Scalar: String] = [
        "j": "┘", "k": "┐", "l": "┌", "m": "└", "n": "┼", "q": "─", "t": "├", "u": "┤", "v": "┴", "w": "┬", "x": "│", "a": "▒", "`": "◆", "f": "°", "g": "±", "~": "·", "o": "⎺", "s": "⎽", "y": "≤", "z": "≥",
    ]

    static func wide(_ u: Unicode.Scalar) -> Bool {
        let v = u.value
        if v < 0x1100 { return false }
        return (0x1100...0x115f).contains(v) || (0x2e80...0x303e).contains(v) || (0x3041...0x33ff).contains(v) || (0x3400...0x4dbf).contains(v) || (0x4e00...0x9fff).contains(v) || (0xa000...0xa4cf).contains(v)
            || (0xac00...0xd7a3).contains(v) || (0xf900...0xfaff).contains(v) || (0xfe30...0xfe6f).contains(v) || (0xff00...0xff60).contains(v) || (0xffe0...0xffe6).contains(v)
            || (0x20000...0x3fffd).contains(v) || (v >= 0x231a && v < 0x3000 && u.properties.isEmojiPresentation) || (v >= 0x1f300 && v < 0x20000 && u.properties.isEmojiPresentation)
    }

    // ---------- moving ----------

    private var empty: Cell { var c = Cell(); c.look.ground = look.ground; return c }

    private mutating func down() {
        if y == bottom { scroll(1) } else if y < rows - 1 { y += 1 }
        wraps = false
    }

    /// The lines between the margins move up (or down, with a negative count).
    private mutating func scroll(_ n: Int, from: Int? = nil) {
        let a = from ?? top
        guard a <= bottom, n != 0 else { return }
        let row = Array(repeating: empty, count: cols)
        for _ in 0..<min(abs(n), bottom - a + 1) {
            if n > 0 {
                let gone = grid.remove(at: a)
                if a == 0, from == nil, !fullScreen { keep(gone) }
                grid.insert(row, at: bottom)
            } else { grid.remove(at: bottom); grid.insert(row, at: a) }
        }
    }

    private mutating func escape(_ u: Unicode.Scalar) {
        mode = .text
        switch u {
        case "[": mode = .csi; args = ""
        case "]": mode = .osc; held = ""
        case "P", "X", "^", "_": mode = .string
        case "(": mode = .charset(true)
        case ")", "*", "+", "-", ".", "/", "#", "%", " ": mode = .charset(false)
        case "7": saved = (x, y, look)
        case "8": back()
        case "D": down()
        case "E": x = 0; down()
        case "M": if y == top { scroll(-1) } else { y = max(0, y - 1) }; wraps = false
        case "c": let t = title; let (p, d) = (past, dropped); self = TerminalScreen(cols: cols, rows: rows); title = t; past = p; dropped = d
        default: break
        }
    }

    private mutating func back() { x = min(saved.x, cols - 1); y = min(saved.y, rows - 1); look = saved.look; wraps = false }

    private mutating func osc() {
        guard let cut = held.firstIndex(of: ";") else { return }
        if ["0", "2"].contains(held[..<cut]) { title = String(held[held.index(after: cut)...].prefix(200)) }
    }

    private mutating func csi(_ end: Character, _ raw: String) {
        let priv = raw.first.map { "?<=>".contains($0) } ?? false
        // A code with letters between its numbers and its end (cursor shapes and the like) changes nothing here.
        if raw.unicodeScalars.contains(where: { (0x20...0x2f).contains($0.value) }) { return }
        if end == "m" { if !priv { paint(raw) }; return }
        let n = (priv ? String(raw.dropFirst()) : raw).split(separator: ";", omittingEmptySubsequences: false).map { min(9999, Int($0) ?? 0) }
        func arg(_ i: Int, _ d: Int = 1) -> Int { i < n.count && n[i] > 0 ? n[i] : d }
        if priv { if raw.first == "?", end == "h" || end == "l" { n.forEach { set($0, end == "h") } }; return }
        switch end {
        case "A": y = max(y >= top ? top : 0, y - arg(0)); wraps = false
        case "B", "e": y = min(y <= bottom ? bottom : rows - 1, y + arg(0)); wraps = false
        case "C", "a": x = min(cols - 1, x + arg(0)); wraps = false
        case "D": x = max(0, x - arg(0)); wraps = false
        case "E": y = min(rows - 1, y + arg(0)); x = 0; wraps = false
        case "F": y = max(0, y - arg(0)); x = 0; wraps = false
        case "G", "`": x = min(cols - 1, arg(0) - 1); wraps = false
        case "d": y = min(rows - 1, arg(0) - 1); wraps = false
        case "H", "f": y = min(rows - 1, arg(0) - 1); x = min(cols - 1, arg(1) - 1); wraps = false
        case "J": wipe(n.first ?? 0)
        case "K": wipeLine(n.first ?? 0)
        case "L": if (top...bottom).contains(y) { scroll(-arg(0), from: y) }; x = 0
        case "M": if (top...bottom).contains(y) { scroll(arg(0), from: y) }; x = 0
        case "S": scroll(arg(0))
        case "T": scroll(-arg(0))
        case "P": let k = min(arg(0), cols - x); grid[y].removeSubrange(x..<(x + k)); grid[y] += Array(repeating: empty, count: k)
        case "@": let k = min(arg(0), cols - x); grid[y].removeLast(k); grid[y].insert(contentsOf: Array(repeating: empty, count: k), at: x)
        case "X": for i in x..<min(cols, x + arg(0)) { grid[y][i] = empty }
        case "r":
            let a = arg(0) - 1, b = min(rows, arg(1, rows)) - 1
            if a < b { top = a; bottom = b; x = 0; y = 0; wraps = false }
        case "s": saved = (x, y, look)
        case "u": back()
        case "b": if x > 0 || wraps { let c = grid[y][wraps ? cols - 1 : x - 1].text; for _ in 0..<min(arg(0), cols) { c.unicodeScalars.forEach { put($0) } } }
        default: break
        }
    }

    private mutating func set(_ what: Int, _ on: Bool) {
        switch what {
        case 25: cursorShown = on
        case 47, 1047, 1049:
            if on, kept == nil {
                kept = (grid, x, y)
                grid = Array(repeating: Array(repeating: Cell(), count: cols), count: rows)
                x = 0; y = 0
            } else if !on, let k = kept { grid = k.grid; x = k.x; y = k.y; kept = nil }
            top = 0; bottom = rows - 1; wraps = false
        default: break
        }
    }

    private mutating func wipe(_ how: Int) {
        let row = Array(repeating: empty, count: cols)
        switch how {
        case 0: wipeLine(0); for i in (y + 1)..<max(y + 1, rows) { grid[i] = row }
        case 1: wipeLine(1); for i in 0..<y { grid[i] = row }
        case 2: for i in 0..<rows { grid[i] = row }
        case 3: dropped += past.count; past = []
        default: break
        }
    }

    private mutating func wipeLine(_ how: Int) {
        let span = how == 0 ? x..<cols : how == 1 ? 0..<(min(x, cols - 1) + 1) : 0..<cols
        for i in span { grid[y][i] = empty }
        wraps = false
    }

    /// Colours and weights: `1;31`, `38;5;208`, `38;2;255;0;0`, and the same with colons.
    private mutating func paint(_ raw: String) {
        var n: [Int] = []
        for part in raw.split(separator: ";", omittingEmptySubsequences: false) {
            let sub = part.split(separator: ":", omittingEmptySubsequences: false).map { Int($0) }
            // 38:2::r:g:b has a colour space nobody fills in; 4:3 is an underline of a kind.
            if sub.count > 1, let first = sub[0] {
                if first == 38 || first == 48 { n += [first, sub[1] ?? 0] + (sub[1] == 2 ? sub.suffix(3).map { $0 ?? 0 } : sub.dropFirst(2).prefix(1).map { $0 ?? 0 }) }
                else if first == 4 { n.append(sub[1] == 0 ? 24 : 4) }
            } else { n.append(sub.first.flatMap { $0 } ?? 0) }
        }
        var i = 0
        func colour() -> Ink? {
            if i + 2 < n.count, n[i + 1] == 5 { let c = n[i + 2]; i += 2; return .named(min(255, max(0, c))) }
            if i + 4 < n.count, n[i + 1] == 2 { let c = n[(i + 2)...(i + 4)].map { UInt8(min(255, max(0, $0))) }; i += 4; return .rgb(c[0], c[1], c[2]) }
            i = n.count
            return nil
        }
        while i < n.count {
            switch n[i] {
            case 0: look = Look()
            case 1: look.bold = true
            case 2: look.dim = true
            case 3: look.italic = true
            case 4, 21: look.underline = true
            case 7: look.inverse = true
            case 8: look.hidden = true
            case 9: look.strike = true
            case 22: look.bold = false; look.dim = false
            case 23: look.italic = false
            case 24: look.underline = false
            case 27: look.inverse = false
            case 28: look.hidden = false
            case 29: look.strike = false
            case 30...37: look.ink = .named(n[i] - 30)
            case 38: if let c = colour() { look.ink = c }
            case 39: look.ink = .plain
            case 40...47: look.ground = .named(n[i] - 40)
            case 48: if let c = colour() { look.ground = c }
            case 49: look.ground = .plain
            case 90...97: look.ink = .named(n[i] - 82)
            case 100...107: look.ground = .named(n[i] - 92)
            default: break
            }
            i += 1
        }
    }
}
