import SwiftUI

// Models as Beetle's web says them (web/model-options.js): what a kind of work is called, how hard a
// model thinks, and the menu a model is picked from.

/// One model of one account of the carbon's Home.
struct HomeModel: Hashable, Identifiable {
    var address = ""
    var name = ""
    var label = ""
    var account = ""
    var accountName = ""
    var provider = ""
    var providerName = ""
    var efforts: [String]?
    var effectiveEfforts: [String: String] = [:]
    var thinks = true
    var canFast = true
    var id: String { address }

    init(_ j: JSON) {
        address = j.s("address"); name = j.s("name"); label = j.so("label")?.nilIfBlank ?? j.s("name"); account = j.s("account")
        provider = j.s("provider"); providerName = j.so("providerName")?.nilIfBlank ?? j.s("provider")
        accountName = j.so("accountLabel")?.nilIfBlank ?? j.so("name")?.nilIfBlank ?? j.s("account")
        efforts = j["efforts"].arrayOrNil?.compactMap(\.string)
        effectiveEfforts = j["effectiveEfforts"].object?.compactMapValues(\.string) ?? [:]
        thinks = j["supportsThinking"].boolOrNil != false; canFast = j["supportsFastMode"].boolOrNil != false
    }
}

/// How hard it thinks and whether it is quick; nothing said means as the model or the Home has it.
struct ModelOptions: Hashable {
    var effort: String?
    var fast: Bool?
    init(effort: String? = nil, fast: Bool? = nil) { self.effort = effort; self.fast = fast }
    init(_ j: JSON) { effort = j.so("effort"); fast = j["fastMode"].boolOrNil }
    var json: JSON { JSON.of(["effort": effort, "fastMode": fast]) }
    var isEmpty: Bool { effort == nil && fast == nil }

    static let levels: [(String, String)] = [("none", "None"), ("minimal", "Minimal"), ("low", "Low"), ("medium", "Medium"), ("high", "High"), ("xhigh", "Extra high"), ("max", "Max"), ("ultra", "Ultra"), ("persistent", "Persistent")]
    static func level(_ e: String) -> String { levels.first { $0.0 == e }?.1 ?? e }

    /// "High thinking · Fast mode", or "" when nothing is said.
    func words(_ m: HomeModel? = nil) -> String {
        var out: [String] = []
        if let effort, m?.thinks != false {
            let e = m?.effectiveEfforts[effort] ?? effort
            out.append(e == "none" ? "No thinking" : "\(Self.level(e)) thinking")
        }
        if fast == true { out.append(m?.canFast == false ? "Fast unavailable" : "Fast mode") }
        return out.joined(separator: " · ")
    }
}

/// Where a kind of work would run: one step of a Home's list.
struct ModelPlace: Hashable {
    var address: String, account: String, accountName: String, label: String
    var healthy: Bool
    var options: ModelOptions
    init(_ j: JSON) {
        address = j.s("address"); account = j.s("account"); accountName = j.s("accountName"); label = j.so("label")?.nilIfBlank ?? j.s("address")
        healthy = j.b("healthy"); options = ModelOptions(effort: j.so("effort"), fast: j["fast"].boolOrNil)
    }
    var words: String { [label, accountName, options.words()].filter { !$0.isBlank }.joined(separator: " · ") }
}

extension Array where Element == ModelPlace {
    /// The first that has not run out, else the first.
    var firstUp: ModelPlace? { first(where: \.healthy) ?? first }
}

/// A kind of work the Home picks models for (`GET /api/home/models`).
struct ModelKind: Hashable, Identifiable {
    var id: String, label: String
    var order: [ModelPlace]
    var options: ModelOptions
    init(_ j: JSON) { id = j.s("id"); label = j.s("label"); order = j.list("order", ModelPlace.init); options = ModelOptions(j["options"]) }

    static let names = ["fast": "Fast", "code": "Good at code", "research": "Careful and thorough", "design": "Good at design", "economy": "Cheapest that does the job", "open-weight": "Open models only",
                        "general": "General", "writing": "Writing", "gpt": "GPT", "gemini": "Gemini", "claude": "Claude"]
    var name: String { Self.names[id] ?? (label.isBlank ? id : label) }
}

struct ModelCatalog: Hashable {
    var kinds: [ModelKind]
    var models: [HomeModel]
    init(_ j: JSON) { kinds = j.list("categories", ModelKind.init); models = j.list("models", HomeModel.init) }
    func model(_ address: String) -> HomeModel? { models.first { $0.address == address } }
    func kind(_ id: String) -> ModelKind? { kinds.first { $0.id == id } }
    func name(_ value: String) -> String { kind(value)?.name ?? model(value)?.label ?? value }
}

/// A provider's own mark, so people find the account they pay for at a glance.
struct ProviderMark: View {
    var id: String
    var size: CGFloat = 18
    static let logos = ["claude": "Logo-claude", "codex": "Logo-openai", "agy": "Logo-antigravity", "gemini": "Logo-gemini", "opencode": "Logo-opencode", "pi": "Logo-pi"]
    var body: some View {
        Group {
            if let logo = Self.logos[id] { Image(logo).resizable().scaledToFit().foregroundStyle(Ui.ink) } else { PhIcon(Ph.plugs, size: size, tint: Ui.secondary) }
        }
        .frame(width: size, height: size).accessibilityHidden(true)
    }
}

/// What a menu shows before it is opened: a muted squircle with its value.
struct PickLabel: View {
    var text: String
    var detail: String?
    var muted = false
    var body: some View {
        HStack(spacing: 6) {
            Text(verbatim: text).type(Txt.body.color(muted ? Ui.textMuted : Ui.ink)).lineLimit(1)
            if let detail, !detail.isBlank { Text(verbatim: detail).type(Txt.small).lineLimit(1) }
            Spacer(minLength: 4)
            PhIcon(Ph.caretUpDown, size: 13, tint: Ui.textMuted)
        }
        .padding(.leading, 11).padding(.trailing, 8).frame(minHeight: 32)
        .background(Ui.muted, in: Squircle(9)).contentShape(Rectangle())
    }
}

extension View {
    /// A menu whose label is Beetle's own.
    func plainMenu() -> some View { menuStyle(.button).buttonStyle(PlainPress()).menuIndicator(.hidden) }
}

/// What a mind thinks with: a kind of work, which the Home decides, or one model of one account.
struct ModelPick: View {
    var label: String
    var value: String
    var base: String
    var from: ModelCatalog
    var pick: (String) -> Void

    var body: some View {
        let kind = from.kind(value)
        Menu {
            Section("Let your Home pick") {
                ForEach(from.kinds) { k in
                    Toggle(isOn: chosen(k.id)) { Text(verbatim: [k.name + (k.id == base ? " (default)" : ""), k.order.firstUp?.label].compactMap { $0 }.joined(separator: " · ")) }
                }
            }
            ForEach(groups, id: \.0) { _, name, list in
                Menu { ForEach(list) { m in Toggle(m.label, isOn: chosen(m.address)) } } label: { Text(verbatim: name) }
            }
        } label: {
            PickLabel(text: kind?.name ?? from.model(value)?.label ?? (value.isEmpty ? "Its default" : value),
                      detail: kind?.order.firstUp?.label ?? from.model(value)?.accountName ?? (value.isEmpty ? nil : "no longer in your Home"))
        }
        .plainMenu()
        .accessibilityLabel("Model for \(label)")
    }

    private func chosen(_ id: String) -> Binding<Bool> { Binding(get: { value == id }, set: { _ in if value != id { pick(id) } }) }
    private var groups: [(String, String, [HomeModel])] {
        var order: [String] = [], by: [String: [HomeModel]] = [:]
        for m in from.models { if by[m.account] == nil { order.append(m.account) }; by[m.account, default: []].append(m) }
        return order.map { a in (a, by[a]!.first.map { $0.providerName == $0.accountName ? $0.accountName : "\($0.providerName) · \($0.accountName)" } ?? a, by[a]!) }
    }
}

/// How hard it thinks and how quick it is. `inherited`: what it is when nothing is said here.
struct OptionPicks: View {
    var options: ModelOptions
    var model: HomeModel?
    /// For a list of several: every model in it.
    var pins: [HomeModel?] = []
    var inherited: ModelOptions?
    var change: (ModelOptions) -> Void

    var body: some View {
        HStack(spacing: 12) {
            column("Thinking") {
                Menu {
                    Toggle(auto(inherited?.effort.map(ModelOptions.level)), isOn: pick(options.effort == nil) { set { $0.effort = nil } })
                    ForEach(levels, id: \.0) { k, name in Toggle(name, isOn: pick(options.effort == k) { set { $0.effort = k } }) }
                } label: { PickLabel(text: options.effort.map(ModelOptions.level) ?? auto(inherited?.effort.map(ModelOptions.level)), muted: options.effort == nil) }
                    .plainMenu().disabled(levels.isEmpty)
            }
            column("Fast mode") {
                Menu {
                    Toggle(auto(inherited?.fast.map { $0 ? "On" : "Off" }), isOn: pick(options.fast == nil) { set { $0.fast = nil } })
                    Toggle("On", isOn: pick(options.fast == true) { set { $0.fast = true } })
                    Toggle("Off", isOn: pick(options.fast == false) { set { $0.fast = false } })
                } label: { PickLabel(text: options.fast.map { $0 ? "On" : "Off" } ?? auto(inherited?.fast.map { $0 ? "On" : "Off" }), muted: options.fast == nil) }
                    .plainMenu().disabled(model?.canFast == false)
            }
        }
    }

    private var levels: [(String, String)] {
        guard model?.thinks != false else { return [] }
        let special = ["minimal", "ultra", "persistent"]
        return ModelOptions.levels.filter { k, _ in
            if let e = model?.efforts { return e.contains(k) }
            return !special.contains(k) || (!pins.isEmpty && pins.allSatisfy { $0?.efforts?.contains(k) == true })
        }
    }

    private func auto(_ v: String?) -> String { inherited == nil ? "Default" : ["Home", v].compactMap { $0 }.joined(separator: " · ") }
    private func pick(_ on: Bool, _ go: @escaping () -> Void) -> Binding<Bool> { Binding(get: { on }, set: { _ in go() }) }
    private func set(_ f: (inout ModelOptions) -> Void) { var o = options; f(&o); if o != options { change(o) } }
    private func column<V: View>(_ name: String, @ViewBuilder _ v: () -> V) -> some View {
        VStack(alignment: .leading, spacing: 4) { Text(name).type(Txt.tiny); v() }.frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// What each mind of a Classic silicon does, for people who have never heard the word "isi".
enum MindWords {
    static let known: [String: (String, String)] = [
        "intuit": ("Talks with you", "Reads every message and answers. Quick by default."),
        "advisor": ("Thinks things through", "Called in for hard questions and plans. Careful by default."),
        "worker": ("Does the work", "Runs tasks from start to end: files, code, the web."),
        "main": ("Its one mind", "Talks with you and does the work."),
    ]
    static func of(_ name: String) -> (title: String, about: String) { known[name].map { ($0.0, $0.1) } ?? (name, "One of this silicon’s minds.") }
}
