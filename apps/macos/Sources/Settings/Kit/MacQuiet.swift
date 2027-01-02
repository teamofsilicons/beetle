import Foundation

/// The hours this Mac keeps still: messages come without a sound or a banner. Calls, and questions that wait for an answer,
/// still do. Kept on this Mac alone, as each Beetle keeps its own.
struct MacQuiet: Equatable {
    var on = false
    /// Minutes of the day.
    var from = 22 * 60, to = 7 * 60

    init(on: Bool = false, from: Int = 22 * 60, to: Int = 7 * 60) { self.on = on; self.from = from; self.to = to }

    /// From 22:00 to 7:00 goes over midnight; the same twice is the whole day.
    func holds(_ minute: Int) -> Bool {
        guard on else { return false }
        if from == to { return true }
        return from < to ? minute >= from && minute < to : minute >= from || minute < to
    }
    func holds(at date: Date, _ calendar: Calendar = .current) -> Bool {
        let c = calendar.dateComponents([.hour, .minute], from: date)
        return holds((c.hour ?? 0) * 60 + (c.minute ?? 0))
    }

    static var now: Bool { Prefs.shared.still.holds(at: Date()) }
}

extension Prefs {
    var still: MacQuiet {
        get { let j = d["still"] ?? .null; return MacQuiet(on: j.b("on"), from: j.io("from") ?? 22 * 60, to: j.io("to") ?? 7 * 60) }
        set { d["still"] = .of(["on": newValue.on, "from": newValue.from, "to": newValue.to]) }
    }
}
