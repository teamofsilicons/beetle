import AppKit
import CryptoKit

/// What the app and its widgets share, as files in their app group. The app writes what Beetle said
/// (`made.json`, and the pictures the widgets show); a widget draws from that and never talks to
/// Beetle itself, so the sign-in stays in the Keychain where only the app reads it. What is done on a
/// widget is a file of its own in `events/`, which the app sends and takes away.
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

    private static let root: URL? = {
        guard let u = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Config.group)?.appendingPathComponent("Widgets", isDirectory: true) else { return nil }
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

    /// As it shows now: a box ticked on a widget since is ticked here too.
    static func made() -> Made {
        guard let j = read("made.json") else { return Made() }
        var m = Made(j)
        for (k, v) in read("ticks.json")?.object ?? [:] where (v.d("at") ?? 0) > m.at {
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
    /// True when what a widget draws changed.
    static func save(_ m: Made) -> Bool {
        var was = Made(read("made.json") ?? .null), same = m
        was.at = 0; same.at = 0
        write("made.json", m.json)
        return was != same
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
