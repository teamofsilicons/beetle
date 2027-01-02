import Foundation

// The standard interface of a chat: the buttons, panels and colours a silicon adds to it, described
// once and drawn by every Beetle app with its own controls (docs/standard-interface.md). Nothing here
// draws. What this app does not know is left out, never shown as an error.

/// A button a silicon put in the chat.
struct StandardAction: Hashable, Sendable, Identifiable {
    var id = ""
    var label = ""
    var icon: String?
    /// header, composer or message.
    var place = "header"
    var color: String?
    var by: String?
    var opens: String?
    var sends: String?
    var tells = false
    init?(_ j: JSON) {
        guard let id = j.so("id"), ["header", "composer", "message"].contains(j.s("place")) else { return nil }
        self.id = id; label = j.s("label"); icon = j.so("icon"); place = j.s("place"); color = j.so("color"); by = j.so("by")
        opens = j.so("opens"); sends = j.so("sends"); tells = j.b("tells")
        guard opens != nil || sends != nil || tells else { return nil }
    }
}

/// One part of a panel, with the parts inside it. Its fields are read as they are needed.
struct StandardPart: Hashable, Sendable {
    var type = ""
    var j: JSON
    var children: [StandardPart] = []
    static let deepest = 10

    init?(_ j: JSON, depth: Int = 1) {
        guard j.isObject, depth <= Self.deepest else { return nil }
        self.j = j
        children = j["children"].array.compactMap { StandardPart($0, depth: depth + 1) }
        let known = ["col", "row", "stack", "grid", "pages", "text", "countdown", "icon", "image", "progress", "chart", "check", "button", "spacer", "divider", "input", "toggle", "select", "tabs", "list"]
        // One from after this app: what is inside it still shows.
        type = known.contains(j.type) ? j.type : "col"
        if type == "col", !known.contains(j.type), children.isEmpty { return nil }
    }

    var id: String { j.s("id") }
    var key: String? { j.so("key") }
    func num(_ k: String, _ lo: Double, _ hi: Double) -> Double? { j.d(k).map { min(hi, max(lo, $0)) } }
}

struct StandardPanel: Hashable, Sendable, Identifiable {
    var id = ""
    var title = ""
    var icon: String?
    /// sheet, sidebar or banner.
    var place = "sheet"
    var by: String?
    /// A sidebar can be made wider, and put away, unless its silicon says no.
    var resize = true
    var toggle = true
    var layout: StandardPart
    init?(_ j: JSON) {
        guard let id = j.so("id"), ["sheet", "sidebar", "banner"].contains(j.s("place")), let l = StandardPart(j["layout"]) else { return nil }
        self.id = id; title = j.s("title"); icon = j.so("icon"); place = j.s("place"); by = j.so("by"); layout = l
        resize = j["resize"].boolOrNil ?? true; toggle = j["toggle"].boolOrNil ?? true
    }
}

/// A row of a list people share.
struct StandardRow: Hashable, Sendable, Identifiable {
    var id = ""
    var text = ""
    var detail: String?
    var checked = false
    var by: String?
    init(id: String, text: String, by: String? = nil) { self.id = id; self.text = text; self.by = by }
    init?(_ j: JSON) {
        guard let id = j.so("id") else { return nil }
        self.id = id; text = j.s("text"); detail = j.so("detail"); checked = j.b("checked"); by = j.so("by")
    }
    var json: JSON { .of(["id": id, "text": text, "detail": detail, "checked": checked, "by": by]) }
}

/// Something the carbon did in a panel: shown at once, and told to Beetle (`body`, with `id`, so the
/// same one told twice counts once).
struct StandardTap: Hashable, Sendable, Identifiable {
    enum Change: Hashable, Sendable { case nothing, set(JSON), add(StandardRow), check(String, Bool), remove(String) }
    var id = UUID().uuidString.lowercased()
    var key: String?
    var change = Change.nothing
    var body: JSON

    /// The value as it is with this done.
    func done(_ v: JSON?) -> JSON? {
        func rows(_ edit: (inout [StandardRow]) -> Void) -> JSON {
            var list = (v?.array ?? []).compactMap(StandardRow.init)
            edit(&list)
            return .array(list.map(\.json))
        }
        switch change {
        case .nothing: return v
        case .set(let to): return to
        case .add(let r): return rows { l in if !l.contains(where: { $0.id == r.id }) { l.append(r) } }
        case .check(let id, let on): return rows { l in if let i = l.firstIndex(where: { $0.id == id }) { l[i].checked = on } }
        case .remove(let id): return rows { l in l.removeAll { $0.id == id } }
        }
    }
}

/// The interface as Beetle last told it, and what the carbon did that is still on its way.
struct Standard: Sendable, Equatable {
    static let themes = ["accent", "bg", "bubble", "reply"]
    var version: String?
    var group = false
    var theme: [String: String] = [:]
    var hidden: Set<String> = []
    var actions: [StandardAction] = []
    var panels: [StandardPanel] = []
    private(set) var storage: [String: JSON] = [:]
    /// How new each value is: an older one that comes late is dropped.
    private(set) var marks: [String: Double] = [:]
    private(set) var going: [StandardTap] = []

    var isEmpty: Bool { theme.isEmpty && hidden.isEmpty && actions.isEmpty && panels.isEmpty }

    /// Reads it again. What is on its way stays, on top of the new values.
    mutating func read(_ j: JSON) {
        let s = j["standard"]
        version = j["version"].isNull ? nil : j["version"].text
        group = j.s("scope") == "group"
        theme = (s["theme"].object ?? [:]).compactMapValues(\.string).filter { Self.themes.contains($0.key) }
        hidden = Set(s.strings("hidden"))
        actions = s["actions"].array.compactMap(StandardAction.init)
        panels = s["panels"].array.compactMap(StandardPanel.init)
        let at = j.d("readAt") ?? 0
        let fresh = (j["storage"].object ?? [:]).filter { !$0.value.isNull }
        // What a live event told since this was read is newer than what it says.
        let newer = marks.filter { $0.value > at }
        storage = fresh.filter { newer[$0.key] == nil }.merging(storage.filter { newer[$0.key] != nil }) { $1 }
        marks = newer
        for k in fresh.keys where marks[k] == nil { marks[k] = at }
    }

    mutating func put(_ key: String, _ v: JSON, mark: Double) {
        guard mark >= marks[key] ?? -1 else { return }
        marks[key] = mark
        if v.isNull { storage.removeValue(forKey: key) } else { storage[key] = v }      // nil would be kept as JSON's null
    }

    mutating func start(_ t: StandardTap) { going.append(t) }
    /// Beetle answered (or refused it for good): from now on what it says counts.
    mutating func finish(_ id: String, _ answer: JSON? = nil) {
        going.removeAll { $0.id == id }
        guard let answer else { return }
        for (k, v) in answer["storage"].object ?? [:] { put(k, v, mark: answer["marks"].d(k) ?? marks[k] ?? 0) }
    }

    /// A key's value as the carbon should see it now.
    func value(_ key: String?) -> JSON? {
        guard let key else { return nil }
        return going.filter { $0.key == key }.reduce(storage[key]) { $1.done($0) }
    }

    // A value of the wrong kind counts as missing: what the description says shows instead.

    func text(_ p: StandardPart) -> String {
        switch value(p.key) { case .string(let s)?: return s; case .number(let n)?: return JSON.number(n).string ?? ""; default: return p.j["text"].string ?? "" }
    }
    func number(_ p: StandardPart) -> Double { min(1, max(0, number(value(p.key)) ?? p.j.d("value") ?? 0)) }
    private func number(_ v: JSON?) -> Double? { if case .number(let n)? = v, n.isFinite { return n }; return nil }
    func numbers(_ p: StandardPart) -> [Double] {
        if case .array(let a)? = value(p.key) { let n = a.compactMap { number($0) }; if n.count == a.count, !n.isEmpty { return Array(n.prefix(60)) } }
        return Array(p.j["values"].array.compactMap { number($0) }.prefix(60))
    }
    func on(_ p: StandardPart) -> Bool { value(p.key)?.boolOrNil ?? p.j.b("checked") }
    func words(_ p: StandardPart) -> String { switch value(p.key) { case .string(let s)?: return s; case .number(let n)?: return JSON.number(n).string ?? ""; default: return p.j["value"].string ?? "" } }
    func picked(_ p: StandardPart) -> String? {
        let known = p.j["options"].array.map { $0.s("value") }
        if let v = value(p.key)?.string, known.contains(v) { return v }
        return p.j.so("value").flatMap { known.contains($0) ? $0 : nil }
    }
    func rows(_ p: StandardPart) -> [StandardRow] { (value(p.key)?.arrayOrNil ?? []).compactMap(StandardRow.init) }

    func panel(_ id: String?) -> StandardPanel? { panels.first { $0.id == id } }
    var banners: [StandardPanel] { panels.filter { $0.place == "banner" } }
    var sidebars: [StandardPanel] { panels.filter { $0.place == "sidebar" } }
    /// They are one column, so it stays as it is only when every one of them says so.
    var sideResizes: Bool { sidebars.contains(where: \.resize) }
    var sideCloses: Bool { sidebars.contains(where: \.toggle) }

    /// The buttons for one place. A sidebar nothing opens gets one in the header, so it is not lost;
    /// `beside`: they stand beside the messages, and need none.
    func buttons(_ place: String, beside: Bool = false) -> [StandardAction] {
        let own = actions.filter { $0.place == place }
        guard place == "header", !beside else { return own }
        let opened = Set(actions.compactMap(\.opens))
        return own + panels.filter { $0.place == "sidebar" && !opened.contains($0.id) }.compactMap {
            StandardAction(.of(["id": "panel-\($0.id)", "label": $0.title.nilIfBlank ?? "Panel", "icon": $0.icon ?? "squares-four", "place": "header", "opens": $0.id]))
        }
    }

    /// What to say of a tap Beetle answered; nil when what shows already says it. `pressed`: a button
    /// that only tells, so nothing else shows that it went.
    static func said(_ answer: JSON, name: String?, pressed: Bool) -> String? {
        if let why = answer.so("why")?.nilIfBlank { return why }
        if answer.b("later") { return "\(name ?? "The silicon") is starting. It will hear this." }
        guard pressed else { return nil }
        return answer.b("told") ? "Sent to \(name ?? "the silicon")" : nil
    }

    // ---------- what a tap tells Beetle ----------

    func body(_ id: String, _ more: [String: JSON]) -> JSON { JSON.object(more).merging(.of(["id": id, "version": version.flatMap(JSON.parse)])) }

    func tapped(_ a: StandardAction, message: String? = nil) -> StandardTap {
        var t = StandardTap(body: .null)
        t.body = body(t.id, ["action": .string(a.id)].merging(message.map { ["message": .string($0)] } ?? [:]) { $1 })
        return t
    }
    /// A button that tells, or a box that can be tapped (`part`: its id or its tap).
    func tapped(_ panel: String, _ part: String) -> StandardTap {
        var t = StandardTap(body: .null)
        t.body = body(t.id, ["panel": .string(panel), "part": .string(part)])
        return t
    }
    func set(_ panel: String, _ p: StandardPart, _ v: JSON, submit: Bool = false) -> StandardTap {
        var t = StandardTap(key: p.key, change: p.key == nil ? .nothing : .set(submit ? .string("") : v), body: .null)
        t.body = body(t.id, ["panel": .string(panel), "part": .string(p.id), "value": v].merging(submit ? ["submit": .bool(true)] : [:]) { $1 })
        return t
    }
    func add(_ panel: String, _ p: StandardPart, _ text: String, by: String?) -> StandardTap {
        let row = StandardRow(id: String(UUID().uuidString.lowercased().prefix(8)), text: text, by: by)
        var t = StandardTap(key: p.key, change: .add(row), body: .null)
        t.body = body(t.id, ["panel": .string(panel), "part": .string(p.id), "do": "add", "text": .string(text), "item": .string(row.id)])
        return t
    }
    func check(_ panel: String, _ p: StandardPart, _ row: String, _ on: Bool) -> StandardTap {
        var t = StandardTap(key: p.key, change: .check(row, on), body: .null)
        t.body = body(t.id, ["panel": .string(panel), "part": .string(p.id), "do": "check", "item": .string(row), "value": .bool(on)])
        return t
    }
    func remove(_ panel: String, _ p: StandardPart, _ row: String) -> StandardTap {
        var t = StandardTap(key: p.key, change: .remove(row), body: .null)
        t.body = body(t.id, ["panel": .string(panel), "part": .string(p.id), "do": "remove", "item": .string(row)])
        return t
    }
}

/// The sums of the column beside the messages, the same in every app.
enum StandardSide {
    static let least: CGFloat = 220, widest: CGFloat = 640
    /// The room the messages keep.
    static let messages: CGFloat = 480

    /// `most`: what the messages leave it.
    static func width(_ asked: CGFloat, most: CGFloat) -> CGFloat { max(least, min(asked.rounded(), widest, most)) }
    /// Dragged as good as shut.
    static func shuts(_ asked: CGFloat) -> Bool { asked < least / 2 }
}
