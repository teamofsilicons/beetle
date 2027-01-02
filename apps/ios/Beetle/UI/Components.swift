import SwiftUI

/// A press on a picture, or on words that are a link.
typealias PlainPress = PlainButtonStyle

struct BtnStyle: ButtonStyle {
    var look: Look
    var ground: Color?
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        let p = configuration.isPressed
        let bg: Color = {
            if let ground { return ground.opacity(p ? 0.8 : 1) }
            switch look {
            case .primary: return p ? Color(hex: 0x0D0D0D) : Ui.primary
            case .accent: return p ? Ui.accentStrong : Ui.accent
            case .secondary, .danger: return p ? Ui.pressed : Ui.background
            case .ghost: return p ? Ui.pressed : .clear
            }
        }()
        let edged = look == .secondary || look == .danger
        return configuration.label
            .background(bg, in: Shapes.control)
            .overlay { if edged { Shapes.control.strokeBorder(Ui.border, lineWidth: 1) } }
            .contentShape(Shapes.control)
            .opacity(enabled ? 1 : 0.45)
            .scaleEffect(p ? 0.98 : 1)
            .animation(.snappy(duration: 0.15), value: p)
    }
}

/// A round icon button with a soft pressed state. `label` is what VoiceOver says.
struct IconBtn: View {
    var icon: String
    var label: String
    var tint: Color = Ui.ink
    var fill = false
    var size: CGFloat = 40
    var background: Color = .clear
    var action: () -> Void

    init(_ icon: String, _ label: String, tint: Color = Ui.ink, fill: Bool = false, size: CGFloat = 40, background: Color = .clear, action: @escaping () -> Void) {
        self.icon = icon; self.label = label; self.tint = tint; self.fill = fill; self.size = size; self.background = background; self.action = action
    }

    var body: some View {
        Button(action: action) {
            PhIcon(icon, size: size * 0.5, tint: tint, fill: fill).frame(width: size, height: size)
        }
        .buttonStyle(RoundPress(background: background))
        .accessibilityLabel(label)
    }
}

struct RoundPress: ButtonStyle {
    var background: Color = .clear
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(configuration.isPressed ? Ui.pressed : background, in: Circle())
            .contentShape(Circle())
            .opacity(enabled ? 1 : 0.4)
    }
}

/// A row that darkens under the finger, as a list's row does.
struct RowPress: ButtonStyle {
    var radius: CGFloat = 0
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.background(configuration.isPressed ? Ui.pressed : .clear, in: Squircle(radius)).contentShape(Rectangle())
    }
}

/// A text field drawn as Silicon UI's: a muted squircle, no underline.
struct Field: View {
    @Binding var text: String
    var placeholder: String
    var icon: String?
    var submit: SubmitLabel = .done
    var onSubmit: () -> Void = {}

    init(_ text: Binding<String>, _ placeholder: String, icon: String? = nil, submit: SubmitLabel = .done, onSubmit: @escaping () -> Void = {}) {
        _text = text; self.placeholder = placeholder; self.icon = icon; self.submit = submit; self.onSubmit = onSubmit
    }

    var body: some View {
        HStack(spacing: 8) {
            if let icon { PhIcon(icon, size: 18, tint: Ui.textMuted) }
            TextField("", text: $text, prompt: Text(placeholder).foregroundStyle(Ui.faint))
                .type(Txt.body)
                .tint(Ui.accent)
                .autocorrectionDisabled()
                .submitLabel(submit)
                .onSubmit(onSubmit)
            if !text.isEmpty {
                Button { text = "" } label: { PhIcon(Ph.x, size: 14, tint: Ui.textMuted).frame(width: 24, height: 24) }
                    .accessibilityLabel("Clear")
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 9)
        .frame(minHeight: 40)
        .background(Ui.muted, in: Shapes.control)
    }
}

extension View {
    /// A sheet from the bottom as Beetle draws them: white, as tall as what is in it, a small handle.
    func beetleSheet<Item: Identifiable, Content: View>(item: Binding<Item?>, @ViewBuilder content: @escaping (Item) -> Content) -> some View {
        sheet(item: item) { it in SheetBody { content(it) } }
    }

    func beetleSheet<Content: View>(isPresented: Binding<Bool>, @ViewBuilder content: @escaping () -> Content) -> some View {
        sheet(isPresented: isPresented) { SheetBody { content() } }
    }
}

extension EnvironmentValues {
    /// The page lies on a sheet beside the list (an iPad): it is white, and its cards have only their edge. Alone on the screen a page
    /// made of cards is the base itself.
    @Entry var onPaper = false
}

extension View {
    /// What a page made of cards, or of rows, lies on.
    func ground() -> some View { modifier(Ground()) }

    /// What comes up from below: a white sheet with the edge and the corners every sheet has.
    func paperSheet() -> some View {
        presentationBackground { Ui.background.overlay { Shapes.container.strokeBorder(Ui.sheetEdge) }.ignoresSafeArea() }.presentationCornerRadius(Ui.rContainer)
    }
}

private struct Ground: ViewModifier {
    @Environment(\.onPaper) private var paper
    func body(content: Content) -> some View { content.background(paper ? Ui.background : Ui.canvas) }
}

private extension View {
    /// Where a sheet is a card in the middle (an iPad), as tall as what is in it: iOS takes no detents there.
    @ViewBuilder func cardFits() -> some View {
        if #available(iOS 18, *) { presentationSizing(.form.fitted(horizontal: false, vertical: true)) } else { self }
    }
}

/// What a sheet holds, sized to it (up to most of the screen, then it scrolls).
struct SheetBody<Content: View>: View {
    /// Told how tall it is, by a `SheetHost`, which then sizes the sheet itself.
    var sized: ((CGFloat) -> Void)?
    @ViewBuilder var content: () -> Content
    @State private var height: CGFloat = 320

    var body: some View {
        ScrollView {
            VStack(spacing: 0) { content() }
                .padding(.top, 22).padding(.bottom, 12)
                .frame(maxWidth: .infinity)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height = $0; sized?($0) }
        }
        .scrollBounceBehavior(.basedOnSize)
        // A sheet covers the app's own toast: what Beetle says of a change made here shows here.
        .overlay { ToastHost(says: false) }
        .presentationDetents([.height(max(120, height))])
        .cardFits()
        .presentationDragIndicator(.visible)
        .paperSheet()
    }
}

/// A `SheetBody` put up from UIKit, over whatever is in front. There iOS does not read the height a
/// SwiftUI sheet asks for (it came up as tall as the screen), so UIKit is told.
final class SheetHost: UIHostingController<AnyView> {
    private var height: CGFloat = 320

    init<Content: View>(@ViewBuilder content: @escaping () -> Content) {
        super.init(rootView: AnyView(EmptyView()))
        rootView = AnyView(SheetBody(sized: { [weak self] in self?.fit($0) }, content: content).preferredColorScheme(.light).tint(Ui.accent))
        view.backgroundColor = UIColor(Ui.background)
        modalPresentationStyle = .formSheet
        sheetPresentationController?.detents = [.custom { [weak self] room in min(room.maximumDetentValue, self?.height ?? 320) }]
        sheetPresentationController?.prefersGrabberVisible = true
        sheetPresentationController?.preferredCornerRadius = 28
    }

    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

    private func fit(_ h: CGFloat) {
        guard abs(h - height) > 0.5 else { return }
        height = max(120, h)
        preferredContentSize = CGSize(width: 480, height: height)
        sheetPresentationController?.animateChanges { sheetPresentationController?.invalidateDetents() }
    }
}

/// The toast, over everything.
struct ToastHost: View {
    var toast = Toast.shared
    /// Whether this one reads the words out (one host does: the app's own).
    var says = true

    var body: some View {
        AtFoot(foot: toast.again == nil ? 28 : 76, most: 520) {
            if let text = toast.text {
                HStack(spacing: 14) {
                    Text(text).type(Txt.label.color(.white)).multilineTextAlignment(toast.again == nil ? .center : .leading)
                        .accessibilityAddTraits(.isStaticText)
                    if toast.again != nil {
                        Button { Feel.tap(); toast.retry() } label: {
                            Text(toast.label).type(Txt.label.color(.white).weight(650)).underline().fixedSize().contentShape(Rectangle().inset(by: -10))
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 16).padding(.vertical, 11)
                .background(Ui.primary.opacity(0.94), in: Shapes.container)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        // Only its button is pressed: what is under the words still is.
        .allowsHitTesting(toast.again != nil)
        .onChange(of: toast.text) { _, new in if says, let new { UIAccessibility.post(notification: .announcement, argument: new) } }
    }
}

/// How Beetle feels in the hand: small haptic shapes, played as touch feedback (the phone's own
/// setting turns them down or off).
@MainActor
enum Feel {
    private static let light = UIImpactFeedbackGenerator(style: .light)
    private static let soft = UIImpactFeedbackGenerator(style: .soft)
    private static let rigid = UIImpactFeedbackGenerator(style: .rigid)
    private static let heavy = UIImpactFeedbackGenerator(style: .heavy)
    private static let picker = UISelectionFeedbackGenerator()

    private static func then(_ seconds: Double, _ run: @escaping @MainActor () -> Void) {
        Task { @MainActor in try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000)); run() }
    }

    /// A message leaves: a short rise into a click.
    static func send() { soft.impactOccurred(intensity: 0.4); then(0.04) { rigid.impactOccurred(intensity: 0.8) } }
    /// A reply lands in the chat on screen: two soft ticks.
    static func receive() { light.impactOccurred(intensity: 0.5); then(0.07) { light.impactOccurred(intensity: 0.35) } }
    /// Someone named the carbon (@-mention): a low thud.
    static func mention() { heavy.impactOccurred(intensity: 0.8); then(0.06) { light.impactOccurred(intensity: 0.4) } }
    /// A silicon starts on it, or news from the phone tools.
    static func ting() { soft.impactOccurred(intensity: 0.6) }
    /// A plain press: a button that does something at once.
    static func tap() { rigid.impactOccurred(intensity: 0.55) }
    /// Moving through choices ("/" and "@" lists, a picker): the lightest tick.
    static func tick() { picker.selectionChanged() }
    static func success() { UINotificationFeedbackGenerator().notificationOccurred(.success) }
    static func warn() { UINotificationFeedbackGenerator().notificationOccurred(.warning) }
}

// ---------- a finger, not a pointer ----------

/// How big what is touched is for a finger.
enum Fit {
    static let pointer = false
    /// A button, a field, a line with a switch.
    static let control: CGFloat = 44
    /// A row of a list, and one of a form.
    static let row: CGFloat = 46
    static let check: CGFloat = 40
    /// A tick, the plus of "add", an icon in a button, one on a bar, and the square that one is pressed on.
    static let tick: CGFloat = 23, plus: CGFloat = 20, glyph: CGFloat = 18, bar: CGFloat = 21, side: CGFloat = 44
    static let clear: CGFloat = 32, pad: CGFloat = 14, dot: CGFloat = 5
    /// Words nobody gave a size.
    static let words: Double = 15
    /// The tallest a strip over the messages gets.
    static let strip: CGFloat = 160
    static let toggle: ControlSize = .regular
    /// A button and a big one; the sign over an empty page; how many dots a point has.
    static let press: CGFloat = 44, big: CGFloat = 50, sign: CGFloat = 64, dense: CGFloat = 3
    /// A few choices side by side take all the width there is.
    static let wideChoices = true
    /// A message of nothing but emoji.
    static let emoji: CGFloat = 44
    /// An emoji to pick, a face in a list, a picture in a grid (at least), a small choice in a row.
    static let key: CGFloat = 44, face: CGFloat = 36, tile: CGFloat = 104, pill: CGFloat = 32
    /// Around what takes the message box's place.
    static let bar4 = EdgeInsets(top: 8, leading: 6, bottom: 8, trailing: 6)
}

/// A button that opens a few lines to choose from, as what both apps share says them.
struct ChoiceMenu<Label: View>: View {
    var name: String
    var groups: @MainActor () -> [[MenuLine]]
    @ViewBuilder var label: () -> Label

    init(_ name: String, up: Bool = false, _ groups: @escaping @MainActor () -> [[MenuLine]], @ViewBuilder label: @escaping () -> Label) { self.name = name; self.groups = groups; self.label = label }

    var body: some View {
        Menu {
            let all = groups()
            ForEach(all.indices, id: \.self) { i in
                Section { ForEach(all[i].indices, id: \.self) { j in ChoiceLine(line: all[i][j]) } }
            }
        } label: { label() }
        .accessibilityLabel(name)
    }
}

private struct ChoiceLine: View {
    var line: MenuLine
    var body: some View {
        // (A switch in a menu is a line with a tick.)
        if let on = line.on { Toggle(isOn: Binding { on } set: { _ in Feel.tick(); line.run() }) { words } } else {
            Button(role: line.danger ? .destructive : nil) { Feel.tap(); line.run() } label: {
                words
                if let icon = line.icon { ChatGlyph.image(icon) }
            }
        }
    }
    @ViewBuilder private var words: some View {
        Text(verbatim: line.title)
        if let detail = line.detail { Text(verbatim: detail) }
    }
}

/// An icon on a bar.
struct BarPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { configuration.label.opacity(configuration.isPressed ? 0.5 : 1).contentShape(Rectangle()).hoverEffect(.highlight) }
}

extension View {
    /// What it is called: for VoiceOver (and on a Mac also under the pointer).
    func tip(_ words: String) -> some View { accessibilityLabel(words) }
    /// Lights up under an iPad's pointer, in its own shape.
    func pointed(_ shape: some Shape) -> some View { contentShape(.hoverEffect, shape).hoverEffect(.highlight) }
    func numbers(_ on: Bool) -> some View { keyboardType(on ? .decimalPad : .default) }
    func plainMenu() -> some View { self }
    /// Exactly what is typed.
    func asTyped() -> some View { textInputAutocapitalization(.never) }
    func mail() -> some View { keyboardType(.emailAddress).textContentType(.emailAddress) }
    /// A row of a list that is pressed.
    func listed() -> some View { buttonStyle(RowPress()) }
}

/// A few choices side by side, one of them picked.
struct Segments<Value: Hashable>: View {
    var options: [(Value, String)]
    @Binding var chosen: Value
    var fill = false

    init(_ options: [(Value, String)], _ chosen: Binding<Value>, fill: Bool = false) { self.options = options; _chosen = chosen; self.fill = fill }

    var body: some View {
        PhoneSegmented(options: options.enumerated().map { ("\($0.offset)", $0.element.1) }, picked: options.firstIndex { $0.0 == chosen }.map { "\($0)" } ?? "", stretch: fill) { at in
            if let i = Int(at), options.indices.contains(i) { chosen = options[i].0 }
        }
    }
}

// ---------- a part of a silicon's settings, and a page over it ----------

/// A part of a silicon's settings as a page of its own, with what waits for a restart on top.
struct PartPage<Content: View>: View {
    var title: String
    var handle: String
    @ViewBuilder var content: () -> Content
    init(_ title: String, of handle: String, @ViewBuilder content: @escaping () -> Content) { self.title = title; self.handle = handle; self.content = content }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if let spec = Beetle.repo.silicon(handle) { SiliconApplyBar(spec: spec).padding(.top, 8) }
                content()
            }
            .padding(.horizontal, 14).padding(.bottom, 32)
        }
        .ground()
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// One page over another: its title, a way out, and maybe one thing to do.
struct PageSheet<Content: View>: View {
    var title: String
    var done = "Done"
    var ready = true
    var busy = false
    var onDone: (() -> Void)?
    @ViewBuilder var content: () -> Content
    @Environment(\.dismiss) private var dismiss

    /// `wide`: for a long text, on a Mac.
    init(_ title: String, done: String = "Done", ready: Bool = true, busy: Bool = false, wide: Bool = false, onDone: (() -> Void)? = nil, @ViewBuilder content: @escaping () -> Content) {
        self.title = title; self.done = done; self.ready = ready; self.busy = busy; self.onDone = onDone; self.content = content
    }

    var body: some View {
        NavigationStack {
            ScrollView { content().frame(maxWidth: .infinity, alignment: .leading) }
                .background(Ui.background)
                .scrollDismissesKeyboard(.interactively)
                .navigationTitle(title).navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        if busy { ProgressView() } else { Button(done) { if let onDone { onDone() } else { dismiss() } }.disabled(!ready) }
                    }
                    if onDone != nil { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
                }
        }
        .tint(Ui.accent)
        .overlay { ToastHost(says: false) }
    }
}

/// A box to write in, as long as what is written. `bare`: with no ground of its own.
struct WritingBox: View {
    @Binding var text: String
    var hint: String
    var least: CGFloat
    var mono: Bool
    var bare: Bool
    init(_ text: Binding<String>, _ hint: String = "", least: CGFloat = 90, mono: Bool = false, bare: Bool = false) { _text = text; self.hint = hint; self.least = least; self.mono = mono; self.bare = bare }

    var body: some View {
        TextField("", text: $text, prompt: Text(hint).foregroundStyle(Ui.faint), axis: .vertical)
            .font(mono ? Txt.mono.font : Txt.body.font).foregroundStyle(Ui.ink).tint(Ui.accent).lineSpacing(3)
            .autocorrectionDisabled().textInputAutocapitalization(mono ? .never : .sentences)
            .padding(bare ? 0 : 12)
            .frame(maxWidth: .infinity, minHeight: least, alignment: .topLeading)
            .background { if !bare { Shapes.control.fill(Ui.muted) } }
    }
}

/// Where a file that was just downloaded goes: the share sheet has it (Save to Files, AirDrop, another app).
@MainActor
enum Keep {
    static func file(_ tmp: URL, as name: String) async throws {
        let to = ChatFiles.place(named: name)
        try? FileManager.default.removeItem(at: to)
        try FileManager.default.moveItem(at: tmp, to: to)
        guard let top = Open.top() else { return }
        let share = UIActivityViewController(activityItems: [to], applicationActivities: nil)
        if let p = share.popoverPresentationController {
            p.sourceView = top.view
            p.sourceRect = CGRect(x: top.view.bounds.maxX - 40, y: 60, width: 1, height: 1)
        }
        top.present(share, animated: true)
    }
}
