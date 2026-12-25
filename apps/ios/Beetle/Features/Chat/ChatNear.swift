import SwiftUI

/// Behind a picture of the thread: says whether it is in sight or not far from it, which is when it is
/// fetched and drawn. Told by the scroll view itself. SwiftUI's own geometry action leaves out a change
/// that comes back within one layout, as happens when a chat opens from the copy on this phone: its
/// pictures were then taken for far away, and stayed grey.
struct ChatNear: UIViewRepresentable {
    /// How far above and below what is in sight still counts.
    var margin: CGFloat = 700
    @Binding var near: Bool

    func makeUIView(context: Context) -> Probe {
        let v = Probe()
        v.isUserInteractionEnabled = false
        v.isAccessibilityElement = false
        return v
    }

    func updateUIView(_ v: Probe, context: Context) {
        v.margin = margin
        v.tell = { now in if near != now { near = now } }
    }

    static func dismantleUIView(_ v: Probe, coordinator: ()) { v.leave() }

    final class Probe: UIView {
        var margin: CGFloat = 700
        var tell: (Bool) -> Void = { _ in }
        private weak var scroll: UIScrollView?
        private var watching: [NSKeyValueObservation] = []
        private var now: Bool?

        override func didMoveToWindow() {
            super.didMoveToWindow()
            guard window != nil else { leave(); return }
            var up = superview
            while let v = up, !(v is UIScrollView) { up = v.superview }
            // (Outside a thread, as in a message lifted off it, there is nothing to be far from.)
            scroll = up as? UIScrollView
            let look: () -> Void = { [weak self] in MainActor.assumeIsolated { self?.look() } }
            watching = scroll.map { s in
                [s.observe(\.contentOffset) { _, _ in look() }, s.observe(\.contentSize) { _, _ in look() }, s.observe(\.bounds) { _, _ in look() }]
            } ?? []
            self.look()
        }

        override func layoutSubviews() {
            super.layoutSubviews()
            look()
        }

        func leave() { watching = []; scroll = nil }

        private func look() {
            guard window != nil else { return }
            var seen = true
            if let s = scroll {
                // Before the first layout nothing has a place yet.
                guard s.bounds.height > 0, bounds.height > 0 else { return }
                let me = convert(bounds, to: s)
                seen = me.maxY > s.bounds.minY - margin && me.minY < s.bounds.maxY + margin
            }
            guard seen != now else { return }
            now = seen
            // After this layout, and as it stands by then.
            DispatchQueue.main.async { [weak self] in if let self, let now = self.now { self.tell(now) } }
        }
    }
}
