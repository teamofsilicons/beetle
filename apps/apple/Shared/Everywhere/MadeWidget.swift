#if !BEETLE_EXTENSION || BEETLE_WIDGETS
import SwiftUI
import WidgetKit
import AppIntents

// A widget a silicon made, and what every Beetle widget is drawn with: on an iPhone's home and lock
// screen, on an iPad, and on a Mac's desktop. In a widget extension these are the widgets themselves; in
// the app the same views show what a widget looks like.

/// Colours for the way a widget is drawn now: Beetle's own on a white card, or whites of different
/// strength where the system tints everything (a tinted or clear home screen, the lock screen).
struct WidgetLook {
    var full: Bool
    var ink: Color
    var soft: Color
    var muted: Color
    var faint: Color
    var chip: Color
    var track: Color
    var accent: Color
    var onAccent: Color

    init(_ mode: WidgetRenderingMode) {
        full = mode == .fullColor
        if full {
            ink = Ui.ink; soft = Ui.secondary; muted = Ui.textMuted; faint = Ui.faint
            chip = Ui.muted; track = Ui.track; accent = Ui.accent; onAccent = .white
        } else {
            ink = .white; soft = .white.opacity(0.82); muted = .white.opacity(0.62); faint = .white.opacity(0.42)
            chip = .white.opacity(0.14); track = .white.opacity(0.2); accent = .white; onAccent = .black
        }
    }

    func fill(_ t: Ui.Tone) -> Color { full ? t.fill : .white }
    func tint(_ t: Ui.Tone) -> Color { full ? t.tint : .white.opacity(0.16) }
    func ink(_ t: Ui.Tone) -> Color { full ? t.ink : .white }
}

private struct WidgetLookKey: EnvironmentKey { static let defaultValue = WidgetLook(.fullColor) }

extension EnvironmentValues {
    var widgetLook: WidgetLook {
        get { self[WidgetLookKey.self] }
        set { self[WidgetLookKey.self] = newValue }
    }
}

/// Words in Allo at a fixed size: a widget's room does not grow with the reader's text size.
func widgetText(_ s: String, _ size: CGFloat, _ weight: CGFloat = 400, _ color: Color) -> Text {
    Text(verbatim: s).font(Font(Fonts.allo(size, weight))).foregroundColor(color).tracking(-0.01 * size)
}

/// A widget's colour, from Silicon UI's tones; gray for one that wants none.
func widgetTone(_ name: String?) -> Ui.Tone {
    name == "gray" ? Ui.Tone(fill: Color(hex: 0x737373), ink: Color(0x353535, 0xD4D4D4), tint: Color(0xF0F0F0, 0x2C2C2E)) : Ui.tone(named: name)
}

/// Reads how the widget is rendered once, for everything inside.
struct WidgetLooked<Content: View>: View {
    @Environment(\.widgetRenderingMode) private var mode
    @ViewBuilder var content: (WidgetLook) -> Content
    var body: some View {
        let look = WidgetLook(mode)
        content(look).environment(\.widgetLook, look)
    }
}

extension Image {
    /// In a tinted widget (iOS 18 and macOS 15 on) a picture keeps its shape and loses its colours.
    @ViewBuilder func widgetDesaturated() -> some View {
        if #available(iOS 18.0, macOS 15.0, *) { widgetAccentedRenderingMode(.accentedDesaturated) } else { self }
    }
}

/// Someone's picture in a widget: their photo, a silicon's creature on its wash, or initials on their tone.
struct WidgetFace: View {
    var who: Who
    var group = false
    var photo: NativeImage?
    var size: CGFloat
    @Environment(\.widgetLook) private var look

    var body: some View {
        ZStack {
            if let photo {
                Image(native: photo).resizable().widgetDesaturated().aspectRatio(contentMode: .fill)
            } else if group {
                let tone = toneOf(who.id.isBlank ? who.name : who.id)
                look.tint(tone)
                Text(verbatim: Ph.usersThree).font(Font(Fonts.phosphor(size * 0.46, fill: true))).foregroundColor(look.ink(tone))
            } else if who.isSilicon {
                Image(native: Creature.image(who.creature, side: max(24, size), face: true))
                    .resizable().interpolation(.none).widgetDesaturated()
            } else {
                let tone = toneOf(who.uuid ?? (who.id.isBlank ? who.name : who.id))
                look.tint(tone)
                widgetText(initials(who.name.isBlank ? who.id : who.name), size * 0.36, 550, look.ink(tone))
            }
        }
        .frame(width: size, height: size)
        .clipShape(Shapes.avatar)
        .overlay { Shapes.avatar.strokeBorder(look.full ? Ui.ink.opacity(0.08) : .white.opacity(0.2), lineWidth: 0.75) }
        .accessibilityHidden(true)
    }
}

/// A widget with nothing to show: an icon and a line saying what to do about it.
struct WidgetQuiet: View {
    var icon: String
    var text: String
    @Environment(\.widgetLook) private var look

    var body: some View {
        VStack(spacing: 7) {
            Text(verbatim: icon).font(Font(Fonts.phosphor(24))).foregroundColor(look.muted)
            widgetText(text, 12.5, 450, look.muted).multilineTextAlignment(.center).lineLimit(4)
        }
        .padding(14)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

func widgetIcon(_ glyph: String, _ size: CGFloat, _ color: Color, fill: Bool = false) -> some View {
    Text(verbatim: glyph).font(Font(Fonts.phosphor(size, fill: fill, for: glyph))).foregroundColor(color).frame(width: size, height: size).accessibilityHidden(true)
}

enum MadeKind: Hashable { case signedOut, none, pick, gone, made }

/// A silicon's widget on the home screen: what the silicon described (a value or a countdown, a bar,
/// rows and tick boxes, buttons), laid out in Beetle's look as far as the size allows. A tap on a
/// button or a tick box goes to the silicon; anywhere else opens its link, or its chat.
struct SiliconWidgetView: View {
    var kind: MadeKind
    var widget: SiliconWidget?
    var face: NativeImage?
    var tapped: Set<String> = []
    var now: Date = Date()
    var family: WidgetFamily
    /// In the app's own previews nothing is sent anywhere.
    var live = true
    /// Its own design for this size (worked out here when not given), the pictures in it, and how
    /// far its carousels were turned.
    var design: DesignPart?
    var pictures: [String: NativeImage] = [:]
    var turned: [String: Int] = [:]

    var body: some View {
        WidgetLooked { look in
            if kind == .made, let w = widget {
                if Self.onLock(family) { rectangular(w) } else {
                    if let root = design ?? WidgetDesign.pick(w, size: Self.size(family)) {
                        WidgetDesignView(widget: w, root: root, pictures: pictures, tapped: tapped, turned: turned, now: now, live: live)
                            .background { if !live, let ground = WidgetDesignView.ground(w) { ground } }
                            .widgetURL(Self.open(w))
                    } else {
                        GeometryReader { g in made(w, SiliconLayout.plan(w, width: g.size.width, height: g.size.height), look, g.size) }
                            .widgetURL(Self.open(w))
                    }
                }
            } else {
                switch kind {
                case .signedOut: WidgetQuiet(icon: Ph.bugBeetle, text: "Sign in to Beetle").widgetURL(URL(string: "beetle://chats"))
                case .none: WidgetQuiet(icon: Ph.bugBeetle, text: "Ask a silicon to make you a widget").widgetURL(URL(string: "beetle://ask"))
                case .gone: WidgetQuiet(icon: Ph.squaresFour, text: "Its silicon took this widget away. \(Self.edit) to pick another.")
                default: WidgetQuiet(icon: Ph.squaresFour, text: "\(Self.edit) to pick one")
                }
            }
        }
    }

#if os(macOS)
    private static let edit = "Control-click, then Edit Widget,"
    private static func onLock(_ family: WidgetFamily) -> Bool { false }
#else
    private static let edit = "Touch and hold, then Edit Widget,"
    private static func onLock(_ family: WidgetFamily) -> Bool { family == .accessoryRectangular }
#endif

    /// A widget's size, as Beetle names sizes (a spot's, and a design's).
    static func size(_ family: WidgetFamily) -> String {
        switch family {
        case .systemSmall: return "small"
        case .systemMedium: return "medium"
        case .systemLarge: return "large"
        case .systemExtraLarge: return "xlarge"
        default: return "lock"
        }
    }

    /// What a tap anywhere else opens: its link in the browser, or its chat.
    static func open(_ w: SiliconWidget) -> URL? {
        if let link = w.link, link.hasPrefix("https://") { return URL(string: "beetle://web?u=\(link.enc)") }
        return URL(string: "beetle://chat/\((w.chat ?? "s:\(w.handle)").enc)")
    }

    private func countdown(_ w: SiliconWidget) -> WidgetCountdown? { When.parse(w.countdown).map { WidgetCountdown.of($0, now: now) } }

    private func made(_ w: SiliconWidget, _ p: SiliconPlan, _ look: WidgetLook, _ size: CGSize) -> some View {
        let tone = widgetTone(w.tone)
        let cd = countdown(w)
        return VStack(alignment: .leading, spacing: 0) {
            header(w, p, tone, cd, look)
            if p.note { widgetText(w.note ?? "", 11.5, 420, look.muted).lineLimit(1).frame(height: SiliconLayout.note - 2).padding(.top, 2) }
            if p.big {
                VStack(alignment: .leading, spacing: 0) {
                    value(w, cd, p.bigSize, 620, look.ink).frame(height: p.bigSize * 1.25, alignment: .bottomLeading)
                    if let l = w.label, !l.isBlank { widgetText(l, 12.5, 420, look.muted).lineLimit(1).frame(height: SiliconLayout.label, alignment: .leading) }
                }
                .padding(.top, SiliconLayout.bigGap)
            }
            if p.progress { progress(w, tone, look) }
            if p.rows > 0 {
                let rows = SiliconLayout.rows(w, p)
                let lead = rows.contains { $0.check != nil || Ph.named($0.icon) != nil }
                let cells = rows.count + (p.more > 0 ? 1 : 0)
                let per = max(1, (cells + p.columns - 1) / p.columns)
                HStack(alignment: .top, spacing: 20) {
                    ForEach(0..<p.columns, id: \.self) { c in
                        VStack(spacing: 0) {
                            ForEach(Array(rows.dropFirst(c * per).prefix(per))) { r in row(w, r, tone, lead, look) }
                            if p.more > 0, c == p.columns - 1 {
                                HStack(spacing: 0) {
                                    if lead { Spacer().frame(width: 25) }
                                    widgetText("\(p.more) more", 12.5, 420, look.muted)
                                    Spacer(minLength: 0)
                                }
                                .frame(height: SiliconLayout.row)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .top)
                    }
                }
                .padding(.top, SiliconLayout.rowsGap)
            }
            if p.buttons > 0 {
                Spacer(minLength: 0)
                buttons(w, p.buttons, tone, look)
            }
        }
        .padding(SiliconLayout.pad)
        .frame(width: size.width, height: size.height, alignment: p.tiny ? .leading : .topLeading)
    }

    private func header(_ w: SiliconWidget, _ p: SiliconPlan, _ tone: Ui.Tone, _ cd: WidgetCountdown?, _ look: WidgetLook) -> some View {
        HStack(spacing: 7) {
            if let g = Ph.named(w.icon) {
                widgetIcon(g, 14, look.fill(tone)).frame(width: 23, height: 23).background(look.tint(tone), in: Squircle(6)).widgetAccentable()
            }
            widgetText(w.title, 13.5, 620, look.ink).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
            if p.inline {
                value(w, cd, 13.5, 700, look.ink(tone), beside: true).widgetAccentable()
            } else if p.face, let who = w.silicon {
                WidgetFace(who: who, photo: face, size: 20).accessibilityLabel(who.label)
            }
        }
        .frame(height: SiliconLayout.header)
    }

    /// The big part: a value, or a countdown (words when days away, a ticking clock within a day).
    @ViewBuilder
    private func value(_ w: SiliconWidget, _ cd: WidgetCountdown?, _ size: CGFloat, _ weight: CGFloat, _ color: Color, beside: Bool = false) -> some View {
        if let v = w.value, !v.isBlank {
            widgetText(v, size, weight, color).lineLimit(1).minimumScaleFactor(0.6)
        } else if let cd {
            switch cd {
            case .words(let text, _): widgetText(text, size, weight, color).lineLimit(1).minimumScaleFactor(0.6)
            case .ticking(let target):
                // The system's own ticking clock (a widget can't redraw every second). It takes all the
                // room it is given, so beside the title it gets only what its digits need.
                let long = target.timeIntervalSince(now) >= 3600
                Text(timerInterval: min(now, target)...target, countsDown: true)
                    .font(Font(Fonts.allo(size, weight))).monospacedDigit().foregroundColor(color).tracking(-0.01 * size)
                    .lineLimit(1).minimumScaleFactor(0.6)
                    .multilineTextAlignment(beside ? .trailing : .leading)
                    .frame(width: beside ? size * (long ? 4.4 : 3.1) : nil, alignment: beside ? .trailing : .leading)
            case .done: widgetText("Now", size, weight, color).lineLimit(1)
            }
        }
    }

    private func progress(_ w: SiliconWidget, _ tone: Ui.Tone, _ look: WidgetLook) -> some View {
        let v = min(1, max(0, w.progress ?? 0))
        return VStack(spacing: 4) {
            HStack {
                widgetText(w.progressLabel ?? "", 11.5, 450, look.soft).lineLimit(1)
                Spacer(minLength: 0)
                widgetText("\(Int((v * 100).rounded()))%", 11.5, 680, look.ink)
            }
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(look.track)
                    if v > 0 { Capsule().fill(look.fill(tone)).frame(width: max(6, g.size.width * v)).widgetAccentable() }
                }
            }
            .frame(height: 6)
        }
        .frame(height: SiliconLayout.progress - 8)
        .padding(.top, 8)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(w.progressLabel ?? "Progress"), \(Int((v * 100).rounded())) percent")
    }

    @ViewBuilder
    private func row(_ w: SiliconWidget, _ r: WidgetRow, _ tone: Ui.Tone, _ lead: Bool, _ look: WidgetLook) -> some View {
        if let check = r.check, live {
            // A button, not a Toggle: a Toggle keeps a flip of its own across the redraw that follows
            // the tap, and then shows the opposite of what the row says.
            Button(intent: WidgetTickIntent(key: w.key, row: r.id, checked: !check)) {
                RowLine(row: r, on: check, tone: tone, lead: lead)
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(.isToggle)
        } else {
            RowLine(row: r, on: r.check, tone: tone, lead: lead)
        }
    }

    private func buttons(_ w: SiliconWidget, _ n: Int, _ tone: Ui.Tone, _ look: WidgetLook) -> some View {
        HStack(spacing: SiliconLayout.buttonGap) {
            ForEach(w.buttons.prefix(n)) { b in
                let sent = tapped.contains("\(w.key)/\(b.id)")
                let label = HStack(spacing: 5) {
                    if sent { widgetIcon(Ph.check, 14, look.ink(tone)) } else if let g = Ph.named(b.icon) { widgetIcon(g, 14, look.ink(tone)) }
                    widgetText(sent ? WidgetPressed.words : b.label, 12.5, 600, look.ink(tone)).lineLimit(1)
                }
                .padding(.horizontal, 6)
                .frame(maxWidth: 220).frame(height: 32)
                .background(look.tint(tone), in: Squircle(9))
                // No content transition: with one anywhere in a widget the home screen (iOS 27) goes on
                // showing other words as they were (a row's tick) until it is touched.
                if live {
                    Button(intent: WidgetTapIntent(key: w.key, button: b.id)) { label }.buttonStyle(.plain).invalidatableContent()
                } else {
                    label
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .frame(height: 32)
    }

    private func rectangular(_ w: SiliconWidget) -> some View {
        let cd = countdown(w)
        let left = w.rows.filter { $0.check == false }
        return HStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 1) {
                widgetText(w.title, 13.5, 650, .white).lineLimit(1).widgetAccentable()
                if !(w.value ?? "").isBlank || cd != nil {
                    HStack(spacing: 4) {
                        value(w, cd, 15, 620, .white, beside: false)
                        if let l = w.label, !l.isBlank { widgetText(l, 12, 430, .white.opacity(0.7)).lineLimit(1) }
                    }
                } else if let r = (left.first ?? w.rows.first) {
                    widgetText(r.text + (r.detail.map { " · \($0)" } ?? ""), 12.5, 450, .white.opacity(0.9)).lineLimit(1)
                }
                if let n = w.note, !n.isBlank { widgetText(n, 11.5, 420, .white.opacity(0.65)).lineLimit(1) }
            }
            Spacer(minLength: 0)
        }
        .widgetURL(Self.open(w))
    }

    /// What the widget gallery shows: a made-up silicon's bus widget.
    static let sample = SiliconWidget(JSON.of([
        "key": "scout/bus", "id": "bus", "handle": "scout", "chat": "s:scout",
        "silicon": JSON.of(["id": "si:scout", "name": "Scout", "kind": "silicon", "seed": "scout-7"]),
        "title": "Bus 42", "note": "Park Rd stop", "icon": "bus", "tone": "blue", "value": "7 min", "label": "next bus",
        "rows": JSON.array([.of(["id": "8-14", "text": "8:14", "detail": "then 8:29"]), .of(["id": "traffic", "text": "Traffic is light"])]),
        "buttons": JSON.array([.of(["id": "leaving-now", "label": "Leaving now"])]),
    ]))
}

/// A line of a silicon's widget: an icon or a tick box, its words, and a detail at the end.
private struct RowLine: View {
    var row: WidgetRow
    var on: Bool?
    var tone: Ui.Tone
    var lead: Bool
    @Environment(\.widgetLook) private var look

    var body: some View {
        HStack(spacing: 8) {
            if let on {
                widgetIcon(on ? Ph.checkSquare : Ph.square, 17, on ? look.fill(tone) : look.faint, fill: on).widgetAccentable(on)
            } else if let g = Ph.named(row.icon) {
                widgetIcon(g, 16, look.soft).frame(width: 17)
            } else if lead {
                Spacer().frame(width: 17)
            }
            widgetText(row.text, 13.5, 450, on == true ? look.faint : look.ink).strikethrough(on == true, color: look.faint).lineLimit(1)
            Spacer(minLength: 4)
            if let d = row.detail, !d.isBlank { widgetText(d, 12.5, 420, look.muted).lineLimit(1).layoutPriority(-1) }
        }
        .frame(height: SiliconLayout.row)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(on == true ? .isSelected : [])
    }
}
#endif
