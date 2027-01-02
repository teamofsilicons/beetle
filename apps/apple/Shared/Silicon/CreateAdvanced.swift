import SwiftUI

/// The full version of making a silicon, unfolded under the simple one: what each mind thinks with,
/// what it is told, and its apps. All of it stays on the form (Advanced), each part with a way back
/// to the usual (web/create.js advancedForm).
struct CreateAdvanced: View {
    var m: CreateModel
    @State private var adding = false

    var body: some View {
        VStack(alignment: .leading, spacing: 28) {
            if let bp = m.blueprint, let j = m.homeModels {
                part("models", "What it thinks with", "It has three minds. Your Home picks each one’s model unless you do.", changed: m.adv.modelsChanged > 0) {
                    m.adv.resetModels()
                    m.fixed("models")
                } content: { models(bp, j) }
                part("parts", "Prompts and DNA", "What each mind is told. Its DNA is the list it reads first, in order.", changed: m.adv.partsChanged) {
                    let was = m.adv
                    m.resetParts()
                    m.fixed("parts")
                    Toast.show("Its prompts and DNA are the usual ones again.", label: "Undo") { m.putParts(was) }
                } content: { if let store = m.minds { MindsEditor(store: store) } }
                part("apps", "Apps", "What it can use. Messages, calls and shared files are always there.", changed: m.adv.apps != nil) {
                    m.adv.set(apps: bp.apps, bp)
                    m.fixed("apps")
                } content: { apps(bp) }
            } else if let p = m.advancedProblem {
                VStack(alignment: .leading, spacing: 10) {
                    Text(p).type(Txt.small)
                    Btn("Try again", look: .secondary) { Task { await m.loadAdvanced() } }
                }
            } else { Dots().frame(maxWidth: .infinity).padding(24) }
        }
        .sheet(isPresented: $adding) { CreateAddApp(m: m) }
    }

    /// One part. What a refused Create said about it stands under its title.
    private func part<V: View>(_ id: String, _ title: String, _ about: String, changed: Bool, reset: @escaping () -> Void, @ViewBuilder content: () -> V) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(title).type(Txt.heading).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                if changed { Button("Reset") { Feel.tap(); reset() }.buttonStyle(.plain).font(Txt.small.font).foregroundStyle(Ui.accent).accessibilityLabel("Reset \(title)") }
            }
            Text(about).type(Txt.small).padding(.top, 2).padding(.bottom, 10)
            if m.wrong == id, let text = m.problem {
                Text(text).type(Txt.body.color(Ui.coral.ink)).frame(maxWidth: .infinity, alignment: .leading).padding(12).background(Ui.coral.tint, in: Shapes.container).padding(.bottom, 10)
            }
            content()
        }
        .id(id)
    }

    @ViewBuilder private func models(_ bp: Blueprint, _ j: JSON) -> some View {
        let list = HomeModels(j)
        Card {
            ForEach(Array(bp.view.minds.enumerated()), id: \.element.name) { i, mind in
                let own = m.adv.minds[mind.name], value = own?.model ?? mind.model, options = own?.options ?? MindOptions(), kind = list.kind(value)
                let top = kind.flatMap { HomeModels.firstUp($0["order"].array) }
                MindModelRow(name: mind.name, value: value, groups: list.groups(value: value, base: mind.model), options: options, model: list.model(value),
                             inherited: kind.map { k in let o = MindOptions(k["options"]); return MindOptions(effort: o.effort ?? top?.so("effort"), fast: o.fast ?? top?["fast"].boolOrNil) },
                             changed: own?.model != nil || !options.isEmpty, divider: i < bp.view.minds.count - 1,
                             onModel: { m.adv.set(mind.name, model: $0, options: MindOptions(), bp); m.fixed("models") },          // the options were for the model before
                             onOptions: { m.adv.set(mind.name, model: value, options: $0, bp); m.fixed("models") },
                             onReset: { m.adv.set(mind.name, model: nil, options: MindOptions(), bp); m.fixed("models") })
            }
        }
        if j["models"].array.isEmpty { Text("No account is connected to your Home yet, so there are no models to pick by name.").type(Txt.small).padding(.top, 10) }
    }

    /// What it will have, each with a way out, and a plus for the rest of the store.
    private func apps(_ bp: Blueprint) -> some View {
        let has = m.adv.apps ?? bp.apps
        return Flow(spacing: 8) {
            ForEach(bp.coreApps, id: \.self) { a in
                HStack(spacing: 5) { PhIcon(Ph.lockSimple, size: 12, tint: Ui.textMuted); Text(SiliconWords.app(a)).type(Txt.small.color(Ui.textMuted)) }
                    .padding(.horizontal, 12).frame(height: Fit.pill + 4).background(Ui.muted, in: Shapes.control).accessibilityLabel("\(SiliconWords.app(a)), always there")
            }
            ForEach(has.filter { !bp.coreApps.contains($0) }, id: \.self) { a in
                Button { Feel.tick(); withAnimation(.snappy(duration: 0.2)) { m.adv.set(apps: has.filter { $0 != a }, bp); m.fixed("apps") } } label: {
                    HStack(spacing: 6) { Text(SiliconWords.app(a)).type(Txt.small.color(Ui.ink)); PhIcon(Ph.x, size: 12, tint: Ui.textMuted) }
                        .padding(.horizontal, 12).frame(height: Fit.pill + 4).background(Ui.background, in: Shapes.control).overlay { Shapes.control.strokeBorder(Ui.border, lineWidth: 1) }.contentShape(Shapes.control)
                }
                .buttonStyle(.plain).accessibilityLabel("Take out \(SiliconWords.app(a))")
            }
            Button { Feel.tap(); adding = true } label: {
                HStack(spacing: 6) { PhIcon(Ph.plus, size: 14, tint: Ui.accent); Text("Add").type(Txt.small.color(Ui.accent)) }.padding(.horizontal, 12).frame(height: Fit.pill + 4).background(Ui.accentSubtle, in: Shapes.control).contentShape(Shapes.control)
            }
            .buttonStyle(.plain).accessibilityLabel("Add an app")
        }
    }
}

/// The store's apps it doesn't have yet, with a search box.
private struct CreateAddApp: View {
    private let api = Beetle.api
    var m: CreateModel
    @State private var q = ""
    @State private var items: [JSON]?
    @State private var problem: String?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        PageSheet("Add an app", done: "Cancel") {
            VStack(alignment: .leading, spacing: 12) {
                Field($q, "Search apps", icon: Ph.magnifyingGlass).asTyped()
                if let items, let bp = m.blueprint {
                    let has = m.adv.apps ?? bp.apps, w = q.trimmingCharacters(in: .whitespaces).lowercased()
                    let offer = items.filter { a in
                        let id = a.s("id")
                        return !a.b("core") && !["silicon", "omni"].contains(id) && !has.contains(id) && !bp.coreApps.contains(id)
                            && (w.isEmpty || [id, a.s("name"), a.s("tagline")].contains { $0.lowercased().contains(w) })
                    }
                    if offer.isEmpty { note(problem ?? (w.isEmpty ? "It has every app already." : "No app matches “\(q)”.")) } else {
                        Card {
                            ForEach(Array(offer.enumerated()), id: \.element) { i, a in
                                let id = a.s("id")
                                ListRow(a.so("name")?.nilIfBlank ?? SiliconWords.app(id), detail: a.so("tagline")?.nilIfBlank ?? SiliconWords.apps[id]?.1, icon: Ph.plus, iconTint: Ui.accent, divider: i < offer.count - 1, action: {
                                    Feel.tick()
                                    m.adv.set(apps: has + [id], bp)
                                    m.fixed("apps")
                                    dismiss()
                                })
                            }
                        }
                    }
                } else if let problem { note(problem) } else { Dots().frame(maxWidth: .infinity).padding(24) }
            }
            .padding(16)
        }
        .task {
            do {
                let r = try await api.get("/api/catalog/apps")
                if r["store_ok"].boolOrNil == false { problem = "The app store can’t be reached right now." }
                items = r["items"].array
            } catch { problem = error.saying }
        }
    }

    private func note(_ t: String) -> some View { Text(t).type(Txt.small).frame(maxWidth: .infinity).padding(20) }
}

// ---------- being made ----------

struct CreateStepRow: View {
    var step: CreateStep
    @State private var turning = false

    var body: some View {
        HStack(spacing: 12) {
            ZStack {
                switch step.state {
                case .wait: PhIcon(Ph.circle, size: 20, tint: Ui.track)
                case .run:
                    PhIcon(Ph.circleNotch, size: 20, tint: Ui.accent)
                        .rotationEffect(.degrees(turning ? 360 : 0))
                        .animation(.linear(duration: 0.8).repeatForever(autoreverses: false), value: turning)
                        .onAppear { turning = true }
                        .onDisappear { turning = false }
                case .done: PhIcon(Ph.checkCircle, size: 20, tint: Ui.success).transition(.scale(scale: 0.5).combined(with: .opacity))
                case .bad: PhIcon(Ph.warningCircle, size: 20, tint: Ui.danger).transition(.scale(scale: 0.5).combined(with: .opacity))
                }
            }
            .frame(width: 22, height: 22)
            Text(step.label).type(Txt.body.color(step.state == .wait ? Ui.textMuted : Ui.ink)).frame(maxWidth: .infinity, alignment: .leading)
            if !step.detail.isBlank { Text(step.detail).type(Txt.small).lineLimit(1).transition(.opacity) }
        }
        .padding(.vertical, 7)
        .accessibilityElement(children: .combine)
        .accessibilityValue(step.state == .done ? "Done" : step.state == .run ? "In progress" : step.state == .bad ? "Failed" : "Waiting")
    }
}

/// Silicon Accounts asks, once, whether Beetle may manage the carbon's silicons.
struct CreateApprovalSheet: View {
    var m: CreateModel
    var a: CreateApproval
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("One more approval").type(Txt.title)
            if let problem = a.problem {
                Text(problem).type(Txt.body.color(Ui.danger))
                HStack(spacing: 8) {
                    Btn("Start again", look: .primary, action: { m.beginApproval() })
                    Btn("Close", look: .secondary, action: { m.closeApproval() })
                }
            } else if let code = a.code {
                Text("Making and managing your silicons needs your approval on Silicon Accounts, once. Check the code there matches.")
                    .type(Txt.body.color(Ui.secondary))
                Text(code).type(Txt.mono.size(24, line: 30)).tracking(3)
                    .frame(maxWidth: .infinity).padding(.vertical, 16)
                    .background(Ui.muted, in: Shapes.container)
                    .textSelection(.enabled)
                    .accessibilityLabel("Code \(code.map(String.init).joined(separator: " "))")
                Btn("Open Silicon Accounts", look: .primary, icon: Ph.arrowSquareOut, big: true, stretch: true) { if let u = a.link.flatMap(URL.init(string:)), u.scheme == "https" { openURL(u) } }
                HStack(spacing: 10) {
                    Dots(dot: 5)
                    Text("Waiting for you to approve").type(Txt.small)
                }
            } else {
                HStack(spacing: 10) {
                    Dots()
                    Text("Asking Silicon Accounts…").type(Txt.small)
                }
                .padding(.vertical, 12)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20).padding(.bottom, 4)
    }
}
