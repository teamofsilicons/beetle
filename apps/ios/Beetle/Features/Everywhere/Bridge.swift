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
    private static var lastSpots: [WidgetSpot]?
    private static var lastAsk: String?
    private static var lastSilicons: [String] = []

    /// Once, as the app starts: from here on, whatever the widgets show follows the app.
    static func start() {
        guard !watching else { return }
        watching = true
        watch()
        AppHooks.signed { save(of: $0) }
        #if DEBUG
        EverywhereGallery.openIfAsked()
        #endif
    }

    private static func watch() {
        withObservationTracking {
            _ = Accounts.shared.now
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

    static func save(of whose: Owner? = nil) {
        guard let who = whose ?? Accounts.shared.now, Beetle.store.has(who) else { return }
        Acting.on(who) { write(shows: who == Accounts.shared.now) }
    }

    /// What of this account's (`Acting`) is seen outside the app. `shows`: it is the one in use, whose chats the icon's menu has.
    private static func write(shows: Bool) {
        let repo = Beetle.repo
        var changed: [String] = []
        let ask = Ask.defaultSilicon()
        if repo.railLoaded || !repo.items.isEmpty {
            // Chats a carbon cannot open yet (a silicon never deployed) are not for the home screen.
            let items = repo.items.filter { !$0.unfinished }
            // Kept for Siri, Spotlight and Shortcuts; no widget shows them now.
            _ = WidgetStore.save(WidgetStore.chatsOf(items, ask: ask?.title ?? Beetle.prefs.askName, askKey: ask?.key))
        }
        // Only once the phone's state has been read: an app that just started knows of no widgets yet.
        let phone = Beetle.phone.state
        if !phone.raw.isNull {
            // What each spot shows comes with an answer about this phone; until one has come, what was kept stays.
            let spots = Beetle.phone.shows ?? WidgetStore.made()?.spots
            if WidgetStore.save(WidgetStore.Made(at: Date().timeIntervalSince1970 * 1000, widgets: phone.widgets, spots: spots)) { changed += BeetleWidgetKind.silicons }
        }

        if !changed.isEmpty { redraw(changed) }
        if repo.railLoaded { Spotlight.save(repo.items, of: repo.owner) }
        guard shows else { return }
        quickActions(repo.items, ask: ask, of: repo.owner)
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
    private static func quickActions(_ items: [RailItem], ask: RailItem?, of who: Owner?) {
        var out: [UIApplicationShortcutItem] = []
        if let ask {
            out.append(UIApplicationShortcutItem(type: "ask", localizedTitle: "Ask \(ask.title)", localizedSubtitle: nil,
                                                 icon: UIApplicationShortcutIcon(systemImageName: "ladybug"), userInfo: ["url": "beetle://ask" as NSString]))
        }
        for item in items.filter({ !$0.unfinished && !$0.title.isBlank }).prefix(3) {
            let symbol = item.isGroup ? "person.3" : item.isSilicon ? "sparkle" : "person"
            out.append(UIApplicationShortcutItem(type: "chat", localizedTitle: item.title, localizedSubtitle: item.unread > 0 ? "\(item.unread) unread" : nil,
                                                 icon: UIApplicationShortcutIcon(systemImageName: symbol), userInfo: ["url": NamedChat(item.key, of: who).url.absoluteString as NSString]))
        }
        if UIApplication.shared.shortcutItems != out { UIApplication.shared.shortcutItems = out }
    }

    /// What lives outside the app and follows it: the Ask controls' name, Siri's list of silicons,
    /// the widgets' push token, which silicon widgets are on the home screen, taps still to send.
    private static func around(ask: RailItem?) {
        if ask?.title != lastAsk {
            lastAsk = ask?.title
            if let ask, Beetle.prefs.askName != ask.title { Beetle.prefs.askName = ask.title }
            reloadControls()
        }
        let silicons = Beetle.repo.items.map { "\($0.key)|\($0.title)" }
        if silicons != lastSilicons {
            lastSilicons = silicons
            BeetleShortcuts.updateAppShortcutParameters()
        }
        Task {
            for s in Beetle.store.all { await Acting.on(s.owner) { _ = await WidgetStore.flush() } }
            var tell = false
            // Widgets take pushes from iOS 26.
            if #available(iOS 26.0, *), let token = await WidgetCenter.shared.currentPushInfo?.token.map({ String(format: "%02x", $0) }).joined(), token != Beetle.prefs.string("widget_push_token") {
                Beetle.prefs.set(token, "widget_push_token")
                tell = true
            }
            let now = await spots()
            if let was = lastSpots, was != now { tell = true }
            lastSpots = now
            // A widget newly on the home screen (its silicon hears of it), or a new push token for them.
            if tell { AppHooks.signed { Beetle.phones.of($0).checkIn(force: true) } }
        }
    }

    /// An account signed out: nothing of it stays outside the app. `last`: nor is any other signed in.
    static func clear(_ who: Owner, last: Bool) {
        soon?.cancel()
        art?.cancel()
        lastAsk = nil
        lastSilicons = []
        WidgetStore.clear(who, last: last)
        Spotlight.clear(who)
        UIApplication.shared.shortcutItems = []
        if last { lastSpots = nil }
        reloadControls()
        BeetleShortcuts.updateAppShortcutParameters()
        Working.forget(who)
        SiliconLive.forget(who, last: last)
        Ask.close()
    }

    /// The Beetle widgets for silicons' own on this phone's home and lock screens, as Beetle hears of them.
    static func spots() async -> [WidgetSpot] {
        let out = await WidgetSpot.placed() ?? WidgetStore.spots()
        for s in Beetle.store.all { Acting.on(s.owner) { WidgetStore.keep(spots: out) } }
        return out
    }

    /// The silicons' widgets that show on this phone's home screen now, by key (`<handle>/<id>`).
    static func placed() async -> [String] {
        let now = await spots(), made = WidgetStore.everyMade()
        let keys = Set(now.compactMap { spot in spot.pin ?? made.lazy.compactMap { $0.made.spots?[spot.id] }.first })
        return keys.filter { key in made.contains { $0.made.widgets.contains { $0.key == key } } }.sorted()
    }

    /// Beetle's widgets as they are on this phone now.
    private static func widgetInfos() async -> [WidgetInfo] {
        await answered(within: 5) { got in WidgetCenter.shared.getCurrentConfigurations { got(try? $0.get()) } } ?? []
    }

    /// The Ask controls in Control Centre (iOS 18 on) are drawn again, with the silicon's name.
    private static func reloadControls() {
        guard #available(iOS 18.0, *) else { return }
        ControlCenter.shared.reloadControls(ofKind: BeetleWidgetKind.ask)
        ControlCenter.shared.reloadControls(ofKind: BeetleWidgetKind.askVoice)
    }
}
