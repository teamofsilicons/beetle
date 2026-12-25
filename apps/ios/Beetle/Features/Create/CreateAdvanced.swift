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
        .sheet(isPresented: $adding) { CreateAddApp(m: m).overlay { ToastHost(says: false) }.tint(Ui.accent) }
    }

    /// One part. What a refused Create said about it stands under its title.
    private func part<V: View>(_ id: String, _ title: String, _ about: String, changed: Bool, reset: @escaping () -> Void, @ViewBuilder content: () -> V) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(title).type(Txt.heading).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                if changed { Button("Reset") { Feel.tap(); reset() }.font(Txt.small.font).foregroundStyle(Ui.accent).accessibilityLabel("Reset \(title)") }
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
                    .padding(.horizontal, 12).frame(height: 36).background(Ui.muted, in: Shapes.control).accessibilityLabel("\(SiliconWords.app(a)), always there")
            }
            ForEach(has.filter { !bp.coreApps.contains($0) }, id: \.self) { a in
                Button { Feel.tick(); withAnimation(.snappy(duration: 0.2)) { m.adv.set(apps: has.filter { $0 != a }, bp); m.fixed("apps") } } label: {
                    HStack(spacing: 6) { Text(SiliconWords.app(a)).type(Txt.small.color(Ui.ink)); PhIcon(Ph.x, size: 12, tint: Ui.textMuted) }
                        .padding(.horizontal, 12).frame(height: 36).background(Ui.background, in: Shapes.control).overlay { Shapes.control.strokeBorder(Ui.border, lineWidth: 1) }.contentShape(Shapes.control)
                }
                .buttonStyle(.plain).accessibilityLabel("Take out \(SiliconWords.app(a))")
            }
            Button { Feel.tap(); adding = true } label: {
                HStack(spacing: 6) { PhIcon(Ph.plus, size: 14, tint: Ui.accent); Text("Add").type(Txt.small.color(Ui.accent)) }.padding(.horizontal, 12).frame(height: 36).background(Ui.accentSubtle, in: Shapes.control).contentShape(Shapes.control)
            }
            .buttonStyle(.plain).accessibilityLabel("Add an app")
        }
    }
}

/// The store's apps it doesn't have yet, with a search box.
private struct CreateAddApp: View {
    var m: CreateModel
    @State private var q = ""
    @State private var items: [JSON]?
    @State private var problem: String?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if let items, let bp = m.blueprint {
                    let has = m.adv.apps ?? bp.apps, w = q.trimmingCharacters(in: .whitespaces).lowercased()
                    let offer = items.filter { a in
                        let id = a.s("id")
                        return !a.b("core") && !["silicon", "omni"].contains(id) && !has.contains(id) && !bp.coreApps.contains(id)
                            && (w.isEmpty || [id, a.s("name"), a.s("tagline")].contains { $0.lowercased().contains(w) })
                    }
                    if offer.isEmpty { note(problem ?? (w.isEmpty ? "It has every app already." : "No app matches “\(q)”.")) }
                    ForEach(offer, id: \.self) { a in
                        let id = a.s("id")
                        ListRow(a.so("name")?.nilIfBlank ?? SiliconWords.app(id), detail: a.so("tagline")?.nilIfBlank ?? SiliconWords.apps[id]?.1, icon: Ph.plus, iconTint: Ui.accent, divider: false) {
                            Feel.tick()
                            m.adv.set(apps: has + [id], bp)
                            m.fixed("apps")
                            dismiss()
                        }
                        .listRowInsets(EdgeInsets())
                    }
                } else if let problem { note(problem) } else { Dots().frame(maxWidth: .infinity).padding(24).listRowSeparator(.hidden) }
            }
            .listStyle(.plain)
            .searchable(text: $q, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search apps")
            .textInputAutocapitalization(.never).autocorrectionDisabled()
            .navigationTitle("Add an app").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
        .task {
            do {
                let r = try await Beetle.api.get("/api/catalog/apps")
                if r["store_ok"].boolOrNil == false { problem = "The app store can’t be reached right now." }
                items = r["items"].array
            } catch { problem = error.saying }
        }
    }

    private func note(_ t: String) -> some View { Text(t).type(Txt.small).frame(maxWidth: .infinity).padding(20).listRowSeparator(.hidden) }
}
