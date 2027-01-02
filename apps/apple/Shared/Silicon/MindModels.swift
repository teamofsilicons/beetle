import SwiftUI

// What a mind thinks with: a kind of work the Home decides, or one model of one account, and how hard
// it thinks. The same rows are in a silicon's settings and in the advanced half of making one.

struct ModelOption: Hashable { var value: String; var label: String }
struct ModelGroup { var title: String?; var options: [ModelOption] }

/// The models of the Home (GET /api/home/models), as a menu shows them.
struct HomeModels {
    var j: JSON
    /// Each account's own name on the Home page.
    var names: [String: String]

    @MainActor init(_ j: JSON) {
        self.j = j
        var n: [String: String] = [:]
        for p in Beetle.repo.home?.providers ?? [] { for a in p.accounts where !a.name.isBlank { n[a.id] = a.name } }
        names = n
    }

    var kinds: [JSON] { j["categories"].array }
    func kind(_ id: String?) -> JSON? { id.flatMap { id in kinds.first { $0.s("id") == id } } }
    func model(_ address: String) -> JSON? { j["models"].array.first { $0.s("address") == address } }
    /// Where a kind of work runs: the first place that has not run out, else the first.
    static func firstUp(_ order: [JSON]) -> JSON? { order.first { $0.b("healthy") } ?? order.first }

    @MainActor func groups(value: String, base: String?) -> [ModelGroup] {
        var out: [ModelGroup] = []
        let picks = kinds.map { c -> ModelOption in
            let id = c.s("id")
            return ModelOption(value: id, label: [(SiliconWords.kinds[id] ?? c.so("label") ?? id) + (id == base ? " (default)" : ""), Self.firstUp(c["order"].array)?.s("label") ?? ""].filter { !$0.isEmpty }.joined(separator: " · "))
        }
        if !picks.isEmpty { out.append(ModelGroup(title: "Let your Home pick", options: picks)) }
        var keys: [String] = []
        var by: [String: ModelGroup] = [:]
        for m in j["models"].array {
            let maker = m.s("provider"), key = m.so("account") ?? maker
            if by[key] == nil {
                keys.append(key)
                // The account's name; with none, the provider's own ("Claude"), never its bare id.
                by[key] = ModelGroup(title: m.so("account").flatMap { names[$0] } ?? m.so("accountLabel") ?? Beetle.repo.home?.providers.first { $0.id == maker }?.name ?? maker.prefix(1).uppercased() + maker.dropFirst(), options: [])
            }
            by[key]?.options.append(ModelOption(value: m.s("address"), label: m.so("label") ?? m.s("name")))
        }
        out += keys.compactMap { by[$0] }
        if !value.isEmpty, !out.contains(where: { $0.options.contains { $0.value == value } }) {
            out.append(ModelGroup(title: nil, options: [ModelOption(value: value, label: "\(value) (no longer in your Home)")]))
        }
        return out
    }
}

struct MindModelRow: View {
    var name: String
    var value: String
    var groups: [ModelGroup]
    var options: MindOptions
    /// The picked model's own record; nil for a kind of work.
    var model: JSON?
    /// What the Home sets for this kind of work.
    var inherited: MindOptions?
    var line: String?
    var busy = false
    /// Something other than its default is picked: it can go back.
    var changed = false
    var divider = true
    var onModel: (String) -> Void
    var onOptions: (MindOptions) -> Void
    var onReset: () -> Void
    @State private var tuning = false

    private var words: (String, String) { SiliconWords.mind(name) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Beside its words where there is room for it, under them on a phone.
            if Fit.pointer {
                HStack(alignment: .top, spacing: 16) {
                    VStack(alignment: .leading, spacing: 0) { said }.frame(maxWidth: .infinity, alignment: .leading)
                    VStack(alignment: .leading, spacing: 0) { pick; more }.frame(width: 320)
                }
            } else { said; pick.padding(.top, 10); more }
            if tuning { tune.transition(.opacity) }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        if divider { Ui.borderSubtle.frame(height: 1).padding(.leading, 14) }
    }

    @ViewBuilder private var said: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(words.0).type(Txt.label)
            if !Fit.pointer { Spacer(minLength: 0) }
            if changed { Button("Reset", action: onReset).buttonStyle(.plain).font(Txt.small.font).foregroundStyle(Ui.accent).accessibilityLabel("Reset the model for \(words.0)") }
        }
        Text(words.1).type(Txt.small).fixedSize(horizontal: false, vertical: true).padding(.top, 1)
    }

    @ViewBuilder private var pick: some View {
        let current = groups.flatMap(\.options).first { $0.value == value }?.label ?? (value.isEmpty ? "Its default" : SiliconWords.kinds[value] ?? value)
        Menu {
            ForEach(Array(groups.enumerated()), id: \.offset) { i, g in
                // A Mac's menu keeps each account's models in a menu of their own.
                if Fit.pointer, i > 0, let title = g.title { Menu(title) { choices(g) } } else { Section(g.title ?? "") { choices(g) } }
            }
        } label: { PickLabel(text: current, busy: busy) }
            .plainMenu()
            .accessibilityLabel("Model for \(words.0)").accessibilityValue(current)
    }

    private func choices(_ g: ModelGroup) -> some View {
        ForEach(g.options, id: \.self) { o in
            Button { if o.value != value { Feel.tick(); onModel(o.value) } } label: { if o.value == value { Label(o.label, systemImage: "checkmark") } else { Text(verbatim: o.label) } }
        }
    }

    @ViewBuilder private var more: some View {
        if let line { Text(verbatim: line).type(Txt.tiny).padding(.top, 6) }
        // For the few who want them; what is set shows without opening it.
        Button { withAnimation(.snappy(duration: 0.22)) { tuning.toggle() } } label: {
            HStack(spacing: 6) {
                Text("Thinking and speed").type(Txt.small.color(Ui.secondary))
                if let s = options.said { Badge(s, tone: Ui.blue) }
                PhIcon(Ph.caretDown, size: 12, tint: Ui.textMuted).rotationEffect(.degrees(tuning ? 180 : 0))
                Spacer(minLength: 0)
            }
            .frame(minHeight: Fit.pointer ? 28 : 36).contentShape(Rectangle())
        }
        .buttonStyle(.plain).padding(.top, 2).accessibilityHint(tuning ? "Hides them" : "Shows them")
    }

    private var tune: some View {
        OptionPicks(options: options, levels: MindOptions.offered(model), fast: model?["supportsFastMode"].boolOrNil != false, inherited: inherited, change: onOptions)
    }
}

/// How hard it thinks and how quick it is. `inherited`: what the Home has when nothing is said here.
struct OptionPicks: View {
    var options: MindOptions
    /// The levels it can be asked for; none when it does not think.
    var levels: [(String, String)]
    var fast = true
    var inherited: MindOptions?
    var change: (MindOptions) -> Void

    var body: some View {
        let home = usual(inherited?.effort.map(MindOptions.level)), speed = usual(inherited?.fast.map { $0 ? "On" : "Off" })
        HStack(spacing: 10) {
            column("Thinking level") {
                Menu {
                    choice(home, options.effort == nil) { $0.effort = nil }
                    ForEach(levels, id: \.0) { id, label in choice(label, id == options.effort) { $0.effort = id } }
                } label: { PickLabel(text: options.effort.map(MindOptions.level) ?? (levels.isEmpty ? "Unavailable" : home), muted: options.effort == nil) }
                    .plainMenu().disabled(levels.isEmpty && options.effort == nil)
            }
            column("Fast mode") {
                Menu {
                    choice(speed, options.fast == nil) { $0.fast = nil }
                    if fast { choice("On", options.fast == true) { $0.fast = true }; choice("Off", options.fast == false) { $0.fast = false } }
                } label: { PickLabel(text: options.fast.map { $0 ? "On" : "Off" } ?? (fast ? speed : "Unavailable"), muted: options.fast == nil) }
                    .plainMenu().disabled(!fast && options.fast == nil)
            }
        }
    }

    private func usual(_ v: String?) -> String { inherited == nil ? "Default" : ["Home", v].compactMap { $0 }.joined(separator: " · ") }
    private func choice(_ label: String, _ on: Bool, _ set: @escaping (inout MindOptions) -> Void) -> some View {
        Button { var o = options; set(&o); if o != options { change(o) } } label: { if on { Label(label, systemImage: "checkmark") } else { Text(label) } }
    }
    private func column<V: View>(_ name: String, @ViewBuilder _ v: () -> V) -> some View {
        VStack(alignment: .leading, spacing: 4) { Text(name).type(Txt.tiny); v() }.frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// What a menu shows before it is opened: a muted squircle with its value.
struct PickLabel: View {
    var text: String
    var detail: String?
    var muted = false
    var busy = false
    var body: some View {
        HStack(spacing: 8) {
            Text(verbatim: text).type(Txt.body.color(muted && Fit.pointer ? Ui.textMuted : Ui.ink)).lineLimit(1).truncationMode(.middle).minimumScaleFactor(Fit.pointer ? 0.9 : 1)
            if let detail, !detail.isBlank { Text(verbatim: detail).type(Txt.small).lineLimit(1) }
            Spacer(minLength: 4)
            if busy { Dots(dot: Fit.dot) } else { PhIcon(Ph.caretUpDown, size: 14, tint: Ui.textMuted) }
        }
        .padding(.horizontal, Fit.pad - 2).frame(minHeight: Fit.press).background(Ui.muted, in: Shapes.control).contentShape(Shapes.control)
    }
}

// ---------- whom a change is for ----------

/// A model, a thinking level or a speed someone picked for one silicon.
struct ModelAsk: Identifiable {
    var id = UUID()
    var mind: String
    /// The Home's list this mind goes by.
    var kind: String
    /// The model picked by name; nil when only its thinking or speed changed.
    var model: JSON?
    var options: MindOptions
    var what: String { [model.map { $0.so("label") ?? $0.s("name") }, options.said].compactMap { $0 }.joined(separator: " · ") }
}

/// A change in one silicon's settings reaches that silicon alone, which people don't expect: so it asks
/// whether it is for this one, or for every silicon that lets the Home pick, and shows who those are.
struct ModelScopeSheet: View {
    private let api = Beetle.api
    var spec: SiliconSpec
    var ask: ModelAsk
    /// "one", "all" (the Home is changed already), or nil when it was closed.
    var done: (String?) -> Void
    @State private var all = false
    @State private var kind: JSON?
    @State private var follow: [Who] = []
    @State private var own: [Who] = []
    @State private var problem: String?
    @State private var busy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(ask.model == nil ? "Change this for…" : "Use \(ask.model?.so("label") ?? ask.model?.s("name") ?? "it") for…").type(Txt.title).padding(.bottom, 12)
            Card {
                choice(!all, "Only \(spec.name)", spec.stage == "deployed" ? "The others stay as they are. It changes when it restarts." : "The others stay as they are.") { all = false } more: { EmptyView() }
                Ui.borderSubtle.frame(height: 1).padding(.leading, 14)
                choice(all, "Every silicon in your Home", nil) { if kind != nil { all = true } } more: {
                    if let kind {
                        Text("Changes your Home’s “\(SiliconWords.kinds[kind.s("id")] ?? kind.so("label") ?? "")” list, which \(follow.count == 1 ? "only this one follows now" : "these follow"). New silicons will too.").type(Txt.small)
                        faces(follow)
                        if !own.isEmpty { Text(own.count == 1 ? "Keeps its own choice:" : "Keep their own choice:").type(Txt.small); faces(own) }
                    } else if let problem { Text(verbatim: problem).type(Txt.small.color(Ui.danger)) } else { Dots(dot: 5) }
                }
            }
            HStack(spacing: 10) {
                Btn("Cancel", look: .secondary, stretch: true) { done(nil) }
                Btn("Change", look: .primary, busy: busy, stretch: true) { change() }
            }
            .padding(.top, 16)
        }
        .padding(.horizontal, 20).padding(.bottom, 8)
        .interactiveDismissDisabled(busy)
        .task { await load() }
    }

    private func choice<V: View>(_ on: Bool, _ title: String, _ text: String?, _ pick: @escaping () -> Void, @ViewBuilder more: () -> V) -> some View {
        Button { Feel.tick(); pick() } label: {
            HStack(alignment: .top, spacing: 12) {
                PhIcon(on ? Ph.radioButton : Ph.circle, size: 22, tint: on ? Ui.accent : Ui.borderStrong, fill: on)
                VStack(alignment: .leading, spacing: 6) {
                    Text(verbatim: title).type(Txt.label)
                    if let text { Text(verbatim: text).type(Txt.small) }
                    more()
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(14).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
    }

    private func faces(_ list: [Who]) -> some View {
        Flow(spacing: 8) { ForEach(list) { w in HStack(spacing: 5) { Avatar(w, size: 20); Text(verbatim: w.label).type(Txt.small.color(Ui.ink)).lineLimit(1) } } }
    }

    private func load() async {
        do {
            async let a = api.get("/api/home/followers")
            async let b = api.get("/api/home/routing")
            let (f, r) = try await (a, b)
            guard let k = r["categories"].array.first(where: { $0.s("id") == ask.kind }) else { problem = "Your Home has no list for this kind of work."; return }
            for s in f["silicons"].array {
                let here = s.s("handle") == spec.handle, minds = s["minds"].array.filter { $0.s("kind") == ask.kind }
                guard here || !minds.isEmpty else { continue }
                let w = Who(id: s.s("id"), name: s.s("displayName"), pfp: s.so("pfp"), kind: "silicon", seed: s.so("seed"))
                if here || minds.contains(where: { $0.b("follows") }) { follow.append(w) } else { own.append(w) }
            }
            withAnimation(.snappy(duration: 0.2)) { kind = k }
        } catch { problem = error.saying }
    }

    private func change() {
        guard all, let kind else { done("one"); return }
        busy = true
        Task {
            defer { busy = false }
            do {
                // It goes first in the Home's list and the rest stay behind it, for when it runs out.
                var models = kind.strings("models")
                if let a = ask.model?.s("address") { models = [a] + models.filter { $0 != a } }
                let options = kind["options"].merging(ask.options.json)
                func put(_ revision: String, _ m: [String], _ o: JSON) async throws -> JSON {
                    try await api.put("/api/home/routing", .of(["lists": JSON.object([kind.s("id"): .of(["revision": revision, "models": JSON.array(m.map(JSON.string)), "options": o])])]))
                }
                let saved = try await put(kind.s("revision"), models, options)["categories"].array.first { $0.s("id") == kind.s("id") }
                Feel.success()
                Toast.show("Your Home now uses \(ask.what.nilIfBlank ?? "this") for “\(SiliconWords.kinds[kind.s("id")] ?? kind.s("label"))” work, from each silicon’s next message.", label: "Undo") {
                    Task { @MainActor in
                        do { _ = try await put(saved?.s("revision") ?? "", kind.strings("models"), kind["options"]); Toast.show("Your Home is as it was.") } catch { Toast.show(error.saying) }
                    }
                }
                done("all")
            } catch { Feel.warn(); Toast.show(error.saying) }
        }
    }
}
