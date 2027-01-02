import SwiftUI
import AuthenticationServices
import CryptoKit

/// The app's one window: what belongs to the account in use, drawn anew when another one is (with its list, and no chat),
/// and over it what is there for all of them: a call, a message, what is asked about the accounts themselves.
struct Root: View {
    private var accounts = Accounts.shared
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
        RootOfAccount().id(accounts.now)
            // Over whatever page is open: a call, a silicon's chat in a sheet.
            .modifier(CallHost())
            .modifier(AskHost())
            .modifier(AccountHost())
            .modifier(OrgShareHost())
            .overlay { ToastHost() }
    }
}

/// Signing in, then the list of chats with each page on top of it.
private struct RootOfAccount: View {
    private var repo = Beetle.repo
    @Bindable private var nav = Beetle.nav
    private var flow = SignInFlow.shared
    @State private var loading = false
    @State private var failed: String?
    /// Wide enough for the list and a page side by side: an iPad, an iPhone that unfolds or lies on its side.
    @Environment(\.horizontalSizeClass) private var width

    var body: some View {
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
            } else if repo.me?.start == .choose {
                // Somebody new: how they use Beetle is said before anything else.
                BeginView(root: .choose).transition(.opacity)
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
        // Over whatever page is open: what a silicon of this account asks to use.
        .modifier(PhoneHost())
        .task(id: repo.signIn) { load() }
        .onChange(of: nav.path, initial: true) { _, p in if repo.me != nil { Counted.show(p.last) } }
        .onChange(of: repo.me?.start) { _, s in if s == .choose { Counted.screen("start") } else { Counted.show(nav.path.last) } }
        .onChange(of: width, initial: true) { _, now in
            nav.wide = now == .regular
            let path = Nav.settled(nav.path, wide: nav.wide)
            if path != nav.path { nav.path = path }
        }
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
        page.background {
            // Esc on a real keyboard goes back from it, as it closes a chat (ChatScreen has its own).
            if screen.escapes { Button("Back") { if Beetle.nav.top == screen { Beetle.nav.back() } }.keyboardShortcut(.cancelAction).opacity(0).accessibilityHidden(true) }
        }
    }

    @ViewBuilder private var page: some View {
        switch screen {
        case .chat(let key): ChatScreen(key: key)
        case .newChat: NewChatScreen().readable()
        case .newGroup: NewChatScreen(group: true).readable()
        // By its name: one that is finished right after a new one is another page, not the same one's.
        case .newSilicon(let resume): NewSiliconScreen(resume: resume).id(resume).readable()
        case .siliconAsk(let id): SiliconAskPage(id: id).readable()
        // Beside its own sections (an iPad) it opens with the first of them.
        case .settings: if Beetle.nav.wide { SettingsPartScreen(part: .general).readable() } else { SettingsScreen().readable() }
        case .settingsPart(let part): SettingsPartScreen(part: part).readable()
        case .homeModels: HomeModelsScreen().readable()
        case .homeLane(let id): HomeLaneScreen(id: id).readable()
        case .phoneTools: PhoneToolsScreen().readable()
        case .computers: ComputersScreen().readable()
        case .terminal(let id): TerminalScreenPage(id: id)
        case .computerLog: ComputerLogScreen().readable()
        case .device(let id): PhoneDeviceScreen(id: id).readable()
        case .info(let key): InfoScreen(key: key).readable()
        case .shared(let key): ChatSharedScreen(key: key).readable(760)
        case .links(let key): ChatSharedScreen(key: key, from: .links).readable(760)
        case .pins(let key): ChatPinsScreen(key: key).readable()
        case .search(let key): ChatSearchScreen(key: key).readable()
        case .logs(let handle): LogGate(handle: handle, back: { Beetle.nav.back() }) { LogsScreen(handle: handle).readable(760) }.ground().navigationTitle("Logs").navigationBarTitleDisplayMode(.inline)
        case .siliconModels(let handle): SiliconModelsScreen(handle: handle).readable()
        case .siliconApps(let handle): SiliconAppsScreen(handle: handle).readable()
        case .siliconMinds(let handle): SiliconMindsScreen(handle: handle).readable(760)
        case .siliconDetails(let handle): SiliconDetailsScreen(handle: handle).readable(760)
        case .siliconWho(let handle): SiliconWhoScreen(handle: handle).readable()
        case .org(let r): OrgScreen(route: r).readable()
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
                // The list is the base; what is open lies on it as a sheet, clear of the edge and of what the system keeps for itself.
                ZStack {
                    NavigationStack { ChatsScreen(beside: true).background(BarMargins()) }
                    // Settings has its sections where the chats were.
                    if nav.path.first?.ofSettings == true { NavigationStack { SettingsScreen(beside: true).background(BarMargins()) }.transition(.opacity) }
                }
                    .frame(width: Self.list(in: geo.size.width))
                    .environment(\.horizontalSizeClass, .compact)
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
                .environment(\.onPaper, true)
                .background(Ui.background).clipped()
                .overlay { PaperEdge().ignoresSafeArea(.keyboard) }
                .padding([.top, .bottom, .trailing], Paper.gap)
            }
        }
        .background(Ui.canvas.ignoresSafeArea())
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
        Group {
            if FirstThing.due { FirstThing { Beetle.nav.go(.newChat) } } else {
                VStack(spacing: 14) {
                    Image("BeetleMark").resizable().scaledToFit().frame(width: 84, height: 84).saturation(0).opacity(0.18)
                    Text("Pick a chat").type(Txt.small)
                }
                .accessibilityElement(children: .combine)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Ui.background)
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
