import AppKit
import CryptoKit

/// What the app and its widgets share, as files in their app group. The app writes what Beetle said
/// (`made.json`, and the pictures the widgets show); a widget draws from that and never talks to
/// Beetle itself, so the sign-in stays in the Keychain where only the app reads it. What is done on a
/// widget is a file of its own in `events/`, which the app sends and takes away.
///
/// The desktop is the Mac's, not one account's: widgets of silicons in every account can be on it. What each account's Beetle said
/// is kept beside the others', and what is done on a widget is sent as the account it is from.
enum WidgetShelf {
    static let kinds = ["beetle.silicon", "beetle.silicon.2", "beetle.silicon.3"]
    static func slot(of kind: String) -> Int? { kinds.firstIndex(of: kind).map { $0 + 1 } }
    /// Told to the app by a widget that was used.
    static var bell: String { "\(Config.group).widget" }

    struct Made: Equatable {
        /// When Beetle said so, in ms.
        var at: Double = 0
        var signedIn = false
        var widgets: [SiliconWidget] = []
        /// What each spot shows (spot id: widget key).
        var spots: [String: String] = [:]

        init(at: Double = 0, signedIn: Bool = false, widgets: [SiliconWidget] = [], spots: [String: String] = [:]) { self.at = at; self.signedIn = signedIn; self.widgets = widgets; self.spots = spots }
        init(_ j: JSON) { at = j.d("at") ?? 0; signedIn = j.b("signedIn"); widgets = j.list("widgets", SiliconWidget.init); spots = (j["spots"].object ?? [:]).compactMapValues(\.string) }
        var json: JSON { .of(["at": at, "signedIn": signedIn, "widgets": JSON.array(widgets.map(\.json)), "spots": JSON.object(spots.mapValues { .string($0) })]) }
    }

    /// What every account's Beetle said, by account.
    struct Every: Equatable {
        var of: [String: Made] = [:]
        init(of: [String: Made] = [:]) { self.of = of }
        /// (One kept before there were several accounts has no name on it: it is there until an account says its own.)
        init(_ j: JSON) { of = j["every"].object?.mapValues(Made.init) ?? (j.isObject ? ["": Made(j)] : [:]) }
        var json: JSON { .of(["every": JSON.object(of.mapValues(\.json))]) }

        /// `who` says this now; what is there of accounts that aren't signed in here any more goes.
        func with(_ m: Made, of who: String, among: [String]) -> Every { var e = self; e.of[who] = m; e.of = e.of.filter { $0.key == who || among.contains($0.key) }; return e }
        func without(_ who: String) -> Every { var e = self; e.of[who] = nil; e.of[""] = nil; return e }

        /// All of them on one desktop. A spot two accounts would fill is the first one's.
        var all: Made {
            let each = of.sorted { $0.key < $1.key }.map(\.value)
            return Made(at: each.map(\.at).max() ?? 0, signedIn: each.contains(where: \.signedIn), widgets: each.flatMap(\.widgets), spots: each.reduce(into: [:]) { $0.merge($1.spots) { a, _ in a } })
        }
        /// Whose widget it is.
        func owner(of key: String) -> String? { of.sorted { $0.key < $1.key }.first { $0.value.widgets.contains { $0.key == key } }?.key }
    }

    private static let root: URL? = {
        // (On another Beetle than the live one it has a folder of its own: an app for trying things never touches what is on the desktop.)
        let shared = Config.realm.isEmpty ? FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Config.group) : Config.support
        guard let u = shared?.appendingPathComponent("Widgets", isDirectory: true) else { return nil }
        for d in ["events", "pictures"] { try? FileManager.default.createDirectory(at: u.appendingPathComponent(d), withIntermediateDirectories: true) }
        return u
    }()

    static var now: Double { Date().timeIntervalSince1970 * 1000 }

    private static func read(_ name: String) -> JSON? { root.flatMap { try? String(contentsOf: $0.appendingPathComponent(name), encoding: .utf8) }.flatMap(JSON.parse) }
    private static func write(_ name: String, _ j: JSON?) {
        guard let u = root?.appendingPathComponent(name) else { return }
        if let j { try? Data(j.text.utf8).write(to: u, options: .atomic) } else { try? FileManager.default.removeItem(at: u) }
    }

    // ---------- what Beetle said (the app writes it) ----------

    /// As it shows now, of every account.
    static func made() -> Made { every().all }

    /// By account; a box ticked on a widget since is ticked here too.
    static func every() -> Every {
        var e = Every(read("made.json") ?? .null)
        let ticks = read("ticks.json")?.object ?? [:]
        if !ticks.isEmpty { e.of = e.of.mapValues { ticked($0, ticks) } }
        return e
    }
    private static func ticked(_ made: Made, _ ticks: [String: JSON]) -> Made {
        var m = made
        for (k, v) in ticks where (v.d("at") ?? 0) > m.at {
            guard let cut = k.lastIndex(of: "|") else { continue }
            let key = String(k[..<cut]), row = String(k[k.index(after: cut)...]), on = v.b("on")
            m.widgets = m.widgets.map { w in
                guard w.key == key else { return w }
                var w = WidgetDesign.ticked(w, row, on)
                w.rows = w.rows.map { r in var r = r; if r.id == row, r.check != nil { r.check = on }; return r }
                return w
            }
        }
        return m
    }

    /// An account as it is written here.
    static func name(_ who: Owner) -> String { "\(who.base) \(who.accountId)" }

    /// What `who`'s Beetle said. True when what a widget draws changed.
    static func save(_ m: Made, of who: Owner, among: [Owner]) -> Bool {
        let was = Every(read("made.json") ?? .null), now = was.with(m, of: name(who), among: among.map(name))
        write("made.json", now.json)
        func still(_ e: Every) -> [String: Made] { e.of.mapValues { var m = $0; m.at = 0; return m } }
        return still(was) != still(now)
    }

    /// An account is signed in here no more, and others are: what is its own goes.
    static func drop(_ who: Owner) {
        let was = every(), keys = Set((was.of[name(who)]?.widgets ?? []).map(\.key))
        done(events().filter { keys.contains($0.s("widget")) })
        write("made.json", was.without(name(who)).json)
    }

    private static func picture(_ url: String) -> URL? {
        root?.appendingPathComponent("pictures").appendingPathComponent(SHA256.hash(data: Data(url.utf8)).prefix(16).map { String(format: "%02x", $0) }.joined())
    }
    static func hasPicture(_ url: String) -> Bool { picture(url).map { FileManager.default.fileExists(atPath: $0.path) } ?? false }
    static func keep(_ data: Data, picture url: String) { if let f = picture(url) { try? data.write(to: f, options: .atomic) } }
    static func pictures(_ urls: [String], pixels: CGFloat) -> [String: NSImage] {
        var out: [String: NSImage] = [:]
        for u in urls.prefix(8) {
            guard let f = picture(u), let d = try? Data(contentsOf: f), let img = Pictures.decode(d, pixels: pixels) else { continue }
            out[u] = img.still
        }
        return out
    }

    // ---------- what was done on a widget (the extension writes it) ----------

    /// How long a tapped button says so.
    static let sentFor = 2.5
    /// What it says: the app sends it on, so with the app closed it waits for it.
    static var sent: String { appRuns ? "Sent" : "Waits for Beetle" }
    static var appRuns: Bool { !NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier?.replacingOccurrences(of: ".widgets.mac", with: "") ?? "").isEmpty }

    static func tap(_ key: String, _ button: String) {
        var all = (read("taps.json")?.object ?? [:]).filter { now - ($0.value.double ?? 0) < 60_000 }
        all["\(key)/\(button)"] = .number(now)
        write("taps.json", .object(all))
        event(key, .of(["button": button]))
    }
    static func tapped(at date: Date = Date()) -> Set<String> {
        let t = date.timeIntervalSince1970 * 1000
        return Set((read("taps.json")?.object ?? [:]).filter { let d = t - ($0.value.double ?? 0); return d >= -500 && d < sentFor * 1000 }.keys)
    }
    static func tappedUntil() -> Date? {
        (read("taps.json")?.object ?? [:]).values.compactMap(\.double).filter { now - $0 < sentFor * 1000 }.max().map { Date(timeIntervalSince1970: $0 / 1000 + sentFor) }
    }

    static func tick(_ key: String, _ row: String, _ on: Bool) {
        var all = (read("ticks.json")?.object ?? [:]).filter { now - ($0.value.d("at") ?? 0) < 86_400_000 }
        all["\(key)|\(row)"] = .of(["on": on, "at": now])
        write("ticks.json", .object(all))
        event(key, .of(["row": row, "checked": on]))
    }

    static func turned() -> [String: Int] { (read("turned.json")?.object ?? [:]).compactMapValues(\.int) }
    static func turn(_ key: String, _ pages: String, by: Int) {
        var all = turned()
        all["\(key)/\(pages)"] = ((all["\(key)/\(pages)"] ?? 0) + by) % 40320
        write("turned.json", .object(all.mapValues { .number(Double($0)) }))
    }

    private static func event(_ key: String, _ more: JSON) {
        let id = "wm-\(Int(now))-\(UUID().uuidString.lowercased().prefix(6))"
        write("events/\(id).json", JSON.of(["id": id, "kind": "widget", "at": When.iso(), "widget": key]).merging(more))
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(bell as CFString), nil, nil, true)
    }

    // ---------- the app sends them on ----------

    static func events() -> [JSON] {
        guard let d = root?.appendingPathComponent("events"), let names = try? FileManager.default.contentsOfDirectory(atPath: d.path) else { return [] }
        return names.filter { $0.hasSuffix(".json") }.sorted().prefix(50).compactMap { read("events/\($0)") }
    }
    static func done(_ events: [JSON]) { for e in events { write("events/\(e.s("id")).json", nil) } }

    /// Signed out: no widget keeps anything of the carbon's.
    static func clear() {
        for n in ["made.json", "taps.json", "ticks.json", "turned.json"] { write(n, nil) }
        done(events())
        guard let d = root?.appendingPathComponent("pictures") else { return }
        try? FileManager.default.removeItem(at: d)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
    }
}

/// What a button of a silicon's widget says once it was pressed.
enum WidgetPressed {
    static var words: String { WidgetShelf.sent }
}
