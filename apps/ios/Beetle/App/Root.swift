import SwiftUI
import AuthenticationServices
import CryptoKit

/// The app's one window: signing in, then the list of chats with each page on top of it.
struct Root: View {
    private var repo = Beetle.repo
    @Bindable private var nav = Beetle.nav
    private var flow = SignInFlow.shared
    @State private var loading = false
    @State private var failed: String?
    @State private var setupLater = Beetle.prefs.homeSetupLater
    /// Wide enough for the list and a page side by side: an iPad, an iPhone that unfolds or lies on its side.
    @Environment(\.horizontalSizeClass) private var width
    @Environment(\.scenePhase) private var phase
    @State private var token = Windows.Token()
    /// Another window is the main one: this one holds a chat of its own.
    @State private var spare = false

    var body: some View {
        Group { if spare { ChatWindow() } else { main.background(MainWindowMark()) } }
            .onAppear { spare = !Windows.shared.claim(token) }
            .onChange(of: phase) { _, now in if spare, now == .active, Windows.shared.claim(token) { spare = false } }
    }

    private var main: some View {
        ZStack {
            Ui.background.ignoresSafeArea()
            if repo.signIn == nil {
                SignInScreen(busy: flow.busy, problem: flow.problem) { flow.start() }
                    .transition(.opacity)
            } else if repo.me == nil {
                ZStack {
                    Ui.canvas.ignoresSafeArea()
                    if let failed, !loading {
                        Empty(Ph.wifiSlash, "Can’t reach Beetle", failed) { Btn("Try again", look: .secondary) { load() } }
                    } else {
                        Dots()
                    }
                }
            } else if repo.needsHome && setupLater == 0 && nav.path.isEmpty {
                // Only when the Home is not set up yet: once, before anything else, then as a banner in the list.
                HomeSetupScreen(onLater: later, onDone: later).readable(560)
            } else if width == .regular {
                WideShell().transition(.opacity)
            } else {
                NavigationStack(path: $nav.path) {
                    ChatsScreen()
                        .navigationDestination(for: Screen.self) { Page(screen: $0) }
                }
                .transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.25), value: repo.signIn == nil)
        .animation(.easeInOut(duration: 0.2), value: repo.me == nil)
        // Over whatever page is open: a call, what a silicon asks to use, a silicon's chat in a sheet.
        .modifier(CallHost())
        .modifier(PhoneHost())
        .modifier(AskHost())
        .overlay { ToastHost() }
        .task(id: repo.signIn) { load() }
        .onChange(of: width, initial: true) { _, now in nav.wide = now == .regular }
    }

    private func later() {
        Beetle.prefs.homeSetupLater = Date().timeIntervalSince1970
        setupLater = Beetle.prefs.homeSetupLater
    }

    private func load() {
        guard repo.signIn != nil, !loading else { return }
        loading = true
        failed = nil
        Task {
            let ok = await repo.load()
            loading = false
            if !ok && repo.me == nil { failed = repo.railError ?? "Beetle didn’t answer." }
            if ok || repo.me != nil { AppHooks.ready() }
        }
    }
}

/// One of the app's pages.
struct Page: View {
    var screen: Screen

    var body: some View {
        switch screen {
        case .chat(let key): ChatScreen(key: key)
        case .newChat: NewChatScreen().readable()
        case .newGroup: NewChatScreen(group: true).readable()
        case .newSilicon(let resume): NewSiliconScreen(resume: resume).readable()
        case .usage: UsageScreen().readable()
        case .settings: SettingsScreen().readable()
        case .phoneTools: PhoneToolsScreen().readable()
        case .computers: ComputersScreen().readable()
        case .terminal(let id): TerminalScreenPage(id: id)
        case .computerLog: ComputerLogScreen().readable()
        case .device(let id): PhoneDeviceScreen(id: id).readable()
        case .homeSetup: HomeSetupScreen(onLater: { Beetle.nav.back() }, onDone: { Beetle.nav.back() }).readable(560)
        case .info(let key): InfoScreen(key: key).readable()
        case .shared(let key): ChatSharedScreen(key: key).readable(760)
        case .pins(let key): ChatPinsScreen(key: key).readable()
        case .search(let key): ChatSearchScreen(key: key).readable()
        case .logs(let handle): LogsScreen(handle: handle).readable(760)
        case .siliconModels(let handle): SiliconModelsScreen(handle: handle).readable()
        case .siliconApps(let handle): SiliconAppsScreen(handle: handle).readable()
        case .siliconMinds(let handle): SiliconMindsScreen(handle: handle).readable(760)
        case .siliconDetails(let handle): SiliconDetailsScreen(handle: handle).readable(760)
        case .shareTo: ShareToScreen().readable()
        }
    }
}

/// The wide layout: the chats stay on the left, and what is open sits beside them. The same
/// `Nav.path` drives it as the narrow one (its first page is the column's own, the rest stack on
/// it), so folding, unfolding or resizing the window keeps the carbon where they were.
struct WideShell: View {
    @Bindable private var nav = Beetle.nav

    /// The chats' width, in a window this wide.
    nonisolated static func list(in width: CGFloat) -> CGFloat { min(400, max(300, width * 0.36)) }

    var body: some View {
        // Two columns of our own rather than the system's split view, which hides the list behind a
        // button on an iPad held upright: the chats are always there, as on a Mac.
        GeometryReader { geo in
            HStack(spacing: 0) {
                NavigationStack { ChatsScreen(beside: true).background(BarMargins()) }
                    .frame(width: Self.list(in: geo.size.width))
                    .environment(\.horizontalSizeClass, .compact)
                Rectangle().fill(Ui.border).frame(width: 1).ignoresSafeArea()
                NavigationStack(path: rest) {
                    Group {
                        if let first = nav.path.first {
                            Page(screen: first).id(first).background(BarMargins())
                        } else {
                            NothingOpen()
                        }
                    }
                    .navigationDestination(for: Screen.self) { Page(screen: $0).background(BarMargins()) }
                }
            }
        }
    }

    private var rest: Binding<[Screen]> {
        Binding(get: { Array(nav.path.dropFirst()) }, set: { nav.path = Array(nav.path.prefix(1)) + $0 })
    }
}

/// A navigation bar that does not start at the window's edge gets no margins of its own from the
/// system, so a large title would touch the line between the columns: this gives it the usual ones.
private struct BarMargins: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> Probe { Probe() }
    func updateUIViewController(_ vc: Probe, context: Context) { vc.apply() }

    final class Probe: UIViewController {
        override func viewWillAppear(_ animated: Bool) { super.viewWillAppear(animated); apply() }
        override func didMove(toParent parent: UIViewController?) { super.didMove(toParent: parent); apply() }

        func apply() {
            guard let bar = navigationController?.navigationBar else { return }
            bar.preservesSuperviewLayoutMargins = false
            bar.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 0, leading: 20, bottom: 0, trailing: 20)
        }
    }
}

/// Beside the list, before anything is opened.
private struct NothingOpen: View {
    var body: some View {
        VStack(spacing: 14) {
            Image("BeetleMark").resizable().scaledToFit().frame(width: 84, height: 84).saturation(0).opacity(0.18)
            Text("Pick a chat").type(Txt.small)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Ui.background)
        .accessibilityElement(children: .combine)
    }
}

/// Signing in goes through Beetle, which signs the phone in with Silicon Accounts as it does a
/// browser (so the sign-in carries Silicon DM and Ring), then hands a one-time code back to this app
/// at com.teamofsilicons.beetle://signed-in. Only this app holds the secret the code is redeemed with.
@MainActor
@Observable
final class SignInFlow: NSObject, ASWebAuthenticationPresentationContextProviding {
    static let shared = SignInFlow()
    var busy = false {
        didSet { if oldValue && !busy { let w = waiting; waiting = []; w.forEach { $0.resume() } } }
    }
    @ObservationIgnored private var waiting: [CheckedContinuation<Void, Never>] = []
    var problem: String?
    @ObservationIgnored private var verifier: String?
    @ObservationIgnored private var session: ASWebAuthenticationSession?

    func start() {
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        let verifier = Data(bytes).base64url
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64url
        self.verifier = verifier
        problem = nil
        guard let url = URL(string: "\(Endpoints.backend)/auth/app?challenge=\(challenge)&app=\(Config.scheme.enc)") else { return }
        let done: (URL?, Error?) -> Void = { [weak self] back, error in
            Task { @MainActor in
                guard let self else { return }
                self.session = nil
                if let back { self.returned(back) } else if let e = error as? ASWebAuthenticationSessionError, e.code == .canceledLogin { self.busy = false } else {
                    self.busy = false
                    self.problem = "Silicon Accounts didn’t sign you in."
                }
            }
        }
        let s: ASWebAuthenticationSession
        if #available(iOS 17.4, *) {
            s = ASWebAuthenticationSession(url: url, callback: .customScheme(Config.scheme), completionHandler: done)
        } else {
            s = ASWebAuthenticationSession(url: url, callbackURLScheme: Config.scheme, completionHandler: done)
        }
        s.presentationContextProvider = self
        // The browser's own sign-ins stay: whoever is signed in to Silicon Accounts in Safari need not sign in again.
        s.prefersEphemeralWebBrowserSession = false
        session = s
        busy = true
        if !s.start() { busy = false; problem = "The sign-in page couldn’t be opened." }
    }

    /// Signs in again, and is done when that is over: well, turned back from, or with a `problem`.
    func again() async {
        if !busy { start() }
        if busy { await withCheckedContinuation { waiting.append($0) } }
    }

    /// Beetle sent the browser back: with a one-time code, or with what went wrong.
    func returned(_ url: URL) {
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func q(_ n: String) -> String? { items.first { $0.name == n }?.value }
        guard let code = q("code") else {
            busy = false
            problem = q("message") ?? (q("error") != nil ? "Silicon Accounts didn’t sign you in." : nil)
            return
        }
        guard let verifier else { busy = false; problem = "That sign-in was started somewhere else. Try again."; return }
        self.verifier = nil
        busy = true
        Task {
            do {
                problem = try await Beetle.repo.redeem(code: code, verifier: verifier) ? nil : "Beetle didn’t sign you in. Try again."
            } catch {
                problem = error.saying
            }
            busy = false
            if problem == nil { Feel.success() }
        }
    }

    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated {
            Windows.keyWindow ?? ASPresentationAnchor()
        }
    }
}

extension Data {
    var base64url: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
    var hex: String { map { String(format: "%02x", $0) }.joined() }
}

struct SignInScreen: View {
    var busy: Bool
    var problem: String?
    var onSignIn: () -> Void
    @State private var arrived = false

    var body: some View {
        VStack(spacing: 0) {
            AppUpdateBanner()
            Spacer()
            Image("BeetleMark").resizable().scaledToFit().frame(width: 132, height: 132)
                .scaleEffect(arrived ? 1 : 0.86).opacity(arrived ? 1 : 0)
                .accessibilityHidden(true)
            Text("Beetle").type(Txt.display).padding(.top, 20)
            Text("Your silicons, and everyone you talk to.").type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center).padding(.top, 8)
            Spacer()
            if let problem {
                Text(problem).type(Txt.small.color(Ui.danger)).multilineTextAlignment(.center).padding(.bottom, 12)
            }
            Btn("Sign in with Silicon Accounts", look: .primary, busy: busy, big: true, stretch: true, action: onSignIn)
            Text("Signing in for the first time makes your account.").type(Txt.tiny).multilineTextAlignment(.center).padding(.top, 10)
        }
        .padding(24)
        .frame(maxWidth: 440)
        .frame(maxWidth: .infinity)
        .background(Ui.background)
        .onAppear { withAnimation(.spring(response: 0.55, dampingFraction: 0.72)) { arrived = true } }
    }
}

/// Setting up a Home means copying codes and links between sites: that happens on a computer.
struct HomeSetupScreen: View {
    var onLater: () -> Void
    var onDone: () -> Void
    @State private var checking = false
    private var link: String { "\(Endpoints.page)/#/home" }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                PhIcon(Ph.desktop, size: 32, tint: Ui.accent).frame(width: 64, height: 64).background(Ui.accentSubtle, in: Shapes.overlay).padding(.top, 32)
                Text("Set up your Home on a computer").type(Txt.heading).padding(.top, 20)
                Text("Your silicons think with the AI accounts in your Home. Connecting them takes a browser on a computer. Open this there:")
                    .type(Txt.body.color(Ui.secondary)).padding(.top, 8)
                HStack(spacing: 10) {
                    PhIcon(Ph.bugBeetle, size: 18, tint: Ui.secondary)
                    Text(link.replacingOccurrences(of: "https://", with: "")).type(Txt.label).lineLimit(1).truncationMode(.middle).frame(maxWidth: .infinity, alignment: .leading)
                    IconBtn(Ph.copy, "Copy link") {
                        UIPasteboard.general.string = link
                        Feel.tap()
                        Toast.show("Link copied")
                    }
                }
                .padding(.leading, 14).padding(.trailing, 4).padding(.vertical, 4)
                .background(Ui.muted, in: Shapes.container)
                .padding(.top, 18)
                ShareLink(item: URL(string: link)!) {
                    HStack(spacing: 8) {
                        PhIcon(Ph.shareNetwork, size: 18)
                        Text("Send the link to my computer").type(Txt.label)
                    }
                    .padding(.horizontal, 16).padding(.vertical, 8)
                    .frame(maxWidth: .infinity, minHeight: 40)
                    .overlay { Shapes.control.strokeBorder(Ui.border, lineWidth: 1) }
                }
                .padding(.top, 10)
                Text("Once it’s set up, come back here: your silicons work from your \(Device.noun) too.").type(Txt.small).padding(.top, 28)
                Btn("I’ve set it up", look: .primary, busy: checking, big: true, stretch: true) {
                    checking = true
                    Task {
                        let home = await Beetle.repo.loadHome()
                        await Beetle.repo.loadSilicons()
                        checking = false
                        if home?.ready == true { onDone() } else { Toast.show("Your Home has no AI account connected yet.") }
                    }
                }
                .padding(.top, 16)
                Btn("Not now", look: .ghost, stretch: true, action: onLater).padding(.top, 6)
            }
            .padding(24)
        }
        .background(Ui.background)
        .navigationBarTitleDisplayMode(.inline)
    }
}
