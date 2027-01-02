import SwiftUI
import UIKit

@main
struct BeetleApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @Environment(\.scenePhase) private var phase

    init() {
        Fonts.register()
        Chrome.apply()
    }

    private var root: some View {
        #if DEBUG
        AsIPad(content: Root())
        #else
        Root()
        #endif
    }

    var body: some Scene {
        WindowGroup {
            root
                .preferredColorScheme(.light)
                .tint(Ui.accent)
                .onOpenURL { AppHooks.open($0) }
                .handlesExternalEvents(preferring: ["*"], allowing: ["*"])
        }
        .commands { BeetleCommands() }
        .onChange(of: phase) { _, new in
            switch new {
            case .active: AppHooks.foreground()
            case .background: AppHooks.background()
            default: break
            }
        }
        // A chat in a window of its own (iPad). Links and search always open the main one.
        WindowGroup("Chat", id: "chat", for: String.self) { $key in
            ChatWindow(key: key)
                .preferredColorScheme(.light)
                .tint(Ui.accent)
                // Without this a link went to whichever window was used last, and was lost in this one.
                .handlesExternalEvents(preferring: [], allowing: [])
        }
        .handlesExternalEvents(matching: [])
    }
}

/// The system's own bars and controls, in Beetle's face and colours.
enum Chrome {
    static func apply() {
        let nav = UINavigationBarAppearance()
        nav.configureWithDefaultBackground()
        nav.titleTextAttributes = [.font: Fonts.allo(17, 600), .foregroundColor: UIColor(Ui.ink)]
        nav.largeTitleTextAttributes = [.font: Fonts.allo(32, 700), .foregroundColor: UIColor(Ui.ink), .kern: -0.9]
        UINavigationBar.appearance().standardAppearance = nav
        UINavigationBar.appearance().compactAppearance = nav
        let edge = UINavigationBarAppearance()
        edge.configureWithTransparentBackground()
        edge.titleTextAttributes = nav.titleTextAttributes
        edge.largeTitleTextAttributes = nav.largeTitleTextAttributes
        UINavigationBar.appearance().scrollEdgeAppearance = edge
        UINavigationBar.appearance().tintColor = UIColor(Ui.ink)
        UISearchTextField.appearance().font = Fonts.allo(16)
        UISwitch.appearance().onTintColor = UIColor(Ui.accent)
        UIRefreshControl.appearance().tintColor = UIColor(Ui.faint)
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        AppHooks.launched(application, launchOptions)
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        Push.took(deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        Push.failed(error)
    }

    // The completion-handler form, answered on the main thread, as the notification centre's are
    // (Notifier): UIKit takes this answer there and nowhere else.
    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any],
                     fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void) {
        let b = NotifyKit.beetle(userInfo)
        Task { @MainActor in completionHandler(await Push.arrived(b)) }
    }

    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let c = UISceneConfiguration(name: nil, sessionRole: session.role)
        c.delegateClass = SceneDelegate.self
        return c
    }
}

/// Home-screen quick actions and Siri's hand-offs arrive here.
final class SceneDelegate: NSObject, UIWindowSceneDelegate {
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        if let item = options.shortcutItem { Task { @MainActor in AppHooks.shortcut(item) } }
        for a in options.userActivities { Task { @MainActor in AppHooks.activity(a) } }
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void) {
        Task { @MainActor in
            AppHooks.shortcut(shortcutItem)
            completionHandler(true)
        }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        Task { @MainActor in AppHooks.activity(userActivity) }
    }
}

/// Where the app's life reaches its parts: launching, coming on screen and leaving it, links, and
/// signing out. Each part (calls, the phone tools, notifications, widgets) hangs what it needs here.
@MainActor
enum AppHooks {
    private static var leaving: Task<Void, Never>?
    private static var started = false

    static func launched(_ app: UIApplication, _ options: [UIApplication.LaunchOptionsKey: Any]?) {
        guard !started else { return }
        started = true
        Beetle.notifier.start()
        Beetle.here.watch()
        Beetle.calls.start()
        Push.start()
        Outbox.start()
        Working.start()
        SiliconLive.start()
        Bridge.start()
        NotificationCenter.default.addObserver(forName: Api.signedOut, object: nil, queue: .main) { _ in
            Task { @MainActor in
                if Beetle.repo.signedIn { Beetle.phone.forget(); Beetle.repo.forget() }
            }
        }
        #if DEBUG
        // A development Beetle (BEETLE_DEV=1) has no sign-in: `-beetle_sid dev` skips the sign-in page.
        // (Also when the sign-in held is for another Beetle than `-beetle_url` names now.)
        if !Beetle.repo.signedIn || Beetle.api.base != Config.baseURL, let sid = UserDefaults.standard.string(forKey: "beetle_sid"), !sid.isEmpty {
            Beetle.repo.adopt(SignIn(base: Config.baseURL, sid: sid, accountId: "c:dev"))
            Beetle.repo.recall()
        }
        // `-beetle_call_consent 0|old|1` (Calls): now that somebody is signed in, whose yes it is, and before a link calls.
        if let c = UserDefaults.standard.string(forKey: "beetle_call_consent") {
            Beetle.prefs.recordingConsent = c == "old"; Beetle.prefs.agreeToCalls(Beetle.store.owner, c == "1")
        }
        // `-beetle_open beetle://settings` opens a page at launch, without the system asking first.
        if let link = UserDefaults.standard.string(forKey: "beetle_open"), let url = URL(string: link) { Links.open(url) }
        #endif
        if Beetle.repo.signedIn { Beetle.phone.restore() }
    }

    static func foreground() {
        ChatModel.resumeDrafts()
        Beetle.foreground = true
        Task { await ChatBackfill.shared.update(front: true) }
        leaving?.cancel()
        Working.onForeground()
        guard Beetle.repo.signedIn else { return }
        Beetle.repo.startFeed()
        Beetle.here.came()
        Beetle.repo.tellFocus()
        if Beetle.repo.me != nil { Task { await Beetle.repo.loadRail() } }
        Beetle.phone.checkIn()
        SiliconLive.onForeground()
        Outbox.later()
        Beetle.notifier.foreground()
        Beetle.phone.performWaiting()
        Task { await Access.shared.load() }
        Task { await Computers.shared.load() }
        // Shared from another app while Beetle was away (the share sheet could not open it, or it
        // was opened by hand): taken now. Not before the chats are known, which `ready` waits for.
        if Beetle.repo.me != nil { Sharing.shared.arrive() }
    }

    static func background() {
        Beetle.foreground = false
        Task { await ChatBackfill.shared.update(front: false) }
        // Nobody sees the chat that is open any more, nor this phone.
        let app = UIApplication.shared
        var hold = UIBackgroundTaskIdentifier.invalid
        hold = app.beginBackgroundTask(withName: "beetle.left") { app.endBackgroundTask(hold); hold = .invalid }
        Beetle.here.left()
        Beetle.repo.tellFocus()
        Task {
            await Beetle.here.told()
            await Beetle.repo.focusTold()
            if hold != .invalid { app.endBackgroundTask(hold); hold = .invalid }
        }
        ChatModel.backgroundDrafts()
        // A silicon still on the carbon's message: a Live Activity follows it from here.
        Working.onBackground()
        Beetle.notifier.background()
        Bridge.save()
        leaving = Task {
            try? await Task.sleep(nanoseconds: 45_000_000_000)
            if !Task.isCancelled, !Beetle.calls.busy { Beetle.repo.stopFeed() }
        }
    }

    /// Signed in, and everything is read: what waited for it happens now.
    static func ready() {
        ChatModel.resumeDrafts()
        Beetle.repo.startFeed()
        if Beetle.foreground { Beetle.here.came() }
        Beetle.phone.checkIn(force: true)
        Push.refresh()
        Links.flush()
        Sharing.shared.arrive()
        Task { await Access.shared.load(now: true) }
    }

    /// Signed in again as the same carbon.
    static func again() {
        Beetle.repo.startFeed()
        Beetle.phone.checkIn(force: true)
        Push.refresh()
        OpenCards.shared.forget()
        OpenPreviews.shared.forget()
        OpenSheet.again()
        Task { await Access.shared.load(now: true) }
    }

    static func signedOut() {
        OpenSheet.close()
        Sharing.shared.drop()
        SharedBox.clear()
        Bridge.clear()
        Beetle.notifier.clearAll()
        Beetle.here.forget()
        Working.onForeground()
        Push.forget()
        // What was drawn or learnt of the carbon's files and links.
        OpenCards.shared.forget()
        OpenPreviews.shared.forget()
        OpenPdfPages.shared.forget()
        Mentions.shared.forget()
        ChatEmojiStore.shared.forget()
        Contacts.shared.clear()
        Computers.shared.forget()
        AtWork.shared.forget()
        Access.shared.forget()
    }

    static func open(_ url: URL) { Links.open(url) }

    static func shortcut(_ item: UIApplicationShortcutItem) { Links.shortcut(item) }

    static func activity(_ a: NSUserActivity) { Links.activity(a) }
}

/// Links into the app: the end of signing in, a chat from a notification or a widget, a page.
/// `beetle://chat/<key>`, `beetle://usage`, `beetle://settings`, `beetle://phone`, `beetle://ask`,
/// `beetle://share`, `beetle://access/<request>[?allow=1&caps=a,b]`, `beetle://setup?caps=a,b[&id=<notice>]`.
@MainActor
enum Links {
    /// What to open once signed in and loaded.
    private static var waiting: [URL] = []

    static func chat(_ key: String) -> URL { URL(string: "beetle://chat/\(key.enc)")! }

    static func open(_ url: URL) {
        if url.host == "signed-in" { SignInFlow.shared.returned(url); return }
        guard Beetle.repo.me != nil else { waiting.append(url); return }
        go(url)
    }

    static func flush() {
        let all = waiting
        waiting = []
        all.forEach(go)
    }

    static func shortcut(_ item: UIApplicationShortcutItem) {
        if let s = item.userInfo?["url"] as? String, let u = URL(string: s) { open(u) }
    }

    static func activity(_ a: NSUserActivity) {
        if let u = a.webpageURL ?? (a.userInfo?["url"] as? String).flatMap(URL.init(string:)) { open(u); return }
        if let key = Spotlight.key(a) { open(chat(key)); return }
        // Recents or Siri starting a call with someone.
        if Beetle.calls.continued(a) { return }
        Beetle.notifier.continued(a)
    }

    private static func go(_ url: URL) {
        // What a link opens, or asks, is in the main window.
        defer { Windows.bring() }
        let nav = Beetle.nav
        let parts = url.pathComponents.filter { $0 != "/" }
        let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func q(_ name: String) -> String? { query.first { $0.name == name }?.value }
        switch url.host {
        case "chat":
            if let key = parts.first {
                if let item = Beetle.repo.item(key), item.unfinished { nav.openSilicon(key, unfinished: true) } else { nav.openChat(key) }
            }
        case "usage", "home": nav.home()
        // `beetle://settings/<section>`, the same sections everywhere (`?tab=` from before). One this phone has not: Settings itself.
        case "settings": if let p = SettingsPart.named(parts.first ?? q("tab")) { nav.settings(p) } else { nav.go(.settings) }
        case "phone": nav.go(.phoneTools)
        case "new": nav.go(.newChat)
        case "share": Sharing.shared.opened()
        case "ask": Ask.open(text: q("text"))
        // Only shows what runs there: nothing is allowed or stopped by a link.
        case "computer": nav.go(parts.first.map { .terminal($0) } ?? .computers)
        case "access":
            if let id = parts.first { Beetle.phone.opened(request: id, allow: q("allow") == "1" ? (q("caps") ?? "").split(separator: ",").map(String.init) : []) }
        case "setup":
            Beetle.phone.turnOn((q("caps") ?? "").split(separator: ",").map(String.init), notice: q("id"))
        case "call":
            // Right after signing in, the list is still on its way.
            if let key = parts.first, Beetle.repo.item(key) == nil, !Beetle.repo.railLoaded { Task { await Beetle.repo.loadRail(); if Beetle.repo.item(key) != nil { go(url) } }; return }
            // With sound, whatever the link says: anybody can write one, and a camera is on only by its owner's own choice.
            if let key = parts.first, let item = Beetle.repo.item(key) { Beetle.calls.place(key: key, title: item.name, who: item.who, group: item.isGroup) }
        #if DEBUG
        case "info":
            if let key = parts.first { nav.go(.info(key)) }
        // `beetle://open?u=<link>`: as if that link was tapped in a chat; without `u`, Briefcase from the top.
        case "open":
            if let u = q("u").flatMap(URL.init(string:)) { Open.link(u) } else { OpenSheet.show(.browse(pick: false)) }
        // `beetle://logs/scout`, `beetle://silicon/scout/models|apps|details`.
        case "logs":
            if let h = parts.first { nav.go(.logs(h)) }
        case "silicon":
            if let h = parts.first { nav.go(parts.last == "models" ? .siliconModels(h) : parts.last == "apps" ? .siliconApps(h) : .siliconDetails(h)) }
        #endif
        default: break
        }
    }
}
