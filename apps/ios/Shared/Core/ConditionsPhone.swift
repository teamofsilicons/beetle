import Foundation

// What of a rule is the iPhone’s and iPad’s alone.
extension Conditions {
    /// Everything a rule may be made of that is worked out here (server/conditions.js KINDS).
    static let kinds = ["place", "near", "time", "bluetooth", "wifi", "between", "app", "battery", "charging", "signal", "beside", "all", "any", "not"]

    /// Whether iOS may let it fire only later than it came true: it wakes Beetle for places and
    /// for nothing else, so a battery, a network or a device is seen when Beetle next looks.
    static func late(_ w: RuleWhen) -> Bool {
        if timed(w) { return false }
        let kinds = Set(leaves(w).map(\.kind))
        return !kinds.subtracting(["place", "near", "between"]).isEmpty
    }
}
