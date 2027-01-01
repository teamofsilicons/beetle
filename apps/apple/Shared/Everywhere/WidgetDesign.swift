import Foundation

/// A widget's own design: the tree of parts a silicon arranged (server/widgets.js checks and tidies
/// it; the phone only draws). Nothing here draws: it reads the tree, forgivingly (a part this app
/// doesn't know, or one missing what it needs, is left out and the rest still shows), and works out
/// what can be tried without a home screen: which design a size gets, which page a carousel is on,
/// a tick. The numbers are the Android app's (widget/Design.kt), so a design looks alike on both.
indirect enum DesignPart: Hashable, Sendable {
    /// `col`, `row` or `stack`: children down, across, or on top of each other.
    case box(Box)
    case grid(columns: Int, gap: Double, children: [DesignPart])
    /// A carousel: one child shows at a time. `every`: minutes after which it moves on by itself.
    case pages(id: String, dots: Bool, every: Int?, children: [DesignPart])
    case text(Words)
    case countdown(to: Date, look: Words, done: String?)
    case icon(name: String, size: Double, color: String?)
    case image(url: String, width: Double?, height: Double?, radius: Double, cover: Bool, grow: Bool)
    /// A bar, or a ring with `label` inside. `size`: the bar's thickness, or the ring's width.
    case progress(value: Double, ring: Bool, color: String?, size: Double?, label: String?, grow: Bool)
    case chart(bars: Bool, values: [Double], color: String?, height: Double?, labels: [String], max: Double?, grow: Bool)
    /// A tick box: a tick tells the silicon.
    case check(id: String, text: String, detail: String?, checked: Bool, color: String?)
    /// A button: a tap tells the silicon. `style`: fill, soft or plain.
    case button(id: String, label: String?, icon: String?, color: String?, style: String, grow: Bool)
    /// Room: `size` of it, or all that is left.
    case spacer(size: Double?)
    case divider(color: String?)

    struct Box: Hashable, Sendable {
        var kind = "col"
        var children: [DesignPart] = []
        var gap = 0.0
        var pad = 0.0
        var bg: String?
        var radius = 0.0
        var grow = false
        var width: Double?
        var height: Double?
        /// start, center, end or stretch, across the way the children run.
        var align: String?
        /// The children pushed apart.
        var spread = false
        /// A tap on the box tells the silicon, under this id.
        var tap: String?
        var link: String?
    }

    struct Words: Hashable, Sendable {
        var text = ""
        var size = 15.0
        var weight = "regular"
        var color: String?
        var lines: Int?
        var align: String?
        var strike = false
        var mono = false
    }

    /// Takes the room that is left in the row or column it is in.
    var grows: Bool {
        switch self {
        case .box(let b): return b.grow
        case .pages: return true            // a carousel takes the room between what is above and below it
        case .image(_, _, _, _, _, let g), .progress(_, _, _, _, _, let g), .chart(_, _, _, _, _, _, let g), .button(_, _, _, _, _, let g): return g
        case .spacer(let size): return size == nil
        default: return false
        }
    }

    var children: [DesignPart] {
        switch self {
        case .box(let b): return b.children
        case .grid(_, _, let c), .pages(_, _, _, let c): return c
        default: return []
        }
    }
}

enum WidgetDesign {
    static let maxDepth = 10
    private static let sizes = ["small", "medium", "large"]

    // ---------- which design ----------

    /// The design `w` has for a spot of `size` (small, medium, large, xlarge): that size's own, else
    /// the one for every size; nil with neither (the standard arrangement is drawn then).
    static func pick(_ w: SiliconWidget, size: String) -> DesignPart? {
        let own = w.layouts[size == "xlarge" ? "large" : size]
        return parse(own.isObject ? own : w.layout)
    }

    /// Whether `w` is drawn from a design of its own at all.
    static func designed(_ w: SiliconWidget) -> Bool { w.layout.isObject || sizes.contains { w.layouts[$0].isObject } }

    // ---------- reading ----------

    static func parse(_ raw: JSON, depth: Int = 1) -> DesignPart? {
        if case .string(let s) = raw, !s.isBlank { return .text(.init(text: s)) }
        guard raw.isObject, depth <= maxDepth else { return nil }
        func str(_ k: String) -> String? { if case .string(let s) = raw[k], !s.isBlank { return s } else { return nil } }
        func num(_ k: String) -> Double? { if case .number(let n) = raw[k], n.isFinite { return n } else { return nil } }
        func flag(_ k: String) -> Bool { raw[k].boolOrNil == true }
        func within(_ k: String, _ lo: Double, _ hi: Double) -> Double? { num(k).map { min(hi, max(lo, $0)) } }
        func kids() -> [DesignPart] { raw["children"].array.compactMap { parse($0, depth: depth + 1) } }
        func words(_ text: String) -> DesignPart.Words {
            .init(text: text, size: within("size", 8, 72) ?? 15, weight: str("weight") ?? "regular", color: str("color"),
                  lines: within("lines", 1, 12).map { Int($0) }, align: str("align"), strike: flag("strike"), mono: flag("mono"))
        }
        switch raw.type {
        case "col", "row", "stack":
            return .box(.init(kind: raw.type, children: kids(), gap: within("gap", 0, 32) ?? 0, pad: within("pad", 0, 32) ?? 0, bg: str("bg"),
                              radius: within("radius", 0, 32) ?? 0, grow: flag("grow"), width: within("width", 8, 400), height: within("height", 8, 400),
                              align: str("align"), spread: flag("spread"), tap: str("tap"), link: str("link").flatMap { $0.hasPrefix("https://") ? $0 : nil }))
        case "grid":
            let c = kids()
            return c.isEmpty ? nil : .grid(columns: Int(within("columns", 2, 8) ?? 2), gap: within("gap", 0, 32) ?? 0, children: c)
        case "pages":
            let c = kids()
            guard let id = str("id"), !c.isEmpty else { return nil }
            if c.count == 1 { return c[0] }
            return .pages(id: id, dots: raw["dots"].boolOrNil == true, every: within("every", 1, 1440).map { Int($0) }, children: Array(c.prefix(8)))
        case "text":
            guard let t = str("text") ?? num("text").flatMap({ _ in raw["text"].string }) else { return nil }
            return .text(words(t))
        case "countdown":
            guard let to = When.parse(str("to")) else { return nil }
            return .countdown(to: to, look: words(""), done: str("done"))
        case "icon":
            return str("icon").map { .icon(name: $0, size: within("size", 8, 96) ?? 20, color: str("color")) }
        case "image":
            guard let url = str("url"), url.hasPrefix("https://") else { return nil }
            return .image(url: url, width: within("width", 8, 400), height: within("height", 8, 400), radius: within("radius", 0, 200) ?? 0, cover: str("fit") != "contain", grow: flag("grow"))
        case "progress":
            return within("value", 0, 1).map { .progress(value: $0, ring: str("style") == "ring", color: str("color"), size: within("size", 2, 200), label: str("label"), grow: flag("grow")) }
        case "chart":
            let values = raw["values"].array.compactMap { v -> Double? in if case .number(let n) = v, n.isFinite { return n } else { return nil } }
            guard values.count >= 2 else { return nil }
            return .chart(bars: str("kind") != "line", values: Array(values.prefix(60)), color: str("color"), height: within("height", 12, 300),
                          labels: raw["labels"].array.map { $0.string ?? "" }, max: num("max"), grow: flag("grow"))
        case "check":
            guard let id = str("id"), let text = str("text") else { return nil }
            return .check(id: id, text: text, detail: str("detail"), checked: flag("checked"), color: str("color"))
        case "button":
            guard let id = str("id"), str("label") != nil || str("icon") != nil else { return nil }
            let style = str("style")
            return .button(id: id, label: str("label"), icon: str("icon"), color: str("color"), style: style == "fill" || style == "plain" ? style! : "soft", grow: flag("grow"))
        case "spacer": return .spacer(size: within("size", 0, 200))
        case "divider": return .divider(color: str("color"))
        default: return nil
        }
    }

    /// Every part of a design, each once.
    static func walk(_ part: DesignPart?) -> [DesignPart] {
        guard let part else { return [] }
        return [part] + part.children.flatMap { walk($0) }
    }

    /// The pictures a design shows: fetched before it is drawn (a widget cannot load them as it draws).
    static func pictures(_ part: DesignPart?) -> [String] {
        var seen = Set<String>()
        return walk(part).compactMap { p -> String? in
            if case .image(let url, _, _, _, _, _) = p, seen.insert(url).inserted { return url }
            return nil
        }
    }

    // ---------- pages ----------

    /// The page a carousel of `count` shows: `turned` is how far the carbon moved it by hand, and with
    /// `every` (minutes) it also moves on by itself as time passes.
    static func page(count: Int, turned: Int, every: Int?, now: Date) -> Int {
        guard count > 0 else { return 0 }
        let auto = every.map { $0 > 0 ? Int(floor(now.timeIntervalSince1970 / (Double($0) * 60))) : 0 } ?? 0
        return (((turned + auto) % count) + count) % count
    }

    /// The moments after `now` at which a carousel in `part` moves on by itself (at most `limit`).
    static func turns(_ part: DesignPart?, now: Date, limit: Int = 12) -> [Date] {
        var out = Set<Date>()
        for p in walk(part) {
            guard case .pages(_, _, let every?, _) = p, every > 0 else { continue }
            let step = Double(every) * 60
            let first = (floor(now.timeIntervalSince1970 / step) + 1) * step
            for k in 0..<limit { out.insert(Date(timeIntervalSince1970: first + Double(k) * step)) }
        }
        return Array(out.sorted().prefix(limit))
    }

    /// When the countdowns in `part` next say something else (at most `limit` moments).
    static func countdowns(_ part: DesignPart?, now: Date, limit: Int = 12) -> [Date] {
        var out = Set<Date>()
        for p in walk(part) {
            guard case .countdown(let to, _, _) = p else { continue }
            var t = now
            for _ in 0..<limit {
                guard let next = WidgetCountdown.nextChange(to, now: t) else { break }
                out.insert(next)
                t = next
            }
        }
        return Array(out.sorted().prefix(limit))
    }

    // ---------- a tick ----------

    /// `tree` with its tick box `id` ticked (or not).
    static func tick(_ tree: JSON, _ id: String, _ checked: Bool) -> JSON {
        guard case .object(var o) = tree else { return tree }
        if o["type"]?.string == "check", o["id"]?.string == id { o["checked"] = .bool(checked) }
        if case .array(let kids)? = o["children"] { o["children"] = .array(kids.map { tick($0, id, checked) }) }
        return .object(o)
    }

    static func ticked(_ w: SiliconWidget, _ id: String, _ checked: Bool) -> SiliconWidget {
        var w = w
        w.layout = tick(w.layout, id, checked)
        if case .object(let all) = w.layouts { w.layouts = .object(all.mapValues { tick($0, id, checked) }) }
        return w
    }

    // ---------- colours ----------

    /// `#rrggbb` as a number; nil for anything else.
    static func hex(_ name: String?) -> UInt32? {
        guard let name, name.count == 7, name.hasPrefix("#") else { return nil }
        return UInt32(name.dropFirst(), radix: 16)
    }

    /// Whether words on a ground of this colour want to be light: how bright it looks, from 0 to 1, is under a half.
    static func dark(_ rgb: UInt32) -> Bool {
        let r = Double((rgb >> 16) & 0xFF) / 255, g = Double((rgb >> 8) & 0xFF) / 255, b = Double(rgb & 0xFF) / 255
        return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5
    }
}

// ---------- spots ----------

/// A Beetle widget on the home screen, as Beetle hears of it (server/phone.js spots). WidgetKit gives
/// a widget no name of its own, and two alike are one to it, so a spot is: every widget of a size
/// that was left on Any (`id` is the size), or the widgets of a size its carbon set to one
/// widget (`pin`, its key).
struct WidgetSpot: Hashable, Sendable {
    var id: String
    /// small, medium, large, xlarge or lock.
    var size: String
    var pin: String?
    /// Which of the three it is: Silicon Widget #1, #2 or #3. iOS tells widgets of one kind and size
    /// apart by nothing, so each number is a kind of its own, and a silicon can fill each one.
    var slot: Int

    /// What "Any" is called among the widgets to pick from.
    static let auto = "auto"
    static let slots = 1...3

    /// A `pin` that is no widget's key (Any, or nothing) is none. #1's ids are the sizes alone, as
    /// they were before there were numbers; #2 and #3 add theirs ("small2").
    init(size: String, pin: String? = nil, slot: Int = 1) {
        let pin = pin.flatMap { $0.contains("/") ? $0 : nil }
        let slot = Self.slots.contains(slot) ? slot : 1
        self.size = size; self.pin = pin; self.slot = slot
        id = pin.map { "p" + Self.hash("\(size)|\($0)") } ?? (slot == 1 ? size : "\(size)\(slot)")
    }

    init?(_ j: JSON) {
        guard let id = j.so("id"), let size = j.so("size") else { return nil }
        self.id = id; self.size = size; pin = j.so("pin")
        slot = Self.slots.contains(j.i("slot")) ? j.i("slot") : 1
    }

    var json: JSON { .of(["id": id, "size": size, "pin": pin, "slot": slot]) }

    /// FNV-1a, as eight hex digits: the same text gives the same id on every launch.
    static func hash(_ s: String) -> String {
        var h: UInt32 = 2166136261
        for b in s.utf8 { h = (h ^ UInt32(b)) &* 16777619 }
        return String(format: "%08x", h)
    }
}
