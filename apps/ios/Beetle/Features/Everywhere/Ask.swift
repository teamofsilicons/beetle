import SwiftUI
import Observation
import Speech
import AVFAudio

/// "Ask": a silicon summoned from anywhere on the phone (Siri, the Action button, Control Centre,
/// the lock screen, a widget, Beetle's icon) into a sheet over whatever is open. It is the same chat
/// as in the app, with its whole history, live.
@MainActor
enum Ask {
    /// The silicons that can answer: theirs and those shared with them, newest chat first (not one never deployed).
    static func silicons() -> [RailItem] { Beetle.repo.items.filter { $0.isSilicon && !$0.unfinished } }

    /// Who answers: the one the carbon picked, else the silicon they talked to last.
    static func defaultSilicon() -> RailItem? {
        let all = silicons()
        let picked = Beetle.prefs.askKey
        return all.first { $0.key == picked } ?? all.first
    }

    /// The name to show before the list is loaded (a control, the icon's quick action).
    static func defaultName() -> String? { defaultSilicon()?.title ?? Beetle.prefs.askName }

    static func pick(_ item: RailItem) {
        Beetle.prefs.askKey = item.key
        Beetle.prefs.askName = item.title
        Bridge.save()
    }

    private static var lastLink: (text: String?, at: Date)?
    private static var last: (at: Date, key: String?, text: String?, voice: Bool, send: Bool)?

    /// A `beetle://ask` link was opened (the app's own link routing calls this). `AskHost` reads the
    /// same link for what this cannot carry (voice, which silicon), so one it already took is left alone.
    static func open(text: String? = nil) {
        if let l = lastLink, l.text == text, Date().timeIntervalSince(l.at) < 20 { lastLink = nil; return }
        summon(text: text)
    }

    /// From a control or the Action button; with `voice` it listens at once.
    static func open(voice: Bool) { summon(voice: voice) }

    /// Brings the sheet up (or, when it is up, points it at this). `text` is what is asked about:
    /// with `send` it goes as a message at once (Siri heard it), else the carbon says what to do with it.
    /// `key`: a chat by its key, or with its account (`NamedChat`), which is in use from then on.
    static func summon(key named: String? = nil, text: String? = nil, voice: Bool = false, send: Bool = false) {
        let chat = named.map { NamedChat($0) }
        if named?.hasPrefix("@") == true, let who = chat?.owner { Accounts.shared.during(who) {} }
        var (key, text, voice, send) = (chat?.key, text?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfBlank, voice, send)
        // The same summons arriving twice (a link read in two places) is one.
        if let l = last, Date().timeIntervalSince(l.at) < 0.6 { key = key ?? l.key; text = text ?? l.text; voice = voice || l.voice; send = send || l.send }
        last = (Date(), key, text, voice, send)
        AskPresenter.shared.present(key: key, text: text.map { String($0.prefix(8000)) }, voice: voice, send: send)
    }

    static func close() { AskPresenter.shared.dismiss() }

    /// Links only Ask understands: `beetle://ask?voice=1&key=s:scout&text=…`, and `beetle://web?u=<https link>`
    /// (a silicon's widget that opens a page).
    static func handle(_ url: URL) {
        guard url.scheme == "beetle" else { return }
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func q(_ n: String) -> String? { items.first { $0.name == n }?.value }
        switch url.host {
        case "ask":
            lastLink = (q("text"), Date())
            summon(key: q("key"), text: q("text"), voice: q("voice") == "1")
        case "web":
            if let u = q("u"), u.hasPrefix("https://"), let link = URL(string: u) { UIApplication.shared.open(link) }
        default: break
        }
    }
}

struct AskHost: ViewModifier {
    func body(content: Content) -> some View {
        content.onOpenURL { Ask.handle($0) }
    }
}

// ---------- what the sheet was summoned for ----------

@MainActor
@Observable
final class AskModel {
    enum Stage: Equatable { case loading, signedOut, empty, chat, selection, listening }

    private(set) var stage: Stage = .loading
    /// The chat in the sheet.
    private(set) var key: String?
    /// Each summoning, counted: the chat is made anew for each.
    private(set) var summon = 0
    /// Words from somewhere else, to ask about.
    private(set) var selection: String?
    /// What was heard so far.
    private(set) var heard = ""
    private(set) var sending = false
    var notice: String?
    @ObservationIgnored private var ears: AskEars?
    @ObservationIgnored private var quiet: Task<Void, Never>?
    @ObservationIgnored private var starting: Task<Void, Never>?

    var item: RailItem? { key.flatMap { Beetle.repo.item($0) } }

    func start(key wanted: String?, text: String?, voice: Bool, send: Bool) {
        stopListening()
        starting?.cancel()
        starting = Task {
            guard Beetle.repo.signedIn else { stage = .signedOut; return }
            if key == nil { stage = .loading }
            // The sheet can be the first thing of Beetle's to run since the phone started.
            var tries = 0
            while Beetle.repo.items.isEmpty, !Beetle.repo.railLoaded, tries < 50 {
                try? await Task.sleep(nanoseconds: 150_000_000)
                if Task.isCancelled { return }
                tries += 1
            }
            guard let item = wanted.flatMap({ Beetle.repo.item($0) }).flatMap({ $0.isSilicon && !$0.unfinished ? $0 : nil }) ?? Ask.defaultSilicon() ?? key.flatMap({ Beetle.repo.item($0) }) else {
                stage = .empty
                return
            }
            key = item.key
            selection = nil
            heard = ""
            summon += 1
            if let text, send {
                stage = .chat
                await self.send(text)
            } else if let text {
                selection = text
                stage = .selection
            } else if voice, !Beetle.calls.busy, AskEars.available {
                await listen()
            } else {
                stage = .chat
            }
        }
    }

    func pick(_ item: RailItem) {
        guard item.key != key else { return }
        let wasListening = stage == .listening
        stopListening()
        key = item.key
        summon += 1
        Ask.pick(item)
        Feel.tick()
        if wasListening { Task { await listen() } }
    }

    /// Sends `text` as a message of the chat, which then shows it and the answer as it comes.
    func send(_ text: String) async {
        guard let item, !text.isBlank, !sending else { return }
        sending = true
        Feel.send()
        Working.expect(key: item.key, title: item.name, who: item.who, of: Beetle.repo.owner)
        await Outbox.send(key: item.key, text: text)
        sending = false
        selection = nil
        heard = ""
        withAnimation(.snappy(duration: 0.3)) { stage = .chat }
    }

    /// A question about the words the sheet was opened with: they go under it, quoted.
    func ask(_ words: String) {
        guard let sel = selection else { return }
        let quoted = sel.split(separator: "\n", omittingEmptySubsequences: false).map { "> \($0)" }.joined(separator: "\n")
        Task { await send(words.trimmingCharacters(in: .whitespacesAndNewlines) + "\n\n" + quoted) }
    }

    // ---------- speaking ----------

    /// Dictation, as an assistant listens: the words show as they are heard, and go as a message of
    /// the chat when the carbon stops speaking.
    func listen() async {
        let ears = AskEars()
        guard await ears.permitted() else {
            stage = .chat
            notice = "Beetle may not use the microphone. You can type instead."
            return
        }
        heard = ""
        do {
            try ears.start { [weak self] text, final in
                guard let self, self.ears === ears else { return }
                self.heard = text
                self.quiet?.cancel()
                if final { self.spoken() } else if !text.isBlank {
                    // No more words for a moment: that was the question.
                    self.quiet = Task {
                        try? await Task.sleep(nanoseconds: 1_700_000_000)
                        if !Task.isCancelled { self.spoken() }
                    }
                }
            } failed: { [weak self] in
                guard let self, self.ears === ears else { return }
                let had = self.heard
                self.stopListening()
                if had.isBlank { self.stage = .chat; self.notice = "Couldn’t hear that. Try again, or type." } else { self.spoken(had) }
            }
        } catch {
            stage = .chat
            notice = "The microphone isn’t free right now."
            return
        }
        self.ears = ears
        withAnimation(.snappy(duration: 0.3)) { stage = .listening }
        Feel.tick()
    }

    private func spoken(_ text: String? = nil) {
        let words = (text ?? heard).trimmingCharacters(in: .whitespacesAndNewlines)
        stopListening()
        if words.isEmpty { stage = .chat; return }
        heard = words
        Task { await send(words) }
    }

    /// Sends what was heard so far.
    func sendHeard() { spoken() }

    /// Stops hearing, to type instead.
    func typeInstead() {
        stopListening()
        heard = ""
        withAnimation(.snappy(duration: 0.3)) { stage = .chat }
    }

    func stopListening() {
        quiet?.cancel()
        ears?.stop()
        ears = nil
    }

    func closed() {
        starting?.cancel()
        stopListening()
    }
}

/// The microphone and the phone's own speech recognition (on the phone itself where it can).
final class AskEars: @unchecked Sendable {
    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private let recognizer = SFSpeechRecognizer()
    private var stopped = false

    static var available: Bool { SFSpeechRecognizer()?.isAvailable == true }

    func permitted() async -> Bool {
        let speech = await withCheckedContinuation { (c: CheckedContinuation<Bool, Never>) in
            SFSpeechRecognizer.requestAuthorization { status in c.resume(returning: status == .authorized) }
        }
        guard speech else { return false }
        return await AVAudioApplication.requestRecordPermission()
    }

    func start(heard: @escaping @MainActor (String, Bool) -> Void, failed: @escaping @MainActor () -> Void) throws {
        guard let recognizer, recognizer.isAvailable else { throw ApiError.unreachable }
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.record, mode: .measurement, options: [.duckOthers])
        try session.setActive(true, options: .notifyOthersOnDeactivation)
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        req.addsPunctuation = true
        if recognizer.supportsOnDeviceRecognition { req.requiresOnDeviceRecognition = true }
        request = req
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw ApiError.unreachable }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in req.append(buffer) }
        engine.prepare()
        try engine.start()
        task = recognizer.recognitionTask(with: req) { [weak self] result, error in
            let text = result?.bestTranscription.formattedString
            let final = result?.isFinal ?? false
            let broke = error != nil
            Task { @MainActor in
                guard let self, !self.stopped else { return }
                if let text { heard(text, final) }
                if broke && !final { failed() }
            }
        }
    }

    func stop() {
        guard !stopped else { return }
        stopped = true
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        request?.endAudio()
        task?.cancel()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}

// ---------- the sheet ----------

/// Shows the sheet in a window of its own, so it comes up over whatever is open: a page, another
/// sheet, a call.
@MainActor
final class AskPresenter: NSObject, UISheetPresentationControllerDelegate {
    static let shared = AskPresenter()
    let model = AskModel()
    private var window: UIWindow?
    private var host: UIViewController?
    private var waiting: Task<Void, Never>?
    private var keyboard: NSObjectProtocol?

    func present(key: String?, text: String?, voice: Bool, send: Bool) {
        model.start(key: key, text: text, voice: voice, send: send)
        guard window == nil else { fit(animated: true); return }
        waiting?.cancel()
        waiting = Task {
            // Summoned as the app starts: its window may not be there yet.
            for _ in 0..<40 {
                if let scene = Self.scene() { show(in: scene); return }
                try? await Task.sleep(nanoseconds: 100_000_000)
                if Task.isCancelled { return }
            }
        }
    }

    private static func scene() -> UIWindowScene? {
        Windows.inUse.flatMap { Windows.shows($0.activationState) ? $0 : nil }
    }

    private func show(in scene: UIWindowScene) {
        guard window == nil else { return }
        let w = UIWindow(windowScene: scene)
        w.windowLevel = .normal + 1
        w.backgroundColor = .clear
        w.overrideUserInterfaceStyle = .light
        let root = UIViewController()
        root.view.backgroundColor = .clear
        w.rootViewController = root
        w.makeKeyAndVisible()
        window = w

        let sheet = UIHostingController(rootView: AskSheetView(model: model).tint(Ui.accent))
        sheet.view.backgroundColor = UIColor(Ui.background)
        // A sheet from the bottom where the window is narrow (a phone, a folded phone, a slim iPad
        // window); a card in the middle where it is wide (an iPad, an unfolded phone).
        sheet.modalPresentationStyle = .formSheet
        sheet.preferredContentSize = CGSize(width: 560, height: 720)
        if let s = sheet.sheetPresentationController {
            s.prefersGrabberVisible = true
            s.preferredCornerRadius = 28
            s.prefersScrollingExpandsWhenScrolledToEdge = false
            s.prefersEdgeAttachedInCompactHeight = true
            s.widthFollowsPreferredContentSizeWhenEdgeAttached = true
            s.delegate = self
        }
        host = sheet
        fit(animated: false)
        root.present(sheet, animated: true)
        track()
        // With the keyboard up the chat takes the whole height, as it does everywhere.
        keyboard = NotificationCenter.default.addObserver(forName: UIResponder.keyboardWillShowNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in
                guard let self, self.model.stage == .chat || self.model.stage == .selection, let s = self.host?.sheetPresentationController else { return }
                s.animateChanges { s.selectedDetentIdentifier = .large }
            }
        }
    }

    /// The sheet is as tall as what it holds: a line and a button, a question being heard, or the chat.
    private func fit(animated: Bool) {
        guard let s = host?.sheetPresentationController else { return }
        let tall = UISheetPresentationController.Detent.custom(identifier: .init("tall")) { $0.maximumDetentValue * 0.84 }
        let detents: [UISheetPresentationController.Detent]
        switch model.stage {
        case .loading, .signedOut, .empty: detents = [.custom(identifier: .init("note")) { _ in 230 }]
        case .listening: detents = [.custom(identifier: .init("ear")) { _ in 380 }]
        case .selection: detents = [.custom(identifier: .init("words")) { _ in 430 }, .large()]
        case .chat: detents = [tall, .large()]
        }
        let apply = {
            s.detents = detents
            if !detents.contains(where: { $0.identifier == s.selectedDetentIdentifier }) { s.selectedDetentIdentifier = detents.first?.identifier }
        }
        if animated { s.animateChanges(apply) } else { apply() }
    }

    private func track() {
        withObservationTracking { _ = model.stage } onChange: { [weak self] in
            Task { @MainActor in
                guard let self, self.window != nil else { return }
                self.fit(animated: true)
                self.track()
            }
        }
    }

    func dismiss(then: (() -> Void)? = nil) {
        waiting?.cancel()
        guard let root = window?.rootViewController else { then?(); return }
        root.dismiss(animated: true) { [weak self] in
            self?.gone()
            then?()
        }
    }

    nonisolated func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        Task { @MainActor in self.gone() }
    }

    private func gone() {
        model.closed()
        if let keyboard { NotificationCenter.default.removeObserver(keyboard) }
        keyboard = nil
        host = nil
        window?.isHidden = true
        window = nil
        // The app's own window takes the keyboard again.
        Windows.inUse?.windows.first { !$0.isHidden && $0.windowLevel == .normal }?.makeKey()
    }
}

private let quickAsks = ["Explain this", "Summarize this", "What should I reply?", "Translate to English"]

struct AskSheetView: View {
    @Bindable var model: AskModel
    private var repo = Beetle.repo

    init(model: AskModel) { self.model = model }

    var body: some View {
        VStack(spacing: 0) {
            switch model.stage {
            case .signedOut:
                note("Sign in to Beetle first", "Then any of your silicons can be asked from here.") { Btn("Open Beetle", look: .primary) { Ask.close() } }
            case .loading:
                Dots().frame(maxWidth: .infinity, maxHeight: .infinity)
            case .empty:
                note("No silicons yet", "Make one in Beetle, or open a silicon someone shared with you.") {
                    Btn("Make a silicon", look: .secondary) { AskPresenter.shared.dismiss { Beetle.nav.go(.newSilicon(resume: nil)) } }
                }
            case .listening:
                who
                AskListening(model: model)
            case .selection:
                who
                AskAbout(model: model)
            case .chat:
                who
                if let key = model.key {
                    NavigationStack {
                        ChatScreen(key: key, sheet: true)
                    }
                    .id("\(key)#\(model.summon)")
                    .transition(.opacity)
                }
            }
        }
        .frame(maxWidth: model.stage == .chat ? .infinity : 640, maxHeight: .infinity, alignment: .top)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(Ui.background)
        .overlay(alignment: .top) {
            if let notice = model.notice {
                Text(notice).type(Txt.small.color(.white)).padding(.horizontal, 14).padding(.vertical, 9)
                    .background(Ui.primary.opacity(0.94), in: Shapes.container).padding(.top, 58)
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .task { try? await Task.sleep(nanoseconds: 3_200_000_000); withAnimation { model.notice = nil } }
            }
        }
        .animation(.snappy(duration: 0.28), value: model.notice)
    }

    /// Who is asked: the silicons as faces, the one in the sheet ringed; and the way into the whole app.
    private var who: some View {
        let silicons = Ask.silicons()
        return HStack(spacing: 0) {
            if silicons.count > 1 {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(silicons) { item in
                            let on = item.key == model.key
                            Button { model.pick(item) } label: {
                                Avatar(item.who, size: 32)
                                    .overlay { AvatarRim(out: 2).stroke(on ? Ui.accent : .clear, lineWidth: 2) }
                                    .padding(3)
                                    .scaleEffect(on ? 1 : 0.92)
                                    .opacity(on ? 1 : 0.7)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("Ask \(item.name)")
                            .accessibilityAddTraits(on ? .isSelected : [])
                        }
                    }
                    .padding(.leading, 14).padding(.trailing, 6)
                    .animation(.snappy(duration: 0.25), value: model.key)
                }
            } else if let item = model.item {
                HStack(spacing: 9) {
                    Avatar(item.who, size: 30)
                    Text("Ask \(item.name)").type(Txt.label).lineLimit(1)
                }
                .padding(.leading, 16)
                Spacer(minLength: 0)
            } else {
                Spacer(minLength: 0)
            }
            if let key = model.key {
                IconBtn(Ph.arrowsOutSimple, "Open in Beetle", tint: Ui.textMuted) {
                    AskPresenter.shared.dismiss { Beetle.nav.openChat(key) }
                }
                .padding(.trailing, 6)
            }
        }
        .frame(height: 46)
        .padding(.top, 14)
    }

    private func note<A: View>(_ title: String, _ text: String, @ViewBuilder action: () -> A) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(title).type(Txt.title)
            Text(text).type(Txt.small).padding(.top, 4).padding(.bottom, 16)
            action()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 22).padding(.top, 34)
    }
}

/// Hearing the carbon: a breathing microphone, the words as they come, and a way to type instead.
private struct AskListening: View {
    var model: AskModel
    @State private var breathe = false

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                Text(model.heard.isBlank ? "Listening…" : model.heard)
                    .type(Txt.heading.weight(model.heard.isBlank ? 500 : 550).color(model.heard.isBlank ? Ui.faint : Ui.ink))
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                    .padding(.horizontal, 24).padding(.top, 18)
                    .contentTransition(.interpolate)
                    .animation(.snappy(duration: 0.2), value: model.heard)
            }
            .defaultScrollAnchor(.bottom)
            .scrollBounceBehavior(.basedOnSize)
            Spacer(minLength: 8)
            HStack(spacing: 28) {
                IconBtn(Ph.keyboard, "Type instead", tint: Ui.secondary, size: 48, background: Ui.muted) { model.typeInstead() }
                ZStack {
                    Circle().fill(Ui.accentSubtle).frame(width: 84, height: 84).scaleEffect(breathe ? 1.22 : 0.96)
                    Circle().fill(Ui.accent).frame(width: 64, height: 64)
                    PhIcon(Ph.microphone, size: 28, tint: .white)
                }
                .accessibilityLabel("Listening")
                IconBtn(Ph.arrowUp, "Send", tint: model.heard.isBlank ? Ui.faint : .white, size: 48, background: model.heard.isBlank ? Ui.muted : Ui.primary) { model.sendHeard() }
                    .disabled(model.heard.isBlank || model.sending)
            }
            .padding(.bottom, 26)
        }
        .onAppear { withAnimation(.easeInOut(duration: 0.75).repeatForever(autoreverses: true)) { breathe = true } }
    }
}

/// A chip that darkens under the finger, in its own shape.
private struct ChipPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.background(configuration.isPressed ? Ui.pressed : .clear, in: Shapes.control)
    }
}

/// Words from somewhere else: what to ask about them, in one tap or in the carbon's own words.
private struct AskAbout: View {
    var model: AskModel
    @State private var words = ""
    @State private var box = ChatFocus()

    private func send() { if !words.isBlank, !model.sending { model.ask(words) } }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ScrollView {
                Text(model.selection ?? "").type(Txt.body.color(Ui.secondary)).lineLimit(8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.leading, 12)
                    .overlay(alignment: .leading) { Capsule().fill(Ui.borderStrong).frame(width: 3) }
                    .padding(.horizontal, 18).padding(.top, 10)
            }
            .scrollBounceBehavior(.basedOnSize)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 7) {
                    ForEach(quickAsks, id: \.self) { q in
                        Button { model.ask(q) } label: {
                            Text(q).type(Txt.small.color(Ui.ink).weight(500)).padding(.horizontal, 13).frame(height: 36)
                                .overlay { Shapes.control.strokeBorder(Ui.border, lineWidth: 1) }
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(ChipPress())
                    }
                }
                .padding(.horizontal, 16)
            }
            .padding(.vertical, 10)
            .disabled(model.sending)
            HStack(alignment: .bottom, spacing: 6) {
                ZStack(alignment: .leading) {
                    if words.isEmpty { Text("Ask about this…").type(Txt.bubble.color(Ui.faint)).lineLimit(1).allowsHitTesting(false).accessibilityHidden(true) }
                    ChatInput(text: words, cursor: (words as NSString).length, rev: 0, lines: 4, focus: box, onEdit: { words = $0.text }, onSend: send)
                }
                .frame(minHeight: ChatBox.side)
                .padding(.horizontal, 14)
                .background(Ui.muted, in: ChatBox.shape)
                .clipShape(ChatBox.shape)
                ChatBoxButton(Ph.arrowUp, "Send", tint: .white, fill: words.isBlank ? Ui.faint : Ui.accent, action: send)
                    .disabled(words.isBlank || model.sending)
            }
            .padding(.horizontal, 14).padding(.bottom, 12)
        }
    }
}
