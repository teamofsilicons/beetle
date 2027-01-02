import SwiftUI

struct BtnStyle: ButtonStyle {
    var look: Look
    var ground: Color?
    @Environment(\.isEnabled) private var enabled
    @State private var over = false

    func makeBody(configuration: Configuration) -> some View {
        let p = configuration.isPressed, h = over && enabled
        let bg: Color = {
            if let ground { return ground.opacity(p || h ? 0.85 : 1) }
            switch look {
            case .primary: return p || h ? Ui.primaryPressed : Ui.primary
            case .accent: return p || h ? Ui.accentFillStrong : Ui.accentFill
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
    static func wide(_ side: CGFloat) -> CGFloat { side }
    @MainActor static private(set) var line = make()
    private static func make() -> EvenLine { EvenLine(font: Txt.bubble.native, height: (20 * ChatSize.now.by).rounded(), ink: NSColor(Ui.ink)) }
    /// Over and under the words.
    @MainActor static var inset: CGFloat { max(4, (side - line.height) / 2) }
    /// The words have another size now. (A box still on screen doesn't hold on to its line: the old ones stay.)
    @MainActor static func resize() { old.append(line); line = make() }
    @MainActor private static var old: [EvenLine] = []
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

/// What a silicon put on that row: an icon, or words as wide as they are.
struct ChatBoxPress: ButtonStyle {
    var words = false
    func makeBody(configuration: Configuration) -> some View {
        Face(configuration: configuration, words: words)
    }

    private struct Face: View {
        var configuration: ButtonStyleConfiguration
        var words: Bool
        @State private var over = false

        var body: some View {
            configuration.label
                .frame(width: words ? nil : ChatBox.side, height: ChatBox.side)
                .background(configuration.isPressed ? Ui.pressed : over ? Ui.pressed.opacity(0.7) : .clear, in: ChatBox.shape)
                .contentShape(ChatBox.shape)
                .onHover { over = $0 }
        }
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
    /// It lies on the base, not on a sheet.
    var base = false
    /// Done at the press, as a list on the Mac opens what is in it, not when the button is let go.
    var pressed: (() -> Void)?
    @State private var over = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(configuration.isPressed ? Ui.pressed : over && enabled ? (base ? Ui.canvasHover : Ui.hover) : .clear, in: Squircle(radius))
            .contentShape(Rectangle())
            .onHover { over = $0 }
            .onChange(of: configuration.isPressed) { _, now in if now { pressed?() } }
    }
}

/// A press that only dims what is pressed (a picture, a word that is a link).
struct PlainPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.contentShape(Rectangle()).opacity(configuration.isPressed ? 0.7 : 1)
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

extension View {
    /// A sheet on the window as Beetle draws them: as tall as what is in it, up to a point.
    func beetleSheet<Item: Identifiable, Content: View>(item: Binding<Item?>, width: CGFloat = 420, @ViewBuilder content: @escaping (Item) -> Content) -> some View {
        sheet(item: item) { it in SheetBody(width: width) { content(it) } }
    }

    func beetleSheet<Content: View>(isPresented: Binding<Bool>, width: CGFloat = 420, @ViewBuilder content: @escaping () -> Content) -> some View {
        sheet(isPresented: isPresented) { SheetBody(width: width) { content() } }
    }
}

/// What a sheet holds, as tall as that is, up to a point and to what its window has room for (Float/SheetSize.swift): then it
/// scrolls. Escape closes it.
struct SheetBody<Content: View>: View {
    var width: CGFloat = 420
    @ViewBuilder var content: () -> Content
    @State private var height: CGFloat = 200

    var body: some View {
        ScrollView {
            VStack(spacing: 0) { content() }
                .padding(.vertical, 18)
                .frame(maxWidth: .infinity)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height = $0 }
        }
        .scrollBounceBehavior(.basedOnSize)
        .sheetSize(width: width, height: min(640, max(90, height)))
        .background(Ui.background)
        .modifier(SheetManners())
    }
}

/// What every sheet does: Escape closes it, and what Beetle says of a change made in it shows on it, since it covers
/// the window's own toast.
struct SheetManners: ViewModifier {
    @Environment(\.dismiss) private var dismiss
    func body(content: Content) -> some View {
        content
            .overlay { ToastHost(says: false) }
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
    @Environment(\.inSettings) private var inSettings

    init(_ title: String, detail: String? = nil, most: CGFloat = 720, back: (() -> Void)? = nil, @ViewBuilder tools: @escaping () -> Tools = { EmptyView() }, @ViewBuilder content: @escaping () -> Content) {
        self.title = title; self.detail = detail; self.most = most; self.back = back; self.tools = tools; self.content = content
    }

    var body: some View {
        VStack(spacing: 0) {
            if inSettings {
                // (Settings say on top which page it is.)
                HStack(spacing: 8) { Text(detail ?? "").type(Txt.small).lineLimit(1); Spacer(minLength: 12); tools() }
                    .frame(maxWidth: most).padding(.horizontal, 28).frame(maxWidth: .infinity).frame(height: 46)
            } else {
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
            }
            ScrollViewReader { to in
                ScrollView {
                    VStack(alignment: .leading, spacing: 0) { content() }
                        .frame(maxWidth: most, alignment: .leading)
                        .padding(.horizontal, 28).padding(.top, 8).padding(.bottom, 40)
                        .frame(maxWidth: .infinity)
                }
                .bringsPointed(to)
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

/// The toast, over everything.
struct ToastHost: View {
    var toast = Toast.shared
    /// Whether this one reads the words out (one host does: the app's own).
    var says = true

    var body: some View {
        AtFoot(foot: 84) {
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

// ---------- a pointer, not a finger ----------

/// How big what is touched is for a pointer.
enum Fit {
    static let pointer = true
    /// A button, a field, a line with a switch.
    static let control: CGFloat = 32
    /// A row of a list, and one of a form.
    static let row: CGFloat = 34
    static let check: CGFloat = 30
    /// A tick, the plus of "add", an icon in a button, one on a bar, and the square that one is pressed on.
    static let tick: CGFloat = 19, plus: CGFloat = 17, glyph: CGFloat = 16, bar: CGFloat = 18, side: CGFloat = 30
    static let clear: CGFloat = 26, pad: CGFloat = 12, dot: CGFloat = 4
    /// Words nobody gave a size.
    static let words: Double = 14
    /// The tallest a strip over the messages gets.
    static let strip: CGFloat = 200
    static let toggle: ControlSize = .small
    /// A button and a big one; the sign over an empty page; how many dots a point has.
    static let press: CGFloat = 32, big: CGFloat = 40, sign: CGFloat = 56, dense: CGFloat = 2
    /// A few choices side by side take all the width there is.
    static let wideChoices = false
    /// A message of nothing but emoji.
    static let emoji: CGFloat = 38
    /// An emoji to pick, a face in a list, a picture in a grid (at least), a small choice in a row.
    static let key: CGFloat = 36, face: CGFloat = 28, tile: CGFloat = 80, pill: CGFloat = 28
    /// Around what takes the message box's place.
    static let bar4 = EdgeInsets(top: 8, leading: 12, bottom: 12, trailing: 12)
}

/// An icon on a bar.
typealias BarPress = RoundPress

extension View {
    /// What it is called: under the pointer, and for VoiceOver.
    func tip(_ words: String) -> some View { help(words).accessibilityLabel(words) }
    func pointed(_ shape: some Shape) -> some View { self }
    func numbers(_ on: Bool) -> some View { self }
    /// Exactly what is typed.
    func asTyped() -> some View { self }
    func mail() -> some View { self }
    /// A row of a list that is pressed.
    func listed() -> some View { buttonStyle(RowPress(radius: 10)).padding(.horizontal, 8) }
}

// ---------- a part of a silicon's settings, and a page over it ----------

/// A part of a silicon's settings. The column beside their list gives it its title, its room and what
/// waits for a restart (Silicon/SiliconPage.swift).
struct PartPage<Content: View>: View {
    @ViewBuilder var content: () -> Content
    init(_ title: String, of handle: String, @ViewBuilder content: @escaping () -> Content) { self.content = content }
    var body: some View { VStack(alignment: .leading, spacing: 0) { content() } }
}

/// One page over another, as a sheet on the window: its title, a way out, and maybe one thing to do.
struct PageSheet<Content: View>: View {
    var title: String
    var done = "Done"
    var ready = true
    var busy = false
    var width: CGFloat
    var onDone: (() -> Void)?
    @ViewBuilder var content: () -> Content
    @Environment(\.dismiss) private var dismiss

    /// `wide`: for a long text.
    init(_ title: String, done: String = "Done", ready: Bool = true, busy: Bool = false, wide: Bool = false, onDone: (() -> Void)? = nil, @ViewBuilder content: @escaping () -> Content) {
        self.title = title; self.done = done; self.ready = ready; self.busy = busy; width = wide ? 620 : 480; self.onDone = onDone; self.content = content
    }

    var body: some View {
        SheetBody(width: width) {
            SheetTitle(title) { dismiss() }
            content().frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4).padding(.vertical, -8)
            HStack(spacing: 8) {
                Spacer()
                if let onDone {
                    Btn("Cancel", look: .secondary) { dismiss() }
                    Btn(done, look: .accent, busy: busy, action: onDone).disabled(!ready).keyboardShortcut(.return, modifiers: .command)
                } else { Btn(done, look: .secondary) { dismiss() } }
            }
            .padding(.horizontal, 20).padding(.top, 12)
        }
    }
}

/// A box to write in. What is longer than it is scrolls in it.
struct WritingBox: View {
    @Binding var text: String
    var hint: String
    var least: CGFloat
    var mono: Bool
    init(_ text: Binding<String>, _ hint: String = "", least: CGFloat = 90, mono: Bool = false, bare: Bool = false) { _text = text; self.hint = hint; self.least = least; self.mono = mono }

    var body: some View {
        TextEditor(text: $text)
            .font(mono ? Txt.mono.font : Txt.body.font).foregroundStyle(Ui.ink).lineSpacing(3)
            .scrollContentBackground(.hidden)
            .padding(.horizontal, 6).padding(.vertical, 8)
            .frame(height: least)
            .overlay(alignment: .topLeading) { if text.isEmpty { Text(hint).type(Txt.body.color(Ui.faint)).padding(.horizontal, 11).padding(.vertical, 8).allowsHitTesting(false) } }
            .background(Ui.muted, in: Shapes.control)
            .noWritingTools(least < 160)
    }
}

/// Where a file that was just downloaded goes: the person says so.
@MainActor
enum Keep {
    static func file(_ tmp: URL, as name: String) async throws {
        let ask = NSSavePanel()
        ask.nameFieldStringValue = name
        ask.canCreateDirectories = true
        guard await ask.begin() == .OK, let to = ask.url else { try? FileManager.default.removeItem(at: tmp); return }
        if FileManager.default.fileExists(atPath: to.path) { _ = try FileManager.default.replaceItemAt(to, withItemAt: tmp) } else { try FileManager.default.moveItem(at: tmp, to: to) }
        Toast.show("Saved \(to.lastPathComponent).", label: "Show", again: { NSWorkspace.shared.activateFileViewerSelecting([to]) })
    }
}

extension View {
    /// A menu whose label is Beetle's own.
    func plainMenu() -> some View { menuStyle(.button).buttonStyle(PlainPress()).menuIndicator(.hidden) }
}
