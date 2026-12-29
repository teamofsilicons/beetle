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
    /// The newer parts this phone has (sensors, calendar, health…), and how iOS stands on each:
    /// "on", "ask" (iOS was not asked yet) or "denied". One that is not here, the phone has not.
    var parts: [String: String] = [:]
    /// The name of the Wi-Fi network is readable: precise location, all the time.
    var wifi: Bool { location == "always" && precise && locationOn }

    init() {}

    init(_ j: JSON) {
        notify = j.b("notify"); location = j.so("location") ?? "off"; locationAsked = j.b("location_asked")
        precise = j.b("precise"); locationOn = j["location_on"].boolOrNil ?? true; places = j["places"].boolOrNil ?? true
        parts = (j["parts"].object ?? [:]).compactMapValues(\.string)
    }

    var json: JSON {
        .of(["notify": notify, "location": location, "location_asked": locationAsked, "precise": precise, "location_on": locationOn, "places": places,
             "parts": parts.isEmpty ? nil : JSON.object(parts.mapValues { .string($0) })])
    }

    /// As Beetle takes them: true, false (not asked yet) or "denied".
    var told: [String: JSON] { parts.mapValues { $0 == "on" ? .bool(true) : $0 == "denied" ? .string("denied") : .bool(false) } }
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
    /// One question of iOS's for each of the newer parts.
    case sensors, calendar, reminders, contacts, health, photos, media, device

    /// The part this step is for, when it is one of the newer ones.
    var part: String? { [.sensors, .calendar, .reminders, .contacts, .health, .photos, .media, .device].contains(self) ? rawValue : nil }
}

enum PhoneWords {
    /// What the carbon calls the device Beetle runs on: "phone", or "iPad" on one.
    static let device: String = UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "phone"
    /// "iOS", or "iPadOS" on an iPad.
    static let os: String = UIDevice.current.userInterfaceIdiom == .pad ? "iPadOS" : "iOS"

    /// The parts of the phone, in the order they are shown.
    static let caps = ["notify", "location", "bluetooth", "wifi", "triggers", "widgets", "sensors", "apps", "calendar", "reminders", "contacts", "health", "photos", "media", "device", "clipboard"]

    private static let labels = ["notify": "Notifications", "location": "Location", "bluetooth": "Bluetooth", "wifi": "Wi-Fi", "triggers": "Triggers", "widgets": "Widgets",
                                 "sensors": "Sensors", "apps": "Installed apps", "calendar": "Calendar", "reminders": "Reminders", "contacts": "Contacts", "health": "Health", "photos": "Photos",
                                 "media": "Media", "device": "Device settings", "clipboard": "Clipboard", "terminal": "Terminal", "files": "Files", "control": "Control apps", "screen": "Screen", "automation": "Automation"]

    /// What iOS leaves of a part, where it is less than the part's name says.
    static func limits(_ cap: String) -> String? {
        switch cap {
        case "apps": return "\(os) lets no app list the others. Beetle can only tell for some well-known ones."
        case "media": return "\(os) shows Beetle only the Music app, and lets no app change the volume."
        case "device": return "The torch and brightness, with Beetle open. \(os) lets no app change the ringer or Do Not Disturb."
        case "clipboard": return "Copying for you, and reading only with Beetle open. \(os) asks you each time it is read."
        case "health": return "Read only. \(os) never tells an app what you turned off."
        case "photos": return "Only the photos or the album you choose."
        default: return nil
        }
    }

    /// "Pebble would like to use your calendar, to plan your week.": what is asked for, as one
    /// sentence (Beetle writes it; this is for a Beetle from before it did).
    static func asks(_ who: String, _ caps: [String], why: String) -> String {
        let to = ["notify": "notify you", "location": "see your location", "bluetooth": "see your Bluetooth devices", "wifi": "see your Wi-Fi network", "triggers": "set triggers", "widgets": "make widgets",
                  "sensors": "read the sensors", "apps": "see which apps you have", "calendar": "use your calendar", "reminders": "use your reminders", "contacts": "see your contacts", "health": "read your health data",
                  "photos": "see photos you pick", "media": "control what is playing", "device": "change device settings", "clipboard": "use the clipboard"]
        let what = "\(who) would like to \(listed(ordered(caps).map { to[$0] ?? label($0).lowercased() }))"
        let why = why.trimmingCharacters(in: CharacterSet(charactersIn: ". \n"))
        if why.isEmpty { return what + "." }
        let leads = ["to ", "so ", "for ", "because ", "when ", "while ", "if "].contains { why.lowercased().hasPrefix($0) }
        return leads ? "\(what), \(why.prefix(1).lowercased() + why.dropFirst())." : "\(what). “\(why)”"
    }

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

    /// Whether a choice lets a silicon use a part, asked each time or not.
    static func lets(_ choice: String?) -> Bool { choice == "always" || choice == "ask" || choice == "folders" }

    /// What can be chosen for a silicon on a part of this phone. To ask is a notification itself, so for
    /// notifications there is no asking each time.
    static func choices(_ cap: String, computer: Bool = false) -> [String] {
        if cap == "notify" { return ["always", "deny"] }
        // On a computer, the terminal and files can be free inside chosen folders.
        return computer && ["terminal", "files"].contains(cap) ? ["always", "folders", "ask", "deny"] : ["always", "ask", "deny"]
    }

    /// A choice by name; nil when nothing was chosen yet.
    static func choice(_ c: String?) -> String {
        switch c {
        case "always": return "Always allow"
        case "ask": return "Ask each time"
        case "folders": return "Always in folders"
        case "deny": return "Deny"
        default: return "Not chosen yet"
        }
    }

    /// The answers to a permit (what Beetle is told, and the button), the first one the first button:
    /// the choice itself while nothing is chosen, else this one thing, with "Always allow" in the same place.
    static func answers(_ part: String, _ choice: String?) -> [(answer: String, label: String)] {
        if choice != nil { return [("once", "Allow"), ("no", "Don’t allow"), ("always", "Always allow")] }
        return choices(part).map { ($0 == "ask" ? "each" : $0, Self.choice($0)) }
    }

    /// Whether an answer lets the silicon go ahead.
    static func isYes(_ answer: String) -> Bool { ["allow", "always", "each", "once"].contains(answer) }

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

    /// What a silicon wants done that waits for Beetle to be opened, for a notification.
    static func wants(_ part: String, _ action: String, _ args: JSON) -> String {
        switch (part, action) {
        case ("clipboard", "write"), ("clipboard", "copy"), ("clipboard", "set"): return "Tap to copy: \(String(args.s("text").prefix(120)))"
        case ("clipboard", _): return "Would like to read what you copied. Tap to let it."
        case ("device", "torch"): return "Tap to turn the torch \(args["on"].boolOrNil == false ? "off" : "on")"
        case ("device", "brightness"): return "Tap to change the brightness"
        default: return "Tap to open Beetle and let it finish"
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
        func some(_ on: [String]) -> String {
            if on.isEmpty { return "Nobody yet" }
            return on.count <= 2 ? on.joined(separator: ", ") : on.prefix(2).joined(separator: ", ") + " and \(on.count - 2) more"
        }
        if cap.mode != "off", silicons.contains(where: { $0.choices != nil }) { return some(names(silicons.filter { $0.may(cap) })) }
        switch cap.mode {
        case "off": return "Off"
        case "all":
            let blocked = names(silicons.filter { $0.access[cap.id] == "no" })
            if blocked.isEmpty { return "Everyone" }
            return blocked.count <= 2 ? "Everyone but " + listed(blocked) : "Everyone but \(blocked.count)"
        default:
            return some(names(silicons.filter { $0.access[cap.id] == "yes" }))
        }
    }

    /// What one silicon may use now, in a few words: "Location, Wi-Fi", "Everything", "Nothing yet".
    static func hasWhat(_ s: PhoneSilicon, _ caps: [PhoneCap]) -> String {
        let has = caps.filter { s.may($0) }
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
            case let c where can.parts[c] != nil && can.parts[c] != "on": if let s = PhoneStep(rawValue: c) { add(s) }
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
        let s = condition(r.when)
        return s.prefix(1).uppercased() + s.dropFirst()
    }

    /// Whether iOS may let a rule fire only later than it came true, in words for its row.
    static func late(_ r: Rule) -> String? {
        let w = r.when
        guard Conditions.evaluated(w) ? Conditions.late(w) : ["bluetooth", "wifi"].contains(w.kind) else { return nil }
        return "Can be late: \(os) wakes Beetle for this only now and then"
    }

    private static func condition(_ w: RuleWhen, joined: Bool = false) -> String {
        if Conditions.composed(w) {
            if w.kind == "not" { return "not " + (w.parts.first.map { lower(condition($0, joined: true)) } ?? "nothing") }
            // The first reads as a sentence of its own, the others go on from it.
            let words = w.parts.enumerated().map { i, p -> String in
                let s = condition(p, joined: true)
                return i == 0 && !joined ? s : lower(s)
            }
            return w.kind == "all" ? words.joined(separator: " and ") : listedOr(words)
        }
        switch w.kind {
        case "between":
            let span = "between \(clockWords(w.from)) and \(clockWords(w.to))"
            if !w.days.isEmpty { return "\(daysWords(daySet(w.days), separator: ", ")) \(span)" }
            return span
        case "battery":
            func percent(_ v: Double) -> String { "\(Int((v > 1 ? v : v * 100).rounded()))%" }
            return "When the battery is " + [w.below.map { "below \(percent($0))" }, w.above.map { "above \(percent($0))" }].compactMap { $0 }.joined(separator: " and ")
        case "charging": return w.on == false ? "When the \(device) is not charging" : "When the \(device) is charging"
        case "app": return "When \(w.name ?? "an app") is \(w.installed == false ? "not " : "")installed"
        case "signal":
            let name = (w.name ?? "something").replacingOccurrences(of: "_", with: " ")
            let bound = [w.below.map { "below \(number($0))" }, w.above.map { "above \(number($0))" }].compactMap { $0 }
            if !bound.isEmpty { return "When \(name) is \(bound.joined(separator: " and "))" }
            if let b = w.equals?.boolOrNil { return "When \(name) is \(b ? "on" : "off")" }
            return "When \(name) is \(w.equals?.string ?? w.equals?.double.map(number) ?? "set")"
        default: break
        }
        if w.kind == "place" { return (w.event == "exit" ? "When you leave " : "When you reach ") + (w.place ?? "a place") }
        if w.kind == "near" { return "When \(a(w.what ?? "place of a kind"))\(w.beside.map { " beside \(a($0.what))" } ?? "") is a short walk away" }
        if w.kind == "bluetooth" { return (w.event == "disconnect" ? "When the \(device) disconnects from " : "When the \(device) connects to ") + (w.device ?? "a device") }
        if w.kind == "wifi" { return (w.event == "disconnect" ? "When the \(device) leaves " : "When the \(device) joins ") + (w.network ?? "a Wi-Fi network") }
        if let at = w.at {
            guard let t = When.parse(at) else { return "Once" }
            return t.formatted(.dateTime.day().month(.abbreviated)) + " at " + t.formatted(date: .omitted, time: .shortened)
        }
        return "\(daysWords(daySet(w.days), separator: ", ")) at \(clockWords(w.time))"
    }

    private static func clockWords(_ s: String?) -> String {
        guard let (h, m) = time(s) else { return s ?? "?" }
        var c = DateComponents(); c.hour = h; c.minute = m
        return Calendar.current.date(from: c)?.formatted(date: .omitted, time: .shortened) ?? s ?? "?"
    }

    private static func lower(_ s: String) -> String { s.prefix(1).lowercased() + s.dropFirst() }
    private static func listedOr(_ words: [String]) -> String { words.count < 2 ? words.joined() : words.dropLast().joined(separator: ", ") + " or " + words[words.count - 1] }
    private static func number(_ v: Double) -> String { v == v.rounded() ? "\(Int(v))" : String(format: "%g", v) }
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
