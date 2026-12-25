import SwiftUI
import Observation

// What a silicon's minds are made of, to read and change: the parts each one reads (its DNA), the text
// files behind them, and genes (web/minds.js). The same editor is in a silicon's settings, where a
// change is saved and waits for a restart, and in Advanced of a new one, where it stays on the form.

struct MindPart: Hashable, Identifiable {
    enum Kind: String { case file, words, command, gene }
    var kind: Kind
    /// The file's path, or what the words, the command or the gene say.
    var text: String
    /// As its file has it, when it came from Beetle; one written here has none yet.
    var entry: String?
    /// The same part, whatever wrote it.
    var id: String { "\(kind.rawValue):\(text)" }

    init(_ kind: Kind, _ text: String) { self.kind = kind; self.text = text }
    init(_ j: JSON) {
        kind = Kind(rawValue: j.s("kind")) ?? .file
        text = j.so("path") ?? j.s("text"); entry = j.so("entry")
    }
    /// As Beetle takes it back.
    var wire: JSON {
        if let entry { return .string(entry) }
        switch kind { case .words: return .of(["words": text]); case .command: return .of(["command": text]); default: return .of(["file": text]) }
    }
    /// One line of a list, for "what changed".
    var line: String { switch kind { case .file: text; case .command: "! \(text)"; case .gene: "gene \(text)"; case .words: text } }
}

struct Mind: Hashable, Identifiable {
    var name: String, dna: [MindPart], usual: [MindPart]?
    var id: String { name }
}

struct MindFile: Hashable, Identifiable {
    var path: String, kind: String, text: String, usual: String?, missing: Bool, minds: [String]
    var id: String { path }

    static let names = ["prompts/silicon.md": "Who it is", "prompts/intuit.md": "How it talks with you", "prompts/advisor.md": "How it thinks things through", "prompts/worker.md": "How it does the work",
                        "prompts/tools.md": "Its tools", "memories/worker_skills.md": "What its worker can do", "memories/surface.md": "What it always remembers", "memories/creativity-algo.md": "How to be creative", "memories/diary.md": "Its diary"]
    static func name(_ path: String) -> String {
        if let n = names[path] { return n }
        let last = (path.split(separator: "/").last.map(String.init) ?? path).replacingOccurrences(of: "\\.(md|txt)$", with: "", options: .regularExpression).replacingOccurrences(of: "[-_]+", with: " ", options: .regularExpression)
        return last.prefix(1).uppercased() + last.dropFirst()
    }
}

struct Gene: Hashable, Identifiable { var id: String, title: String, about: String, text: String, on: Bool }

struct MindsView: Hashable {
    var minds: [Mind] = []
    var files: [MindFile] = []
    var genes: [Gene] = []
    /// What Beetle itself adds, kept by it.
    var added: [(minds: [String], text: String)] { extra.map { ($0.minds, $0.text) } }
    var extra: [Extra] = []
    struct Extra: Hashable { var minds: [String]; var text: String }
    func file(_ path: String) -> MindFile? { files.first { $0.path == path } }
}

/// Where the editor's changes go.
@MainActor
protocol MindStore: AnyObject {
    var view: MindsView? { get }
    /// A hand-written silicon: read here, changed in its file.
    var locked: Bool { get }
    var running: Bool { get }
    /// One change; answers whether it was taken.
    func edit(dna: [String: [MindPart]], files: [String: String], genes: [String]?) async -> Bool
}

/// What Advanced says of a new silicon, over the base as it comes. Holds only what differs from it.
@MainActor
@Observable
final class FormMinds: MindStore {
    private(set) var base: JSON = .null
    private(set) var problem: String?
    var models: [String: String] = [:]
    var options: [String: ModelOptions] = [:]
    private var dna: [String: [MindPart]] = [:]
    private var files: [String: String] = [:]
    private var genes: [String]?
    var locked: Bool { false }
    var running: Bool { false }

    func load() async {
        guard base.isNull else { return }
        do { base = try await Beetle.api.get("/api/blueprint"); problem = nil } catch { problem = (error as? ApiError)?.status == 404 ? "This Beetle can’t change a silicon’s prompts before it is made yet." : error.saying }
    }

    private func usual(_ mind: String) -> [MindPart] { base["minds"].array.first { $0.s("name") == mind }?.list("dna", MindPart.init) ?? [] }
    private var usualGenes: [String] { base["genes"].array.filter { $0.b("default") }.map { $0.s("id") } }
    func usualModel(_ mind: String) -> String { base["minds"].array.first { $0.s("name") == mind }?.s("model") ?? "" }
    var minds: [String] { base["minds"].array.map { $0.s("name") } }

    var view: MindsView? {
        guard base.isObject else { return nil }
        var v = MindsView()
        v.minds = minds.map { Mind(name: $0, dna: dna[$0] ?? usual($0), usual: usual($0)) }
        let own = base["files"].array
        let paths = own.map { $0.s("path") } + files.keys.filter { p in !own.contains { $0.s("path") == p } }.sorted()
        v.files = paths.map { p in
            let from = own.first { $0.s("path") == p }
            return MindFile(path: p, kind: from?.so("kind") ?? "prompt", text: files[p] ?? from?.s("text") ?? "", usual: from?.s("text"), missing: false, minds: v.minds.filter { $0.dna.contains { $0.kind == .file && $0.text == p } }.map(\.name))
        }
        let on = genes ?? usualGenes
        v.genes = base["genes"].array.map { Gene(id: $0.s("id"), title: $0.s("title"), about: $0.s("description"), text: $0.s("text"), on: on.contains($0.s("id"))) }
        return v
    }

    func edit(dna next: [String: [MindPart]], files more: [String: String], genes on: [String]?) async -> Bool {
        for (mind, parts) in next {
            // Looked at now, so a part Beetle can't use is refused as it is added, not once all is filled in.
            let look = JSON.of(["advanced": JSON.of(["minds": JSON.object([mind: .of(["dna": JSON.array(parts.map(\.wire))])]), "files": text(files.merging(more) { _, b in b })])])
            do { try await Beetle.api.post("/api/blueprint/check", look) } catch { if (error as? ApiError)?.status == 400 { Toast.show(error.saying); return false } }
            dna[mind] = parts.map(\.id) == usual(mind).map(\.id) ? nil : parts
        }
        for (path, words) in more { files[path] = base["files"].array.first { $0.s("path") == path }?.s("text") == words ? nil : words }
        if let on { genes = Set(on) == Set(usualGenes) ? nil : on }
        return true
    }

    private func text(_ f: [String: String]) -> JSON { .object(f.mapValues { .string($0) }) }

    enum Section { case models, prompts }
    func differs(_ s: Section) -> Bool { s == .models ? !models.isEmpty || !options.isEmpty : !dna.isEmpty || !files.isEmpty || genes != nil }
    func reset(_ s: Section) { if s == .models { models = [:]; options = [:] } else { dna = [:]; files = [:]; genes = nil } }

    /// As `POST /api/silicons` takes it; nil when nothing was changed.
    var advanced: JSON? {
        var m: [String: JSON] = [:]
        for name in Set(models.keys).union(options.keys).union(dna.keys) {
            let o = options[name].flatMap { $0.isEmpty ? nil : $0.json }
            let one = JSON.of(["model": models[name], "modelOptions": o, "dna": dna[name].map { JSON.array($0.map(\.wire)) }])
            if one.object?.isEmpty == false { m[name] = one }
        }
        let out = JSON.of(["minds": m.isEmpty ? nil : JSON.object(m), "files": files.isEmpty ? nil : text(files), "genes": genes.map { JSON.array($0.map { .string($0) }) }])
        return out.object?.isEmpty == true ? nil : out
    }
}

/// A silicon's own, saved as they are changed; they reach it when it restarts.
@MainActor
@Observable
final class SavedMinds: MindStore {
    let handle: String
    let running: Bool
    private(set) var view: MindsView?
    private(set) var locked = false
    private(set) var problem: String?
    /// What an undo would do: drop what waits, or put back what the last restart replaced.
    private(set) var undo: (waiting: Bool, at: Date?)?
    @ObservationIgnored private var revision: JSON = .null
    @ObservationIgnored private var line: Task<Bool, Never>?
    /// Told of whether changes wait for a restart.
    @ObservationIgnored var pending: (Bool) -> Void = { _ in }
    private var at: String { "/api/silicons/\(handle.enc)/minds" }

    init(handle: String, running: Bool) { self.handle = handle; self.running = running }

    private func took(_ j: JSON) {
        var v = MindsView()
        v.minds = j["minds"].array.map { m in Mind(name: m.s("name"), dna: m.list("dna", MindPart.init), usual: m["defaultDna"].arrayOrNil?.map(MindPart.init)) }
        v.files = j["files"].array.map { MindFile(path: $0.s("path"), kind: $0.s("kind"), text: $0.s("text"), usual: $0.so("default"), missing: $0.b("missing"), minds: $0.strings("minds")) }
        v.genes = j["genes"].array.map { Gene(id: $0.s("id"), title: $0.so("title") ?? $0.s("id"), about: $0.s("description"), text: $0.s("text"), on: $0.b("on")) }
        v.extra = j["added"].array.map { .init(minds: $0.strings("minds"), text: $0.s("text")) }
        view = v
        revision = j["revision"]
        locked = j.s("mode") == "manual"
        undo = j["canUndo"].isObject ? (j["canUndo"].b("waiting"), When.parse(j["canUndo"].so("at"))) : nil
        pending(j.b("pending"))
    }

    func load() async {
        do { took(try await Beetle.api.get(at)); problem = nil } catch { if view == nil { problem = error.saying } }
    }

    /// One at a time, each on what the one before it left.
    func edit(dna: [String: [MindPart]], files: [String: String], genes: [String]?) async -> Bool {
        let last = line
        let mine = Task { () -> Bool in
            _ = await last?.value
            do {
                took(try await Beetle.api.patch(at, .of([
                    "dna": dna.isEmpty ? nil : JSON.object(dna.mapValues { .array($0.map(\.wire)) }), "files": files.isEmpty ? nil : JSON.object(files.mapValues { .string($0) }),
                    "genes": genes.map { JSON.array($0.map { .string($0) }) }, "revision": revision])))
                return true
            } catch {
                Toast.show(error.saying)
                if (error as? ApiError)?.code == "changed" { await load() }
                return false
            }
        }
        line = mine
        return await mine.value
    }

    func putBack() async {
        let waits = undo?.waiting == true
        do { took(try await Beetle.api.post(at + "/undo")); Toast.show(waits ? "Your changes were dropped." : "What it had before is back. It applies when it restarts.") } catch { Toast.show(error.saying) }
    }
}

// ---------- the editor ----------

struct MindsEditor: View {
    var store: any MindStore
    @State private var mind = ""
    @State private var open: String?
    @State private var adding: Adding?
    @State private var against = false
    @State private var dragging: String?
    @State private var over: Int?

    enum Adding: String, Identifiable { case words, file, command; var id: String { rawValue } }

    var body: some View {
        if let v = store.view, let m = v.minds.first(where: { $0.name == mind }) ?? v.minds.first {
            VStack(alignment: .leading, spacing: 12) {
                if v.minds.count > 1 { Segments(v.minds.map { ($0.name, MindWords.of($0.name).title) }, Binding(get: { m.name }, set: { mind = $0; open = nil; against = false })) }
                Text("\(MindWords.of(m.name).about) It reads these from top to bottom when a conversation starts.").type(Txt.small).fixedSize(horizontal: false, vertical: true)
                Card { VStack(spacing: 0) {
                    let own = v.added.filter { $0.minds.contains(m.name) && !$0.text.isBlank }
                    if !own.isEmpty {
                        PartRow(icon: Ph.lockSimple, title: "How Beetle works", detail: "Beetle keeps this one itself", open: open == "beetle", toggle: { toggle("beetle") })
                        if open == "beetle" { Reading(own.map(\.text).joined(separator: "\n\n")).padding(.horizontal, 14).padding(.bottom, 12) }
                        Ui.borderSubtle.frame(height: 1)
                    }
                    ForEach(Array(m.dna.enumerated()), id: \.element.id) { i, p in
                        if over == i, dragging != nil { Ui.accent.frame(height: 2) }
                        part(p, i, m, v)
                        if i < m.dna.count - 1 { Ui.borderSubtle.frame(height: 1).padding(.leading, 44) }
                    }
                    if over == m.dna.count, dragging != nil { Ui.accent.frame(height: 2) }
                    if m.dna.isEmpty { Text("This mind reads nothing yet.").type(Txt.small).padding(16) }
                } }
                HStack(spacing: 8) {
                    Menu {
                        Button("Words…") { adding = .words }
                        Button("A File…") { adding = .file }
                        Button("A Command…") { adding = .command }
                    } label: { HStack(spacing: 6) { PhIcon(Ph.plus, size: 14); Text("Add").type(Txt.label) }.padding(.horizontal, 12).frame(height: 30).background(Ui.muted, in: Squircle(9)) }
                        .plainMenu().fixedSize().disabled(store.locked)
                    Spacer()
                    if let usual = m.usual, usual.map(\.id) != m.dna.map(\.id) {
                        Btn(against ? "Hide what changed" : "See what changed", look: .ghost, icon: Ph.gitDiff) { withAnimation(.snappy) { against.toggle() } }
                        Btn("Reset this list", look: .ghost, icon: Ph.arrowCounterClockwise) { let was = m.dna; change(m, usual, said: "This list is back to its default.", was: was) }.disabled(store.locked)
                    }
                }
                if against, let usual = m.usual { DiffView(before: usual.map(\.line).joined(separator: "\n"), after: m.dna.map(\.line).joined(separator: "\n")) }
                if !v.genes.isEmpty {
                    SectionLabel("Genes: habits every mind gets")
                    Card { VStack(spacing: 0) {
                        ForEach(v.genes) { g in
                            GeneRow(gene: g, last: g.id == v.genes.last?.id, locked: store.locked) { on in
                                let ids = v.genes.filter { $0.id == g.id ? on : $0.on }.map(\.id)
                                Task { _ = await store.edit(dna: [:], files: [:], genes: ids) }
                            }
                        }
                    } }
                }
            }
            .sheet(item: $adding) { kind in AddPart(kind: kind, mind: m, view: v, store: store) { made in adding = nil; if let made { open = made } } }
        } else if store.view != nil { Text("This silicon has no minds to edit here.").type(Txt.small) }
    }

    private func toggle(_ id: String) { withAnimation(.snappy(duration: 0.2)) { open = open == id ? nil : id } }

    @ViewBuilder private func part(_ p: MindPart, _ i: Int, _ m: Mind, _ v: MindsView) -> some View {
        let f = p.kind == .file ? v.file(p.text) : nil
        let title = switch p.kind { case .file: MindFile.name(p.text); case .words: p.text.split(separator: "\n").first.map(String.init) ?? p.text; case .command: "What a command answers"; case .gene: "Gene \(p.text)" }
        let detail = switch p.kind {
            case .file: [p.text, f.map { $0.minds.count > 1 ? "read by \($0.minds.count) minds" : nil } ?? nil].compactMap { $0 }.joined(separator: " · ")
            case .words: "Words, said right here"; case .command: p.text; case .gene: "Shared instructions" }
        let icon = switch p.kind { case .file: Ph.fileText; case .words: Ph.quotes; case .command: Ph.terminalWindow; case .gene: Ph.dna }
        let differs = p.kind == .file && f?.usual != nil ? f!.text != f!.usual! : m.usual.map { !$0.contains { $0.id == p.id } } ?? false
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 4) {
                PartRow(icon: icon, title: title, detail: detail, changed: differs, open: open == p.id, toggle: p.kind == .gene ? nil : { toggle(p.id) })
                Menu {
                    if i > 0 { Button("Move Up") { move(m, i, i - 1) } }
                    if i < m.dna.count - 1 { Button("Move Down") { move(m, i, i + 1) } }
                    Divider()
                    Button("Take Out", role: .destructive) { change(m, m.dna.filter { $0.id != p.id }, said: "\(title.prefix(60)) was taken out.", was: m.dna) }
                } label: { PhIcon(Ph.dotsThree, size: 16, tint: Ui.textMuted).frame(width: 26, height: 26).contentShape(Rectangle()).aloneInMenu() }
                    .plainMenu().fixedSize().disabled(store.locked).padding(.trailing, 10).accessibilityLabel("More for \(title.prefix(60))")
            }
            .opacity(dragging == p.id ? 0.4 : 1)
            .onDrag { if !store.locked { dragging = p.id }; return NSItemProvider(object: p.id as NSString) }
            .onDrop(of: [.plainText], delegate: PartDrop(at: i, count: m.dna.count, dragging: $dragging, over: $over) { from, to in
                if let at = m.dna.firstIndex(where: { $0.id == from }) { move(m, at, to > at ? to - 1 : to) }
            })
            if open == p.id {
                Group {
                    if p.kind == .file {
                        if let f { FileText(file: f, store: store).id(f.path) } else { Text("This file isn’t text Beetle can show.").type(Txt.small) }
                    } else { InlineText(part: p, locked: store.locked) { text in
                        var parts = m.dna
                        parts[i] = MindPart(p.kind, text)
                        if await store.edit(dna: [m.name: parts], files: [:], genes: nil) { open = parts[i].id }
                    }.id(p.id) }
                }
                .padding(.horizontal, 14).padding(.bottom, 14)
            }
        }
    }

    private func move(_ m: Mind, _ i: Int, _ to: Int) {
        guard !store.locked, m.dna.indices.contains(to), to != i else { return }
        var parts = m.dna
        parts.insert(parts.remove(at: i), at: to)
        change(m, parts)
    }

    private func change(_ m: Mind, _ parts: [MindPart], said: String? = nil, was: [MindPart]? = nil) {
        Task {
            guard await store.edit(dna: [m.name: parts], files: [:], genes: nil), let said else { return }
            Toast.show(said, label: "Undo", again: was.map { old in { change(m, old) } })
        }
    }
}

private struct PartDrop: DropDelegate {
    var at: Int, count: Int
    @Binding var dragging: String?
    @Binding var over: Int?
    var move: (String, Int) -> Void
    private func aim(_ i: DropInfo) { let to = i.location.y > 24 ? at + 1 : at; if over != to { over = to } }
    func validateDrop(info: DropInfo) -> Bool { dragging != nil }
    func dropEntered(info: DropInfo) { aim(info) }
    func dropUpdated(info: DropInfo) -> DropProposal? { aim(info); return DropProposal(operation: .move) }
    func dropExited(info: DropInfo) { over = nil }
    func performDrop(info: DropInfo) -> Bool {
        defer { dragging = nil; over = nil }
        guard let d = dragging, let to = over else { return false }
        move(d, to)
        return true
    }
}

private struct PartRow: View {
    var icon: String, title: String, detail: String, changed = false, open: Bool
    var toggle: (() -> Void)?
    var body: some View {
        Button { toggle?() } label: {
            HStack(spacing: 12) {
                PhIcon(icon, size: 18, tint: Ui.secondary)
                VStack(alignment: .leading, spacing: 1) { Text(verbatim: title).type(Txt.body).lineLimit(1); Text(verbatim: detail).type(Txt.small).lineLimit(1).truncationMode(.middle) }
                Spacer(minLength: 4)
                if changed { Badge("Changed", tone: Ui.blue) }
                if toggle != nil { PhIcon(Ph.caretDown, size: 13, tint: Ui.faint).rotationEffect(.degrees(open ? 180 : 0)) }
            }
            .padding(.horizontal, 14).padding(.vertical, 8)
        }
        .buttonStyle(RowPress())
        .accessibilityValue(open ? "Open" : "")
    }
}

private struct Reading: View {
    var text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        ScrollView { Text(verbatim: text).type(Txt.mono.color(Ui.secondary)).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading).padding(12) }
            .frame(maxHeight: 320).fixedSize(horizontal: false, vertical: true).background(Ui.muted, in: Shapes.control)
    }
}

/// A box to write in.
struct WritingBox: View {
    @Binding var text: String
    var least: CGFloat = 90
    var mono = false
    var body: some View {
        TextEditor(text: $text)
            .font(mono ? Txt.mono.font : Txt.body.font).foregroundStyle(Ui.ink).lineSpacing(3)
            .scrollContentBackground(.hidden)
            .padding(.horizontal, 6).padding(.vertical, 8)
            .frame(minHeight: least)
            .background(Ui.muted, in: Shapes.control)
    }
}

/// A file's text: kept as it is typed, saved a moment after.
private struct FileText: View {
    var file: MindFile
    var store: any MindStore
    @State private var text = ""
    @State private var typing: Task<Void, Never>?
    @State private var dirty = false
    @State private var against = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            WritingBox(text: $text, least: 220).noWritingTools(false).frame(maxHeight: 420).disabled(store.locked)
                .onChange(of: text) { if text != file.text || dirty { dirty = true; later() } }
            HStack(spacing: 8) {
                Text([file.missing && !dirty ? "Nothing is written here yet." : nil, file.kind == "memory" && store.running ? "It writes here itself. What you save takes the place of what it wrote." : nil,
                      file.minds.count > 1 ? "\(file.minds.count) minds read this." : nil].compactMap { $0 }.joined(separator: " ")).type(Txt.small).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                if let usual = file.usual, usual != text {
                    Btn(against ? "Hide what changed" : "See what changed", look: .ghost, icon: Ph.gitDiff) { withAnimation(.snappy) { against.toggle() } }
                    Btn("Reset", look: .ghost, icon: Ph.arrowCounterClockwise) {
                        let was = text
                        text = usual
                        Toast.show("\(MindFile.name(file.path)) is back to its default.", label: "Undo", again: { text = was; save(was) })
                    }
                }
            }
            if against, let usual = file.usual, usual != text { DiffView(before: usual, after: text) }
        }
        .onAppear { text = file.text }
        .onChange(of: file.text) { if !dirty { text = file.text } }
        .onDisappear { if dirty { save(text) } }
    }

    private func later() {
        typing?.cancel()
        let t = text
        typing = Task { try? await Task.sleep(for: .milliseconds(700)); if !Task.isCancelled { save(t) } }
    }

    private func save(_ t: String) {
        typing?.cancel()
        let path = file.path
        Task { if await store.edit(dna: [:], files: [path: t], genes: nil), text == t { dirty = false } }
    }
}

private struct InlineText: View {
    var part: MindPart
    var locked: Bool
    var save: (String) async -> Void
    @State private var text = ""
    @State private var busy = false
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if part.kind == .command { Field($text, "date", mono: true, onSubmit: go) } else { WritingBox(text: $text, least: 80).noWritingTools(false).frame(maxHeight: 240) }
            HStack {
                Text(part.kind == .command ? "It runs each time a conversation starts, and the mind reads what it answers." : "Read exactly as written.").type(Txt.small)
                Spacer()
                Btn("Save", look: .accent, busy: busy, action: go).disabled(locked || text.isBlank || text == part.text)
            }
        }
        .onAppear { text = part.text }
    }
    private func go() {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !locked, !busy, !t.isEmpty, t != part.text else { return }
        busy = true
        Task { await save(t); busy = false }
    }
}

private struct GeneRow: View {
    var gene: Gene, last: Bool, locked: Bool
    var set: (Bool) -> Void
    @State private var open = false
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ListRow(gene.title, detail: gene.about, divider: false, action: gene.text.isBlank ? nil : { withAnimation(.snappy) { open.toggle() } }, trailing: { Toggler(gene.title, on: Binding(get: { gene.on }, set: { set($0) })).disabled(locked) })
            if open { Reading(gene.text).padding(.horizontal, 14).padding(.bottom, 12) }
            if !last { Ui.borderSubtle.frame(height: 1).padding(.leading, 14) }
        }
    }
}

private struct AddPart: View {
    var kind: MindsEditor.Adding
    var mind: Mind
    var view: MindsView
    var store: any MindStore
    /// The part that was added, or nil when it was left.
    var done: (String?) -> Void
    @State private var text = ""
    @State private var busy = false

    var body: some View {
        SheetBody(width: 440) {
            SheetTitle(kind == .words ? "Add words" : kind == .command ? "Add a command" : "Add a file") { done(nil) }
            VStack(alignment: .leading, spacing: 12) {
                switch kind {
                case .words: Text("What it should know or do").type(Txt.small); WritingBox(text: $text, least: 100).noWritingTools(false)
                case .command: Text("A command on its computer. The mind reads what it answers.").type(Txt.small); Field($text, "date", mono: true, onSubmit: add)
                case .file:
                    Text("A new file").type(Txt.small); Field($text, "Tone of voice", onSubmit: add)
                }
                HStack { Spacer(); Btn(kind == .file ? "Create" : "Add", look: .accent, busy: busy, action: add).disabled(text.isBlank).keyboardShortcut(.defaultAction) }
                if kind == .file {
                    let others = view.files.filter { f in !mind.dna.contains { $0.kind == .file && $0.text == f.path } }
                    if !others.isEmpty {
                        SectionLabel("Or one it already has")
                        Card { VStack(spacing: 0) { ForEach(others) { f in ListRow(MindFile.name(f.path), detail: f.path, icon: Ph.fileText, divider: f.id != others.last?.id, action: { put(MindPart(.file, f.path), [:]) }) } } }
                    }
                }
            }
            .padding(.horizontal, 20)
        }
    }

    private func add() {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        if kind != .file { put(MindPart(kind == .words ? .words : .command, t), [:]); return }
        let slug = SiliconId.slug(t)
        guard !slug.isEmpty else { return }
        let path = "prompts/\(slug).md"
        if path == "prompts/beetle.md" { Toast.show("Beetle uses that name. Choose another."); return }
        // A new file and the part that reads it go together: one without the other would be refused.
        put(MindPart(.file, path), view.file(path) == nil ? [path: ""] : [:])
    }

    private func put(_ p: MindPart, _ files: [String: String]) {
        guard !busy else { return }
        if mind.dna.contains(where: { $0.id == p.id }) { Toast.show(p.kind == .file ? "This mind already reads that file." : "It already has that."); return }
        busy = true
        Task { let ok = await store.edit(dna: [mind.name: mind.dna + [p]], files: files, genes: nil); busy = false; if ok { done(p.kind == .file ? p.id : "") } }
    }
}

// ---------- what changed ----------

/// Two texts, line by line: what went, what came, and what stayed.
enum Diff {
    enum Kind { case same, gone, new }
    static func of(_ before: String, _ after: String) -> [(Kind, String)] {
        let a = before.isEmpty ? [] : before.components(separatedBy: "\n"), b = after.isEmpty ? [] : after.components(separatedBy: "\n")
        var gone = Set<Int>(), new = Set<Int>()
        for c in b.difference(from: a) { switch c { case .remove(let i, _, _): gone.insert(i); case .insert(let i, _, _): new.insert(i) } }
        var out: [(Kind, String)] = [], i = 0, j = 0
        while i < a.count || j < b.count {
            if i < a.count, gone.contains(i) { out.append((.gone, a[i])); i += 1 }
            else if j < b.count, new.contains(j) { out.append((.new, b[j])); j += 1 }
            else { out.append((.same, a[i])); i += 1; j += 1 }
        }
        return out
    }
}

struct DiffView: View {
    var before: String, after: String
    private struct Row: Identifiable { var id: Int; var kind: Diff.Kind; var text: String; var skipped = 0 }

    private var rows: [Row] {
        let all = Diff.of(before, after)
        var out: [Row] = [], skipped = 0
        for i in all.indices {
            if all[max(0, i - 2)...min(all.count - 1, i + 2)].contains(where: { $0.0 != .same }) {
                if skipped > 0 { out.append(.init(id: -i - 1, kind: .same, text: "", skipped: skipped)); skipped = 0 }
                out.append(.init(id: i, kind: all[i].0, text: all[i].1))
            } else { skipped += 1 }
        }
        if skipped > 0 && !out.isEmpty { out.append(.init(id: -all.count - 1, kind: .same, text: "", skipped: skipped)) }
        return out
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                ForEach(rows) { r in
                    if r.skipped > 0 { Text(r.skipped == 1 ? "1 line the same" : "\(r.skipped) lines the same").type(Txt.tiny).padding(.horizontal, 12).padding(.vertical, 5) }
                    else {
                        Text(verbatim: r.text.isEmpty ? " " : r.text).type(Txt.mono.color(r.kind == .gone ? Ui.coral.ink : r.kind == .new ? Ui.green.ink : Ui.secondary)).strikethrough(r.kind == .gone)
                            .textSelection(.enabled).padding(.horizontal, 12).padding(.vertical, 1).frame(maxWidth: .infinity, alignment: .leading)
                            .background(r.kind == .gone ? Ui.coral.tint : r.kind == .new ? Ui.green.tint : .clear)
                            .accessibilityLabel((r.kind == .gone ? "Removed: " : r.kind == .new ? "Added: " : "") + r.text)
                    }
                }
            }
            .padding(.vertical, 8)
        }
        .frame(maxHeight: 300).fixedSize(horizontal: false, vertical: true)
        .background(Ui.canvas, in: Shapes.control).overlay { Shapes.control.strokeBorder(Ui.borderSubtle) }
    }
}
