import Foundation

// What of a rule is the Mac’s alone.
extension Conditions {
    /// Everything a rule may be made of that a Mac works out (server/conditions.js KINDS). Not where it is, nor the
    /// Wi-Fi network's name or Bluetooth devices: macOS tells none of that without asking the person.
    static let kinds = ["time", "between", "app", "battery", "charging", "signal", "all", "any", "not"]

    static func key(_ r: Rule) -> String { "\(r.id)|\(r.when.hashed)" }

    /// The rules that began to hold since `held`, and what holds now. One that holds as it arrives is not news,
    /// and one it can't tell of stays as it was.
    static func news(_ rules: [Rule], _ facts: DeviceFacts, held: [String: Bool]) -> (fired: [Rule], held: [String: Bool]) {
        var out: [String: Bool] = [:], fired: [Rule] = []
        for r in rules where !r.paused {
            let k = key(r)
            guard let now = holds(r.when, facts) else { out[k] = held[k]; continue }
            out[k] = now
            guard now, held[k] == false else { continue }
            if let gap = r.when.again, let last = When.parse(r.firedAt), facts.now.timeIntervalSince(last) < gap * 60 { continue }
            fired.append(r)
        }
        return (fired, out)
    }

    /// The moment a rule of times alone began to hold: the same on every device, so its silicon hears of it once.
    static func moment(_ r: Rule, _ now: Date) -> Date? {
        guard timed(r.when) else { return nil }
        return begins(r.when, after: now.addingTimeInterval(-grace - 1), count: 40, days: 1).last { $0 <= now }
    }
}
