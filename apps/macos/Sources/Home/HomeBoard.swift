import SwiftUI
import UniformTypeIdentifiers

// Home's Models: which models each kind of work uses, as a board (web/home-board.js). A column is a
// kind of work, a card is a model, and the one on top is tried first. Cards are dragged within a
// column and between them, or moved from their menu or with the arrow keys; each change is saved as
// it is made and can be undone. Reset, and the switch to Omni's newest lists, show now against after.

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
