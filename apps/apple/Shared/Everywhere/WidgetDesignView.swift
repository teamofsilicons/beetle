#if !BEETLE_EXTENSION || BEETLE_WIDGETS
import SwiftUI
import WidgetKit
import AppIntents

// A widget's own design, drawn: each part of the tree (WidgetDesign.swift) as SwiftUI lays it out,
// by the same rules as the Android app (widget/DesignGlance.kt). What doesn't fit is cut off, never
// spilled. A tap on a button, a tick box or a carousel's dots works where the widget is.

/// The way the children of the box a part is in run.
enum DesignWay { case root, down, across, over }

/// What every part of a design is drawn with.
struct DesignDraw {
    var key: String
    var tone: Ui.Tone
    var look: WidgetLook
    /// The widget's ground is dark: words are light unless they say otherwise.
    var dark = false
    var pictures: [String: NativeImage] = [:]
    var tapped: Set<String> = []
    var turned: [String: Int] = [:]
    var now = Date()
    var live = true

    private var light: Bool { dark || !look.full }
    var ink: Color { light ? .white : look.ink }
    var muted: Color { light ? .white.opacity(0.62) : look.muted }
    var faint: Color { light ? .white.opacity(0.42) : look.faint }
    var track: Color { light ? .white.opacity(0.2) : look.track }
    var line: Color { light ? .white.opacity(0.16) : Ui.ink.opacity(0.1) }

    /// A colour by its name: a tone, ink, muted, faint, white, black or #rrggbb. Where the system
    /// tints the widget (a tinted home screen, the lock screen) everything is white.
    func fill(_ name: String?, _ otherwise: Color) -> Color {
        guard let name else { return otherwise }
        switch name {
        case "ink": return ink
        case "muted": return muted
        case "faint": return faint
        default: break
        }
        if !look.full { return .white }
        return WidgetDesignView.color(name) ?? otherwise
    }

    /// Words in a tone are in its ink where the ground is light, as Beetle writes on white everywhere.
    func words(_ name: String?) -> Color {
        if let name, look.full, !dark, WidgetDesign.tones.contains(name) { return widgetTone(name).ink }
        return fill(name, ink)
    }

    /// A button's ground and words.
    func button(_ color: String?, _ style: String) -> (ground: Color?, ink: Color) {
        let named = color.flatMap { WidgetDesign.tones.contains($0) ? widgetTone($0) : nil } ?? (color == nil ? tone : nil)
        let c = fill(color, look.fill(tone))
        switch style {
        case "fill":
            if !look.full { return (.white, .black) }
            return (c, WidgetDesignView.dark(c) ? .white : Ui.ink)
        case "plain": return (nil, light ? c : named?.ink ?? c)
        default:
            if !look.full { return (.white.opacity(0.16), .white) }
            if dark { return (c.opacity(0.22), color == nil || named != nil ? .white : c) }
            return (named?.tint ?? c.opacity(0.14), named?.ink ?? c)
        }
    }
}

extension WidgetDesign {
    static let tones = ["blue", "violet", "green", "amber", "orange", "coral", "rose", "gray"]
}

/// A silicon's widget drawn from its own design.
struct WidgetDesignView: View {
    var widget: SiliconWidget
    var root: DesignPart
    var pictures: [String: NativeImage] = [:]
    var tapped: Set<String> = []
    var turned: [String: Int] = [:]
    var now = Date()
    var live = true
    @Environment(\.widgetLook) private var look

    var body: some View {
        let d = DesignDraw(key: widget.key, tone: widgetTone(widget.tone), look: look, dark: Self.ground(widget).map(Self.dark) ?? false,
                           pictures: pictures, tapped: tapped, turned: turned, now: now, live: live)
        GeometryReader { g in
            DesignNode(part: root, way: .root, stretch: false, d: d)
                .padding(SiliconLayout.pad)
                .frame(width: g.size.width, height: g.size.height, alignment: .topLeading)
                .clipped()
        }
    }

    /// A colour by name, as itself (no widget to be light or dark on): a tone, white, black, ink or #rrggbb.
    static func color(_ name: String?) -> Color? {
        guard let name else { return nil }
        switch name {
        case "white": return .white
        case "black": return .black
        case "ink": return Ui.ink
        case "muted": return Color(hex: 0xEDEDED)
        case "faint": return Ui.faint
        default:
            if let h = WidgetDesign.hex(name) { return Color(hex: h) }
            return WidgetDesign.tones.contains(name) ? widgetTone(name).fill : nil
        }
    }

    /// The colour of the whole widget, when its silicon gave it one.
    static func ground(_ w: SiliconWidget?) -> Color? { color(w?.background) }

    static func dark(_ c: Color) -> Bool {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        #if os(macOS)
        guard let n = NSColor(c).usingColorSpace(.sRGB) else { return false }
        n.getRed(&r, green: &g, blue: &b, alpha: &a)
        #else
        guard UIColor(c).getRed(&r, green: &g, blue: &b, alpha: &a) else { return false }
        #endif
        return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5
    }
}

private func glyph(_ g: String, _ size: CGFloat, _ color: Color, fill: Bool = false) -> some View {
    Text(verbatim: g).font(Font(Fonts.phosphor(size, fill: fill, for: g))).foregroundColor(color).frame(width: size, height: size).accessibilityHidden(true)
}

private extension Optional where Wrapped == Double {
    var cg: CGFloat? { map { CGFloat($0) } }
}

/// One part of a design, and what is inside it.
struct DesignNode: View {
    var part: DesignPart
    var way: DesignWay
    /// The box it is in wants its children as wide (or tall) as itself.
    var stretch: Bool
    var d: DesignDraw

    var body: some View {
        switch part {
        case .box(let b): box(b)
        case .grid(let columns, let gap, let kids): grid(columns, CGFloat(gap), kids)
        case .pages(let id, let dots, let every, let kids): pages(id, dots, every, kids)
        case .text(let w): text(w)
        case .countdown(let to, let w, let done): countdown(to, w, done)
        case .icon(let name, let size, let color):
            if let g = Ph.named(name) { glyph(g, CGFloat(size), d.fill(color, d.ink)).widgetAccentable(color != nil) }
        case .image(let url, let width, let height, let radius, let cover, let grow): picture(url, width, height, CGFloat(radius), cover, grow)
        case .progress(let value, let ring, let color, let size, let label, let grow):
            if ring { self.ring(value, d.fill(color, d.look.fill(d.tone)), CGFloat(size ?? 48), label, grow) } else { bar(value, d.fill(color, d.look.fill(d.tone)), CGFloat(min(32, max(2, size ?? 6))), grow) }
        case .chart(let bars, let values, let color, let height, let labels, let max, let grow):
            chart(bars, values, d.fill(color, d.look.fill(d.tone)), height, labels, max, grow)
        case .check(let id, let text, let detail, let checked, let color): check(id, text, detail, checked, color)
        case .button(let id, let label, let icon, let color, let style, let grow): button(id, label, icon, color, style, grow)
        case .spacer(let size):
            if let size {
                Color.clear.frame(width: way == .across ? CGFloat(size) : 0, height: way == .across ? 0 : CGFloat(size))
            } else {
                Spacer(minLength: 0)
            }
        case .divider(let color):
            if way == .across {
                Rectangle().fill(color.map { d.fill($0, d.line) } ?? d.line).frame(width: 1).frame(maxHeight: .infinity)
            } else {
                Rectangle().fill(color.map { d.fill($0, d.line) } ?? d.line).frame(height: 1).frame(maxWidth: .infinity)
            }
        }
    }

    private func kid(_ p: DesignPart, _ way: DesignWay, _ stretch: Bool) -> DesignNode { DesignNode(part: p, way: way, stretch: stretch, d: d) }

    // ---------- boxes ----------

    @ViewBuilder
    private func inside(_ b: DesignPart.Box) -> some View {
        let wants = b.align == "stretch"
        let kids = Array(b.children.enumerated())
        let gap = CGFloat(b.gap)
        switch b.kind {
        case "row":
            // A row with a line in it, or one that wants its children as tall as itself, is as tall as its tallest.
            let level = (wants || b.children.contains { if case .divider = $0 { return true } else { return false } }) && b.height == nil && !tall(b)
            HStack(alignment: b.align == "center" ? .center : b.align == "end" ? .bottom : .top, spacing: b.spread ? 0 : gap) {
                ForEach(kids, id: \.offset) { i, p in
                    if b.spread, i > 0 { Spacer(minLength: gap) }
                    kid(p, .across, wants)
                }
            }
            .fixedSize(horizontal: false, vertical: level)
        case "stack":
            ZStack(alignment: b.align == "center" ? .center : b.align == "end" ? .bottomTrailing : .topLeading) {
                ForEach(kids, id: \.offset) { _, p in kid(p, .over, wants) }
            }
        default:
            VStack(alignment: b.align == "center" ? .center : b.align == "end" ? .trailing : .leading, spacing: b.spread ? 0 : gap) {
                ForEach(kids, id: \.offset) { i, p in
                    if b.spread, i > 0 { Spacer(minLength: gap) }
                    kid(p, .down, wants)
                }
            }
        }
    }

    private func wide(_ b: DesignPart.Box) -> Bool { b.width == nil && (way == .root || way == .down || b.grow) }
    private func tall(_ b: DesignPart.Box) -> Bool { b.height == nil && (way == .root || (way == .across && stretch) || (way != .across && b.grow)) }

    @ViewBuilder
    private func box(_ b: DesignPart.Box) -> some View {
        let at: Alignment = b.kind == "row" ? Alignment(horizontal: .leading, vertical: b.align == "center" ? .center : b.align == "end" ? .bottom : .top)
            : b.kind == "stack" ? (b.align == "center" ? .center : b.align == "end" ? .bottomTrailing : .topLeading)
            : Alignment(horizontal: b.align == "center" ? .center : b.align == "end" ? .trailing : .leading, vertical: .top)
        let shape = Squircle(CGFloat(b.radius))
        let made = inside(b)
            .padding(CGFloat(b.pad))
            .frame(width: b.width.cg, height: b.height.cg, alignment: at)
            // One that grows may get less room than what is in it needs: that is cut off, and what sits beside it keeps its own.
            .frame(minWidth: b.grow && way == .across && b.width == nil ? 0 : nil, maxWidth: wide(b) ? .infinity : nil,
                   minHeight: b.grow && way == .down && b.height == nil ? 0 : nil, maxHeight: tall(b) ? .infinity : nil, alignment: at)
            .background { if let bg = b.bg { shape.fill(bg == "muted" ? d.track : d.fill(bg, d.track)) } }
            .clipShape(shape)
        if let tap = b.tap, d.live {
            Button(intent: WidgetTapIntent(key: d.key, button: tap)) { made.contentShape(Rectangle()) }.buttonStyle(.plain)
        } else if let link = b.link, d.live, let url = URL(string: "beetle://web?u=\(link.enc)") {
            Link(destination: url) { made.contentShape(Rectangle()) }
        } else {
            made
        }
    }

    private func grid(_ columns: Int, _ gap: CGFloat, _ kids: [DesignPart]) -> some View {
        let rows = stride(from: 0, to: kids.count, by: columns).map { Array(kids[$0..<min($0 + columns, kids.count)]) }
        return VStack(alignment: .leading, spacing: gap) {
            ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                HStack(alignment: .top, spacing: gap) {
                    ForEach(0..<columns, id: \.self) { k in
                        Group { if k < row.count { kid(row[k], .down, true) } else { Color.clear.frame(height: 0) } }
                            .frame(maxWidth: .infinity, alignment: .topLeading)
                    }
                }
            }
        }
        .frame(maxWidth: way == .across ? nil : .infinity, alignment: .topLeading)
    }

    // ---------- a carousel ----------

    @ViewBuilder
    private func turn<L: View>(_ id: String, _ by: Int, @ViewBuilder _ label: () -> L) -> some View {
        if d.live {
            Button(intent: WidgetPageIntent(key: d.key, pages: id, by: by)) { label().contentShape(Rectangle()) }.buttonStyle(.plain)
        } else {
            label()
        }
    }

    /// The page it is on and, under it, the dots, with a way back and on at their ends; with no
    /// dots, a tap at either edge turns it.
    @ViewBuilder
    private func pages(_ id: String, _ dots: Bool, _ every: Int?, _ kids: [DesignPart]) -> some View {
        let at = WidgetDesign.page(count: kids.count, turned: d.turned["\(d.key)/\(id)"] ?? 0, every: every, now: d.now)
        // The page gets the room that is left, be it less than what is on it.
        let page = kid(kids[at], .root, false)
            .frame(maxWidth: .infinity, minHeight: 0, maxHeight: .infinity, alignment: .topLeading)
            .id(at)
            .transition(.push(from: .trailing))
        if dots {
            VStack(spacing: 0) {
                page.clipped()
                HStack(spacing: 0) {
                    turn(id, -1) { glyph(Ph.caretLeft, 11, d.faint).frame(width: 34, height: 20, alignment: .leading) }
                        .accessibilityLabel("Back")
                    turn(id, 1) {
                        HStack(spacing: 4) {
                            ForEach(0..<kids.count, id: \.self) { i in Circle().fill(i == at ? d.ink : d.track).frame(width: 5, height: 5) }
                        }
                        .frame(maxWidth: .infinity, minHeight: 20)
                    }
                    .accessibilityLabel("Page \(at + 1) of \(kids.count)")
                    turn(id, 1) { glyph(Ph.caretRight, 11, d.faint).frame(width: 34, height: 20, alignment: .trailing) }
                        .accessibilityLabel("Next")
                }
                .frame(height: 20)
            }
        } else {
            page.clipped().overlay {
                HStack(spacing: 0) {
                    turn(id, -1) { Color.clear.frame(width: 22).frame(maxHeight: .infinity) }.accessibilityLabel("Back")
                    Spacer(minLength: 0)
                    turn(id, 1) { Color.clear.frame(width: 22).frame(maxHeight: .infinity) }.accessibilityLabel("Next")
                }
            }
        }
    }

    // ---------- words ----------

    private func font(_ w: DesignPart.Words) -> Font {
        let size = CGFloat(w.size)
        if w.mono { return .system(size: size, weight: w.weight == "bold" ? .bold : w.weight == "medium" ? .medium : .regular, design: .monospaced) }
        return Font(Fonts.allo(size, w.weight == "bold" ? 680 : w.weight == "medium" ? 560 : 430))
    }

    private func across(_ a: String?) -> (TextAlignment, Alignment) { a == "center" ? (.center, .center) : a == "end" ? (.trailing, .trailing) : (.leading, .leading) }

    private func text(_ w: DesignPart.Words) -> some View {
        let (lines, frame) = across(w.align)
        let fills = way != .across && (w.align == "center" || w.align == "end" || stretch)
        return Text(verbatim: w.text).font(font(w)).foregroundColor(d.words(w.color)).tracking(w.mono ? 0 : -0.01 * CGFloat(w.size))
            .strikethrough(w.strike)
            .lineLimit(w.lines).multilineTextAlignment(lines)
            .frame(maxWidth: fills ? .infinity : nil, alignment: frame)
            .widgetAccentable(w.color != nil && w.color != "ink" && w.color != "muted" && w.color != "faint")
    }

    @ViewBuilder
    private func countdown(_ to: Date, _ w: DesignPart.Words, _ done: String?) -> some View {
        let (lines, frame) = across(w.align)
        let fills = way != .across && (w.align == "center" || w.align == "end")
        let size = CGFloat(w.size)
        Group {
            switch WidgetCountdown.of(to, now: d.now) {
            case .words(let s, _): Text(verbatim: s).font(font(w)).tracking(-0.01 * size).lineLimit(1)
            case .ticking(let target):
                // The system's own ticking clock (a widget can't redraw every second). It takes all the
                // room it is given, so it gets only what its digits need.
                Text(timerInterval: min(d.now, target)...target, countsDown: true)
                    .font(font(w)).monospacedDigit().tracking(-0.01 * size).lineLimit(1).minimumScaleFactor(0.6)
                    .multilineTextAlignment(lines)
                    .frame(width: size * (target.timeIntervalSince(d.now) >= 3600 ? 4.4 : 3.1), alignment: frame)
            case .done: Text(verbatim: done ?? "Now").font(font(w)).tracking(-0.01 * size).lineLimit(1)
            }
        }
        .foregroundColor(d.words(w.color))
        .frame(maxWidth: fills ? .infinity : nil, alignment: frame)
    }

    // ---------- pictures ----------

    @ViewBuilder
    private func picture(_ url: String, _ width: Double?, _ height: Double?, _ radius: CGFloat, _ cover: Bool, _ grow: Bool) -> some View {
        let art = d.pictures[url]
        // Beside other things, with no width said: as wide as its height makes it.
        let shaped: CGFloat? = width == nil && way == .across && !grow
            ? min(400, max(8, CGFloat(height ?? 64) * (art.map { $0.size.width / max(1, $0.size.height) } ?? 1))) : nil
        let h: CGFloat? = height.cg ?? (way == .across && !stretch ? 64 : way == .down && !grow ? 96 : nil)
        Color.clear
            .frame(width: width.cg ?? shaped, height: h)
            .frame(maxWidth: width == nil && shaped == nil ? .infinity : nil, maxHeight: h == nil ? .infinity : nil)
            .overlay {
                if let art {
                    Image(native: art).resizable().widgetDesaturated().aspectRatio(contentMode: cover ? .fill : .fit)
                } else {
                    // Until it has come (or if it never does): the room it will take, quietly.
                    d.track
                }
            }
            .clipShape(Squircle(radius))
            .accessibilityHidden(true)
    }

    // ---------- meters ----------

    private func ring(_ value: Double, _ color: Color, _ size: CGFloat, _ label: String?, _ grow: Bool) -> some View {
        let thick = max(3, size * 0.11)
        return ZStack {
            Circle().stroke(d.track, lineWidth: thick)
            Circle().trim(from: 0, to: max(0.001, value)).stroke(color, style: StrokeStyle(lineWidth: thick, lineCap: .round)).rotationEffect(.degrees(-90)).widgetAccentable()
            if let label { Text(verbatim: label).font(Font(Fonts.allo(max(8, size * 0.26), 650))).foregroundColor(d.ink).lineLimit(1).minimumScaleFactor(0.6).padding(.horizontal, thick + 2) }
        }
        .padding(thick / 2)
        .frame(width: size, height: size)
        .frame(maxWidth: grow && way == .across ? .infinity : nil, maxHeight: grow && way == .down ? .infinity : nil)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label ?? "\(Int((value * 100).rounded())) percent")
    }

    private func bar(_ value: Double, _ color: Color, _ thick: CGFloat, _ grow: Bool) -> some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(d.track)
                if value > 0 { Capsule().fill(color).frame(width: max(thick, g.size.width * value)).widgetAccentable() }
            }
        }
        .frame(width: way == .across && !grow ? 80 : nil, height: thick)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(Int((value * 100).rounded())) percent")
    }

    private func chart(_ bars: Bool, _ values: [Double], _ color: Color, _ height: Double?, _ labels: [String], _ max: Double?, _ grow: Bool) -> some View {
        // Growing down a column, or alone in the widget, it takes the room that is left.
        let free = height == nil && (way == .root || way == .over || (way == .down && grow))
        let named = bars && labels.contains { !$0.isBlank }
        return VStack(spacing: 3) {
            DesignChart(bars: bars, values: values, top: max, color: color).widgetAccentable()
            if named {
                HStack(spacing: 0) {
                    ForEach(0..<values.count, id: \.self) { i in
                        Text(verbatim: i < labels.count ? labels[i] : "").font(Font(Fonts.allo(9, 450))).foregroundColor(d.muted).lineLimit(1).frame(maxWidth: .infinity)
                    }
                }
            }
        }
        .frame(width: way == .across && !grow ? 120 : nil, height: free ? nil : CGFloat(height ?? 56))
        .frame(minHeight: free ? 20 : nil, maxHeight: free ? .infinity : nil)
        .accessibilityHidden(true)
    }

    // ---------- what a tap tells the silicon ----------

    @ViewBuilder
    private func check(_ id: String, _ text: String, _ detail: String?, _ checked: Bool, _ color: String?) -> some View {
        let row = HStack(spacing: 8) {
            glyph(checked ? Ph.checkSquare : Ph.square, 17, checked ? d.look.fill(d.tone) : d.faint, fill: checked).widgetAccentable(checked)
            Text(verbatim: text).font(Font(Fonts.allo(13.5, 450))).foregroundColor(checked ? d.faint : d.words(color)).tracking(-0.135)
                .strikethrough(checked, color: d.faint).lineLimit(1)
            if way != .across { Spacer(minLength: 4) }
            if let detail { Text(verbatim: detail).font(Font(Fonts.allo(12.5, 420))).foregroundColor(d.muted).lineLimit(1).layoutPriority(-1) }
        }
        .frame(height: SiliconLayout.row)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(checked ? .isSelected : [])
        if d.live {
            // A button, not a Toggle: a Toggle keeps a flip of its own across the redraw that follows the tap.
            Button(intent: WidgetTickIntent(key: d.key, row: id, checked: !checked)) { row }.buttonStyle(.plain).accessibilityAddTraits(.isToggle)
        } else {
            row
        }
    }

    @ViewBuilder
    private func button(_ id: String, _ label: String?, _ icon: String?, _ color: String?, _ style: String, _ grow: Bool) -> some View {
        let sent = d.tapped.contains("\(d.key)/\(id)")
        let (ground, ink) = d.button(color, style)
        let g = sent ? Ph.check : Ph.named(icon)
        let words = sent && label != nil ? WidgetPressed.words : label
        let fills = grow || (way != .across && stretch)
        let face = HStack(spacing: 5) {
            if let g { glyph(g, words == nil ? 16 : 14, ink) }
            if let words { Text(verbatim: words).font(Font(Fonts.allo(12.5, 600))).foregroundColor(ink).tracking(-0.125).lineLimit(1) }
        }
        .padding(.horizontal, words == nil ? 0 : 10)
        .frame(minWidth: 34, maxWidth: fills ? .infinity : nil)
        .frame(height: 32)
        .background { if let ground { Squircle(9).fill(ground) } }
        .contentShape(Rectangle())
        // No content transition: with one anywhere in a widget the home screen (iOS 27) goes on
        // showing other words as they were (a tick box's mark, the page before) until it is touched.
        .accessibilityLabel(label ?? icon ?? "Button")
        if d.live {
            Button(intent: WidgetTapIntent(key: d.key, button: id)) { face }.buttonStyle(.plain).invalidatableContent()
        } else {
            face
        }
    }
}

/// Bars or a line through `values`, as tall and wide as the room it gets.
struct DesignChart: View {
    var bars: Bool
    var values: [Double]
    var top: Double?
    var color: Color

    var body: some View {
        GeometryReader { g in
            let hi = max(top ?? values.max() ?? 1, values.max() ?? 1)
            let lo = min(0, values.min() ?? 0)
            let span = hi - lo > 0 ? hi - lo : 1
            let w = g.size.width, h = g.size.height
            if bars {
                let gap = min(4, w / CGFloat(values.count) * 0.25)
                let each = max(1, (w - gap * CGFloat(values.count - 1)) / CGFloat(values.count))
                HStack(alignment: .bottom, spacing: gap) {
                    ForEach(0..<values.count, id: \.self) { i in
                        Squircle(min(3, each / 3)).fill(color).frame(width: each, height: max(2, h * CGFloat((values[i] - lo) / span)))
                    }
                }
                .frame(width: w, height: h, alignment: .bottomLeading)
            } else {
                let step = w / CGFloat(max(1, values.count - 1))
                let points = values.enumerated().map { CGPoint(x: CGFloat($0.offset) * step, y: 1 + (h - 2) * (1 - CGFloat(($0.element - lo) / span))) }
                ZStack {
                    Path { p in
                        p.move(to: CGPoint(x: 0, y: h))
                        points.forEach { p.addLine(to: $0) }
                        p.addLine(to: CGPoint(x: w, y: h))
                        p.closeSubpath()
                    }
                    .fill(color.opacity(0.12))
                    Path { p in p.addLines(points) }.stroke(color, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                }
            }
        }
    }
}
#endif
