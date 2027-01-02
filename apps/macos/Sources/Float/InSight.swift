import AppKit
import SwiftUI

/// For what comes up beside a thing in a long list: how much of the list's height is in sight, counted from the top of that
/// thing; nil as long as all of the thing is. Asked as it comes up and when the list stops moving, never while it moves.
struct InSight: NSViewRepresentable {
    var tell: (ClosedRange<CGFloat>?) -> Void

    final class Probe: NSView {
        var tell: (ClosedRange<CGFloat>?) -> Void = { _ in }
        private var heard: NSObjectProtocol?
        private var last: ClosedRange<CGFloat>?

        override var isFlipped: Bool { true }
        override func hitTest(_ p: NSPoint) -> NSView? { nil }
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            if let heard { NotificationCenter.default.removeObserver(heard) }
            heard = nil
            guard window != nil, let list = enclosingScrollView else { return }
            heard = NotificationCenter.default.addObserver(forName: NSScrollView.didEndLiveScrollNotification, object: list, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.look() } }
            look()
        }
        override func setFrameSize(_ s: NSSize) { let new = s != frame.size; super.setFrameSize(s); if new { look() } }
        deinit { if let heard { NotificationCenter.default.removeObserver(heard) } }

        private func look() {
            guard bounds.height > 0, let list = enclosingScrollView?.contentView else { return }
            let all = convert(list.bounds, from: list)
            let now = all.minY <= -Floating.margin && all.maxY >= bounds.maxY + Floating.margin || all.height <= 0 ? nil : all.minY...all.maxY
            guard now != last else { return }
            last = now
            DispatchQueue.main.async { [weak self] in self?.tell(now) }
        }
    }

    func makeNSView(context: Context) -> Probe { let v = Probe(); v.tell = tell; return v }
    func updateNSView(_ v: Probe, context: Context) { v.tell = tell }
    func sizeThatFits(_ p: ProposedViewSize, nsView: Probe, context: Context) -> CGSize? { p.replacingUnspecifiedDimensions(by: .zero) }
}
