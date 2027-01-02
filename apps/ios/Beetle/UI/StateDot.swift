import SwiftUI

/// A silicon's state on its picture: green while it runs, and Beetle's blue, breathing gently, while it is at work.
struct StateDot: View {
    var handle: String?
    var state: String?
    var size: CGFloat = 10
    /// The ring around it, in the colour of what is behind.
    var ring: CGFloat = 2.5
    var on = Ui.background

    var body: some View {
        if let doing = AtWork.shared.doing(handle, state) {
            WorkingDot(size: size).padding(ring).background(on, in: Circle())
                .accessibilityElement().accessibilityLabel("At work").accessibilityValue(doing.say)
        } else if let c = stateTone(state) {
            Circle().fill(c).frame(width: size, height: size).padding(ring).background(on, in: Circle())
        }
    }
}

/// Drawn from the clock, as `Dots` are: a repeating animation takes hold of the row's own place.
struct WorkingDot: View {
    var size: CGFloat = 10
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 20, paused: still)) { t in
            Circle().fill(Ui.accent).frame(width: size, height: size).opacity(still ? 1 : Self.light(t.date.timeIntervalSinceReferenceDate))
        }
    }

    /// Full, down to a little under half, and back, every two seconds.
    static func light(_ t: Double) -> Double { 0.72 + 0.28 * cos(.pi * t) }
}
