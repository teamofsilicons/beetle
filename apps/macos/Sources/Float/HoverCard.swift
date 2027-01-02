import AppKit
import SwiftUI

extension View {
    /// A small card about this, while the pointer rests on it: over it, or under it where there is no room. A press goes to
    /// what it lies on.
    func hoverCard<Card: View>(@ViewBuilder _ card: @escaping @MainActor () -> Card) -> some View { overlay { HoverSpot { AnyView(card()) } } }
}

/// The card: a window of its own, so that the edge of Beetle's can't cut it, and whole on the screen wherever that is.
@MainActor
final class HoverCard {
    static let shared = HoverCard()
    /// How long the pointer rests first. From one card to the next there is no wait.
    private static let wait = 0.25

    private(set) var panel: NSPanel?
    private weak var about: NSView?
    private var coming: DispatchWorkItem?, going: DispatchWorkItem?
    private var heard: [NSObjectProtocol] = [], watch: Any?

    func rest(on v: NSView, _ card: @escaping @MainActor () -> AnyView) {
        coming?.cancel(); going?.cancel()
        let show = DispatchWorkItem { [weak self, weak v] in MainActor.assumeIsolated { if let self, let v { self.show(card(), about: v) } } }
        coming = show
        if panel != nil { show.perform() } else { DispatchQueue.main.asyncAfter(deadline: .now() + Self.wait, execute: show) }
    }

    func leave(_ v: NSView) {
        coming?.cancel()
        guard about === v else { return }
        let go = DispatchWorkItem { [weak self] in MainActor.assumeIsolated { self?.close() } }
        going = go
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.06, execute: go)
    }

    func show(_ card: AnyView, about v: NSView) {
        guard let window = v.window, window.isVisible, !BeetleMenu.isOpen else { return }
        let thing = window.convertToScreen(v.convert(v.bounds, to: nil)), room = NSScreen.room(at: NSPoint(x: thing.midX, y: thing.midY), or: window)
        let ground = { (inside: AnyView) in
            AnyView(inside.background(Ui.background, in: Shapes.container).overlay { Shapes.container.strokeBorder(Ui.border) }.clipShape(Shapes.container).tint(Ui.accent))
        }
        var host = NSHostingView(rootView: ground(card))
        let wants = host.fittingSize, f = Floating.beside(thing, wants, in: room, sides: [.over, .under], line: .end, gap: 6, up: true)
        let cut = f.height < wants.height - 0.5 || f.width < wants.width - 0.5
        if cut { host = NSHostingView(rootView: ground(AnyView(ScrollView([.horizontal, .vertical]) { card }))) }
        host.sizingOptions = []
        let p = panel ?? make()
        // (One that doesn't fit is scrolled in; any other is only looked at.)
        p.ignoresMouseEvents = !cut
        p.appearance = window.effectiveAppearance
        p.level = NSWindow.Level(max(NSWindow.Level.floating.rawValue, window.level.rawValue + 1))
        p.contentView = host
        p.setFrame(f, display: true)
        p.invalidateShadow()
        if panel == nil {
            panel = p
            listen(window)
            p.orderFrontRegardless()
        }
        about = v
    }

    func close() {
        coming?.cancel(); going?.cancel()
        heard.forEach(NotificationCenter.default.removeObserver); heard = []
        if let watch { NSEvent.removeMonitor(watch) }
        watch = nil
        panel?.orderOut(nil)
        panel = nil
        about = nil
    }

    private func make() -> NSPanel {
        let p = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        p.isReleasedWhenClosed = false
        p.isOpaque = false
        p.backgroundColor = .clear
        p.hasShadow = true
        p.animationBehavior = .none
        p.hidesOnDeactivate = true
        p.collectionBehavior = [.fullScreenAuxiliary, .moveToActiveSpace, .ignoresCycle]
        // Whatever it says is in the words of what it is about too.
        p.setAccessibilityElement(false)
        return p
    }

    /// It is gone as soon as anything is done.
    private func listen(_ window: NSWindow) {
        for n in [NSWindow.didResizeNotification, NSWindow.willMoveNotification, NSWindow.willCloseNotification, NSWindow.willBeginSheetNotification] {
            heard.append(NotificationCenter.default.addObserver(forName: n, object: window, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.close() } })
        }
        watch = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .keyDown, .scrollWheel]) { [weak self] e in
            MainActor.assumeIsolated { if let self, e.window !== self.panel { self.close() } }
            return e
        }
    }
}

/// Feels the pointer, and nothing else of it.
private struct HoverSpot: NSViewRepresentable {
    var card: @MainActor () -> AnyView

    final class Spot: NSView {
        var card: (@MainActor () -> AnyView)?
        override func hitTest(_ p: NSPoint) -> NSView? { nil }
        override func updateTrackingAreas() {
            super.updateTrackingAreas()
            trackingAreas.forEach(removeTrackingArea)
            addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseEnteredAndExited, .activeInActiveApp, .inVisibleRect], owner: self))
        }
        override func mouseEntered(with e: NSEvent) { if let card { HoverCard.shared.rest(on: self, card) } }
        override func mouseExited(with e: NSEvent) { HoverCard.shared.leave(self) }
        override func viewDidMoveToWindow() { super.viewDidMoveToWindow(); if window == nil { HoverCard.shared.leave(self) } }
    }

    func makeNSView(context: Context) -> Spot { let v = Spot(); v.card = card; return v }
    func updateNSView(_ v: Spot, context: Context) { v.card = card }
    func sizeThatFits(_ p: ProposedViewSize, nsView: Spot, context: Context) -> CGSize? { p.replacingUnspecifiedDimensions(by: .zero) }
}
