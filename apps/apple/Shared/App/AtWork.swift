import SwiftUI

/// Which silicons are at work now, whoever it is for, and at what, in the few words Beetle says of it ("Reading a file").
/// Each has a place of its own, so only its dot (and its chat's header) is drawn again when it changes, never the list.
@MainActor
final class AtWork {
    private static let each = Each { AtWork() }
    static var shared: AtWork { each.now }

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
