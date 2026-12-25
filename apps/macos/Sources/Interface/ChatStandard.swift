import SwiftUI
import Observation

// What a silicon added to a chat (docs/standard-interface.md), drawn with Beetle's own controls:
// its colours, its buttons, and its panels as a dialog, a column beside the messages or a strip on top.

/// The colours a silicon gave the chat; nil is Beetle's own.
struct ChatTheme: Equatable {
    var accent: Color?
    var bg: Color?
    var bubble: Color?
    var reply: Color?

    init() {}
    init(_ names: [String: String]) {
        accent = Self.fill(names["accent"]); bg = Self.fill(names["bg"]); bubble = Self.fill(names["bubble"]); reply = Self.fill(names["reply"])
    }

    static func fill(_ name: String?) -> Color? { name == "muted" ? Ui.muted : name == "gray" ? Color(hex: 0x737373) : WidgetDesignView.color(name) }
    /// A colour as words are written in it.
    static func words(_ name: String?) -> Color? {
        switch name {
        case nil: return nil
        case "muted": return Ui.secondary
        case "gray": return Ui.soft
        case let n?: return WidgetDesign.tones.contains(n) ? Ui.tone(named: n).ink : WidgetDesignView.color(n)
        }
    }
    /// White or ink, whichever reads better on it.
    static func on(_ c: Color) -> Color { ChatContrast.light(c) ? Ui.ink : .white }
    var tint: Color { accent ?? Ui.accent }
}

enum ChatContrast {
    /// Whether ink reads better than white on this ground (their contrast, as WCAG counts it).
    static func light(_ c: Color) -> Bool {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        guard let n = NSColor(c).usingColorSpace(.sRGB) else { return true }
        n.getRed(&r, green: &g, blue: &b, alpha: &a)
        func lin(_ v: CGFloat) -> CGFloat { v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
        let l = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
        return (l + 0.05) / (0.0109 + 0.05) > 1.05 / (l + 0.05)
    }
}

private struct ChatThemeKey: EnvironmentKey { static let defaultValue = ChatTheme() }
extension EnvironmentValues {
    var chatTheme: ChatTheme { get { self[ChatThemeKey.self] } set { self[ChatThemeKey.self] = newValue } }
}

/// One chat's interface: read when the chat opens, kept by its live events, and what the carbon does
/// in it shown at once and told to Beetle.
@MainActor
@Observable
final class ChatStandard {
    private(set) var now = Standard() { didSet { if now.theme != oldValue.theme { theme = ChatTheme(now.theme) } } }
    private(set) var theme = ChatTheme()
    /// Told to its silicon a moment ago, or on its way: its button says so.
    private(set) var busy: Set<String> = []
    /// This Beetle has these at all (one from before them has none to show).
    private(set) var known = false
    private(set) var loaded = false
    private let base: String
    /// What a silicon is called here ("si:scout" → "Scout").
    @ObservationIgnored private let called: @MainActor (String) -> String?
    @ObservationIgnored private var reading = false
    @ObservationIgnored private var again = false

    init(base: String, called: @escaping @MainActor (String) -> String? = { _ in nil }) { self.base = base; self.called = called }

    func hides(_ part: String) -> Bool { now.hidden.contains(part) }

    func load() async {
        if reading { again = true; return }
        reading = true
        repeat {
            again = false
            // A Beetle from before this has none: the chat is as it always was.
            guard let j = try? await Beetle.api.get("\(base)/custom?on=desktop"), j.isObject else { break }
            known = j.object?["standard"] != nil
            var next = now
            next.read(j)
            if next != now { withAnimation(.snappy(duration: 0.25)) { now = next } }
        } while again
        loaded = true
        reading = false
    }

    func heard(_ ev: JSON) {
        switch ev.type {
        case "custom": if ev["version"].text != now.version { Task { await load() } }
        case "storage": if let k = ev.so("key") { now.put(k, ev["value"], mark: ev.d("mark") ?? .greatestFiniteMagnitude) }
        default: break
        }
    }

    /// Shows it at once and tells Beetle; put back, with a word, when Beetle would not have it.
    func tell(_ t: StandardTap, from button: String? = nil) {
        now.start(t)
        if let button { busy.insert(button) }
        Task {
            defer { if let button { busy.remove(button) } }
            do {
                let got = try await Api.settling { try await Beetle.api.post("\(self.base)/custom/tap", t.body) }
                now.finish(t.id, got)
                if let why = got.so("why") { Toast.show(why) } else if got.b("told") {
                    // Kept until it is up.
                    if got.b("later") { Toast.show("\(got.so("by").flatMap(called) ?? "Your silicon") is starting. It will hear this.") } else if button != nil { Toast.show("Sent") }
                }
            } catch {
                now.finish(t.id)
                // The part is gone: what there is now shows instead.
                if (error as? ApiError)?.status == 409 { await load() } else { Toast.show(error.saying) }
            }
        }
    }

    /// Back to Beetle's own look (a group's goes back for everyone in it).
    func reset() async {
        do {
            try await Beetle.api.delete("\(base)/custom")
            await load()
        } catch { Toast.show(error.saying) }
    }
}

// ---------- in the chat ----------

/// A silicon's buttons beside the chat's own. What doesn't fit goes under one "more".
struct StandardButtons: View {
    var list: [StandardAction]
    var fits: Int
    var size: CGFloat = 30
    var shape = Squircle(9)
    var press: (StandardAction) -> Void

    var body: some View {
        let shown = list.count <= fits ? list : Array(list.prefix(max(0, fits - 1)))
        let rest = Array(list.dropFirst(shown.count))
        ForEach(shown) { a in
            Button { press(a) } label: {
                if let g = Ph.named(a.icon) { PhIcon(g, size: 18, tint: ChatTheme.words(a.color) ?? Ui.ink).frame(width: size, height: size) } else {
                    Text(verbatim: a.label).type(Txt.label.color(ChatTheme.words(a.color) ?? Ui.ink)).lineLimit(1).padding(.horizontal, 8).frame(height: size)
                }
            }
            .buttonStyle(RoundPress(shape: shape)).help(a.label).accessibilityLabel(a.label)
        }
        if !rest.isEmpty {
            Menu { StandardMenu(list: rest, press: press) } label: { PhIcon(Ph.squaresFour, size: 18, tint: Ui.secondary).frame(width: size, height: size).aloneInMenu() }
                .menuStyle(.button).buttonStyle(RoundPress(shape: shape)).menuIndicator(.hidden).fixedSize().accessibilityLabel("More from your silicon")
        }
    }
}

struct StandardMenu: View {
    var list: [StandardAction]
    var press: (StandardAction) -> Void
    var body: some View {
        ForEach(list) { a in Button { press(a) } label: { Text(verbatim: a.label) } }
    }
}

/// The strips under the header.
struct StandardBanners: View {
    var s: ChatStandard
    var run: (StandardDoes) -> Void

    var body: some View {
        ForEach(s.now.banners) { p in
            StandardNode(p: p.layout, panel: p.id, s: s, way: .down, run: run)
                .padding(.horizontal, 14).padding(.vertical, 10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .frame(maxHeight: 200)
                .fixedSize(horizontal: false, vertical: true)
                .background(Ui.background)
                .overlay(alignment: .bottom) { Ui.border.frame(height: 1) }
                .accessibilityElement(children: .contain).accessibilityLabel(p.title)
        }
    }
}

/// A panel, as a dialog over the chat or a column beside it.
struct StandardPanelView: View {
    var id: String
    var s: ChatStandard
    /// Who made it, in a group (their name).
    var by: (String) -> String?
    var close: (() -> Void)?
    var run: (StandardDoes) -> Void

    var body: some View {
        if let p = s.now.panel(id) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 10) {
                    if let g = Ph.named(p.icon) { PhIcon(g, size: 20, tint: s.theme.tint) }
                    VStack(alignment: .leading, spacing: 1) {
                        Text(verbatim: p.title).type(Txt.title).lineLimit(1)
                        if s.now.group, let id = p.by, let name = by(id) { Text(verbatim: name).type(Txt.tiny) }
                    }
                    Spacer(minLength: 0)
                    if let close { IconBtn(Ph.x, "Close", tint: Ui.textMuted, size: 26, action: close) }
                }
                .padding(.bottom, 14)
                StandardNode(p: p.layout, panel: p.id, s: s, way: .down, run: run)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .environment(\.chatTheme, s.theme).tint(s.theme.tint)
        }
    }
}

/// The panels a silicon put beside the messages.
struct StandardSidebar: View {
    var s: ChatStandard
    var by: (String) -> String?
    var run: (StandardDoes) -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 26) {
                ForEach(s.now.panels.filter { $0.place == "sidebar" }) { p in StandardPanelView(id: p.id, s: s, by: by, run: run) }
            }
            .padding(16)
        }
        .frame(width: 280).background(Ui.canvas)
        .overlay(alignment: .leading) { Ui.borderSubtle.frame(width: 1) }
    }
}

/// What a part of a panel asks the chat to do: the app's own to do, never told to Beetle.
enum StandardDoes { case opens(String), sends(String), link(URL), closes }

// ---------- the parts ----------

enum StandardWay { case down, across, over }

struct StandardNode: View {
    var p: StandardPart
    var panel: String
    var s: ChatStandard
    var way: StandardWay
    var run: (StandardDoes) -> Void

    private var j: JSON { p.j }
    private var color: Color { ChatTheme.fill(j.so("color")) ?? s.theme.tint }

    var body: some View {
        switch p.type {
        case "col", "row", "stack": box
        case "grid": grid
        case "pages": StandardPages(p: p, panel: panel, s: s, run: run)
        case "tabs": StandardTabs(p: p, panel: panel, s: s, run: run)
        case "text": laid(words(s.now.text(p)))
        case "countdown":
            if let to = When.parse(j.so("to")) {
                TimelineView(.periodic(from: .now, by: 1)) { t in laid(words(to <= t.date ? j.so("done") ?? "Now" : Self.left(to.timeIntervalSince(t.date))).monospacedDigit()) }
            }
        case "icon": if let g = Ph.named(j.so("icon")) { PhIcon(g, size: p.num("size", 8, 96) ?? 20, tint: ChatTheme.words(j.so("color")) ?? Ui.secondary) }
        case "image": picture
        case "progress": progress
        case "chart": chart
        case "check": tick(j.s("text"), j.so("detail"), s.now.on(p)) { s.tell(s.now.set(panel, p, .bool($0))) }
        case "toggle":
            Toggle(isOn: Binding(get: { s.now.on(p) }, set: { on in s.tell(s.now.set(panel, p, .bool(on))) })) { said(j.s("text"), j.so("detail")) }
                .toggleStyle(.switch).controlSize(.small).tint(color).frame(minHeight: 32)
        case "select": select
        case "input": StandardInput(p: p, panel: panel, s: s)
        case "list": StandardList(p: p, panel: panel, s: s, color: color)
        case "button": button
        case "spacer":
            if let n = p.num("size", 0, 200) { Color.clear.frame(width: way == .across ? n : 0, height: way == .across ? 0 : n) } else { Spacer(minLength: 0) }
        case "divider": (ChatTheme.fill(j.so("color")) ?? Ui.border).frame(width: way == .across ? 1 : nil, height: way == .across ? nil : 1)
        default: EmptyView()
        }
    }

    private func kid(_ c: StandardPart, _ way: StandardWay) -> StandardNode { StandardNode(p: c, panel: panel, s: s, way: way, run: run) }

    // ---------- boxes ----------

    @ViewBuilder private var inside: some View {
        let gap = p.num("gap", 0, 64) ?? 8, spread = j.b("spread"), align = j.so("align"), kids = Array(p.children.enumerated())
        switch p.type {
        case "row":
            HStack(alignment: align == "start" ? .top : align == "end" ? .bottom : .center, spacing: spread ? 0 : gap) {
                ForEach(kids, id: \.offset) { i, c in
                    if spread, i > 0 { Spacer(minLength: gap) }
                    kid(c, .across).frame(maxWidth: c.j.b("grow") || ["input", "select", "toggle", "check", "list", "tabs"].contains(c.type) ? .infinity : nil, alignment: .leading)
                }
            }
        case "stack":
            ZStack(alignment: align == "center" ? .center : align == "end" ? .bottomTrailing : .topLeading) { ForEach(kids, id: \.offset) { _, c in kid(c, .over) } }
        default:
            VStack(alignment: align == "center" ? .center : align == "end" ? .trailing : .leading, spacing: spread ? 0 : gap) {
                ForEach(kids, id: \.offset) { i, c in
                    if spread, i > 0 { Spacer(minLength: gap) }
                    kid(c, .down)
                }
            }
        }
    }

    @ViewBuilder private var box: some View {
        let bg = ChatTheme.fill(j.so("bg")), align = j.so("align")
        let shape = Squircle(p.num("radius", 0, 64) ?? (bg == nil ? 0 : Ui.rContainer))
        let w: CGFloat? = p.num("width", 8, 800).map { CGFloat($0) }, h: CGFloat? = p.num("height", 8, 800).map { CGFloat($0) }
        let made = inside.padding(p.num("pad", 0, 64) ?? 0)
            .frame(width: w, height: h)
            .frame(maxWidth: w == nil && (way == .down || j.b("grow")) ? .infinity : nil, alignment: align == "center" && p.type != "row" ? .center : align == "end" && p.type != "row" ? .trailing : .leading)
            .environment(\.standardInk, bg.map(ChatTheme.on) ?? nil)
            .background { if let bg { shape.fill(bg) } }
            .clipShape(shape)
        if let tap = j.so("tap") {
            Button { s.tell(s.now.tapped(panel, tap), from: "\(panel)/\(tap)") } label: { made.contentShape(Rectangle()) }.buttonStyle(StandardPress())
        } else if let u = link {
            Button { run(.link(u)) } label: { made.contentShape(Rectangle()) }.buttonStyle(StandardPress()).accessibilityAddTraits(.isLink)
        } else { made }
    }

    private var link: URL? { j.so("link").flatMap { $0.hasPrefix("https://") ? URL(string: $0) : nil } }

    private var grid: some View {
        let gap = p.num("gap", 0, 64) ?? 8, n = Int(p.num("columns", 1, 8) ?? 2)
        return LazyVGrid(columns: Array(repeating: GridItem(.flexible(minimum: 0), spacing: gap, alignment: .topLeading), count: n), alignment: .leading, spacing: gap) {
            ForEach(Array(p.children.enumerated()), id: \.offset) { _, c in kid(c, .down) }
        }
    }

    // ---------- to look at ----------

    @Environment(\.standardInk) private var ink

    private func words(_ t: String) -> Text { standardWords(t, j, ink: ink) }

    /// Words over the width they have, to the side asked for, in as many lines.
    private func laid(_ t: Text) -> some View {
        let align = j.so("align"), wide = align == "center" || align == "end"
        return t.multilineTextAlignment(align == "center" ? .center : align == "end" ? .trailing : .leading)
            .lineLimit(p.num("lines", 1, 40).map { Int($0) })
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: wide && (way == .down || j.b("grow")) ? .infinity : nil, alignment: align == "center" ? .center : align == "end" ? .trailing : .leading)
    }

    private static func left(_ s: TimeInterval) -> String {
        let s = Int(s.rounded()), d = s / 86400, h = s % 86400 / 3600, m = s % 3600 / 60
        return d > 0 ? "\(d)d \(h)h" : h > 0 ? "\(h)h \(m)m" : m > 0 ? String(format: "%d:%02d", m, s % 60) : "\(s)s"
    }

    @ViewBuilder private var picture: some View {
        if let u = j.so("url"), u.hasPrefix("https://") {
            let w: CGFloat? = p.num("width", 8, 800).map { CGFloat($0) }, h: CGFloat? = p.num("height", 8, 800).map { CGFloat($0) }
            RemoteImage(u, pixels: 900, fit: j.so("fit") == "contain") { Ui.muted }
                .frame(width: w, height: h ?? (w == nil ? 160 : w)).frame(maxWidth: w == nil ? .infinity : nil)
                .clipShape(Squircle(p.num("radius", 0, 200) ?? 0))
                .accessibilityHidden(true)
        }
    }

    @ViewBuilder private var progress: some View {
        let v = s.now.number(p), percent = Int((v * 100).rounded())
        if j.so("style") == "ring" {
            let size = p.num("size", 16, 240) ?? 56, thick = max(3, size / 10)
            ZStack {
                Circle().stroke(Ui.track, lineWidth: thick)
                Circle().trim(from: 0, to: v).stroke(color, style: StrokeStyle(lineWidth: thick, lineCap: .round)).rotationEffect(.degrees(-90)).opacity(v > 0 ? 1 : 0)
                Text(verbatim: j.so("label") ?? "\(percent)%").type(Txt.small.color(ink ?? Ui.ink).size(max(9, size * 0.24)).weight(600)).lineLimit(1).minimumScaleFactor(0.6).padding(thick + 2)
            }
            .padding(thick / 2).frame(width: size, height: size)
            .animation(.snappy, value: v)
            .accessibilityElement(children: .ignore).accessibilityLabel(j.so("label") ?? "Progress").accessibilityValue("\(percent) percent")
        } else {
            VStack(alignment: .leading, spacing: 6) {
                if let l = j.so("label") {
                    HStack { Text(verbatim: l).type(Txt.small.color(ink ?? Ui.ink)); Spacer(minLength: 8); Text("\(percent)%").type(Txt.small.color(ink ?? Ui.textMuted)).monospacedDigit() }
                }
                GeometryReader { g in
                    ZStack(alignment: .leading) { Capsule().fill(Ui.track); Capsule().fill(color).frame(width: g.size.width * v) }
                }
                .frame(height: min(32, max(4, p.num("size", 2, 32) ?? 8)))
            }
            .frame(width: way == .across && !j.b("grow") ? 120 : nil).frame(maxWidth: way == .across && !j.b("grow") ? nil : .infinity)
            .animation(.snappy, value: v)
            .accessibilityElement(children: .ignore).accessibilityLabel(j.so("label") ?? "Progress").accessibilityValue("\(percent) percent")
        }
    }

    @ViewBuilder private var chart: some View {
        let v = s.now.numbers(p), labels = j.strings("labels")
        if !v.isEmpty {
            VStack(spacing: 4) {
                DesignChart(bars: j.so("kind") != "line" || v.count < 2, values: v, top: j.d("max"), color: color).frame(height: p.num("height", 24, 400) ?? 96)
                if labels.contains(where: { !$0.isBlank }) {
                    HStack(spacing: 0) { ForEach(0..<v.count, id: \.self) { i in Text(verbatim: i < labels.count ? labels[i] : "").type(Txt.tiny).lineLimit(1).frame(maxWidth: .infinity) } }
                }
            }
            .frame(width: way == .across && !j.b("grow") ? 140 : nil).frame(maxWidth: way == .across && !j.b("grow") ? nil : .infinity)
            .accessibilityElement(children: .ignore).accessibilityLabel("Chart")
            .accessibilityValue(v.enumerated().map { i, n in "\(i < labels.count ? labels[i] + " " : "")\(JSON.number(n).string ?? "")" }.joined(separator: ", "))
        }
    }

    // ---------- to use ----------

    private func said(_ text: String, _ detail: String?) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(verbatim: text).type(Txt.body.color(ink ?? Ui.ink))
            if let detail { Text(verbatim: detail).type(Txt.small.color(ink?.opacity(0.75) ?? Ui.textMuted)) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func tick(_ text: String, _ detail: String?, _ on: Bool, _ set: @escaping (Bool) -> Void) -> some View {
        Button { set(!on) } label: {
            HStack(spacing: 10) {
                PhIcon(on ? Ph.checkSquare : Ph.square, size: 19, tint: on ? color : Ui.borderStrong, fill: on)
                said(text, detail).opacity(on ? 0.55 : 1)
            }
            .frame(minHeight: 30).contentShape(Rectangle())
        }
        .buttonStyle(PlainPress()).accessibilityAddTraits(on ? [.isToggle, .isSelected] : .isToggle)
    }

    @ViewBuilder private var select: some View {
        let options = j["options"].array.map { ($0.s("value"), $0.so("label") ?? $0.s("value"), $0.so("icon")) }
        let picked = s.now.picked(p)
        // A few short choices side by side; more, or longer ones, as a menu.
        VStack(alignment: .leading, spacing: 6) {
            if let l = j.so("label") { Text(verbatim: l).type(Txt.small.color(ink ?? Ui.textMuted)) }
            if options.count <= 4, options.reduce(0, { $0 + $1.1.count }) <= 28, options.allSatisfy({ $0.2 == nil }) {
                Segments(options.map { ($0.0, $0.1) }, Binding(get: { picked ?? "" }, set: { v in s.tell(s.now.set(panel, p, .string(v))) }))
            } else {
                Menu {
                    ForEach(options, id: \.0) { v, label, _ in
                        Toggle(label, isOn: Binding(get: { v == picked }, set: { _ in s.tell(s.now.set(panel, p, .string(v))) }))
                    }
                } label: {
                    PickLabel(text: options.first { $0.0 == picked }?.1 ?? "Choose", muted: picked == nil)
                }
                .plainMenu()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var button: some View {
        let id = j.s("id"), at = "\(panel)/\(id)", style = j.so("style") ?? "soft"
        let named = j.so("color") ?? "", tone = WidgetDesign.tones.contains(named) && named != "gray" ? Ui.tone(named: named) : nil
        let ground: Color? = style == "fill" ? color : style == "plain" ? nil : tone?.tint ?? (named.isEmpty && s.theme.accent == nil ? Ui.muted : color.opacity(0.13))
        let fg = style == "fill" ? ChatTheme.on(color) : ChatTheme.words(j.so("color")) ?? (style == "plain" ? s.theme.tint : ink ?? Ui.ink)
        return Button {
            guard !s.busy.contains(at) else { return }
            if j.b("tells") { s.tell(s.now.tapped(panel, id), from: at) }
            if let to = j.so("opens") { run(.opens(to)) } else if let w = j.so("sends") { run(.sends(w)) } else if let u = link { run(.link(u)) }
            if j.b("closes"), j.so("opens") == nil { run(.closes) }
        } label: {
            HStack(spacing: 7) {
                if s.busy.contains(at) { Dots(color: fg, dot: 4) } else {
                    if let g = Ph.named(j.so("icon")) { PhIcon(g, size: 16, tint: fg) }
                    if let l = j.so("label") { Text(verbatim: l).type(Txt.label.color(fg)).lineLimit(1).minimumScaleFactor(0.8) }
                }
            }
            .padding(.horizontal, 12).frame(minWidth: 32, maxWidth: j.b("grow") ? .infinity : nil, minHeight: 32)
            .background { if let ground { Shapes.control.fill(ground) } }
            .contentShape(Shapes.control)
        }
        .buttonStyle(StandardPress()).accessibilityLabel(j.so("label") ?? id)
    }
}

private struct StandardPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { configuration.label.opacity(configuration.isPressed ? 0.6 : 1) }
}

private struct StandardInkKey: EnvironmentKey { static let defaultValue: Color? = nil }
private extension EnvironmentValues {
    /// Words on a coloured box, white or ink; nil on none.
    var standardInk: Color? { get { self[StandardInkKey.self] } set { self[StandardInkKey.self] = newValue ?? self[StandardInkKey.self] } }
}

/// A line of a panel's own words, as its silicon dressed them.
private func standardWords(_ t: String, _ j: JSON, ink: Color?) -> Text {
    let size = CGFloat(min(72, max(9, j.d("size") ?? 14)))
    let weight: CGFloat = j.so("weight") == "bold" ? 650 : j.so("weight") == "medium" ? 520 : 400
    let font: Font = j.b("mono") ? .system(size: size, weight: j.so("weight") == "bold" ? .bold : .regular, design: .monospaced) : TypeStyle(size: size, line: size * 1.35, weight: weight).font
    return Text(verbatim: t).font(font).foregroundColor(ChatTheme.words(j.so("color")) ?? ink ?? Ui.ink).strikethrough(j.b("strike"))
}

/// One child at a time, by its name along the top. Which one is each person's own.
private struct StandardTabs: View {
    var p: StandardPart
    var panel: String
    var s: ChatStandard
    var run: (StandardDoes) -> Void
    @State private var at = 0

    var body: some View {
        let labels = p.j.strings("labels")
        VStack(alignment: .leading, spacing: 12) {
            Segments(labels.prefix(p.children.count).enumerated().map { ($0.offset, $0.element) }, $at)
            if p.children.indices.contains(at) { StandardNode(p: p.children[at], panel: panel, s: s, way: .down, run: run).id(at) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Children side by side, turned with a swipe.
private struct StandardPages: View {
    var p: StandardPart
    var panel: String
    var s: ChatStandard
    var run: (StandardDoes) -> Void
    @State private var at: Int? = 0

    var body: some View {
        VStack(spacing: 8) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: 0) {
                    ForEach(Array(p.children.enumerated()), id: \.offset) { i, c in
                        StandardNode(p: c, panel: panel, s: s, way: .down, run: run).containerRelativeFrame(.horizontal).id(i)
                    }
                }
                .scrollTargetLayout()
            }
            .scrollTargetBehavior(.paging).scrollPosition(id: $at)
            if p.j["dots"].boolOrNil != false, p.children.count > 1 {
                HStack(spacing: 5) { ForEach(0..<p.children.count, id: \.self) { i in Circle().fill(i == at ? s.theme.tint : Ui.track).frame(width: 6, height: 6) } }.accessibilityHidden(true)
            }
        }
        .task(id: at) {
            // Moves on by itself, for as long as nobody turns it.
            guard let every = p.num("every", 1, 1440), p.children.count > 1 else { return }
            try? await Task.sleep(for: .seconds(every * 60))
            if !Task.isCancelled { withAnimation { at = ((at ?? 0) + 1) % p.children.count } }
        }
    }
}

/// A field. With a key it keeps what is typed, when the field is left or Return is pressed; with a
/// button, that hands the words to the silicon and empties the field.
private struct StandardInput: View {
    var p: StandardPart
    var panel: String
    var s: ChatStandard
    @State private var text = ""
    @State private var date = Date()
    @FocusState private var focused: Bool

    private var kind: String { p.j.so("kind") ?? "text" }
    private var kept: String { p.key == nil ? "" : s.now.words(p) }
    private var dated: Bool { kind == "date" || kind == "time" }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let l = p.j.so("label"), !dated { Text(verbatim: l).type(Txt.small) }
            HStack(alignment: .bottom, spacing: 8) {
                if dated {
                    HStack(spacing: 10) {
                        Text(verbatim: p.j.so("label") ?? p.j.so("placeholder") ?? "").type(Txt.body)
                        Spacer(minLength: 0)
                        if text.isBlank { Btn("Set", look: .secondary) { text = Self.words(date, kind); keep() } } else {
                            DatePicker("", selection: Binding(get: { Self.date(text, kind) ?? date }, set: { text = Self.words($0, kind); keep() }), displayedComponents: kind == "date" ? .date : .hourAndMinute).labelsHidden()
                            IconBtn(Ph.x, "Clear", tint: Ui.textMuted, size: 26) { text = ""; keep() }
                        }
                    }
                    .frame(minHeight: 32)
                } else {
                    let lines = Int(p.num("lines", 1, 8) ?? 1)
                    TextField(p.j.so("placeholder") ?? "", text: $text, axis: lines > 1 ? .vertical : .horizontal)
                        .font(Txt.body.font).foregroundStyle(Ui.ink).lineLimit(lines...max(lines, 8))
                        .textFieldStyle(.plain)
                        .focused($focused).onSubmit { p.j.so("button") == nil ? keep() : hand() }
                        .padding(.horizontal, 10).padding(.vertical, 6).frame(minHeight: 32).background(Ui.muted, in: Shapes.control)
                }
                if let b = p.j.so("button") {
                    Btn(b, look: .accent, busy: s.busy.contains("\(panel)/\(p.id)"), accent: s.theme.accent.map { ($0, ChatTheme.on($0)) }) { hand() }.disabled(text.isBlank)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onAppear { text = kept }
        // Changed by the silicon, or by someone else in the group, while nobody types here.
        .onChange(of: kept) { _, now in if !focused, p.key != nil { text = now } }
        .onChange(of: focused) { _, on in if !on { keep() } }
        .onDisappear { if focused { keep() } }
    }

    private func keep() {
        guard p.key != nil, text != kept else { return }
        s.tell(s.now.set(panel, p, .string(String(text.prefix(2000)))))
    }

    private func hand() {
        let said = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !said.isEmpty else { return }
        text = ""
        s.tell(s.now.set(panel, p, .string(String(said.prefix(2000))), submit: true), from: "\(panel)/\(p.id)")
    }

    private static func words(_ d: Date, _ kind: String) -> String {
        let c = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day, .hour, .minute], from: d)
        return kind == "date" ? String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0) : String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0)
    }
    private static func date(_ s: String, _ kind: String) -> Date? {
        let n = s.split(whereSeparator: { $0 == "-" || $0 == ":" }).compactMap { Int($0) }
        var c = DateComponents()
        if kind == "date" { guard n.count >= 3 else { return nil }; c.year = n[0]; c.month = n[1]; c.day = n[2] } else { guard n.count >= 2 else { return nil }; c.hour = n[0]; c.minute = n[1]; c.year = 2026; c.month = 1; c.day = 1 }
        return Calendar(identifier: .gregorian).date(from: c)
    }
}

/// A list people share: ticked, added to and taken from, everyone's changes at once.
private struct StandardList: View {
    var p: StandardPart
    var panel: String
    var s: ChatStandard
    var color: Color
    @State private var text = ""
    @FocusState private var writing: Bool

    var body: some View {
        let rows = s.now.rows(p), ticks = p.j.b("check"), takes = p.j.b("remove")
        VStack(alignment: .leading, spacing: 0) {
            if rows.isEmpty, let e = p.j.so("empty") { Text(verbatim: e).type(Txt.small).padding(.vertical, 10) }
            ForEach(rows) { r in
                StandardRowView(row: r, ticks: ticks, takes: takes, color: color,
                                tick: { s.tell(s.now.check(panel, p, r.id, !r.checked)) }, remove: { withAnimation(.snappy(duration: 0.22)) { s.tell(s.now.remove(panel, p, r.id)) } })
                    .transition(.opacity)
                Ui.borderSubtle.frame(height: 1)
            }
            if let add = p.j.so("add") {
                HStack(spacing: 10) {
                    PhIcon(Ph.plus, size: 17, tint: color)
                    TextField(add, text: $text).textFieldStyle(.plain).font(Txt.body.font).foregroundStyle(Ui.ink).focused($writing).onSubmit(enter)
                    if !text.isBlank { Button("Add", action: enter).buttonStyle(PlainPress()).font(Txt.label.font).foregroundStyle(color) }
                }
                .frame(minHeight: 34)
            }
        }
        .animation(.snappy(duration: 0.22), value: rows.map(\.id))
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func enter() {
        let said = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !said.isEmpty else { return }
        text = ""
        s.tell(s.now.add(panel, p, String(said.prefix(300)), by: Beetle.repo.me?.account?.id))
        writing = true                                          // the next one can be written at once
    }
}

/// One row: a click ticks it; the button at its end takes it away.
private struct StandardRowView: View {
    var row: StandardRow
    var ticks: Bool
    var takes: Bool
    var color: Color
    var tick: () -> Void
    var remove: () -> Void
    @State private var over = false

    var body: some View {
        HStack(spacing: 10) {
            if ticks { PhIcon(row.checked ? Ph.checkSquare : Ph.square, size: 19, tint: row.checked ? color : Ui.borderStrong, fill: row.checked) }
            VStack(alignment: .leading, spacing: 1) {
                Text(verbatim: row.text).type(Txt.body.color(ticks && row.checked ? Ui.faint : Ui.ink)).strikethrough(ticks && row.checked)
                if let d = row.detail?.nilIfBlank { Text(verbatim: d).type(Txt.small) }
            }
            Spacer(minLength: 0)
            if takes { IconBtn(Ph.x, "Remove", tint: Ui.textMuted, size: 22, action: remove).opacity(over ? 1 : 0) }
        }
        .padding(.vertical, row.detail?.nilIfBlank == nil ? 0 : 5).frame(minHeight: 34).contentShape(Rectangle())
        .onHover { over = $0 }
        .onTapGesture { if ticks { tick() } }
        .contextMenu { if takes { Button("Remove", role: .destructive, action: remove) } }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(ticks ? (row.checked ? [.isToggle, .isSelected] : .isToggle) : [])
        .accessibilityAction { if ticks { tick() } }
        .accessibilityActions { if takes { Button("Remove", action: remove) } }
    }
}
