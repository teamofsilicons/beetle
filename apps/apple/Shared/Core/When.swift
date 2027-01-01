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
    private static var dateFar: DateFormatter { formatter("dateFar") { $0.setLocalizedDateFormatFromTemplate("d MMM yyyy") } }
    private static var longFar: DateFormatter { formatter("longFar") { $0.setLocalizedDateFormatFromTemplate("EEEE d MMMM yyyy") } }
    /// So long ago that a day and a month could be taken for the coming ones: then the year is said too.
    private static func far(_ t: Date) -> Bool { abs(t.timeIntervalSinceNow) > 300 * 86_400 }
    private static var exactly: DateFormatter { formatter("exact") { $0.dateStyle = .medium; $0.timeStyle = .short } }
    private static var toTheSecond: DateFormatter { formatter("second") { $0.dateStyle = .medium; $0.timeStyle = .medium } }

    static func parse(_ iso: String?) -> Date? {
        guard let iso, !iso.isEmpty else { return nil }
        if let d = quick(iso) { return d }
        lock.lock(); defer { lock.unlock() }
        return isoFraction.date(from: iso) ?? isoPlain.date(from: iso)
    }

    /// "2027-01-01T07:38:23.120Z", as Beetle writes every time, read straight from its digits: a thread asks for the
    /// time of each of its messages whenever it is drawn, and the system's formatter takes a hundred times as long.
    /// Nil for anything written another way, which is the formatter's to read.
    private static func quick(_ iso: String) -> Date? {
        var s = iso
        return s.withUTF8 { b -> Date? in
            guard b.count == 20 || b.count == 24, b[4] == 45, b[7] == 45, b[10] == 84, b[13] == 58, b[16] == 58, b[b.count - 1] == 90 else { return nil }
            var bad = false
            func n(_ from: Int, _ count: Int) -> Int {
                var v = 0
                for i in from..<(from + count) { let d = Int(b[i]) - 48; if d < 0 || d > 9 { bad = true }; v = v * 10 + d }
                return v
            }
            let y = n(0, 4), m = n(5, 2), d = n(8, 2), h = n(11, 2), min = n(14, 2), sec = n(17, 2)
            var ms = 0
            if b.count == 24 { guard b[19] == 46 else { return nil }; ms = n(20, 3) }
            guard !bad, y >= 1970, (1...12).contains(m), (1...28).contains(d) || (d > 28 && d <= days(y, m)), h < 24, min < 60, sec < 60 else { return nil }
            // Days since 1970, by the months counted from March.
            let yy = m > 2 ? y : y - 1, era = yy / 400, of = yy - era * 400
            let day = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1
            let all = era * 146_097 + of * 365 + of / 4 - of / 100 + day - 719_468
            return Date(timeIntervalSince1970: Double(all * 86_400 + h * 3600 + min * 60 + sec) + Double(ms) / 1000)
        }
    }

    private static func days(_ y: Int, _ m: Int) -> Int {
        m == 2 ? (y % 4 == 0 && (y % 100 != 0 || y % 400 == 0) ? 29 : 28) : [4, 6, 9, 11].contains(m) ? 30 : 31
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
        return (far(t) ? dateFar : date).string(from: t)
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
        return (far(t) ? longFar : longDate).string(from: t)
    }

    static func sameDay(_ a: String?, _ b: String?) -> Bool {
        guard let x = parse(a), let y = parse(b), abs(x.timeIntervalSince(y)) < 90_000 else { return false }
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
