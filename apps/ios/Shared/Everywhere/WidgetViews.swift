#if !BEETLE_EXTENSION || BEETLE_WIDGETS
import SwiftUI
import WidgetKit
import AppIntents

// What Beetle's widgets draw. In the widget extension these are the widgets themselves; in the app
// the same views show what a widget looks like (Settings, and the debug gallery).

// ---------- the look, in each way the home screen can render a widget ----------

extension View {
    /// The card every Beetle widget sits on (the system takes it away where it tints or clears widgets).
    func beetleWidgetCard() -> some View { containerBackground(for: .widget) { Ui.background } }
}

// ---------- faces ----------

/// The pictures a widget draws, made before it draws: photos fetched (with the sign-in the widget
/// shares with the app) and cut to size; creatures and initials need none.
enum WidgetFaces {
    static func of(_ people: [(key: String, who: Who)], pixels: CGFloat = 132) async -> [String: UIImage] {
        var out: [String: UIImage] = [:]
        for (key, who) in people.prefix(12) {
            guard let photo = who.photo else { continue }
            let url = photo.hasPrefix("http") ? photo : Api.shared.base + photo
            if let img = await Pictures.shared.image(url, pixels: pixels) { out[key] = img.images?.first ?? img }
        }
        return out
    }

    /// The pictures a design shows, by their address: fetched (once; then from disk) and cut to size.
    static func pictures(_ urls: [String], pixels: CGFloat) async -> [String: UIImage] {
        var out: [String: UIImage] = [:]
        for url in urls.prefix(8) {
            if let img = await Pictures.shared.image(url, pixels: pixels) { out[url] = img.images?.first ?? img }
        }
        return out
    }

    /// A photo the app already fetched, without the network (a Live Activity draws with what is there).
    static func cached(_ who: Who, pixels: CGFloat = 132) -> UIImage? {
        guard let photo = who.photo else { return nil }
        let url = photo.hasPrefix("http") ? photo : Api.shared.base + photo
        guard let data = try? Data(contentsOf: Pictures.shared.file(url)), !data.isEmpty else { return nil }
        let img = Pictures.decode(data, pixels: pixels)
        return img?.images?.first ?? img
    }
}

/// What is unread: Beetle's blue, with the count.
struct WidgetUnread: View {
    var n: Int
    var size: CGFloat = 17
    @Environment(\.widgetLook) private var look

    var body: some View {
        widgetText(n > 99 ? "99+" : "\(n)", size * 0.62, 650, look.onAccent)
            .padding(.horizontal, size * 0.3)
            .frame(minWidth: size, minHeight: size)
            .background(look.accent, in: Shapes.avatar)
            .widgetAccentable()
            .accessibilityLabel("\(n) unread")
    }
}

// ---------- chats ----------

/// The chats on the home screen: "Ask Scout" as a bar (it opens the silicon's chat in a sheet, to
/// type or to speak), and the latest chats as faces, or rows with their last words where there is room.
struct ChatsWidgetView: View {
    var chats: WidgetStore.Chats?
    var signedIn: Bool
    var faces: [String: UIImage] = [:]
    var family: WidgetFamily

    var body: some View {
        WidgetLooked { look in
            Group {
                if !signedIn {
                    WidgetQuiet(icon: Ph.bugBeetle, text: "Sign in to Beetle").widgetURL(URL(string: "beetle://chats"))
                } else if let chats {
                    switch family {
                    case .accessoryCircular: circular(chats, look)
                    case .accessoryRectangular: rectangular(chats, look)
                    case .accessoryInline: inline(chats)
                    default:
                        // Laid out from the room it is given (a phone's, a folded phone's, an iPad's), not from its name.
                        GeometryReader { g in
                            if g.size.width < g.size.height * 1.4, g.size.height < 220 {
                                small(chats, look, g.size)
                            } else if g.size.height < 220 {
                                medium(chats, look, g.size)
                            } else {
                                large(chats, look, g.size)
                            }
                        }
                    }
                } else {
                    WidgetQuiet(icon: Ph.bugBeetle, text: "Can’t reach Beetle right now")
                }
            }
        }
    }

    private func face(_ c: WidgetStore.Chat, _ size: CGFloat) -> some View {
        WidgetFace(who: c.who, group: c.isGroup, photo: faces[c.key], size: size)
    }

    // The newest chat, large; the next ones as faces under it.
    private func small(_ chats: WidgetStore.Chats, _ look: WidgetLook, _ size: CGSize) -> some View {
        Group {
            if let top = chats.items.first {
                VStack(alignment: .leading, spacing: 0) {
                    HStack(alignment: .top) {
                        face(top, size.height < 150 ? 36 : 42)
                        Spacer(minLength: 0)
                        if top.unread > 0 { WidgetUnread(n: top.unread, size: 19) }
                    }
                    widgetText(top.title, 15, top.unread > 0 ? 680 : 600, look.ink).lineLimit(1).padding(.top, 8)
                    widgetText(top.words ?? (top.isSilicon ? "Ask anything" : ""), 12.5, 420, top.unread > 0 ? look.soft : look.muted)
                        .lineLimit(2).lineSpacing(1).padding(.top, 1)
                    Spacer(minLength: 4)
                    HStack(spacing: 5) {
                        ForEach(chats.items.dropFirst().prefix(max(0, min(5, Int((size.width - 28 + 5) / 29))))) { c in
                            face(c, 24).overlay(alignment: .topTrailing) {
                                if c.unread > 0 { Circle().fill(look.accent).frame(width: 8, height: 8).overlay { Circle().stroke(look.full ? Ui.background : .clear, lineWidth: 1.5) }.offset(x: 2, y: -2).widgetAccentable() }
                            }
                        }
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .padding(14)
                .widgetURL(Self.chatURL(top.key))
                .accessibilityElement(children: .combine)
                .accessibilityLabel("\(top.title). \(top.words ?? "")")
            } else {
                WidgetQuiet(icon: Ph.chatCircle, text: "No chats yet")
            }
        }
    }

    // The Ask bar, and the chats as faces in a row.
    private func medium(_ chats: WidgetStore.Chats, _ look: WidgetLook, _ size: CGSize) -> some View {
        let ask = chats.askName
        // As many faces as have room for their names, as large as the height allows.
        let count = max(2, min(8, Int((size.width - 24) / 64)))
        let side = min(60, max(34, size.height - 24 - (ask == nil ? 0 : 48) - 22))
        return VStack(spacing: 0) {
            if let ask { askBar(ask, chats, look) }
            if chats.items.isEmpty {
                Spacer(minLength: 0)
                widgetText("No chats yet", 12.5, 420, look.muted)
                Spacer(minLength: 0)
            } else {
                Spacer(minLength: 6)
                HStack(alignment: .top, spacing: 0) {
                    ForEach(chats.items.prefix(count)) { c in
                        Link(destination: Self.chatURL(c.key)) {
                            VStack(spacing: 4) {
                                face(c, side)
                                    .overlay(alignment: .topTrailing) { if c.unread > 0 { WidgetUnread(n: c.unread).offset(x: 5, y: -3) } }
                                widgetText(c.title, 11, c.unread > 0 ? 620 : 480, look.ink).lineLimit(1)
                            }
                            .frame(maxWidth: .infinity)
                        }
                        .accessibilityLabel("\(c.title)\(c.unread > 0 ? ", \(c.unread) unread" : "")")
                    }
                }
                Spacer(minLength: 0)
            }
        }
        .padding(12)
    }

    // The Ask bar, and rows: a face, the name, the last words. Two columns of them where it is wide.
    private func large(_ chats: WidgetStore.Chats, _ look: WidgetLook, _ size: CGSize) -> some View {
        let ask = chats.askName
        let columns = size.width >= 560 ? 2 : 1
        let lines = max(1, Int((size.height - 24 - (ask == nil ? 0 : 48)) / 52))
        let items = Array(chats.items.prefix(lines * columns))
        let per = max(1, min(lines, (items.count + columns - 1) / columns))
        return VStack(spacing: 0) {
            if let ask { askBar(ask, chats, look).frame(maxWidth: 520).frame(maxWidth: .infinity, alignment: .leading).padding(.bottom, 6) }
            if items.isEmpty {
                Spacer(minLength: 0)
                widgetText("No chats yet", 12.5, 420, look.muted)
            } else {
                HStack(alignment: .top, spacing: 16) {
                    ForEach(0..<columns, id: \.self) { col in
                        VStack(spacing: 0) {
                            ForEach(Array(items.dropFirst(col * per).prefix(per))) { c in chatRow(c, look).frame(height: min(60, (size.height - 24 - (ask == nil ? 0 : 48)) / CGFloat(lines))) }
                        }
                        .frame(maxWidth: .infinity, alignment: .top)
                    }
                }
            }
            Spacer(minLength: 0)
        }
        .padding(12)
    }

    private func chatRow(_ c: WidgetStore.Chat, _ look: WidgetLook) -> some View {
        Link(destination: Self.chatURL(c.key)) {
            HStack(spacing: 10) {
                face(c, 40)
                VStack(alignment: .leading, spacing: 1) {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        widgetText(c.title, 14.5, c.unread > 0 ? 680 : 570, look.ink).lineLimit(1)
                        Spacer(minLength: 0)
                        widgetText(When.short(c.at), 11, 420, c.unread > 0 ? look.accent : look.faint).lineLimit(1)
                    }
                    HStack(spacing: 6) {
                        widgetText(c.words ?? "", 12.5, 420, c.unread > 0 ? look.soft : look.muted).lineLimit(1)
                        Spacer(minLength: 0)
                        if c.unread > 0 { WidgetUnread(n: c.unread) }
                    }
                }
            }
            .frame(maxHeight: .infinity)
            .padding(.horizontal, 4)
        }
        .accessibilityElement(children: .combine)
    }

    /// "Ask Scout": the words open the Ask sheet to type, the microphone opens it listening.
    private func askBar(_ name: String, _ chats: WidgetStore.Chats, _ look: WidgetLook) -> some View {
        HStack(spacing: 0) {
            Link(destination: URL(string: "beetle://ask")!) {
                HStack(spacing: 8) {
                    if let c = chats.askChat { face(c, 26) }
                    widgetText("Ask \(name)", 14.5, 450, look.muted).lineLimit(1)
                    Spacer(minLength: 0)
                }
                .padding(.leading, 8)
                .frame(maxHeight: .infinity)
                .contentShape(Rectangle())
            }
            Link(destination: URL(string: "beetle://ask?voice=1")!) {
                widgetIcon(Ph.microphone, 19, look.ink).frame(width: 42, height: 42).contentShape(Rectangle()).widgetAccentable()
            }
            .accessibilityLabel("Ask by voice")
        }
        .frame(height: 42)
        .background(look.chip, in: Squircle(12))
    }

    private func circular(_ chats: WidgetStore.Chats, _ look: WidgetLook) -> some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 0) {
                widgetIcon(Ph.chatCircle, 18, .white)
                widgetText(chats.unread > 99 ? "99+" : "\(chats.unread)", 13, 650, .white).widgetAccentable()
            }
        }
        .widgetURL(URL(string: "beetle://chats"))
        .accessibilityLabel("\(chats.unread) unread in Beetle")
    }

    private func rectangular(_ chats: WidgetStore.Chats, _ look: WidgetLook) -> some View {
        let top = chats.items.first { $0.unread > 0 } ?? chats.items.first
        return HStack(spacing: 0) {
            if let top {
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 4) {
                        widgetText(top.title, 14, 650, .white).lineLimit(1).widgetAccentable()
                        if top.unread > 0 { widgetText("· \(top.unread)", 13, 550, .white.opacity(0.7)) }
                    }
                    widgetText(top.words ?? "", 12.5, 430, .white.opacity(0.85)).lineLimit(2)
                }
                .widgetURL(Self.chatURL(top.key))
            } else {
                widgetText("No chats yet", 13, 450, .white.opacity(0.8))
            }
            Spacer(minLength: 0)
        }
    }

    private func inline(_ chats: WidgetStore.Chats) -> some View {
        let top = chats.items.first { $0.unread > 0 }
        return Text(verbatim: top.map { "\($0.title): \($0.last ?? "")" } ?? (chats.unread > 0 ? "\(chats.unread) unread" : "Beetle: all read"))
    }

    static func chatURL(_ key: String) -> URL { URL(string: "beetle://chat/\(key.enc)") ?? URL(string: "beetle://chats")! }

    /// What the widget gallery shows: made-up silicons, drawn as Beetle draws them.
    static let sample = WidgetStore.Chats(at: 0, items: [
        .init(key: "s:scout", title: "Scout", accountId: "si:scout", kind: "silicon", unread: 2, last: "Found three flights under $300.", seed: "scout-7"),
        .init(key: "s:wren", title: "Wren", accountId: "si:wren", kind: "silicon", last: "The draft is ready.", seed: "wren-12"),
        .init(key: "s:pebble", title: "Pebble", accountId: "si:pebble", kind: "silicon", last: "Done, it’s on your calendar.", seed: "pebble-3"),
        .init(key: "c:maya", title: "Maya Lin", accountId: "c:maya", kind: "carbon", last: "See you at six!", mine: false),
        .init(key: "s:juno", title: "Juno", accountId: "si:juno", kind: "silicon", last: "Thanks!", mine: true, seed: "juno-5"),
    ], ask: "Scout", askKey: "s:scout")
}

// ---------- limits ----------

/// Usage, as batteries: how much of each AI account's limits is left, and when they start over.
struct UsageWidgetView: View {
    var usage: WidgetStore.Usage?
    var signedIn: Bool
    var family: WidgetFamily

    var body: some View {
        WidgetLooked { look in
            Group {
                switch family {
                case .accessoryCircular: circular(look)
                case .accessoryRectangular: rectangular(look)
                case .accessoryInline: Text(verbatim: inline)
                default: card(look)
                }
            }
            .widgetURL(URL(string: "beetle://usage"))
        }
    }

    private var quiet: String? {
        if !signedIn { return "Sign in to Beetle to see your limits." }
        guard let usage else { return "Can’t reach Beetle right now." }
        if !usage.member { return "Limits are for the AI accounts in your own Home." }
        if usage.bars.isEmpty { return usage.accounts == 0 ? "No AI accounts yet. Connect one in your Home on a computer." : "No usage reported yet." }
        return nil
    }

    private func card(_ look: WidgetLook) -> some View {
        GeometryReader { g in card(look, g.size) }
    }

    private func card(_ look: WidgetLook, _ size: CGSize) -> some View {
        let fit = max(1, Int((size.height - 46) / 35))
        let bars = Array((usage?.sorted ?? []).prefix(fit))
        return VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                widgetIcon(Ph.gauge, 16, look.ink)
                widgetText("Limits", 13.5, 620, look.ink)
                Spacer(minLength: 0)
            }
            .padding(.bottom, 10)
            if let quiet {
                widgetText(quiet, 12.5, 420, look.muted).lineLimit(5)
                Spacer(minLength: 0)
            } else {
                ForEach(Array(bars.enumerated()), id: \.offset) { i, b in
                    if i > 0 { Spacer(minLength: 6).frame(maxHeight: 12) }
                    bar(b, look, wide: size.width > 220)
                }
                Spacer(minLength: 0)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    /// A line of words, and the battery: a pill of the level's colour, as long as what is left.
    private func bar(_ b: WidgetStore.Bar, _ look: WidgetLook, wide: Bool) -> some View {
        VStack(spacing: 5) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                widgetText(b.line, 12, 450, look.soft).lineLimit(1)
                Spacer(minLength: 0)
                if wide, !b.out, let reset = b.resetAt, !reset.isBlank {
                    widgetText(When.until(reset).replacingOccurrences(of: " min", with: "m").replacingOccurrences(of: " h", with: "h"), 11, 420, look.faint).lineLimit(1)
                }
                widgetText(b.out ? "Off" : "\(b.left)%", 12.5, 680, b.out ? look.ink(Ui.amber) : look.ink).lineLimit(1)
            }
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(look.track)
                    if !b.out {
                        Capsule().fill(look.full ? (usageLevel(b.left)?.fill ?? Ui.accent) : .white)
                            .frame(width: max(6, g.size.width * CGFloat(max(2, b.left)) / 100))
                            .widgetAccentable()
                    }
                }
            }
            .frame(height: 6)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(b.out ? "\(b.name), signed out" : "\(b.line), \(b.left) percent left")
    }

    private var lowest: WidgetStore.Bar? { usage?.sorted.first { !$0.out } }

    private func circular(_ look: WidgetLook) -> some View {
        Group {
            if let b = lowest {
                Gauge(value: Double(b.left), in: 0...100) {
                    widgetIcon(Ph.gauge, 11, .white)
                } currentValueLabel: {
                    widgetText("\(b.left)", 15, 650, .white)
                }
                .gaugeStyle(.accessoryCircular)
                .widgetAccentable()
                .accessibilityLabel("\(b.line), \(b.left) percent left")
            } else {
                ZStack { AccessoryWidgetBackground(); widgetIcon(Ph.gauge, 22, .white) }
            }
        }
    }

    private func rectangular(_ look: WidgetLook) -> some View {
        let bars = Array((usage?.sorted ?? []).filter { !$0.out }.prefix(2))
        return VStack(alignment: .leading, spacing: 4) {
            if bars.isEmpty {
                widgetText(quiet ?? "No usage reported yet.", 12.5, 450, .white.opacity(0.85)).lineLimit(3)
            } else {
                ForEach(bars) { b in
                    VStack(spacing: 2) {
                        HStack {
                            widgetText(b.line, 12, 500, .white).lineLimit(1)
                            Spacer(minLength: 2)
                            widgetText("\(b.left)%", 12, 680, .white).widgetAccentable()
                        }
                        GeometryReader { g in
                            ZStack(alignment: .leading) {
                                Capsule().fill(.white.opacity(0.25))
                                Capsule().fill(.white).frame(width: max(4, g.size.width * CGFloat(max(2, b.left)) / 100)).widgetAccentable()
                            }
                        }
                        .frame(height: 4)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    private var inline: String {
        let bars = (usage?.sorted ?? []).filter { !$0.out }.prefix(2)
        return bars.isEmpty ? "Beetle limits" : bars.map { "\($0.name) \($0.left)%" }.joined(separator: " · ")
    }

    static let sample = WidgetStore.Usage(at: 0, accounts: 2, bars: [
        .init(name: "Claude", label: "5-hour", left: 64, resetAt: nil),
        .init(name: "Claude", label: "Weekly", left: 82),
        .init(name: "Codex", label: "5-hour", left: 23),
    ])
}

// ---------- the silicons' own ----------

// ---------- a silicon at work ----------

#if canImport(ActivityKit)
import ActivityKit

/// The steps so far, each a segment (done ones filled), and one more still to come.
struct WorkingSegments: View {
    var state: WorkingAttributes.ContentState
    var color: Color
    var track: Color
    var height: CGFloat = 5

    var body: some View {
        let shown = min(14, max(1, state.steps + (state.finished ? 0 : 1)))
        let done = state.finished ? shown : min(state.done, shown - 1)
        return HStack(spacing: 3) {
            ForEach(0..<shown, id: \.self) { i in
                Capsule().fill(i < done ? color : (i == done && !state.finished ? color.opacity(0.45) : track))
            }
        }
        .frame(height: height)
        .animation(.snappy(duration: 0.35), value: state)
        .accessibilityHidden(true)
    }
}

enum WorkingLook {
    /// The colour a silicon's work is drawn in: its creature's own, bright enough for the dark island.
    static func color(_ a: WorkingAttributes, onDark: Bool) -> Color {
        let look = Creature.look(a.seed)
        guard Creature.colourful(a.seed), let c = look.colors.max(by: { saturation($0) < saturation($1) }) else { return onDark ? .white : Ui.accent }
        if onDark {
            let lift = { (v: Int) in Double(v) / 255 * 0.72 + 0.28 }
            return Color(.sRGB, red: lift(c.r), green: lift(c.g), blue: lift(c.b), opacity: 1)
        }
        return c.color
    }

    private static func saturation(_ c: Creature.RGB) -> Int { max(c.r, c.g, c.b) - min(c.r, c.g, c.b) }

    static func steps(_ s: WorkingAttributes.ContentState) -> String { s.steps == 1 ? "1 step" : "\(s.steps) steps" }
}

/// How long it has been at it, ticking by itself.
struct WorkingClock: View {
    var since: Date
    var size: CGFloat
    var color: Color
    var width: CGFloat

    var body: some View {
        Text(timerInterval: since...Date.distantFuture, countsDown: false)
            .font(Font(Fonts.allo(size, 520))).monospacedDigit().foregroundColor(color)
            .multilineTextAlignment(.trailing).lineLimit(1)
            .frame(width: width, alignment: .trailing)
    }
}

/// On the lock screen (and as a banner): the silicon's face, what it is doing, the steps, and Stop.
struct WorkingLockView: View {
    var attributes: WorkingAttributes
    var state: WorkingAttributes.ContentState
    var live = true

    var body: some View {
        let color = WorkingLook.color(attributes, onDark: false)
        VStack(alignment: .leading, spacing: 11) {
            HStack(spacing: 11) {
                WidgetFace(who: attributes.who, photo: WidgetFaces.cached(attributes.who), size: 42)
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 5) {
                        widgetText(attributes.title, 15.5, 650, Ui.ink).lineLimit(1)
                        if state.finished { widgetIcon(Ph.checkCircle, 15, Ui.success) }
                    }
                    if state.finished {
                        widgetText(state.answer.isBlank ? "Answered" : state.answer, 13.5, 420, Ui.secondary).lineLimit(2)
                    } else {
                        widgetText(state.label, 13.5, 420, Ui.secondary).lineLimit(1)
                            .id(state.label).transition(.push(from: .bottom).combined(with: .opacity))
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if !state.finished {
                    VStack(alignment: .trailing, spacing: 4) {
                        WorkingClock(since: attributes.startedAt, size: 15, color: Ui.ink, width: 56)
                        if live {
                            Button(intent: StopWorkIntent(key: attributes.key)) { stop }.buttonStyle(.plain)
                        } else { stop }
                    }
                }
            }
            if !state.finished {
                HStack(spacing: 8) {
                    WorkingSegments(state: state, color: color, track: Ui.border)
                    if state.steps > 0 { widgetText(WorkingLook.steps(state), 11.5, 500, Ui.textMuted).contentTransition(.numericText()).fixedSize() }
                }
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 14)
        .animation(.snappy(duration: 0.35), value: state)
    }

    private var stop: some View {
        widgetText("Stop", 12.5, 600, Ui.ink).padding(.horizontal, 11).frame(height: 26).background(Ui.muted, in: Shapes.avatar)
    }
}

/// The Dynamic Island, opened: the same, on black.
struct WorkingIslandBottom: View {
    var attributes: WorkingAttributes
    var state: WorkingAttributes.ContentState
    var live = true

    var body: some View {
        let color = WorkingLook.color(attributes, onDark: true)
        VStack(alignment: .leading, spacing: 10) {
            if state.finished {
                widgetText(state.answer.isBlank ? "Answered" : state.answer, 14, 420, .white.opacity(0.85)).lineLimit(2)
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 7) {
                        widgetText(state.label, 14, 450, .white.opacity(0.9)).lineLimit(1)
                            .id(state.label).transition(.push(from: .bottom).combined(with: .opacity))
                        WorkingSegments(state: state, color: color, track: .white.opacity(0.22))
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    let stop = widgetText("Stop", 13, 620, .white).padding(.horizontal, 14).frame(height: 32).background(.white.opacity(0.18), in: Shapes.avatar)
                    if live { Button(intent: StopWorkIntent(key: attributes.key)) { stop }.buttonStyle(.plain) } else { stop }
                }
            }
        }
        .padding(.horizontal, 4).padding(.bottom, 4)
        .animation(.snappy(duration: 0.35), value: state)
    }
}

// ---------- something of a silicon's own ----------

enum SiliconLiveLook {
    typealias State = SiliconLiveAttributes.ContentState

    /// Its tone: the ink on the near-white lock screen, the bright fill on the black island.
    static func color(_ s: State, onDark: Bool) -> Color {
        let tone = widgetTone(s.tone)
        if onDark { return s.tone == "gray" ? .white : tone.fill }
        return tone.ink
    }

    /// The line under the title: what the big part means, else its note.
    static func sub(_ s: State) -> String { s.label.isBlank ? s.note : s.label }

    /// The small line at the bottom: what the bar measures, else the note when the label took its place.
    static func foot(_ s: State) -> String {
        if s.share != nil, !s.progressLabel.isBlank { return s.progressLabel }
        return s.label.isBlank ? "" : s.note
    }

    /// It has a big part to show: words, or a countdown still running.
    static func big(_ s: State) -> Bool { !s.value.isBlank || (s.target != nil && !s.ended) }
}

/// The big part: its words, or its countdown (words while days away, the system's ticking clock within a day).
struct SiliconLiveValue: View {
    var state: SiliconLiveAttributes.ContentState
    var size: CGFloat
    var weight: CGFloat = 650
    var color: Color
    var now = Date()

    @ViewBuilder var body: some View {
        if !state.value.isBlank {
            widgetText(state.value, size, weight, color).lineLimit(1).minimumScaleFactor(0.6)
        } else if let target = state.target, !state.ended {
            switch WidgetCountdown.of(target, now: now) {
            case .words(let text, _): widgetText(text, size, weight, color).lineLimit(1).minimumScaleFactor(0.6)
            case .ticking(let t):
                // The clock takes all the room it is given: it gets what its digits need.
                Text(timerInterval: min(now, t)...t, countsDown: true)
                    .font(Font(Fonts.allo(size, weight))).monospacedDigit().foregroundColor(color).tracking(-0.01 * size)
                    .lineLimit(1).minimumScaleFactor(0.6).multilineTextAlignment(.trailing)
                    .frame(width: size * (t.timeIntervalSince(now) >= 3600 ? 4.4 : 3.1), alignment: .trailing)
            case .done: widgetText("Now", size, weight, color).lineLimit(1)
            }
        }
    }
}

/// Its icon on its tone; without one, the silicon's face.
struct SiliconLiveTile: View {
    var attributes: SiliconLiveAttributes
    var state: SiliconLiveAttributes.ContentState
    var size: CGFloat
    var onDark = false
    /// The glyph alone (the island's small ends).
    var plain = false

    var body: some View {
        // By name, an icon is in the regular face only (the filled one holds just the app's own few).
        if let glyph = Ph.named(state.icon) {
            let tone = widgetTone(state.tone)
            let color = onDark ? SiliconLiveLook.color(state, onDark: true) : tone.ink
            if plain {
                Text(verbatim: glyph).font(Font(Fonts.phosphor(size * 0.86))).foregroundColor(color)
                    .frame(width: size, height: size).accessibilityHidden(true)
            } else {
                Text(verbatim: glyph).font(Font(Fonts.phosphor(size * 0.55))).foregroundColor(color)
                    .frame(width: size, height: size)
                    .background(onDark ? color.opacity(0.2) : tone.tint, in: Squircle(size * 0.27))
                    .accessibilityHidden(true)
            }
        } else {
            WidgetFace(who: attributes.who, photo: WidgetFaces.cached(attributes.who), size: size)
        }
    }
}

struct SiliconLiveBar: View {
    var share: Double
    var color: Color
    var track: Color
    var height: CGFloat = 6

    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(track)
                if share > 0 { Capsule().fill(color).frame(width: max(height, g.size.width * share)) }
            }
        }
        .frame(height: height)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(Int((share * 100).rounded())) percent")
    }
}

/// Whose it is, small, and the line that goes with the bar.
private struct SiliconLiveFoot: View {
    var attributes: SiliconLiveAttributes
    var state: SiliconLiveAttributes.ContentState
    var color: Color

    var body: some View {
        let foot = SiliconLiveLook.foot(state)
        HStack(spacing: 6) {
            // With an icon up top, the face is here; without one, the face is up top already.
            if Ph.named(state.icon) != nil { WidgetFace(who: attributes.who, photo: WidgetFaces.cached(attributes.who), size: 16) }
            widgetText(attributes.who.label, 11.5, 500, color).lineLimit(1)
            Spacer(minLength: 8)
            if !foot.isBlank { widgetText(foot, 11.5, 450, color).lineLimit(1) }
        }
    }
}

/// On the lock screen (and as a banner): its icon, what it is, the big part, how far along.
struct SiliconLiveLockView: View {
    var attributes: SiliconLiveAttributes
    var state: SiliconLiveAttributes.ContentState

    var body: some View {
        let tone = widgetTone(state.tone)
        let sub = SiliconLiveLook.sub(state)
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 11) {
                SiliconLiveTile(attributes: attributes, state: state, size: 42)
                VStack(alignment: .leading, spacing: 1) {
                    widgetText(state.title.isBlank ? attributes.who.label : state.title, 15.5, 650, Ui.ink).lineLimit(1)
                    if !sub.isBlank { widgetText(sub, 13.5, 420, Ui.secondary).lineLimit(1) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if SiliconLiveLook.big(state) {
                    SiliconLiveValue(state: state, size: 24, color: state.ended ? Ui.ink : tone.ink).contentTransition(.numericText())
                } else if state.ended {
                    widgetIcon(Ph.checkCircle, 22, Ui.success)
                }
            }
            if let share = state.share { SiliconLiveBar(share: share, color: tone.fill, track: Ui.border) }
            SiliconLiveFoot(attributes: attributes, state: state, color: Ui.textMuted)
        }
        .padding(.horizontal, 16).padding(.vertical, 14)
        .animation(.snappy(duration: 0.35), value: state)
    }
}

/// The Dynamic Island, opened: the bar and whose it is, on black.
struct SiliconLiveIslandBottom: View {
    var attributes: SiliconLiveAttributes
    var state: SiliconLiveAttributes.ContentState

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            if let share = state.share { SiliconLiveBar(share: share, color: SiliconLiveLook.color(state, onDark: true), track: .white.opacity(0.22)) }
            SiliconLiveFoot(attributes: attributes, state: state, color: .white.opacity(0.6))
        }
        .padding(.horizontal, 4).padding(.bottom, 4)
        .animation(.snappy(duration: 0.35), value: state)
    }
}

/// The island's narrow end: the big part, as short as it gets; else how far along; else the face.
struct SiliconLiveCompact: View {
    var attributes: SiliconLiveAttributes
    var state: SiliconLiveAttributes.ContentState
    var now = Date()

    @ViewBuilder var body: some View {
        let color = SiliconLiveLook.color(state, onDark: true)
        if !state.value.isBlank {
            widgetText(state.value, 13.5, 600, color).lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: 64, alignment: .trailing)
        } else if let target = state.target, !state.ended {
            switch WidgetCountdown.of(target, now: now) {
            case .words(let text, _): widgetText(text, 13.5, 600, color).lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: 64, alignment: .trailing)
            case .ticking(let t):
                Text(timerInterval: min(now, t)...t, countsDown: true)
                    .font(Font(Fonts.allo(13.5, 520))).monospacedDigit().foregroundColor(color)
                    .multilineTextAlignment(.trailing).lineLimit(1)
                    .frame(width: t.timeIntervalSince(now) >= 3600 ? 58 : 40, alignment: .trailing)
            case .done: widgetText("Now", 13.5, 600, color)
            }
        } else if let share = state.share {
            widgetText("\(Int((share * 100).rounded()))%", 13.5, 600, color)
        } else if state.ended {
            Text(verbatim: Ph.check).font(Font(Fonts.phosphor(15))).foregroundColor(color)
        } else if Ph.named(state.icon) != nil {
            WidgetFace(who: attributes.who, photo: WidgetFaces.cached(attributes.who), size: 22)
        }
    }
}
#endif
#endif
