import SwiftUI
import AuthenticationServices
import CryptoKit

/// The app's window: signing in, then the chats on the left and what is open beside them.
struct Root: View {
    private var repo = Beetle.repo
    private var flow = SignInFlow.shared
    @State private var loading = false
    @State private var failed: String?

    var body: some View {
        ZStack {
            Ui.background
            if repo.signIn == nil {
                SignInScreen(busy: flow.busy, problem: flow.problem) { flow.start() }.transition(.opacity)
            } else if repo.me == nil {
                ZStack {
                    WindowDrag()
                    if let failed, !loading {
                        Empty(Ph.wifiSlash, "Can’t reach Beetle", failed) { Btn("Try again", look: .secondary) { load() } }
                    } else {
                        Dots()
                    }
                }
            } else {
                Shell().transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.25), value: repo.signIn == nil)
        .animation(.easeInOut(duration: 0.2), value: repo.me == nil)
        .overlay { ToastHost() }
        .task(id: repo.signIn) { load() }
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
            if repo.signedIn, !repo.settled { again() }
        }
    }

    /// Opened without a connection: asked again quietly until Beetle answers.
    private func again() {
        Task {
            try? await Task.sleep(nanoseconds: 15_000_000_000)
            if repo.signedIn, !repo.settled { load() }
        }
    }
}

/// Signing in goes through Beetle, which signs this Mac in with Silicon Accounts as it does a
/// browser (so the sign-in carries Silicon DM and Ring), then hands a one-time code back to this app
/// at com.teamofsilicons.beetle://signed-in. Only this app holds the secret the code is redeemed with.
@MainActor
@Observable
final class SignInFlow: NSObject, ASWebAuthenticationPresentationContextProviding {
    static let shared = SignInFlow()
    var busy = false { didSet { if !busy { waiting.forEach { $0.resume() }; waiting = [] } } }
    var problem: String?
    @ObservationIgnored private var waiting: [CheckedContinuation<Void, Never>] = []
    @ObservationIgnored private var verifier: String?
    @ObservationIgnored private var session: ASWebAuthenticationSession?

    func start() {
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        let verifier = Data(bytes).base64url
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64url
        self.verifier = verifier
        problem = nil
        guard let url = URL(string: "\(Config.baseURL)/auth/app?challenge=\(challenge)&app=\(Config.scheme.enc)") else { return }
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
        let s = ASWebAuthenticationSession(url: url, callbackURLScheme: Config.scheme, completionHandler: done)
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
            NSApp.activate()
        }
    }

    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated { Windows.mainWindow ?? NSApp.windows.first ?? ASPresentationAnchor() }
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
        ZStack {
            WindowDrag()
            VStack(spacing: 0) {
                Image("BeetleMark").resizable().scaledToFit().frame(width: 120, height: 120)
                    .scaleEffect(arrived ? 1 : 0.86).opacity(arrived ? 1 : 0)
                    .accessibilityHidden(true)
                Text("Beetle").type(Txt.display).padding(.top, 16)
                Text("Your silicons, and everyone you talk to.").type(Txt.body.color(Ui.secondary)).padding(.top, 6)
                Btn("Sign in with Silicon Accounts", look: .primary, busy: busy, big: true, stretch: true, action: onSignIn)
                    .keyboardShortcut(.defaultAction)
                    .padding(.top, 32)
                Text(problem ?? "Signing in for the first time makes your account.")
                    .type(problem == nil ? Txt.small : Txt.small.color(Ui.danger)).multilineTextAlignment(.center).padding(.top, 12)
                #if DEBUG
                if Config.baseURL != Config.live { Text(verbatim: Config.baseURL).type(Txt.tiny).padding(.top, 20) }
                #endif
            }
            .frame(width: 300)
        }
        .overlay(alignment: .top) { UpdateBanner().frame(maxWidth: 360).padding(.top, 60) }
        .onAppear { withAnimation(.spring(response: 0.55, dampingFraction: 0.72)) { arrived = true } }
    }
}

/// The chats, a line that can be dragged, and what is open.
struct Shell: View {
    @Bindable private var nav = Beetle.nav

    var body: some View {
        HStack(spacing: 0) {
            if nav.sidebar {
                SidebarColumn()
                    .transition(.move(edge: .leading))
                    .zIndex(1)
            }
            Group {
                if let page = nav.page { Page(screen: page).id(page.identity) } else { NothingOpen() }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .clipped()
        .safeAreaInset(edge: .bottom, spacing: 0) { RunningStrip() }
        .overlay { CallHost() }
        .sheet(item: $nav.over) { over in
            switch over {
            case .newChat: NewChat(group: false)
            case .newGroup: NewChat(group: true)
            case .requests: SheetBody(width: 460) { RequestsList() }
            case .hidden: SheetBody(width: 420) { HiddenChats() }
            case .quick: GiveTo()
            }
        }
        .modifier(AskHost())
        .sheet(item: Binding(get: { Access.shared.asking }, set: { Access.shared.asking = $0 })) { ask in SheetBody(width: 380) { AccessSheet(ask: ask) } }
        .onDrop(of: [.fileURL], isTargeted: nil) { DropIn.files($0) { Handed.files($0) } }
    }
}

/// Owns sidebar resizing so drag updates do not rebuild the whole window shell.
private struct SidebarColumn: View {
    @State private var width = Prefs.shared.sidebar
    @State private var from: Double?

    var body: some View {
        Sidebar().frame(width: width)
            .overlay(alignment: .trailing) { divider }
    }

    private var divider: some View {
        Rectangle().fill(Ui.border).frame(width: 1)
            .overlay {
                Color.clear.frame(width: 9).contentShape(Rectangle())
                    .onHover { $0 ? NSCursor.resizeLeftRight.push() : NSCursor.pop() }
                    .gesture(DragGesture(minimumDistance: 1, coordinateSpace: .global)
                        .onChanged { v in
                            let start = from ?? width
                            from = start
                            width = min(440, max(240, start + v.translation.width))
                        }
                        .onEnded { _ in from = nil; Prefs.shared.sidebar = width })
            }
    }
}

extension Screen {
    /// Pages that are one page whatever part of them is shown.
    var identity: String {
        switch self {
        case .chat(let k): return "chat \(k)"
        case .newSilicon(let h): return "new \(h ?? "")"
        case .silicon(let h, _): return "silicon \(h)"
        case .home: return "home"
        case .usage: return "usage"
        case .computer: return "computer"
        case .terminals: return "terminals"
        }
    }
}

/// One of the window's pages.
struct Page: View {
    var screen: Screen

    var body: some View {
        switch screen {
        case .chat(let key): ChatScreen(key: key)
        case .newSilicon(let resume): NewSiliconPage(resume: resume)
        case .silicon(let handle, let part): SiliconPage(handle: handle, part: part)
        case .home: HomePage()
        case .usage: UsagePage()
        case .computer: ComputerPage()
        case .terminals: TerminalsPage()
        }
    }
}

/// Beside the list, before anything is opened.
private struct NothingOpen: View {
    var body: some View {
        ZStack {
            WindowDrag()
            VStack(spacing: 12) {
                Image("BeetleMark").resizable().scaledToFit().frame(width: 76, height: 76).saturation(0).opacity(0.2)
                Text("Pick a chat").type(Txt.small)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// Files dropped somewhere, as files on this Mac: pictures dragged out of a browser become files too.
enum DropIn {
    static func files(_ providers: [NSItemProvider], _ done: @escaping @MainActor ([URL]) -> Void) -> Bool {
        let some = providers.filter { $0.canLoadObject(ofClass: URL.self) || $0.hasItemConformingToTypeIdentifier("public.image") }
        guard !some.isEmpty else { return false }
        Task {
            var out: [URL] = []
            for p in some { if let u = await file(p) { out.append(u) } }
            let all = out
            if !all.isEmpty { await done(all) }
        }
        return true
    }

    private static func file(_ p: NSItemProvider) async -> URL? {
        let url: URL? = await withCheckedContinuation { c in
            guard p.canLoadObject(ofClass: URL.self) else { c.resume(returning: nil); return }
            _ = p.loadObject(ofClass: URL.self) { u, _ in c.resume(returning: u) }
        }
        if let url, url.isFileURL { return url }
        return await withCheckedContinuation { c in
            guard p.hasItemConformingToTypeIdentifier("public.image") else { c.resume(returning: nil); return }
            _ = p.loadFileRepresentation(forTypeIdentifier: "public.image") { u, _ in c.resume(returning: u.flatMap(ChatFiles.copy)) }
        }
    }
}
