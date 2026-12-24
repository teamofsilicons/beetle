import Foundation
import UIKit

// Who may use what: Beetle guards each part of the phone (a "cap") per silicon, and the phone's own
// settings have to be on as well. The words for the first, and the steps for the second. Shared by
// the app and its notification extension, so both say the same thing.

/// What this phone lets Beetle do, as iOS says it now.
struct PhoneCan: Hashable, Sendable {
    var notify = false
    /// off, foreground (only while Beetle is open) or always.
    var location = "off"
    /// Whether iOS has been asked about location at all (once refused, only Settings can change it).
    var locationAsked = false
    /// Precise location: iOS names the Wi-Fi network only with it.
    var precise = false
    /// The phone's own Location Services switch.
    var locationOn = true
    /// iOS can watch places (region monitoring) on this phone.
    var places = true
    /// The name of the Wi-Fi network is readable: precise location, all the time.
    var wifi: Bool { location == "always" && precise && locationOn }

    init() {}

    init(_ j: JSON) {
        notify = j.b("notify"); location = j.so("location") ?? "off"; locationAsked = j.b("location_asked")
        precise = j.b("precise"); locationOn = j["location_on"].boolOrNil ?? true; places = j["places"].boolOrNil ?? true
    }

    var json: JSON {
        .of(["notify": notify, "location": location, "location_asked": locationAsked, "precise": precise, "location_on": locationOn, "places": places])
    }
}

/// One thing to ask iOS (and so the carbon) for.
enum PhoneStep: String, Hashable, Sendable {
    /// Notifications allowed.
    case notifications
    /// Location while Beetle is open.
    case location
    /// Location all the time: Beetle's own word on why, then iOS's question.
    case always
    /// Precise Location, which only Settings can turn back on.
    case precise
    /// The phone's Location Services switch.
    case services
}

enum PhoneWords {
    /// What the carbon calls the device Beetle runs on: "phone", or "iPad" on one.
    static let device: String = UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "phone"
    /// "iOS", or "iPadOS" on an iPad.
    static let os: String = UIDevice.current.userInterfaceIdiom == .pad ? "iPadOS" : "iOS"

    /// The parts of the phone, in the order they are shown.
    static let caps = ["notify", "location", "bluetooth", "wifi", "triggers", "widgets"]

    private static let labels = ["notify": "Notifications", "location": "Location", "bluetooth": "Bluetooth", "wifi": "Wi-Fi", "triggers": "Triggers", "widgets": "Widgets"]

    /// A part's name: Beetle's own when it sent one, else the phone's.
    static func label(_ cap: String, _ caps: [PhoneCap] = []) -> String {
        if let l = caps.first(where: { $0.id == cap })?.label, !l.isBlank { return l }
        return labels[cap] ?? cap.prefix(1).uppercased() + cap.dropFirst()
    }

    /// "Location", "Location and Triggers", "Location, Wi-Fi and Triggers"
    static func listed(_ words: [String]) -> String {
        words.count < 2 ? words.joined() : words.dropLast().joined(separator: ", ") + " and " + words[words.count - 1]
    }

    static func ordered(_ ids: [String]) -> [String] {
        var seen = Set<String>()
        return caps.filter { ids.contains($0) } + ids.filter { !caps.contains($0) && seen.insert($0).inserted }
    }

    /// The parts in the order they are shown, each once, by name.
    static func capWords(_ ids: [String], _ caps: [PhoneCap] = []) -> String { listed(ordered(ids).map { label($0, caps) }) }

    /// Whether a silicon may use a part now: never when it is off or the silicon is blocked; else
    /// when it is open to all, or the silicon is on its list.
    static func may(mode: String, mark: String?) -> Bool { mode != "off" && mark != "no" && (mode == "all" || mark == "yes") }

    /// The choices for one silicon on one part. Open to everyone, a silicon is in or blocked: nobody asks.
    static func marks(mode: String) -> [(String, String)] {
        mode == "all" ? [("yes", "Allowed"), ("no", "Blocked")] : [("yes", "Allowed"), ("ask", "Ask"), ("no", "Blocked")]
    }

    /// Which of them shows as picked: open to everyone, a silicon that was never asked about is allowed.
    static func picked(mode: String, mark: String?) -> String { mode == "all" ? (mark == "no" ? "no" : "yes") : (mark ?? "ask") }

    /// What Beetle is told for a choice: open to everyone, "allowed" only lifts a block (as on the
    /// web), so the silicon is not put on the list for the day the part goes back to one.
    static func mark(mode: String, picked: String) -> String { mode == "all" && picked == "yes" ? "ask" : picked }

    /// A part's mode in a line, under its picker.
    static func modeWords(_ mode: String) -> String {
        switch mode {
        case "all": return "Every silicon of yours may use it. Block any below."
        case "off": return "No silicon may use it."
        default: return "Only the silicons you allow. The others ask first."
        }
    }

    /// Which parts a silicon still has to ask for, as the page's first lines end: some are open to
    /// every silicon from the start (widgets, rules, Bluetooth, Wi-Fi), some are not (notifications,
    /// location), and the carbon may have changed either.
    static func asksFirst(_ caps: [PhoneCap]) -> String {
        let on = caps.filter { $0.mode != "off" }
        let asks = on.filter { $0.mode != "all" }
        if caps.isEmpty || (!on.isEmpty && asks.count == on.count) { return "Each asks you first." }
        if asks.isEmpty { return on.isEmpty ? "All of it is off now." : "You can block any of them below." }
        return "For \(listed(asks.map { $0.label.isBlank ? label($0.id) : $0.label })), each asks you first."
    }

    /// Who has a part, in a few words: "Scout, Mira", "Scout, Mira and 2 more", "Everyone", "Everyone but Scout", "Off", "Nobody yet".
    static func whoHas(_ cap: PhoneCap, _ silicons: [PhoneSilicon]) -> String {
        func names(_ list: [PhoneSilicon]) -> [String] { list.map { $0.name.isBlank ? $0.handle : $0.name } }
        switch cap.mode {
        case "off": return "Off"
        case "all":
            let blocked = names(silicons.filter { $0.access[cap.id] == "no" })
            if blocked.isEmpty { return "Everyone" }
            return blocked.count <= 2 ? "Everyone but " + listed(blocked) : "Everyone but \(blocked.count)"
        default:
            let on = names(silicons.filter { $0.access[cap.id] == "yes" })
            if on.isEmpty { return "Nobody yet" }
            return on.count <= 2 ? on.joined(separator: ", ") : on.prefix(2).joined(separator: ", ") + " and \(on.count - 2) more"
        }
    }

    /// What one silicon may use now, in a few words: "Location, Wi-Fi", "Everything", "Nothing yet".
    static func hasWhat(_ s: PhoneSilicon, _ caps: [PhoneCap]) -> String {
        let has = caps.filter { may(mode: $0.mode, mark: s.access[$0.id]) }
        if has.isEmpty { return "Nothing yet" }
        if has.count == caps.count { return "Everything" }
        return has.map { label($0.id, caps) }.joined(separator: ", ")
    }

    /// What `caps` still need from iOS on this phone that can be asked for now, in order. A step that
    /// only makes sense after another (all the time, after while open) shows once that one is done,
    /// so whoever walks through them asks again after each. Bluetooth and triggers need nothing iOS
    /// can be asked for.
    static func steps(for caps: [String], _ can: PhoneCan) -> [PhoneStep] {
        var steps: [PhoneStep] = []
        func add(_ s: PhoneStep) { if !steps.contains(s) { steps.append(s) } }
        func location(precise: Bool) {
            if !can.locationOn { add(.services) }
            else if can.location == "off" { add(.location) }
            else if can.location == "foreground" { add(.always) }
            else if precise && !can.precise { add(.precise) }
        }
        for cap in ordered(caps) {
            switch cap {
            case "notify": if !can.notify { add(.notifications) }
            case "location": location(precise: false)
            case "wifi": location(precise: true)
            default: break
            }
        }
        return steps
    }

    /// The parts among `caps` whose own setting is still off on this phone.
    static func lacking(_ caps: [String], _ can: PhoneCan) -> [String] { ordered(caps).filter { !steps(for: [$0], can).isEmpty } }

    // ---------- alarms and timers ----------

    /// "Alarm at 6:30 AM", "25 min timer": short, so a notification doesn't cut it.
    static func clock(_ a: ClockOffer) -> String {
        if let t = a.timer { return "\(spoken(t)) timer" }
        guard let (h, m) = time(a.time) else { return "Alarm" }
        var c = DateComponents(); c.hour = h; c.minute = m
        guard let d = Calendar.current.date(from: c) else { return "Alarm" }
        return "Alarm at " + d.formatted(date: .omitted, time: .shortened)
    }

    /// "06:30" as hour and minute.
    static func time(_ s: String?) -> (Int, Int)? {
        guard let parts = s?.split(separator: ":"), parts.count >= 2, let h = Int(parts[0]), let m = Int(parts[1]), (0...23).contains(h), (0...59).contains(m) else { return nil }
        return (h, m)
    }

    static let week = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]

    private static func daySet(_ days: [String]) -> Set<String> { Set(days.map { String($0.lowercased().prefix(3)) }) }

    /// The days an alarm repeats on: "Weekdays", "Mon Thu"; none for an alarm that rings once.
    static func days(_ a: ClockOffer) -> String? {
        let days = daySet(a.days)
        if a.timer != nil || days.isEmpty { return nil }
        return daysWords(days, separator: " ")
    }

    static func daysWords(_ days: Set<String>, separator: String) -> String {
        if days.isEmpty || days.count == 7 { return "Every day" }
        if days == ["mon", "tue", "wed", "thu", "fri"] { return "Weekdays" }
        if days == ["sat", "sun"] { return "Weekends" }
        return week.filter { days.contains($0) }.map { $0.prefix(1).uppercased() + $0.dropFirst() }.joined(separator: separator)
    }

    /// 5400 -> "1 h 30 min"
    static func spoken(_ seconds: Int) -> String {
        var parts: [String] = []
        var left = seconds
        for (unit, name) in [(3600, "h"), (60, "min"), (1, "s")] {
            let k = left / unit
            left -= k * unit
            if k > 0 { parts.append("\(k) \(name)") }
        }
        return parts.joined(separator: " ")
    }

    // ---------- rules ----------

    /// "a flower shop", "an ATM": what a rule on a kind of place waits for, as it reads in a sentence.
    static func a(_ what: String) -> String { (what.first.map { "aeiou".contains($0.lowercased()) } == true ? "an " : "a ") + what }

    /// A rule in a few words: "When you reach office", "When a flower shop is a short walk away",
    /// "When the phone connects to Honda", "When the phone joins Home 5G", "Weekdays at 08:30",
    /// "12 Dec at 12:00".
    static func rule(_ r: Rule) -> String {
        let w = r.when
        if w.kind == "place" { return (w.event == "exit" ? "When you leave " : "When you reach ") + (w.place ?? "a place") }
        if w.kind == "near" { return "When \(a(w.what ?? "place of a kind")) is a short walk away" }
        if w.kind == "bluetooth" { return (w.event == "disconnect" ? "When the \(device) disconnects from " : "When the \(device) connects to ") + (w.device ?? "a device") }
        if w.kind == "wifi" { return (w.event == "disconnect" ? "When the \(device) leaves " : "When the \(device) joins ") + (w.network ?? "a Wi-Fi network") }
        if let at = w.at {
            guard let t = When.parse(at) else { return "Once" }
            return t.formatted(.dateTime.day().month(.abbreviated)) + " at " + t.formatted(date: .omitted, time: .shortened)
        }
        let on = daysWords(daySet(w.days), separator: ", ")
        var at = w.time ?? "?"
        if let (h, m) = time(w.time) {
            var c = DateComponents(); c.hour = h; c.minute = m
            if let d = Calendar.current.date(from: c) { at = d.formatted(date: .omitted, time: .shortened) }
        }
        return "\(on) at \(at)"
    }
}

/// When rules fire: worked out on the phone, so they fire offline too.
enum PhoneRules {
    /// How long a Bluetooth or Wi-Fi rule waits before it may fire again: a car, a headset or a
    /// network can drop and come back within seconds.
    static let quiet: TimeInterval = 3 * 60

    private static let weekdays = ["sun": 1, "mon": 2, "tue": 3, "wed": 4, "thu": 5, "fri": 6, "sat": 7]

    /// The times a time rule fires after `now`, soonest first, `count` at most: once at `at` (up to
    /// half an hour late: a reminder still worth showing), or at `time` on `days` (every day when
    /// none) in `tz`.
    static func times(_ r: Rule, after now: Date, count: Int = 1) -> [Date] {
        let w = r.when
        guard w.kind == "time", !r.paused else { return [] }
        if let at = w.at {
            guard let t = When.parse(at), r.firedAt == nil, t > now.addingTimeInterval(-30 * 60) else { return [] }
            return [t]
        }
        guard let (h, m) = PhoneWords.time(w.time) else { return [] }
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = w.tz.flatMap(TimeZone.init(identifier:)) ?? .current
        let days = Set(w.days.compactMap { weekdays[String($0.lowercased().prefix(3))] })
        var out: [Date] = []
        let start = cal.startOfDay(for: now)
        for i in 0..<(7 * max(1, count) + 1) {
            guard let day = cal.date(byAdding: .day, value: i, to: start) else { continue }
            if !days.isEmpty && !days.contains(cal.component(.weekday, from: day)) { continue }
            guard let at = cal.date(bySettingHour: h, minute: m, second: 0, of: day), at > now else { continue }
            out.append(at)
            if out.count >= count { break }
        }
        return out
    }

    /// The rules that fire when the phone connects to something by name (`kind`: bluetooth or wifi)
    /// or loses it: not paused, for that event, whose device or network is part of the name (any
    /// case: "honda" fires for "Honda HR-V"), and that didn't fire in the last few minutes.
    static func linkFires(_ rules: [Rule], kind: String, name: String, connected: Bool, now: Date = Date()) -> [Rule] {
        let event = connected ? "connect" : "disconnect"
        return rules.filter { r in
            let w = r.when
            let part = ((kind == "wifi" ? w.network : w.device) ?? "").trimmingCharacters(in: .whitespaces)
            let last = When.parse(r.firedAt)
            return !r.paused && w.kind == kind && (w.event ?? "connect") == event && !part.isEmpty
                && name.range(of: part, options: .caseInsensitive) != nil
                && (last == nil || last! < now.addingTimeInterval(-quiet))
        }
    }

    /// What happened between what the phone was connected to (`before`) and what it is connected
    /// to `now`: it left the ones that are gone, then joined the new ones.
    static func changes(before: [String], now: [String]) -> [(name: String, connected: Bool)] {
        before.filter { !now.contains($0) }.map { ($0, false) } + now.filter { !before.contains($0) }.map { ($0, true) }
    }
}
