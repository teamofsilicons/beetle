import SwiftUI
import UniformTypeIdentifiers

// Home's Models: which models each kind of work uses, as a board (web/home-board.js). A column is a
// kind of work, a card is a model, and the one on top is tried first. Cards are dragged within a
// column and between them, or moved from their menu or with the arrow keys; each change is saved as
// it is made and can be undone. Reset, and the switch to Omni's newest lists, show now against after.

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
    static let shared = HomeLanes()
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
        if whose != Beetle.repo.me?.account?.id { lanes = []; models = []; whose = Beetle.repo.me?.account?.id }
        await line?.value
        do { took(try await Beetle.api.get(Self.url)); problem = nil; readOrders() } catch { if lanes.isEmpty { problem = error.saying } }
    }

    private func readOrders() {
        Task {
            guard let j = try? await Beetle.api.get("/api/home/models") else { return }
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
                let got = try await Beetle.api.put(Self.url, .of(["lists": lists])).list("categories", ModelLane.init)
                for l in got {
                    revisions[l.id] = l.revision
                    if edits[l.id] == mine[l.id], let i = lanes.firstIndex(where: { $0.id == l.id }) { lanes[i] = l }
                }
                readOrders()
            } catch {
                Toast.show(error.saying)
                if let j = try? await Beetle.api.get(Self.url) { took(j) }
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
                let j = try await Beetle.api.post(Self.url + "/reset/preview", .of(["to": to]))
                let changes = j.list("changes", LaneChange.init).filter { only == nil || $0.id == only }
                if changes.isEmpty { Toast.show(to == "latest" ? "You already have the latest lists." : "Nothing to reset. Every list is Omni’s own."); if to == "latest" { await read() }; return }
                reset = LaneReset(to: to, changes: changes, stamp: j["stamp"], newer: j.b("newer"), only: only)
            } catch { Toast.show((error as? ApiError)?.status == 404 ? "This Beetle can’t reset lists yet." : error.saying) }
        }
    }

    func apply(_ r: LaneReset, _ ids: Set<String>) async {
        do {
            took(try await Beetle.api.post(Self.url + "/reset", .of(["to": r.to, "only": JSON.array(ids.map { .string($0) }), "stamp": r.stamp])))
            reset = nil
            var back: [String: (models: [String]?, options: MindOptions?)] = [:]
            for c in r.changes where ids.contains(c.id) && lane(c.id) != nil && (!c.now.isEmpty || lane(c.id)!.family) { back[c.id] = (c.now, c.nowOptions) }
            Toast.show(r.to == "latest" ? "You have the latest lists." : ids.count == 1 ? "The list is back to the default." : "\(ids.count) lists are back to the default.", label: "Undo",
                       again: back.isEmpty ? nil : { [weak self] in self?.save(back, said: "Put back.", undo: false) })
            readOrders()
        } catch { reset = nil; Toast.show(error.saying); if (error as? ApiError)?.code == "routing_changed" { await read() } }
    }
}

struct HomeBoardView: View {
    private var m: HomeLanes { HomeLanes.shared }
    @State private var makers = false
    @State private var adding: ModelLane?
    @State private var tuning: ModelLane?

    var body: some View {
        let work = m.lanes.filter { !$0.family }, families = m.lanes.filter(\.family)
        VStack(alignment: .leading, spacing: 14) {
            if m.lanes.isEmpty {
                if let p = m.problem { Empty(Ph.warningCircle, "Your lists can’t be read", p) { Btn("Try again", look: .secondary) { Task { await m.read() } } } } else { Dots().frame(maxWidth: .infinity).padding(60) }
            } else {
                HStack(alignment: .top) {
                    Text("Each kind of work tries its models from the top, and moves on when one runs out. Drag a card to change that. Your silicons follow with their next message.").type(Txt.small).fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 20)
                    Btn("Reset", look: .secondary, icon: Ph.arrowCounterClockwise) { m.preview("defaults") }.disabled(!m.lanes.contains(where: \.custom) && m.newer == nil)
                }
                if let n = m.newer {
                    HStack {
                        Text(n == 1 ? "Omni, which picks the models, has a newer list." : "Omni, which picks the models, has \(n) newer lists.").type(Txt.body.color(Ui.accentStrong))
                        Spacer()
                        Btn("Switch to the latest", look: .accent) { m.preview("latest") }
                    }
                    .padding(12).background(Ui.accentSubtle, in: Shapes.container)
                }
                if m.models.isEmpty { Text("Connect an account to add its models here.").type(Txt.body.color(Ui.amber.ink)).padding(12).frame(maxWidth: .infinity, alignment: .leading).background(Ui.amber.tint, in: Shapes.container) }
                lanes(work)
                if !families.isEmpty {
                    Button { withAnimation(.snappy(duration: 0.25)) { makers.toggle() } } label: {
                        HStack(spacing: 8) { PhIcon(makers ? Ph.caretDown : Ph.caretRight, size: 13, tint: Ui.textMuted); Text("By maker").type(Txt.label); Text("For silicons told to use one company’s models").type(Txt.small) }.padding(.vertical, 6)
                    }
                    .buttonStyle(PlainPress())
                    if makers { lanes(families) }
                }
            }
        }
        .task { await m.read() }
        .sheet(item: $adding) { AddModel(lane: $0) { adding = nil } }
        .sheet(item: $tuning) { l in TuneLane(lane: l) { tuning = nil } }
        .sheet(item: Binding(get: { m.reset }, set: { m.reset = $0 })) { ResetLanes(r: $0) }
    }

    private func lanes(_ list: [ModelLane]) -> some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 230, maximum: 340), spacing: 12, alignment: .top)], alignment: .leading, spacing: 12) {
            ForEach(list) { l in LaneView(lane: l, add: { adding = l }, tune: { tuning = l }) }
        }
    }
}

private struct LaneView: View {
    var lane: ModelLane
    var add: () -> Void
    var tune: () -> Void
    private var m: HomeLanes { HomeLanes.shared }

    var body: some View {
        let has = m.dragging.map { $0.lane != lane.id && lane.models.contains($0.address) } ?? false
        let over = m.over?.lane == lane.id
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 7) {
                PhIcon(lane.icon, size: 16, tint: Ui.secondary)
                Text(verbatim: lane.label).type(Txt.label).lineLimit(1)
                if lane.custom { Badge("Yours", tone: Ui.blue) }
                Spacer(minLength: 0)
                Menu {
                    Button("Thinking and Speed…", action: tune)
                    if lane.custom && lane.resettable { Button("Reset This List…") { m.preview("defaults", only: lane.id) } }
                } label: { PhIcon(Ph.dotsThree, size: 16, tint: Ui.textMuted).frame(width: 24, height: 24).contentShape(Rectangle()).aloneInMenu() }
                    .plainMenu().fixedSize().accessibilityLabel("More for \(lane.label)")
            }
            .help(lane.about)
            if !lane.options.isEmpty { Text(verbatim: lane.options.words()).type(Txt.tiny.color(Ui.accentStrong)) }
            VStack(spacing: 6) {
                ForEach(Array(lane.models.enumerated()), id: \.element) { i, a in
                    if m.over == .init(lane: lane.id, at: i) { slot }
                    ModelCard(lane: lane, address: a, at: i)
                }
                if m.over == .init(lane: lane.id, at: lane.models.count) { slot }
            }
            .animation(.snappy(duration: 0.2), value: m.over)
            if lane.models.isEmpty { Text("Picked for you, from every account.").type(Txt.small).padding(.vertical, 6) }
            Button(action: add) {
                HStack(spacing: 6) { PhIcon(Ph.plus, size: 13, tint: Ui.textMuted); Text("Add a model").type(Txt.small); Spacer() }.padding(.horizontal, 8).frame(height: 28)
            }
            .buttonStyle(RowPress(radius: 8))
            if let o = m.orders[lane.id] {
                Text(verbatim: o.first(where: \.healthy).map { "Now: \([$0.label, $0.accountName].filter { !$0.isBlank }.joined(separator: " · "))" } ?? (o.isEmpty ? "Nothing connected can run this" : "All used up right now")).type(Txt.tiny).lineLimit(1).padding(.horizontal, 4)
            }
        }
        .padding(10)
        .background(over ? Ui.accentSubtle : Ui.canvas, in: Shapes.container)
        .overlay { Shapes.container.strokeBorder(has ? Ui.danger.opacity(0.4) : over ? Ui.accent.opacity(0.5) : Ui.borderSubtle, lineWidth: 1) }
        .onDrop(of: [.plainText], delegate: LaneDrop(lane: lane.id, at: lane.models.count))
        .accessibilityElement(children: .contain).accessibilityLabel(lane.label)
    }

    private var slot: some View { Squircle(9).fill(Ui.accent.opacity(0.16)).frame(height: 40).overlay { Squircle(9).strokeBorder(Ui.accent.opacity(0.45), style: StrokeStyle(lineWidth: 1, dash: [4, 3])) } }
}

private struct ModelCard: View {
    var lane: ModelLane
    var address: String
    var at: Int
    private var m: HomeLanes { HomeLanes.shared }
    @FocusState private var focused: Bool

    var body: some View {
        let w = m.words(address), card = HomeLanes.Card(lane: lane.id, address: address)
        HStack(spacing: 8) {
            Group { if let p = w.provider { ProviderMark(id: p, size: 16) } else { PhIcon(Ph.arrowsSplit, size: 16, tint: Ui.textMuted) } }.frame(width: 18)
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: w.title).type(Txt.small.color(Ui.ink).weight(550)).lineLimit(1)
                Text(verbatim: w.detail).type(Txt.tiny).lineLimit(1)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 9).padding(.vertical, 6)
        .background(Ui.raised, in: Squircle(9))
        .overlay { Squircle(9).strokeBorder(focused ? Ui.accent : Ui.borderSubtle, lineWidth: focused ? 1.5 : 1) }
        .opacity(m.dragging == card ? 0.4 : 1)
        .contentShape(Rectangle())
        .focusable().focused($focused).focusEffectDisabled()
        .onTapGesture { focused = true }
        .onMoveCommand { d in
            // The arrows move it: up and down in its list, sideways to the next one that has not got it.
            switch d {
            case .up: if at > 0 { m.move(card, to: lane.id, at: at - 1) }
            case .down: if at < lane.models.count - 1 { m.move(card, to: lane.id, at: at + 1) }
            case .left, .right:
                let all = m.lanes.filter { $0.family == lane.family }
                guard let i = all.firstIndex(where: { $0.id == lane.id }) else { return }
                let on = d == .right ? Array(all[(i + 1)...]) : all[..<i].reversed()
                if let to = on.first(where: { !$0.models.contains(address) }) { m.move(card, to: to.id, at: min(at, to.models.count)) }
            default: break
            }
        }
        .onDeleteCommand { m.remove(card) }
        .onDrag {
            m.dragging = card
            return NSItemProvider(object: address as NSString)
        }
        .onDrop(of: [.plainText], delegate: LaneDrop(lane: lane.id, at: at))
        .contextMenu { menu(card) }
        .help("Drag to change the order")
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(w.title), \(w.detail), number \(at + 1) for \(lane.label)")
        .accessibilityAction(named: "Use first") { m.move(card, to: lane.id, at: 0) }
        .accessibilityAction(named: "Take out") { m.remove(card) }
    }

    @ViewBuilder private func menu(_ card: HomeLanes.Card) -> some View {
        if at > 0 { Button("Use First") { m.move(card, to: lane.id, at: 0) } }
        if at > 1 { Button("Move Up") { m.move(card, to: lane.id, at: at - 1) } }
        if at < lane.models.count - 1 { Button("Move Down") { m.move(card, to: lane.id, at: at + 1) } }
        let free = m.lanes.filter { $0.id != lane.id && $0.family == lane.family && !$0.models.contains(address) }
        if !free.isEmpty {
            Divider()
            Menu("Move To") { ForEach(free) { x in Button(x.label) { m.move(card, to: x.id, at: x.models.count) } } }
            Menu("Also Use For") { ForEach(free) { x in Button(x.label) { m.move(card, to: x.id, at: x.models.count, copy: true) } } }
        }
        Divider()
        Button("Take Out", role: .destructive) { m.remove(card) }
    }
}

/// Over a card, the one on its way lands before or after it by which half it is over; elsewhere in a column, last.
private struct LaneDrop: DropDelegate {
    var lane: String
    var at: Int

    private func aim(_ info: DropInfo) {
        let m = HomeLanes.shared
        guard let c = m.dragging, let l = m.lane(lane) else { return }
        if c.lane != lane && l.models.contains(c.address) { if m.over != nil { m.over = nil }; return }
        let place = HomeLanes.Place(lane: lane, at: at < l.models.count && info.location.y > 22 ? at + 1 : at)
        if m.over != place { m.over = place }
    }
    func validateDrop(info: DropInfo) -> Bool { HomeLanes.shared.dragging != nil }
    func dropEntered(info: DropInfo) { aim(info) }
    func dropUpdated(info: DropInfo) -> DropProposal? { aim(info); return DropProposal(operation: HomeLanes.shared.over == nil ? .forbidden : .move) }
    func dropExited(info: DropInfo) { let m = HomeLanes.shared; if m.over?.lane == lane { m.over = nil } }
    func performDrop(info: DropInfo) -> Bool {
        let m = HomeLanes.shared
        defer { m.dragging = nil; m.over = nil }
        guard let c = m.dragging, let to = m.over, let from = m.lane(c.lane)?.models.firstIndex(of: c.address) else { return false }
        m.move(c, to: to.lane, at: to.lane == c.lane && to.at > from ? to.at - 1 : to.at)
        return true
    }
}

private struct AddModel: View {
    var lane: ModelLane
    var close: () -> Void
    @State private var q = ""
    private var m: HomeLanes { HomeLanes.shared }

    var body: some View {
        SheetBody(width: 440) {
            SheetTitle("Add a model for \(lane.label)", close: close)
            VStack(alignment: .leading, spacing: 0) {
                Field($q, "Search models", icon: Ph.magnifyingGlass) { if let f = groups.first?.1.first { pick(f) } }
                ForEach(groups, id: \.0) { name, list in
                    SectionLabel(name)
                    ForEach(list, id: \.self) { a in
                        let w = m.words(a)
                        Button { pick(a) } label: {
                            HStack(spacing: 10) {
                                if let p = w.provider { ProviderMark(id: p) } else { PhIcon(Ph.arrowsSplit, size: 18, tint: Ui.textMuted) }
                                VStack(alignment: .leading, spacing: 0) { Text(verbatim: w.title).type(Txt.body); Text(verbatim: w.detail).type(Txt.tiny) }
                                Spacer()
                            }
                            .padding(.horizontal, 10).padding(.vertical, 6)
                        }
                        .buttonStyle(RowPress(radius: 9))
                    }
                }
                if groups.isEmpty { Text(q.isBlank ? "It has every model your Home knows." : "No model matches that.").type(Txt.small).padding(.top, 16) }
            }
            .padding(.horizontal, 20)
        }
    }

    private func pick(_ a: String) {
        close()
        m.save([lane.id: ((m.lane(lane.id)?.models ?? []) + [a], nil)], said: "\(m.words(a).title) was added to \(lane.label), tried last.")
    }

    private var groups: [(String, [String])] {
        let has = Set(m.lane(lane.id)?.models ?? []), w = q.trimmingCharacters(in: .whitespaces).lowercased()
        func fits(_ a: String) -> Bool { let x = m.words(a); return w.isEmpty || "\(x.title) \(x.detail)".lowercased().contains(w) }
        var order: [String] = [], by: [String: [String]] = [:]
        for x in m.models where !has.contains(x.address) && fits(x.address) {
            let k = x.providerName == x.accountName ? x.accountName : "\(x.providerName) · \(x.accountName)"
            if by[k] == nil { order.append(k) }
            by[k, default: []].append(x.address)
        }
        var rules: [String] = []
        for a in m.lanes.flatMap(\.models) where m.model(a) == nil && !has.contains(a) && !rules.contains(a) && fits(a) { rules.append(a) }
        return order.map { ($0, by[$0]!) } + (rules.isEmpty ? [] : [("Whichever account has it", rules)])
    }
}

private struct TuneLane: View {
    var lane: ModelLane
    var close: () -> Void
    @State private var options = MindOptions()
    var body: some View {
        let m = HomeLanes.shared, pins = lane.models.map(m.model)
        SheetBody(width: 420) {
            SheetTitle("Thinking and speed for \(lane.label)", close: close)
            VStack(alignment: .leading, spacing: 14) {
                OptionPicks(options: options, levels: MindOptions.offered(pins), fast: pins.count != 1 || pins[0]?.canFast != false) { options = $0 }
                Text("For every model in this list that can. Fast mode can use more of your plan.").type(Txt.small)
                HStack { Spacer(); Btn("Cancel", look: .secondary, action: close); Btn("Save", look: .accent) { close(); if options != lane.options { m.save([lane.id: (nil, options)], said: "Saved for \(lane.label).") } }.keyboardShortcut(.defaultAction) }
            }
            .padding(.horizontal, 20)
        }
        .onAppear { options = lane.options }
    }
}

/// Now against after, list by list, before anything is put back.
private struct ResetLanes: View {
    var r: LaneReset
    @State private var on: Set<String> = []
    @State private var busy = false
    private var m: HomeLanes { HomeLanes.shared }
    private var latest: Bool { r.to == "latest" }

    var body: some View {
        SheetBody(width: 620) {
            SheetTitle(latest ? "Switch to the latest lists" : r.only != nil ? "Reset \(r.changes[0].label)" : "Reset your lists") { m.reset = nil }
            VStack(alignment: .leading, spacing: 14) {
                Text(latest ? "Omni, which picks the models, changed what it suggests.\(r.changes.contains(where: \.yours) ? " Lists you changed stay as they are unless you tick them." : "")"
                     : "This puts back what Omni suggests\(r.newer ? ", in its newest version" : ""), and the usual thinking and speed.").type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true)
                ForEach(r.changes) { c in
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(spacing: 8) {
                            if r.changes.count > 1 { Toggle(c.label, isOn: Binding(get: { on.contains(c.id) }, set: { if $0 { on.insert(c.id) } else { on.remove(c.id) } })).toggleStyle(.checkbox).labelsHidden() }
                            Text(verbatim: c.label).type(Txt.label)
                            if c.yours { Badge("Changed by you", tone: Ui.blue) }
                            if c.added { Badge("New", tone: Ui.green) }
                        }
                        HStack(alignment: .top, spacing: 12) {
                            side("Now", c.now, not: c.after, c.nowOptions, other: c.afterOptions, gone: true)
                            PhIcon(Ph.arrowRight, size: 16, tint: Ui.textMuted).padding(.top, 24)
                            side("After", c.after, not: c.now, c.afterOptions, other: c.nowOptions, gone: false)
                        }
                    }
                    .padding(12).background(Ui.canvas, in: Shapes.container)
                }
                HStack {
                    Spacer()
                    Btn("Cancel", look: .secondary) { m.reset = nil }
                    Btn(latest ? "Switch" : "Reset", look: .accent, busy: busy) { busy = true; Task { await m.apply(r, on); busy = false } }.disabled(on.isEmpty).keyboardShortcut(.defaultAction)
                }
            }
            .padding(.horizontal, 20)
        }
        .onAppear { on = Set(r.changes.filter { !(latest && $0.yours) }.map(\.id)) }
    }

    private func side(_ title: String, _ list: [String], not other: [String], _ o: MindOptions, other oo: MindOptions, gone: Bool) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).type(Txt.tiny)
            if list.isEmpty { Text("Picked for you").type(Txt.small) }
            ForEach(list, id: \.self) { a in
                let w = m.words(a), differs = !other.contains(a)
                HStack(spacing: 7) {
                    if let p = w.provider { ProviderMark(id: p, size: 14) } else { PhIcon(Ph.arrowsSplit, size: 14, tint: Ui.textMuted) }
                    Text(verbatim: w.title).type(Txt.small.color(differs ? gone ? Ui.danger : Ui.green.ink : Ui.ink)).strikethrough(differs && gone).lineLimit(1)
                }
                .help(w.detail)
                .accessibilityValue(differs ? gone ? "Goes" : "New" : "")
            }
            if !o.isEmpty || !oo.isEmpty { Text(verbatim: o.isEmpty ? "Usual thinking and speed" : o.words()).type(Txt.tiny) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
