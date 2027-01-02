import SwiftUI
import UIKit

// More than one window, on an iPad. The first is Beetle: the list, its pages, calls, what silicons
// ask. The others each hold one chat; whatever a chat leads to opens in the first, which comes forward.

@MainActor
final class Windows {
    static let shared = Windows()
    /// Held by a window for as long as it is there.
    final class Token {}
    private weak var first: Token?
    /// The first window's scene.
    fileprivate(set) weak var scene: UIWindowScene?

    private init() {
        NotificationCenter.default.addObserver(forName: UIScene.didDisconnectNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in
                // Its pages go a moment after it.
                try? await Task.sleep(for: .seconds(1))
                ChatModel.windowClosed()
            }
        }
    }

    /// Whether this phone or iPad can show more than one.
    static var several: Bool { UIApplication.shared.supportsMultipleScenes }

    /// The first to ask is the app's main window until it is gone.
    func claim(_ t: Token) -> Bool {
        if first == nil { first = t }
        return first === t
    }

    /// The main window is on screen, so what is asked over its page (PhoneHost) is seen.
    static var mainShows: Bool {
        #if DEBUG
        if let pretendMainShows { return pretendMainShows }
        #endif
        return !several || shows(shared.scene?.activationState)
    }
    nonisolated static func shows(_ s: UIScene.ActivationState?) -> Bool { s == .foregroundActive || s == .foregroundInactive }
    #if DEBUG
    /// For the tests: an iPhone has one window, which always shows.
    static var pretendMainShows: Bool?
    #endif

    /// The main window is the one in use: on an iPad it can show and still be under another.
    private static var mainFront: Bool { mainShows && shared.scene?.traitCollection.activeAppearance != .inactive }

    /// The carbon opened something in the main window: it comes forward when it is under another, behind or closed.
    /// Not while Beetle is only starting: its window is on its way then.
    static func bring() {
        guard !mainFront, shared.scene != nil || Beetle.foreground else { return }
        front()
    }

    /// The window the carbon works in. On an iPad each of Beetle's windows has a key window of its own, so what opens
    /// (a sheet, a message lifted off its chat) has to ask for this one, or it comes up in one nobody sees.
    static var inUse: UIWindowScene? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.min { rank($0.activationState, $0.traitCollection.activeAppearance) < rank($1.activationState, $1.traitCollection.activeAppearance) }
    }
    /// The window a sign-in page comes up over, and what brings Beetle back after it (iOS does that itself).
    static var anchor: UIWindow? { keyWindow }
    static func comeBack() {}
    static var keyWindow: UIWindow? { inUse.flatMap { $0.keyWindow ?? $0.windows.first { !$0.isHidden } } }
    nonisolated static func rank(_ s: UIScene.ActivationState, _ look: UIUserInterfaceActiveAppearance) -> Int {
        switch s {
        case .foregroundActive: look == .inactive ? 1 : 0
        case .foregroundInactive: 2
        case .background: 3
        default: 4
        }
    }

    /// The window in front: the main one, or the chat's that is over it.
    static var frontScene: UIWindowScene? {
        if mainShows { return shared.scene }
        return UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first { $0.activationState == .foregroundActive } ?? shared.scene
    }

    private static var asked = Date.distantPast

    /// Brings the main window forward, or makes it again when it was closed.
    static func front() {
        // Once: asked twice in a row while there is none, iPadOS would make two.
        guard several, Date().timeIntervalSince(asked) > 1 else { return }
        asked = Date()
        let request = shared.scene.map { UISceneSessionActivationRequest(session: $0.session) } ?? UISceneSessionActivationRequest()
        UIApplication.shared.activateSceneSession(for: request) { _ in }
    }
}

/// Tells which scene the main window is in.
struct MainWindowMark: UIViewRepresentable {
    final class Mark: UIView {
        override func didMoveToWindow() {
            super.didMoveToWindow()
            if let s = window?.windowScene { Windows.shared.scene = s }
        }
    }
    func makeUIView(context: Context) -> Mark { Mark() }
    func updateUIView(_ v: Mark, context: Context) {}
}

/// A window with one chat in it; without one yet, the chats to pick from. Its chat is in one account: while Beetle shows another, it
/// says so, and brings that one back.
///
/// One the system brings back as Beetle starts shows the chats, not the one it had: nobody asked for that chat now, and it would be read.
struct ChatWindow: View {
    /// The chats somebody opened in a window since Beetle started.
    @MainActor @Observable final class Given {
        static let shared = Given()
        private var names: Set<String> = []
        func add(_ name: String) -> String { names.insert(name); return name }
        func has(_ name: String?) -> Bool { name.map(names.contains) ?? false }
    }
    /// The chat, with its account (`NamedChat`).
    var name: String?
    private var accounts = Accounts.shared
    @SceneStorage("window_chat") private var picked = ""

    init(_ name: String? = nil) { self.name = name }

    var body: some View {
        let chat = [picked.nilIfBlank, name].compactMap { $0 }.first(where: Given.shared.has).map { NamedChat($0) }
        if let who = chat?.owner, who != accounts.now, let a = accounts.row(who), a.state == .ok {
            Empty(Ph.chatCircle, "This chat is in \(a.place)", "Beetle shows \(accounts.current?.place ?? "another account") now.") {
                Btn("Switch to \(a.place)", look: .secondary) { accounts.use(who) }
            }
        } else {
            ChatWindowOfAccount(key: chat?.key) { picked = Given.shared.add($0) }.id(accounts.now)
        }
    }
}

private struct ChatWindowOfAccount: View {
    var key: String?
    var pick: (String) -> Void
    private var repo = Beetle.repo

    init(key: String?, pick: @escaping (String) -> Void) { self.key = key; self.pick = pick }

    var body: some View {
        NavigationStack {
            if repo.signedIn, repo.me != nil {
                if let k = key, let item = repo.item(k) {
                    ChatScreen(key: k, window: true).navigationTitle(item.title)
                } else {
                    List(repo.items.filter { !$0.unfinished }) { item in
                        Button { pick(NamedChat(item.key, of: repo.owner).name) } label: { ChatRow(item: item, draft: repo.draftPreview(for: item)) }
                            .buttonStyle(RowPress()).hoverEffect(.highlight)
                            .listRowInsets(EdgeInsets()).listRowSeparator(.hidden)
                    }
                    .listStyle(.plain).readable()
                    .navigationTitle("Open a chat").navigationBarTitleDisplayMode(.inline)
                }
            } else if repo.signedIn { Dots() } else {
                Empty(Ph.signIn, "Signed out", "Sign in to see your chats.") { Btn("Open Beetle", look: .secondary) { Windows.front() } }
            }
        }
        .overlay { ToastHost(says: false) }
        .task {
            // Put back by the system with no other window open: this one does what the main one does as it opens.
            try? await Task.sleep(for: .milliseconds(600))
            guard repo.signedIn, !repo.asked else { return }
            if await repo.load() || repo.me != nil { AppHooks.ready() }
        }
    }
}

/// What a keyboard does anywhere in Beetle: shown while its Command key is held, and in an iPad's menu bar.
struct BeetleCommands: Commands {
    private var repo: Repo { Beetle.repo }
    private var nav: Nav { Beetle.nav }

    var body: some Commands {
        let on = repo.me != nil
        CommandGroup(replacing: .newItem) {
            Button("New chat") { main { $0.go(.newChat) } }.keyboardShortcut("n").disabled(!on || !repo.railDM)
            Button("New group") { main { $0.go(.newGroup) } }.keyboardShortcut("n", modifiers: [.command, .shift]).disabled(!on || !repo.railDM)
            Button("New silicon") { main { $0.go(.newSilicon(resume: nil)) } }.keyboardShortcut("n", modifiers: [.command, .option]).disabled(repo.me?.can.make != true)
        }
        CommandGroup(replacing: .appSettings) {
            Button("Settings") { main { $0.go(.settings) } }.keyboardShortcut(",").disabled(!on)
        }
        CommandMenu("Accounts") {
            ForEach(Array(Accounts.shared.rows.prefix(9).enumerated()), id: \.element.owner) { i, a in
                Button(a.place) { Accounts.shared.choose(a); Windows.bring() }
                    .keyboardShortcut(KeyEquivalent(Character("\(i + 1)")), modifiers: [.command, .option]).disabled(a.owner == Accounts.shared.now)
            }
            Divider()
            Button("Add an account…") { Begin.shared.open(.add); Windows.bring() }.disabled(!on)
        }
        CommandMenu("Chats") {
            Button("Search") { main { $0.find() } }.keyboardShortcut("k").disabled(!on)
            Button("Back") { nav.back() }.keyboardShortcut("[").disabled(nav.path.isEmpty)
            Button("Next chat") { step(1) }.keyboardShortcut(.downArrow, modifiers: [.command, .option]).disabled(!on)
            Button("Previous chat") { step(-1) }.keyboardShortcut(.upArrow, modifiers: [.command, .option]).disabled(!on)
            Divider()
            ForEach(Array(chats.prefix(9).enumerated()), id: \.element.key) { i, item in
                Button(item.title) { main { $0.openChat(item.key) } }.keyboardShortcut(KeyEquivalent(Character("\(i + 1)")))
            }
        }
    }

    private var chats: [RailItem] { repo.items.filter { !$0.unfinished } }

    private func step(_ by: Int) {
        guard let to = Nav.beside(nav.path.first, in: chats.map(\.key), by: by) else { return }
        main { $0.openChat(to) }
    }

    /// These are the main window's pages: pressed in a chat's own window, it comes forward with them.
    private func main(_ act: (Nav) -> Void) {
        act(nav)
        Windows.bring()
    }
}
