import AppKit
import SwiftUI

/// How wide the list of chats is. Its edge moves the list and the chat beside it itself: no view of the window is asked
/// again for it, which is what made a drag jerk.
@MainActor @Observable
final class ListWidth {
    static let shared = ListWidth()
    static let least: CGFloat = 240, most: CGFloat = 440, usual: CGFloat = 320

    /// This moment's, for what can't be told itself: whoever reads it is drawn again at each step of a drag.
    private(set) var seen: CGFloat
    /// The same, read without that.
    @ObservationIgnored private(set) var now: CGFloat
    /// What is moved.
    @ObservationIgnored var moved: [() -> Void] = []

    private init() {
        let w = Self.within(Prefs.shared.sidebar)
        now = w
        seen = w
    }

    static func within(_ w: CGFloat) -> CGFloat { min(most, max(least, w)) }

    func put(_ w: CGFloat) {
        let w = Self.within(w.rounded())
        guard w != now else { return }
        now = w
        seen = w
        moved.forEach { $0() }
    }

    /// As it is now it stays, also the next time Beetle is opened.
    func keep() { Prefs.shared.sidebar = now }

    /// Where the list ends: dragged, it makes the list wider or narrower; pressed twice, as wide as it usually is.
    final class Edge: NSView {
        /// It lies over the gap between the rows and the sheet, most of it within the list.
        static let wide: CGFloat = 9, inside: CGFloat = 6
        private var from: (x: CGFloat, width: CGFloat)? { didSet { shine() } }
        private var over = false { didSet { if over != oldValue { shine() } } }
        /// The short bar in the middle of the gap, there under the pointer and while it is dragged.
        private let bar = CALayer()

        override init(frame: NSRect) {
            super.init(frame: frame)
            wantsLayer = true
            bar.frame = CGRect(x: 0, y: 0, width: 4, height: 24)
            bar.cornerRadius = 2
            bar.opacity = 0
            layer?.addSublayer(bar)
            addTrackingArea(NSTrackingArea(rect: .zero, options: [.cursorUpdate, .mouseEnteredAndExited, .activeInActiveApp, .inVisibleRect], owner: self))
        }
        required init?(coder: NSCoder) { nil }
        override var mouseDownCanMoveWindow: Bool { false }
        override func mouseEntered(with e: NSEvent) { over = true }
        override func mouseExited(with e: NSEvent) { over = false }
        private func shine() {
            effectiveAppearance.performAsCurrentDrawingAppearance { bar.backgroundColor = NSColor(from != nil ? Ui.ink : Ui.borderStrong).cgColor }
            bar.opacity = over || from != nil ? 1 : 0
        }
        override func setFrameSize(_ s: NSSize) {
            super.setFrameSize(s)
            CATransaction.begin(); CATransaction.setDisableActions(true)
            bar.position = CGPoint(x: 2, y: (s.height / 2).rounded())
            CATransaction.commit()
        }
        override func cursorUpdate(with e: NSEvent) { NSCursor.resizeLeftRight.set() }

        override func mouseDown(with e: NSEvent) {
            if e.clickCount == 2 { ListWidth.shared.put(ListWidth.usual); ListWidth.shared.keep() }
            from = (e.locationInWindow.x, ListWidth.shared.now)
        }
        override func mouseDragged(with e: NSEvent) {
            guard let from else { return }
            hold()
            NSCursor.resizeLeftRight.set()
            ListWidth.shared.put(from.width + e.locationInWindow.x - from.x)
        }
        override func mouseUp(with e: NSEvent) { letGo(); over = bounds.contains(convert(e.locationInWindow, from: nil)); if from != nil { from = nil; ListWidth.shared.keep() } }
        override func viewWillMove(toWindow w: NSWindow?) { super.viewWillMove(toWindow: w); if w == nil { letGo(); over = false; from = nil } }

        private var held: Steady?
        private func hold() { if held == nil { held = window.map(Steady.init) } }
        private func letGo() { held?.end(); held = nil }
    }
}

/// While something in a window moves, the system need not find out at each step where in it the pointer looks different, and
/// where it could be taken hold of: that was a quarter of each step.
@MainActor
final class Steady {
    /// How many there are for a window: the last to end gives it back.
    private static var many: [ObjectIdentifier: Int] = [:]
    private let id: ObjectIdentifier
    private weak var w: NSWindow?
    private var ended = false

    init(_ w: NSWindow) {
        self.w = w
        id = ObjectIdentifier(w)
        Self.many[id, default: 0] += 1
        if Self.many[id] == 1 { w.disableCursorRects(); w.isMovable = false }
    }

    func end() {
        guard !ended else { return }
        ended = true
        Self.many[id, default: 1] -= 1
        guard Self.many[id] == 0 else { return }
        Self.many[id] = nil
        if let w { w.isMovable = true; w.enableCursorRects(); w.resetCursorRects() }
    }
}

/// A page that isn't a chat begins where the list ends.
struct BesideList: ViewModifier {
    var shown: Bool
    func body(content: Content) -> some View { content.padding(.leading, shown ? ListWidth.shared.seen : Paper.gap) }
}
