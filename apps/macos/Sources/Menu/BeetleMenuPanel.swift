import AppKit
import SwiftUI

// How Beetle's menu (BeetleMenu.swift) is shown: a small window of its own, drawn before it is put on the screen, so it
// is there at once and whole. The window it came from stays the one with the keys, and nothing in it changes, as with the
// system's menus: what is typed while it is open goes to the menu first. Only VoiceOver is given the keys there, since it
// reads what has them.

extension BeetleMenu {
    /// One is open.
    @MainActor static var isOpen: Bool { BeetleMenuPanel.now != nil }
    @MainActor static func close() { BeetleMenuPanel.now?.shut() }

    /// Shows it. One that is open goes first. `closed` runs when it is gone, before what was chosen does.
    @MainActor func open(_ place: Place, over window: NSWindow, closed: @escaping @MainActor () -> Void = {}) {
        Self.close()
        guard !isEmpty else { closed(); return }
        BeetleMenuPanel(self, closed: closed).show(place, over: window)
    }
}

final class BeetleMenuPanel: NSPanel {
    private(set) static var now: BeetleMenuPanel?

    private(set) var walk: BeetleMenuWalk
    private let what: BeetleMenu
    private let closed: @MainActor () -> Void
    private let inside: BeetleMenuSheet
    private weak var from: NSWindow?
    private var takesKeys = false
    private var watches: [Any] = [], heard: [(NotificationCenter, NSObjectProtocol)] = []
    private var began = NSPoint.zero, held = false, rolled: CGFloat = 0

    init(_ menu: BeetleMenu, closed: @escaping @MainActor () -> Void) {
        what = menu
        self.closed = closed
        walk = BeetleMenuWalk(faces: menu.faces.count, titles: menu.lines.map(\.title))
        inside = BeetleMenuSheet(menu)
        super.init(contentRect: NSRect(origin: .zero, size: inside.frame.size), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        isReleasedWhenClosed = false
        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        level = .popUpMenu
        animationBehavior = .none
        collectionBehavior = [.fullScreenAuxiliary, .moveToActiveSpace, .ignoresCycle]
        hidesOnDeactivate = false
        acceptsMouseMovedEvents = true
        setAccessibilityTitle("Menu")
        inside.moved = { [weak self] i in self?.light(i) }
        inside.chosen = { [weak self] i in self?.choose(i) }
    }

    override var canBecomeKey: Bool { takesKeys }
    override var canBecomeMain: Bool { false }

    // ---------- coming and going ----------

    func show(_ place: BeetleMenu.Place, over window: NSWindow) {
        from = window
        // Where it was clicked, which the pointer may have left since.
        let pointer = NSApp.currentEvent.flatMap { e in e.asksMenu ? e.window?.convertPoint(toScreen: e.locationInWindow) : nil } ?? NSEvent.mouseLocation
        // (Another app may be in front: then the keys are not Beetle's to hear.)
        takesKeys = NSWorkspace.shared.isVoiceOverEnabled || !NSApp.isActive
        appearance = window.effectiveAppearance
        let at: NSPoint = { if case .button(let b, _, _) = place { return NSPoint(x: b.midX, y: b.midY) }; return pointer }()
        setFrame(BeetleMenu.spot(inside.frame.size, pointer, place, on: NSScreen.room(at: at, or: window)), display: false)
        contentView = BeetleMenuGround(inside)
        displayIfNeeded()
        Self.now = self
        began = pointer
        held = NSEvent.pressedMouseButtons != 0
        if takesKeys { makeKeyAndOrderFront(nil) } else { orderFrontRegardless() }
        if NSWorkspace.shared.isVoiceOverEnabled { light(0) }
        listen()
    }

    func shut() {
        guard Self.now === self else { return }
        Self.now = nil
        watches.forEach(NSEvent.removeMonitor)
        watches = []
        for (center, o) in heard { center.removeObserver(o) }
        heard = []
        let back = isKeyWindow
        orderOut(nil)
        if back, NSApp.isActive { from?.makeKey() }
        closed()
    }

    private func choose(_ i: Int) {
        guard Self.now === self else { return }
        let run = i < what.faces.count ? what.faces[i].run : what.lines[i - what.faces.count].run
        shut()
        run()
    }

    /// The one lit: under the pointer, or where the keyboard went.
    private func light(_ i: Int?) {
        guard walk.at != i || i == nil else { return }
        walk.at = i
        lit()
    }

    private func lit() {
        inside.lit = walk.at
        if takesKeys { makeFirstResponder(inside.cell(walk.at)) }
    }

    // ---------- what it hears ----------

    private func listen() {
        let own: NSEvent.EventTypeMask = [.keyDown, .leftMouseDown, .rightMouseDown, .otherMouseDown, .leftMouseDragged, .rightMouseDragged, .leftMouseUp, .rightMouseUp, .scrollWheel]
        if let w = NSEvent.addLocalMonitorForEvents(matching: own, handler: { [weak self] e in MainActor.assumeIsolated { self?.takes(e) == true } ? nil : e }) { watches.append(w) }
        // In another app.
        if let w = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown], handler: { [weak self] _ in MainActor.assumeIsolated { self?.shut() } }) { watches.append(w) }
        func on(_ name: Notification.Name, _ of: Any?, _ center: NotificationCenter = .default) {
            heard.append((center, center.addObserver(forName: name, object: of, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.shut() } }))
        }
        on(NSApplication.didResignActiveNotification, nil)
        on(NSWorkspace.activeSpaceDidChangeNotification, nil, NSWorkspace.shared.notificationCenter)
        for n in [NSWindow.willCloseNotification, NSWindow.didResizeNotification, NSWindow.willMoveNotification, NSWindow.willBeginSheetNotification, NSWindow.didMiniaturizeNotification] { on(n, from) }
        if !takesKeys { on(NSWindow.didResignKeyNotification, from) }
    }

    /// Whether an event was for the menu, and for nothing else.
    func takes(_ e: NSEvent) -> Bool {
        switch e.type {
        case .keyDown: return key(e)
        case .scrollWheel:
            // (Two fingers put down for a right click roll a little, and what was rolling before rolls on.)
            if e.window === self || !e.momentumPhase.isEmpty { return false }
            rolled += abs(e.scrollingDeltaX) + abs(e.scrollingDeltaY)
            if rolled > (e.hasPreciseScrollingDeltas ? 8 : 0) { shut() }
            return false
        case .leftMouseDown, .rightMouseDown, .otherMouseDown:
            if e.window === self { return false }
            shut()
            // The click that closes a menu does nothing else. One for another menu opens that.
            return !e.asksMenu
        case .leftMouseDragged, .rightMouseDragged:
            if held, far { light(inside.index(at: pointed)) }
            return false
        case .leftMouseUp, .rightMouseUp:
            // Pressed, taken to a line and let go there, in one move.
            guard held else { return false }
            held = false
            guard far, let i = inside.index(at: pointed) else { return false }
            choose(i)
            return true
        default: return false
        }
    }

    private var far: Bool { let p = NSEvent.mouseLocation; return hypot(p.x - began.x, p.y - began.y) > 5 }
    private var pointed: NSPoint { inside.convert(mouseLocationOutsideOfEventStream, from: nil) }

    private func key(_ e: NSEvent) -> Bool {
        // A shortcut is the app's.
        if e.modifierFlags.contains(.command) { shut(); return false }
        switch e.keyCode {
        case 53, 48: shut()
        case 36, 76: if let i = walk.at { choose(i) }
        case 49 where !walk.typing(at: e.timestamp): if let i = walk.at { choose(i) }
        case 125: walk.go(.down); lit()
        case 126: walk.go(.up); lit()
        case 123: walk.go(.left); lit()
        case 124: walk.go(.right); lit()
        case 115, 116: walk.go(.first); lit()
        case 119, 121: walk.go(.last); lit()
        default:
            if let c = e.characters, let s = c.unicodeScalars.first, s.value >= 32, !(0xF700...0xF8FF).contains(s.value), s.value != 127 { walk.type(c, at: e.timestamp); lit() }
        }
        return true
    }
    override func cancelOperation(_ sender: Any?) { shut() }

    /// The keys went to another window. When that is the one it came from it stays, and hears them all the same: a click in
    /// a window that was behind brings Beetle to the front just as its menu opens.
    override func resignKey() {
        super.resignKey()
        DispatchQueue.main.async { [weak self] in if let self, !(NSApp.isActive && self.from?.isKeyWindow == true) { self.shut() } }
    }
}

// ---------- how it looks ----------

private enum MenuLook {
    static let pad: CGFloat = 5, row: CGFloat = 29, face: CGFloat = 36, gap: CGFloat = 9, icon: CGFloat = 16
    /// Somebody's picture, and the line it is on.
    static let who: CGFloat = 28, tall: CGFloat = 42, edge: CGFloat = 6
    static let least: CGFloat = 196, most: CGFloat = 300
    static let corner = Ui.rContainer
    static let inner = Squircle(Ui.rContainer - pad)
    static let words = Txt.body, small = Txt.small
    /// Left of the icon, between it and the words, and after them.
    static let side: CGFloat = 9, between: CGFloat = 9
}

/// The menu's ground, and what scrolls in it on a screen too small for all of it.
private final class BeetleMenuGround: NSView {
    private let sheet: BeetleMenuSheet
    private let roll = NSScrollView()

    init(_ sheet: BeetleMenuSheet) {
        self.sheet = sheet
        super.init(frame: sheet.frame)
        wantsLayer = true
        roll.drawsBackground = false
        roll.autohidesScrollers = true
        roll.verticalScrollElasticity = .none
        roll.horizontalScrollElasticity = .none
        roll.documentView = sheet
        addSubview(roll)
    }
    required init?(coder: NSCoder) { nil }

    override func layout() {
        super.layout()
        roll.frame = bounds
        roll.hasVerticalScroller = sheet.frame.height > bounds.height + 0.5
    }
    override func draw(_ r: NSRect) {
        NSColor(Ui.raised).setFill()
        NSBezierPath(cgPath: Squircle(MenuLook.corner).path(in: bounds).cgPath).fill()
        NSColor(Ui.border).setStroke()
        let edge = NSBezierPath(cgPath: Squircle(MenuLook.corner).path(in: bounds.insetBy(dx: 0.5, dy: 0.5)).cgPath)
        edge.lineWidth = 1
        edge.stroke()
    }
}

/// All that is in a menu: the faces in a row, the lines under them, in groups.
final class BeetleMenuSheet: NSView {
    private var cells: [BeetleMenuCell] = []
    private var rules: [CGFloat] = []
    var moved: (Int?) -> Void = { _ in }
    var chosen: (Int) -> Void = { _ in }
    var lit: Int? {
        didSet {
            guard lit != oldValue else { return }
            cell(oldValue)?.lit = false
            if let c = cell(lit) { c.lit = true; scrollToVisible(c.frame.insetBy(dx: 0, dy: -MenuLook.pad)) }
        }
    }

    init(_ menu: BeetleMenu) {
        super.init(frame: .zero)
        let pad = MenuLook.pad
        let faces = menu.lines.contains { $0.who != nil }
        let words = menu.lines.map { LineOfMenu.wants($0, faces) + 4 }.max() ?? 0
        let wide = menu.lines.isEmpty ? CGFloat(menu.faces.count) * (MenuLook.face + 2) : min(MenuLook.most, max(MenuLook.least, words, CGFloat(menu.faces.count) * MenuLook.face))
        var y = pad
        for (i, f) in menu.faces.enumerated() {
            let each = wide / CGFloat(menu.faces.count)
            let c = BeetleMenuCell(.face(f), i)
            c.frame = NSRect(x: pad + each * CGFloat(i) + (each - MenuLook.face) / 2, y: y, width: MenuLook.face, height: MenuLook.face)
            cells.append(c)
        }
        if !menu.faces.isEmpty { y += MenuLook.face }
        for g in menu.groups where !g.isEmpty {
            if !cells.isEmpty { rules.append(y + MenuLook.gap / 2); y += MenuLook.gap }
            for l in g {
                let c = BeetleMenuCell(.line(l), cells.count, faces: faces)
                c.frame = NSRect(x: pad, y: y, width: wide, height: l.who == nil ? MenuLook.row : MenuLook.tall)
                cells.append(c)
                y += c.frame.height
            }
        }
        setFrameSize(NSSize(width: wide + pad * 2, height: y + pad))
        for c in cells {
            addSubview(c)
            c.press = { [weak self, weak c] in if let c { self?.chosen(c.at) } }
        }
        setAccessibilityElement(true)
        setAccessibilityRole(.menu)
        setAccessibilityLabel("Menu")
        setAccessibilityChildren(cells)
        addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseMoved, .mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self))
    }
    required init?(coder: NSCoder) { nil }

    override var isFlipped: Bool { true }
    func cell(_ i: Int?) -> BeetleMenuCell? { i.flatMap { cells.indices.contains($0) ? cells[$0] : nil } }
    func index(at p: NSPoint) -> Int? { visibleRect.contains(p) ? cells.firstIndex { $0.frame.contains(p) } : nil }

    override func draw(_ r: NSRect) {
        NSColor(Ui.border).setFill()
        for y in rules { NSRect(x: MenuLook.pad + MenuLook.side, y: y.rounded(.down), width: bounds.width - (MenuLook.pad + MenuLook.side) * 2, height: 1).fill() }
    }

    // ---------- the pointer ----------

    override func hitTest(_ p: NSPoint) -> NSView? { super.hitTest(p) == nil ? nil : self }
    override func acceptsFirstMouse(for e: NSEvent?) -> Bool { true }
    private func here(_ e: NSEvent) -> Int? { index(at: convert(e.locationInWindow, from: nil)) }
    override func mouseEntered(with e: NSEvent) { NSCursor.arrow.set() }
    override func mouseMoved(with e: NSEvent) { NSCursor.arrow.set(); moved(here(e)) }
    override func mouseExited(with e: NSEvent) { moved(nil) }
    override func mouseDown(with e: NSEvent) { moved(here(e)) }
    override func mouseDragged(with e: NSEvent) { moved(here(e)) }
    override func mouseUp(with e: NSEvent) { if let i = here(e) { chosen(i) } }
    override func rightMouseDown(with e: NSEvent) { moved(here(e)) }
    override func rightMouseUp(with e: NSEvent) { if let i = here(e) { chosen(i) } }
}

private enum LineOfMenu {
    static func set(_ s: String, _ color: NSColor = .black, _ t: TypeStyle = MenuLook.words) -> NSAttributedString {
        let p = NSMutableParagraphStyle()
        // A file's name keeps its beginning and its end.
        p.lineBreakMode = .byTruncatingMiddle
        return NSAttributedString(string: s, attributes: [.font: t.native, .foregroundColor: color, .kern: t.tracking * t.size, .paragraphStyle: p])
    }
    static func width(_ s: String, _ t: TypeStyle = MenuLook.words) -> CGFloat { set(s, .black, t).size().width.rounded(.up) + 1 }
    /// Where the words begin, and what is kept free after them: a tick's place, where there can be one.
    /// `faces`: somebody's picture is on one of the lines, and every icon is in the middle under it.
    static func begins(_ faces: Bool) -> CGFloat { faces ? MenuLook.edge + MenuLook.who + MenuLook.between : MenuLook.side + MenuLook.icon + MenuLook.between }
    static func ends(_ l: BeetleMenu.Line) -> CGFloat { MenuLook.side + (l.on == nil ? 0 : MenuLook.icon + MenuLook.between) + (l.count > 0 ? count(l).width + MenuLook.between : 0) + (l.hushed ? MenuLook.icon + MenuLook.between : 0) }
    /// How many are unread, on the accent, at the end of a line.
    static func count(_ l: BeetleMenu.Line) -> (words: NSAttributedString, width: CGFloat) {
        let w = set(l.count > 99 ? "99+" : "\(l.count)", .white, Txt.tiny.weight(600))
        return (w, max(20, w.size().width.rounded(.up) + 12))
    }
    static func wants(_ l: BeetleMenu.Line, _ faces: Bool) -> CGFloat { begins(faces) + max(width(l.title), l.detail.map { width($0, MenuLook.small) } ?? 0) + ends(l) }
}

/// One thing in a menu that can be chosen.
final class BeetleMenuCell: NSView {
    enum What { case face(BeetleMenu.Face), line(BeetleMenu.Line) }

    let at: Int
    private let what: What
    var press: () -> Void = {}
    var lit = false { didSet { if lit != oldValue { needsDisplay = true } } }

    /// Where its words begin, and the middle of its icon.
    private let begins: CGFloat, middle: CGFloat

    init(_ what: What, _ at: Int, faces: Bool = false) {
        self.what = what
        self.at = at
        begins = LineOfMenu.begins(faces)
        middle = faces ? MenuLook.edge + MenuLook.who / 2 : MenuLook.side + MenuLook.icon / 2
        super.init(frame: .zero)
        wantsLayer = true
        layerContentsRedrawPolicy = .onSetNeedsDisplay
        focusRingType = .none
        setAccessibilityElement(true)
        setAccessibilityRole(.menuItem)
        switch what {
        case .face(let f): setAccessibilityLabel(f.says); setAccessibilitySelected(f.on); toolTip = f.icon == nil ? nil : f.says
        case .line(let l):
            setAccessibilityLabel([l.title, l.detail, l.count > 0 ? "\(l.count) unread" : nil, l.hushed ? "muted" : nil, l.on == true ? "chosen" : nil].compactMap { $0 }.joined(separator: ", "))
            setAccessibilitySelected(l.on == true)
            // All of a name that is shortened.
            if LineOfMenu.wants(l, faces) + 4 > MenuLook.most { toolTip = l.title }
            if let who = l.who {
                // (The mark of an organization reaches a little over the corner of the photo.)
                let out: CGFloat = 6
                let face = NSHostingView(rootView: AccountFace(who, l.space ?? Space(), size: MenuLook.who).padding(out))
                face.frame = NSRect(x: MenuLook.edge - out, y: (MenuLook.tall - MenuLook.who) / 2 - out, width: MenuLook.who + out * 2, height: MenuLook.who + out * 2)
                addSubview(face)
            }
        }
    }
    required init?(coder: NSCoder) { nil }

    override var isFlipped: Bool { true }
    override var acceptsFirstResponder: Bool { true }
    override func accessibilityPerformPress() -> Bool { press(); return true }

    private func ground(_ shape: Squircle, _ c: Color) { NSColor(c).setFill(); NSBezierPath(cgPath: shape.path(in: bounds).cgPath).fill() }

    override func draw(_ r: NSRect) {
        let shape = MenuLook.inner
        switch what {
        case .face(let f):
            if f.on { ground(shape, Ui.accentSubtle) }
            if lit { ground(shape, Ui.pressed.opacity(f.on ? 0.45 : 0.75)) }
            if f.on {
                NSColor(Ui.accent).withAlphaComponent(0.5).setStroke()
                let edge = NSBezierPath(cgPath: shape.path(in: bounds.insetBy(dx: 0.5, dy: 0.5)).cgPath)
                edge.stroke()
            }
            if let icon = f.icon { Self.icon(icon, 17, NSColor(Ui.textMuted), in: bounds) } else {
                let s = NSAttributedString(string: f.emoji, attributes: [.font: NSFont.systemFont(ofSize: 21)]), b = s.size()
                s.draw(at: NSPoint(x: (bounds.width - b.width) / 2, y: (bounds.height - b.height) / 2))
            }
        case .line(let l):
            let ink = l.danger ? Ui.danger : Ui.ink
            if lit { ground(shape, l.danger ? Ui.danger.opacity(0.1) : Ui.pressed.opacity(0.75)) }
            if let i = l.icon { Self.icon(i, MenuLook.icon, NSColor(l.danger ? Ui.danger : Ui.secondary), in: NSRect(x: middle - MenuLook.icon / 2, y: 0, width: MenuLook.icon, height: bounds.height)) }
            let words = [LineOfMenu.set(l.title, NSColor(ink))] + (l.detail.map { [LineOfMenu.set($0, NSColor(Ui.textMuted), MenuLook.small)] } ?? [])
            let x = begins, tall = words.map { $0.size().height.rounded(.up) }
            var y = ((bounds.height - tall.reduce(0, +)) / 2).rounded(.down)
            for (w, t) in zip(words, tall) {
                w.draw(with: NSRect(x: x, y: y, width: bounds.width - x - LineOfMenu.ends(l), height: t), options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine])
                y += t
            }
            var end = bounds.width - MenuLook.side
            if l.count > 0 {
                let (w, wide) = LineOfMenu.count(l), pill = NSRect(x: end - wide, y: ((bounds.height - 20) / 2).rounded(), width: wide, height: 20), s = w.size()
                NSColor(Ui.accent).setFill()
                NSBezierPath(roundedRect: pill, xRadius: 10, yRadius: 10).fill()
                w.draw(at: NSPoint(x: pill.midX - s.width / 2, y: pill.midY - s.height / 2))
                end -= wide + MenuLook.between
            }
            if l.hushed { Self.icon(Ph.bellSlash, MenuLook.icon, NSColor(Ui.faint), in: NSRect(x: end - MenuLook.icon, y: 0, width: MenuLook.icon, height: bounds.height)) }
            if l.on == true { Self.icon(Ph.check, MenuLook.icon, NSColor(Ui.accent), in: NSRect(x: bounds.width - MenuLook.side - MenuLook.icon, y: 0, width: MenuLook.icon, height: bounds.height)) }
        }
    }

    /// An icon in the middle of a place, in one colour.
    private static func icon(_ icon: String, _ size: CGFloat, _ color: NSColor, in r: NSRect) {
        if let pic = Symbols.picture(icon, size: size), let draws = NSGraphicsContext.current?.cgContext {
            let f = NSRect(x: r.midX - pic.size.width / 2, y: r.midY - pic.size.height / 2, width: pic.size.width, height: pic.size.height)
            draws.beginTransparencyLayer(auxiliaryInfo: nil)
            pic.draw(in: f, from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
            color.setFill()
            f.insetBy(dx: -1, dy: -1).fill(using: .sourceIn)
            draws.endTransparencyLayer()
        } else {
            let s = NSAttributedString(string: icon, attributes: [.font: Fonts.phosphor(size, for: icon), .foregroundColor: color]), b = s.size()
            s.draw(at: NSPoint(x: r.midX - b.width / 2, y: r.midY - b.height / 2))
        }
    }
}
