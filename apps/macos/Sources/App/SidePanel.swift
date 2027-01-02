import AppKit
import SwiftUI

/// How what stands beside a page comes and goes, and how the page makes room for it.
enum Slide {
    static let time = 0.28
    static var animation: Animation { .smooth(duration: time) }

    /// Draws a layer on its way from where it was, while it is already where it will be. The system's compositor does
    /// it: Beetle has nothing to do for it while it goes on.
    static func from(_ by: CGFloat, _ key: String = "transform.translation.x", bounce: CGFloat = 0, time: Double = Slide.time) -> CASpringAnimation {
        let a = CASpringAnimation(perceptualDuration: time, bounce: bounce)
        a.keyPath = key
        a.fromValue = by
        a.toValue = 0
        a.isAdditive = true
        a.duration = a.settlingDuration
        // As often as the screen can: the system may otherwise settle for half.
        a.preferredFrameRateRange = CAFrameRateRange(minimum: 80, maximum: 240, preferred: 120)
        return a
    }
}

/// A panel at a side of the window, in a drawing of its own: what changes in it draws nothing beside it again, and it
/// slides in one piece. `keep`: put away, it stays as it is for the next time; else it is made when it is opened.
struct SidePanel<Content: View>: NSViewRepresentable {
    var shown: Bool
    var edge: HorizontalEdge
    var keep = false
    /// Made only once what it stands beside is there and at rest.
    var soon = false
    /// The list of chats: as wide as the person made it, with an edge they drag.
    var list = false
    /// It is a sheet of its own, with a strip of the base before it.
    var paper = false
    @ViewBuilder var content: () -> Content

    /// What slides: the panel's ground, and what is on it. A panel not made yet sets out empty and is filled the moment
    /// after: the system moves it meanwhile, so what it takes to make it holds nothing up.
    private final class Sheet: NSView {
        override var isFlipped: Bool { true }
        override var wantsUpdateLayer: Bool { true }
        override init(frame: NSRect) { super.init(frame: frame); wantsLayer = true }
        required init?(coder: NSCoder) { nil }
        private let ground = CALayer(), edge = PaperEdge.Lies(frame: .zero)
        /// The list: it is the base itself.
        var base = false { didSet { if base != oldValue { needsDisplay = true } } }
        var paper = false {
            didSet {
                guard paper != oldValue else { return }
                if paper { layer?.insertSublayer(ground, at: 0); addSubview(edge) }
                needsDisplay = true
                lay()
            }
        }
        /// Where what is on it lies.
        var inner: NSRect { paper ? NSRect(x: Paper.gap, y: 0, width: max(0, bounds.width - Paper.gap), height: bounds.height) : bounds }
        func hold(_ v: NSView) { v.frame = inner; addSubview(v, positioned: .below, relativeTo: paper ? edge : nil) }
        override func updateLayer() {
            layer?.backgroundColor = NSColor(base || paper ? Ui.canvas : Ui.background).cgColor
            ground.backgroundColor = NSColor(Ui.background).cgColor
        }
        private func lay() {
            CATransaction.begin(); CATransaction.setDisableActions(true); ground.frame = inner; CATransaction.commit()
            subviews.forEach { $0.frame = inner }
        }
        override func setFrameSize(_ s: NSSize) { super.setFrameSize(s); lay() }
    }

    final class Holder: NSView {
        private let sheet = Sheet(frame: .zero)
        private var host: NSHostingView<AnyView>?
        private var edge = HorizontalEdge.leading
        private(set) var shown = false
        private var turn = 0, waits = false
        private var grip: ListWidth.Edge?

        override var isFlipped: Bool { true }
        override init(frame: NSRect) { super.init(frame: frame); wantsLayer = true }
        required init?(coder: NSCoder) { nil }

        /// It is the list: where its edge is dragged to it is, at once.
        func drags() {
            guard grip == nil else { return }
            sheet.base = true
            let g = ListWidth.Edge(frame: .zero)
            grip = g
            ListWidth.shared.moved.append { [weak self] in self?.place() }
            place()
        }
        func isPaper() { sheet.paper = true }
        private var wide: CGFloat { grip == nil ? bounds.width : ListWidth.shared.now }

        private func fill(_ content: AnyView) {
            if let host { host.rootView = content; return }
            let h = NSHostingView(rootView: content)
            h.sizingOptions = []
            h.safeAreaRegions = []
            sheet.hold(h)
            host = h
        }

        func put(_ on: Bool, _ edge: HorizontalEdge, keep: Bool, soon: Bool, slide: Bool, _ content: () -> AnyView) {
            self.edge = edge
            let sets = on && !shown && slide && host == nil
            if on && !sets { fill(content()) } else if keep && !on && host == nil {
                if !soon { fill(content()) } else if !waits {
                    waits = true
                    let all = content()
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { [weak self] in 
                        guard let self, self.host == nil, self.window != nil else { return }
                        // Once in the window, or it isn't made; then away till it is opened.
                        self.fill(all)
                        self.place()
                        self.addSubview(self.sheet)
                        self.sheet.layoutSubtreeIfNeeded()
                        if !self.shown { self.sheet.removeFromSuperview() }
                    }
                }
            }
            guard on != shown else { return }
            shown = on
            turn += 1
            let mine = turn
            let was = sheet.superview == nil ? away : sheet.frame.minX
            if sheet.superview == nil { addSubview(sheet) }
            place()
            if sets {
                let all = content()
                DispatchQueue.main.async { [weak self] in if let self, self.turn == mine { self.fill(all) } }
            }
            let done = { [weak self] in
                guard let self, self.turn == mine, !self.shown else { return }
                // (Out of the window, not hidden in it: see `ChatDeck`.)
                self.sheet.removeFromSuperview()
                if !keep { self.host?.removeFromSuperview(); self.host = nil }
            }
            guard slide, let w = window, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else { done(); return }
            let steady = Steady(w)
            CATransaction.begin()
            CATransaction.setCompletionBlock { steady.end(); done() }
            sheet.layer?.add(Slide.from(was - sheet.frame.minX), forKey: nil)
            CATransaction.commit()
        }

        private var away: CGFloat { edge == .leading ? -wide : bounds.width }

        private func place() {
            let f = NSRect(x: shown ? 0 : away, y: 0, width: wide, height: bounds.height)
            if sheet.frame != f { sheet.frame = f }
            guard let grip else { return }
            grip.frame = NSRect(x: f.maxX - ListWidth.Edge.inside, y: 0, width: ListWidth.Edge.wide, height: f.height)
            if !shown { grip.removeFromSuperview() } else if grip.superview == nil || subviews.last !== grip { addSubview(grip) }
        }

        override func setFrameSize(_ s: NSSize) { super.setFrameSize(s); place() }
        override func hitTest(_ p: NSPoint) -> NSView? { shown ? super.hitTest(p).flatMap { $0 === self ? nil : $0 } : nil }
    }

    func sizeThatFits(_ p: ProposedViewSize, nsView: Holder, context: Context) -> CGSize? { p.replacingUnspecifiedDimensions(by: CGSize(width: 300, height: 600)) }
    func makeNSView(context: Context) -> Holder { Holder(frame: .zero) }
    func updateNSView(_ v: Holder, context: Context) {
        if list { v.drags() }
        if paper { v.isPaper() }
        v.put(shown, edge, keep: keep, soon: soon, slide: context.transaction.animation != nil) { AnyView(content().tint(Ui.accent).noWritingTools()) }
    }
}
