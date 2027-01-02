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
        var run: @MainActor () -> Void

        init(_ title: String, _ icon: String? = nil, danger: Bool = false, run: @escaping @MainActor () -> Void) {
            self.title = title; self.icon = icon; self.danger = danger; self.run = run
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
        /// Under a button, which lies here on the screen, or over it where there is no room. `right`: their right sides are in line.
        case button(NSRect, right: Bool = false)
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
        let room = screen.insetBy(dx: 6, dy: 6)
        var at: NSPoint
        switch place {
        case .pointer:
            at = NSPoint(x: pointer.x + 1, y: pointer.y - 1 - size.height)
            if at.x + size.width > room.maxX { at.x = pointer.x - 1 - size.width }
            if at.y < room.minY, pointer.y + 1 + size.height <= room.maxY { at.y = pointer.y + 1 }
        case .button(let b, let right):
            at = NSPoint(x: right ? b.maxX - size.width : b.minX, y: b.minY - 4 - size.height)
            if at.y < room.minY, b.maxY + 4 + size.height <= room.maxY { at.y = b.maxY + 4 }
        }
        at.x = max(room.minX, min(at.x, room.maxX - size.width))
        at.y = max(room.minY, min(at.y, room.maxY - size.height))
        return NSRect(origin: at, size: size)
    }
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
            .overlay { BeetleMenuSpot(held: spot, right: false, pressed: false, menu: menu) }
            .accessibilityAction(.showMenu) { spot.view?.open() }
    }
}

/// A button that opens a menu under it. It opens as it is pressed, as every menu on a Mac does; the label is told whether
/// its menu is open and whether the pointer is on it.
struct BeetleMenuButton<Label: View>: View {
    /// The menu's right side is in line with the button's.
    var right = false
    var name: String
    var menu: @MainActor () -> BeetleMenu?
    @ViewBuilder var label: (_ open: Bool, _ over: Bool) -> Label
    @State private var spot = BeetleMenuSpot.Held()
    @State private var open = false
    @State private var over = false

    init(_ name: String, right: Bool = false, menu: @escaping @MainActor () -> BeetleMenu?, @ViewBuilder label: @escaping (_ open: Bool, _ over: Bool) -> Label) {
        self.name = name; self.right = right; self.menu = menu; self.label = label
    }

    var body: some View {
        label(open, over)
            .overlay { BeetleMenuSpot(held: spot, right: right, pressed: true, menu: menu, opens: { open = $0 }, hovers: { over = $0 }) }
            .help(name)
            .accessibilityElement()
            .accessibilityLabel(name)
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { spot.view?.open() }
    }
}

/// Hears the click that opens a menu, and knows where that is. Everything else goes to what lies under it.
private struct BeetleMenuSpot: NSViewRepresentable {
    final class Held { weak var view: Spot? }

    var held: Held
    var right: Bool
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
            menu.open(place ?? .button(window.convertToScreen(convert(bounds, to: nil)), right: about.right), over: window) { about.opens(false) }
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
