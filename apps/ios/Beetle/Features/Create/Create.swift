import SwiftUI
import PhotosUI

/// Making a silicon: who it is, then its steps as it is made. With `resume`, a look at one that was
/// made and never deployed.
struct NewSiliconScreen: View {
    var resume: String?
    @State private var m: CreateModel
    @State private var bringing = false
    @State private var again = false
    /// Their Home comes before their first silicon.
    @State private var homeFirst = false
    private var repo: Repo { Beetle.repo }

    init(resume: String?) {
        self.resume = resume
        _m = State(initialValue: CreateModel.current(resume: resume))
    }

    /// While it deploys the page stays.
    private var still: Bool { m.deploying || m.done != nil }

    /// Nothing of it is made yet, and nothing of it is being finished.
    private var new: Bool { m.resume == nil && m.spec == nil }

    var body: some View {
        Group {
            if new, m.asked || repo.me?.can.make == false && repo.me?.can.ask == true {
                ScrollView {
                    AskSiliconForm(list: { Beetle.nav.reset(); Beetle.nav.org(OrgRoute(.silicons)) }, back: { Beetle.nav.reset() }).padding(.horizontal, 18).padding(.vertical, 16)
                }
                .scrollDismissesKeyboard(.interactively).background(Ui.background)
                .navigationTitle(AskSilicon.now.asked == nil ? "Ask for a silicon" : "").navigationBarTitleDisplayMode(.inline)
            } else if new, homeFirst {
                if repo.me?.can.configure == true { HomeScreen { Task { await repo.loadMe() }; withAnimation(.snappy(duration: 0.28)) { homeFirst = false } } }
                else { HomeNotReady().padding(.top, 60).frame(maxHeight: .infinity, alignment: .top).frame(maxWidth: .infinity).background(Ui.background).navigationTitle("New silicon").navigationBarTitleDisplayMode(.inline) }
            } else { making }
        }
        .onChange(of: repo.homeFirst, initial: true) { if repo.homeFirst { homeFirst = true } }
    }

    private var making: some View {
        ZStack {
            Ui.background.ignoresSafeArea()
            if m.loading {
                Dots()
            } else if m.resume != nil && m.spec == nil {
                Empty(Ph.warningCircle, "It can’t be read right now", m.loadProblem) {
                    Btn("Try again", look: .secondary) { Task { await m.load() } }
                }
                .padding(.top, 40).frame(maxHeight: .infinity, alignment: .top)
            } else if m.page == 1 {
                CreateWhoPage(m: m, bring: { bringing = true }).transition(.asymmetric(insertion: .move(edge: .leading), removal: .move(edge: .leading)).combined(with: .opacity))
            } else {
                CreateReviewPage(m: m).transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .trailing)).combined(with: .opacity))
            }
        }
        .animation(.snappy(duration: 0.32), value: m.page)
        .navigationTitle(m.page == 1 ? "New silicon" : m.resume == nil ? m.name : "Review")
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(still)
        .task { if m.resume != nil && m.spec == nil { await m.load() } }
        .toolbar {
            if m.page == 1, m.changed { ToolbarItem(placement: .topBarTrailing) { Button("Start over") { again = true }.tint(Ui.accent) } }
        }
        .confirmationDialog("Start over?", isPresented: $again, titleVisibility: .visible) {
            Button("Start over", role: .destructive) { CreateModel.forget(); withAnimation(.snappy(duration: 0.25)) { m = CreateModel.current(resume: nil) } }
            Button("Cancel", role: .cancel) {}
        } message: { Text("What you wrote and chose here goes.") }
        .onAppear { if BringSilicon.wanted { BringSilicon.wanted = false; bringing = true } }
        .sheet(isPresented: $bringing) {
            BringSilicon { s in
                bringing = false
                guard let s else { return }
                // One that ran here already starts again with its key. Another is looked over first.
                if s.stage == "deployed" { m.bring(s) } else { Beetle.nav.close(.newSilicon(resume: nil)); Beetle.nav.go(.newSilicon(resume: s.handle)) }
            }
        }
        .onChange(of: SiliconAsks.shared.filled) { if m.resume == nil { m = CreateModel.current(resume: nil) } }
        .onChange(of: m.notice) { _, n in
            guard let n else { return }
            Toast.show(n)
            m.notice = nil
        }
        // Live: its chat opens, with the list already knowing it.
        .onChange(of: m.done?.handle) { _, handle in
            guard let handle, let s = m.done else { return }
            Feel.success()
            Task {
                await Beetle.repo.loadRail()
                Task { await Beetle.repo.loadSilicons() }
                try? await Task.sleep(nanoseconds: 350_000_000)          // the last tick is seen before the page turns
                Toast.show(m.missed ?? "\(s.name) is live. Say hello.")
                Beetle.nav.openChat("s:\(handle)")
            }
        }
        // One that was deployed meanwhile (from a computer, say) has nothing left to finish here.
        .onChange(of: m.spec?.stage) { _, stage in
            if m.resume != nil, stage == "deployed", !m.deploying, m.done == nil, let h = m.spec?.handle { Beetle.nav.openChat("s:\(h)") }
        }
        .beetleSheet(item: Binding(get: { m.approval }, set: { if $0 == nil { m.closeApproval() } })) { a in
            CreateApprovalSheet(m: m, a: a)
        }
    }
}

// ---------- who it is ----------

private struct CreateWhoPage: View {
    var m: CreateModel
    var bring: () -> Void
    @State private var picked: PhotosPickerItem?
    @FocusState private var focus: Box?
    private enum Box { case name, id, about }

    var body: some View { ScrollViewReader { page($0) } }

    private func page(_ proxy: ScrollViewProxy) -> some View {
        ScrollView {
            VStack(spacing: 0) {
                if Beetle.repo.firstSilicon { FirstSteps(at: 2).padding(.top, 14) }
                if let org = m.org { Text(verbatim: "It belongs to \(org.name).").type(Txt.small).padding(.top, 12) }
                if let by = m.request?.by {
                    HStack(spacing: 8) {
                        Text(verbatim: "\(by) asked for this one. Change what you like, then create it.").type(Txt.small).frame(maxWidth: .infinity, alignment: .leading)
                        Button("Start an empty one") { SiliconAsks.shared.startEmpty() }.font(Txt.small.font).foregroundStyle(Ui.accent)
                    }
                    .padding(.top, 14)
                }
                picture.padding(.top, 20)
                CreateLabeled("Name") {
                    CreateInput(text: Binding(get: { m.name }, set: { m.named($0) }), placeholder: "Pebble")
                        .textInputAutocapitalization(.words)
                        .submitLabel(.next)
                        .focused($focus, equals: .name)
                        .onSubmit { focus = m.idOpen ? .id : .about }
                }
                .padding(.top, 18)
                if m.idOpen { CreateLabeled("Id") {
                    CreateInput(text: Binding(get: { m.handle }, set: { m.handled($0) }), placeholder: "pebble", prefix: "si:")
                        .textInputAutocapitalization(.never)
                        .keyboardType(.asciiCapable)
                        .submitLabel(.next)
                        .focused($focus, equals: .id)
                        .onSubmit { focus = .about }
                } }
                // Its id comes from its name: a line to read, and a way to another.
                HStack(spacing: 8) {
                    Text(m.hint).type(Txt.small.color(m.hintTone == .bad ? Ui.danger : Ui.textMuted)).frame(maxWidth: .infinity, alignment: .leading)
                    if !m.idOpen, !m.handle.isEmpty {
                        Button("Change") { withAnimation(.snappy(duration: 0.2)) { m.idOpen = true }; focus = .id }.font(Txt.small.font).foregroundStyle(Ui.accent).accessibilityLabel("Change its id")
                    }
                }
                .padding(.leading, 2).padding(.top, 6)
                CreateLabeled("What is it for?") {
                    CreateInput(text: Binding(get: { m.about }, set: { m.described($0) }), placeholder: "Helps me plan my week and keeps track of what I promised people.", lines: 3)
                        .textInputAutocapitalization(.sentences)
                        .focused($focus, equals: .about)
                }
                if m.org != nil { UseField(name: m.name, use: Binding { m.use } set: { m.use = $0 }).padding(.top, 20) }
                // A mistake in a part of Advanced is said there.
                if let text = m.problem, m.wrong == nil {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(text).type(Txt.body.color(Ui.coral.ink))
                        if m.needsHome { Btn("Connect an AI account", look: .secondary, icon: Ph.houseSimple) { Beetle.nav.home() } }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).padding(12).background(Ui.coral.tint, in: Shapes.container).padding(.top, 16)
                }
                if m.advancedOpen { CreateAdvanced(m: m).padding(.top, 26).transition(.opacity) }
                Btn("Bring one you already have", look: .ghost, icon: Ph.arrowSquareIn) { focus = nil; Feel.tap(); bring() }.padding(.top, 22)
            }
            .padding(.horizontal, 18).padding(.bottom, 16)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            HStack(spacing: 10) {
                Btn("Advanced", look: .ghost, icon: m.advancedOpen ? Ph.caretUp : Ph.caretDown, big: true) {
                    Feel.tick()
                    focus = nil
                    withAnimation(.snappy(duration: 0.28)) { m.advancedOpen.toggle() }
                }
                Btn("Create", look: .primary, big: true, stretch: true) {
                    Feel.send()
                    focus = nil
                    m.create()
                }
                .disabled(!m.canContinue)
            }
            .padding(.horizontal, 18).padding(.vertical, 12)
            .frame(maxWidth: 680).frame(maxWidth: .infinity)
            .background(Ui.background)
        }
        .task(id: m.advancedOpen) { if m.advancedOpen { await m.loadAdvanced() } }
        // Refused over a part of Advanced: that part, in view.
        .task(id: m.wrong) {
            guard let part = m.wrong else { return }
            try? await Task.sleep(for: .milliseconds(350))
            withAnimation(.snappy(duration: 0.3)) { proxy.scrollTo(part, anchor: .top) }
        }
        .onChange(of: picked) { _, item in
            guard let item else { return }
            picked = nil
            Task { m.pick(try? await item.loadTransferable(type: Data.self)) }
        }
    }

    /// Its picture: the creature it will have, another one with a tap, or a photo.
    private var picture: some View {
        ZStack(alignment: .top) {
            Button { m.shuffle() } label: {
                ZStack {
                    if let photo = m.photo {
                        Image(native: photo).resizable().scaledToFill().transition(.scale(scale: 0.82).combined(with: .opacity))
                    } else {
                        CreatureFace(seed: m.seed).id(m.seed).transition(.scale(scale: 0.82).combined(with: .opacity))
                    }
                }
                .frame(width: 112, height: 112)
                .clipShape(Shapes.avatar)
                .overlay { Shapes.avatar.strokeBorder(Ui.ink.opacity(0.09), lineWidth: 1) }
                .animation(.spring(response: 0.32, dampingFraction: 0.6), value: m.seed)
                .animation(.spring(response: 0.32, dampingFraction: 0.6), value: m.photo == nil)
            }
            .buttonStyle(CreatePicturePress())
            .accessibilityLabel(m.photo == nil ? "Its picture. Tap for another." : "Its photo. Tap to go back to its creature.")
            HStack {
                PhotosPicker(selection: $picked, matching: .images, photoLibrary: .shared()) {
                    PhIcon(Ph.camera, size: 19, tint: Ui.soft).frame(width: 38, height: 38)
                }
                .buttonStyle(CreateRoundTool())
                .accessibilityLabel("Choose a photo")
                Spacer()
                Button { m.shuffle() } label: { PhIcon(Ph.shuffle, size: 19, tint: Ui.soft).frame(width: 38, height: 38) }
                    .buttonStyle(CreateRoundTool())
                    .accessibilityLabel("Another picture")
            }
            .frame(width: 132)
            .padding(.top, 86)
        }
        .frame(width: 132, height: 124)
    }
}

private struct CreatePicturePress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.94 : 1)
            .animation(.spring(response: 0.25, dampingFraction: 0.6), value: configuration.isPressed)
    }
}

private struct CreateRoundTool: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(configuration.isPressed ? Ui.pressed : Ui.background, in: Circle())
            .overlay { Circle().strokeBorder(Ui.border, lineWidth: 1) }
            .contentShape(Circle())
            .scaleEffect(configuration.isPressed ? 0.94 : 1)
            .animation(.snappy(duration: 0.15), value: configuration.isPressed)
    }
}

private struct CreateLabeled<Content: View>: View {
    var label: String
    @ViewBuilder var content: () -> Content

    init(_ label: String, @ViewBuilder content: @escaping () -> Content) { self.label = label; self.content = content }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(label).type(Txt.small.color(Ui.secondary)).padding(.leading, 2).padding(.bottom, 6)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 14)
    }
}

/// Silicon UI's text box: a muted squircle; with `prefix` the part of the value that is always there.
private struct CreateInput: View {
    @Binding var text: String
    var placeholder: String
    var prefix: String?
    var lines = 1

    var body: some View {
        HStack(alignment: lines > 1 ? .top : .center, spacing: 0) {
            if let prefix { Text(prefix).type(Txt.body.color(Ui.textMuted)) }
            TextField("", text: $text, prompt: Text(placeholder).foregroundStyle(Ui.faint), axis: lines > 1 ? .vertical : .horizontal)
                .lineLimit(lines > 1 ? lines...8 : 1...1)
                .type(Txt.body)
                .tint(Ui.accent)
                .autocorrectionDisabled()
        }
        .padding(.horizontal, 12).padding(.vertical, 11)
        .frame(minHeight: 44)
        .background(Ui.muted, in: Shapes.control)
    }
}

// ---------- a look at it, and its deploy ----------

private struct CreateReviewPage: View {
    var m: CreateModel
    private var repo = Beetle.repo

    init(m: CreateModel) { self.m = m }

    private var name: String { m.spec?.name ?? m.name }
    private var id: String { m.spec?.id.nilIfBlank ?? "si:\(m.handle)" }
    private var about: String { m.spec?.description ?? m.about }
    private var accounts: [String] {
        var seen: [String] = []
        for p in repo.home?.providers ?? [] {
            for a in p.accounts where a.connected {
                let n = a.name.isBlank ? p.name : a.name
                if !seen.contains(n) { seen.append(n) }
            }
        }
        return seen
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 14) {
                    face.frame(width: 72, height: 72).clipShape(Shapes.avatar).overlay { Shapes.avatar.strokeBorder(Ui.ink.opacity(0.09), lineWidth: 1) }
                    VStack(alignment: .leading, spacing: 0) {
                        Text(name).type(Txt.heading).lineLimit(2)
                        Text(id).type(Txt.small)
                    }
                    Spacer(minLength: 0)
                }
                .padding(.top, 20)
                .accessibilityElement(children: .combine)
                if !about.isBlank { Text(about).type(Txt.body.color(Ui.secondary)).padding(.top, 12) }
                if m.resume != nil { Card {
                    if let spec = m.spec { ReviewApps(spec: spec).disabled(m.deploying) }
                    ListRow("Thinks with", trailing: { fact(accounts.isEmpty ? "The accounts in your Home" : accounts.joined(separator: ", ")) })
                    ListRow("Custodian", divider: false, trailing: { fact("You") })
                }
                .padding(.top, 18) }
                if !m.steps.isEmpty {
                    VStack(spacing: 0) { ForEach(m.steps) { CreateStepRow(step: $0) } }
                        .padding(.top, 18)
                        .transition(.opacity.combined(with: .move(edge: .bottom)))
                }
                if let text = m.problem {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(text).type(Txt.body.color(Ui.coral.ink))
                        ForEach(m.issues, id: \.self) { Text($0).type(Txt.small.color(Ui.coral.ink)) }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(12)
                    .background(Ui.coral.tint, in: Shapes.container)
                    .padding(.top, 12)
                    .transition(.opacity.combined(with: .scale(scale: 0.97)))
                    if m.needsHome {
                        Btn("Connect an AI account", look: .secondary, icon: Ph.houseSimple) { Beetle.nav.home() }.padding(.top, 10)
                    }
                }
            }
            .padding(.horizontal, 18).padding(.bottom, 16)
            .animation(.snappy(duration: 0.3), value: m.steps.isEmpty)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            Group {
                if m.failed {
                    VStack(spacing: 8) {
                        Btn("Try again", look: .primary, icon: Ph.arrowClockwise, big: true, stretch: true) { Feel.tap(); m.deploy() }
                        if m.unfinished && m.spec == nil { Btn("Change who it is", look: .ghost, stretch: true) { m.edit() } }
                    }
                } else if m.resume != nil {
                    Btn("Deploy", look: .primary, icon: Ph.rocketLaunch, busy: m.deploying || m.done != nil, big: true, stretch: true) { Feel.send(); m.deploy() }
                }
            }
            .padding(.horizontal, 18).padding(.vertical, 12)
            .frame(maxWidth: 680).frame(maxWidth: .infinity)
            .background(Ui.background)
        }
        .task { if repo.home == nil { await repo.loadHome() } }
    }

    @ViewBuilder private var face: some View {
        if let photo = m.photo {
            Image(native: photo).resizable().scaledToFill()
        } else if m.resume != nil, let spec = m.spec {
            // One made earlier has its account's picture; a new one the creature picked for it,
            // which is the one its account gets.
            Avatar(spec.who, size: 72)
        } else {
            CreatureFace(seed: m.seed)
        }
    }

    private func fact(_ text: String) -> some View {
        Text(text).type(Txt.body.color(Ui.textMuted)).lineLimit(2).multilineTextAlignment(.trailing).frame(maxWidth: 190, alignment: .trailing)
    }
}
