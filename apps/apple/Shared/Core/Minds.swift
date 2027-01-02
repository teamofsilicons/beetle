import Foundation

// What a silicon's minds are made of (server/minds.js): the parts each one reads (its DNA), the text
// files behind them, genes, and the model it thinks with. Read and changed in a silicon's settings,
// and in the advanced half of making one, where it all waits on the form until the silicon is made.

/// One part of a mind's DNA.
struct MindPart: Hashable, Sendable {
    enum Kind: String, Sendable { case file, words, command, gene }
    var kind: Kind
    /// Its words, its command, its gene; a file's path.
    var text: String
    /// As the silicon's own file has it; nil for one written here.
    var entry: String?

    init(_ kind: Kind, _ text: String) { self.kind = kind; self.text = text }
    init?(_ j: JSON) {
        guard let k = Kind(rawValue: j.s("kind")) else { return nil }
        kind = k; text = k == .file ? j.s("path") : j.s("text"); entry = j.so("entry")
    }
    /// One as it is sent: words, a command or a file, or an entry of a silicon's own file.
    static func sent(_ j: JSON) -> MindPart? {
        guard let e = j.string else { return j.so("words").map { MindPart(.words, $0) } ?? j.so("command").map { MindPart(.command, $0) } ?? j.so("file").map { MindPart(.file, $0) } }
        var part = e.hasPrefix("\"") || e.hasPrefix("'") ? MindPart(.words, String(e.dropFirst().dropLast())) : e.hasPrefix("!") ? MindPart(.command, String(e.dropFirst()).trimmingCharacters(in: .whitespaces))
            : e.hasPrefix("g:") ? MindPart(.gene, String(e.dropFirst(2))) : MindPart(.file, e)
        part.entry = e
        return part
    }
    /// The same part, whatever wrote it.
    var key: String { "\(kind.rawValue):\(text)" }
    var wire: JSON {
        if let entry { return .string(entry) }
        switch kind {
        case .words: return .of(["words": text])
        case .command: return .of(["command": text])
        case .gene: return .string("g:\(text)")
        case .file: return .of(["file": text])
        }
    }
    /// As one line, to compare two lists by.
    var line: String { kind == .command ? "! \(text)" : kind == .gene ? "gene \(text)" : text }
}

struct MindFile: Hashable, Sendable {
    var path = ""
    /// What it writes down for itself, rather than what it is told.
    var memory = false
    var text = ""
    /// What it began as; nil for one that came later.
    var began: String?
    var minds: [String] = []
    var missing = false
    var changed: Bool { began.map { $0 != text } ?? false }
}

struct MindGene: Hashable, Sendable, Identifiable {
    var id = ""
    var title = ""
    var about = ""
    var text = ""
    var usual = false
    var on = false
    init(_ j: JSON) { id = j.s("id"); title = j.so("title") ?? id; about = j.s("description"); text = j.s("text"); usual = j.b("default"); on = j.b("on") }
}

struct Mind: Hashable, Sendable, Identifiable {
    var name = ""
    var model = ""
    var dna: [MindPart] = []
    var began: [MindPart]?
    var id: String { name }
    var changed: Bool { began.map { $0.map(\.key) != dna.map(\.key) } ?? false }
}

/// Everything the editor shows.
struct MindsView: Equatable, Sendable {
    var minds: [Mind] = []
    var files: [MindFile] = []
    var genes: [MindGene] = []
    /// What Beetle itself puts in front, by the minds that read it. Shown, not changed.
    var added: [(minds: [String], text: String)] = []
    /// Its file is written by hand: nothing here can change it.
    var manual = false
    var pending = false
    var revision: String?
    /// What was changed and has not been taken by a restart yet can be dropped; else when the last one was.
    var undoWaits = false
    var undoAt: String?

    init() {}
    /// GET /api/silicons/:h/minds.
    init(_ j: JSON) {
        minds = j["minds"].array.map { m in Mind(name: m.s("name"), model: m.s("model"), dna: m["dna"].array.compactMap(MindPart.init), began: m["defaultDna"].arrayOrNil?.compactMap(MindPart.init)) }
        files = j["files"].array.map { f in MindFile(path: f.s("path"), memory: f.s("kind") == "memory", text: f.s("text"), began: f["default"].string, minds: f.strings("minds"), missing: f.b("missing")) }
        genes = j["genes"].array.map(MindGene.init)
        added = j["added"].array.map { ($0.strings("minds"), $0.s("text")) }
        manual = j.s("mode") == "manual"; pending = j.b("pending"); revision = j.so("revision")
        undoWaits = j["canUndo"].b("waiting"); undoAt = j["canUndo"].so("at")
    }
    static func == (a: MindsView, b: MindsView) -> Bool {
        a.minds == b.minds && a.files == b.files && a.genes == b.genes && a.manual == b.manual && a.pending == b.pending && a.revision == b.revision
            && a.undoWaits == b.undoWaits && a.undoAt == b.undoAt && a.added.map(\.text) == b.added.map(\.text)
    }

    func file(_ path: String) -> MindFile? { files.first { $0.path == path } }
    func added(to mind: String) -> String? { added.filter { $0.minds.contains(mind) && !$0.text.isBlank }.map(\.text).joined(separator: "\n\n").nilIfBlank }
}

/// One change to a silicon's minds.
struct MindsEdit: Equatable, Sendable {
    var dna: [String: [MindPart]] = [:]
    var files: [String: String] = [:]
    var genes: [String]?
    var json: JSON {
        .of(["dna": dna.isEmpty ? nil : JSON.object(dna.mapValues { .array($0.map(\.wire)) }), "files": files.isEmpty ? nil : JSON.object(files.mapValues(JSON.string)),
             "genes": genes.map { JSON.array($0.map(JSON.string)) }])
    }
}

/// How hard a model thinks and how fast it answers, when that is not left to the Home.
struct MindOptions: Hashable, Sendable {
    var effort: String?
    var fast: Bool?
    init(effort: String? = nil, fast: Bool? = nil) { self.effort = effort; self.fast = fast }
    init(_ j: JSON) { effort = j.so("effort"); fast = j["fastMode"].boolOrNil }
    var isEmpty: Bool { effort == nil && fast == nil }
    var json: JSON { .of(["effort": effort, "fastMode": fast]) }

    static let levels: [(String, String)] = [("none", "None"), ("minimal", "Minimal"), ("low", "Low"), ("medium", "Medium"), ("high", "High"), ("xhigh", "Extra high"), ("max", "Max"), ("ultra", "Ultra"), ("persistent", "Persistent")]
    static func level(_ id: String) -> String { levels.first { $0.0 == id }?.1 ?? id }
    /// Levels only a model picked by name can be asked for; a kind of work may move to another maker's.
    private static let own: Set<String> = ["minimal", "ultra", "persistent"]
    /// What can be asked of `model` (its record in the Home's list); nil for a kind of work.
    static func offered(_ model: JSON?) -> [(String, String)] {
        if let model, model["supportsThinking"].boolOrNil == false { return [] }
        if let e = model?["efforts"].arrayOrNil { let has = Set(e.compactMap(\.string)); return levels.filter { has.contains($0.0) } }
        return levels.filter { !own.contains($0.0) }
    }
    /// "High thinking · Fast mode"; nil when the Home decides both.
    var said: String? {
        [effort.map { $0 == "none" ? "No thinking" : "\(Self.level($0)) thinking" }, fast == true ? "Fast mode" : nil].compactMap { $0 }.joined(separator: " · ").nilIfBlank
    }
}

/// GET /api/blueprint: everything a new silicon is unless its maker says otherwise.
struct Blueprint: Equatable, Sendable {
    var view = MindsView()
    var coreApps: [String] = []
    var apps: [String] = []
    init(_ j: JSON) {
        view = MindsView(j)
        for i in view.minds.indices { view.minds[i].began = view.minds[i].dna }
        for i in view.files.indices { view.files[i].began = view.files[i].text }
        for i in view.genes.indices { view.genes[i].on = view.genes[i].usual }
        coreApps = j["apps"].strings("core"); apps = j["apps"].strings("default")
    }
}

/// What the maker of a new silicon changed: only what differs from the blueprint.
struct Advanced: Equatable, Sendable {
    struct Mind: Equatable, Sendable {
        var model: String?
        var options = MindOptions()
        var dna: [MindPart]?
        var isEmpty: Bool { model == nil && options.isEmpty && dna == nil }
    }
    private(set) var minds: [String: Mind] = [:]
    private(set) var files: [String: String] = [:]
    private(set) var genes: [String]?
    /// nil: the usual ones.
    private(set) var apps: [String]?

    init() {}
    /// What a silicon asked for, as Beetle fills the form in with it.
    init(_ j: JSON) {
        for (name, m) in j["minds"].object ?? [:] {
            let mind = Mind(model: m.so("model"), options: MindOptions(m["modelOptions"]), dna: m["dna"].arrayOrNil?.compactMap(MindPart.sent))
            if !mind.isEmpty { minds[name] = mind }
        }
        files = (j["files"].object ?? [:]).compactMapValues(\.string)
        genes = j["genes"].arrayOrNil?.compactMap(\.string)
        apps = j["apps"].arrayOrNil?.compactMap(\.string)
    }

    /// `was`'s prompts, DNA and genes, with this one's own models and apps.
    func parts(of was: Advanced) -> Advanced {
        var out = was
        out.apps = apps
        for name in Set(minds.keys).union(was.minds.keys) {
            var m = minds[name] ?? Mind()
            m.dna = was.minds[name]?.dna
            out.minds[name] = m.isEmpty ? nil : m
        }
        return out
    }

    var modelsChanged: Int { minds.values.filter { $0.model != nil || !$0.options.isEmpty }.count }
    var partsChanged: Bool { minds.values.contains { $0.dna != nil } || !files.isEmpty || genes != nil }

    /// The blueprint with this over it.
    func view(_ b: Blueprint) -> MindsView {
        var v = b.view
        for i in v.minds.indices { if let m = minds[v.minds[i].name] { if let d = m.dna { v.minds[i].dna = d }; if let x = m.model { v.minds[i].model = x } } }
        for (path, text) in files.sorted(by: { $0.key < $1.key }) {
            if let i = v.files.firstIndex(where: { $0.path == path }) { v.files[i].text = text } else { v.files.append(MindFile(path: path, text: text)) }
        }
        for i in v.files.indices { let p = v.files[i].path; v.files[i].minds = v.minds.filter { $0.dna.contains { $0.kind == .file && $0.text == p } }.map(\.name) }
        if let genes { for i in v.genes.indices { v.genes[i].on = genes.contains(v.genes[i].id) } }
        return v
    }

    mutating func set(_ mind: String, model: String?, options: MindOptions, _ b: Blueprint) {
        let usual = b.view.minds.first { $0.name == mind }?.model
        update(mind) { $0.model = model == usual ? nil : model; $0.options = options }
    }
    mutating func take(_ e: MindsEdit, _ b: Blueprint) {
        for (name, parts) in e.dna {
            let usual = b.view.minds.first { $0.name == name }?.dna.map(\.key)
            update(name) { $0.dna = parts.map(\.key) == usual ? nil : parts }
        }
        for (path, text) in e.files { files[path] = b.view.file(path)?.text == text ? nil : text }
        if let g = e.genes { genes = Set(g) == Set(b.view.genes.filter(\.usual).map(\.id)) ? nil : g }
    }
    mutating func set(apps list: [String], _ b: Blueprint) { apps = Set(list) == Set(b.apps) ? nil : list }
    mutating func resetModels() { for k in minds.keys { update(k) { $0.model = nil; $0.options = MindOptions() } } }
    mutating func resetParts() { for k in minds.keys { update(k) { $0.dna = nil } }; files = [:]; genes = nil }

    private mutating func update(_ name: String, _ change: (inout Mind) -> Void) {
        var m = minds[name] ?? Mind()
        change(&m)
        minds[name] = m.isEmpty ? nil : m
    }

    /// As POST /api/silicons takes it; nil when nothing was changed.
    var json: JSON? {
        var out: [String: JSON] = [:]
        if !minds.isEmpty {
            out["minds"] = .object(minds.mapValues { m in .of(["model": m.model, "modelOptions": m.options.isEmpty ? nil : m.options.json, "dna": m.dna.map { JSON.array($0.map(\.wire)) }]) })
        }
        if !files.isEmpty { out["files"] = .object(files.mapValues(JSON.string)) }
        if let genes { out["genes"] = .array(genes.map(JSON.string)) }
        if let apps { out["apps"] = .array(apps.map(JSON.string)) }
        return out.isEmpty ? nil : .object(out)
    }

    /// Which part of the form a refusal is about ("intuit.dna", "apps"): models, parts or apps.
    static func part(_ at: String?) -> String? {
        switch at?.split(separator: ".").last.map(String.init) {
        case "model": return "models"
        case "dna", "prompts", "genes": return "parts"
        case "apps": return "apps"
        default: return nil
        }
    }
}

/// Two texts, line by line: what went, what came, and what stayed.
enum LineDiff {
    enum Kind: Sendable { case same, gone, came }
    struct Line: Hashable, Sendable { var kind: Kind; var text: String }

    static func of(_ before: String, _ after: String) -> [Line] {
        let a = before.isEmpty ? [] : before.components(separatedBy: "\n"), b = after.isEmpty ? [] : after.components(separatedBy: "\n")
        var from = 0
        while from < a.count, from < b.count, a[from] == b[from] { from += 1 }
        var ea = a.count, eb = b.count
        while ea > from, eb > from, a[ea - 1] == b[eb - 1] { ea -= 1; eb -= 1 }
        var out = a[..<from].map { Line(kind: .same, text: $0) }
        let x = Array(a[from..<ea]), y = Array(b[from..<eb])
        if x.count * y.count > 1_000_000 {
            out += x.map { Line(kind: .gone, text: $0) } + y.map { Line(kind: .came, text: $0) }
        } else {
            let w = y.count + 1
            var n = [Int32](repeating: 0, count: (x.count + 1) * w)
            for i in stride(from: x.count - 1, through: 0, by: -1) {
                for j in stride(from: y.count - 1, through: 0, by: -1) { n[i * w + j] = x[i] == y[j] ? n[(i + 1) * w + j + 1] + 1 : max(n[(i + 1) * w + j], n[i * w + j + 1]) }
            }
            var i = 0, j = 0
            while i < x.count || j < y.count {
                if i < x.count, j < y.count, x[i] == y[j] { out.append(Line(kind: .same, text: x[i])); i += 1; j += 1 }
                else if i < x.count, j >= y.count || n[(i + 1) * w + j] >= n[i * w + j + 1] { out.append(Line(kind: .gone, text: x[i])); i += 1 }
                else { out.append(Line(kind: .came, text: y[j])); j += 1 }
            }
        }
        return out + a[ea...].map { Line(kind: .same, text: $0) }
    }

    /// Only the lines near a change; `skip` says how many the same were left out in a row.
    enum Row: Hashable, Sendable { case line(Line), skip(Int) }
    static func rows(_ lines: [Line]) -> [Row] {
        var out: [Row] = [], left = 0
        for i in lines.indices {
            if lines[max(0, i - 2)...min(lines.count - 1, i + 2)].contains(where: { $0.kind != .same }) {
                if left > 0 { out.append(.skip(left)); left = 0 }
                out.append(.line(lines[i]))
            } else { left += 1 }
        }
        if left > 0 { out.append(.skip(left)) }
        return out
    }
}
