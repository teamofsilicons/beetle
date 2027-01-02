import SwiftUI
import UniformTypeIdentifiers

// Making a silicon: a face, a name, what it is for, and Create. Everything else is behind Advanced,
// on the same page, and has a good answer already. What is typed is kept until it is made.

struct NewSiliconPage: View {
    @State private var m: CreateModel
    @State private var bringing = false
    @State private var starting = false
    /// Their Home comes before their first silicon.
    @State private var homeFirst = false
    @FocusState private var naming: Bool
    private var repo: Repo { Beetle.repo }

    init(resume: String?) { _m = State(initialValue: CreateModel.current(resume: resume)) }

    var body: some View {
        Group {
            if m.resume == nil, m.spec == nil, repo.me?.can.make == false, repo.me?.can.ask == true { asking }
            else if homeFirst, m.resume == nil, m.spec == nil, repo.me?.can.configure == true { HomePage { Task { await repo.loadMe() }; withAnimation(.snappy(duration: 0.25)) { homeFirst = false } } }
            else { page }
        }
        .onChange(of: repo.homeFirst, initial: true) { if repo.homeFirst { homeFirst = true } }
    }

    private var asking: some View {
        PageBody(AskSilicon.now.asked == nil ? "Ask for a silicon" : "Asked", most: 560) {
            AskSiliconForm(list: { Beetle.nav.org(OrgRoute(.silicons)) }, back: { Beetle.nav.close(.newSilicon(resume: nil)) }).padding(.top, 12)
        }
    }

    private var page: some View {
        PageBody(m.resume != nil ? "Finish \(m.spec?.name ?? "your silicon")" : "New silicon", most: 620, tools: {
            if m.resume == nil && m.page == 1 && m.changed { Btn("Start over", look: .ghost) { starting = true } }
        }) {
            if repo.me?.can.make == false {
                Empty(Ph.houseSimple, "You are a guest here", "Silicons are made by the people this Beetle belongs to.")
            } else if homeFirst && m.resume == nil && m.spec == nil {
                HomeNotReady().padding(.top, 60)
            } else if m.asked {
                AskSiliconForm(list: { Beetle.nav.org(OrgRoute(.silicons)) }, back: { Beetle.nav.close(.newSilicon(resume: nil)) })
            } else if m.loading { Dots().frame(maxWidth: .infinity).padding(80) }
            else if let p = m.loadProblem { Empty(Ph.warningCircle, "It can’t be opened", p) { Btn("Try again", look: .secondary) { Task { await m.load() } } } }
            else if m.page == 2 { making } else { form }
        }
        .task { if m.resume != nil && m.spec == nil { await m.load() }; if m.resume == nil { naming = m.name.isBlank } }
        .onChange(of: m.notice) { if let n = m.notice { Toast.show(n); m.notice = nil } }
        .onChange(of: SiliconAsks.shared.filled) { if m.resume == nil { m = CreateModel.current(resume: nil) } }
        .onChange(of: m.done) { if let s = m.done { live(s) } }
        .onAppear { if let s = m.done { live(s) } }
        .sheet(isPresented: $bringing) { BringSheet { s in bringing = false; if let s { m.bring(s) } } }
        .sheet(isPresented: $starting) {
            SheetBody(width: 360) { ConfirmSheet(title: "Start over?", text: "What you wrote here goes.", yes: "Start over", onYes: { starting = false; CreateModel.forget(); m = CreateModel.current(resume: nil) }, onNo: { starting = false }) }
        }
        .beetleSheet(item: Binding(get: { m.approval }, set: { if $0 == nil { m.closeApproval() } })) { CreateApprovalSheet(m: m, a: $0) }
        // One that was deployed meanwhile (from a phone, say) has nothing left to finish here.
        .onChange(of: m.spec?.stage) { _, stage in
            if m.resume != nil, stage == "deployed", !m.deploying, m.done == nil, let h = m.spec?.handle { Beetle.nav.openChat("s:\(h)") }
        }
    }

    private func live(_ s: SiliconSpec) {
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
            if repo.firstSilicon { FirstSteps(at: 2).padding(.top, 4).padding(.bottom, 14) }
            if let org = m.org { Text(verbatim: "It belongs to \(org.name).").type(Txt.body.color(Ui.secondary)) }
            if let by = m.request?.by { Text(verbatim: "\(by) asked for this one. Change what you like, then create it.").type(Txt.small) }
            HStack(alignment: .top, spacing: 24) {
                FaceTile(seed: m.seed, photo: m.photo.map(Image.init(native:)), pick: { m.pick($0) }, shuffle: { m.shuffle() })
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 5) {
                        Text("Name").type(Txt.small.color(Ui.secondary))
                        Field(Binding(get: { m.name }, set: { m.named($0) }), "Ada", onSubmit: create).focused($naming)
                        idLine
                    }
                    VStack(alignment: .leading, spacing: 5) {
                        Text("What is it for?").type(Txt.small.color(Ui.secondary))
                        WritingBox(Binding(get: { m.about }, set: { m.described($0) }), "Plans my week and keeps my notes in order", least: 78)
                    }
                }
            }
            .padding(.top, 14)
            if m.org != nil { UseField(name: m.name, use: Binding { m.use } set: { m.use = $0 }).padding(.top, 20) }
            // A mistake in a part of Advanced is said there.
            if let text = m.problem, m.wrong == nil {
                VStack(alignment: .leading, spacing: 10) {
                    Text(verbatim: text).type(Txt.body.color(Ui.coral.ink)).fixedSize(horizontal: false, vertical: true)
                    if m.needsHome { Btn("Open Home", look: .secondary) { Beetle.nav.home() } }
                }
                .frame(maxWidth: .infinity, alignment: .leading).padding(12).background(Ui.coral.tint, in: Shapes.container).padding(.top, 16)
            }
            HStack(spacing: 12) {
                Btn("Create", look: .accent, big: true, action: create).disabled(!m.canContinue).keyboardShortcut(.return, modifiers: .command)
                Btn(m.advancedOpen ? "Hide advanced" : "Advanced", look: .ghost, icon: m.advancedOpen ? Ph.caretUp : Ph.caretDown, big: true) { withAnimation(.snappy(duration: 0.25)) { m.advancedOpen.toggle() } }
                Spacer()
                Btn("Bring one you already have", look: .ghost, big: true) { bringing = true }
            }
            .padding(.top, 22)
            if m.advancedOpen { CreateAdvanced(m: m).padding(.top, 26).transition(.opacity) }
        }
        .task(id: m.advancedOpen) { if m.advancedOpen { await m.loadAdvanced() } }
    }

    private var idLine: some View {
        VStack(alignment: .leading, spacing: 5) {
            if m.idOpen {
                Field(Binding(get: { m.handle }, set: { m.handled($0) }), "ada", mono: true, onSubmit: { m.idOpen = false })
                Text(verbatim: m.hint).type(Txt.small.color(tone))
            } else if !m.handle.isEmpty {
                HStack(spacing: 6) {
                    Text(verbatim: m.full(m.handle)).type(Txt.mono.color(m.hintTone == .bad ? Ui.danger : Ui.textMuted))
                    if m.hintTone == .good { PhIcon(Ph.check, size: 13, tint: Ui.success).accessibilityLabel("Free") }
                    Button { m.idOpen = true } label: { Text("Change").type(Txt.small.color(Ui.accent)) }.buttonStyle(PlainPress())
                }
                if m.hintTone == .bad { Text(verbatim: m.hint).type(Txt.small.color(Ui.danger)) }
            }
        }
        .animation(.snappy(duration: 0.2), value: m.hint)
    }

    private var tone: Color { switch m.hintTone { case .plain: Ui.textMuted; case .good: Ui.success; case .bad: Ui.danger } }
    private func create() { if m.canContinue { m.create() } }

    // ---------- being made ----------

    private var making: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(spacing: 10) {
                Group { if let p = m.photo { Image(native: p).resizable().scaledToFill() } else { CreatureFace(seed: m.spec?.who.creature ?? m.seed) } }
                    .frame(width: 96, height: 96).clipShape(Shapes.avatar)
                Text(verbatim: m.spec?.name ?? m.name).type(Txt.heading)
                Text(verbatim: m.spec?.id ?? m.full(m.handle)).type(Txt.mono.color(Ui.textMuted))
            }
            .frame(maxWidth: .infinity).padding(.top, 20).padding(.bottom, 26)
            if !m.steps.isEmpty {
                Card { VStack(spacing: 0) { ForEach(m.steps) { CreateStepRow(step: $0) } }.padding(.horizontal, 16).padding(.vertical, 6) }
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
                    if m.needsHome { Btn("Open Home", look: .accent, big: true) { Beetle.nav.home() } }
                    Btn("Try again", look: m.needsHome ? .secondary : .accent, icon: Ph.arrowClockwise, big: true) { m.deploy() }
                    if m.unfinished && m.spec == nil { Btn("Change who it is", look: .ghost, big: true) { m.edit() } }
                } else if m.deploying { Text("This takes a minute or two. You can leave this page; it goes on.").type(Txt.small) }
            }
            .frame(maxWidth: m.steps.isEmpty ? .infinity : nil).padding(.top, 20)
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
                    .overlay { AvatarRim(out: -1.5).stroke(over ? Ui.accent : .clear, lineWidth: 3) }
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

// ---------- one that exists already ----------

/// Picking one of the carbon's own silicons, then how Beetle signs it in.
private struct BringSheet: View {
    private let api = Beetle.api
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
        do { items = try await api.get("/api/accounts/silicons")["items"].array.filter { $0.so("uuid") != nil } } catch { problem = error.saying }
    }

    private func bring(_ p: JSON) {
        busy = true; problem = nil
        let id = p.s("id")
        let mine = Beetle.repo.silicons.first { $0.id == id }
        Task {
            defer { busy = false }
            do {
                let s = SiliconSpec(try await api.post("/api/silicons/adopt", .of(["handle": id.hasPrefix("si:") ? String(id.dropFirst(3)) : id, "uuid": p.so("uuid"), "here": mine?.stage != nil, "confirm": id,
                    "saved": way == .saved ? true : nil, "rotate": way == .fresh ? true : nil, "stk": way == .have ? key.trimmingCharacters(in: .whitespacesAndNewlines) : nil])))
                key = ""
                done(s)
            } catch { problem = error.saying }
        }
    }
}
