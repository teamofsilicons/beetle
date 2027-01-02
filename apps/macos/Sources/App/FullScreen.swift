import AppKit

/// In full screen the Mac keeps a window's title bar in a window of its own, over the page, and shows it when the pointer
/// goes to the top: white, and with a toolbar taller than Beetle's own bar, which it covered with all that is in it. Out of
/// sight it still took every press up there. Beetle's bar is always there and has room for the three buttons: so the (empty)
/// toolbar is put away while the window is in full screen, and of the low strip that is left only the buttons are seen, in
/// that room. Nothing on the page is covered, and nothing moves.
@MainActor
enum FullScreenBar {
    static func watch(_ w: BeetleWindow) {
        let bar = w.toolbar
        func on(_ name: Notification.Name, _ run: @escaping @MainActor (NSWindow) -> Void) {
            NotificationCenter.default.addObserver(forName: name, object: w, queue: nil) { [weak w] _ in MainActor.assumeIsolated { if let w { run(w) } } }
        }
        on(NSWindow.willEnterFullScreenNotification) { w in
            w.toolbar = nil
            // (Should the Mac not take it there after all.)
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak w] in if let w, !w.styleMask.contains(.fullScreen) { w.toolbar = bar } }
        }
        // (Put back any sooner, the buttons stay where they were without it.)
        on(NSWindow.didExitFullScreenNotification) { $0.toolbar = bar }
    }

    /// Leaves only the buttons of the strip to be seen. (It is found by them, which are in it then: whatever a system calls
    /// it, and however it draws it. It may draw it again, so this is done whenever the window is brought up to date.)
    static func bare(_ w: NSWindow) {
        guard w.styleMask.contains(.fullScreen) else { return }
        let buttons = [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton].compactMap { w.standardWindowButton($0) }
        guard let one = buttons.first, let strip = one.window, strip !== w else { return }
        if strip.isOpaque || strip.backgroundColor != .clear { strip.isOpaque = false; strip.backgroundColor = .clear }
        if strip.hasShadow { strip.hasShadow = false }
        var at: NSView = one
        while let over = at.superview {
            for v in over.subviews where v !== at && !buttons.contains(where: { $0.isDescendant(of: v) }) && v.alphaValue != 0 { v.alphaValue = 0 }
            at = over
        }
        // While it is out it would take every press along the top, also where nothing of it is seen. So it hears the pointer
        // only at the buttons, and anywhere else Beetle's bar does.
        let out = strip.alphaValue > 0, pointer = NSEvent.mouseLocation
        let deaf = out && !buttons.contains { strip.convertToScreen($0.convert($0.bounds, to: nil)).insetBy(dx: -6, dy: -6).contains(pointer) }
        if strip.ignoresMouseEvents != deaf { strip.ignoresMouseEvents = deaf }
        if out { follow() }
    }

    private static var following: Timer?
    /// Where the pointer is, for as long as a strip is out: nothing else says that it came off the buttons.
    private static func follow() {
        guard following == nil else { return }
        let t = Timer(timeInterval: 0.04, repeats: true) { _ in
            MainActor.assumeIsolated {
                let full = NSApp.windows.filter { $0 is BeetleWindow && $0.styleMask.contains(.fullScreen) }
                full.forEach(bare)
                if !full.contains(where: { w in w.standardWindowButton(.closeButton)?.window.map { $0 !== w && $0.alphaValue > 0 } ?? false }) { following?.invalidate(); following = nil }
            }
        }
        RunLoop.main.add(t, forMode: .common)
        following = t
    }
}
