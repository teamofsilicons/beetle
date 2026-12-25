import SwiftUI
import UIKit
import PhotosUI

// Everything the web's settings show about a silicon, for its custodian (web/settings.js): its name,
// photo and what it is for, the model each of its minds uses, its apps, and to read: what it is made
// from, its files, and how it is running. Its logs are in Logs.swift. The pieces here are opened from
// the silicon's page (Info.swift).

/// The words for a silicon's parts, the web's own.
enum SiliconWords {
    static let states = ["running": "Running", "starting": "Starting", "paused": "Paused", "stopped": "Stopped", "crashed": "Stopped unexpectedly"]
    static func state(_ s: String?) -> String { states[s ?? "stopped"] ?? (s ?? "Stopped") }

    /// What each mind of a Classic silicon does, for people who have never heard the word "isi".
    static let minds: [String: (String, String)] = [
        "intuit": ("Talks with you", "Reads every message and answers. Quick by default."),
        "advisor": ("Thinks things through", "Called in for hard questions and plans. Careful by default."),
        "worker": ("Does the work", "Runs tasks from start to end: files, code, the web."),
        "main": ("Its one mind", "Talks with you and does the work."),
    ]
    static func mind(_ name: String) -> (String, String) { minds[name] ?? (name, "One of this silicon’s minds.") }

    static let kinds = ["fast": "Fast", "code": "Good at code", "research": "Careful and thorough", "design": "Good at design",
                        "economy": "Cheapest that does the job", "open-weight": "Open models only"]

    static let apps: [String: (String, String)] = [
        "dm": ("Silicon DM", "Messages with people and silicons"), "ring": ("Ring", "Voice calls"), "beetle-interface": ("Beetle", "Lets it shape its own chat"),
        "briefcase": ("Briefcase", "Its files"), "write": ("Write", "Documents"), "present": ("Present", "Slides"), "browser": ("Browser", "Uses the web"),
        "waveform": ("Waveform", "Speaks and listens"), "hook": ("Hook", "Hears from other services"), "remind": ("Remind", "Reminders on its own clock"),
        "commit": ("Commit", "Todos and projects"), "calc": ("Calc", "Spreadsheets"), "ting": ("Ting", "Notifications"), "silicon-stream": ("Stream", "Shows its work live"),
        "silicon-accounts": ("Accounts", "Its identity"), "silicon-apps": ("Apps", "Installs and updates apps"),
    ]
    static func app(_ id: String) -> String { apps[id]?.0 ?? id }

    /// What it was made from: "Classic", or that it was written by hand.
    static func made(_ base: String?) -> String {
        var w = base ?? ""
        for p in ["beetle:", "s:"] where w.hasPrefix(p) { w = String(w.dropFirst(p.count)) }
        return w.isEmpty ? "Nothing: it was written by hand" : w.prefix(1).uppercased() + w.dropFirst()
    }

    /// A mind as a chip says it: "intuit · Fast".
    static func mindChip(_ isi: JSON, fallback: String?) -> String {
        let model = isi.so("model") ?? ""
        let what = kinds[model] ?? (model.isEmpty ? (fallback.flatMap { $0.isEmpty ? nil : "\($0) unless changed" } ?? "") : model)
        return [isi.s("name"), what].filter { !$0.isEmpty }.joined(separator: " · ")
    }

    /// A gene by its name alone ("beetle:guide" → "guide").
    static func gene(_ ref: String) -> String { ref.split(separator: ":", maxSplits: 1).count == 2 ? String(ref.split(separator: ":", maxSplits: 1)[1]) : ref }

    /// Every app it has, the always-on ones first, each once.
    static func allApps(_ s: JSON) -> [String] {
        var out: [String] = []
        for a in s.strings("coreApps") + s.strings("apps") where !out.contains(a) { out.append(a) }
        return out
    }
}

/// Saving a change to a silicon, and what every page of it does with Beetle's answer.
@MainActor
enum SiliconSave {
    static func path(_ handle: String) -> String { "/api/silicons/\(handle.enc)" }

    /// Reads it again, quietly.
    static func refresh(_ handle: String) async {
        if let j = try? await Beetle.api.get(path(handle)), j.isObject { Beetle.repo.took(SiliconSpec(j)) }
    }

    /// Sends a change; Beetle's answer is the silicon as it is now. Says why when it is refused.
    @discardableResult
    static func patch(_ handle: String, _ body: JSON) async -> Bool {
        do {
            Beetle.repo.took(SiliconSpec(try await Beetle.api.patch(path(handle), body)))
            return true
        } catch {
            Feel.warn()
            Toast.show(error.saying)
            return false
        }
    }
}

// ---------- "Saved. Your changes apply when it restarts." ----------

/// Changes to a running silicon wait for it to be restarted with them.
struct SiliconApplyBar: View {
    var spec: SiliconSpec
    @State private var busy = false
    @State private var issues: [String]?

    var body: some View {
        if spec.raw["pending"].bool {
            HStack(spacing: 10) {
                PhIcon(Ph.info, size: 18, tint: Ui.blue.ink)
                Text("Saved. Your changes apply when it restarts.").type(Txt.small.color(Ui.blue.ink)).frame(maxWidth: .infinity, alignment: .leading)
                Btn("Apply now", look: .primary, busy: busy) { apply() }
            }
            .padding(.leading, 12).padding(.trailing, 8).padding(.vertical, 8)
            .background(Ui.blue.tint, in: Shapes.container)
            .transition(.opacity.combined(with: .scale(scale: 0.97)))
            .alert("It wasn’t restarted", isPresented: Binding(get: { issues != nil }, set: { if !$0 { issues = nil } })) {
                Button("OK", role: .cancel) {}
            } message: {
                Text("Its files didn’t pass the check, so it keeps running as it was.\n\n" + (issues ?? []).joined(separator: "\n"))
            }
        }
    }

    private func apply() {
        guard !busy else { return }
        busy = true
        Feel.tap()
        Task {
            defer { busy = false }
            do {
                let r = try await Beetle.api.request("POST", "\(SiliconSave.path(spec.handle))/deploy", .of([:]), slow: true)
                if r["silicon"].isObject { Beetle.repo.took(SiliconSpec(r["silicon"])) }
                if !r.b("ok") {
                    Feel.warn()
                    issues = r["check"]["issues"].array.prefix(8).map { "Line \($0["line"].int ?? 0): \($0.s("message"))" }
                    return
                }
                let missing = r["apps"].array.filter { !$0.b("ok") }.map { SiliconWords.app($0.s("app")) }
                Feel.success()
                Toast.show(missing.isEmpty ? "\(spec.name) restarted with your changes." : "Restarted, but \(missing.joined(separator: ", ")) couldn’t be installed.")
            } catch {
                Feel.warn()
                Toast.show(error.saying)
            }
        }
    }
}

// ---------- its name, and what it is for ----------

struct SiliconNameSheet: View {
    var spec: SiliconSpec
    var done: () -> Void
    @State private var name: String
    @State private var about: String
    @State private var busy = false
    @FocusState private var focused: Bool

    init(spec: SiliconSpec, done: @escaping () -> Void) {
        self.spec = spec; self.done = done
        _name = State(initialValue: spec.displayName ?? "")
        _about = State(initialValue: spec.description ?? "")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("Name and about").type(Txt.title)
            Text("Name").type(Txt.small).padding(.top, 14).padding(.bottom, 6)
            Field($name, "Its name").focused($focused)
                .onChange(of: name) { _, new in if new.count > 60 { name = String(new.prefix(60)) } }
            Text("About").type(Txt.small).padding(.top, 14).padding(.bottom, 6)
            TextField("", text: $about, prompt: Text("What is it for?").foregroundStyle(Ui.faint), axis: .vertical)
                .type(Txt.body).tint(Ui.accent).lineLimit(3...6)
                .padding(.horizontal, 12).padding(.vertical, 9)
                .background(Ui.muted, in: Shapes.control)
                .onChange(of: about) { _, new in if new.count > 400 { about = String(new.prefix(400)) } }
            Btn("Save", look: .primary, busy: busy, big: true, stretch: true) { save() }
                .disabled(name.isBlank)
                .opacity(name.isBlank ? 0.5 : 1)
                .padding(.top, 18)
        }
        .padding(.horizontal, 20).padding(.bottom, 8)
        .onAppear { focused = true }
    }

    private func save() {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let a = about.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !n.isEmpty, !busy else { return }
        if n == (spec.displayName ?? "") && a == (spec.description ?? "") { done(); return }
        busy = true
        Task {
            let ok = await SiliconSave.patch(spec.handle, .of(["displayName": n, "description": a]))
            busy = false
            if ok {
                Feel.success()
                // Its name in the list of chats, too.
                await Beetle.repo.loadRail()
                done()
            }
        }
    }
}

// ---------- models ----------

/// Which model each of its minds uses. A change is shown the moment it is picked, and put back if
/// Beetle refuses it.
struct SiliconModelsScreen: View {
    var handle: String
    private var repo = Beetle.repo
    @State private var home: JSON?
    @State private var now: JSON?
    @State private var problem: String?
    /// A pick on its way to Beetle, by the mind's name.
    @State private var picked: [String: String] = [:]
    @State private var tuned: [String: MindOptions] = [:]
    /// A pick that waits for whom it is for.
    @State private var asking: ModelAsk?

    init(handle: String) { self.handle = handle }

    private var spec: SiliconSpec? { repo.silicon(handle) }
    private var isis: [JSON] { spec?.raw["isis"].array ?? [] }
    private var own: [OmniModel] { spec?.models ?? [] }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if let spec { SiliconApplyBar(spec: spec).padding(.top, 8) }
                if let home, home["models"].array.isEmpty, own.isEmpty {
                    Card {
                        ListRow("No account is connected to your Home", detail: "So there are no models to pick from", icon: Ph.warning, iconTint: Ui.amber.ink, chevron: true, divider: false, action: { HomePage.open() })
                    }
                    .padding(.top, 10)
                }
                if isis.isEmpty && spec == nil {
                    Dots().frame(maxWidth: .infinity).padding(60)
                } else {
                    Card {
                        ForEach(Array(isis.enumerated()), id: \.offset) { i, isi in
                            mind(isi, divider: i < isis.count - 1)
                        }
                    }
                    .padding(.top, 12)
                    if let problem { Text(verbatim: problem).type(Txt.small.color(Ui.danger)).padding(.top, 10).padding(.leading, 4) }
                    if own.isEmpty {
                        Text("“Let your Home pick” uses the best model your accounts have, and moves to another account when one runs out.")
                            .type(Txt.small).padding(.top, 12).padding(.horizontal, 4)
                    }
                    if home?["models"].array.isEmpty == false {
                        Button { HomePage.open() } label: { Text("Add an account for more models").type(Txt.small.color(Ui.accent)) }
                            .buttonStyle(.plain).padding(.top, 8).padding(.horizontal, 4)
                    }
                }
            }
            .padding(.horizontal, 14).padding(.bottom, 32)
            .animation(.snappy(duration: 0.22), value: spec)
        }
        .background(Ui.canvas)
        .navigationTitle("Models")
        .navigationBarTitleDisplayMode(.inline)
        .beetleSheet(item: $asking) { a in if let spec { ModelScopeSheet(spec: spec, ask: a) { answered(a, $0) } } }
        .task {
            async let a: Void = SiliconSave.refresh(handle)
            async let b: Void = readHome()
            async let c: Void = readNow()
            _ = await (a, b, c)
        }
    }

    private func readHome() async {
        if repo.home == nil { _ = await repo.loadHome() }
        do { home = try await Beetle.api.get("/api/home/models") } catch { problem = error.saying }
    }

    private func readNow() async {
        now = try? await Beetle.api.get("\(SiliconSave.path(handle))/models/now")
    }

    /// Every account of the Home by the name its Home page shows.
    private var accounts: [String: HomeAccount] {
        var out: [String: HomeAccount] = [:]
        for p in repo.home?.providers ?? [] { for a in p.accounts { out[a.id] = a } }
        return out
    }

    private func place(_ x: JSON) -> String {
        let who = x.so("account").flatMap { accounts[$0]?.name } ?? x.so("accountName") ?? ""
        return [x.s("label"), who, MindOptions(effort: x.so("effort"), fast: x["fast"].boolOrNil).said ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")
    }

    /// Where a kind of work runs: the first place that has not run out, else the first.
    private func firstUp(_ order: [JSON]) -> JSON? { order.first { $0.b("healthy") } ?? order.first }

    /// What a mind runs on right now, under its picker (the web's `fill`).
    private func nowLine(_ isi: JSON) -> String? {
        guard let now, now.b("live"), let m = now["minds"].object?[isi.s("name")] else { return nil }
        let waits = m.b("waits")
        let next = m["next"].arrayOrNil
        if let chat = m["sessions"].array.first(where: { !$0.s("address").isEmpty }) {
            // Started on another setting, or moved when its own ran out: it goes on there with a message soon, in the same chat.
            let then = own.isEmpty ? next.flatMap(firstUp).flatMap { n in n.s("address") != chat.s("address") || n.so("effort") != chat.so("effort") || n["fast"].boolOrNil != chat["fast"].boolOrNil ? n : nil } : nil
            return "Now: \(place(chat))" + (waits ? ", your pick after it restarts" : then.map { ", then \(place($0))" } ?? "")
        }
        guard let next else { return "Couldn’t check right now" }
        if let first = firstUp(next) { return "Next chat: \(place(first))" + (waits ? ", your pick after it restarts" : "") }
        return waits ? "Your pick applies after it restarts" : "Nothing in your Home can run this yet"
    }

    /// What can be picked for a mind, in groups as the web's menu has them.
    private func groups(_ value: String, _ isi: JSON) -> [ModelGroup] {
        if !own.isEmpty {
            let def = spec?.defaultModel.flatMap { $0.isEmpty ? nil : $0 } ?? own[0].name
            return [ModelGroup(title: nil, options: [ModelOption(value: "", label: "Its default (\(def))")] + own.map { ModelOption(value: $0.name, label: [$0.name, $0.address ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")) })]
        }
        guard let home else { return value.isEmpty ? [] : [ModelGroup(title: nil, options: [ModelOption(value: value, label: SiliconWords.kinds[value] ?? value)])] }
        return HomeModels(home).groups(value: value, base: isi.so("baseModel"))
    }

    private func mind(_ isi: JSON, divider: Bool) -> some View {
        let name = isi.s("name"), was = isi.so("model") ?? ""
        let value = picked[name] ?? (own.isEmpty || own.contains { $0.name == was } ? was : "")
        let list = home.map(HomeModels.init), kind = list?.kind(value)
        let options = tuned[name] ?? MindOptions(isi["modelOptions"])
        let top = kind.flatMap { HomeModels.firstUp($0["order"].array) }
        let address = own.isEmpty ? value : own.first { $0.name == (value.isEmpty ? spec?.defaultModel ?? own[0].name : value) }?.address ?? ""
        return MindModelRow(name: name, value: value, groups: groups(value, isi), options: options, model: list?.model(address),
                            inherited: kind.map { k in let o = MindOptions(k["options"]); return MindOptions(effort: o.effort ?? top?.so("effort"), fast: o.fast ?? top?["fast"].boolOrNil) },
                            line: nowLine(isi), busy: picked[name] != nil || tuned[name] != nil,
                            changed: isi.so("baseModel").map { !$0.isEmpty && was != $0 } ?? false || !options.isEmpty, divider: divider,
                            onModel: { choose(isi, model: $0, options: MindOptions(isi["modelOptions"])) }, onOptions: { choose(isi, model: was, options: $0) }, onReset: { save(name, model: "", options: nil) })
    }

    /// A model, a thinking level or a speed someone picked can be this silicon's own or the Home's, for
    /// every silicon that follows it: it asks which. Going back to the Home's, or to another kind of
    /// work, is only ever about this one.
    private func choose(_ isi: JSON, model: String, options: MindOptions) {
        let name = isi.s("name"), was = isi.so("model") ?? "", had = MindOptions(isi["modelOptions"])
        guard picked[name] == nil, tuned[name] == nil else { return }
        let list = home.map(HomeModels.init)
        let kind = list?.kind(was) ?? list?.kind(isi.so("baseModel"))
        let named = model != was && list?.kind(model) == nil
        let set = (options.effort != nil && options.effort != had.effort) || (options.fast != nil && options.fast != had.fast)
        if own.isEmpty, let kind, named || (model == was && set) {
            asking = ModelAsk(mind: name, kind: kind.s("id"), model: named || list?.kind(model) == nil ? list?.model(model) : nil, options: named ? MindOptions() : options)
            return
        }
        if model != was { save(name, model: model, options: nil) } else { save(name, model: nil, options: options) }
    }

    private func answered(_ a: ModelAsk, _ scope: String?) {
        asking = nil
        guard let scope, let isi = isis.first(where: { $0.s("name") == a.mind }) else { return }
        if scope == "one" {
            if let m = a.model?.s("address"), m != isi.s("model") { save(a.mind, model: m, options: nil) } else { save(a.mind, model: nil, options: a.options) }
            return
        }
        // This one follows the Home like the rest from here on.
        if isi.s("model") != a.kind || !MindOptions(isi["modelOptions"]).isEmpty { save(a.mind, model: a.kind, options: MindOptions()) }
        Task { await readHome(); await readNow() }
    }

    private func save(_ mind: String, model: String?, options: MindOptions?) {
        guard picked[mind] == nil, tuned[mind] == nil else { return }
        // "" asks for its default: shown as that at once.
        if let model { picked[mind] = model.isEmpty ? isis.first { $0.s("name") == mind }?.so("baseModel") ?? "" : model }
        if let options { tuned[mind] = options }
        Task {
            await SiliconSave.patch(handle, .of(["models": model.map { JSON.of([mind: $0]) }, "modelOptions": options.map { JSON.of([mind: $0.json]) }]))
            picked[mind] = nil
            tuned[mind] = nil
            await readNow()
        }
    }
}

// ---------- apps ----------

/// The apps it has, each a switch: shown the moment it is flipped, put back if Beetle refuses.
struct SiliconAppsScreen: View {
    var handle: String
    private var repo = Beetle.repo
    @State private var q = ""
    @State private var items: [JSON]?
    @State private var storeOk = true
    @State private var problem: String?
    /// What it has, as just set here, until Beetle's own answer is in.
    @State private var chosen: [String]?
    @State private var typing: Task<Void, Never>?

    init(handle: String) { self.handle = handle }

    private var spec: SiliconSpec? { repo.silicon(handle) }
    private var has: [String] { chosen ?? spec?.raw.strings("apps") ?? [] }

    private struct Row: Identifiable, Hashable {
        var id: String
        var name: String
        var words: String
        var icon: String?
        var core = false
        var base = false
    }

    private var rows: (rest: [Row], core: [Row]) {
        let base = spec?.raw.strings("baseApps") ?? []
        func row(_ a: JSON) -> Row {
            let id = a.s("id")
            let core = a.b("core")
            let words = core ? (a.so("why") ?? a.s("tagline")) : (a.so("tagline").flatMap { $0.isEmpty ? nil : $0 } ?? SiliconWords.apps[id]?.1 ?? "")
            return Row(id: id, name: a.so("name").flatMap { $0.isEmpty ? nil : $0 } ?? SiliconWords.app(id), words: words, icon: a.so("icon"), core: core, base: base.contains(id))
        }
        let all = (items ?? []).map(row)
        var rest = all.filter { !$0.core && $0.id != "silicon" && $0.id != "omni" }
        // One it has that the store doesn't list now still shows, so it can be taken away.
        if q.isBlank, items != nil { for id in has where !rest.contains(where: { $0.id == id }) { rest.insert(Row(id: id, name: SiliconWords.app(id), words: "Not in the store right now"), at: 0) } }
        // What it has first, then everything else it could have.
        let mine = spec?.raw.strings("apps") ?? []
        rest = rest.filter { mine.contains($0.id) } + rest.filter { !mine.contains($0.id) }
        return (rest, q.isBlank ? all.filter(\.core) : [])
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if let spec { SiliconApplyBar(spec: spec).padding(.top, 8) }
                Field($q, "Search apps", icon: Ph.magnifyingGlass, submit: .search)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                    .padding(.top, 10)
                if !storeOk {
                    Text("The app store can’t be reached right now. These are the apps it already has.").type(Txt.small).padding(.top, 10).padding(.horizontal, 4)
                }
                let r = rows
                if items == nil {
                    if let problem {
                        Empty(Ph.wifiSlash, "Can’t read the apps", problem) { Btn("Try again", look: .secondary) { Task { await load() } } }.padding(.top, 20)
                    } else {
                        // Before the store answers: what it has is known already.
                        Card {
                            ForEach(Array(has.enumerated()), id: \.offset) { i, id in
                                ListRow(SiliconWords.app(id), detail: SiliconWords.apps[id]?.1, divider: i < has.count - 1, leading: { logo(Row(id: id, name: SiliconWords.app(id), words: "")) }, trailing: { Dots() })
                            }
                            if has.isEmpty { Dots().frame(maxWidth: .infinity).padding(24) }
                        }
                        .padding(.top, 12)
                    }
                } else {
                    Card {
                        if r.rest.isEmpty {
                            Text(q.isBlank ? "No other apps in the store." : "No app matches “\(q)”.").type(Txt.small).frame(maxWidth: .infinity).padding(20)
                        }
                        ForEach(Array(r.rest.enumerated()), id: \.element.id) { i, a in line(a, divider: i < r.rest.count - 1) }
                    }
                    .padding(.top, 12)
                    if !r.core.isEmpty {
                        SectionLabel("Always on")
                        Card { ForEach(Array(r.core.enumerated()), id: \.element.id) { i, a in line(a, divider: i < r.core.count - 1) } }
                    }
                }
            }
            .padding(.horizontal, 14).padding(.bottom, 32)
            .animation(.snappy(duration: 0.22), value: spec)
        }
        .background(Ui.canvas)
        .scrollDismissesKeyboard(.immediately)
        .navigationTitle("Apps")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            async let a: Void = SiliconSave.refresh(handle)
            async let b: Void = load()
            _ = await (a, b)
        }
        .onChange(of: q) {
            typing?.cancel()
            typing = Task {
                try? await Task.sleep(nanoseconds: 250_000_000)
                if !Task.isCancelled { await load() }
            }
        }
    }

    private func logo(_ a: Row) -> some View {
        ZStack {
            Shapes.control.fill(Ui.muted)
            if let icon = a.icon, !icon.isEmpty {
                RemoteImage(icon, pixels: 120) { Color.clear }.frame(width: 36, height: 36).clipShape(Shapes.control)
            } else {
                Text(verbatim: String(a.name.replacingOccurrences(of: "Silicon ", with: "").prefix(2))).type(Txt.label.color(Ui.secondary))
            }
        }
        .frame(width: 36, height: 36)
        .accessibilityHidden(true)
    }

    private func line(_ a: Row, divider: Bool) -> some View {
        ListRow(a.name, detail: a.words, divider: divider, leading: { logo(a) }, trailing: {
            if !a.core && a.base { Badge("Default") }
            Toggle(a.name, isOn: Binding(get: { a.core || has.contains(a.id) }, set: { flip(a.id, $0) })).labelsHidden().tint(Ui.accent).disabled(a.core)
        })
    }

    private func load() async {
        let asked = q.trimmingCharacters(in: .whitespaces)
        do {
            let r = try await Beetle.api.get("/api/catalog/apps\(asked.isEmpty ? "" : "?q=\(asked.enc)")")
            guard asked == q.trimmingCharacters(in: .whitespaces) else { return }
            withAnimation(.snappy(duration: 0.2)) { items = r["items"].array }
            storeOk = r["store_ok"].boolOrNil ?? true
            problem = nil
        } catch {
            if items == nil { problem = error.saying }
        }
    }

    private func flip(_ id: String, _ on: Bool) {
        Feel.tick()
        var next = has.filter { $0 != id }
        if on { next.append(id) }
        chosen = next
        Task {
            await SiliconSave.patch(handle, .of(["apps": JSON.array(next.map(JSON.string))]))
            // Beetle's answer is what it has; one flipped again meanwhile keeps its newer wish.
            if chosen == next { chosen = nil }
        }
    }
}

// ---------- what it is, to read ----------

struct SiliconDetailsScreen: View {
    var handle: String
    private var repo = Beetle.repo
    @State private var files: [String] = []
    @State private var open = ""
    @State private var text: String?
    @State private var reading = false

    init(handle: String) { self.handle = handle }

    private var spec: SiliconSpec? { repo.silicon(handle) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if let s = spec {
                    Card { facts(s) }.padding(.top, 10)
                } else {
                    Dots().frame(maxWidth: .infinity).padding(60)
                }
                SectionLabel("Files")
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        tab("", "\(handle).silicon")
                        ForEach(files, id: \.self) { f in tab(f, f) }
                    }
                }
                ZStack(alignment: .topLeading) {
                    ScrollView(.horizontal) {
                        Text(verbatim: text ?? " ")
                            .font(.system(size: 11.5, design: .monospaced)).foregroundStyle(Ui.ink)
                            .lineSpacing(2)
                            .textSelection(.enabled)
                            .padding(12)
                            .fixedSize(horizontal: true, vertical: true)
                    }
                    if reading && text == nil { Dots().padding(16) }
                }
                .frame(maxWidth: .infinity, minHeight: 80, alignment: .topLeading)
                .background(Ui.background, in: Shapes.container)
                .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
                .padding(.top, 8)
            }
            .padding(.horizontal, 14).padding(.bottom, 32)
        }
        .background(Ui.canvas)
        .navigationTitle("Details")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            async let a: Void = SiliconSave.refresh(handle)
            async let b: Void = list()
            async let c: Void = show("")
            _ = await (a, b, c)
            if repo.home == nil { _ = await repo.loadHome() }
        }
    }

    private func fact<V: View>(_ name: String, last: Bool = false, @ViewBuilder _ value: () -> V) -> some View {
        VStack(spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(name).type(Txt.small).frame(width: 96, alignment: .leading)
                value().frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, 14).padding(.vertical, 10)
            if !last { Ui.borderSubtle.frame(height: 1).padding(.leading, 14) }
        }
    }

    private func words(_ s: String, mono: Bool = false) -> some View {
        Text(verbatim: s).type(mono ? Txt.mono.size(12.5) : Txt.body).textSelection(.enabled)
    }

    private func chips(_ list: [String], none: String) -> some View {
        Group {
            if list.isEmpty { Text(none).type(Txt.body.color(Ui.textMuted)) } else {
                FlowChips(items: list)
            }
        }
    }

    @ViewBuilder private func facts(_ s: SiliconSpec) -> some View {
        let raw = s.raw
        let st = raw["status"]
        let made = SiliconWords.made(raw.so("base"))
        let accounts = (repo.home?.providers ?? []).flatMap(\.accounts).filter(\.connected).map(\.name)
        fact("Id") { words(s.id, mono: true) }
        fact("Custodian") { words(s.owner ?? "", mono: true) }
        fact("Made from") { words(made == "Classic" ? "Classic · three minds" : made) }
        fact("Minds") { chips(raw["isis"].array.map { SiliconWords.mindChip($0, fallback: s.defaultModel) }, none: "None") }
        fact("Genes") { chips(raw["genes"].array.map { SiliconWords.gene($0.s("ref")) }, none: "None") }
        fact("Apps") { chips(SiliconWords.allApps(raw).map(SiliconWords.app), none: "None") }
        fact("Thinks with") { chips(accounts, none: "No account in your Home is signed in") }
        fact("Created") { words(When.exact(raw.so("createdAt")) ?? "") }
        fact("Last deployed") { words(When.exact(raw.so("deployedAt")) ?? "Never") }
        let stream = st.so("streamUrl").flatMap { URL(string: $0) }
        let shared = st.so("activityUrl").flatMap { URL(string: $0) }
        fact("State", last: stream == nil && shared == nil) {
            VStack(alignment: .leading, spacing: 2) {
                words(SiliconWords.state(st.so("state")) + (When.exact(st.so("since")).map { " since \($0)" } ?? ""))
                if let e = st.so("lastError"), !e.isEmpty, st.so("state") != "running" { Text(verbatim: e).type(Txt.small.color(Ui.danger)).textSelection(.enabled) }
            }
        }
        if let stream {
            fact("Live work", last: shared == nil) {
                Button { UIApplication.shared.open(stream) } label: { Text("Watch on Silicon Stream").type(Txt.body.color(Ui.accent)) }.buttonStyle(.plain)
            }
        }
        // Only that it reads a file or uses git, never which one or for whom.
        if let shared {
            fact("For everyone", last: true) {
                Button { UIApplication.shared.open(shared) } label: { Text("See when it’s at work").type(Txt.body.color(Ui.accent)) }.buttonStyle(.plain)
            }
        }
    }

    private func tab(_ path: String, _ label: String) -> some View {
        Button { Feel.tick(); Task { await show(path) } } label: {
            Text(verbatim: label).type(Txt.mono.size(12).color(open == path ? Ui.background : Ui.ink))
                .padding(.horizontal, 10).frame(height: 30)
                .background(open == path ? Ui.ink : Ui.muted, in: Shapes.control)
        }
        .buttonStyle(RoundPress())
        .accessibilityAddTraits(open == path ? .isSelected : [])
    }

    private func list() async {
        guard let j = try? await Beetle.api.get("\(SiliconSave.path(handle))/files") else { return }
        files = j["items"].array.compactMap { $0.string ?? $0.so("path") }.filter { !$0.hasSuffix(".silicon") }
    }

    private func show(_ path: String) async {
        open = path
        text = nil
        reading = true
        let at = path.isEmpty ? "\(SiliconSave.path(handle))/file" : "\(SiliconSave.path(handle))/files/\(path.split(separator: "/").map { String($0).enc }.joined(separator: "/"))"
        let got: String
        do { got = (try await Beetle.api.get(at)).so("text").flatMap { $0.isEmpty ? nil : $0 } ?? "(empty)" } catch { got = error.saying }
        guard open == path else { return }
        text = got
        reading = false
    }
}

/// Small pills that wrap onto as many lines as they need.
struct FlowChips: View {
    var items: [String]

    var body: some View {
        Flow(spacing: 6) {
            ForEach(Array(items.enumerated()), id: \.offset) { _, s in
                Text(verbatim: s).type(Txt.small.color(Ui.ink)).lineLimit(1)
                    .padding(.horizontal, 8).frame(height: 24)
                    .background(Ui.muted, in: Shapes.control)
            }
        }
    }
}

/// Lays its children out in rows, left to right, starting a new row when one is full.
struct Flow: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let wide = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, most: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(ProposedViewSize(width: wide, height: nil))
            if x > 0, x + s.width > wide { x = 0; y += row + spacing; row = 0 }
            x += s.width + spacing
            row = max(row, s.height)
            most = max(most, x - spacing)
        }
        return CGSize(width: most, height: y + row)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, row: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
            if x > bounds.minX, x + s.width > bounds.maxX { x = bounds.minX; y += row + spacing; row = 0 }
            v.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(width: min(s.width, bounds.width), height: s.height))
            x += s.width + spacing
            row = max(row, s.height)
        }
    }
}

// ---------- taking it away ----------

/// "Remove this silicon": its id typed to confirm, as on the web.
struct SiliconRemoveSheet: View {
    var spec: SiliconSpec
    var done: (Bool) -> Void
    @State private var typed = ""
    @State private var also = false
    @State private var busy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("Remove \(spec.name)?").type(Txt.title)
            Text("It’s stopped and taken out of your Home. Its conversations in Beetle go with it.").type(Txt.small).padding(.top, 6)
            if Beetle.repo.me?.host.dev != true {
                Toggle(isOn: $also) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Also delete the account \(spec.id)").type(Txt.body)
                        Text("Gone for good. Leave this off to bring it back later.").type(Txt.small)
                    }
                }
                .tint(Ui.danger).padding(.top, 14)
            }
            Text("Type \(spec.id) to confirm").type(Txt.small).padding(.top, 14).padding(.bottom, 6)
            Field($typed, spec.id).textInputAutocapitalization(.never).autocorrectionDisabled()
            HStack(spacing: 10) {
                Btn("Cancel", look: .secondary, stretch: true) { done(false) }
                Btn("Remove", look: .danger, busy: busy, stretch: true) { remove() }
                    .disabled(typed.trimmingCharacters(in: .whitespaces) != spec.id)
                    .opacity(typed.trimmingCharacters(in: .whitespaces) == spec.id ? 1 : 0.5)
            }
            .padding(.top, 18)
        }
        .padding(.horizontal, 20).padding(.bottom, 8)
    }

    private func remove() {
        guard !busy else { return }
        busy = true
        Task {
            do {
                try await Beetle.api.request("DELETE", SiliconSave.path(spec.handle), .of(["confirm": spec.id, "deleteAccount": also]), slow: true)
                Feel.success()
                done(true)
                Beetle.repo.dropped(silicon: spec.handle)
                Toast.show("\(spec.name) was removed.")
            } catch {
                busy = false
                Feel.warn()
                Toast.show(error.saying)
            }
        }
    }
}
