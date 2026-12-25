import SwiftUI

/// Which silicons are at work now, whoever it is for, and at what, in the few words Beetle says of it ("Reading a file").
/// Each has a place of its own, so only its dot (and its chat's header) is drawn again when it changes, never the list.
@MainActor
final class AtWork {
    static let shared = AtWork()

    @Observable
    final class One { fileprivate(set) var doing: Doing? }

    private var all: [String: One] = [:]

    /// Its place, made when first asked for: whoever draws it hears of the next change.
    func of(_ handle: String) -> One {
        if let one = all[handle] { return one }
        let one = One()
        all[handle] = one
        return one
    }

    /// What `handle` does, as far as it counts: only while it runs.
    func doing(_ handle: String?, _ state: String?) -> Doing? { handle.flatMap { state == "running" ? of($0).doing : nil } }

    /// `doing` of one silicon: `{ say, since }`, or null when it rests. (Nothing at all from an older Beetle.)
    func heard(_ handle: String, _ j: JSON) {
        let next = Doing(j)
        if next == nil && all[handle] == nil { return }
        let one = of(handle)
        if one.doing != next { one.doing = next }
    }

    /// The same, in what is said of its state as a whole.
    func heard(_ handle: String, status: JSON) { if let d = status.object?["doing"] { heard(handle, d) } }

    /// The feed's whole set, on each new stream: who is not in it has stopped.
    func whole(_ j: JSON) {
        let now = j.object ?? [:]
        for handle in all.keys where now[handle] == nil { heard(handle, .null) }
        for (handle, d) in now { heard(handle, d) }
    }

    func forget() { for one in all.values where one.doing != nil { one.doing = nil } }
}

/// A silicon's state on its picture: green while it runs, and Beetle's blue, breathing gently, while it is at work.
struct StateDot: View {
    var handle: String?
    var state: String?
    var size: CGFloat = 10
    /// The ring around it, in the colour of what is behind.
    var ring: CGFloat = 2.5

    var body: some View {
        if let doing = AtWork.shared.doing(handle, state) {
            WorkingDot(size: size).padding(ring).background(Ui.background, in: Circle())
                .accessibilityElement().accessibilityLabel("At work").accessibilityValue(doing.say)
        } else if let c = stateTone(state) {
            Circle().fill(c).frame(width: size, height: size).padding(ring).background(Ui.background, in: Circle())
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
