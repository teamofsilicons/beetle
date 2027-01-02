import SwiftUI
import Quartz

/// Beetle is an AppKit app that draws with SwiftUI: its windows (Windows) come back as they were when
/// they are closed and opened again, and its menus (MenuBar) are looked at whenever they are used.
@main
@MainActor
enum BeetleApp {
    private static let delegate = AppDelegate()

    static func main() {
        // Not the app, but what waits beside it and ends what it started if it is cut off (Leash.swift).
        if CommandLine.arguments.dropFirst().first == Leash.word { Leash.hold(0); return }
        Fonts.register()
        // Words stay as they were typed, in every box here and in the pages it shows: one that looks wrong is
        // underlined, never changed. (Said before the first box: that is when AppKit and WebKit ask.)
        for box in ["NSAutomaticSpellingCorrectionEnabled", "WebAutomaticSpellingCorrectionEnabled"] { UserDefaults.standard.set(false, forKey: box) }
        let app = NSApplication.shared
        app.setActivationPolicy(.regular)
        app.delegate = delegate
        app.mainMenu = MenuBar.make()
        app.run()
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationWillFinishLaunching(_ n: Notification) {
        NSWindow.allowsAutomaticWindowTabbing = false
        Appearance.apply()
    }

    /// Messages and calls come, and a silicon's terminals go on, also while Beetle is behind other
    /// windows: macOS would otherwise slow it to nearly nothing (App Nap). The Mac itself may sleep.
    private let unslowed = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "Messages and calls can come at any time")

    func applicationDidFinishLaunching(_ n: Notification) {
        // Opened from its disk or Downloads, it asks first whether it shall move in (MovingIn.swift).
        MovingIn.shared.first {
            AppHooks.launched()
            Windows.main()
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { false }

    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if !hasVisibleWindows && AppHooks.started { Windows.main() }
        return true
    }

    func applicationDidBecomeActive(_ n: Notification) { AppHooks.front(true) }
    func applicationDidResignActive(_ n: Notification) { AppHooks.front(false) }

    /// Quitting while a silicon's command runs, or in a call: asked first, then ended cleanly.
    func applicationShouldTerminate(_ app: NSApplication) -> NSApplication.TerminateReply { AppHooks.mayQuit() }
    func applicationWillTerminate(_ n: Notification) { AppHooks.quitting() }

    /// A link into Beetle, or files dropped on its icon in the Dock.
    func application(_ app: NSApplication, open urls: [URL]) {
        let files = urls.filter(\.isFileURL)
        for u in urls where !u.isFileURL { Links.open(u) }
        if !files.isEmpty { Handed.files(files) }
    }

    func application(_ app: NSApplication, continue activity: NSUserActivity, restorationHandler: @escaping ([any NSUserActivityRestoring]) -> Void) -> Bool {
        guard let u = activity.webpageURL ?? (activity.userInfo?["url"] as? String).flatMap(URL.init(string:)) else { return false }
        Links.open(u)
        return true
    }

    func applicationDockMenu(_ app: NSApplication) -> NSMenu? { DockMenu.make() }
}

/// Light, dark, or as the Mac is.
enum Appearance {
    static func apply() {
        switch Prefs.shared.appearance {
        case "light": NSApp.appearance = NSAppearance(named: .aqua)
        case "dark": NSApp.appearance = NSAppearance(named: .darkAqua)
        default: NSApp.appearance = nil
        }
    }
}

/// Beetle's windows.
@MainActor
enum Windows {
    private static var held: [String: NSWindow] = [:]

    static var mainWindow: NSWindow? { held["main"] }
    /// The window a sign-in page comes up over, and what brings Beetle back from the browser.
    static var anchor: NSWindow? { mainWindow ?? NSApp.windows.first }
    static func comeBack() { NSApp.activate() }
    static var visible: Bool { held["main"].map { $0.isVisible && !$0.isMiniaturized && $0.occlusionState.contains(.visible) } ?? false }

    /// The chats. Closing it only puts it away: Beetle goes on hearing what comes.
    static func main() {
        let w = window("main", size: NSSize(width: 1140, height: 760), least: NSSize(width: 760, height: 480)) { Root() }
        w.collectionBehavior.insert(.fullScreenPrimary)
        if closing == nil {
            // Closed and opened again is opened anew: the list, and no chat. (At the closing, so what it is opened for isn't put away.)
            closing = NotificationCenter.default.addObserver(forName: NSWindow.willCloseNotification, object: w, queue: nil) { _ in MainActor.assumeIsolated { AppHooks.closed() } }
        }
        show(w)
    }
    private static var closing: NSObjectProtocol?

    /// Settings, over the chats.
    static func settings(_ spot: SettingsSpot? = nil) {
        main()
        SettingsPlace.shared.show(spot)
    }

    private static func show(_ w: NSWindow) {
        if w.isMiniaturized { w.deminiaturize(nil) }
        NSApp.activate()
        w.makeKeyAndOrderFront(nil)
    }

    private static func window<V: View>(_ name: String, size: NSSize, least: NSSize, @ViewBuilder content: () -> V) -> NSWindow {
        if let w = held[name] { return w }
        let w = plain(size: size, least: least, key: name, content: content)
        w.setFrameAutosaveName("beetle.\(name)" + (Config.realm.isEmpty ? "" : ".dev"))
        held[name] = w
        return w
    }

    /// A window as Beetle's are: its own bar, with the Mac's three buttons in the middle of it.
    static func plain<V: View>(size: NSSize, least: NSSize, key: String, @ViewBuilder content: () -> V) -> NSWindow {
        let w = BeetleWindow(contentRect: NSRect(origin: .zero, size: size), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        w.isReleasedWhenClosed = false
        w.titlebarAppearsTransparent = true
        w.titleVisibility = .hidden
        w.title = "Beetle"
        // An empty toolbar makes the bar as tall as Beetle's own.
        w.toolbar = NSToolbar(identifier: "beetle.\(key)")
        w.toolbarStyle = .unified
        w.titlebarSeparatorStyle = .none
        w.backgroundColor = NSColor(Ui.background)
        w.contentMinSize = least
        let host = NSHostingView(rootView: content().ignoresSafeArea().tint(Ui.accent).noWritingTools())
        host.sizingOptions = []
        host.safeAreaRegions = []   // The bar is Beetle's own: nothing may spread up into it.
        w.contentView = host
        FullScreenBar.watch(w)
        w.center()
        return w
    }
}

/// Looking at pictures and files is the Mac's own Quick Look, over whichever window is in front.
final class BeetleWindow: NSWindow {
    /// Esc that nothing closer to the keys wanted closes what is on top in the chat, and then the chat. (A menu, a sheet and Settings
    /// take it before.)
    override func cancelOperation(_ sender: Any?) { if !escaped() { super.cancelOperation(sender) } }
    override func keyDown(with e: NSEvent) {
        if e.keyCode == 53, e.modifierFlags.intersection([.command, .option, .control, .shift]).isEmpty { _ = escaped(); return }
        super.keyDown(with: e)
    }
    private func escaped() -> Bool {
        guard self === Windows.mainWindow, attachedSheet == nil, !SettingsPlace.shared.open, Begin.shared.path.isEmpty, let page = ChatPage.current, page.shown else { return false }
        return page.escape()
    }

    override func update() { super.update(); FullScreenBar.bare(self) }
    override func acceptsPreviewPanelControl(_ panel: QLPreviewPanel!) -> Bool { true }
    override func beginPreviewPanelControl(_ panel: QLPreviewPanel!) { Glance.shared.take(panel) }
    override func endPreviewPanelControl(_ panel: QLPreviewPanel!) { Glance.shared.leave(panel) }
}

/// Where the app's life reaches its parts: launching, coming to the front and leaving it, links,
/// signing out and quitting.
@MainActor
enum AppHooks {
    private(set) static var started = false

    static func launched() {
        guard !started else { return }
        started = true
        Accounts.shared.start()
        Beetle.notifier.start()
        Beetle.here.turned = { Beetle.repo.looking() }
        Beetle.desk.start()
        Beetle.calls.start()
        Outbox.start()
        NotificationCenter.default.addObserver(forName: Api.signedOut, object: nil, queue: .main) { n in
            let end = n.object as? Api.Ended
            Task { @MainActor in if let end { Accounts.shared.refused(end) } }
        }
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in woke() }
        }
        NotificationCenter.default.addObserver(forName: NSWindow.didChangeOcclusionStateNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in front(NSApp.isActive) }
        }
        #if DEBUG
        // A development Beetle (BEETLE_DEV=1) has no sign-in: `-beetle_sid dev` skips the sign-in page. With
        // `npm run dev:orgs` there are several: `-beetle_sid c:dev=<sid>,c:dev.acme=<sid>`.
        if let sid = UserDefaults.standard.string(forKey: "beetle_sid"), !sid.isEmpty { Accounts.shared.adopt(sid) }
        // `-beetle_open beetle://home` opens a page at launch, without the system asking first.
        if let link = UserDefaults.standard.string(forKey: "beetle_open"), let url = URL(string: link) { Links.open(url) }
        Measure.start()
        DoList.start()
        #endif
        Beetle.updates.start()
        Handed.start()
        QuickKey.apply()
    }

    /// Beetle is the app in front, with its window to be seen, or it is not.
    static func front(_ active: Bool) {
        let now = active && Windows.visible
        guard started, now != Beetle.foreground else { return }
        Beetle.foreground = now
        Beetle.here.look()
        Beetle.repo.looking()
        if now { if Beetle.repo.me != nil { Counted.shared.front() } } else { Counted.shared.back() }
        if now {
            ChatModel.resumeDrafts()
            Outbox.later()
            Beetle.notifier.badge()
            if Beetle.repo.me != nil { Task { await Beetle.repo.loadRail(); await Access.shared.load() } }
        } else {
            ChatModel.backgroundDrafts()
        }
    }

    private static func woke() {
        guard Beetle.repo.signedIn else { return }
        Beetle.repo.refeed()
        signed { Beetle.macs.of($0).woke() }
    }

    /// For each account signed in here.
    static func signed(_ run: (Owner) -> Void) { for s in SessionStore.shared.all { run(s.owner) } }

    /// Signed in, and everything is read: what waited for it happens now.
    static func ready() {
        ChatModel.resumeDrafts()
        Beetle.repo.startFeed()
        signed { Beetle.macs.of($0).start() }
        Beetle.widgets.signedIn()
        Accounts.shared.look()
        Task { await Access.shared.load() }
        OrgIn.shared.opened()
        if Beetle.foreground { Counted.shared.front() }
        Links.flush()
        Handed.flush()
    }

    /// Another account is about to show: what is over the window goes, and the drafts are kept.
    static func leaving() {
        Counted.shared.leave()
        ChatModel.backgroundDrafts()
        Beetle.repo.rests()
        SettingsPlace.shared.close()
        Beetle.nav.over = nil
        Toast.clear()
        BeetleMenu.close()
    }

    /// The window was closed: when it comes back it shows the list and no chat, in every account.
    static func closed() { signed { Beetle.navs.of($0).reset() } }

    /// Another account shows now. Its window is drawn by what was known of it (Root.swift asks for the rest).
    static func arrived() {
        // Its list, and no chat: what it is opened for comes after this.
        Beetle.nav.reset()
        Beetle.notifier.badge()
        Beetle.here.turned()
        RunningPanel.shared.look()
        Beetle.calls.switched()
        Accounts.shared.look()
        OrgIn.shared.opened()
        if Beetle.foreground { Counted.shared.front() }
    }

    /// Signed in again as the same carbon.
    static func again() {
        Beetle.repo.startFeed()
        Beetle.macs.of(Beetle.repo.owner).woke()
        OpenCards.shared.forget()
        OpenWindow.again()
        Task { await Access.shared.load(now: true) }
    }

    /// They sign out of an account themselves: Beetle forgets this Mac for it while it still may be asked.
    static func goodbye(_ who: Owner) async { await Beetle.macs.of(who).leave() }

    /// An account is signed in no more on this Mac; `last`: nor is any other. (What is there for each account goes with it, see `Each`.)
    static func signedOut(_ who: Owner, last: Bool) {
        Beetle.notifier.clear(of: who, last: last)
        Beetle.macs.of(who).forget()
        // Another person signing in on this Mac is another computer to Beetle.
        if last { Prefs.shared.d.removeObject(forKey: "device_id") }
        Beetle.widgets.clear(who, last: last)
        Beetle.calls.signedOut(who)
        OpenWindow.closeAll(of: who)
        Access.shared.forget()
    }

    static func mayQuit() -> NSApplication.TerminateReply {
        guard started else { return .terminateNow }
        let busy = ThisMac.silicons.count
        guard busy > 0 || Beetle.calls.busy else { return leave() }
        let a = NSAlert()
        a.messageText = Beetle.calls.busy ? "You’re in a call. Quit Beetle?" : busy == 1 ? "A silicon is working on this Mac. Quit Beetle?" : "Silicons are working on this Mac. Quit Beetle?"
        a.informativeText = Beetle.calls.busy ? "The call ends." : "What they are running stops."
        a.addButton(withTitle: "Quit")
        a.addButton(withTitle: "Cancel")
        guard a.runModal() == .alertFirstButtonReturn else { return .terminateCancel }
        return leave()
    }

    /// Documents with something unsaved are asked about; the others on a call hear at once that they left.
    private static func leave() -> NSApplication.TerminateReply {
        guard OpenWindow.any || Beetle.calls.busy else { return .terminateNow }
        Task {
            let ok = await OpenWindow.mayQuit()
            if ok, Beetle.calls.busy { await Beetle.calls.leaveForGood() }
            NSApp.reply(toApplicationShouldTerminate: ok)
        }
        return .terminateLater
    }

    static func quitting() {
        guard started else { return }
        ChatModel.backgroundDrafts()
        if let word = Beetle.here.goodbye { Beetle.api.goodbye("/api/feed/\(Repo.tab)/here", word.json) }
        ThisMac.all.forEach { $0.quit() }
        Beetle.calls.end()
    }
}

/// Links into the app: the end of signing in, a chat from a notification or a widget, a page.
/// `beetle://chat/<key>`, `beetle://settings[/<section>[/<page>]]` (`SettingsSpot`; `home`, `usage`, `computer` and
/// `terminals` alone lead there too), `beetle://new`, `beetle://silicon/<handle>[/<part>]`, `beetle://ask[?text=…]`,
/// `beetle://web?u=<https address>`.
@MainActor
enum Links {
    static let chatActivity = "com.teamofsilicons.beetle.chat"

    /// A chat's address on the web: a silicon's by its handle, any other by its id.
    static func web(_ key: String) -> URL? {
        guard key.count > 2, Beetle.api.base.hasPrefix("https://") else { return nil }
        let id = String(key.dropFirst(2)).enc
        return URL(string: "\(Beetle.api.base)/\(key.hasPrefix("s:") ? "#/s/" : "#/c/")\(id)")
    }

    /// What to open once signed in and loaded.
    private static var waiting: [URL] = []

    static func chat(_ key: String) -> URL { URL(string: "beetle://chat/\(key.enc)")! }

    static func open(_ url: URL) {
        if url.host == "signed-in", !web(url) { SignInFlow.shared.returned(url); return }
        Accounts.shared.turn(to: url)
        guard Beetle.repo.me != nil else { waiting.append(url); return }
        go(url)
    }

    static func flush() {
        let all = waiting
        waiting = []
        all.forEach(go)
    }

    private static func web(_ url: URL) -> Bool { ["http", "https"].contains(url.scheme?.lowercased() ?? "") }

    private static func go(_ url: URL) {
        let nav = Beetle.nav
        // An address on the web: a chat of this Beetle's (Handoff), or a link a silicon sent with a notification.
        if web(url) {
            let f = url.fragment ?? ""
            if OpenLinks.sameOrigin(url, base: Beetle.api.base), f.hasPrefix("/s/") || f.hasPrefix("/c/"), let id = String(f.dropFirst(3)).removingPercentEncoding, !id.isEmpty {
                Open.chat((f.hasPrefix("/s/") ? "s:" : "c:") + id)
            } else if OpenLinks.sameOrigin(url, base: Beetle.api.base), f == "/settings" || f.hasPrefix("/settings/") {
                Windows.settings(SettingsSpot(path: f.split(separator: "/").dropFirst().map(String.init)))
            } else if let r = OrgRoute(link: url, base: Beetle.api.base) { Windows.main(); nav.org(r)
            } else if let ask = SiliconAsk.linked(url, base: Beetle.api.base) { Windows.main(); nav.look(at: ask) } else { Open.link(url) }
            return
        }
        let parts = url.pathComponents.filter { $0 != "/" }
        let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func q(_ name: String) -> String? { query.first { $0.name == name }?.value }
        // A link in a widget: opened as the same link in a chat is.
        if url.host == "web" {
            if let to = q("u").flatMap(URL.init(string:)), to.scheme == "https" { Open.link(to) }
            return
        }
        Windows.main()
        switch url.host {
        case "chat":
            guard let key = parts.first else { return }
            if let item = Beetle.repo.item(key) { nav.open(item) } else { nav.openChat(key) }
            if let show = q("show") { nav.beside = show == "pins" ? .pins : show == "files" ? .files : show == "search" ? .search : .info }
        case "home": nav.go(.home)
        case "usage": nav.go(.usage)
        // (`?tab=` is how its four pages were asked for before.)
        case "settings": Windows.settings(SettingsSpot(path: parts.isEmpty ? [q("tab")].compactMap { $0 } : parts))
        case "org": if Beetle.repo.me?.org != nil { nav.org(OrgRoute(path: parts)) }
        case "computer": nav.go(.computer)
        case "terminals": nav.go(.terminals)
        case "new": nav.over = parts.first == "group" ? .newGroup : .newChat
        case "create": nav.go(.newSilicon(resume: parts.first))
        case "silicon": if let h = parts.first { nav.go(.silicon(h, parts.dropFirst().first.flatMap(SiliconPart.init(rawValue:)) ?? .general)) }
        case "ask": Handed.text(q("text") ?? "")
        default: break
        }
    }
}

/// What is handed to Beetle from outside it (files dropped on its icon, a Service, a Shortcut):
/// it goes into the open chat's draft, or waits for the chat that is picked. Never sent by itself.
@MainActor
@Observable
final class Handed {
    static let shared = Handed()
    private(set) var files: [URL] = []
    private(set) var words = ""
    var waiting: Bool { !files.isEmpty || !words.isBlank }

    static func start() { NSApp.servicesProvider = ServicesProvider.shared }

    static func files(_ urls: [URL]) { shared.take(files: urls, words: "") }
    static func text(_ s: String) { shared.take(files: [], words: s) }

    /// A link picked to pass on: the chat is always asked for.
    static func link(_ s: String) {
        shared.words = s
        Beetle.nav.over = .quick
    }

    private func take(files: [URL], words: String) {
        self.files += files
        if !words.isBlank { self.words = self.words.isBlank ? words : self.words + "\n" + words }
        Windows.main()
        if Beetle.repo.me != nil { Self.flush() }
    }

    static func flush() {
        guard shared.waiting else { return }
        if case .chat(let key)? = Beetle.nav.page { shared.give(to: key) } else { Beetle.nav.over = .quick }
    }

    func give(to key: String) {
        let model = ChatModel.of(key)
        if !words.isBlank { model.insertText(words) }
        for f in files { model.attachFile(f) }
        drop()
        Beetle.nav.openChat(key)
        Beetle.nav.writing += 1
    }

    func drop() { files = []; words = "" }
}

/// "Send to a silicon" in every app's Services menu.
final class ServicesProvider: NSObject {
    static let shared = ServicesProvider()

    @objc func sendToBeetle(_ board: NSPasteboard, userData: String, error: AutoreleasingUnsafeMutablePointer<NSString>) {
        let files = (board.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL]) ?? []
        let text = board.string(forType: .string) ?? ""
        Task { @MainActor in if files.isEmpty { Handed.text(text) } else { Handed.files(files) } }
    }
}

@MainActor
enum DockMenu {
    static func make() -> NSMenu {
        let menu = NSMenu()
        func add(_ title: String, _ run: @escaping @MainActor () -> Void) {
            let item = MenuAction(title: title, run: run)
            menu.addItem(item)
        }
        guard Beetle.repo.signedIn else { return menu }
        for it in Beetle.repo.items.filter({ $0.unread > 0 && !$0.muted }).prefix(5) {
            add("\(it.name) (\(it.unread))") { Windows.main(); Beetle.nav.open(it) }
        }
        if menu.items.count > 0 { menu.addItem(.separator()) }
        add("New Chat") { Windows.main(); Beetle.nav.over = .newChat }
        if !ThisMac.silicons.isEmpty { add("Stop Everything") { ThisMac.stopAll() } }
        return menu
    }
}
