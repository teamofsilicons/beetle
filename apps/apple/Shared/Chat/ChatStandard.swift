import SwiftUI
import Observation

// What a silicon added to a chat (docs/standard-interface.md), drawn with Beetle's own controls:
// its colours, its buttons, and its panels as a sheet, a column beside the messages or a strip under the header.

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
        guard let (r, g, b) = c.parts else { return true }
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
    @ObservationIgnored private let api = Beetle.api
    private(set) var now = Standard() { didSet { if now.theme != oldValue.theme { theme = ChatTheme(now.theme) } } }
    private(set) var theme = ChatTheme()
    /// Told to its silicon a moment ago, or on its way: its button says so.
    private(set) var busy: Set<String> = []
    /// There is room for a sidebar beside the messages (a Mac, an iPad's wide window): the interface is
    /// read as a computer's then, else as a phone's.
    private(set) var beside = Device.roomy
    /// It was asked for; until then nobody is said to have added nothing.
    private(set) var loaded = false
    /// This Beetle has these at all (one from before them has none to show).
    private(set) var known = false
    /// What an account is called in this chat.
    @ObservationIgnored var named: (String) -> String? = { _ in nil }
    /// How the column beside the messages was left here.
    let side: ChatSide
    private let base: String
    @ObservationIgnored private var reading = false
    @ObservationIgnored private var again = false

    init(base: String) { self.base = base; side = ChatSide(base) }

    func hides(_ part: String) -> Bool { now.hidden.contains(part) }

    /// The columns beside the messages, where there is room for them.
    var columns: [StandardPanel] { beside ? now.sidebars : [] }
    /// They are there now, not put away.
    var sideOut: Bool { !columns.isEmpty && (side.open || !now.sideCloses) }
    /// How wide the column is: as it was made by hand, if it may be, and `most` is what the messages leave it.
    func sideWidth(_ comes: CGFloat, most: CGFloat) -> CGFloat { now.sideResizes ? StandardSide.width(side.width ?? comes, most: most) : comes }
    func buttons(_ place: String) -> [StandardAction] { now.buttons(place, beside: beside) }

    func room(_ wide: Bool) {
        guard wide != beside else { return }
        beside = wide
        Task { await load() }
    }

    func load() async {
        if reading { again = true; return }
        reading = true
        repeat {
            again = false
            // A Beetle from before this has none: the chat is as it always was.
            guard let j = try? await api.get("\(base)/custom?on=\(beside ? "desktop" : "mobile")"), j.isObject else { break }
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
                let got = try await Api.settling { try await api.post("\(self.base)/custom/tap", t.body) }
                now.finish(t.id, got)
                if button != nil, got.so("why") == nil { Feel.success() }
                if let words = Standard.said(got, name: got.so("by").flatMap(named), pressed: button != nil) { Toast.show(words) }
            } catch {
                now.finish(t.id)
                Feel.warn()
                Toast.show(error.saying)
                // The part is gone: what there is now shows instead.
                if (error as? ApiError)?.status == 409 { await load() }
            }
        }
    }

    /// Back to Beetle's own look (a group's goes back for everyone in it).
    func reset() async {
        do {
            try await api.delete("\(base)/custom")
            Feel.success()
            await load()
        } catch { Feel.warn(); Toast.show(error.saying) }
    }
}

// ---------- in the chat ----------

/// A silicon's buttons beside the chat's own. What doesn't fit goes under one "more".
struct StandardButtons: View {
    var list: [StandardAction]
    var fits: Int
    var size = Fit.side
    /// On the message box's row: as tall as the row, with its shape.
    var row = false
    var press: (StandardAction) -> Void

    var body: some View {
        let shown = list.count <= fits ? list : Array(list.prefix(max(0, fits - 1)))
        let rest = Array(list.dropFirst(shown.count))
        ForEach(shown) { a in
            if row {
                let icon = Ph.named(a.icon)
                Button { Feel.tap(); press(a) } label: {
                    if let icon { PhIcon(icon, size: ChatBox.icon, tint: ChatTheme.words(a.color) ?? Ui.ink) } else {
                        Text(verbatim: a.label).type(Txt.label.color(ChatTheme.words(a.color) ?? Ui.ink)).lineLimit(1).padding(.horizontal, 10)
                    }
                }
                .buttonStyle(ChatBoxPress(words: icon == nil)).tip(a.label)
            } else {
                Button { Feel.tap(); press(a) } label: {
                    if let g = Ph.named(a.icon) { PhIcon(g, size: Fit.bar, tint: ChatTheme.words(a.color) ?? Ui.ink).frame(width: size, height: size) } else {
                        Text(verbatim: a.label).type(Txt.label.color(ChatTheme.words(a.color) ?? Ui.ink)).lineLimit(1).padding(.horizontal, 8).frame(height: size)
                    }
                }
                .buttonStyle(BarPress()).tip(a.label)
            }
        }
        if !rest.isEmpty {
            Menu { StandardMenu(list: rest, press: press) } label: {
                if row { PhIcon(Ph.squaresFour, size: ChatBox.icon, tint: Ui.secondary).frame(width: ChatBox.wide(ChatBox.side), height: ChatBox.side).contentShape(ChatBox.shape).pointed(ChatBox.shape) } else {
                    PhIcon(Ph.squaresFour, size: Fit.bar, tint: Ui.secondary).frame(width: size, height: size).contentShape(Rectangle())
                }
            }
            .plainMenu().tip("More from your silicon")
        }
    }
}

struct StandardMenu: View {
    var list: [StandardAction]
    var press: (StandardAction) -> Void
    var body: some View {
        ForEach(list) { a in Button { press(a) } label: { Label { Text(verbatim: a.label) } icon: { ChatGlyph.image(Ph.named(a.icon) ?? Ph.squaresFour) } } }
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
                .frame(maxHeight: Fit.strip)
                .fixedSize(horizontal: false, vertical: true)
                .background(Ui.background)
                .overlay(alignment: .bottom) { Ui.border.frame(height: 1) }
                .accessibilityElement(children: .contain).accessibilityLabel(p.title)
        }
    }
}

/// The panels that stand beside the messages where there is room.
struct StandardColumn: View {
    var s: ChatStandard
    var run: (StandardDoes) -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                ForEach(s.columns) { p in
                    VStack(alignment: .leading, spacing: 0) {
                        StandardTitle(p: p, s: s, size: 20)
                        StandardNode(p: p.layout, panel: p.id, s: s, way: .down, run: run)
                    }
                    .accessibilityElement(children: .contain).accessibilityLabel(p.title)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 16).padding(.top, 16).padding(.bottom, 32)
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollDismissesKeyboard(.interactively)
        .background(Ui.background)
        .overlay(alignment: .leading) { Ui.border.frame(width: 1) }
    }
}

/// A panel's name, and in a group who made it.
private struct StandardTitle: View {
    var p: StandardPanel
    var s: ChatStandard
    var size: CGFloat

    var body: some View {
        HStack(spacing: 10) {
            if let g = Ph.named(p.icon) { PhIcon(g, size: size, tint: s.theme.tint) }
            VStack(alignment: .leading, spacing: 1) {
                Text(verbatim: p.title).type(Txt.title)
                if s.now.group, let name = p.by.flatMap(s.named) { Text(verbatim: name).type(Txt.tiny) }
            }
        }
        .padding(.bottom, 14)
        .accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
    }
}

/// A panel as a sheet.
struct StandardSheet: View {
    var id: String
    var s: ChatStandard
    var run: (StandardDoes) -> Void

    var body: some View {
        if let p = s.now.panel(id) {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    StandardTitle(p: p, s: s, size: 22)
                    StandardNode(p: p.layout, panel: p.id, s: s, way: .down, run: run)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 20).padding(.top, 24).padding(.bottom, 24)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollDismissesKeyboard(.interactively)
            .environment(\.chatTheme, s.theme).tint(s.theme.tint)
            .presentationBackground(Ui.background)
        }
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
        case "text": words(s.now.text(p))
        case "countdown":
            if let to = When.parse(j.so("to")) {
                TimelineView(.periodic(from: .now, by: 1)) { t in words(to <= t.date ? j.so("done") ?? "Now" : Self.left(to.timeIntervalSince(t.date))).monospacedDigit() }
            }
        case "icon": if let g = Ph.named(j.so("icon")) { PhIcon(g, size: p.num("size", 8, 96) ?? 20, tint: ChatTheme.words(j.so("color")) ?? Ui.secondary) }
        case "image": picture
        case "progress": progress
        case "chart": chart
        case "check": tick(j.s("text"), j.so("detail"), s.now.on(p)) { s.tell(s.now.set(panel, p, .bool($0))) }
        case "toggle":
            Toggle(isOn: Binding(get: { s.now.on(p) }, set: { on in Feel.tick(); s.tell(s.now.set(panel, p, .bool(on))) })) { said(j.s("text"), j.so("detail")) }
                .toggleStyle(.switch).controlSize(Fit.toggle).tint(color).frame(minHeight: Fit.control)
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
        let w = p.num("width", 8, 800).map { CGFloat($0) }, h = p.num("height", 8, 800).map { CGFloat($0) }
        let made = inside.padding(p.num("pad", 0, 64) ?? 0)
            .frame(width: w, height: h)
            .frame(maxWidth: w == nil && (way == .down || j.b("grow")) ? .infinity : nil, alignment: align == "center" && p.type != "row" ? .center : align == "end" && p.type != "row" ? .trailing : .leading)
            .environment(\.standardInk, bg.map(ChatTheme.on) ?? nil)
            .background { if let bg { shape.fill(bg) } }
            // Only a box that shows its corners cuts what is in it: a switch draws a little past its own edges.
            .modifier(StandardCut(shape: bg == nil && p.num("radius", 0, 64) == nil ? nil : shape))
        if let tap = j.so("tap") {
            Button { Feel.tap(); s.tell(s.now.tapped(panel, tap), from: "\(panel)/\(tap)") } label: { made.contentShape(Rectangle()) }.buttonStyle(StandardPress())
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

    private func words(_ t: String) -> some View {
        let align = j.so("align"), lines = p.num("lines", 1, 40).map { Int($0) }
        return standardWords(t, j, ink: ink).lineLimit(lines)
            .multilineTextAlignment(align == "center" ? .center : align == "end" ? .trailing : .leading)
            .fixedSize(horizontal: false, vertical: lines == nil)
            .frame(maxWidth: way == .down && align != nil ? .infinity : nil, alignment: align == "center" ? .center : align == "end" ? .trailing : .leading)
    }

    private static func left(_ s: TimeInterval) -> String {
        let s = Int(s.rounded()), d = s / 86400, h = s % 86400 / 3600, m = s % 3600 / 60
        return d > 0 ? "\(d)d \(h)h" : h > 0 ? "\(h)h \(m)m" : m > 0 ? String(format: "%d:%02d", m, s % 60) : "\(s)s"
    }

    @ViewBuilder private var picture: some View {
        if let u = j.so("url"), u.hasPrefix("https://") {
            let w = p.num("width", 8, 800).map { CGFloat($0) }, h = p.num("height", 8, 800).map { CGFloat($0) }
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
        Button { Feel.tick(); set(!on) } label: {
            HStack(spacing: 10) {
                PhIcon(on ? Ph.checkSquare : Ph.square, size: Fit.tick, tint: on ? color : Ui.borderStrong, fill: on)
                said(text, detail).opacity(on ? 0.55 : 1)
            }
            .frame(minHeight: Fit.check).contentShape(Rectangle())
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
                Segments(options.map { ($0.0, $0.1) }, Binding(get: { picked ?? "" }, set: { v in s.tell(s.now.set(panel, p, .string(v))) }), fill: Fit.wideChoices)
            } else {
                Menu {
                    ForEach(options, id: \.0) { v, label, icon in
                        Button { Feel.tick(); s.tell(s.now.set(panel, p, .string(v))) } label: {
                            if v == picked { Label(label, systemImage: "checkmark") } else if let g = Ph.named(icon) { Label { Text(verbatim: label) } icon: { ChatGlyph.image(g) } } else { Text(verbatim: label) }
                        }
                    }
                } label: {
                    HStack(spacing: 8) {
                        Text(verbatim: options.first { $0.0 == picked }?.1 ?? "Choose").type(Txt.body.color(picked == nil ? Ui.faint : Ui.ink)).lineLimit(1)
                        Spacer(minLength: 0)
                        PhIcon(Ph.caretUpDown, size: 16, tint: Ui.textMuted)
                    }
                    .padding(.horizontal, 12).frame(height: Fit.control).background(Ui.muted, in: Shapes.control).contentShape(Rectangle())
                }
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
            Feel.tap()
            if j.b("tells") { s.tell(s.now.tapped(panel, id), from: at) }
            if let to = j.so("opens") { run(.opens(to)) } else if let w = j.so("sends") { run(.sends(w)) } else if let u = link { run(.link(u)) }
            if j.b("closes"), j.so("opens") == nil { run(.closes) }
        } label: {
            HStack(spacing: 7) {
                if s.busy.contains(at) { Dots(color: fg, dot: Fit.dot) } else {
                    if let g = Ph.named(j.so("icon")) { PhIcon(g, size: Fit.glyph, tint: fg) }
                    if let l = j.so("label") { Text(verbatim: l).type(Txt.label.color(fg)).lineLimit(1).minimumScaleFactor(0.8) }
                }
            }
            .padding(.horizontal, Fit.pad).frame(minWidth: Fit.control, maxWidth: j.b("grow") ? .infinity : nil, minHeight: Fit.control)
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
    let size = CGFloat(min(72, max(9, j.d("size") ?? Fit.words)))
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
            Segments(labels.prefix(p.children.count).enumerated().map { ($0.offset, $0.element) }, $at, fill: Fit.wideChoices)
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

private struct StandardCut: ViewModifier {
    var shape: Squircle?
    func body(content: Content) -> some View { if let shape { content.clipShape(shape) } else { content } }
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
                            IconBtn(Ph.x, "Clear", tint: Ui.textMuted, size: Fit.clear) { text = ""; keep() }
                        }
                    }
                    .frame(minHeight: Fit.control)
                } else {
                    let lines = Int(p.num("lines", 1, 8) ?? 1)
                    TextField(p.j.so("placeholder") ?? "", text: $text, axis: lines > 1 ? .vertical : .horizontal)
                        .font(Txt.body.font).foregroundStyle(Ui.ink).lineLimit(lines...max(lines, 8))
                        .textFieldStyle(.plain).numbers(kind == "number").autocorrectionDisabled()
                        .submitLabel(p.j.so("button") == nil ? .done : .send)
                        .focused($focused).onSubmit { p.j.so("button") == nil ? keep() : hand() }
                        .padding(.horizontal, 12).padding(.vertical, 6).frame(minHeight: Fit.control).background(Ui.muted, in: Shapes.control)
                }
                if let b = p.j.so("button") {
                    Btn(b, look: .accent, busy: s.busy.contains("\(panel)/\(p.id)"), ground: s.theme.accent) { hand() }.disabled(text.isBlank)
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
        Feel.send()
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
                // In a group, who put it there.
                let detail = [r.detail?.nilIfBlank, s.now.group ? r.by.flatMap(s.named) : nil].compactMap { $0 }.joined(separator: " · ")
                StandardRowView(row: r, detail: detail, ticks: ticks, takes: takes, color: color,
                                tick: { s.tell(s.now.check(panel, p, r.id, !r.checked)) }, remove: { withAnimation(.snappy(duration: 0.22)) { s.tell(s.now.remove(panel, p, r.id)) } })
                    .transition(.opacity)
                Ui.borderSubtle.frame(height: 1)
            }
            if let add = p.j.so("add") {
                HStack(spacing: 10) {
                    PhIcon(Ph.plus, size: Fit.plus, tint: color)
                    TextField(add, text: $text).textFieldStyle(.plain).autocorrectionDisabled().font(Txt.body.font).foregroundStyle(Ui.ink).submitLabel(.done).focused($writing).onSubmit(enter)
                    if !text.isBlank { Button("Add", action: enter).buttonStyle(PlainPress()).font(Txt.label.font).foregroundStyle(color) }
                }
                .frame(minHeight: Fit.row)
            }
        }
        .animation(.snappy(duration: 0.22), value: rows.map(\.id))
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func enter() {
        let said = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !said.isEmpty else { return }
        Feel.tick()
        text = ""
        s.tell(s.now.add(panel, p, String(said.prefix(300)), by: Beetle.repo.me?.account?.id))
        writing = true                                          // the next one can be written at once
    }
}

/// One row: a tap ticks it; a swipe to the left (or its menu, and with a pointer the button at its end) takes it away.
private struct StandardRowView: View {
    var row: StandardRow
    var detail: String
    var ticks: Bool
    var takes: Bool
    var color: Color
    var tick: () -> Void
    var remove: () -> Void
    @State private var pull: CGFloat = 0
    @State private var over = false

    var body: some View {
        HStack(spacing: 10) {
            if ticks { PhIcon(row.checked ? Ph.checkSquare : Ph.square, size: Fit.tick, tint: row.checked ? color : Ui.borderStrong, fill: row.checked) }
            VStack(alignment: .leading, spacing: 1) {
                Text(verbatim: row.text).type(Txt.body.color(ticks && row.checked ? Ui.faint : Ui.ink)).strikethrough(ticks && row.checked)
                if !detail.isEmpty { Text(verbatim: detail).type(Txt.small) }
            }
            Spacer(minLength: 0)
            if takes, Fit.pointer { IconBtn(Ph.x, "Remove", tint: Ui.textMuted, size: 22, action: remove).opacity(over ? 1 : 0) }
        }
        .frame(minHeight: Fit.row).background(Ui.background).contentShape(Rectangle())
        .onHover { over = $0 }
        .offset(x: pull)
        .background(alignment: .trailing) { if pull < -1 { PhIcon(Ph.trash, size: 20, tint: pull < -76 ? Ui.danger : Ui.textMuted).padding(.trailing, 14) } }
        .onTapGesture { if ticks { Feel.tick(); tick() } }
        .gesture(DragGesture(minimumDistance: 18).onChanged { g in
            guard takes, abs(g.translation.width) > abs(g.translation.height) else { return }
            pull = max(-110, min(0, g.translation.width))
        }.onEnded { _ in
            let go = pull < -76
            withAnimation(.snappy(duration: 0.2)) { pull = 0 }
            if go { Feel.tap(); remove() }
        }, including: takes && !Fit.pointer ? .all : .subviews)
        .contextMenu { if takes { Button("Remove", role: .destructive, action: remove) } }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(ticks ? (row.checked ? [.isToggle, .isSelected] : .isToggle) : [])
        .accessibilityAction { if ticks { tick() } }
        .accessibilityActions { if takes { Button("Remove", action: remove) } }
    }
}
