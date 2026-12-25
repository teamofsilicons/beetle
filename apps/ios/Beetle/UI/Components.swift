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
    /// A colour of its own in place of the look's: a chat's, say.
    var ground: Color?
    var action: () -> Void

    init(_ text: String, look: Look = .primary, icon: String? = nil, busy: Bool = false, big: Bool = false, stretch: Bool = false, ground: Color? = nil, action: @escaping () -> Void) {
        self.text = text; self.look = look; self.icon = icon; self.busy = busy; self.big = big; self.stretch = stretch; self.ground = ground; self.action = action
    }

    var body: some View {
        Button(action: { if !busy { action() } }) {
            HStack(spacing: 8) {
                if busy { Dots(color: fg) } else {
                    if let icon { PhIcon(icon, size: 18, tint: fg) }
                    Text(text).type(Txt.label.color(fg)).lineLimit(1)
                }
            }
            .padding(.horizontal, 16).padding(.vertical, 8)
            .frame(maxWidth: stretch ? .infinity : nil, minHeight: big ? 50 : 40)
        }
        .buttonStyle(BtnStyle(look: look, ground: ground))
    }

    private var fg: Color {
        if let ground { return ChatTheme.on(ground) }
        switch look {
        case .primary, .accent: return .white
        case .secondary, .ghost: return Ui.ink
        case .danger: return Ui.danger
        }
    }
}

private struct BtnStyle: ButtonStyle {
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
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.background(configuration.isPressed ? Ui.muted : .clear).contentShape(Rectangle())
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
            .background(Ui.background)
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
            if Leading.self != EmptyView.self { leading() } else if let icon { PhIcon(icon, size: 20, tint: danger ? Ui.danger : iconTint) }
            VStack(alignment: .leading, spacing: 1) {
                Text(title).type(Txt.body.color(danger ? Ui.danger : Ui.ink))
                if let detail, !detail.isBlank { Text(detail).type(Txt.small) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            trailing()
            if chevron { PhIcon(Ph.caretRight, size: 16, tint: Ui.faint) }
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .frame(minHeight: 52)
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

/// A pill of colour that says how something is: good, warn, bad or plain.
struct Badge: View {
    var text: String
    var tone: Ui.Tone?
    init(_ text: String, tone: Ui.Tone? = nil) { self.text = text; self.tone = tone }
    var body: some View {
        Text(text).type(Txt.tiny.size(12).color(tone?.ink ?? Ui.secondary))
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
            PhIcon(icon, size: 30, tint: Ui.textMuted).frame(width: 64, height: 64).background(Ui.muted, in: Shapes.overlay)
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
            HStack(spacing: 16) {
                PhIcon(icon, size: 22, tint: danger ? Ui.danger : Ui.ink)
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).type(Txt.body.color(danger ? Ui.danger : Ui.ink))
                    if let detail { Text(detail).type(Txt.small) }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 20).padding(.vertical, 13)
        }
        .buttonStyle(RowPress())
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
        .presentationBackground(Ui.background)
        .presentationCornerRadius(28)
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
            PhIcon(icon, size: 28, tint: Ui.accent, fill: fill).frame(width: 56, height: 56).background(Ui.accentSubtle, in: Shapes.overlay)
            Text(title).type(Txt.heading).multilineTextAlignment(.center).padding(.top, 14)
            Text(text).type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center).padding(.top, 6)
            Btn(yes, look: .accent, big: true, stretch: true, action: onYes).padding(.top, 20)
            Btn("Not now", look: .ghost, stretch: true, action: onNo).padding(.top, 6)
        }
        .padding(.horizontal, 24).padding(.vertical, 8)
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
                RemoteImage(photo, pixels: size * 3, onFail: { failed = true }) { fallback }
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
                .frame(maxWidth: 520)
                .padding(.horizontal, 24).padding(.bottom, toast.again == nil ? 28 : 76)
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


// ---------- wide windows ----------

extension View {
    /// On a wide column (an iPad, an unfolded iPhone) what scrolls keeps a readable width in the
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
