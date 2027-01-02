import SwiftUI

// Home's lists: which models each kind of work uses (web/home-board.js). A lane is a kind of work, and the
// model on top of it is tried first. Each change is shown at once, saved as it is made and can be undone;
// Reset, and the switch to Omni's newest lists, say now against after. The Mac draws the lanes as a board
// (Sources/Home/HomeBoard.swift), a phone as a list of them (Features/Home/HomeModelsPage.swift).

struct ModelLane: Hashable, Identifiable {
    var id: String
    var label: String
    var about: String
    var family: Bool
    var models: [String]
    var options: MindOptions
    var custom: Bool
    var resettable: Bool
    var revision: JSON

    init(_ j: JSON) {
        id = j.s("id"); label = j.s("label"); about = j.s("about"); family = j.b("family"); models = j.strings("models")
        options = MindOptions(j["options"]); custom = j.b("custom"); resettable = j.b("resettable"); revision = j["revision"]
    }

    static let icons = ["fast": Ph.lightning, "code": Ph.code, "general": Ph.chatsCircle, "design": Ph.paintBrush, "writing": Ph.penNib, "research": Ph.books, "economy": Ph.coins, "open-weight": Ph.cube]
    var icon: String { Self.icons[id] ?? Ph.stack }
}

struct LaneChange: Hashable, Identifiable {
    var id: String, label: String, yours: Bool, added: Bool
    var now: [String], after: [String], nowOptions: MindOptions, afterOptions: MindOptions
    init(_ j: JSON) {
        id = j.s("id"); label = j.s("label"); yours = j.b("yours"); added = j.b("added")
        now = j["now"].strings("models"); after = j["after"].strings("models")
        nowOptions = MindOptions(j["now"]["options"]); afterOptions = MindOptions(j["after"]["options"])
    }
}

struct LaneReset: Identifiable {
    var to: String
    var changes: [LaneChange]
    var stamp: JSON
    var newer: Bool
    var only: String?
    var id: String { to + (only ?? "") }
}

@MainActor
@Observable
final class HomeLanes {
    private static let each = Each { HomeLanes() }
    static var shared: HomeLanes { each.now }
    @ObservationIgnored private let api = Beetle.api
    @ObservationIgnored private let repo = Beetle.repo
    private(set) var lanes: [ModelLane] = []
    private(set) var models: [HomeModel] = []
    private(set) var newer: Int?
    private(set) var orders: [String: [ModelPlace]] = [:]
    private(set) var problem: String?
    var reset: LaneReset?
    /// A card on its way, and where it would land.
    var dragging: Card?
    var over: Place?
    struct Card: Hashable { var lane: String; var address: String }
    struct Place: Hashable { var lane: String; var at: Int }

    @ObservationIgnored private var line: Task<Void, Never>?
    @ObservationIgnored private var edits: [String: Int] = [:]
    @ObservationIgnored private var revisions: [String: JSON] = [:]
    @ObservationIgnored private var whose: String?
    private static let url = "/api/home/routing"

    func lane(_ id: String) -> ModelLane? { lanes.first { $0.id == id } }
    func model(_ a: String) -> HomeModel? { models.first { $0.address == a } }

    /// What a card says: a model of one account, or a rule like "claude/opus/latest/high" for whichever has it.
    func words(_ a: String) -> (title: String, detail: String, provider: String?) {
        if let m = model(a) { return (m.label, m.providerName == m.accountName ? m.accountName : "\(m.providerName) · \(m.accountName)", m.provider) }
        var parts = a.split(separator: "/").map(String.init)
        var o = MindOptions()
        if let l = parts.last, l == "fast" || l == "off" { o.fast = l == "fast"; parts.removeLast() }
        if parts.count > 3, let l = parts.last, l == "default" || MindOptions.levels.contains(where: { $0.0 == l }) { if l != "default" { o.effort = l }; parts.removeLast() }
        let newest = parts.count > 2 && parts[2] == "latest"
        let title = parts.enumerated().filter { !($0.offset == 2 && $0.element == "latest") && $0.element != "*" }.map { ["gpt", "glm"].contains($0.element) ? $0.element.uppercased() : $0.element.prefix(1).uppercased() + $0.element.dropFirst() }.joined(separator: " ")
        return (title, [newest ? "Newest, on any account" : "On any account", o.words()].filter { !$0.isEmpty }.joined(separator: " · "), ["claude": "claude", "gpt": "codex", "gemini": "agy"][parts.first ?? ""])
    }

    private func took(_ j: JSON) {
        lanes = j.list("categories", ModelLane.init)
        if j["models"].arrayOrNil != nil { models = j.list("models", HomeModel.init) }
        if j["newer"].isObject { newer = j["newer"].i("changes") } else if j.object?["newer"] != nil { newer = nil }
        for l in lanes { revisions[l.id] = l.revision }
    }

    func read() async {
        if whose != repo.me?.account?.id { lanes = []; models = []; whose = repo.me?.account?.id }
        await line?.value
        do { took(try await api.get(Self.url)); problem = nil; readOrders() } catch { if lanes.isEmpty { problem = error.saying } }
    }

    private func readOrders() {
        Task {
            guard let j = try? await api.get("/api/home/models") else { return }
            let kinds = j.list("categories", ModelKind.init)
            // With accounts but no order for any of them, Omni didn't say in time: nothing is claimed then.
            orders = models.isEmpty || kinds.contains { !$0.order.isEmpty } ? Dictionary(kinds.map { ($0.id, $0.order) }, uniquingKeysWith: { a, _ in a }) : [:]
        }
    }

    /// Shown at once and saved in turn, each on what the one before it left.
    func save(_ change: [String: (models: [String]?, options: MindOptions?)], said: String? = nil, undo: Bool = true) {
        let ids = Array(change.keys)
        var before: [String: (models: [String]?, options: MindOptions?)] = [:], mine: [String: Int] = [:]
        withAnimation(.snappy(duration: 0.25)) {
            for i in lanes.indices { if let c = change[lanes[i].id] {
                before[lanes[i].id] = (lanes[i].models, lanes[i].options)
                if let m = c.models { lanes[i].models = m }
                if let o = c.options { lanes[i].options = o }
                edits[lanes[i].id, default: 0] += 1
                mine[lanes[i].id] = edits[lanes[i].id]
            } }
        }
        let sent = lanes.filter { ids.contains($0.id) }
        if let said { Toast.show(said, label: "Undo", again: undo ? { [weak self] in self?.save(before, said: "Put back.", undo: false) } : nil) }
        let last = line
        line = Task {
            await last?.value
            do {
                let lists = JSON.object(Dictionary(uniqueKeysWithValues: sent.map { l in (l.id, JSON.of(["models": JSON.array(l.models.map { .string($0) }), "options": l.options.json, "revision": revisions[l.id], "automatic": l.family && l.models.isEmpty])) }))
                let got = try await api.put(Self.url, .of(["lists": lists])).list("categories", ModelLane.init)
                for l in got {
                    revisions[l.id] = l.revision
                    if edits[l.id] == mine[l.id], let i = lanes.firstIndex(where: { $0.id == l.id }) { lanes[i] = l }
                }
                readOrders()
            } catch {
                Toast.show(error.saying)
                if let j = try? await api.get(Self.url) { took(j) }
            }
        }
    }

    /// `at` counts the places of the list without the card.
    func move(_ c: Card, to: String, at: Int, copy: Bool = false) {
        guard let a = lane(c.lane), let b = lane(to), let i = a.models.firstIndex(of: c.address) else { return }
        let title = words(c.address).title
        if c.lane == to {
            var list = a.models
            list.remove(at: i)
            list.insert(c.address, at: min(at, list.count))
            if list != a.models { save([to: (list, nil)]) }
            return
        }
        guard !b.models.contains(c.address) else { Toast.show("\(b.label) already has \(title)."); return }
        var list = b.models
        list.insert(c.address, at: min(at, list.count))
        // A kind of work with no model at all can't be done, so its last one stays there too.
        let last = !copy && a.models.count == 1 && !a.family
        var change: [String: (models: [String]?, options: MindOptions?)] = [to: (list, nil)]
        if !copy && !last { change[c.lane] = (a.models.filter { $0 != c.address }, nil) }
        save(change, said: last ? "\(title) is in \(b.label) too. \(a.label) needs at least one model, so it stayed there." : copy ? "\(title) is in \(b.label) too." : "\(title) moved from \(a.label) to \(b.label).")
    }

    func remove(_ c: Card) {
        guard let l = lane(c.lane) else { return }
        guard l.models.count > 1 || l.family else { Toast.show("\(l.label) needs at least one model. Add another first."); return }
        save([l.id: (l.models.filter { $0 != c.address }, nil)], said: "\(words(c.address).title) was taken out of \(l.label).")
    }

    func preview(_ to: String, only: String? = nil) {
        Task {
            await line?.value
            do {
                let j = try await api.post(Self.url + "/reset/preview", .of(["to": to]))
                let changes = j.list("changes", LaneChange.init).filter { only == nil || $0.id == only }
                if changes.isEmpty { Toast.show(to == "latest" ? "You already have the latest lists." : "Nothing to reset. Every list is Omni’s own."); if to == "latest" { await read() }; return }
                reset = LaneReset(to: to, changes: changes, stamp: j["stamp"], newer: j.b("newer"), only: only)
            } catch { Toast.show((error as? ApiError)?.status == 404 ? "This Beetle can’t reset lists yet." : error.saying) }
        }
    }

    func apply(_ r: LaneReset, _ ids: Set<String>) async {
        do {
            took(try await api.post(Self.url + "/reset", .of(["to": r.to, "only": JSON.array(ids.map { .string($0) }), "stamp": r.stamp])))
            reset = nil
            var back: [String: (models: [String]?, options: MindOptions?)] = [:]
            for c in r.changes where ids.contains(c.id) && lane(c.id) != nil && (!c.now.isEmpty || lane(c.id)!.family) { back[c.id] = (c.now, c.nowOptions) }
            Toast.show(r.to == "latest" ? "You have the latest lists." : ids.count == 1 ? "The list is back to the default." : "\(ids.count) lists are back to the default.", label: "Undo",
                       again: back.isEmpty ? nil : { [weak self] in self?.save(back, said: "Put back.", undo: false) })
            readOrders()
        } catch { reset = nil; Toast.show(error.saying); if (error as? ApiError)?.code == "routing_changed" { await read() } }
    }
}
