import AppKit

// Which room there is on a Mac for what floats (Look/Floating.swift in ../apple/Shared says where in it a thing goes): a
// window of its own has the screen, clear of the menu bar and the Dock; a sheet has the window it came down from
// (SheetSize.swift).

extension NSScreen {
    /// Of the screen this point is on, or the one this window is on.
    static func room(at p: NSPoint? = nil, or window: NSWindow? = nil) -> NSRect {
        (p.flatMap { p in screens.first { $0.frame.contains(p) } } ?? window?.screen ?? main)?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1400, height: 900)
    }
}

/// The small windows over everything (a call, one asked to be taken here, what runs on this Mac): whole on the screen
/// wherever they were left, also once another screen is gone or has another size.
@MainActor
enum OnScreen {
    /// Puts it there, moved no further than it has to be.
    static func put(_ w: NSWindow, at f: NSRect? = nil, margin: CGFloat = Floating.margin, animate: Bool = false) {
        let to = f ?? w.frame, room = NSScreen.room(at: most(of: to))
        w.setFrame(Floating.inside(to, room, margin: margin), display: true, animate: animate)
    }

    /// The place on the screen that most of it is on, if any.
    private static func most(of f: NSRect) -> NSPoint? {
        func seen(_ s: NSScreen) -> CGFloat { let i = s.visibleFrame.intersection(f); return i.isNull ? 0 : i.width * i.height }
        guard let s = NSScreen.screens.max(by: { seen($0) < seen($1) }), seen(s) > 0 else { return nil }
        return NSPoint(x: s.frame.midX, y: s.frame.midY)
    }

    /// From now on, as long as it is there.
    static func keep(_ w: NSWindow, margin: CGFloat = Floating.margin) {
        if heard == nil {
            heard = NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { _ in
                MainActor.assumeIsolated {
                    kept.removeAll { $0.window == nil }
                    for k in kept { if let w = k.window, w.isVisible { put(w, margin: k.margin) } }
                }
            }
        }
        kept.append(Kept(window: w, margin: margin))
    }
    private struct Kept { weak var window: NSWindow?; var margin: CGFloat }
    private static var kept: [Kept] = [], heard: NSObjectProtocol?
}
