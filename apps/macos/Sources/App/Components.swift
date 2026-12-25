import SwiftUI

enum Look { case primary, accent, secondary, ghost, danger }

/// Silicon UI's button: a squircle at the control radius, flat colour, a step darker when pressed.
struct Btn: View {
    var text: String
    var look: Look = .primary
    var icon: String?
    var busy = false
    var big = false
    var stretch = false
    /// The accent of a chat a silicon coloured, and the words on it, in place of Beetle's.
    var accent: (ground: Color, words: Color)?
    var action: () -> Void

    init(_ text: String, look: Look = .primary, icon: String? = nil, busy: Bool = false, big: Bool = false, stretch: Bool = false, accent: (ground: Color, words: Color)? = nil, action: @escaping () -> Void) {
        self.text = text; self.look = look; self.icon = icon; self.busy = busy; self.big = big; self.stretch = stretch; self.accent = accent; self.action = action
    }

    var body: some View {
        Button(action: { if !busy { action() } }) {
            HStack(spacing: 8) {
                if busy { Dots(color: fg) } else {
                    if let icon { PhIcon(icon, size: 16, tint: fg) }
                    Text(text).type(Txt.label.color(fg)).lineLimit(1)
                }
            }
            .padding(.horizontal, big ? 18 : 13).padding(.vertical, 6)
            .frame(maxWidth: stretch ? .infinity : nil, minHeight: big ? 40 : 32)
        }
        .buttonStyle(BtnStyle(look: look, accent: accent?.ground))
    }

    private var fg: Color {
        switch look {
        case .primary: return Ui.onPrimary
        case .accent: return accent?.words ?? .white
        case .secondary, .ghost: return Ui.ink
        case .danger: return Ui.danger
        }
    }
}

private struct BtnStyle: ButtonStyle {
    var look: Look
    var accent: Color?
    @Environment(\.isEnabled) private var enabled
    @State private var over = false

    func makeBody(configuration: Configuration) -> some View {
        let p = configuration.isPressed, h = over && enabled
        let bg: Color = {
            switch look {
            case .primary: return p || h ? Ui.primaryPressed : Ui.primary
            case .accent: return accent.map { p || h ? $0.opacity(0.85) : $0 } ?? (p || h ? Ui.accentFillStrong : Ui.accentFill)
            case .secondary, .danger: return p ? Ui.pressed : h ? Ui.hover : Ui.raised
            case .ghost: return p ? Ui.pressed : h ? Ui.hover : .clear
            }
        }()
        let edged = look == .secondary || look == .danger
        return configuration.label
            .background(bg, in: Shapes.control)
            .overlay { if edged { Shapes.control.strokeBorder(Ui.border, lineWidth: 1) } }
            .contentShape(Shapes.control)
            .opacity(enabled ? 1 : 0.45)
            .onHover { over = $0 }
            .scaleEffect(p ? 0.98 : 1)
            .animation(.snappy(duration: 0.15), value: p)
    }
}

/// A squircle icon button, tinted under the pointer. `label` is its tip, and what VoiceOver says.
struct IconBtn: View {
    var icon: String
    var label: String
    var tint: Color = Ui.ink
    var fill = false
    var size: CGFloat = 30
    var background: Color = .clear
    var action: () -> Void

    init(_ icon: String, _ label: String, tint: Color = Ui.ink, fill: Bool = false, size: CGFloat = 30, background: Color = .clear, action: @escaping () -> Void) {
        self.icon = icon; self.label = label; self.tint = tint; self.fill = fill; self.size = size; self.background = background; self.action = action
    }

    var body: some View {
        Button(action: action) {
            PhIcon(icon, size: (size * 0.6).rounded(), tint: tint, fill: fill).frame(width: size, height: size)
        }
        .buttonStyle(RoundPress(background: background))
        .help(label)
        .accessibilityLabel(label)
    }
}

struct RoundPress: ButtonStyle {
    var background: Color = .clear
    var shape = Squircle(9)
    @Environment(\.isEnabled) private var enabled
    @State private var over = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(configuration.isPressed ? Ui.pressed : over && enabled ? Ui.pressed.opacity(0.7) : background, in: shape)
            .contentShape(Rectangle())
            .onHover { over = $0 }
            .opacity(enabled ? 1 : 0.4)
    }
}

/// The message box's row: the field with one line in it and every button beside it are equally tall and
/// have the same corner.
enum ChatBox {
    static let side: CGFloat = 34
    static let icon: CGFloat = 18
    static var shape: Squircle { Shapes.container }
    static let line = EvenLine(font: Txt.bubble.nsFont, height: 20, ink: NSColor(Ui.ink))
    /// Over and under the words.
    static let inset: CGFloat = (side - 20) / 2
}

/// An icon on that row. One with a fill (Send) darkens under the pointer; the others light up.
struct ChatBoxButton: View {
    var icon: String
    var label: String
    var tint: Color = Ui.secondary
    var fill: Color?
    /// Beside a smaller field: as tall as that one, with its corner.
    var side = ChatBox.side
    var shape = ChatBox.shape
    var action: () -> Void

    init(_ icon: String, _ label: String, tint: Color = Ui.secondary, fill: Color? = nil, side: CGFloat = ChatBox.side, shape: Squircle = ChatBox.shape, action: @escaping () -> Void) {
        self.icon = icon; self.label = label; self.tint = tint; self.fill = fill; self.side = side; self.shape = shape; self.action = action
    }

    var body: some View {
        let face = Button(action: action) { PhIcon(icon, size: ChatBox.icon, tint: tint).frame(width: side, height: side) }
        Group {
            if let fill { face.buttonStyle(FilledPress(fill: fill, shape: shape)) } else { face.buttonStyle(RoundPress(shape: shape)) }
        }
        .help(label)
        .accessibilityLabel(label)
    }
}

private struct FilledPress: ButtonStyle {
    var fill: Color
    var shape: Squircle
    @State private var over = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background { shape.fill(fill).overlay { shape.fill(.black.opacity(configuration.isPressed ? 0.16 : over ? 0.08 : 0)) } }
            .contentShape(Rectangle())
            .onHover { over = $0 }
    }
}

extension View {
    /// No writing assistant from the system: its button floats over whatever is beside the caret. Where a
    /// document is written (a silicon’s mind) it stays.
    @ViewBuilder func noWritingTools(_ off: Bool = true) -> some View {
        if #available(macOS 15.0, *) { writingToolsBehavior(off ? .disabled : .automatic) } else { self }
    }
}

/// A row that lights up under the pointer and darkens when pressed, as a list's row does.
struct RowPress: ButtonStyle {
    var radius: CGFloat = 0
    @State private var over = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(configuration.isPressed ? Ui.pressed : over && enabled ? Ui.hover : .clear, in: Squircle(radius))
            .contentShape(Rectangle())
            .onHover { over = $0 }
    }
}

/// A press that only dims what is pressed (a picture, a word that is a link).
struct PlainPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.contentShape(Rectangle()).opacity(configuration.isPressed ? 0.7 : 1)
    }
}

/// Three bouncing dots: Beetle's "working" and "typing".
struct Dots: View {
    var color: Color = Ui.textMuted
    var dot: CGFloat = 6
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// Drawn from the clock, not from a repeating animation: one of those, started as a row comes
    /// on screen, also takes hold of the row's own place and sends the dots wandering.
    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: reduceMotion)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            HStack(spacing: 4) {
                ForEach(0..<3, id: \.self) { i in
                    let lift = reduceMotion ? 0.5 : Dots.lift(t - Double(i) * 0.16)
                    Circle().fill(color).frame(width: dot, height: dot)
                        .opacity(0.4 + 0.6 * lift).offset(y: -3 * lift)
                }
            }
        }
        .accessibilityLabel("Working")
    }

    /// Match the web and Android dots, peaking at 30% and resting after 60%.
    static func lift(_ t: Double) -> Double {
        let phase = t.truncatingRemainder(dividingBy: 1.3)
        let elapsed = phase < 0 ? phase + 1.3 : phase
        return elapsed < 0.78 ? 0.5 - 0.5 * cos(.pi * elapsed / 0.39) : 0
    }
}

/// A grouped list, as Silicon UI draws settings: a squircle card with hairlines between rows.
struct Card<Content: View>: View {
    @ViewBuilder var content: () -> Content

    var body: some View {
        VStack(spacing: 0) { content() }
            .frame(maxWidth: .infinity)
            .background(Ui.raised)
            .clipShape(Shapes.container)
            .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
    }
}

struct ListRow<Leading: View, Trailing: View>: View {
    var title: String
    var detail: String?
    var icon: String?
    var iconTint: Color = Ui.secondary
    var danger = false
    var chevron = false
    var divider = true
    var action: (() -> Void)?
    @ViewBuilder var leading: () -> Leading
    @ViewBuilder var trailing: () -> Trailing

    init(_ title: String, detail: String? = nil, icon: String? = nil, iconTint: Color = Ui.secondary, danger: Bool = false, chevron: Bool = false, divider: Bool = true,
         action: (() -> Void)? = nil, @ViewBuilder leading: @escaping () -> Leading = { EmptyView() }, @ViewBuilder trailing: @escaping () -> Trailing = { EmptyView() }) {
        self.title = title; self.detail = detail; self.icon = icon; self.iconTint = iconTint; self.danger = danger; self.chevron = chevron
        self.divider = divider; self.action = action; self.leading = leading; self.trailing = trailing
    }

    var body: some View {
        VStack(spacing: 0) {
            if let action { Button(action: action) { row }.buttonStyle(RowPress()) } else { row }
            if divider { Ui.borderSubtle.frame(height: 1).padding(.leading, 14) }
        }
    }

    private var row: some View {
        HStack(spacing: 12) {
            if Leading.self != EmptyView.self { leading() } else if let icon { PhIcon(icon, size: 18, tint: danger ? Ui.danger : iconTint) }
            VStack(alignment: .leading, spacing: 1) {
                Text(title).type(Txt.body.color(danger ? Ui.danger : Ui.ink))
                if let detail, !detail.isBlank { Text(detail).type(Txt.small) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            trailing()
            if chevron { PhIcon(Ph.caretRight, size: 16, tint: Ui.faint) }
        }
        .padding(.horizontal, 14).padding(.vertical, 8)
        .frame(minHeight: 44)
    }
}

struct SectionLabel: View {
    var text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text).type(Txt.small).frame(maxWidth: .infinity, alignment: .leading).padding(.leading, 4).padding(.top, 22).padding(.bottom, 8)
    }
}

/// A text field drawn as Silicon UI's: a muted squircle, no underline.
struct Field: View {
    @Binding var text: String
    var placeholder: String
    var icon: String?
    var mono = false
    var onSubmit: () -> Void = {}
    @FocusState private var focused: Bool

    init(_ text: Binding<String>, _ placeholder: String, icon: String? = nil, mono: Bool = false, onSubmit: @escaping () -> Void = {}) {
        _text = text; self.placeholder = placeholder; self.icon = icon; self.mono = mono; self.onSubmit = onSubmit
    }

    var body: some View {
        HStack(spacing: 8) {
            if let icon { PhIcon(icon, size: 16, tint: Ui.textMuted) }
            TextField("", text: $text, prompt: Text(placeholder).foregroundStyle(Ui.faint))
                .textFieldStyle(.plain)
                .type(mono ? Txt.mono.color(Ui.ink) : Txt.body)
                .tint(Ui.accent)
                .focused($focused)
                .onSubmit(onSubmit)
            if !text.isEmpty {
                Button { text = "" } label: { PhIcon(Ph.x, size: 12, tint: Ui.textMuted).frame(width: 18, height: 18) }
                    .buttonStyle(RoundPress())
                    .accessibilityLabel("Clear")
            }
        }
        .padding(.horizontal, 10).padding(.vertical, 5)
        .frame(minHeight: 32)
        .background(Ui.muted, in: Squircle(9))
        .overlay { Squircle(9).strokeBorder(focused ? Ui.accent.opacity(0.55) : .clear, lineWidth: 1.5) }
        .contentShape(Rectangle())
        .onTapGesture { focused = true }
    }
}

/// A pill of colour that says how something is: good, warn, bad or plain.
struct Badge: View {
    var text: String
    var tone: Ui.Tone?
    init(_ text: String, tone: Ui.Tone? = nil) { self.text = text; self.tone = tone }
    var body: some View {
        Text(text).type(Txt.tiny.color(tone?.ink ?? Ui.secondary))
            .padding(.horizontal, 8).padding(.vertical, 3)
            .background(tone?.tint ?? Ui.muted, in: Shapes.avatar)
    }
}

/// A page's empty state: a big quiet icon, a line, and what to do.
struct Empty<Action: View>: View {
    var icon: String
    var title: String
    var text: String?
    @ViewBuilder var action: () -> Action

    init(_ icon: String, _ title: String, _ text: String? = nil, @ViewBuilder action: @escaping () -> Action = { EmptyView() }) {
        self.icon = icon; self.title = title; self.text = text; self.action = action
    }

    var body: some View {
        VStack(spacing: 0) {
            PhIcon(icon, size: 26, tint: Ui.textMuted).frame(width: 56, height: 56).background(Ui.muted, in: Squircle(18))
            Text(title).type(Txt.title).multilineTextAlignment(.center).padding(.top, 16)
            if let text { Text(text).type(Txt.small).multilineTextAlignment(.center).padding(.top, 6) }
            if Action.self != EmptyView.self { action().padding(.top, 18) }
        }
        .frame(maxWidth: .infinity)
        .padding(32)
    }
}

/// A row of a sheet's menu.
struct SheetItem: View {
    var icon: String
    var title: String
    var detail: String?
    var danger = false
    var action: () -> Void

    init(_ icon: String, _ title: String, detail: String? = nil, danger: Bool = false, action: @escaping () -> Void) {
        self.icon = icon; self.title = title; self.detail = detail; self.danger = danger; self.action = action
    }

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                PhIcon(icon, size: 18, tint: danger ? Ui.danger : Ui.ink)
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).type(Txt.body.color(danger ? Ui.danger : Ui.ink))
                    if let detail { Text(detail).type(Txt.small) }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 12).padding(.vertical, 9)
        }
        .buttonStyle(RowPress(radius: 9))
    }
}

extension View {
    /// A sheet on the window as Beetle draws them: as tall as what is in it, up to a point.
    func beetleSheet<Item: Identifiable, Content: View>(item: Binding<Item?>, width: CGFloat = 420, @ViewBuilder content: @escaping (Item) -> Content) -> some View {
        sheet(item: item) { it in SheetBody(width: width) { content(it) } }
    }

    func beetleSheet<Content: View>(isPresented: Binding<Bool>, width: CGFloat = 420, @ViewBuilder content: @escaping () -> Content) -> some View {
        sheet(isPresented: isPresented) { SheetBody(width: width) { content() } }
    }
}

/// What a sheet holds, sized to it (up to most of a small screen, then it scrolls). Escape closes it.
struct SheetBody<Content: View>: View {
    var width: CGFloat = 420
    @ViewBuilder var content: () -> Content
    @State private var height: CGFloat = 200
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ScrollView {
            VStack(spacing: 0) { content() }
                .padding(.vertical, 18)
                .frame(maxWidth: .infinity)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height = $0 }
        }
        .scrollBounceBehavior(.basedOnSize)
        // A sheet covers the window's own toast: what Beetle says of a change made here shows here.
        .overlay { ToastHost(says: false) }
        .frame(width: width, height: min(640, max(90, height)))
        .background(Ui.background)
        .background { Button("") { dismiss() }.keyboardShortcut(.cancelAction).opacity(0).accessibilityHidden(true) }
    }
}

/// The top of a sheet: what it is, and the way out.
struct SheetTitle: View {
    var text: String
    var close: (() -> Void)?
    init(_ text: String, close: (() -> Void)? = nil) { self.text = text; self.close = close }

    var body: some View {
        HStack {
            Text(text).type(Txt.title)
            Spacer()
            if let close { IconBtn(Ph.x, "Close", tint: Ui.textMuted, size: 26, action: close) }
        }
        .padding(.horizontal, 20).padding(.bottom, 12)
    }
}

/// A switch as Silicon UI draws it, small enough for a row.
struct Toggler: View {
    var label: String
    @Binding var on: Bool
    init(_ label: String, on: Binding<Bool>) { self.label = label; _on = on }

    var body: some View {
        Toggle(label, isOn: $on).labelsHidden().toggleStyle(.switch).controlSize(.small).tint(Ui.accentFill)
    }
}

/// One choice of a few, side by side.
struct Segments<Value: Hashable>: View {
    var options: [(Value, String)]
    @Binding var chosen: Value
    /// As wide as there is room for, each as wide as the next.
    var fill = false
    @Namespace private var place

    init(_ options: [(Value, String)], _ chosen: Binding<Value>, fill: Bool = false) { self.options = options; _chosen = chosen; self.fill = fill }

    var body: some View {
        HStack(spacing: 2) {
            ForEach(options, id: \.0) { v, name in
                Button { withAnimation(.snappy(duration: 0.2)) { chosen = v } } label: {
                    Text(name).type(Txt.small.weight(chosen == v ? 550 : 450).color(chosen == v ? Ui.ink : Ui.secondary)).lineLimit(1)
                        .padding(.horizontal, 11).frame(maxWidth: fill ? .infinity : nil).frame(height: 26).contentShape(Rectangle())
                        .background { if chosen == v { Squircle(8).fill(Color(0xFFFFFF, 0x3F3F43)).shadow(color: .black.opacity(0.08), radius: 1.5, y: 0.5).matchedGeometryEffect(id: "on", in: place) } }
                }
                .buttonStyle(PlainPress())
                .accessibilityAddTraits(chosen == v ? .isSelected : [])
            }
        }
        .padding(2)
        .background(Ui.muted, in: Squircle(10))
    }
}

/// A page of the window: its name on top, what is on it in a readable column below.
struct PageBody<Content: View, Tools: View>: View {
    var title: String
    var detail: String?
    var back: (() -> Void)?
    var most: CGFloat = 720
    @ViewBuilder var tools: () -> Tools
    @ViewBuilder var content: () -> Content

    init(_ title: String, detail: String? = nil, most: CGFloat = 720, back: (() -> Void)? = nil, @ViewBuilder tools: @escaping () -> Tools = { EmptyView() }, @ViewBuilder content: @escaping () -> Content) {
        self.title = title; self.detail = detail; self.most = most; self.back = back; self.tools = tools; self.content = content
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                if let back { IconBtn(Ph.arrowLeft, "Back", action: back) }
                VStack(alignment: .leading, spacing: 0) {
                    Text(title).type(Txt.title).lineLimit(1)
                    if let detail { Text(detail).type(Txt.small).lineLimit(1) }
                }
                Spacer(minLength: 12)
                tools()
            }
            .padding(.horizontal, 16)
            .frame(height: Bar.height)
            .background(WindowDrag())
            ScrollView {
                VStack(alignment: .leading, spacing: 0) { content() }
                    .frame(maxWidth: most, alignment: .leading)
                    .padding(.horizontal, 28).padding(.top, 8).padding(.bottom, 40)
                    .frame(maxWidth: .infinity)
            }
        }
        .background(Ui.background)
    }
}

/// The strip along the top of the window, where its three buttons are.
enum Bar { static let height: CGFloat = 52 }

/// Where the window is dragged by: a bar with nothing under the pointer.
struct WindowDrag: NSViewRepresentable {
    final class Handle: NSView {
        override var mouseDownCanMoveWindow: Bool { true }
        override func mouseDown(with event: NSEvent) {
            if event.clickCount == 2 {
                // As a title bar does, by the person's own setting for it.
                switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") {
                case "Minimize": window?.performMiniaturize(nil)
                case "None": break
                default: window?.performZoom(nil)
                }
            } else { window?.performDrag(with: event) }
        }
    }
    func makeNSView(context: Context) -> NSView { Handle() }
    func updateNSView(_ v: NSView, context: Context) {}
}

/// Beetle's own question before the system's: what it is for, then yes or not now.
struct AskSheet: View {
    var icon: String
    var title: String
    var text: String
    var yes: String
    var fill = false
    var onYes: () -> Void
    var onNo: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            PhIcon(icon, size: 24, tint: Ui.accent, fill: fill).frame(width: 48, height: 48).background(Ui.accentSubtle, in: Squircle(16))
            Text(title).type(Txt.heading).multilineTextAlignment(.center).padding(.top, 14)
            Text(text).type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center).padding(.top, 6)
            Btn(yes, look: .accent, big: true, stretch: true, action: onYes).padding(.top, 20)
            Btn("Not now", look: .ghost, stretch: true, action: onNo).padding(.top, 6)
        }
        .padding(.horizontal, 24).padding(.vertical, 8)
    }
}

/// Before something that can't simply be put back: what happens, then the word for it or Cancel.
struct ConfirmSheet: View {
    var title: String
    var text: String
    var yes: String
    var danger = true
    var onYes: () -> Void
    var onNo: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(verbatim: title).type(Txt.title)
            Text(verbatim: text).type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true).padding(.top, 6)
            HStack(spacing: 8) {
                Spacer()
                Btn("Cancel", look: .secondary, action: onNo)
                Btn(yes, look: danger ? .danger : .accent, action: onYes).keyboardShortcut(.defaultAction)
            }
            .padding(.top, 20)
        }
        .padding(.horizontal, 20)
    }
}

/// Someone's picture: a silicon's photo or its creature on a wash of its own colour; a person's
/// photo or their initials on their tone (web/ui.js avatar).
struct Avatar: View {
    var who: Who
    var size: CGFloat = 40
    var group = false
    @State private var failed = false

    init(_ who: Who, size: CGFloat = 40, group: Bool = false) { self.who = who; self.size = size; self.group = group }

    var body: some View {
        ZStack {
            if let photo = who.photo, !failed {
                RemoteImage(photo, pixels: size * 2, onFail: { failed = true }) { fallback }
            } else {
                fallback
            }
        }
        .frame(width: size, height: size)
        .clipShape(Shapes.avatar)
        .overlay { Shapes.avatar.strokeBorder(Ui.ink.opacity(0.09), lineWidth: 1) }
        .onChange(of: who.photo) { failed = false }
        .accessibilityHidden(true)
    }

    @ViewBuilder private var fallback: some View {
        if group {
            let tone = toneOf(who.id.isBlank ? who.name : who.id)
            ZStack { tone.tint; PhIcon(Ph.usersThree, size: size * 0.45, tint: tone.ink, fill: true) }
        } else if who.isSilicon {
            CreatureFace(seed: who.creature)
        } else {
            let tone = toneOf(who.uuid ?? (who.id.isBlank ? who.name : who.id))
            ZStack {
                tone.tint
                Text(verbatim: initials(who.name.isBlank ? who.id : who.name))
                    .font(Font(Fonts.allo(size * 0.36, 500))).foregroundStyle(tone.ink)
            }
        }
    }
}

/// The toast, over everything.
struct ToastHost: View {
    var toast = Toast.shared
    /// Whether this one reads the words out (one host does: the app's own).
    var says = true

    var body: some View {
        VStack {
            Spacer()
            if let text = toast.text {
                HStack(spacing: 12) {
                    Text(text).type(Txt.label.color(.white)).multilineTextAlignment(.leading)
                    if let again = toast.again {
                        Button { toast.close(); again() } label: { Text(toast.label).type(Txt.label.weight(600).color(Color(hex: 0x9CC1FF))) }.buttonStyle(PlainPress())
                    }
                }
                .padding(.horizontal, 14).padding(.vertical, 9)
                .background(Ui.plate.opacity(0.97), in: Shapes.container)
                .shadow(color: .black.opacity(0.18), radius: 14, y: 4)
                .padding(.horizontal, 24).padding(.bottom, 84)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .allowsHitTesting(toast.again != nil)
        .onChange(of: toast.text) { _, new in if says, let new { NSAccessibility.post(element: NSApp as Any, notification: .announcementRequested, userInfo: [.announcement: new, .priority: NSAccessibilityPriorityLevel.medium.rawValue]) } }
    }
}

/// What the iPhone says with touch, a Mac says little: a trackpad's tick where a choice clicks into
/// place, and nothing else.
@MainActor
enum Feel {
    static func send() {}
    static func receive() {}
    static func mention() {}
    static func ting() {}
    static func tap() {}
    static func tick() { NSHapticFeedbackManager.defaultPerformer.perform(.alignment, performanceTime: .default) }
    static func success() {}
    static func warn() {}
}

// ---------- wide windows ----------

extension View {
    /// On a wide column what scrolls keeps a readable width in the
    /// middle, while the scrolling itself still reaches both edges.
    func readable(_ most: CGFloat = 680) -> some View { modifier(Readable(most: most)) }
}

private struct Readable: ViewModifier {
    var most: CGFloat
    @State private var width: CGFloat = 0

    func body(content: Content) -> some View {
        content
            .contentMargins(.horizontal, max(0, (width - most) / 2), for: .scrollContent)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }
}
