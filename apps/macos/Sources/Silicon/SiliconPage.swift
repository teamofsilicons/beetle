import SwiftUI

// A silicon's settings: who it is and how it is doing first; what it thinks with, its apps and who may
// talk to it next; what it reads, its files and its log behind Advanced. A change to a silicon that is
// running waits for a restart, and one bar on top says so and does it.

@MainActor
@Observable
final class SiliconModel {
    let handle: String
    private(set) var s: SiliconSpec?
    private(set) var problem: String?
    private(set) var applying = false
    var issues: [String] = []
    /// It was applied, here or elsewhere: what was waiting is in use now.
    private(set) var applied = 0
    private(set) var turns = 0
    /// Text still being typed goes with a restart.
    @ObservationIgnored private(set) lazy var minds: SavedMinds = {
        let m = SavedMinds(handle: handle, running: s?.stage == "deployed")
        m.pending = { [weak self] p in self?.waits(p) }
        return m
    }()
    private var at: String { "/api/silicons/\(handle.enc)" }

    init(handle: String) { self.handle = handle; s = Beetle.repo.silicons.first { $0.handle == handle } }

    var pending: Bool { s?.raw.b("pending") == true }
    var name: String { s?.name ?? handle }
    var mine: Bool { s?.role != "guest" }

    func load() async {
        do { took(try await Beetle.api.get(at)); problem = nil } catch { if s == nil { problem = error.saying } }
    }

    private func took(_ j: JSON) {
        guard j.isObject else { return }
        s = SiliconSpec((s?.raw ?? .object([:])).merging(j))
        Beetle.repo.took(s!)
    }
    private func waits(_ p: Bool) { if let raw = s?.raw { took(raw.merging(.of(["pending": p]))) } }

    @discardableResult
    func save(_ patch: JSON) async -> Bool {
        do { took(try await Beetle.api.patch(at, patch)); return true } catch { Toast.show(error.saying); return false }
    }

    func act(_ action: String) async {
        do { took(try await Beetle.api.post(at + "/action", .of(["action": action]))) } catch { Toast.show(error.saying) }
    }

    func apply() async {
        guard !applying else { return }
        applying = true
        defer { applying = false }
        // A file being typed is saved within the second.
        try? await Task.sleep(for: .milliseconds(800))
        do {
            let r = try await Beetle.api.request("POST", at + "/deploy", .object([:]), slow: true)
            if r["silicon"].isObject { took(r["silicon"]) }
            if !r.b("ok") { issues = r["check"]["issues"].array.map { "line \($0.i("line")): \($0.s("message"))" }; if issues.isEmpty { issues = ["Its files didn’t pass the check."] }; return }
            applied += 1
            let missing = r["apps"].array.filter { !$0.b("ok") }.map { SiliconApps.name($0.s("app")) }
            Toast.show(missing.isEmpty ? "\(name) restarted with your changes." : "Restarted, but \(missing.joined(separator: ", ")) couldn’t be installed.")
        } catch { Toast.show(error.saying) }
    }

    func photo(_ data: Data?) async {
        guard let data else { return }
        guard let p = SiliconId.photo(data) else { Toast.show("That file isn’t a photo Beetle can show."); return }
        do { took(try await Beetle.api.upload(at + "/photo", mime: p.mime, name: "photo", data: p.data, method: "PUT")); Toast.show(s?.raw["pfpSynced"].boolOrNil == false ? "Saved here. Other apps still show the old one." : "Photo saved.") } catch { Toast.show(error.saying) }
    }
    func noPhoto() async { do { took(try await Beetle.api.delete(at + "/photo")) } catch { Toast.show(error.saying) } }
    func creature(_ seed: String) async { do { took(try await Beetle.api.put(at + "/avatar", .of(["pfpSeed": seed]))) } catch { Toast.show(error.saying) } }

    func remove(account: Bool) async -> Bool {
        do { try await Beetle.api.request("DELETE", at, .of(["confirm": s?.id, "deleteAccount": account])); return true } catch { Toast.show(error.saying); return false }
    }

    /// Its state changes while the page is open.
    func follow() async {
        for await ev in Beetle.api.stream(at + "/events") {
            if Task.isCancelled { return }
            switch ev.type {
            case "status": if let raw = s?.raw { took(raw.merging(.of(["status": ev["status"]]))) }
            case "turn.end": turns += 1
            case "deploy" where ev.s("step") == "done": applied += 1; await load()
            default: break
            }
        }
    }
}

struct SiliconPage: View {
    var handle: String
    var part: SiliconPart
    var body: some View { SiliconSettings(handle: handle, part: part).id(handle) }
}

private struct SiliconSettings: View {
    var part: SiliconPart
    @State private var m: SiliconModel
    @State private var sharing = false
    @State private var advanced = false
    @State private var added: ChatStandard

    init(handle: String, part: SiliconPart) {
        self.part = part; _m = State(initialValue: SiliconModel(handle: handle)); _added = State(initialValue: ChatStandard(base: chatPath("s:\(handle)")))
    }

    private static let deep: [SiliconPart] = [.dna, .computer, .info, .logs]

    var body: some View {
        HStack(spacing: 0) {
            nav.frame(width: 196)
            Ui.borderSubtle.frame(width: 1)
            VStack(spacing: 0) {
                HStack { Text(verbatim: part.title).type(Txt.title); Spacer() }.padding(.horizontal, 28).frame(height: Bar.height).background(WindowDrag())
                if m.pending { bar }
                if let s = m.s {
                    if part == .logs { LogsPart(handle: s.handle) } else {
                        ScrollView {
                            VStack(alignment: .leading, spacing: 0) { content(s) }
                                .frame(maxWidth: 660, alignment: .leading).padding(.horizontal, 28).padding(.top, 6).padding(.bottom, 40).frame(maxWidth: .infinity)
                        }
                        .id(part)
                    }
                } else if let p = m.problem { Empty(Ph.warningCircle, "Its settings can’t be opened", p) { Btn("Try again", look: .secondary) { Task { await m.load() } } }.frame(maxHeight: .infinity) }
                else { Dots().frame(maxWidth: .infinity, maxHeight: .infinity) }
            }
            .frame(maxWidth: .infinity)
        }
        .background(Ui.background)
        .task { await m.load() }
        .task { await m.follow() }
        .task { await added.load() }
        .onAppear { if Self.deep.contains(part) { advanced = true } }
        .onChange(of: part) { if Self.deep.contains(part) { advanced = true } }
        .sheet(isPresented: $sharing) { if let s = m.s { ShareSheet(s: s) { sharing = false } } }
        .sheet(isPresented: Binding(get: { !m.issues.isEmpty }, set: { if !$0 { m.issues = [] } })) {
            SheetBody(width: 460) {
                SheetTitle("It wasn’t restarted") { m.issues = [] }
                VStack(alignment: .leading, spacing: 10) {
                    Text("Its files didn’t pass the check, so it keeps running as it was.").type(Txt.body)
                    ForEach(m.issues.prefix(8), id: \.self) { Text(verbatim: $0).type(Txt.mono).textSelection(.enabled) }
                }
                .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20)
            }
        }
    }

    private var bar: some View {
        HStack {
            PhIcon(Ph.info, size: 16, tint: Ui.accentStrong)
            Text(m.applying ? "Restarting with your changes…" : "Saved. Your changes apply when it restarts.").type(Txt.body.color(Ui.accentStrong))
            Spacer()
            Btn("Apply now", look: .accent, busy: m.applying) { Task { await m.apply() } }
        }
        .padding(.horizontal, 14).padding(.vertical, 8).background(Ui.accentSubtle, in: Shapes.container).padding(.horizontal, 20).padding(.bottom, 8)
        .transition(.move(edge: .top).combined(with: .opacity))
    }

    private var nav: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack { IconBtn(Ph.arrowLeft, "Back to the chat") { Beetle.nav.go(.chat("s:\(m.handle)")) }; Spacer() }.frame(height: Bar.height).background(WindowDrag())
            if let s = m.s {
                VStack(alignment: .leading, spacing: 8) {
                    Avatar(s.who, size: 44)
                    VStack(alignment: .leading, spacing: 0) { Text(verbatim: s.name).type(Txt.label).lineLimit(1); Text(verbatim: s.id).type(Txt.mono.color(Ui.textMuted).size(11)).lineLimit(1) }
                }
                .padding(.horizontal, 8).padding(.bottom, 12)
            }
            ForEach([SiliconPart.general, .models, .apps]) { row($0) }
            if m.mine { item("Share", Ph.shareNetwork, on: false) { sharing = true } }
            if added.known { row(.interface) }
            Button { withAnimation(.snappy(duration: 0.2)) { advanced.toggle() } } label: {
                HStack(spacing: 6) { Text("Advanced").type(Txt.small); PhIcon(Ph.caretDown, size: 11, tint: Ui.textMuted).rotationEffect(.degrees(advanced ? 180 : 0)); Spacer() }.padding(.horizontal, 10).frame(height: 30)
            }
            .buttonStyle(RowPress(radius: 8)).padding(.top, 8)
            if advanced { ForEach(Self.deep) { p in if p != .computer || Beetle.mac.available { row(p) } } }
            Spacer()
        }
        .padding(.horizontal, 10).background(Ui.canvas)
    }

    private func row(_ p: SiliconPart) -> some View { item(p.title, p.icon, on: p == part) { Beetle.nav.swap(.silicon(m.handle, p)) } }
    private func item(_ title: String, _ icon: String, on: Bool, _ go: @escaping () -> Void) -> some View {
        Button(action: go) { HStack(spacing: 9) { PhIcon(icon, size: 16, tint: on ? Ui.accentStrong : Ui.secondary); Text(title).type(Txt.body.color(on ? Ui.accentStrong : Ui.ink)); Spacer(minLength: 0) }.padding(.horizontal, 10).frame(height: 32).background(on ? Ui.accentSubtle : .clear, in: Squircle(8)) }
            .buttonStyle(RowPress(radius: 8)).accessibilityAddTraits(on ? .isSelected : [])
    }

    @ViewBuilder private func content(_ s: SiliconSpec) -> some View {
        switch part {
        case .general: GeneralPart(m: m, s: s)
        case .models: ModelsPart(m: m, s: s)
        case .apps:
            AppsList(has: s.raw.strings("apps"), fixed: s.raw.strings("coreApps"), usual: s.raw.strings("baseApps")) { id, on in
                let had = m.s?.raw.strings("apps") ?? []
                Task { await m.save(.of(["apps": JSON.array((on ? had + [id] : had.filter { $0 != id }).map { .string($0) })])) }
            }
        case .interface: InterfacePart(s: added, handle: s.handle, name: s.name)
        case .dna: DnaPart(m: m, minds: m.minds)
        case .computer: ComputerOf(handle: s.handle, name: s.name)
        case .info: InfoPart(s: s)
        case .logs: EmptyView()
        }
    }
}

extension SiliconPart {
    var title: String { switch self { case .general: "General"; case .dna: "Prompts and DNA"; case .models: "Models"; case .apps: "Apps"; case .computer: "This Mac"; case .interface: "Its interface"; case .info: "Info"; case .logs: "Logs" } }
    var icon: String { switch self { case .general: Ph.identificationCard; case .dna: Ph.dna; case .models: Ph.brain; case .apps: Ph.squaresFour; case .computer: Ph.desktop; case .interface: Ph.paintBrush; case .info: Ph.info; case .logs: Ph.terminalWindow } }
}

// ---------- general ----------

private struct GeneralPart: View {
    var m: SiliconModel
    var s: SiliconSpec
    @State private var name = ""
    @State private var about = ""
    @State private var said = false
    @State private var typing: Task<Void, Never>?
    @State private var seed: String?
    @State private var removing = false
    @State private var busy: String?

    static let words = ["running": "Running", "starting": "Starting", "paused": "Paused", "stopped": "Stopped", "crashed": "Stopped unexpectedly"]

    var body: some View {
        let state = s.status?.state ?? "stopped", on = state == "running" || state == "starting"
        VStack(alignment: .leading, spacing: 20) {
            Card {
                HStack(spacing: 10) {
                    Circle().fill(state == "running" ? Ui.green.fill : state == "starting" ? Ui.amber.fill : state == "crashed" ? Ui.coral.fill : Ui.track).frame(width: 9, height: 9)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(Self.words[state] ?? state).type(Txt.label)
                        if !on, let e = s.raw["status"].so("lastError"), !e.isBlank { Text(verbatim: e).type(Txt.small).lineLimit(3).textSelection(.enabled) }
                    }
                    Spacer()
                    if on {
                        Btn("Pause", look: .secondary, icon: Ph.pause, busy: busy == "pause") { act("pause") }.help("It stops answering until you start it again. Nothing is lost.")
                        Btn("Restart", look: .secondary, icon: Ph.arrowClockwise, busy: busy == "restart") { act("restart") }
                    } else { Btn("Start", look: .accent, icon: Ph.play, busy: busy == "resume") { act("resume") }.help("It picks up where it left off.") }
                }
                .padding(14)
            }
            HStack(alignment: .top, spacing: 24) {
                VStack(spacing: 6) {
                    FaceTile(seed: s.who.creature, photo: nil, size: 96, pick: { d in Task { await m.photo(d) } })
                        .overlay(alignment: .top) { if s.pfp != nil { Avatar(s.who, size: 96).allowsHitTesting(false) } }
                    Btn("Another creature", look: .ghost, icon: Ph.shuffle) { seed = Creature.newSeed() }
                    if s.pfp != nil { Btn("Use its creature", look: .ghost) { Task { await m.noPhoto() } } }
                }
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 5) { Text("Name").type(Txt.small.color(Ui.secondary)); Field($name, "Its name") }
                    VStack(alignment: .leading, spacing: 5) { Text("About").type(Txt.small.color(Ui.secondary)); WritingBox(text: $about, least: 84).frame(maxHeight: 160) }
                    Text(said ? "Saved" : " ").type(Txt.small.color(Ui.success)).animation(.easeOut, value: said)
                }
            }
            Ui.borderSubtle.frame(height: 1)
            HStack { Text("Take it out of your Home.").type(Txt.small); Spacer(); Btn("Remove this silicon", look: .danger, icon: Ph.trash) { removing = true } }
        }
        .onAppear { name = s.displayName ?? ""; about = s.description ?? "" }
        .onChange(of: name) { later() }.onChange(of: about) { later() }
        .sheet(item: Binding(get: { seed.map(Seed.init) }, set: { seed = $0?.id })) { x in
            SheetBody(width: 320) {
                SheetTitle("Its creature") { seed = nil }
                VStack(spacing: 16) {
                    CreatureFace(seed: x.id).frame(width: 120, height: 120).clipShape(Shapes.avatar)
                    HStack { Btn("Shuffle", look: .secondary, icon: Ph.shuffle) { seed = Creature.newSeed() }; Btn("Use this one", look: .accent) { seed = nil; Task { await m.creature(x.id) } }.keyboardShortcut(.defaultAction) }
                }
            }
        }
        .sheet(isPresented: $removing) { RemoveSheet(m: m, s: s) { removing = false } }
    }

    struct Seed: Identifiable { var id: String }

    private func act(_ a: String) { busy = a; Task { await m.act(a); busy = nil } }

    private func later() {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines), a = about.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !n.isEmpty, n != (m.s?.displayName ?? "") || a != (m.s?.description ?? "") else { return }
        typing?.cancel()
        // It goes on being saved if the page is left before then.
        typing = Task {
            try? await Task.sleep(for: .milliseconds(600))
            guard !Task.isCancelled, await m.save(.of(["displayName": String(n.prefix(60)), "description": String(a.prefix(400))])) else { return }
            said = true
            try? await Task.sleep(for: .milliseconds(1600))
            said = false
        }
    }
}

private struct RemoveSheet: View {
    var m: SiliconModel, s: SiliconSpec
    var close: () -> Void
    @State private var typed = ""
    @State private var also = false
    @State private var busy = false
    var body: some View {
        SheetBody(width: 420) {
            SheetTitle("Remove \(s.name)?", close: close)
            VStack(alignment: .leading, spacing: 14) {
                Text("It’s stopped and taken out of your Home. Its conversations in Beetle go with it.").type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true)
                Toggle(isOn: $also) { VStack(alignment: .leading, spacing: 1) { Text(verbatim: "Also delete the account \(s.id)").type(Txt.body); Text("Gone for good. Leave this off to bring it back later.").type(Txt.small) } }.toggleStyle(.checkbox)
                VStack(alignment: .leading, spacing: 5) { Text(verbatim: "Type \(s.id) to confirm").type(Txt.small.color(Ui.secondary)); Field($typed, s.id, mono: true, onSubmit: go) }
                HStack { Spacer(); Btn("Cancel", look: .secondary, action: close); Btn("Remove", look: .danger, busy: busy, action: go).disabled(typed.trimmingCharacters(in: .whitespaces) != s.id) }
            }
            .padding(.horizontal, 20)
        }
    }
    private func go() {
        guard !busy, typed.trimmingCharacters(in: .whitespaces) == s.id else { return }
        busy = true
        Task {
            if await m.remove(account: also) {
                close()
                Beetle.nav.closeAll(of: "s:\(s.handle)")
                Toast.show("\(s.name) was removed.")
                await Beetle.repo.loadSilicons(); await Beetle.repo.loadRail()
            }
            busy = false
        }
    }
}

// ---------- models ----------

private struct ModelsPart: View {
    var m: SiliconModel
    var s: SiliconSpec
    @State private var from: ModelCatalog?
    @State private var problem: String?
    @State private var now: JSON = .null
    @State private var tuning: Set<String> = []
    @State private var asking: ScopeAsk?
    @State private var read = Date.distantPast

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let from {
                if from.models.isEmpty {
                    HStack { Text("No account is connected to your Home, so there are no models to pick from.").type(Txt.body.color(Ui.amber.ink)); Spacer(); Btn("Open Home", look: .secondary) { Beetle.nav.go(.home) } }.padding(12).background(Ui.amber.tint, in: Shapes.container)
                }
                Card { VStack(spacing: 0) {
                    let minds = s.raw["isis"].array
                    ForEach(minds, id: \.self) { mind in
                        let name = mind.s("name"), model = mind.s("model"), base = mind.s("baseModel")
                        if s.models.isEmpty {
                            MindModel(mind: name, value: model, base: base, options: ModelOptions(mind["modelOptions"]), from: from, now: line(name, from), open: Binding(get: { tuning.contains(name) }, set: { if $0 { tuning.insert(name) } else { tuning.remove(name) } }),
                                      pick: { choose(mind, model: $0, from) }, tune: { choose(mind, options: $0, from) }).padding(.horizontal, 14)
                        } else { own(name, model).padding(.horizontal, 14) }
                        if mind != minds.last { Ui.borderSubtle.frame(height: 1).padding(.leading, 14) }
                    }
                }.padding(.vertical, 6) }
                if s.models.isEmpty {
                    HStack(spacing: 4) {
                        Text("With “Let your Home pick”, it moves to the next model by itself when one runs out.").type(Txt.small)
                        Button { Beetle.nav.go(.home) } label: { Text("See your Home’s lists").type(Txt.small.color(Ui.accent)) }.buttonStyle(PlainPress())
                    }
                }
            } else if let problem { Empty(Ph.warningCircle, "Your Home’s models can’t be read", problem) { Btn("Try again", look: .secondary) { Task { await load() } } } }
            else { Dots().frame(maxWidth: .infinity).padding(60) }
        }
        .task { await load(); await lines() }
        .onChange(of: m.applied) { Task { await lines() } }
        .onChange(of: m.turns) { if Date().timeIntervalSince(read) > 10 { Task { await lines() } } }
        .sheet(item: $asking) { a in ScopeSheet(ask: a) { scope in asking = nil; settle(a, scope) } }
    }

    /// One made with a list of its own models picks from that, by name.
    private func own(_ mind: String, _ value: String) -> some View {
        HStack(spacing: 16) {
            VStack(alignment: .leading, spacing: 1) { Text(MindWords.of(mind).title).type(Txt.label); Text(MindWords.of(mind).about).type(Txt.small) }.frame(maxWidth: .infinity, alignment: .leading)
            Menu {
                Button("Its default (\(s.defaultModel ?? s.models.first?.name ?? ""))") { Task { await m.save(.of(["models": JSON.object([mind: .string("")])])) } }
                ForEach(s.models, id: \.name) { x in Button(x.name) { Task { await m.save(.of(["models": JSON.object([mind: .string(x.name)])])) } } }
            } label: { PickLabel(text: s.models.contains { $0.name == value } ? value : "Its default") }.plainMenu().frame(width: 290)
        }
        .padding(.vertical, 10)
    }

    private func load() async { do { from = ModelCatalog(try await Beetle.api.get("/api/home/models")); problem = nil } catch { problem = error.saying } }
    private func lines() async { read = Date(); if let j = try? await Beetle.api.get("/api/silicons/\(s.handle.enc)/models/now") { now = j } }

    /// "Now: Opus · Work", what the newest conversation of the mind runs on, and what comes after it.
    private func line(_ mind: String, _ from: ModelCatalog) -> String? {
        guard now.b("live"), now["minds"][mind].isObject else { return nil }
        let x = now["minds"][mind], next = x["next"].arrayOrNil?.map(ModelPlace.init), waits = x.b("waits")
        if let chat = x["sessions"].array.first(where: { $0.so("address")?.isBlank == false }).map(ModelPlace.init) {
            let then = next?.firstUp.flatMap { $0.address != chat.address || $0.options != chat.options ? $0 : nil }
            return "Now: \(chat.words)" + (waits ? ", your pick after it restarts" : then.map { ", then \($0.words)" } ?? "")
        }
        guard let next else { return "Couldn’t check right now" }
        if let up = next.firstUp { return "Next chat: \(up.words)" + (waits ? ", your pick after it restarts" : "") }
        return waits ? "Your pick applies after it restarts" : "Nothing in your Home can run this yet"
    }

    /// A model, a thinking level or a speed someone picked can be this silicon's own or the Home's, for every
    /// silicon that follows it: it asks which. Going back to the Home's, or to another kind of work, is only ever about this one.
    private func choose(_ mind: JSON, model: String? = nil, options: ModelOptions? = nil, _ from: ModelCatalog) {
        let name = mind.s("name"), was = mind.s("model"), base = mind.s("baseModel")
        let kind = from.kind(was) ?? from.kind(base)
        let pinned = model.flatMap(from.model)
        let set = options.map { !$0.isEmpty && $0 != ModelOptions(mind["modelOptions"]) } ?? false
        let a = ScopeAsk(silicon: s, mind: name, kind: kind, model: pinned ?? (from.kind(was) == nil && set ? from.model(was) : nil), picked: model, options: options ?? ModelOptions())
        if kind != nil && (pinned != nil && model != was || model == nil && set) { asking = a; return }
        settle(a, .one)
    }

    private func settle(_ a: ScopeAsk, _ scope: ScopeSheet.Scope?) {
        guard let scope else { return }
        Task {
            if scope == .all, let k = a.kind {
                // This one follows the Home like the rest from here on.
                await m.save(.of(["models": JSON.object([a.mind: .string(k.id)]), "modelOptions": JSON.object([a.mind: .object([:])])]))
                await load()
            } else if let p = a.picked {
                let base = s.raw["isis"].array.first { $0.s("name") == a.mind }?.s("baseModel")
                // Back to what it came with is said as nothing at all.
                await m.save(p == base ? .of(["models": JSON.object([a.mind: ""]), "modelOptions": JSON.object([a.mind: .object([:])])]) : .of(["models": JSON.object([a.mind: .string(p)])]))
            } else { await m.save(.of(["modelOptions": JSON.object([a.mind: a.options.json])])) }
            await lines()
        }
    }
}

struct ScopeAsk: Identifiable {
    var silicon: SiliconSpec, mind: String, kind: ModelKind?, model: HomeModel?, picked: String?, options: ModelOptions
    var id: String { mind + (picked ?? "") + options.words() }
}

/// Whom a model change is for: people don't expect that one made in a silicon's settings reaches that
/// silicon alone, so this asks, shows who follows the Home and who keeps a choice of their own, and
/// makes the Home's change right here.
struct ScopeSheet: View {
    enum Scope { case one, all }
    var ask: ScopeAsk
    var done: (Scope?) -> Void
    @State private var scope = Scope.one
    @State private var lane: ModelLane?
    @State private var follow: [Who] = []
    @State private var own: [Who] = []
    @State private var problem: String?
    @State private var busy = false

    var body: some View {
        SheetBody(width: 440) {
            SheetTitle(ask.picked != nil ? "Use \(ask.model?.label ?? "this") for…" : "Change this for…") { done(nil) }
            VStack(alignment: .leading, spacing: 10) {
                choice(.one, "Only \(ask.silicon.name)") { Text(ask.silicon.stage == "deployed" ? "The others stay as they are. It changes when it restarts." : "The others stay as they are.").type(Txt.small) }
                choice(.all, "Every silicon in your Home") {
                    if let problem { Text(verbatim: problem).type(Txt.small.color(Ui.danger)) }
                    else if lane == nil { HStack(spacing: 8) { Dots(color: Ui.textMuted, dot: 4); Text("Seeing who this reaches…").type(Txt.small) } }
                    else {
                        Text("Changes your Home’s “\(ask.kind?.name ?? "")” list, which \(follow.count == 1 ? "only this one follows now" : "these follow"). New silicons will too.").type(Txt.small).fixedSize(horizontal: false, vertical: true)
                        faces(follow)
                        if !own.isEmpty { Text(own.count == 1 ? "Keeps its own choice:" : "Keep their own choice:").type(Txt.small); faces(own) }
                    }
                }
                HStack { Spacer(); Btn("Cancel", look: .secondary) { done(nil) }; Btn("Change", look: .accent, busy: busy, action: change).keyboardShortcut(.defaultAction).disabled(scope == .all && lane == nil) }.padding(.top, 8)
            }
            .padding(.horizontal, 20)
        }
        .task {
            do {
                async let f = Beetle.api.get("/api/home/followers")
                async let r = Beetle.api.get("/api/home/routing")
                let (who, lists) = try await (f, r)
                guard let l = lists.list("categories", ModelLane.init).first(where: { $0.id == ask.kind?.id }) else { problem = "Your Home has no list for this kind of work."; return }
                for x in who["silicons"].array {
                    let minds = x["minds"].array.filter { $0.s("kind") == l.id }, this = x.s("handle") == ask.silicon.handle
                    guard this || !minds.isEmpty else { continue }
                    var w = SiliconSpec(x).who
                    if w.id.isBlank { w.id = "si:\(x.s("handle"))" }
                    if this || minds.contains(where: { $0.b("follows") }) { follow.append(w) } else { own.append(w) }
                }
                lane = l
            } catch { problem = (error as? ApiError)?.status == 404 ? "This Beetle can’t say who this reaches yet. Change the list in Home." : error.saying }
        }
    }

    private func choice<V: View>(_ s: Scope, _ title: String, @ViewBuilder _ v: @escaping () -> V) -> some View {
        Button { scope = s } label: {
            HStack(alignment: .top, spacing: 12) {
                Circle().strokeBorder(scope == s ? Ui.accentFill : Ui.borderStrong, lineWidth: scope == s ? 5 : 1.5).frame(width: 17, height: 17).padding(.top, 2)
                VStack(alignment: .leading, spacing: 6) { Text(verbatim: title).type(Txt.label); v() }.frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(12).background(scope == s ? Ui.accentSubtle : Ui.canvas, in: Shapes.container).contentShape(Rectangle())
        }
        .buttonStyle(PlainPress()).disabled(s == .all && lane == nil).accessibilityAddTraits(scope == s ? .isSelected : [])
    }

    private func faces(_ list: [Who]) -> some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 110), spacing: 6, alignment: .leading)], alignment: .leading, spacing: 6) {
            ForEach(list) { w in HStack(spacing: 6) { Avatar(w, size: 20); Text(verbatim: w.label).type(Txt.small.color(Ui.ink)).lineLimit(1) } }
        }
    }

    private func change() {
        guard scope == .all, let l = lane else { done(.one); return }
        busy = true
        Task {
            defer { busy = false }
            var options = l.options
            if let e = ask.options.effort { options.effort = e }
            if let f = ask.options.fast { options.fast = f }
            // The model goes first in the Home's list and the rest stay behind it, for when it runs out.
            let models = ask.model.map { m in [m.address] + l.models.filter { $0 != m.address } } ?? l.models
            do {
                let saved = try await Self.put(l, l.revision, models, options)
                let what = [ask.model?.label, ask.options.words(ask.model)].compactMap { $0?.nilIfBlank }.joined(separator: " · ")
                Toast.show("Your Home now uses \(what.isEmpty ? "this" : what) for “\(ask.kind?.name ?? l.label)” work, from each silicon’s next message.", label: "Undo", again: {
                    Task { do { _ = try await Self.put(l, saved.revision, l.models, l.options); Toast.show("Your Home is as it was.") } catch { Toast.show(error.saying) } }
                })
                done(.all)
            } catch { problem = error.saying; Toast.show(error.saying) }
        }
    }

    private static func put(_ l: ModelLane, _ revision: JSON, _ models: [String], _ o: ModelOptions) async throws -> ModelLane {
        let j = try await Beetle.api.put("/api/home/routing", .of(["lists": JSON.object([l.id: .of(["revision": revision, "models": JSON.array(models.map { .string($0) }), "options": o.json])])]))
        guard let saved = j.list("categories", ModelLane.init).first else { throw ApiError(status: 500, code: "routing", message: "Your Home didn’t say what it saved.") }
        return saved
    }
}

// ---------- what it reads ----------

private struct DnaPart: View {
    var m: SiliconModel
    var minds: SavedMinds
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top) {
                Text("What \(m.name) is told, part by part. A mind is one of the ways it thinks; its DNA is the list it reads first.").type(Txt.small).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 20)
                if let u = minds.undo, !minds.locked {
                    Btn(u.waiting ? "Undo my changes" : "Go back to before \(u.at?.formatted(date: .abbreviated, time: .shortened) ?? "the last restart")", look: .secondary, icon: Ph.arrowUUpLeft) { Task { await minds.putBack() } }
                }
            }
            if minds.locked { Text("This silicon has a hand-written file. Edit that file directly to change what it reads.").type(Txt.body.color(Ui.amber.ink)).padding(12).frame(maxWidth: .infinity, alignment: .leading).background(Ui.amber.tint, in: Shapes.container) }
            if minds.view != nil { MindsEditor(store: minds) }
            else if let p = minds.problem { Empty(Ph.warningCircle, "Its prompts can’t be read", p) { Btn("Try again", look: .secondary) { Task { await minds.load() } } } }
            else { Dots().frame(maxWidth: .infinity).padding(60) }
        }
        .task(id: m.applied) { await minds.load() }
    }
}

// ---------- info ----------

private struct InfoPart: View {
    var s: SiliconSpec
    @State private var files: [String] = []
    @State private var open = ""
    @State private var text: String?

    var body: some View {
        let r = s.raw, base = r.s("base").replacingOccurrences(of: "^(beetle|s):", with: "", options: .regularExpression)
        VStack(alignment: .leading, spacing: 0) {
            Card { VStack(spacing: 0) {
                fact("Id", s.id, mono: true)
                fact("Custodian", s.owner ?? "", mono: true)
                fact("Made from", base.isEmpty ? "Nothing: it was written by hand" : base.prefix(1).uppercased() + base.dropFirst())
                fact("Minds", r["isis"].array.map { "\($0.s("name")) · \(ModelKind.names[$0.s("model")] ?? $0.s("model"))" }.joined(separator: "\n"))
                fact("Genes", r["genes"].array.map { ($0.so("ref") ?? $0.string ?? "").replacingOccurrences(of: "^\\w+:", with: "", options: .regularExpression) }.joined(separator: ", ").nilIfBlank ?? "None")
                fact("Apps", (r.strings("coreApps") + r.strings("apps").filter { !r.strings("coreApps").contains($0) }).map(SiliconApps.name).joined(separator: ", "))
                fact("Created", date(r.so("createdAt")))
                fact("Last deployed", r.so("deployedAt").map(date) ?? "Never")
                live("Live work", "Watch on Silicon Stream", r["status"].so("streamUrl"))
                // The same for everyone who can see it: that it works, in a few words, and never on what.
                live("For everyone", "See when it’s at work", r["status"].so("activityUrl"))
            }.padding(.vertical, 6) }
            SectionLabel("Files")
            HStack(alignment: .top, spacing: 12) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 1) {
                        ForEach([""] + files, id: \.self) { f in
                            Button { open = f } label: { Text(verbatim: f.isEmpty ? "\(s.handle).silicon" : f).type(Txt.mono.color(open == f ? Ui.accentStrong : Ui.ink)).lineLimit(1).truncationMode(.middle).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 8).padding(.vertical, 4).background(open == f ? Ui.accentSubtle : .clear, in: Squircle(6)) }
                                .buttonStyle(RowPress(radius: 6)).help(f.isEmpty ? "The silicon itself: its minds, what they read, and what happens when something arrives." : f)
                        }
                    }
                }
                .frame(width: 190)
                ScrollView([.vertical, .horizontal]) { Text(verbatim: text ?? "Loading…").type(Txt.mono.color(Ui.secondary)).textSelection(.enabled).padding(12).frame(maxWidth: .infinity, alignment: .leading) }
                    .frame(maxWidth: .infinity, maxHeight: .infinity).background(Ui.muted, in: Shapes.control)
            }
            .frame(height: 380)
        }
        .task { if let j = try? await Beetle.api.get("/api/silicons/\(s.handle.enc)/files") { files = j["items"].array.compactMap { $0.so("path") ?? $0.string }.filter { !$0.hasSuffix(".silicon") } } }
        .task(id: open) {
            text = nil
            let at = open.isEmpty ? "file" : "files/" + open.split(separator: "/").map { String($0).enc }.joined(separator: "/")
            do { let t = try await Beetle.api.get("/api/silicons/\(s.handle.enc)/\(at)").s("text"); if !Task.isCancelled { text = t.isEmpty ? "(empty)" : t } } catch { if !Task.isCancelled { text = error.saying } }
        }
    }

    private func date(_ iso: String?) -> String { When.parse(iso)?.formatted(date: .abbreviated, time: .shortened) ?? "" }
    @ViewBuilder private func live(_ name: String, _ words: String, _ to: String?) -> some View {
        if let u = to.flatMap(URL.init(string:)), u.scheme == "https" {
            HStack(alignment: .top) { Text(name).type(Txt.small).frame(width: 120, alignment: .leading); Link(words, destination: u).type(Txt.body.color(Ui.accent)); Spacer() }.padding(.horizontal, 14).padding(.vertical, 8)
        }
    }
    private func fact(_ name: String, _ v: any StringProtocol, mono: Bool = false) -> some View {
        HStack(alignment: .top) { Text(name).type(Txt.small).frame(width: 120, alignment: .leading); Text(verbatim: String(v)).type(mono ? Txt.mono : Txt.body).textSelection(.enabled).fixedSize(horizontal: false, vertical: true); Spacer(minLength: 0) }
            .padding(.horizontal, 14).padding(.vertical, 6)
    }
}
