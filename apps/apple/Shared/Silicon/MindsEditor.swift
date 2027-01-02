import SwiftUI
import Observation
import UniformTypeIdentifiers

// What each of a silicon's minds is told, part by part: read, changed, moved and taken out. The same
// editor is in a silicon's settings, where a change is saved and waits for a restart, and in the
// advanced half of making one, where it stays on the form.

/// Where the editor's changes go.
@MainActor
@Observable
final class MindsStore {
    private(set) var view: MindsView
    private(set) var saving = false
    /// Text typed and not saved yet (saving it failed, say), by its file.
    var typed: [String: String] = [:]
    /// It writes in its own memories while it runs.
    var running = false
    @ObservationIgnored private var save: (MindsEdit, MindsView) async throws -> MindsView
    /// Reads it again, after someone else changed it.
    @ObservationIgnored private var again: (() async throws -> MindsView)?
    @ObservationIgnored private var last: Task<Bool, Never>?

    init(_ view: MindsView, running: Bool = false, again: (() async throws -> MindsView)? = nil, save: @escaping (MindsEdit, MindsView) async throws -> MindsView) {
        self.view = view; self.running = running; self.again = again; self.save = save
    }

    var locked: Bool { view.manual }
    func took(_ v: MindsView) { withAnimation(.snappy(duration: 0.22)) { view = v } }

    /// One change at a time, each on what the one before it left.
    @discardableResult
    func edit(_ e: MindsEdit) async -> Bool {
        let before = last
        let job = Task { () -> Bool in
            _ = await before?.value
            saving = true
            defer { saving = false }
            do { took(try await save(e, view)); return true } catch {
                Feel.warn()
                Toast.show(error.saying)
                if (error as? ApiError)?.code == "changed", let v = try? await again?() { took(v) }
                return false
            }
        }
        last = job
        return await job.value
    }

    func text(_ path: String) -> String { typed[path] ?? view.file(path)?.text ?? "" }

    /// What was typed into a file, saved. It is kept here until that has worked.
    func write(_ path: String, _ text: String) async -> Bool {
        typed[path] = text
        guard text != view.file(path)?.text || view.file(path) == nil else { typed[path] = nil; return true }
        let ok = await edit(MindsEdit(files: [path: text]))
        if ok, typed[path] == text { typed[path] = nil }
        return ok
    }
}

enum MindWords {
    /// The files a Classic silicon starts with, by what is in them.
    private static let files = [
        "prompts/silicon.md": "Who it is", "prompts/intuit.md": "How it talks with you", "prompts/advisor.md": "How it thinks things through",
        "prompts/worker.md": "How it does the work", "prompts/tools.md": "Its tools", "memories/worker_skills.md": "What its worker can do",
        "memories/surface.md": "What it always remembers", "memories/creativity-algo.md": "How to be creative", "memories/diary.md": "Its diary",
    ]
    static func file(_ path: String) -> String {
        if let w = files[path] { return w }
        let name = (path.split(separator: "/").last.map(String.init) ?? path).replacingOccurrences(of: "\\.(md|txt)$", with: "", options: .regularExpression)
            .replacingOccurrences(of: "[-_]+", with: " ", options: .regularExpression)
        return name.prefix(1).uppercased() + name.dropFirst()
    }
    static func title(_ p: MindPart) -> String {
        switch p.kind {
        case .file: return file(p.text)
        case .words: return p.text.components(separatedBy: "\n").first ?? p.text
        case .command: return "What a command answers"
        case .gene: return "Gene \(p.text)"
        }
    }
    static func detail(_ p: MindPart, _ v: MindsView) -> String {
        switch p.kind {
        case .file: let n = v.file(p.text)?.minds.count ?? 0; return n > 1 ? "\(p.text) · read by \(n) minds" : p.text
        case .words: return "Words, said right here"
        case .command: return p.text
        case .gene: return "Shared instructions"
        }
    }
    static func icon(_ k: MindPart.Kind) -> String { switch k { case .file: Ph.fileText; case .words: Ph.quotes; case .command: Ph.terminalWindow; case .gene: Ph.dna } }
    /// A new file's name from what it is called ("Tone of voice" is prompts/tone-of-voice.md).
    static func path(_ name: String) -> String? { SiliconId.slug(name).nilIfBlank.map { "prompts/\($0).md" } }
}

struct MindsEditor: View {
    @Bindable var store: MindsStore
    @State private var mind = ""
    @State private var open: Open?
    /// A part on its way to another place in the list, and where it would go.
    @State private var held: String?
    @State private var over: Int?

    private enum Open: Identifiable, Hashable {
        case file(String), inline(Int), add(MindPart.Kind), beetle, gene(String), against
        var id: String { "\(self)" }
    }

    private var now: Mind? { store.view.minds.first { $0.name == mind } ?? store.view.minds.first }

    var body: some View {
        if let m = now {
            VStack(alignment: .leading, spacing: 0) {
                if store.view.minds.count > 1 {
                    ScrollView(.horizontal) {
                        Segments(store.view.minds.map { ($0.name, SiliconWords.mind($0.name).0) }, Binding(get: { m.name }, set: { mind = $0 }))
                    }
                    .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize, axes: .horizontal)
                }
                Text("\(SiliconWords.mind(m.name).1) It reads these from top to bottom when a conversation starts.").type(Txt.small).padding(.horizontal, 4).padding(.vertical, 10)
                Card {
                    if store.view.added(to: m.name) != nil {
                        ListRow("How Beetle works", detail: "Beetle keeps this up to date", icon: Ph.lockSimple, chevron: true, action: { open = .beetle })
                    }
                    ForEach(Array(m.dna.enumerated()), id: \.element.key) { i, p in
                        row(m, p, i)
                            .opacity(held == p.key ? 0.4 : 1)
                            .overlay(alignment: .top) { if over == i, held != nil { Ui.accent.frame(height: 2) } }
                            .overlay(alignment: .bottom) { if over == i + 1, i == m.dna.count - 1, held != nil { Ui.accent.frame(height: 2) } }
                            .onDrag { if !store.locked { held = p.key }; return NSItemProvider(object: p.key as NSString) }
                            .onDrop(of: [.plainText], delegate: PartDrop(at: i, held: $held, over: $over) { key, to in
                                if let from = m.dna.firstIndex(where: { $0.key == key }) { move(m, from, to > from ? to - 1 : to) }
                            })
                    }
                    if m.dna.isEmpty { Text("It reads nothing of its own.").type(Txt.small).padding(16) }
                }
                if !store.locked {
                    HStack(spacing: 8) {
                        Menu {
                            Button { open = .add(.words) } label: { Label { Text("Words") } icon: { ChatGlyph.image(Ph.quotes) } }
                            Button { open = .add(.file) } label: { Label { Text("A file") } icon: { ChatGlyph.image(Ph.fileText) } }
                            Button { open = .add(.command) } label: { Label { Text("A command") } icon: { ChatGlyph.image(Ph.terminalWindow) } }
                        } label: {
                            HStack(spacing: 6) { PhIcon(Ph.plus, size: Fit.glyph); Text("Add").type(Txt.label) }.padding(.horizontal, Fit.pad).frame(height: Fit.press)
                                .background(Ui.raised, in: Shapes.control).overlay { Shapes.control.strokeBorder(Ui.border, lineWidth: 1) }.contentShape(Shapes.control)
                        }
                        .plainMenu().fixedSize()
                        Spacer(minLength: 0)
                        if m.changed {
                            Btn("See what changed", look: .ghost) { open = .against }
                            Btn("Reset", look: .ghost) { if let b = m.began { Feel.tap(); set(m, b, said: "This list is back to its default.") } }
                        }
                    }
                    .padding(.top, 10)
                }
                if !store.view.genes.isEmpty { genes }
            }
            .sheet(item: $open) { o in sheet(o, m) }
        } else {
            Text("This silicon has no minds to edit here.").type(Txt.small).padding(16)
        }
    }

    /// `said`: what was done, with the way back beside it.
    private func set(_ m: Mind, _ parts: [MindPart], said: String? = nil) {
        let was = m.dna
        Task {
            guard await store.edit(MindsEdit(dna: [m.name: parts])), let said else { return }
            Toast.show(said, label: "Undo") { Task { await store.edit(MindsEdit(dna: [m.name: was])) } }
        }
    }

    private func changed(_ p: MindPart, _ m: Mind) -> Bool {
        if p.kind == .file, let f = store.view.file(p.text), f.began != nil { return store.text(p.text) != f.began }
        return m.began.map { b in !b.contains { $0.key == p.key } } ?? false
    }

    private func row(_ m: Mind, _ p: MindPart, _ i: Int) -> some View {
        HStack(spacing: 0) {
            ListRow(MindWords.title(p), detail: MindWords.detail(p, store.view), icon: MindWords.icon(p.kind), divider: false, action: p.kind == .gene ? nil : { open = p.kind == .file ? .file(p.text) : .inline(i) },
                    trailing: { if changed(p, m) { Badge("Changed", tone: Ui.blue) } })
            if !store.locked {
                Menu {
                    if i > 0 { Button { move(m, i, i - 1) } label: { Label { Text("Move up") } icon: { ChatGlyph.image(Ph.arrowUp) } } }
                    if i < m.dna.count - 1 { Button { move(m, i, i + 1) } label: { Label { Text("Move down") } icon: { ChatGlyph.image(Ph.arrowDown) } } }
                    Button(role: .destructive) { var l = m.dna; l.remove(at: i); set(m, l, said: "\(MindWords.title(p).prefix(60)) was taken out.") } label: { Label { Text("Take out") } icon: { ChatGlyph.image(Ph.x) } }
                } label: { PhIcon(Ph.dotsThree, size: Fit.glyph + 2, tint: Ui.textMuted).frame(width: Fit.control, height: Fit.control).contentShape(Rectangle()).aloneInMenu() }
                    .plainMenu().fixedSize()
                    .accessibilityLabel("More for \(MindWords.title(p))")
            }
        }
        .overlay(alignment: .bottom) { if i < m.dna.count - 1 { Ui.borderSubtle.frame(height: 1).padding(.leading, 14) } }
    }

    private func move(_ m: Mind, _ from: Int, _ to: Int) {
        guard !store.locked, from != to, m.dna.indices.contains(to) else { return }
        var l = m.dna
        l.insert(l.remove(at: from), at: to)
        Feel.tick()
        set(m, l)
    }

    @ViewBuilder private var genes: some View {
        SectionLabel("Habits every mind gets")
        Card {
            ForEach(Array(store.view.genes.enumerated()), id: \.element.id) { i, g in
                ListRow(g.title, detail: g.about, divider: i < store.view.genes.count - 1, action: g.text.isBlank ? nil : { open = .gene(g.id) }, trailing: {
                    Toggler(g.title, on: Binding(get: { g.on }, set: { on in
                        Feel.tick()
                        Task { await store.edit(MindsEdit(genes: store.view.genes.filter { $0.id == g.id ? on : $0.on }.map(\.id))) }
                    })).disabled(store.locked)
                })
            }
        }
    }

    @ViewBuilder private func sheet(_ o: Open, _ m: Mind) -> some View {
        Group {
            switch o {
            case .file(let path): MindFilePage(store: store, path: path)
            case .inline(let i):
                if m.dna.indices.contains(i) {
                    MindWordsPage(kind: m.dna[i].kind, text: m.dna[i].text, locked: store.locked) { t in
                        var l = m.dna; l[i] = MindPart(l[i].kind, t)
                        return await store.edit(MindsEdit(dna: [m.name: l]))
                    }
                }
            case .add(.file):
                MindAddFile(others: store.view.files.filter { f in !m.dna.contains { $0.kind == .file && $0.text == f.path } }) { path, fresh in
                    if m.dna.contains(where: { $0.kind == .file && $0.text == path }) { Toast.show("This mind already reads that file."); return }
                    Task {
                        // A new file and the part that reads it go together: one without the other would be refused.
                        let ok = await store.edit(MindsEdit(dna: [m.name: m.dna + [MindPart(.file, path)]], files: fresh ? [path: ""] : [:]))
                        open = ok ? .file(path) : nil
                    }
                }
            case .add(let kind): MindWordsPage(kind: kind, text: "", locked: false) { t in await store.edit(MindsEdit(dna: [m.name: m.dna + [MindPart(kind, t)]])) }
            case .beetle: MindReadPage(title: "How Beetle works", text: store.view.added(to: m.name) ?? "")
            case .gene(let id): if let g = store.view.genes.first(where: { $0.id == id }) { MindReadPage(title: g.title, text: g.text) }
            case .against:
                PageSheet("What changed") { DiffLines(before: (m.began ?? []).map(\.line).joined(separator: "\n"), after: m.dna.map(\.line).joined(separator: "\n")).padding(16) }
            }
        }
    }
}

/// Where a part held over the list would go.
private struct PartDrop: DropDelegate {
    var at: Int
    @Binding var held: String?
    @Binding var over: Int?
    var move: (String, Int) -> Void

    private func aim(_ i: DropInfo) { let to = i.location.y > Fit.row / 2 ? at + 1 : at; if over != to { over = to } }
    func validateDrop(info: DropInfo) -> Bool { held != nil }
    func dropEntered(info: DropInfo) { aim(info) }
    func dropUpdated(info: DropInfo) -> DropProposal? { aim(info); return DropProposal(operation: .move) }
    func dropExited(info: DropInfo) { over = nil }
    func performDrop(info: DropInfo) -> Bool {
        defer { held = nil; over = nil }
        guard let key = held, let to = over else { return false }
        move(key, to)
        return true
    }
}

private struct MindReadPage: View {
    var title: String
    var text: String
    var body: some View { PageSheet(title) { Text(verbatim: text).type(Txt.body).textSelection(.enabled).padding(16) } }
}

/// A file's text. What is typed is saved as it is typed, and as the page goes away, however it goes.
private struct MindFilePage: View {
    @Bindable var store: MindsStore
    var path: String
    @State private var text = ""
    @State private var against = false
    @State private var there = false
    @State private var typing: Task<Void, Never>?

    private var file: MindFile? { store.view.file(path) }

    var body: some View {
        PageSheet(MindWords.file(path), wide: true) {
            VStack(alignment: .leading, spacing: 10) {
                if let hint { Text(hint).type(Txt.small) }
                if let began = file?.began, began != text {
                    HStack(spacing: 8) {
                        Btn(against ? "Back to the text" : "See what changed", look: .secondary) { withAnimation(.snappy(duration: 0.2)) { against.toggle() } }
                        if !store.locked { Btn("Reset", look: .secondary) { let was = text; text = began; against = false; Toast.show("\(MindWords.file(path)) is back to its default.", label: "Undo") { text = was; keep(was) } } }
                    }
                }
                if against, let began = file?.began { DiffLines(before: began, after: text) } else {
                    WritingBox($text, "Nothing is written here yet.", least: Fit.pointer ? 360 : 240, bare: true).disabled(store.locked)
                }
            }
            .padding(16)
        }
        .onAppear { if !there { text = store.text(path); there = true } }
        .onChange(of: text) { _, t in
            guard there else { return }
            store.typed[path] = t == file?.text ? nil : t
            // Saved a moment after the last key, too: nothing typed waits for the page to close.
            typing?.cancel()
            typing = Task { try? await Task.sleep(for: .milliseconds(700)); if !Task.isCancelled, store.typed[path] != nil { keep(t) } }
        }
        .onDisappear { typing?.cancel(); if store.typed[path] != nil { keep(text) } }
    }

    private func keep(_ t: String) { Task { [store, path] in await store.write(path, t) } }

    private var hint: String? {
        guard let f = file else { return nil }
        return [f.memory && store.running ? "It writes here itself. What you save takes the place of what it wrote." : nil, f.minds.count > 1 ? "\(f.minds.count) minds read this." : nil].compactMap { $0 }.joined(separator: " ").nilIfBlank
    }
}

/// Words said right there, or a command, to add or change.
private struct MindWordsPage: View {
    var kind: MindPart.Kind
    @State var text: String
    var locked: Bool
    var save: (String) async -> Bool
    @State private var busy = false
    @FocusState private var focused: Bool
    @Environment(\.dismiss) private var dismiss
    private let was: String

    init(kind: MindPart.Kind, text: String, locked: Bool, save: @escaping (String) async -> Bool) {
        self.kind = kind; _text = State(initialValue: text); self.locked = locked; self.save = save; was = text
    }

    var body: some View {
        let command = kind == .command, said = text.trimmingCharacters(in: .whitespacesAndNewlines)
        PageSheet(command ? "A command" : "Words", done: was.isEmpty ? "Add" : "Save", ready: !locked && !said.isEmpty && said != was, busy: busy, onDone: {
            busy = true
            Task { if await save(said) { Feel.success(); dismiss() }; busy = false }
        }) {
            VStack(alignment: .leading, spacing: 10) {
                Text(command ? "It runs each time a conversation starts, and the mind reads what it answers." : "Read exactly as written.").type(Txt.small)
                WritingBox($text, command ? "date" : "Answer in one short paragraph unless asked for more.", least: command ? Fit.control : 110, mono: command)
                    .focused($focused).disabled(locked)
            }
            .padding(16)
        }
        .onAppear { if !locked { focused = true } }
    }
}

private struct MindAddFile: View {
    var others: [MindFile]
    var pick: (String, Bool) -> Void
    @State private var name = ""

    var body: some View {
        PageSheet("Add a file") {
            VStack(alignment: .leading, spacing: 0) {
                Text("A new file").type(Txt.small).padding(.bottom, 6)
                HStack(spacing: 8) {
                    Field($name, "Tone of voice")
                    Btn("Create", look: .accent) {
                        guard let p = MindWords.path(name) else { return }
                        if p == "prompts/beetle.md" { Toast.show("Beetle uses that name. Choose another."); return }
                        pick(p, !others.contains { $0.path == p })
                    }
                    .disabled(MindWords.path(name) == nil)
                }
                if !others.isEmpty {
                    SectionLabel("Or one it already has")
                    Card { ForEach(Array(others.enumerated()), id: \.element.path) { i, f in ListRow(MindWords.file(f.path), detail: f.path, icon: Ph.fileText, divider: i < others.count - 1, action: { pick(f.path, false) }) } }
                }
            }
            .padding(16)
        }
    }
}

/// What went (red) and what came (green), with the lines that stayed the same folded away.
struct DiffLines: View {
    var before: String
    var after: String

    var body: some View {
        let rows = LineDiff.rows(LineDiff.of(before, after))
        if before == after { Text("The same as it began.").type(Txt.small) } else {
            LazyVStack(alignment: .leading, spacing: 0) {
                ForEach(Array(rows.enumerated()), id: \.offset) { _, r in
                    switch r {
                    case .skip(let n): Text(n == 1 ? "1 line the same" : "\(n) lines the same").type(Txt.tiny).frame(maxWidth: .infinity).padding(.vertical, 6)
                    case .line(let l):
                        Text(verbatim: l.text.isEmpty ? " " : l.text).type(Txt.small.color(l.kind == .gone ? Ui.coral.ink : l.kind == .came ? Ui.green.ink : Ui.secondary)).strikethrough(l.kind == .gone)
                            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 10).padding(.vertical, 3)
                            .background(l.kind == .gone ? Ui.coral.tint : l.kind == .came ? Ui.green.tint : .clear)
                            .accessibilityLabel((l.kind == .gone ? "Removed: " : l.kind == .came ? "Added: " : "") + l.text)
                    }
                }
            }
            .clipShape(Shapes.container)
        }
    }
}

// ---------- in a silicon's settings ----------

/// Prompts and DNA of a silicon that exists. Each change is saved as it is made and waits for a restart.
struct SiliconMindsScreen: View {
    private let api = Beetle.api
    var handle: String
    @State private var store: MindsStore?
    @State private var problem: String?
    @State private var undoing = false
    private var repo = Beetle.repo

    init(handle: String) { self.handle = handle }
    private var at: String { "\(SiliconSave.path(handle))/minds" }

    var body: some View {
        PartPage("Prompts and DNA", of: handle) {
            Group {
                if let store {
                    if store.locked { Text("This silicon has a hand-written file. Change what it reads there.").type(Txt.small).padding(.horizontal, 4).padding(.top, 12) }
                    MindsEditor(store: store).padding(.top, 12)
                    if !store.locked, store.view.undoWaits || store.view.undoAt != nil {
                        Btn(store.view.undoWaits ? "Undo my changes" : "Go back to before \(When.exact(store.view.undoAt) ?? "the last restart")", look: .ghost, icon: Ph.arrowUUpLeft, busy: undoing) { undo(store) }.padding(.top, 16)
                    }
                } else if let problem {
                    Empty(Ph.wifiSlash, "Can’t read its prompts", problem) { Btn("Try again", look: .secondary) { Task { await load() } } }.padding(.top, 20)
                } else { Dots().frame(maxWidth: .infinity).padding(60) }
            }
        }
        .task { await load() }
        // Applied, here or elsewhere: what was waiting is in use now.
        .onChange(of: repo.silicon(handle)?.raw["pending"].bool) { _, waits in if waits == false, store?.view.pending == true { Task { await load() } } }
    }

    private func load() async {
        do {
            let v = MindsView(try await api.get(at))
            problem = nil
            if let store { store.took(v); return }
            let at = at, handle = handle
            store = MindsStore(v, running: repo.silicon(handle)?.stage == "deployed", again: { MindsView(try await api.get(at)) }) { e, now in
                let got = MindsView(try await SiliconSave.write { try await api.patch(at, e.json.merging(.of(["revision": now.revision]))) })
                Task { await SiliconSave.refresh(handle) }
                return got
            }
        } catch { if store == nil { problem = error.saying } }
    }

    private func undo(_ store: MindsStore) {
        let waits = store.view.undoWaits
        undoing = true
        Task {
            defer { undoing = false }
            do {
                store.took(MindsView(try await api.post("\(at)/undo", .object([:]))))
                store.typed = [:]
                Feel.success()
                Toast.show(waits ? "Your changes were dropped." : "What it had before is back. It applies when it restarts.")
                await SiliconSave.refresh(handle)
            } catch { Feel.warn(); Toast.show(error.saying) }
        }
    }
}
