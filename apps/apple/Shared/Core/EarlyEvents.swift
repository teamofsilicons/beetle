import Foundation

/// What the feed said for an account nobody knows here yet: one that was just added, or that has another id by now. It waits in its
/// order until the accounts have been read, and then it is as if it came then. Nothing of it is ever taken for the one in use.
struct EarlyEvents {
    private(set) var waiting: [(of: String, ev: JSON)] = []
    static let most = 500

    /// Whether it has to wait: also one for an account that is known by now, while an earlier one of it does.
    mutating func holds(_ ev: JSON, of id: String, known: (String) -> Bool) -> Bool {
        guard !known(id) || waiting.contains(where: { $0.of == id }) else { return false }
        waiting.append((id, ev))
        if waiting.count > Self.most { waiting.removeFirst() }
        return true
    }
    func unknown(_ known: (String) -> Bool) -> Bool { waiting.contains { !known($0.of) } }
    /// Those that can be handled now, in their order. Those of accounts that aren't here after all go.
    mutating func release(_ known: (String) -> Bool) -> [(of: String, ev: JSON)] { defer { waiting = [] }; return waiting.filter { known($0.of) } }
}
