import SwiftUI
import UniformTypeIdentifiers

// Making a silicon: a face, a name, what it is for, and Create. Everything else is behind Advanced,
// on the same page, and has a good answer already. What is typed is kept until it is made.

@MainActor
enum Creating {
    /// The form as it was left, until the silicon is made.
    private static var kept: CreateModel?
    static func model(_ resume: String?) -> CreateModel {
        if let resume { return CreateModel(resume: resume) }
        if let kept, !kept.deploying || kept.spec == nil { return kept }
        let m = CreateModel(resume: nil)
        kept = m
        return m
    }
    static func made() { kept = nil }
    static func forget() { kept = nil }
}

struct NewSiliconPage: View {
    @State private var m: CreateModel
    @State private var advanced = false
    @State private var editingId = false
    @State private var bringing = false
    @State private var starting = false
    @FocusState private var naming: Bool
    private var repo: Repo { Beetle.repo }

    init(resume: String?) { _m = State(initialValue: Creating.model(resume)) }

    var body: some View {
        PageBody(m.resume != nil ? "Finish \(m.spec?.name ?? "your silicon")" : "New silicon", most: 620, tools: {
            if m.resume == nil && !m.going && m.changed { Btn("Start over", look: .ghost) { starting = true } }
        }) {
            if repo.me?.member == false {
                Empty(Ph.houseSimple, "You are a guest here", "Silicons are made by the people this Beetle belongs to.")
            } else if repo.needsHome && m.resume == nil && m.spec == nil {
                Empty(Ph.brain, "First, something to think with", "A silicon thinks with an AI account you already pay for. Connect one, then come back here.") { Btn("Open Home", look: .accent, big: true) { Beetle.nav.go(.home) } }.padding(.top, 60)
            } else if m.loading { Dots().frame(maxWidth: .infinity).padding(80) }
            else if let p = m.loadProblem { Empty(Ph.warningCircle, "It can’t be opened", p) { Btn("Try again", look: .secondary) { Task { await m.load() } } } }
            else if m.going || m.resume != nil { making } else { form }
        }
        .task { if m.resume != nil && m.spec == nil { await m.load() }; if m.resume == nil { naming = m.name.isBlank } }
        .onChange(of: m.notice) { if let n = m.notice { Toast.show(n); m.notice = nil } }
        .onChange(of: m.done) { if let s = m.done { live(s) } }
        .onAppear { if let s = m.done { live(s) } }
        .sheet(isPresented: $bringing) { BringSheet { s in bringing = false; if let s { m.bring(s) } } }
        .sheet(isPresented: $starting) {
            SheetBody(width: 360) { ConfirmSheet(title: "Start over?", text: "What you wrote here goes.", yes: "Start over", onYes: { starting = false; Creating.forget(); m = Creating.model(nil); advanced = false }, onNo: { starting = false }) }
        }
        .sheet(item: Binding(get: { m.approval }, set: { if $0 == nil { m.closeApproval() } })) { ApproveSheet(m: m, a: $0) }
    }

    private func live(_ s: SiliconSpec) {
        Creating.made()
        Task {
            await repo.loadSilicons(); await repo.loadRail()
            Beetle.nav.close(.newSilicon(resume: m.resume))
            Beetle.nav.openChat("s:\(s.handle)")
            Toast.show(m.missed ?? "\(s.name) is live. Say hello.")
        }
    }

    // ---------- the form ----------

    private var form: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 24) {
                FaceTile(seed: m.seed, photo: m.photo.map(Image.init(nsImage:)), pick: { m.pick($0) }, shuffle: { m.shuffle() })
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 5) {
                        Text("Name").type(Txt.small.color(Ui.secondary))
                        Field(Binding(get: { m.name }, set: { m.named($0) }), "Ada", onSubmit: create).focused($naming)
                        idLine
                    }
                    VStack(alignment: .leading, spacing: 5) {
                        Text("What is it for?").type(Txt.small.color(Ui.secondary))
                        WritingBox(text: Binding(get: { m.about }, set: { m.described($0) }), least: 78).frame(maxHeight: 130)
                            .overlay(alignment: .topLeading) { if m.about.isEmpty { Text("Plans my week and keeps my notes in order").type(Txt.body.color(Ui.faint)).padding(.horizontal, 11).padding(.vertical, 8).allowsHitTesting(false) } }
                    }
                }
            }
            .padding(.top, 14)
            HStack(spacing: 12) {
                Btn("Create", look: .accent, big: true, action: create).disabled(!m.canContinue).keyboardShortcut(.return, modifiers: .command)
                Btn(advanced ? "Hide advanced" : "Advanced", look: .ghost, icon: advanced ? Ph.caretUp : Ph.caretDown, big: true) { withAnimation(.snappy(duration: 0.25)) { advanced.toggle() } }
                Spacer()
            }
            .padding(.top, 22)
            if advanced { AdvancedForm(m: m) { bringing = true }.padding(.top, 10).transition(.opacity) }
        }
    }

    private var idLine: some View {
        VStack(alignment: .leading, spacing: 5) {
            if editingId {
                Field(Binding(get: { m.handle }, set: { m.handled($0) }), "ada", mono: true, onSubmit: { editingId = false })
                Text(verbatim: m.hint).type(Txt.small.color(tone))
            } else if !m.handle.isEmpty {
                HStack(spacing: 6) {
                    Text(verbatim: "si:\(m.handle)").type(Txt.mono.color(m.hintTone == .bad ? Ui.danger : Ui.textMuted))
                    if m.hintTone == .good { PhIcon(Ph.check, size: 13, tint: Ui.success).accessibilityLabel("Free") }
                    Button { editingId = true } label: { Text("Change").type(Txt.small.color(Ui.accent)) }.buttonStyle(PlainPress())
                }
                if m.hintTone == .bad { Text(verbatim: m.hint).type(Txt.small.color(Ui.danger)) }
            }
        }
        .animation(.snappy(duration: 0.2), value: m.hint)
    }

    private var tone: Color { switch m.hintTone { case .plain: Ui.textMuted; case .good: Ui.success; case .bad: Ui.danger } }
    private func create() { if m.canContinue { m.deploy() } }

    // ---------- being made ----------

    private var making: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(spacing: 10) {
                Group { if let p = m.photo { Image(nsImage: p).resizable().scaledToFill() } else { CreatureFace(seed: m.spec?.who.creature ?? m.seed) } }
                    .frame(width: 96, height: 96).clipShape(Shapes.avatar)
                Text(verbatim: m.spec?.name ?? m.name).type(Txt.heading)
                Text(verbatim: m.spec?.id ?? "si:\(m.handle)").type(Txt.mono.color(Ui.textMuted))
            }
            .frame(maxWidth: .infinity).padding(.top, 20).padding(.bottom, 26)
            if !m.steps.isEmpty {
                Card { VStack(alignment: .leading, spacing: 0) {
                    ForEach(m.steps) { s in
                        HStack(spacing: 12) {
                            Group {
                                switch s.state {
                                case .wait: Circle().strokeBorder(Ui.border, lineWidth: 1.5)
                                case .run: ProgressView().controlSize(.small)
                                case .done: PhIcon(Ph.checkCircle, size: 19, tint: Ui.success, fill: true)
                                case .bad: PhIcon(Ph.xCircle, size: 19, tint: Ui.danger, fill: true)
                                }
                            }
                            .frame(width: 19, height: 19)
                            Text(verbatim: s.label).type(Txt.body.color(s.state == .wait ? Ui.textMuted : Ui.ink))
                            Spacer()
                            if s.state == .run && !s.detail.isEmpty { Text(verbatim: s.detail).type(Txt.small) }
                        }
                        .padding(.horizontal, 16).frame(height: 40)
                        .accessibilityElement(children: .combine)
                    }
                }.padding(.vertical, 6) }
            }
            if let p = m.problem {
                VStack(alignment: .leading, spacing: 6) {
                    Text(verbatim: p).type(Txt.body.color(Ui.danger)).fixedSize(horizontal: false, vertical: true)
                    ForEach(m.issues, id: \.self) { Text(verbatim: $0).type(Txt.small) }
                }
                .padding(.top, 16)
            }
            HStack(spacing: 10) {
                if m.steps.isEmpty { Btn("Finish it", look: .accent, big: true) { m.deploy() } }
                if m.failed {
                    if m.needsHome { Btn("Open Home", look: .accent, big: true) { Beetle.nav.go(.home) } }
                    if !m.idTaken { Btn("Try again", look: m.needsHome ? .secondary : .accent, icon: Ph.arrowClockwise, big: true) { m.deploy() } }
                    if m.spec == nil { Btn(m.idTaken ? "Choose another id" : "Change something", look: m.idTaken ? .accent : .secondary, big: true) { editingId = m.idTaken; if m.badPart != nil { advanced = true }; m.edit() } }
                } else if m.deploying { Text("This takes a minute or two. You can leave this page; it goes on.").type(Txt.small) }
            }
            .padding(.top, 20)
        }
    }
}

/// The face of a silicon: its creature or a photo; a file dropped on it becomes the photo.
struct FaceTile: View {
    var seed: String
    var photo: Image?
    var size: CGFloat = 112
    var pick: (Data?) -> Void
    var shuffle: (() -> Void)?
    @State private var over = false

    var body: some View {
        VStack(spacing: 10) {
            Button(action: choose) {
                Group { if let photo { photo.resizable().scaledToFill() } else { CreatureFace(seed: seed) } }
                    .frame(width: size, height: size).clipShape(Shapes.avatar)
                    .overlay { Shapes.AvatarRim(out: -1.5).stroke(over ? Ui.accent : .clear, lineWidth: 3) }
                    .overlay(alignment: .bottomTrailing) { PhIcon(Ph.camera, size: 15, tint: Ui.ink).frame(width: 30, height: 30).background(Ui.raised, in: Circle()).shadow(color: .black.opacity(0.14), radius: 3, y: 1) }
            }
            .buttonStyle(PlainPress()).accessibilityLabel("Choose a photo")
            if let shuffle { Btn(photo == nil ? "Shuffle" : "Use its creature", look: .ghost, icon: photo == nil ? Ph.shuffle : nil, action: shuffle) }
        }
        .onDrop(of: [.image, .fileURL], isTargeted: $over) { items in
            guard let p = items.first else { return false }
            if p.canLoadObject(ofClass: URL.self) { _ = p.loadObject(ofClass: URL.self) { u, _ in let d = u.flatMap { try? Data(contentsOf: $0) }; Task { @MainActor in pick(d) } } }
            else { p.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { d, _ in Task { @MainActor in pick(d) } } }
            return true
        }
    }

    private func choose() {
        let p = NSOpenPanel()
        p.allowedContentTypes = [.image]
        p.message = "Choose a photo"
        Task { if await p.begin() == .OK, let u = p.url { pick(try? Data(contentsOf: u)) } }
    }
}

// ---------- Advanced ----------

private struct AdvancedForm: View {
    @Bindable var m: CreateModel
    var bring: () -> Void
    @State private var models: ModelCatalog?
    @State private var problem: String?
    @State private var tuning: Set<String> = []

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            part("What it thinks with", "Your Home picks the best model it has, and moves on when one runs out.", bad: "models", differs: m.more.differs(.models), reset: { m.more.reset(.models) }) {
                if let models, m.more.base.isObject {
                    ForEach(m.more.minds, id: \.self) { mind in
                        let value = m.more.models[mind] ?? m.more.usualModel(mind)
                        MindModel(mind: mind, value: value, base: m.more.usualModel(mind), options: m.more.options[mind] ?? ModelOptions(), from: models, open: Binding(get: { tuning.contains(mind) }, set: { if $0 { tuning.insert(mind) } else { tuning.remove(mind) } }),
                                  pick: { m.more.models[mind] = $0 == m.more.usualModel(mind) ? nil : $0; m.more.options[mind] = nil },
                                  tune: { m.more.options[mind] = $0.isEmpty ? nil : $0 })
                    }
                } else if let problem = problem ?? m.more.problem { Text(verbatim: problem).type(Txt.small.color(Ui.danger)) } else { Dots(dot: 4).padding(8) }
            }
            part("Prompts and DNA", "What each of its minds reads first, part by part.", bad: "dna", differs: m.more.differs(.prompts), reset: { m.more.reset(.prompts) }) {
                if let problem = m.more.problem { Text(verbatim: problem).type(Txt.small) } else { MindsEditor(store: m.more) }
            }
            part("Apps", "What it can use from the start. You can change these later.", bad: "apps", differs: Set(m.apps) != Set(SiliconApps.usual), reset: { m.apps = SiliconApps.usual }) {
                AppsList(has: m.apps, fixed: SiliconApps.always, usual: SiliconApps.usual) { id, on in if on { m.apps.append(id) } else { m.apps.removeAll { $0 == id } } }
            }
            part("Bring one you already have", "One you made before, here or somewhere else, instead of a new one.") { Btn("Choose one", look: .secondary, action: bring) }
        }
        .task {
            async let a: Void = m.more.load()
            do { models = ModelCatalog(try await Beetle.api.get("/api/home/models")) } catch { problem = error.saying }
            await a
        }
    }

    private func part<V: View>(_ title: String, _ about: String, bad: String = "-", differs: Bool = false, reset: @escaping () -> Void = {}, @ViewBuilder _ v: @escaping () -> V) -> some View {
        Fold(title: title, about: about, bad: m.badPart?.contains(bad) == true, differs: differs, reset: reset, content: v)
    }
}

/// A part of a form that opens where it is.
private struct Fold<V: View>: View {
    var title: String, about: String, bad: Bool, differs: Bool
    var reset: () -> Void
    @ViewBuilder var content: () -> V
    @State private var open = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Ui.borderSubtle.frame(height: 1)
            HStack(spacing: 10) {
                Button { withAnimation(.snappy(duration: 0.25)) { open.toggle() } } label: {
                    HStack(spacing: 10) {
                        PhIcon(Ph.caretRight, size: 14, tint: Ui.textMuted).rotationEffect(.degrees(open ? 90 : 0))
                        VStack(alignment: .leading, spacing: 1) { Text(title).type(Txt.label); Text(about).type(Txt.small) }
                        Spacer(minLength: 0)
                    }
                    .padding(.vertical, 13).contentShape(Rectangle())
                }
                .buttonStyle(PlainPress())
                if bad { Badge("Needs a look", tone: Ui.coral) } else if differs { Badge("Changed", tone: Ui.blue) }
                if differs { Btn("Reset", look: .ghost, icon: Ph.arrowCounterClockwise, action: reset) }
            }
            if open { VStack(alignment: .leading, spacing: 10) { content() }.padding(.leading, 24).padding(.bottom, 20) }
        }
        .onAppear { if bad { open = true } }
    }
}

/// One mind and what it thinks with; its thinking and speed one step away.
struct MindModel: View {
    var mind: String
    var value: String
    var base: String
    var options: ModelOptions
    var from: ModelCatalog
    /// What it runs on right now, for a silicon that is live.
    var now: String?
    @Binding var open: Bool
    var pick: (String) -> Void
    var tune: (ModelOptions) -> Void

    var body: some View {
        let w = MindWords.of(mind), kind = from.kind(value), top = kind?.order.firstUp
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 16) {
                VStack(alignment: .leading, spacing: 1) { Text(verbatim: w.title).type(Txt.label); Text(verbatim: w.about).type(Txt.small).fixedSize(horizontal: false, vertical: true) }.frame(maxWidth: .infinity, alignment: .leading)
                VStack(alignment: .leading, spacing: 5) {
                    ModelPick(label: w.title, value: value, base: base, from: from, pick: pick)
                    if let now, !now.isBlank { Text(verbatim: now).type(Txt.tiny).padding(.horizontal, 4).lineLimit(2) }
                    HStack(spacing: 6) {
                        Button { withAnimation(.snappy(duration: 0.2)) { open.toggle() } } label: { HStack(spacing: 5) { Text("Thinking and speed").type(Txt.small); PhIcon(Ph.caretDown, size: 11, tint: Ui.textMuted).rotationEffect(.degrees(open ? 180 : 0)) }.padding(.horizontal, 4) }.buttonStyle(PlainPress())
                        if !options.isEmpty { Badge(options.words(), tone: Ui.blue) }
                        Spacer(minLength: 0)
                        if value != base || !options.isEmpty { Button { pick(base) } label: { Text("Reset").type(Txt.small.color(Ui.accent)) }.buttonStyle(PlainPress()).accessibilityLabel("Reset the model for \(w.title)") }
                    }
                }
                .frame(width: 290)
            }
            if open {
                let inherited = kind.map { k in ModelOptions(effort: k.options.effort ?? top?.options.effort, fast: k.options.fast ?? top?.options.fast) }
                OptionPicks(options: options, model: from.model(value), inherited: inherited, change: tune)
            }
        }
        .padding(.vertical, 8)
    }
}

// ---------- one that exists already ----------

/// Picking one of the carbon's own silicons, then how Beetle signs it in.
private struct BringSheet: View {
    var done: (SiliconSpec?) -> Void
    @State private var items: [JSON]?
    @State private var problem: String?
    @State private var picked: JSON?
    @State private var way = Way.have
    @State private var key = ""
    @State private var sure = false
    @State private var busy = false
    enum Way: Hashable { case saved, have, fresh }

    var body: some View {
        SheetBody(width: 440) {
            SheetTitle(picked.map { "Reuse \($0.s("id"))?" } ?? "Reuse an existing silicon") { done(nil) }
            VStack(alignment: .leading, spacing: 12) {
                if let p = picked { how(p) }
                else if let problem { Text(verbatim: problem).type(Txt.body.color(Ui.danger)); Btn("Try again", look: .secondary) { Task { await load() } } }
                else if let items {
                    if items.isEmpty { Text("You have no silicons available to reuse.").type(Txt.body) }
                    else {
                        Text("Choose a silicon you look after. It moves into your Home when you say so.").type(Txt.small)
                        Card { VStack(spacing: 0) { ForEach(items, id: \.self) { s in
                            ListRow(s.so("display_name")?.nilIfBlank ?? s.s("id"), detail: s.s("id") + (s.b("here") ? " · In your Home" : ""), chevron: true, divider: s != items.last, action: { picked = s; way = s.b("here") ? .saved : .have },
                                    leading: { Avatar(Who(id: s.s("id"), name: s.so("display_name") ?? s.s("id"), pfp: s.so("pfp_url"), kind: "silicon", uuid: s.so("uuid")), size: 34) })
                        } } }
                    }
                } else { Dots().frame(maxWidth: .infinity).padding(30) }
            }
            .padding(.horizontal, 20)
        }
        .task { await load() }
    }

    @ViewBuilder private func how(_ p: JSON) -> some View {
        Text("Beetle needs its key (its STK) to run it.").type(Txt.body.color(Ui.secondary))
        Picker("", selection: $way) {
            if p.b("here") { Text("Use the key saved in Beetle").tag(Way.saved) }
            Text("I have its current key").tag(Way.have)
            Text("Create a new key").tag(Way.fresh)
        }
        .pickerStyle(.radioGroup).labelsHidden()
        if way == .have { SecureField("", text: $key, prompt: Text("stk-…").foregroundStyle(Ui.faint)).textFieldStyle(.plain).type(Txt.mono).padding(.horizontal, 10).frame(height: 32).background(Ui.muted, in: Squircle(9)) }
        if way == .fresh {
            Text("This revokes every earlier key and signs this silicon out everywhere. Other copies of it will need the new one.").type(Txt.small.color(Ui.danger)).fixedSize(horizontal: false, vertical: true)
            Toggle("Sign it out everywhere else", isOn: $sure).toggleStyle(.checkbox).type(Txt.body)
        }
        if let problem { Text(verbatim: problem).type(Txt.small.color(Ui.danger)) }
        HStack { Btn("Back", look: .ghost) { picked = nil; problem = nil; key = ""; sure = false }; Spacer(); Btn("Bring it here", look: .accent, busy: busy) { bring(p) }.disabled(way == .have && key.isBlank || way == .fresh && !sure) }
    }

    private func load() async {
        problem = nil
        do { items = try await Beetle.api.get("/api/accounts/silicons")["items"].array.filter { $0.so("uuid") != nil } } catch { problem = error.saying }
    }

    private func bring(_ p: JSON) {
        busy = true; problem = nil
        let id = p.s("id")
        let mine = Beetle.repo.silicons.first { $0.id == id }
        Task {
            defer { busy = false }
            do {
                let s = SiliconSpec(try await Beetle.api.post("/api/silicons/adopt", .of(["handle": id.hasPrefix("si:") ? String(id.dropFirst(3)) : id, "uuid": p.so("uuid"), "here": mine?.stage != nil, "confirm": id,
                    "saved": way == .saved ? true : nil, "rotate": way == .fresh ? true : nil, "stk": way == .have ? key.trimmingCharacters(in: .whitespacesAndNewlines) : nil])))
                key = ""
                done(s)
            } catch { problem = error.saying }
        }
    }
}

/// Silicon Accounts asks, once, whether Beetle may manage the carbon's silicons.
private struct ApproveSheet: View {
    var m: CreateModel
    var a: CreateApproval
    @Environment(\.openURL) private var openURL
    var body: some View {
        SheetBody(width: 400) {
            SheetTitle("One approval") { m.closeApproval() }
            VStack(alignment: .leading, spacing: 14) {
                Text("Silicon Accounts asks once whether Beetle may make and look after silicons for you. Approve it in your browser, then come back.").type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true)
                if let p = a.problem { Text(verbatim: p).type(Txt.body.color(Ui.danger)); Btn("Try again") { m.beginApproval() } }
                else if let code = a.code {
                    HStack { Text("The page shows").type(Txt.small); Text(verbatim: code).font(.system(size: 17, weight: .semibold, design: .monospaced)).foregroundStyle(Ui.ink) }
                    HStack(spacing: 10) { Btn("Open Silicon Accounts", look: .accent, icon: Ph.arrowSquareOut) { if let u = a.link.flatMap(URL.init(string:)), u.scheme == "https" { openURL(u) } }; Dots(color: Ui.textMuted, dot: 4); Text("Waiting…").type(Txt.small) }
                } else { Dots() }
            }
            .padding(.horizontal, 20)
        }
    }
}
