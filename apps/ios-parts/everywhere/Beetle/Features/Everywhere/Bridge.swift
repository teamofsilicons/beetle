import SwiftUI
import WidgetKit
import AppIntents

/// What the widgets, Siri, Control Centre and the home screen's quick actions know of the app: the
/// newest chats, usage, the silicons' own widgets. Written to the app group as it changes; a widget
/// draws from that first, and asks Beetle itself only when it is old (WidgetStore).
@MainActor
enum Bridge {
    private static var watching = false
    private static var soon: Task<Void, Never>?
    private static var art: Task<Void, Never>?
    private static var lastPlaced: [String]?
    private static var lastAsk: String?
    private static var lastSilicons: [String] = []

    /// Once, as the app starts: from here on, whatever the widgets show follows the app.
    static func start() {
        guard !watching else { return }
        watching = true
        watch()
        if Beetle.repo.signedIn { save() }
        #if DEBUG
        EverywhereGallery.openIfAsked()
        #endif
    }

    private static func watch() {
        withObservationTracking {
            _ = Beetle.repo.items
            _ = Beetle.repo.home
            _ = Beetle.repo.me
            _ = Beetle.phone.state.widgets
        } onChange: {
            Task { @MainActor in
                watch()
                soon?.cancel()
                soon = Task {
                    try? await Task.sleep(nanoseconds: 1_200_000_000)
                    if !Task.isCancelled { save() }
                }
            }
        }
    }

    static func save() {
        let repo = Beetle.repo
        guard repo.signedIn else { return }
        var changed: [String] = []
        let ask = Ask.defaultSilicon()
        if repo.railLoaded || !repo.items.isEmpty {
            // Chats a carbon cannot open yet (a silicon never deployed) are not for the home screen.
            let items = repo.items.filter { !$0.unfinished }
            if WidgetStore.save(WidgetStore.chatsOf(items, ask: ask?.title ?? Beetle.prefs.askName, askKey: ask?.key)) { changed.append(BeetleWidgetKind.chats) }
        }
        if let me = repo.me {
            if !me.member {
                if WidgetStore.save(WidgetStore.Usage(at: Date().timeIntervalSince1970 * 1000, member: false)) { changed.append(BeetleWidgetKind.usage) }
            } else if let home = repo.home {
                if WidgetStore.save(WidgetStore.usageOf(home, member: true)) { changed.append(BeetleWidgetKind.usage) }
            }
        }
        // Only once the phone's state has been read: an app that just started knows of no widgets yet.
        let phone = Beetle.phone.state
        if !phone.raw.isNull {
            if WidgetStore.save(WidgetStore.Made(at: Date().timeIntervalSince1970 * 1000, widgets: phone.widgets)) { changed.append(BeetleWidgetKind.silicon) }
        }

        if !changed.isEmpty { redraw(changed) }
        quickActions(repo.items, ask: ask)
        around(ask: ask)
    }

    /// The photos a widget shows are fetched before it draws (it has little time of its own), then it draws.
    private static func redraw(_ kinds: [String]) {
        let people = (WidgetStore.chats()?.items.prefix(12).map(\.who) ?? []) + (WidgetStore.made()?.widgets.compactMap(\.silicon) ?? [])
        let base = Beetle.api.base
        art?.cancel()
        art = Task {
            for who in people {
                guard let photo = who.photo else { continue }
                _ = await Pictures.shared.bytes(photo.hasPrefix("http") ? photo : base + photo)
            }
            if Task.isCancelled { return }
            WidgetStore.reload(kinds)
        }
    }

    /// Touch and hold Beetle's icon: Ask, and the newest chats.
    private static func quickActions(_ items: [RailItem], ask: RailItem?) {
        var out: [UIApplicationShortcutItem] = []
        if let ask {
            out.append(UIApplicationShortcutItem(type: "ask", localizedTitle: "Ask \(ask.title)", localizedSubtitle: nil,
                                                 icon: UIApplicationShortcutIcon(systemImageName: "ladybug"), userInfo: ["url": "beetle://ask" as NSString]))
        }
        for item in items.filter({ !$0.unfinished && !$0.title.isBlank }).prefix(3) {
            let symbol = item.isGroup ? "person.3" : item.isSilicon ? "sparkle" : "person"
            out.append(UIApplicationShortcutItem(type: "chat", localizedTitle: item.title, localizedSubtitle: item.unread > 0 ? "\(item.unread) unread" : nil,
                                                 icon: UIApplicationShortcutIcon(systemImageName: symbol), userInfo: ["url": Links.chat(item.key).absoluteString as NSString]))
        }
        if UIApplication.shared.shortcutItems != out { UIApplication.shared.shortcutItems = out }
    }

    /// What lives outside the app and follows it: the Ask controls' name, Siri's list of silicons,
    /// the widgets' push token, which silicon widgets are on the home screen, taps still to send.
    private static func around(ask: RailItem?) {
        if ask?.title != lastAsk {
            lastAsk = ask?.title
            if let ask, Beetle.prefs.askName != ask.title { Beetle.prefs.askName = ask.title }
            ControlCenter.shared.reloadControls(ofKind: BeetleWidgetKind.ask)
            ControlCenter.shared.reloadControls(ofKind: BeetleWidgetKind.askVoice)
        }
        let silicons = Beetle.repo.items.map { "\($0.key)|\($0.title)" }
        if silicons != lastSilicons {
            lastSilicons = silicons
            BeetleShortcuts.updateAppShortcutParameters()
        }
        Task {
            await WidgetStore.flush()
            var tell = false
            if let token = await WidgetCenter.shared.currentPushInfo?.token.map({ String(format: "%02x", $0) }).joined(), token != Beetle.prefs.string("widget_push_token") {
                Beetle.prefs.set(token, "widget_push_token")
                tell = true
            }
            let now = await placed()
            if let was = lastPlaced, was != now { tell = true }
            lastPlaced = now
            // A widget newly on the home screen (its silicon hears of it), or a new push token for them.
            if tell { Beetle.phone.checkIn(force: true) }
        }
    }

    /// Signed out: nothing of the carbon's stays outside the app.
    static func clear() {
        soon?.cancel()
        art?.cancel()
        lastPlaced = nil
        lastAsk = nil
        lastSilicons = []
        WidgetStore.clear()
        UIApplication.shared.shortcutItems = []
        ControlCenter.shared.reloadControls(ofKind: BeetleWidgetKind.ask)
        ControlCenter.shared.reloadControls(ofKind: BeetleWidgetKind.askVoice)
        BeetleShortcuts.updateAppShortcutParameters()
        Working.forget()
        Ask.close()
    }

    /// The silicons' widgets on this phone's home screen, by key (`<handle>/<id>`).
    static func placed() async -> [String] {
        guard let infos = try? await WidgetCenter.shared.currentConfigurations() else { return [] }
        let state = Beetle.phone.state
        let all = state.raw.isNull ? (WidgetStore.made()?.widgets ?? []) : state.widgets
        var keys = Set<String>()
        for info in infos where info.kind == BeetleWidgetKind.silicon {
            if let key = info.widgetConfigurationIntent(of: SiliconWidgetChoice.self)?.widget?.id {
                keys.insert(key)
            } else if all.count == 1 {
                // One that was never set up shows the only widget there is.
                keys.insert(all[0].key)
            }
        }
        return keys.filter { key in all.contains { $0.key == key } }.sorted()
    }

    /// Which of Beetle's own widgets are on the home or lock screen.
    static func placedKinds() async -> Set<String> {
        Set(((try? await WidgetCenter.shared.currentConfigurations()) ?? []).map(\.kind))
    }
}
