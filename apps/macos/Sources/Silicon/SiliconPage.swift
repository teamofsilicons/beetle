import SwiftUI

// A silicon's settings: who it is and how it is doing first; what it thinks with, its apps and who may
// talk to it next; what it reads, its files and its log behind Advanced. A change to a silicon that is
// running waits for a restart, and one bar on top says so and does it. What each part holds is shared with
// the iPhone (apple/Shared/Silicon); how they are laid out, and General, are the Mac's own.

/// A silicon's settings: their list on the left, the part that is open beside it.
struct SiliconPage: View {
    private let api = Beetle.api
    var handle: String
    var part: SiliconPart
    private var repo: Repo { Beetle.repo }
    @State private var problem: String?
    @State private var sharing = false
    @State private var advanced = false
    @State private var added: ChatStandard

    init(handle: String, part: SiliconPart) {
        self.handle = handle; self.part = part; _added = State(initialValue: ChatStandard(base: chatPath("s:\(handle)")))
    }

    private var spec: SiliconSpec? { repo.silicon(handle) }

    private static let deep: [SiliconPart] = [.dna, .computer, .info, .logs]

    var body: some View {
        HStack(spacing: 0) {
            nav.frame(width: 196)
            Ui.borderSubtle.frame(width: 1)
            VStack(spacing: 0) {
                HStack { Text(verbatim: part.title).type(Txt.title); Spacer() }.padding(.horizontal, 28).frame(height: Bar.height).background(WindowDrag())
                if let s = spec {
                    SiliconApplyBar(spec: s).padding(.horizontal, 20).padding(.bottom, 8)
                    if part == .logs { LogGate(handle: s.handle, back: { Beetle.nav.swap(.silicon(s.handle, .general)) }) { LogsPart(handle: s.handle) }.id(s.handle) } else {
                        ScrollView {
                            VStack(alignment: .leading, spacing: 0) { content(s) }
                                .frame(maxWidth: 660, alignment: .leading).padding(.horizontal, 28).padding(.top, 6).padding(.bottom, 40).frame(maxWidth: .infinity)
                        }
                        .id(part)
                    }
                } else if let problem { Empty(Ph.warningCircle, "Its settings can’t be opened", problem) { Btn("Try again", look: .secondary) { Task { await load() } } }.frame(maxHeight: .infinity) }
                else { Dots().frame(maxWidth: .infinity, maxHeight: .infinity) }
            }
            .frame(maxWidth: .infinity)
        }
        .background(Ui.background)
        .task { await load() }
        // Its models follow it themselves, to say what each mind runs on.
        .task(id: part == .models) { if part != .models { await SiliconSave.follow(handle) } }
        .task { await added.load() }
        .onAppear { if Self.deep.contains(part) { advanced = true } }
        .onChange(of: part) { if Self.deep.contains(part) { advanced = true } }
        .beetleSheet(isPresented: $sharing, width: 440) { if let s = spec { ShareSilicon(handle: s.handle, name: s.name) } }
    }

    private func load() async {
        do { repo.took(SiliconSpec(try await api.get(SiliconSave.path(handle)))); problem = nil } catch { problem = error.saying }
    }

    private var nav: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack { IconBtn(Ph.arrowLeft, "Back to the chat") { Beetle.nav.go(.chat("s:\(handle)")) }; Spacer() }.frame(height: Bar.height).background(WindowDrag())
            if let s = spec {
                VStack(alignment: .leading, spacing: 8) {
                    Avatar(s.who, size: 44)
                    VStack(alignment: .leading, spacing: 0) { Text(verbatim: s.name).type(Txt.label).lineLimit(1); Text(verbatim: s.id).type(Txt.mono.color(Ui.textMuted).size(11)).lineLimit(1) }
                }
                .padding(.horizontal, 8).padding(.bottom, 12)
            }
            ForEach([SiliconPart.general] + (spec?.can.who == true && spec?.org != nil ? [.who] : []) + [.models, .apps]) { row($0) }
            if spec?.role != "guest" { item("Share", Ph.shareNetwork, on: false) { if !OrgShare.shared.from(handle) { sharing = true } } }
            if added.known { row(.interface) }
            Button { withAnimation(.snappy(duration: 0.2)) { advanced.toggle() } } label: {
                HStack(spacing: 6) { Text("Advanced").type(Txt.small); PhIcon(Ph.caretDown, size: 11, tint: Ui.textMuted).rotationEffect(.degrees(advanced ? 180 : 0)); Spacer() }.padding(.horizontal, 10).frame(height: 30)
            }
            .buttonStyle(RowPress(radius: Ui.rControl)).padding(.top, 8)
            if advanced { ForEach(Self.deep) { p in if p != .computer || Beetle.mac.available { row(p) } } }
            Spacer()
        }
        .padding(.horizontal, 10)
    }

    private func row(_ p: SiliconPart) -> some View { item(p.title, p.icon, on: p == part) { Beetle.nav.swap(.silicon(handle, p)) } }
    private func item(_ title: String, _ icon: String, on: Bool, _ go: @escaping () -> Void) -> some View {
        Button(action: go) { HStack(spacing: 9) { PhIcon(icon, size: 16, tint: on ? Ui.ink : Ui.secondary); Text(title).type(Txt.body.weight(on ? 550 : 450).color(on ? Ui.ink : Ui.secondary)); Spacer(minLength: 0) }.padding(.horizontal, 10).frame(height: 32).background(on ? Ui.pressed : .clear, in: Shapes.control) }
            .buttonStyle(RowPress(radius: Ui.rControl)).accessibilityAddTraits(on ? .isSelected : [])
    }

    @ViewBuilder private func content(_ s: SiliconSpec) -> some View {
        switch part {
        case .general: GeneralPart(s: s)
        case .who: if s.org != nil { WhoCanUse(spec: s) { _ = OrgShare.shared.from(s.handle, guests: true) } }
        case .models: SiliconModelsScreen(handle: s.handle)
        case .apps: SiliconAppsScreen(handle: s.handle)
        case .interface: InterfacePart(s: added, handle: s.handle, name: s.name)
        case .dna: SiliconMindsScreen(handle: s.handle)
        case .computer: ComputerOf(handle: s.handle, name: s.name)
        case .info: SiliconDetailsScreen(handle: s.handle)
        case .logs: EmptyView()
        }
    }
}

extension SiliconPart {
    var title: String { switch self { case .general: "General"; case .who: "Who can use it"; case .dna: "Prompts and DNA"; case .models: "Models"; case .apps: "Apps"; case .computer: "This Mac"; case .interface: "Its interface"; case .info: "Info"; case .logs: "Logs" } }
    var icon: String { switch self { case .general: Ph.identificationCard; case .who: Ph.users; case .dna: Ph.dna; case .models: Ph.brain; case .apps: Ph.squaresFour; case .computer: Ph.desktop; case .interface: Ph.paintBrush; case .info: Ph.info; case .logs: Ph.terminalWindow } }
}

// ---------- general ----------

private struct GeneralPart: View {
    var s: SiliconSpec
    @State private var name = ""
    @State private var about = ""
    @State private var said = false
    @State private var typing: Task<Void, Never>?
    @State private var seed: String?
    @State private var removing = false
    @State private var busy: String?

    var body: some View {
        let state = s.status?.state ?? "stopped", on = state == "running" || state == "starting"
        VStack(alignment: .leading, spacing: 20) {
            Card {
                HStack(spacing: 10) {
                    Circle().fill(state == "running" ? Ui.green.fill : state == "starting" ? Ui.amber.fill : state == "crashed" ? Ui.coral.fill : Ui.track).frame(width: 9, height: 9)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(SiliconWords.state(state)).type(Txt.label)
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
                    FaceTile(seed: s.who.creature, photo: nil, size: 96, pick: { d in Task { await SiliconSave.photo(s.handle, d) } })
                        .overlay(alignment: .top) { if s.pfp != nil { Avatar(s.who, size: 96).allowsHitTesting(false) } }
                    Btn("Another creature", look: .ghost, icon: Ph.shuffle) { seed = Creature.newSeed() }
                    if s.pfp != nil { Btn("Use its creature", look: .ghost) { Task { await SiliconSave.noPhoto(s.handle) } } }
                }
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 5) { Text("Name").type(Txt.small.color(Ui.secondary)); Field($name, "Its name") }
                    VStack(alignment: .leading, spacing: 5) { Text("About").type(Txt.small.color(Ui.secondary)); WritingBox($about, "What is it for?", least: 100) }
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
                    HStack { Btn("Shuffle", look: .secondary, icon: Ph.shuffle) { seed = Creature.newSeed() }; Btn("Use this one", look: .accent) { seed = nil; Task { await SiliconSave.creature(s.handle, x.id) } }.keyboardShortcut(.defaultAction) }
                }
            }
        }
        .beetleSheet(isPresented: $removing) {
            SiliconRemoveSheet(spec: s) { gone in
                removing = false
                if gone { Beetle.nav.closeAll(of: "s:\(s.handle)") }
            }
        }
    }

    struct Seed: Identifiable { var id: String }

    private func act(_ a: String) { busy = a; Task { await SiliconSave.act(s.handle, a); busy = nil } }

    private func later() {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines), a = about.trimmingCharacters(in: .whitespacesAndNewlines)
        let now = Beetle.repo.silicon(s.handle)
        guard !n.isEmpty, n != (now?.displayName ?? "") || a != (now?.description ?? "") else { return }
        typing?.cancel()
        // It goes on being saved if the page is left before then.
        typing = Task {
            try? await Task.sleep(for: .milliseconds(600))
            guard !Task.isCancelled, await SiliconSave.patch(s.handle, .of(["displayName": String(n.prefix(60)), "description": String(a.prefix(400))])) else { return }
            said = true
            try? await Task.sleep(for: .milliseconds(1600))
            said = false
        }
    }
}
