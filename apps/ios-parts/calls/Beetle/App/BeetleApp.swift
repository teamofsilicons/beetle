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

    var body: some Scene {
        WindowGroup {
            Root()
                .preferredColorScheme(.light)
                .tint(Ui.accent)
                .onOpenURL { AppHooks.open($0) }
        }
        .onChange(of: phase) { _, new in
            switch new {
            case .active: AppHooks.foreground()
            case .background: AppHooks.background()
            default: break
            }
        }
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

    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any]) async -> UIBackgroundFetchResult {
        await Push.arrived(userInfo)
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

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem) async -> Bool {
        await AppHooks.shortcut(shortcutItem)
        return true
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
        Beetle.calls.start()
        Push.start()
        Outbox.start()
        Working.start()
        Bridge.start()
        NotificationCenter.default.addObserver(forName: Api.signedOut, object: nil, queue: .main) { _ in
            Task { @MainActor in
                if Beetle.repo.signedIn { Beetle.phone.forget(); Beetle.repo.forget() }
            }
        }
        #if DEBUG
        // A development Beetle (BEETLE_DEV=1) has no sign-in: `-beetle_sid dev` skips the sign-in page.
        if !Beetle.repo.signedIn, let sid = UserDefaults.standard.string(forKey: "beetle_sid"), !sid.isEmpty {
            Beetle.repo.adopt(SignIn(base: Config.baseURL, sid: sid, accountId: "c:dev"))
        }
        #endif
        if Beetle.repo.signedIn { Beetle.phone.restore() }
    }

    static func foreground() {
        Beetle.foreground = true
        leaving?.cancel()
        Working.onForeground()
        guard Beetle.repo.signedIn else { return }
        Beetle.repo.startFeed()
        if Beetle.repo.me != nil { Task { await Beetle.repo.loadRail() } }
        Beetle.phone.checkIn()
        Outbox.later()
        Beetle.notifier.foreground()
    }

    static func background() {
        Beetle.foreground = false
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
        Beetle.repo.startFeed()
        Beetle.phone.checkIn(force: true)
        Push.refresh()
        Links.flush()
    }

    static func signedOut() {
        Bridge.clear()
        Beetle.notifier.clearAll()
        Working.onForeground()
        Push.forget()
    }

    static func open(_ url: URL) { Links.open(url) }

    static func shortcut(_ item: UIApplicationShortcutItem) { Links.shortcut(item) }

    static func activity(_ a: NSUserActivity) { Links.activity(a) }
}

/// Links into the app: the end of signing in, a chat from a notification or a widget, a page.
/// `beetle://chat/<key>`, `beetle://usage`, `beetle://settings`, `beetle://phone`, `beetle://ask`,
/// `beetle://share`, `beetle://access/<request>[?allow=1]`, `beetle://setup?caps=a,b`.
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
        // A Beetle call tapped in the Phone app's Recents.
        if Beetle.calls.continued(a) { return }
        Beetle.notifier.continued(a)
    }

    private static func go(_ url: URL) {
        let nav = Beetle.nav
        let parts = url.pathComponents.filter { $0 != "/" }
        let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func q(_ name: String) -> String? { query.first { $0.name == name }?.value }
        switch url.host {
        case "chat":
            if let key = parts.first {
                if let item = Beetle.repo.item(key), item.unfinished { nav.openSilicon(key, unfinished: true) } else { nav.openChat(key) }
            }
        case "usage": nav.go(.usage)
        case "settings": nav.go(.settings)
        case "phone": nav.go(.phoneTools)
        case "new": nav.go(.newChat)
        case "share": nav.go(.shareTo)
        case "ask": Ask.open(text: q("text"))
        case "access":
            if let id = parts.first { Beetle.phone.opened(request: id, allow: q("allow") == "1") }
        case "setup":
            Beetle.phone.setup.run((q("caps") ?? "").split(separator: ",").map(String.init))
        case "call":
            if let key = parts.first, let item = Beetle.repo.item(key) { Beetle.calls.place(key: key, title: item.name, who: item.who, group: item.isGroup) }
        default: break
        }
    }
}
