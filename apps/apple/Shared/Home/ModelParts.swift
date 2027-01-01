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

/// Where a kind of work would run: one step of a Home's list.
struct ModelPlace: Hashable {
    var address: String, account: String, accountName: String, label: String
    var healthy: Bool
    var options: MindOptions
    init(_ j: JSON) {
        address = j.s("address"); account = j.s("account"); accountName = j.s("accountName"); label = j.so("label")?.nilIfBlank ?? j.s("address")
        healthy = j.b("healthy"); options = MindOptions(effort: j.so("effort"), fast: j["fast"].boolOrNil)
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
    var options: MindOptions
    init(_ j: JSON) { id = j.s("id"); label = j.s("label"); order = j.list("order", ModelPlace.init); options = MindOptions(j["options"]) }

    var name: String { SiliconWords.kinds[id] ?? (label.isBlank ? id : label) }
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

extension MindOptions {
    /// "High thinking · Fast mode", or "" when nothing is said; with a model, what it makes of them.
    func words(_ m: HomeModel? = nil) -> String {
        var out: [String] = []
        if let effort, m?.thinks != false {
            let e = m?.effectiveEfforts[effort] ?? effort
            out.append(e == "none" ? "No thinking" : "\(Self.level(e)) thinking")
        }
        if fast == true { out.append(m?.canFast == false ? "Fast unavailable" : "Fast mode") }
        return out.joined(separator: " · ")
    }

    /// The levels every one of `models` can be asked for.
    static func offered(_ models: [HomeModel?]) -> [(String, String)] {
        if models.count == 1, let m = models[0], !m.thinks { return [] }
        let special = ["minimal", "ultra", "persistent"]
        return levels.filter { k, _ in
            if models.count == 1, let e = models[0]?.efforts { return e.contains(k) }
            return !special.contains(k) || !models.isEmpty && models.allSatisfy { $0?.efforts?.contains(k) == true }
        }
    }
}
