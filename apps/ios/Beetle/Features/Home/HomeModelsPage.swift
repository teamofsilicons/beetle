import SwiftUI

// Which model does what, by touch. The computer shows all of it at once as a board; here every kind of work is a row
// that says what it tries, and opens a page of its own where a finger puts the models in order. What is changed is
// saved as it is made and can be undone (Shared/Home/HomeLanes.swift).

/// The kinds of work, each with the models it tries.
struct HomeModelsScreen: View {
    private var m: HomeLanes { HomeLanes.shared }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if m.lanes.isEmpty {
                    if let p = m.problem { Empty(Ph.warningCircle, "Your lists can’t be read", p) { Btn("Try again", look: .secondary) { Task { await m.read() } } }.padding(.top, 40) }
                    else { Dots().frame(maxWidth: .infinity).padding(80) }
                } else {
                    Text("Each kind of work tries its models from the top, and moves on when one runs out. Your silicons follow with their next message.").type(Txt.small).padding(.horizontal, 4).padding(.top, 14)
                    if let n = m.newer { newer(n).padding(.top, 14) }
                    if m.models.isEmpty {
                        Text("Connect an account to add its models here.").type(Txt.body.color(Ui.amber.ink)).frame(maxWidth: .infinity, alignment: .leading).padding(12).background(Ui.amber.tint, in: Shapes.container).padding(.top, 14)
                    }
                    SectionLabel("Kinds of work")
                    rows(m.lanes.filter { !$0.family })
                    let families = m.lanes.filter(\.family)
                    if !families.isEmpty {
                        SectionLabel("By maker, for silicons told to use one company’s models")
                        rows(families)
                    }
                    Card {
                        ListRow("Put every list back", detail: "Shows first what would change", icon: Ph.arrowCounterClockwise, divider: false) { Feel.tap(); m.preview("defaults") }
                    }
                    .disabled(!m.lanes.contains(where: \.custom) && m.newer == nil).opacity(!m.lanes.contains(where: \.custom) && m.newer == nil ? 0.5 : 1)
                    .padding(.top, 22)
                }
            }
            .padding(.horizontal, 14).padding(.bottom, 32)
        }
        .background(Ui.canvas)
        .navigationTitle("Which model does what")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await m.read() }
        .task { await m.read() }
        .sheet(item: Binding(get: { m.reset }, set: { m.reset = $0 })) { HomeResetSheet(r: $0) }
    }

    private func newer(_ n: Int) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(n == 1 ? "Omni, which picks the models, has a newer list." : "Omni, which picks the models, has \(n) newer lists.").type(Txt.body.color(Ui.accentStrong))
            Btn("See what is new", look: .accent) { Feel.tap(); m.preview("latest") }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(14).background(Ui.accentSubtle, in: Shapes.container)
    }

    private func rows(_ lanes: [ModelLane]) -> some View {
        Card {
            ForEach(lanes) { l in
                ListRow(l.label, detail: HomeLaneWords.tries(l.models.map { m.words($0).title }), icon: l.icon, chevron: true, divider: l != lanes.last, action: { Beetle.nav.go(.homeLane(l.id)) }, trailing: {
                    if l.custom { Badge("Yours", tone: Ui.blue) }
                })
            }
        }
    }
}

enum HomeLaneWords {
    /// "Opus, then GPT-5.1 and 2 more".
    static func tries(_ names: [String]) -> String {
        guard let first = names.first else { return "Picked for you, from every account" }
        if names.count == 1 { return first }
        return "\(first), then \(names[1])" + (names.count > 2 ? " and \(names.count - 2) more" : "")
    }

    /// Who would do it right now.
    static func now(_ order: [ModelPlace]) -> String {
        if let up = order.first(where: \.healthy) { return "Now: " + [up.label, up.accountName].filter { !$0.isBlank }.joined(separator: " · ") }
        return order.isEmpty ? "Nothing connected can do this" : "All used up right now"
    }
}

/// One kind of work: its models in the order they are tried, put in order by their handle.
struct HomeLaneScreen: View {
    var id: String
    @State private var adding = false
    @State private var tuning = false
    private var m: HomeLanes { HomeLanes.shared }

    var body: some View {
        Group {
            if let lane = m.lane(id) { list(lane) } else if let p = m.problem { Empty(Ph.warningCircle, "It can’t be read", p) { Btn("Try again", look: .secondary) { Task { await m.read() } } }.padding(.top, 40).frame(maxHeight: .infinity, alignment: .top) } else { Dots().frame(maxWidth: .infinity, maxHeight: .infinity) }
        }
        .background(Ui.canvas)
        .navigationTitle(m.lane(id)?.label ?? "Models")
        .navigationBarTitleDisplayMode(.inline)
        .task { if m.lane(id) == nil { await m.read() } }
        .sheet(isPresented: $adding) { if let lane = m.lane(id) { HomeAddModel(lane: lane) } }
        .beetleSheet(isPresented: $tuning) { if let lane = m.lane(id) { HomeTuneSheet(lane: lane) { tuning = false } } }
        .sheet(item: Binding(get: { m.reset?.only == id ? m.reset : nil }, set: { m.reset = $0 })) { HomeResetSheet(r: $0) }
    }

    private func list(_ lane: ModelLane) -> some View {
        List {
            VStack(alignment: .leading, spacing: 4) {
                if !lane.about.isBlank { Text(verbatim: lane.about).type(Txt.body.color(Ui.secondary)) }
                if let o = m.orders[lane.id] { Text(verbatim: HomeLaneWords.now(o)).type(Txt.small) }
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4).padding(.top, 14).padding(.bottom, 10).quiet()
            if lane.models.isEmpty {
                Text("Picked for you, from every account. Add a model to choose yourself.").type(Txt.body).padding(.vertical, 8).row()
            }
            ForEach(Array(lane.models.enumerated()), id: \.element) { i, a in model(lane, a, i).row() }
                .onMove { from, to in
                    guard let i = from.first, lane.models.indices.contains(i) else { return }
                    Feel.tick()
                    m.move(.init(lane: lane.id, address: lane.models[i]), to: lane.id, at: to > i ? to - 1 : to)
                }
            Button { Feel.tap(); adding = true } label: {
                HStack(spacing: 12) { PhIcon(Ph.plus, size: 20, tint: Ui.accent); Text("Add a model").type(Txt.body.color(Ui.accent)); Spacer() }.frame(minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain).moveDisabled(true).row()
            if lane.models.count > 1 { Text("Drag a model by its handle. The one on top is tried first.").type(Txt.small).padding(.horizontal, 4).padding(.vertical, 10).quiet() } else { Color.clear.frame(height: 14).quiet() }
            Button { Feel.tap(); tuning = true } label: {
                HStack(spacing: 12) {
                    PhIcon(Ph.slidersHorizontal, size: 20, tint: Ui.secondary)
                    VStack(alignment: .leading, spacing: 1) { Text("Thinking and speed").type(Txt.body); Text(verbatim: lane.options.isEmpty ? "As each model has it" : lane.options.words()).type(Txt.small) }
                    Spacer(); PhIcon(Ph.caretRight, size: 16, tint: Ui.faint)
                }
                .frame(minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain).moveDisabled(true).row()
            if lane.custom && lane.resettable {
                Button { Feel.tap(); m.preview("defaults", only: lane.id) } label: {
                    HStack(spacing: 12) { PhIcon(Ph.arrowCounterClockwise, size: 20, tint: Ui.secondary); Text("Put this list back").type(Txt.body); Spacer() }.frame(minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain).moveDisabled(true).row()
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .contentMargins(.horizontal, 0, for: .scrollContent)
        // The handles are there from the start: putting them in order is what the page is for.
        .environment(\.editMode, .constant(.active))
        .environment(\.defaultMinListRowHeight, 1)
        .animation(.snappy(duration: 0.25), value: lane.models)
    }

    private func model(_ lane: ModelLane, _ a: String, _ i: Int) -> some View {
        let w = m.words(a), card = HomeLanes.Card(lane: lane.id, address: a)
        return HStack(spacing: 12) {
            Text("\(i + 1)").type(Txt.small.weight(600).color(i == 0 ? Ui.accentStrong : Ui.textMuted)).frame(width: 16)
            Group { if let p = w.provider { ProviderMark(id: p, size: 20) } else { PhIcon(Ph.arrowsSplit, size: 20, tint: Ui.textMuted) } }.frame(width: 24)
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: w.title).type(Txt.label).lineLimit(2)
                Text(verbatim: w.detail).type(Txt.small).lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Menu { menu(lane, card, i) } label: { PhIcon(Ph.dotsThree, size: 22, tint: Ui.textMuted).frame(width: 40, height: 44).contentShape(Rectangle()) }
                .buttonStyle(.plain).accessibilityLabel("More for \(w.title)")
        }
        .frame(minHeight: 48)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(w.title), \(w.detail), number \(i + 1) for \(lane.label)")
        .accessibilityAction(named: "Use first") { m.move(card, to: lane.id, at: 0) }
        .accessibilityAction(named: "Move up") { if i > 0 { m.move(card, to: lane.id, at: i - 1) } }
        .accessibilityAction(named: "Move down") { if i < lane.models.count - 1 { m.move(card, to: lane.id, at: i + 1) } }
        .accessibilityAction(named: "Take out") { m.remove(card) }
    }

    @ViewBuilder private func menu(_ lane: ModelLane, _ card: HomeLanes.Card, _ i: Int) -> some View {
        if i > 0 { Button { m.move(card, to: lane.id, at: 0) } label: { Label("Use first", systemImage: "arrow.up.to.line") } }
        let free = m.lanes.filter { $0.id != lane.id && $0.family == lane.family && !$0.models.contains(card.address) }
        if !free.isEmpty {
            Menu { ForEach(free) { x in Button(x.label) { m.move(card, to: x.id, at: x.models.count) } } } label: { Label("Move to", systemImage: "arrow.turn.up.right") }
            Menu { ForEach(free) { x in Button(x.label) { m.move(card, to: x.id, at: x.models.count, copy: true) } } } label: { Label("Also use for", systemImage: "plus.square.on.square") }
        }
        Divider()
        Button(role: .destructive) { m.remove(card) } label: { Label("Take out", systemImage: "minus.circle") }
    }
}

private extension View {
    /// A row of the list, white between two hairlines; and words between the rows.
    func row() -> some View { listRowBackground(Ui.raised).listRowInsets(EdgeInsets(top: 4, leading: 14, bottom: 4, trailing: 10)).listRowSeparatorTint(Ui.borderSubtle) }
    func quiet() -> some View { listRowBackground(Color.clear).listRowInsets(EdgeInsets(top: 0, leading: 14, bottom: 0, trailing: 14)).listRowSeparator(.hidden).moveDisabled(true) }
}

/// The models a list has not got yet, by account.
private struct HomeAddModel: View {
    var lane: ModelLane
    @State private var q = ""
    @Environment(\.dismiss) private var dismiss
    private var m: HomeLanes { HomeLanes.shared }

    var body: some View {
        let groups = m.addable(to: lane.id, q)
        PageSheet("Add to \(lane.label)", done: "Cancel") {
            VStack(alignment: .leading, spacing: 0) {
                Field($q, "Search models", icon: Ph.magnifyingGlass, submit: .search).padding(.top, 8)
                ForEach(groups, id: \.name) { g in
                    SectionLabel(g.name)
                    Card {
                        ForEach(g.models, id: \.self) { a in
                            let w = m.words(a)
                            ListRow(w.title, detail: w.detail, divider: a != g.models.last, action: { pick(a) }, leading: {
                                if let p = w.provider { ProviderMark(id: p, size: 20) } else { PhIcon(Ph.arrowsSplit, size: 20, tint: Ui.textMuted) }
                            })
                        }
                    }
                }
                if groups.isEmpty { Text(q.isBlank ? "It has every model your Home knows." : "No model matches that.").type(Txt.small).padding(.top, 20) }
            }
            .padding(.horizontal, 14).padding(.bottom, 24)
        }
    }

    private func pick(_ a: String) {
        Feel.success()
        dismiss()
        m.save([lane.id: ((m.lane(lane.id)?.models ?? []) + [a], nil)], said: "\(m.words(a).title) was added to \(lane.label), tried last.")
    }
}

extension HomeLanes {
    struct Addable: Hashable { var name: String; var models: [String] }

    /// Every model a list has not got, by the account it is of, then the rules like "whichever has the newest Opus".
    func addable(to id: String, _ q: String) -> [Addable] {
        let has = Set(lane(id)?.models ?? []), w = q.trimmingCharacters(in: .whitespaces).lowercased()
        func fits(_ a: String) -> Bool { let x = words(a); return w.isEmpty || "\(x.title) \(x.detail)".lowercased().contains(w) }
        var out: [Addable] = []
        for x in models where !has.contains(x.address) && fits(x.address) {
            let name = x.providerName == x.accountName ? x.accountName : "\(x.providerName) · \(x.accountName)"
            if let i = out.firstIndex(where: { $0.name == name }) { out[i].models.append(x.address) } else { out.append(Addable(name: name, models: [x.address])) }
        }
        var rules: [String] = []
        for a in lanes.flatMap(\.models) where model(a) == nil && !has.contains(a) && !rules.contains(a) && fits(a) { rules.append(a) }
        return out + (rules.isEmpty ? [] : [Addable(name: "Whichever account has it", models: rules)])
    }
}

private struct HomeTuneSheet: View {
    var lane: ModelLane
    var close: () -> Void
    @State private var options = MindOptions()

    var body: some View {
        let m = HomeLanes.shared, pins = lane.models.map(m.model)
        VStack(alignment: .leading, spacing: 14) {
            Text("Thinking and speed for \(lane.label)").type(Txt.title)
            OptionPicks(options: options, levels: MindOptions.offered(pins), fast: pins.count != 1 || pins[0]?.canFast != false) { Feel.tick(); options = $0 }
            Text("For every model in this list that can. Fast mode can use more of your plan.").type(Txt.small)
            Btn("Save", look: .accent, big: true, stretch: true) { close(); if options != lane.options { m.save([lane.id: (nil, options)], said: "Saved for \(lane.label).") } }
        }
        .padding(.horizontal, 20).padding(.bottom, 8)
        .onAppear { options = lane.options }
    }
}

/// Now, then after, list by list, before anything is put back.
private struct HomeResetSheet: View {
    var r: LaneReset
    @State private var on: Set<String> = []
    @State private var busy = false
    private var m: HomeLanes { HomeLanes.shared }
    private var latest: Bool { r.to == "latest" }

    var body: some View {
        PageSheet(latest ? "The latest lists" : r.only != nil ? "Put it back" : "Put the lists back", done: latest ? "Switch" : "Put back", ready: !on.isEmpty, busy: busy, onDone: {
            busy = true
            Task { await m.apply(r, on); busy = false }
        }) {
            VStack(alignment: .leading, spacing: 14) {
                Text(latest ? "Omni, which picks the models, changed what it suggests.\(r.changes.contains(where: \.yours) ? " Lists you changed stay as they are unless you turn them on here." : "")"
                     : "This puts back what Omni suggests\(r.newer ? ", in its newest version" : ""), and the usual thinking and speed.").type(Txt.body.color(Ui.secondary))
                ForEach(r.changes) { c in
                    VStack(alignment: .leading, spacing: 10) {
                        HStack(spacing: 8) {
                            Text(verbatim: c.label).type(Txt.label)
                            if c.yours { Badge("Changed by you", tone: Ui.blue) }
                            if c.added { Badge("New", tone: Ui.green) }
                            Spacer(minLength: 0)
                            if r.changes.count > 1 { Toggler("Change \(c.label)", on: Binding(get: { on.contains(c.id) }, set: { Feel.tick(); if $0 { on.insert(c.id) } else { on.remove(c.id) } })) }
                        }
                        side("Now", c.now, not: c.after, c.nowOptions, other: c.afterOptions, gone: true)
                        side("After", c.after, not: c.now, c.afterOptions, other: c.nowOptions, gone: false)
                    }
                    .padding(14).background(Ui.canvas, in: Shapes.container).opacity(on.contains(c.id) ? 1 : 0.55)
                }
            }
            .padding(.horizontal, 18).padding(.vertical, 12)
        }
        .onAppear { on = Set(r.changes.filter { !(latest && $0.yours) }.map(\.id)) }
    }

    private func side(_ title: String, _ list: [String], not other: [String], _ o: MindOptions, other oo: MindOptions, gone: Bool) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title).type(Txt.tiny)
            if list.isEmpty { Text("Picked for you").type(Txt.small) }
            ForEach(list, id: \.self) { a in
                let w = m.words(a), differs = !other.contains(a)
                HStack(spacing: 8) {
                    if let p = w.provider { ProviderMark(id: p, size: 15) } else { PhIcon(Ph.arrowsSplit, size: 15, tint: Ui.textMuted) }
                    Text(verbatim: w.title).type(Txt.small.color(differs ? gone ? Ui.danger : Ui.green.ink : Ui.ink)).strikethrough(differs && gone)
                }
                .accessibilityElement(children: .combine).accessibilityValue(differs ? gone ? "Goes" : "New" : "")
            }
            if !o.isEmpty || !oo.isEmpty { Text(verbatim: o.isEmpty ? "Usual thinking and speed" : o.words()).type(Txt.tiny) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
