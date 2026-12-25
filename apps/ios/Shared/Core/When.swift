import Foundation

/// Times as Beetle's lists show them: the time today, then the day this week, then the date.
enum When {
    private static let isoFraction: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f
    }()
    private static let isoPlain: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime]; return f
    }()
    private static let lock = NSLock()
    private static var formatters: [String: DateFormatter] = [:]

    private static func formatter(_ key: String, _ make: (DateFormatter) -> Void) -> DateFormatter {
        lock.lock(); defer { lock.unlock() }
        if let f = formatters[key] { return f }
        let f = DateFormatter()
        make(f)
        formatters[key] = f
        return f
    }

    private static var time: DateFormatter { formatter("time") { $0.timeStyle = .short; $0.dateStyle = .none } }
    private static var day: DateFormatter { formatter("day") { $0.setLocalizedDateFormatFromTemplate("EEE") } }
    private static var date: DateFormatter { formatter("date") { $0.setLocalizedDateFormatFromTemplate("d MMM") } }
    private static var longDate: DateFormatter { formatter("long") { $0.setLocalizedDateFormatFromTemplate("EEEE d MMMM") } }
    private static var exactly: DateFormatter { formatter("exact") { $0.dateStyle = .medium; $0.timeStyle = .short } }
    private static var toTheSecond: DateFormatter { formatter("second") { $0.dateStyle = .medium; $0.timeStyle = .medium } }

    static func parse(_ iso: String?) -> Date? {
        guard let iso, !iso.isEmpty else { return nil }
        lock.lock(); defer { lock.unlock() }
        return isoFraction.date(from: iso) ?? isoPlain.date(from: iso)
    }

    static func iso(_ date: Date = Date()) -> String {
        lock.lock(); defer { lock.unlock() }
        return isoFraction.string(from: date)
    }

    static func short(_ iso: String?) -> String {
        guard let t = parse(iso) else { return "" }
        let cal = Calendar.current
        if cal.isDateInToday(t) { return time.string(from: t) }
        if let week = cal.date(byAdding: .day, value: -6, to: cal.startOfDay(for: Date())), t > week { return day.string(from: t) }
        return date.string(from: t)
    }

    /// The day and the time, as a message's Info says them.
    static func exact(_ iso: String?) -> String? { parse(iso).map { exactly.string(from: $0) } }

    /// To the second, with the time as it was written: for looking into a message.
    static func stamp(_ iso: String?) -> String { parse(iso).map { "\(toTheSecond.string(from: $0)) · \(iso ?? "")" } ?? "" }

    private static var monthLine: DateFormatter { formatter("month") { $0.setLocalizedDateFormatFromTemplate("MMMM yyyy") } }

    /// The month a list is grouped by: "This month", or "October 2026".
    static func month(_ iso: String?) -> String {
        guard let t = parse(iso) else { return "Earlier" }
        return Calendar.current.isDate(t, equalTo: Date(), toGranularity: .month) ? "This month" : monthLine.string(from: t)
    }

    static func clock(_ iso: String?) -> String { parse(iso).map { time.string(from: $0) } ?? "" }

    /// The line between days in a chat: "Today", "Yesterday", or the date.
    static func dayLine(_ iso: String?) -> String {
        guard let t = parse(iso) else { return "" }
        let cal = Calendar.current
        if cal.isDateInToday(t) { return "Today" }
        if cal.isDateInYesterday(t) { return "Yesterday" }
        return longDate.string(from: t)
    }

    static func sameDay(_ a: String?, _ b: String?) -> Bool {
        guard let x = parse(a), let y = parse(b) else { return false }
        return Calendar.current.isDate(x, inSameDayAs: y)
    }

    static func minutesApart(_ a: String?, _ b: String?) -> Int {
        guard let x = parse(a), let y = parse(b) else { return .max }
        return Int(abs(x.timeIntervalSince(y)) / 60)
    }

    /// "2 h 14 min", "3 days", "40 min": how long until a limit starts over (web/home.js until).
    static func until(_ iso: String?) -> String {
        guard let t = parse(iso) else { return "" }
        let s = Int(t.timeIntervalSinceNow)
        if s <= 60 { return "under a minute" }
        if s < 3600 { return "\(Int((Double(s) / 60).rounded())) min" }
        if s < 86400 {
            let h = s / 3600
            let m = Int((Double(s % 3600) / 60).rounded())
            return m > 0 ? "\(h) h \(m) min" : "\(h) h"
        }
        let d = Int((Double(s) / 86400).rounded())
        return "\(d) day\(d == 1 ? "" : "s")"
    }

    static func ago(_ iso: String?) -> String {
        guard let t = parse(iso) else { return "never" }
        let s = Int(-t.timeIntervalSinceNow)
        if s < 60 { return "just now" }
        if s < 3600 { return "\(s / 60) min ago" }
        if s < 86400 { return "\(s / 3600) h ago" }
        return short(iso)
    }

    static func duration(ms: Int) -> String {
        let s = max(0, ms / 1000)
        return String(format: "%d:%02d", s / 60, s % 60)
    }
}

func bytes(_ n: Int?) -> String {
    guard let n, n > 0 else { return "" }
    let kb = Double(n) / 1024
    if kb < 1 { return "\(n) B" }
    if kb < 1024 { return "\(Int(kb.rounded())) KB" }
    if kb < 1024 * 1024 { return String(format: "%.1f MB", kb / 1024) }
    return String(format: "%.1f GB", kb / 1024 / 1024)
}
