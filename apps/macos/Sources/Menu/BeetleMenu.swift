import AppKit
import SwiftUI

// Beetle's own menu: what can be done with something. The system's draws a row of emoji as one blue box with a tick,
// and has no room for Beetle's icons. To use it, say what is in it and where it comes from:
//
//   BeetleMenu(faces: […], groups: [[.init("Reply", Ph.arrowBendUpLeft) { … }], …]).open(.pointer, over: window)
//   row.beetleMenu { BeetleMenu(groups: …) }                  a right click on a view
//   BeetleMenuButton { BeetleMenu(…) } label: { open in … }   a button that opens one as it is pressed
//
// How it is drawn and what it hears is in BeetleMenuPanel.swift.

struct BeetleMenu {
    /// One line: what it does, in Beetle's words, with its icon. `danger`: it can't be put back.
    struct Line {
        var title: String
        var icon: String?
        var danger = false
        /// One of a few, of which one is chosen: that one has a tick.
        var on: Bool?
        /// Somebody's picture in place of the icon, and what is said of them under their name.
        var who: Who?
        var detail: String?
        /// The organization this is somebody's account in: its mark is on their picture.
        var space: Space?
        /// How many are unread there, and that it is muted: at the end of the line.
        var count = 0
        var hushed = false
        var run: @MainActor () -> Void

        init(_ title: String, _ icon: String? = nil, danger: Bool = false, run: @escaping @MainActor () -> Void) {
            self.title = title; self.icon = icon; self.danger = danger; self.run = run
        }
        /// An account of this Mac.
        init(_ title: String, _ who: Who, _ space: Space, detail: String?, on: Bool? = nil, count: Int = 0, hushed: Bool = false, run: @escaping @MainActor () -> Void) {
            self.title = title; self.who = who; self.space = space; self.detail = detail; self.on = on; self.count = count; self.hushed = hushed; self.run = run
        }
        /// Somebody to choose.
        init(_ who: Who, detail: String? = nil, on: Bool, run: @escaping @MainActor () -> Void) {
            title = who.label; self.who = who; self.detail = detail; self.on = on; self.run = run
        }
    }

    /// One in the row at the top: an emoji, `on` when it is given already, or the icon that leads to all the others.
    struct Face {
        var emoji = ""
        var icon: String?
        /// What VoiceOver says, and what shows when the pointer rests on it.
        var says: String
        var on = false
        var run: @MainActor () -> Void
    }

    var faces: [Face] = []
    /// Lines that belong together, with a thin line between one group and the next. Empty ones are left out.
    var groups: [[Line]] = []

    var lines: [Line] { groups.flatMap { $0 } }
    var isEmpty: Bool { faces.isEmpty && lines.isEmpty }

    enum Place {
        /// Where the pointer is.
        case pointer
        /// Under a button, which lies here on the screen, or over it where there is no room; with `up` over it first. `right`:
        /// their right sides are in line.
        case button(NSRect, right: Bool = false, up: Bool = false)
    }
}

/// Where the keyboard is in a menu. The faces are one row, across; every line is a row of its own. It goes round at the ends.
struct BeetleMenuWalk {
    enum Step { case up, down, left, right, first, last }

    let faces: Int
    let titles: [String]
    /// The one chosen: the faces first, then the lines.
    var at: Int? { didSet { if let at, at < faces { face = at } } }

    private var face = 0
    private var typed = "", typedAt: TimeInterval = -100

    init(faces: Int, titles: [String]) { self.faces = faces; self.titles = titles }
    private var count: Int { faces + titles.count }

    mutating func go(_ step: Step) {
        guard count > 0 else { return }
        typed = ""
        guard let now = at else { at = step == .up || step == .last ? count - 1 : 0; return }
        let onFaces = now < faces
        switch step {
        case .first: at = 0
        case .last: at = count - 1
        case .left: if onFaces { at = (now + faces - 1) % faces }
        case .right: if onFaces { at = (now + 1) % faces }
        case .down: at = onFaces ? (titles.isEmpty ? now : faces) : now + 1 < count ? now + 1 : faces > 0 ? face : 0
        case .up: at = onFaces ? (titles.isEmpty ? now : count - 1) : now > faces ? now - 1 : faces > 0 ? face : count - 1
        }
    }

    /// Letters typed one after the other are the beginning of a line; the same letter again goes to the next that begins with it.
    mutating func type(_ letters: String, at time: TimeInterval) {
        func plain(_ s: String) -> String { s.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil) }
        let new = plain(letters)
        typed = time - typedAt < 1 ? typed + new : new
        typedAt = time
        if !titles.contains(where: { plain($0).hasPrefix(typed) }) { typed = new }
        // (A longer beginning may still be the line it is on.)
        let here = at.map { $0 - faces } ?? -1, from = typed.count == 1 ? here + 1 : max(0, here)
        for i in 0..<titles.count {
            let n = (max(0, from) + i) % titles.count
            if plain(titles[n]).hasPrefix(typed) { at = faces + n; return }
        }
    }
    /// Whether a space now is part of what is being typed.
    func typing(at time: TimeInterval) -> Bool { !typed.isEmpty && time - typedAt < 1 }
}

extension BeetleMenu {
    /// Where a menu this big goes, so that all of it is on the screen. (From the lower left corner, as the Mac counts.)
    static func spot(_ size: NSSize, _ pointer: NSPoint, _ place: Place, on screen: NSRect) -> NSRect {
        switch place {
        case .pointer:
            // Right of the pointer, or left of it where there is no room.
            let left = pointer.x + 1 + size.width > screen.maxX - margin
            return Floating.beside(NSRect(x: pointer.x + (left ? -1 : 1), y: pointer.y - 1, width: 0, height: 2), size, in: screen, sides: [.under, .over], line: left ? .end : .start, gap: 0, margin: margin, up: true)
        case .button(let b, let right, let up):
            return Floating.beside(b, size, in: screen, sides: up ? [.over, .under] : [.under, .over], line: right ? .end : .start, margin: margin, up: true)
        }
    }
    static let margin: CGFloat = 6
}

// ---------- in SwiftUI ----------

extension View {
    /// Beetle's menu on a right click.
    func beetleMenu(_ menu: @escaping @MainActor () -> BeetleMenu?) -> some View { modifier(BeetleMenuClick(menu: menu)) }
}

private struct BeetleMenuClick: ViewModifier {
    var menu: @MainActor () -> BeetleMenu?
    @State private var spot = BeetleMenuSpot.Held()

    func body(content: Content) -> some View {
        content
            .overlay { BeetleMenuSpot(held: spot, pressed: false, menu: menu) }
            .accessibilityAction(.showMenu) { spot.view?.open() }
    }
}

/// A button that opens a menu under it. It opens as it is pressed, as every menu on a Mac does; the label is told whether
/// its menu is open and whether the pointer is on it.
struct BeetleMenuButton<Label: View>: View {
    /// The menu's right side is in line with the button's.
    var right = false
    /// It opens over the button: that is at the foot of something.
    var up = false
    var name: String
    var menu: @MainActor () -> BeetleMenu?
    @ViewBuilder var label: (_ open: Bool, _ over: Bool) -> Label
    @State private var spot = BeetleMenuSpot.Held()
    @State private var open = false
    @State private var over = false

    init(_ name: String, right: Bool = false, up: Bool = false, menu: @escaping @MainActor () -> BeetleMenu?, @ViewBuilder label: @escaping (_ open: Bool, _ over: Bool) -> Label) {
        self.name = name; self.right = right; self.up = up; self.menu = menu; self.label = label
    }

    var body: some View {
        label(open, over)
            .overlay { BeetleMenuSpot(held: spot, right: right, up: up, pressed: true, menu: menu, opens: { open = $0 }, hovers: { over = $0 }) }
            .help(name)
            // (Reached with Tab where the Mac's own setting for that is on, as every button is.)
            .focusable(interactions: .activate)
            .onKeyPress(keys: [.space, .return, .downArrow, .upArrow]) { _ in spot.view?.open(); return .handled }
            .accessibilityElement()
            .accessibilityLabel(name)
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { spot.view?.open() }
    }
}

/// A button that opens a few lines to choose from, as what both apps share says them.
struct ChoiceMenu<Label: View>: View {
    var name: String
    var up: Bool
    var groups: @MainActor () -> [[MenuLine]]
    @ViewBuilder var label: () -> Label

    init(_ name: String, up: Bool = false, _ groups: @escaping @MainActor () -> [[MenuLine]], @ViewBuilder label: @escaping () -> Label) { self.name = name; self.up = up; self.groups = groups; self.label = label }

    var body: some View {
        BeetleMenuButton(name, right: true, up: up) { BeetleMenu(groups: groups().map { $0.map(BeetleMenu.Line.init) }) } label: { open, over in
            label().background(open ? Ui.pressed : over ? Ui.hover : .clear, in: Shapes.control)
        }
    }
}

extension BeetleMenu.Line {
    init(_ l: MenuLine) { self.init(l.title, l.icon, danger: l.danger, run: l.run); detail = l.detail; on = l.on }
}

/// Hears the click that opens a menu, and knows where that is. Everything else goes to what lies under it.
private struct BeetleMenuSpot: NSViewRepresentable {
    final class Held { weak var view: Spot? }

    var held: Held
    var right = false
    var up = false
    /// Any press opens it; else only a right click.
    var pressed: Bool
    var menu: @MainActor () -> BeetleMenu?
    var opens: (Bool) -> Void = { _ in }
    var hovers: (Bool) -> Void = { _ in }

    final class Spot: NSView {
        var about: BeetleMenuSpot?

        override func hitTest(_ p: NSPoint) -> NSView? {
            guard let hit = super.hitTest(p), about?.pressed == true || NSApp.currentEvent?.asksMenu == true else { return nil }
            return hit
        }
        override func rightMouseDown(with e: NSEvent) { open(.pointer) }
        override func mouseDown(with e: NSEvent) { if about?.pressed == true { open() } else if e.asksMenu { open(.pointer) } else { super.mouseDown(with: e) } }
        override func acceptsFirstMouse(for e: NSEvent?) -> Bool { true }

        /// Under itself, unless told otherwise.
        func open(_ place: BeetleMenu.Place? = nil) {
            guard let about, let window, let menu = about.menu() else { return }
            about.opens(true)
            menu.open(place ?? .button(window.convertToScreen(convert(bounds, to: nil)), right: about.right, up: about.up), over: window) { about.opens(false) }
        }

        override func updateTrackingAreas() {
            super.updateTrackingAreas()
            trackingAreas.forEach(removeTrackingArea)
            if about?.pressed == true { addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseEnteredAndExited, .activeInActiveApp, .inVisibleRect], owner: self)) }
        }
        override func mouseEntered(with e: NSEvent) { about?.hovers(true) }
        override func mouseExited(with e: NSEvent) { about?.hovers(false) }
    }

    func makeNSView(context: Context) -> Spot { let v = Spot(); held.view = v; v.about = self; return v }
    func updateNSView(_ v: Spot, context: Context) { held.view = v; v.about = self }
    func sizeThatFits(_ p: ProposedViewSize, nsView: Spot, context: Context) -> CGSize? { p.replacingUnspecifiedDimensions(by: .zero) }
}

extension NSEvent {
    /// A click that asks for a menu: with the right button, or with Control held.
    var asksMenu: Bool { type == .rightMouseDown || (type == .leftMouseDown && modifierFlags.contains(.control)) }
}
