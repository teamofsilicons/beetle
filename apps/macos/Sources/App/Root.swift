import SwiftUI
import AuthenticationServices
import CryptoKit

/// The app's window: what belongs to the account in use, drawn anew when another one is (each keeps the pages it had open), and over
/// it what is there for all of them.
struct Root: View {
    private var accounts = Accounts.shared

    var body: some View {
        RootOfAccount().id(accounts.now)
            .background(ShownNow())
            .overlay { BeginLayer() }
            .modifier(OrgShareHost())
            .overlay { ToastHost() }
            .beetleSheet(item: Binding { accounts.asking } set: { accounts.asking = $0 }, width: 400) { AccountAskCard(ask: $0) }
            .beetleSheet(item: Binding { OrgIn.shared.note } set: { OrgIn.shared.note = $0 }, width: 440) { OrgInNote(note: $0) }
    }
}

/// Says which page is open, for counting. (A view of its own, so the window isn't drawn again for it.)
private struct ShownNow: View {
    private var nav: Nav { Beetle.nav }
    var body: some View {
        Color.clear.accessibilityHidden(true)
            .onChange(of: [AnyHashable(nav.page), AnyHashable(nav.over), AnyHashable(nav.beside), AnyHashable(SettingsPlace.shared.open), AnyHashable(SettingsPlace.shared.spot), AnyHashable(Begin.shared.path), AnyHashable(Accounts.shared.now)], initial: true) { if Beetle.repo.me != nil { Counted.show() } }
    }
}

/// Signing in, then the chats on the left and what is open beside them.
private struct RootOfAccount: View {
    private var repo = Beetle.repo
    private var flow = SignInFlow.shared
    @State private var loading = false
    @State private var failed: String?
    @State private var welcome = Welcome.due

    var body: some View {
        ZStack {
            Ui.background
            if repo.signIn == nil && welcome {
                WelcomeScreen { welcome = false }
            } else if repo.signIn == nil {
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
            } else if repo.me?.start == .choose {
                // Somebody new: how they use Beetle is said before anything else.
                BeginView(root: .choose).transition(.opacity)
            } else {
                Shell().transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.25), value: repo.signIn == nil)
        .animation(.easeInOut(duration: 0.2), value: repo.me == nil)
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

/// The chats, a line that can be dragged, and what is open. The list is always there: put away, it lies left of the
/// window, and slides in over the page.
struct Shell: View {
    @Bindable private var nav = Beetle.nav

    var body: some View {
        GeometryReader { room in
            let chat = nav.page?.chatKey
            ZStack(alignment: .topLeading) {
                // The base. What is open lies on it as a sheet, clear of the window's edge.
                Ui.canvas.overlay { WindowDrag() }
                // A chat keeps clear of the list by itself (`PageRoom`).
                ChatDeck(key: chat, full: max(0, room.size.width - Paper.gap), list: nav.sidebar, beside: nav.beside)
                    .frame(width: max(0, room.size.width - Paper.gap), height: max(0, room.size.height - Paper.gap * 2)).padding(.top, Paper.gap)
                if chat == nil {
                    Group {
                        if let page = nav.page { Page(screen: page).id(page.identity) } else { NothingOpen() }
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity).background(Ui.background).overlay { PaperEdge() }
                    .padding([.top, .bottom, .trailing], Paper.gap)
                    .modifier(BesideList(shown: nav.sidebar))
                    .frame(width: room.size.width, height: room.size.height)
                }
                // (As wide as it can get: in there it is as wide as it was made, see `ListWidth`.)
                SidePanel(shown: nav.sidebar, edge: .leading, keep: true, list: true) { Sidebar() }
                    .frame(width: ListWidth.most + ListWidth.Edge.wide, height: room.size.height)
            }
        }
        .clipped()
        // Settings lie over all of it but the strip: what silicons run here, and what waits for a yes, stays in sight.
        .overlay { SettingsLayer() }
        .safeAreaInset(edge: .bottom, spacing: 0) { RunningStrip() }
        .overlay { CallHost() }
        .sheet(item: $nav.over) { over in
            switch over {
            case .newChat: NewChat(group: false)
            case .newGroup: NewChat(group: true)
            case .requests: SheetBody(width: 460) { RequestsList() }
            case .hidden: SheetBody(width: 420) { HiddenChats() }
            case .quick: GiveTo()
            case .join(let token): SheetBody(width: 380) { GroupJoinSheet(token: token) { nav.over = nil } }
            case .ask(let id): SiliconAskPage(id: id)
            }
        }
        .modifier(AskHost())
        .sheet(item: Binding(get: { Access.shared.asking }, set: { Access.shared.asking = $0 })) { ask in SheetBody(width: 380) { AccessSheet(ask: ask) } }
        .onDrop(of: [.fileURL], isTargeted: nil) { DropIn.files($0) { Handed.files($0) } }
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
        case .chat: EmptyView()       // (`ChatDeck` has those.)
        case .newSilicon(let resume): NewSiliconPage(resume: resume)
        case .silicon, .home, .usage, .computer, .terminals: EmptyView()       // (Settings have those: `SettingsHub`.)
        }
    }
}

/// Beside the list, before anything is opened.
private struct NothingOpen: View {
    var body: some View {
        ZStack {
            WindowDrag()
            if FirstThing.due { FirstThing { Beetle.nav.over = .newChat } } else {
                VStack(spacing: 12) {
                    Image("BeetleMark").resizable().scaledToFit().frame(width: 76, height: 76).saturation(0).opacity(0.2)
                    Text("Pick a chat").type(Txt.small)
                }
                .accessibilityElement(children: .combine)
            }
        }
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
