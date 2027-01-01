import Foundation

/// Tells one thing at a time, in order: what comes while one is on its way goes out after it, once, as it is by then.
@MainActor
final class Latest {
    private let work: () async -> Void
    private var going: Task<Void, Never>?
    private var again = false

    init(_ work: @escaping () async -> Void) { self.work = work }

    func say() {
        guard going == nil else { again = true; return }
        going = Task {
            repeat { again = false; await work() } while again
            going = nil
        }
    }

    func said() async { await going?.value }
}
