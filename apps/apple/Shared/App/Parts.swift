import SwiftUI

// What Beetle's pages are made of, the same on an iPhone, an iPad and a Mac. How big each is comes from
// `Fit`, and how it answers a press or a pointer from the app's own button styles (each app's Components.swift).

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
                    if let icon { PhIcon(icon, size: Fit.glyph, tint: fg) }
                    Text(text).type(Txt.label.color(fg)).lineLimit(1)
                }
            }
            .padding(.horizontal, Fit.pointer ? (big ? 18 : 13) : 16).padding(.vertical, Fit.pointer ? 6 : 8)
            .frame(maxWidth: stretch ? .infinity : nil, minHeight: big ? Fit.big : Fit.press)
        }
        .buttonStyle(BtnStyle(look: look, ground: ground))
    }

    private var fg: Color {
        if let ground { return ChatTheme.on(ground) }
        switch look {
        case .primary: return Ui.onPrimary
        case .accent: return .white
        case .secondary, .ghost: return Ui.ink
        case .danger: return Ui.danger
        }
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
            .overlay { Shapes.container.strokeBorder(Ui.sheetEdge, lineWidth: 1) }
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
            if Leading.self != EmptyView.self { leading() } else if let icon { PhIcon(icon, size: Fit.pointer ? 18 : 20, tint: danger ? Ui.danger : iconTint) }
            VStack(alignment: .leading, spacing: 1) {
                Text(title).type(Txt.body.color(danger ? Ui.danger : Ui.ink))
                if let detail, !detail.isBlank { Text(detail).type(Txt.small).fixedSize(horizontal: false, vertical: true) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            trailing()
            if chevron { PhIcon(Ph.caretRight, size: 16, tint: Ui.faint) }
        }
        .padding(.horizontal, 14).padding(.vertical, 8)
        .frame(minHeight: Fit.pointer ? 44 : 48)
        // As tall as its words need: in a card with other rows it was squeezed to the least.
        .fixedSize(horizontal: false, vertical: true)
    }
}

struct SectionLabel: View {
    var text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text).type(Txt.small).frame(maxWidth: .infinity, alignment: .leading).padding(.leading, 4).padding(.top, Fit.pointer ? 22 : 18).padding(.bottom, Fit.pointer ? 8 : 6)
    }
}

/// A pill of colour that says how something is: good, warn, bad or plain.
struct Badge: View {
    var text: String
    var tone: Ui.Tone?
    init(_ text: String, tone: Ui.Tone? = nil) { self.text = text; self.tone = tone }
    var body: some View {
        Text(text).type(Txt.tiny.size(Fit.pointer ? 11 : 12).color(tone?.ink ?? Ui.secondary))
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
            PhIcon(icon, size: Fit.pointer ? 26 : 30, tint: Ui.textMuted).frame(width: Fit.sign, height: Fit.sign).background(Ui.muted, in: Squircle(Fit.pointer ? 18 : 22))
            Text(title).type(Txt.title).multilineTextAlignment(.center).padding(.top, 16)
            if let text { Text(text).type(Txt.small).multilineTextAlignment(.center).padding(.top, 6) }
            if Action.self != EmptyView.self { action().padding(.top, 18) }
        }
        .frame(maxWidth: .infinity)
        .padding(32)
    }
}

/// How a row of a sheet's menu looks.
struct SheetLine: View {
    var icon: String
    var title: String
    var detail: String?
    var danger = false
    init(_ icon: String, _ title: String, detail: String? = nil, danger: Bool = false) { self.icon = icon; self.title = title; self.detail = detail; self.danger = danger }

    var body: some View {
        HStack(spacing: Fit.pointer ? 12 : 16) {
            PhIcon(icon, size: Fit.pointer ? 18 : 22, tint: danger ? Ui.danger : Ui.ink)
            VStack(alignment: .leading, spacing: 1) {
                Text(title).type(Txt.body.color(danger ? Ui.danger : Ui.ink))
                if let detail { Text(detail).type(Txt.small) }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, Fit.pointer ? 12 : 20).padding(.vertical, Fit.pointer ? 9 : 13)
        .contentShape(Rectangle())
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
        Button(action: action) { SheetLine(icon, title, detail: detail, danger: danger) }
        .buttonStyle(RowPress(radius: Fit.pointer ? 9 : 0))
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
            PhIcon(icon, size: Fit.pointer ? 24 : 28, tint: Ui.accent, fill: fill).frame(width: Fit.sign - 8, height: Fit.sign - 8).background(Ui.accentSubtle, in: Squircle(Fit.pointer ? 16 : 22))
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
                RemoteImage(photo, pixels: size * Fit.dense, onFail: { failed = true }) { fallback }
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

/// An organization's picture, in the shape of a face. Without a picture it is the first letter of its name on a colour of its own.
struct OrgMark: View {
    var id: String
    var name: String
    var logo: String?
    var size: CGFloat = 40
    @State private var failed = false

    init(_ space: Space, size: CGFloat = 40) { id = space.orgId ?? space.name; name = space.name; logo = space.logo; self.size = size }
    init(id: String, name: String, logo: String?, size: CGFloat = 40) { self.id = id; self.name = name; self.logo = logo; self.size = size }

    /// The same squircle as a face: one with a bend on only a part of the side looks like a plain square when it is small.
    private var shape: Squircle { Shapes.avatar }
    var body: some View {
        ZStack {
            if let logo, !failed { RemoteImage(logo, pixels: size * Fit.dense, onFail: { failed = true }) { letter } } else { letter }
        }
        .frame(width: size, height: size)
        .clipShape(shape)
        .overlay { shape.strokeBorder(Ui.ink.opacity(0.09), lineWidth: 1) }
        .onChange(of: logo) { failed = false }
        .accessibilityHidden(true)
    }

    private var letter: some View {
        let tone = toneOf(id)
        return ZStack { tone.tint; Text(verbatim: String(name.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased()).font(Font(Fonts.allo(size * 0.48, 600))).foregroundStyle(tone.ink) }
    }
}

/// An account: the person's photo, and in an organization its mark on the corner. Two accounts of one person look alike otherwise.
struct AccountFace: View {
    var who: Who
    var space: Space
    var size: CGFloat = 40
    /// What is behind it: the mark is set off from the photo with it.
    var ground: Color = Ui.raised

    init(_ a: AccountHere, size: CGFloat = 40, ground: Color = Ui.raised) { who = a.who; space = a.space; self.size = size; self.ground = ground }
    init(_ who: Who, _ space: Space, size: CGFloat = 40, ground: Color = Ui.raised) { self.who = who; self.space = space; self.size = size; self.ground = ground }

    var body: some View {
        Avatar(who, size: size)
            .overlay(alignment: .bottomTrailing) {
                if space.organization {
                    let mark = (size * 0.5).rounded()
                    OrgMark(space, size: mark).padding(1.5).background(ground, in: Shapes.avatar).offset(x: mark * 0.3, y: mark * 0.24)
                }
            }
    }
}

/// How many are unread, on the accent.
struct CountBadge: View {
    var n: Int
    init(_ n: Int) { self.n = n }
    var body: some View {
        Text(verbatim: n > 99 ? "99+" : "\(n)").type(Txt.tiny.color(.white).weight(600)).monospacedDigit()
            .padding(.horizontal, 6).frame(minWidth: 20, minHeight: 20).background(Ui.accentFill, in: Capsule()).accessibilityLabel("\(n) unread")
    }
}

/// One line of a menu that a button opens (`ChoiceMenu`, which each app draws as its menus are).
struct MenuLine {
    var title: String
    var detail: String?
    var icon: String?
    /// One of a few, of which one is chosen: that one has a tick.
    var on: Bool?
    var danger = false
    var run: @MainActor () -> Void

    init(_ title: String, detail: String? = nil, icon: String? = nil, on: Bool? = nil, danger: Bool = false, run: @escaping @MainActor () -> Void) {
        self.title = title; self.detail = detail; self.icon = icon; self.on = on; self.danger = danger; self.run = run
    }
}

/// A switch on a row, its name said but not shown.
struct Toggler: View {
    var label: String
    @Binding var on: Bool
    init(_ label: String, on: Binding<Bool>) { self.label = label; _on = on }

    var body: some View { Toggle(label, isOn: $on).labelsHidden().toggleStyle(.switch).controlSize(Fit.toggle).tint(Ui.accentFill) }
}

// ---------- wide windows ----------

extension View {
    /// On a wide column (an iPad, a Mac's window) what scrolls keeps a readable width in the middle,
    /// while the scrolling itself still reaches both edges.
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
