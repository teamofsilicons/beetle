import Foundation

/// Turns of a silicon that only worked, with nothing said between them, are one line of the chat: "Worked 6 min · 24 steps".
/// The same rule in every app (the web's: web/tab/tab.js, `runs`).
enum WorkRuns {
    /// It worked and said nothing. A turn that failed or was stopped is not one of these: it is seen on its own.
    static func only(_ e: Entry) -> Bool { e.role == "silicon" && !e.bubbly && !e.steps.isEmpty && !e.failed && !e.stopped }

    /// Two turns, one right after the other, are on one line.
    static func together(_ a: Entry, _ b: Entry) -> Bool { only(a) && only(b) && (a.from?.id ?? "") == (b.from?.id ?? "") }

    /// The time and the steps of all of them.
    static func words(_ turns: [Entry]) -> String {
        let steps = turns.reduce(0) { $0 + $1.steps.count }
        return "Worked\(time(turns.compactMap(\.ms)).map { " \($0)" } ?? "") · \(steps) step\(steps == 1 ? "" : "s")"
    }

    /// "16s", "6 min", "1 h 5 min"; nil when none of them kept it.
    static func time(_ ms: [Int]) -> String? {
        guard ms.contains(where: { $0 > 0 }) else { return nil }
        let s = Int((Double(ms.reduce(0, +)) / 1000).rounded())
        if s < 60 { return "\(max(1, s))s" }
        let m = Int((Double(s) / 60).rounded())
        if m < 60 { return "\(m) min" }
        return "\(m / 60) h" + (m % 60 == 0 ? "" : " \(m % 60) min")
    }
}
