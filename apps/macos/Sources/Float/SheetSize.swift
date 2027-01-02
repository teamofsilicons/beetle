import AppKit
import SwiftUI

extension View {
    /// A sheet this big, and no bigger than the window it is on has room for: what is in it scrolls then. It follows the
    /// window while that is made smaller or bigger.
    func sheetSize(width: CGFloat, height: CGFloat) -> some View { modifier(SheetSize(width: width, least: height, most: height, whole: true)) }
    /// The same for one that is as tall as what is in it, up to `most`.
    func sheetSize(width: CGFloat, least: CGFloat, most: CGFloat) -> some View { modifier(SheetSize(width: width, least: least, most: most, whole: false)) }
}

private struct SheetSize: ViewModifier {
    var width: CGFloat, least: CGFloat, most: CGFloat
    /// Always as tall as it may be.
    var whole: Bool
    @State private var room = SheetRoom.now

    func body(content: Content) -> some View {
        Group {
            if whole { content.frame(width: min(width, room.width), height: min(most, room.height)) } else {
                content.frame(width: min(width, room.width)).frame(minHeight: min(least, room.height), maxHeight: min(most, room.height)).fixedSize(horizontal: false, vertical: true)
            }
        }
        .background { SheetProbe { if room != $0 { room = $0 } } }
    }
}

/// How big a sheet on a window can be. It hangs from under the window's bar, and one that comes down from a sheet lies over
/// the same window.
@MainActor
enum SheetRoom {
    /// No sheet of Beetle's is bigger. (So a bigger window than this changes nothing for one.)
    static let most = CGSize(width: 720, height: 720)

    static func of(_ window: NSWindow) -> CGSize {
        let free = Floating.size(most, in: CGRect(x: 0, y: 0, width: window.frame.width, height: window.contentLayoutRect.height + Floating.margin))
        return CGSize(width: free.width.rounded(.down), height: free.height.rounded(.down))
    }
    /// Before the sheet is there: on the window in front.
    static var now: CGSize { NSApp?.mainWindow.map { of(under($0)) } ?? most }

    /// The window under a sheet, and under the sheet that one is on.
    static func under(_ w: NSWindow) -> NSWindow {
        var w = w
        while let p = w.sheetParent { w = p }
        return w
    }
}

/// Knows which window its sheet came down from, and how big that is.
private struct SheetProbe: NSViewRepresentable {
    var tell: (CGSize) -> Void

    final class Probe: NSView {
        var tell: (CGSize) -> Void = { _ in }
        private weak var under: NSWindow?
        private var heard: [NSObjectProtocol] = []

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            stop()
            guard window != nil else { return }
            // (It is given to its window before that is a sheet.)
            heard = [NotificationCenter.default.addObserver(forName: NSWindow.willBeginSheetNotification, object: nil, queue: .main) { [weak self] _ in
                DispatchQueue.main.async { self?.look() }
            }]
            DispatchQueue.main.async { [weak self] in self?.look() }
        }
        private func look() {
            guard let window, window.sheetParent != nil else { return }
            let root = SheetRoom.under(window)
            if under !== root {
                under = root
                heard.append(NotificationCenter.default.addObserver(forName: NSWindow.didResizeNotification, object: root, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.look() } })
            }
            tell(SheetRoom.of(root))
        }
        private func stop() { heard.forEach(NotificationCenter.default.removeObserver); heard = []; under = nil }
        deinit { heard.forEach(NotificationCenter.default.removeObserver) }
        override func hitTest(_ p: NSPoint) -> NSView? { nil }
    }

    func makeNSView(context: Context) -> Probe { let v = Probe(); v.tell = tell; return v }
    func updateNSView(_ v: Probe, context: Context) { v.tell = tell }
    func sizeThatFits(_ p: ProposedViewSize, nsView: Probe, context: Context) -> CGSize? { p.replacingUnspecifiedDimensions(by: .zero) }
}

// ---------- what a button opens beside itself ----------

extension View {
    /// What a popover holds: macOS puts it where it is whole, and here it is no taller or wider than the screen, so that it
    /// scrolls and isn't squeezed.
    func popoverSize(width: CGFloat? = nil, height: CGFloat? = nil) -> some View { modifier(PopoverSize(width: width, height: height)) }
}

private struct PopoverSize: ViewModifier {
    var width: CGFloat?, height: CGFloat?
    /// (With room for its arrow.)
    @State private var room = Floating.size(CGSize(width: 2000, height: 2000), in: CGRect(origin: .zero, size: NSScreen.room(or: NSApp?.keyWindow).size), margin: 24)

    func body(content: Content) -> some View {
        if let height { content.frame(width: width.map { min($0, room.width) }, height: min(height, room.height)) } else {
            // As tall as what is in it, which scrolls only where the screen is smaller.
            ViewThatFits(in: .vertical) {
                content
                ScrollView { content }
            }
            .frame(width: width.map { min($0, room.width) }).frame(maxHeight: room.height).fixedSize(horizontal: false, vertical: true)
        }
    }
}
