import SwiftUI
import PhotosUI

/// Making a silicon: who it is, then its steps as it is made. With `resume`, a look at one that was
/// made and never deployed.
struct NewSiliconScreen: View {
    var resume: String?
    @State private var m: CreateModel
    @Environment(\.openURL) private var openURL

    init(resume: String?) {
        self.resume = resume
        _m = State(initialValue: CreateModel.current(resume: resume))
    }

    /// While it deploys the page stays.
    private var still: Bool { m.deploying || m.done != nil }

    var body: some View {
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
                CreateWhoPage(m: m).transition(.asymmetric(insertion: .move(edge: .leading), removal: .move(edge: .leading)).combined(with: .opacity))
            } else {
                CreateReviewPage(m: m).transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .trailing)).combined(with: .opacity))
            }
        }
        .animation(.snappy(duration: 0.32), value: m.page)
        .navigationTitle(m.page == 1 ? "New silicon" : m.resume == nil ? m.name : "Review")
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(still)
        .task { if m.resume != nil && m.spec == nil { await m.load() } }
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
            CreateApprovalSheet(a: a, onAgain: { m.beginApproval() }, onClose: { m.closeApproval() }) { link in
                if let u = URL(string: link) { openURL(u) }
            }
        }
    }
}

// ---------- who it is ----------

private struct CreateWhoPage: View {
    var m: CreateModel
    @State private var picked: PhotosPickerItem?
    @FocusState private var focus: Box?
    private enum Box { case name, id, about }

    var body: some View { ScrollViewReader { page($0) } }

    private func page(_ proxy: ScrollViewProxy) -> some View {
        ScrollView {
            VStack(spacing: 0) {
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
                        .autocorrectionDisabled()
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
                // A mistake in a part of Advanced is said there.
                if let text = m.problem, m.wrong == nil {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(text).type(Txt.body.color(Ui.coral.ink))
                        if m.needsHome { Btn("Set up your Home", look: .secondary, icon: Ph.desktop) { Beetle.nav.go(.homeSetup) } }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).padding(12).background(Ui.coral.tint, in: Shapes.container).padding(.top, 16)
                }
                if m.advancedOpen { CreateAdvanced(m: m).padding(.top, 26).transition(.opacity) }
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
                        Image(uiImage: photo).resizable().scaledToFill().transition(.scale(scale: 0.82).combined(with: .opacity))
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
                    ListRow("Apps", trailing: { fact("The usual ones") })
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
                        Btn("Set up your Home", look: .secondary, icon: Ph.desktop) { Beetle.nav.go(.homeSetup) }.padding(.top, 10)
                    }
                }
            }
            .padding(.horizontal, 18).padding(.bottom, 16)
            .animation(.snappy(duration: 0.3), value: m.steps.isEmpty)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            Group {
                if m.failed {
                    Btn("Try again", look: .primary, icon: Ph.arrowClockwise, big: true, stretch: true) { Feel.tap(); m.deploy() }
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
            Image(uiImage: photo).resizable().scaledToFill()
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

private struct CreateStepRow: View {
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

private struct CreateApprovalSheet: View {
    var a: CreateApproval
    var onAgain: () -> Void
    var onClose: () -> Void
    var onOpen: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("One more approval").type(Txt.title)
            if let problem = a.problem {
                Text(problem).type(Txt.body.color(Ui.danger))
                HStack(spacing: 8) {
                    Btn("Start again", look: .primary, action: onAgain)
                    Btn("Close", look: .secondary, action: onClose)
                }
            } else if let code = a.code {
                Text("Making and managing your silicons needs your approval on Silicon Accounts, once. Check the code there matches.")
                    .type(Txt.body.color(Ui.secondary))
                Text(code).type(Txt.mono.size(24, line: 30)).tracking(3)
                    .frame(maxWidth: .infinity).padding(.vertical, 16)
                    .background(Ui.muted, in: Shapes.container)
                    .textSelection(.enabled)
                    .accessibilityLabel("Code \(code.map(String.init).joined(separator: " "))")
                Btn("Open Silicon Accounts", look: .primary, icon: Ph.arrowSquareOut, big: true, stretch: true) { if let l = a.link { onOpen(l) } }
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
