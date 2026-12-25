import Foundation

// The iPhone's (apps/ios/Shared/Core/Conditions.swift), without the part that asks iOS to show something ahead.

// A rule's condition made of others: all of these, any of them, not that. Worked out on the device
// from what it knows of itself, so it holds offline too. What the device can't tell counts as
// unknown, and an unknown never fires a rule.

/// What the device knows of itself at one moment. nil: it can't tell.
struct DeviceFacts: Sendable {
    var now = Date()
    /// The saved places it is inside of.
    var inside: Set<String>?
    /// Whether it is near one of the places a `near` condition looks for, by the condition's key.
    var near: [String: Bool] = [:]
    /// Connected Bluetooth audio devices.
    var bluetooth: [String]?
    /// The Wi-Fi network's name; `wifiKnown` false when it may not be read ("" when on none).
    var wifi: String?
    var wifiKnown = false
    /// 0 to 1.
    var battery: Double?
    var charging: Bool?
    /// The apps it can answer for, by lower-case name, and whether each is installed.
    var apps: [String: Bool] = [:]
    /// Everything it reports of itself (Beetle's `signals`), by name.
    var signals: [String: JSON] = [:]
}

enum Conditions {
    /// Everything a rule may be made of that a Mac works out (server/conditions.js KINDS). Not where it is, nor the
    /// Wi-Fi network's name or Bluetooth devices: macOS tells none of that without asking the person.
    static let kinds = ["time", "between", "app", "battery", "charging", "signal", "all", "any", "not"]

    /// How long after its moment a time still counts, when Beetle was asleep at it.
    static let grace: TimeInterval = 30 * 60

    static func composed(_ w: RuleWhen) -> Bool { ["all", "any", "not"].contains(w.kind) }

    /// Kinds that are always worked out here, alone too: none of them has a watcher of its own.
    static func evaluated(_ w: RuleWhen) -> Bool { composed(w) || ["between", "app", "battery", "charging", "signal"].contains(w.kind) }

    static func leaves(_ w: RuleWhen) -> [RuleWhen] { composed(w) ? w.parts.flatMap(leaves) : [w] }

    /// Whether it holds, or nil when the device can't tell.
    static func holds(_ w: RuleWhen, _ f: DeviceFacts) -> Bool? {
        switch w.kind {
        case "all":
            let got = w.parts.map { holds($0, f) }
            if got.contains(false) { return false }
            return got.isEmpty || got.contains(nil) ? nil : true
        case "any":
            let got = w.parts.map { holds($0, f) }
            if got.contains(true) { return true }
            return got.isEmpty || got.contains(nil) ? nil : false
        case "not": return w.parts.first.flatMap { holds($0, f) }.map { !$0 }
        case "place":
            guard let inside = f.inside, let p = w.place else { return nil }
            return inside.contains(p) != (w.event == "exit")
        case "near": return f.near[w.key]
        case "bluetooth":
            guard let on = f.bluetooth, let d = w.device?.trimmingCharacters(in: .whitespaces), !d.isEmpty else { return nil }
            return on.contains { $0.range(of: d, options: .caseInsensitive) != nil } != (w.event == "disconnect")
        case "wifi":
            guard f.wifiKnown, let n = w.network?.trimmingCharacters(in: .whitespaces), !n.isEmpty else { return nil }
            return ((f.wifi ?? "").range(of: n, options: .caseInsensitive) != nil) != (w.event == "disconnect")
        case "time": return time(w, f.now)
        case "between": return between(w, f.now)
        case "battery":
            guard let b = f.battery, w.below != nil || w.above != nil else { return nil }
            // 0.2 and 20 both mean a fifth.
            func share(_ v: Double) -> Double { v > 1 ? v / 100 : v }
            if let x = w.below, !(b < share(x)) { return false }
            if let x = w.above, !(b > share(x)) { return false }
            return true
        case "charging": return f.charging.map { $0 == (w.on ?? true) }
        case "app": return w.name.flatMap { f.apps[$0.lowercased()] }.map { $0 == (w.installed ?? true) }
        case "signal": return signal(w, f.signals[w.name ?? ""])
        default: return nil
        }
    }

    private static func signal(_ w: RuleWhen, _ v: JSON?) -> Bool? {
        guard let v, !v.isNull else { return nil }
        if w.below != nil || w.above != nil {
            guard let n = v.double else { return nil }
            if let x = w.below, !(n < x) { return false }
            if let x = w.above, !(n > x) { return false }
            return true
        }
        guard let want = w.equals, !want.isNull else { return nil }
        if let a = v.boolOrNil, let b = want.boolOrNil { return a == b }
        if let a = v.double, let b = want.double { return abs(a - b) < 1e-9 }
        // "headphones is true" when what is known is their name.
        if let b = want.boolOrNil, let s = v.string { return !s.isBlank == b }
        if case .array(let list) = v, let s = want.string { return list.contains { $0.string?.caseInsensitiveCompare(s) == .orderedSame } }
        guard let a = v.string, let b = want.string else { return nil }
        return a.caseInsensitiveCompare(b) == .orderedSame
    }

    // ---------- time ----------

    private static let weekdays = ["sun": 1, "mon": 2, "tue": 3, "wed": 4, "thu": 5, "fri": 6, "sat": 7]

    static func minutes(_ s: String?) -> Int? {
        guard let p = s?.split(separator: ":"), p.count >= 2, let h = Int(p[0]), let m = Int(p[1]), (0...24).contains(h), (0...59).contains(m), h * 60 + m <= 1440 else { return nil }
        return h * 60 + m
    }

    private static func calendar(_ w: RuleWhen) -> Calendar {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = w.tz.flatMap(TimeZone.init(identifier:)) ?? .current
        return cal
    }

    private static func on(_ w: RuleWhen, _ day: Date, _ cal: Calendar) -> Bool {
        let days = Set(w.days.compactMap { weekdays[String($0.lowercased().prefix(3))] })
        return days.isEmpty || days.contains(cal.component(.weekday, from: day))
    }

    private static func moment(_ minutes: Int, _ day: Date, _ cal: Calendar) -> Date? {
        minutes == 1440 ? cal.date(byAdding: .day, value: 1, to: day) : cal.date(bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: day)
    }

    /// From `from` to `to`, on `days`; one that ends before it begins runs past midnight, and
    /// belongs to the day it began.
    private static func between(_ w: RuleWhen, _ now: Date) -> Bool? {
        guard let a = minutes(w.from), let b = minutes(w.to) else { return nil }
        let cal = calendar(w), today = cal.startOfDay(for: now)
        for back in [0, -1] {
            guard let day = cal.date(byAdding: .day, value: back, to: today), on(w, day, cal), let start = moment(a, day, cal) else { continue }
            let next = b <= a ? cal.date(byAdding: .day, value: 1, to: day) ?? day : day
            if let end = moment(b, next, cal), now >= start, now < end { return true }
        }
        return false
    }

    /// A moment holds from when it comes, for as long as it is still worth acting on.
    private static func time(_ w: RuleWhen, _ now: Date) -> Bool? {
        if let at = w.at {
            guard let t = When.parse(at) else { return nil }
            return now >= t && now < t.addingTimeInterval(grace)
        }
        guard let m = minutes(w.time) else { return nil }
        let cal = calendar(w), today = cal.startOfDay(for: now)
        for back in [0, -1] {
            guard let day = cal.date(byAdding: .day, value: back, to: today), on(w, day, cal), let t = moment(m, day, cal) else { continue }
            if now >= t && now < t.addingTimeInterval(grace) { return true }
        }
        return false
    }

    /// Only of times, so the moments it begins to hold are known ahead, and iOS can show its
    /// notification on the minute with Beetle closed.
    static func timed(_ w: RuleWhen) -> Bool { leaves(w).allSatisfy { ["time", "between"].contains($0.kind) } }

    /// The moments it begins to hold after `now`, soonest first.
    static func begins(_ w: RuleWhen, after now: Date, count: Int, days: Int = 8) -> [Date] {
        guard timed(w) else { return [] }
        var marks = Set<Date>()
        for leaf in leaves(w) {
            if let at = leaf.at { if let t = When.parse(at) { marks.insert(t); marks.insert(t.addingTimeInterval(grace)) }; continue }
            let cal = calendar(leaf), today = cal.startOfDay(for: now)
            for i in -1...days {
                guard let day = cal.date(byAdding: .day, value: i, to: today) else { continue }
                if let m = minutes(leaf.time), let t = moment(m, day, cal) { marks.insert(t); marks.insert(t.addingTimeInterval(grace)) }
                for m in [minutes(leaf.from), minutes(leaf.to)] { if let m, let t = moment(m, day, cal) { marks.insert(t) } }
            }
        }
        func at(_ d: Date) -> Bool { var f = DeviceFacts(); f.now = d; return holds(w, f) == true }
        var out: [Date] = []
        for t in marks.sorted() where t > now && at(t) && !at(t.addingTimeInterval(-1)) {
            // Its own pause between two times.
            if let gap = w.again, let last = out.last, t.timeIntervalSince(last) < gap * 60 { continue }
            out.append(t)
            if out.count >= count { break }
        }
        return out
    }
}

extension Conditions {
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
